import assert from "node:assert/strict";

const BASE_URL = (
  process.env.API_URL ?? "http://localhost:5000/api/v1"
).replace(/\/$/, "");
const RUN_ID = Date.now();
const FUTURE_DATE = new Date(
  Date.now() + 30 * 24 * 60 * 60 * 1000,
).toISOString();
const PAST_DATE = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: Array<{ field: string; message: string }>;
}

interface HttpResult<T = unknown> {
  status: number;
  body: ApiResponse<T>;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function req<T = unknown>(
  method: string,
  path: string,
  options: {
    token?: string;
    rawToken?: boolean;
    body?: unknown;
  } = {},
): Promise<HttpResult<T>> {
  const headers: Record<string, string> = {};

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers["Authorization"] = options.rawToken
      ? options.token
      : `Bearer ${options.token}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: ApiResponse<T>;
  try {
    parsed = JSON.parse(text) as ApiResponse<T>;
  } catch {
    throw new Error(
      `Non-JSON response (${res.status}) on ${method} ${path}: ${text}`,
    );
  }

  return { status: res.status, body: parsed };
}

function assertExactKeys(
  obj: unknown,
  expectedKeys: string[],
  label: string,
): void {
  assert.ok(
    obj && typeof obj === "object" && !Array.isArray(obj),
    `${label} must be an object`,
  );
  const actual = Object.keys(obj as Record<string, unknown>).sort();
  const expected = [...expectedKeys].sort();
  assert.deepEqual(actual, expected, `${label} keys mismatch`);
}

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`✅ ${name}`);
  } catch (err) {
    failed++;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`❌ ${name}\n   ↳ ${message}`);
  }
}

async function run(): Promise<void> {
  console.log(`\n🚀 Running EventHive E2E Verification against ${BASE_URL}\n`);

  // Shared state across ordered scenarios
  const orgAEmail = `orgA_${RUN_ID}@eventhive.test`;
  const orgBEmail = `orgB_${RUN_ID}@eventhive.test`;
  const attEmail = `att_${RUN_ID}@eventhive.test`;
  const password = "securePassword123";

  let orgAId = 0;
  let orgAToken = "";
  let orgBToken = "";
  let attId = 0;
  let attToken = "";

  let event1Id = 0;
  let event1CreatedUpdatedAt = "";
  let pastEventId = 0;
  let event2Id = 0;

  let attBooking1Id = 0;
  let orgBBooking1Id = 0;
  let attBooking2Id = 0;

  // =========================================================================
  // 1 & 2. AUTH MODULE
  // =========================================================================
  await test("POST /auth/signup -> 400 on invalid role & missing fields", async () => {
    const res = await req("POST", "/auth/signup", {
      body: { name: "", email: "not-an-email", password: "123", role: "admin" },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.ok(Array.isArray(res.body.errors) && res.body.errors.length > 0);
  });

  await test("POST /auth/signup -> 201 creates organizer with exact shape (no password)", async () => {
    const res = await req<{
      id: number;
      name: string;
      email: string;
      role: string;
      created_at: string;
      updated_at: string;
    }>("POST", "/auth/signup", {
      body: {
        name: "Sarah Connor",
        email: orgAEmail,
        password,
        role: "organizer",
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assertExactKeys(
      res.body.data,
      ["id", "name", "email", "role", "created_at", "updated_at"],
      "Signup data",
    );
    assert.equal(res.body.data?.role, "organizer");
    assert.equal(
      "password" in (res.body.data as Record<string, unknown>),
      false,
    );
    orgAId = res.body.data!.id;
  });

  await test("POST /auth/signup -> 201 creates second organizer (Organizer B)", async () => {
    const res = await req("POST", "/auth/signup", {
      body: {
        name: "Kyle Reese",
        email: orgBEmail,
        password,
        role: "organizer",
      },
    });
    assert.equal(res.status, 201);
  });

  await test("POST /auth/signup -> 201 defaults role to attendee when omitted", async () => {
    const res = await req<{ id: number; role: string }>(
      "POST",
      "/auth/signup",
      {
        body: { name: "John Doe", email: attEmail, password },
      },
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.data?.role, "attendee");
    attId = res.body.data!.id;
  });

  await test("POST /auth/signup -> 409 on duplicate email", async () => {
    const res = await req("POST", "/auth/signup", {
      body: { name: "Dup User", email: orgAEmail, password },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.success, false);
  });

  await test("POST /auth/login -> 400 on validation failure", async () => {
    const res = await req("POST", "/auth/login", {
      body: { email: "bad-email", password: "" },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  await test("POST /auth/login -> 401 returns identical message for bad email vs bad password", async () => {
    const badEmail = await req("POST", "/auth/login", {
      body: { email: `missing_${RUN_ID}@eventhive.test`, password },
    });
    const badPass = await req("POST", "/auth/login", {
      body: { email: orgAEmail, password: "wrongPassword" },
    });
    assert.equal(badEmail.status, 401);
    assert.equal(badPass.status, 401);
    assert.equal(badEmail.body.message, badPass.body.message);
  });

  await test("POST /auth/login -> 200 returns JWT and exact user shape for all accounts", async () => {
    const loginA = await req<{
      token: string;
      user: { id: number; name: string; email: string; role: string };
    }>("POST", "/auth/login", { body: { email: orgAEmail, password } });

    assert.equal(loginA.status, 200);
    assert.equal(loginA.body.success, true);
    assertExactKeys(loginA.body.data, ["token", "user"], "Login data");
    assertExactKeys(
      loginA.body.data?.user,
      ["id", "name", "email", "role"],
      "Login user",
    );
    orgAToken = loginA.body.data!.token;

    const loginB = await req<{ token: string }>("POST", "/auth/login", {
      body: { email: orgBEmail, password },
    });
    assert.equal(loginB.status, 200);
    orgBToken = loginB.body.data!.token;

    const loginAtt = await req<{ token: string }>("POST", "/auth/login", {
      body: { email: attEmail, password },
    });
    assert.equal(loginAtt.status, 200);
    attToken = loginAtt.body.data!.token;
  });

  // =========================================================================
  // AUTH HEADER HANDLING
  // =========================================================================
  await test("Protected endpoint -> 401 on missing or malformed token", async () => {
    const missing = await req("GET", "/bookings");
    const invalid = await req("GET", "/bookings", { token: "not.a.valid.jwt" });
    assert.equal(missing.status, 401);
    assert.equal(invalid.status, 401);
  });

  await test("Protected endpoint -> accepts both Bearer <token> and raw <token>", async () => {
    const withBearer = await req<unknown[]>("GET", "/bookings", {
      token: attToken,
    });
    const withRaw = await req<unknown[]>("GET", "/bookings", {
      token: attToken,
      rawToken: true,
    });
    assert.equal(withBearer.status, 200);
    assert.equal(withRaw.status, 200);
    assert.deepEqual(withRaw.body.data, []);
  });

  // =========================================================================
  // 3, 4, 5, 6. EVENTS MODULE (CREATE, LIST, SEARCH, GET ONE, PATCH)
  // =========================================================================
  await test("POST /events -> 403 when attendee tries to create an event", async () => {
    const res = await req("POST", "/events", {
      token: attToken,
      body: {
        title: "Blocked Event",
        description: "Should fail",
        category: "tech",
        date: FUTURE_DATE,
        location: "Online",
        total_seats: 10,
        price: 100,
      },
    });
    assert.equal(res.status, 403);
  });

  await test("POST /events -> 400 on invalid seats (0) or negative price", async () => {
    const res = await req("POST", "/events", {
      token: orgAToken,
      body: {
        title: "Bad Event",
        description: "Invalid inputs",
        category: "tech",
        date: FUTURE_DATE,
        location: "Online",
        total_seats: 0,
        price: -5,
      },
    });
    assert.equal(res.status, 400);
  });

  await test("POST /events -> 201 creates event with exact shape, decimal string price, available_seats == total_seats", async () => {
    const res = await req<{
      id: number;
      total_seats: number;
      available_seats: number;
      price: string;
      organizer_id: number;
      updated_at: string;
    }>("POST", "/events", {
      token: orgAToken,
      rawToken: true, // verify raw token on POST too
      body: {
        title: `TypeScript Architecture ${RUN_ID}`,
        description: `UniqueToken_${RUN_ID} deep dive into modular backend design.`,
        category: "tech",
        date: FUTURE_DATE,
        location: "Dhaka Tech Hub",
        total_seats: 10,
        price: 1500.0,
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assertExactKeys(
      res.body.data,
      [
        "id",
        "title",
        "description",
        "category",
        "date",
        "location",
        "total_seats",
        "available_seats",
        "price",
        "organizer_id",
        "created_at",
        "updated_at",
      ],
      "Create Event data",
    );
    assert.equal(res.body.data?.available_seats, 10);
    assert.equal(res.body.data?.price, "1500.00");
    assert.equal(res.body.data?.organizer_id, orgAId);
    event1Id = res.body.data!.id;
    event1CreatedUpdatedAt = res.body.data!.updated_at;
  });

  await test("POST /events -> 201 creates past free event (price 0 -> '0.00')", async () => {
    const res = await req<{ id: number; price: string }>("POST", "/events", {
      token: orgAToken,
      body: {
        title: `Past Event ${RUN_ID}`,
        description: "Already happened",
        category: "workshop",
        date: PAST_DATE,
        location: "Online",
        total_seats: 20,
        price: 0,
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data?.price, "0.00");
    pastEventId = res.body.data!.id;
  });

  await test("GET /events -> 200 public list ordered newest first + ILIKE search + empty result", async () => {
    const all = await req<Array<{ id: number }>>("GET", "/events");
    assert.equal(all.status, 200);
    assert.ok(Array.isArray(all.body.data) && all.body.data.length >= 2);
    const idxPast = all.body.data!.findIndex((e) => e.id === pastEventId);
    const idxFirst = all.body.data!.findIndex((e) => e.id === event1Id);
    assert.ok(
      idxPast < idxFirst,
      "Events must be ordered by created_at descending",
    );

    // Case-insensitive search matching description
    const searchMatch = await req<Array<{ id: number }>>(
      "GET",
      `/events?search=uniquetoken_${RUN_ID}`,
    );
    assert.equal(searchMatch.status, 200);
    assert.equal(searchMatch.body.data?.length, 1);
    assert.equal(searchMatch.body.data?.[0].id, event1Id);

    // Empty search result
    const searchEmpty = await req<unknown[]>(
      "GET",
      `/events?search=NoSuchEvent_${RUN_ID}_XYZ`,
    );
    assert.equal(searchEmpty.status, 200);
    assert.deepEqual(searchEmpty.body.data, []);
  });

  await test("GET /events/:id -> 400 invalid id, 404 missing, 200 with nested organizer", async () => {
    const badId = await req("GET", "/events/not-a-number");
    assert.equal(badId.status, 400);

    const missing = await req("GET", "/events/99999999");
    assert.equal(missing.status, 404);

    const found = await req<{
      id: number;
      organizer: { id: number; name: string; email: string };
    }>("GET", `/events/${event1Id}`);
    assert.equal(found.status, 200);
    assertExactKeys(
      found.body.data,
      [
        "id",
        "title",
        "description",
        "category",
        "date",
        "location",
        "total_seats",
        "available_seats",
        "price",
        "organizer_id",
        "organizer",
        "created_at",
        "updated_at",
      ],
      "Single Event data",
    );
    assertExactKeys(
      found.body.data?.organizer,
      ["id", "name", "email"],
      "Nested organizer",
    );
    assert.equal(found.body.data?.organizer.id, orgAId);
  });

  await test("PATCH /events/:id -> 400 empty body, 404 before 403 on missing event, 403 for non-owner", async () => {
    const emptyBody = await req("PATCH", `/events/${event1Id}`, {
      token: orgAToken,
      body: {},
    });
    assert.equal(emptyBody.status, 400);

    // Critical spec rule: 404 MUST be returned before 403 even when caller is attendee
    const missingAsAtt = await req("PATCH", "/events/99999999", {
      token: attToken,
      body: { title: "Ghost" },
    });
    assert.equal(
      missingAsAtt.status,
      404,
      "Expected 404 before 403 for non-existent event",
    );

    const otherOrg = await req("PATCH", `/events/${event1Id}`, {
      token: orgBToken,
      body: { title: "Hijack" },
    });
    assert.equal(otherOrg.status, 403);

    const attAttempt = await req("PATCH", `/events/${event1Id}`, {
      token: attToken,
      body: { title: "Hijack" },
    });
    assert.equal(attAttempt.status, 403);
  });

  await test("PATCH /events/:id -> 200 partial update preserves available_seats and refreshes updated_at", async () => {
    await sleep(60);
    const updated = await req<{
      title: string;
      available_seats: number;
      updated_at: string;
    }>("PATCH", `/events/${event1Id}`, {
      token: orgAToken,
      body: { title: `TypeScript Masterclass ${RUN_ID}` },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data?.title, `TypeScript Masterclass ${RUN_ID}`);
    assert.equal(updated.body.data?.available_seats, 10);
    assert.ok(
      new Date(updated.body.data!.updated_at).getTime() >
        new Date(event1CreatedUpdatedAt).getTime(),
      "updated_at must refresh on event update",
    );
  });

  // =========================================================================
  // 8, 9, 10. BOOKINGS MODULE + SEAT RECALCULATION + CASCADE DELETE
  // =========================================================================
  await test("POST /bookings -> 400 validation, 404 missing event, 403 self-booking, 400 past event, 400 insufficient seats", async () => {
    const badQty = await req("POST", "/bookings", {
      token: attToken,
      body: { event_id: event1Id, tickets_booked: 0 },
    });
    assert.equal(badQty.status, 400);

    const missingEvent = await req("POST", "/bookings", {
      token: attToken,
      body: { event_id: 99999999, tickets_booked: 1 },
    });
    assert.equal(missingEvent.status, 404);

    const selfBook = await req("POST", "/bookings", {
      token: orgAToken,
      body: { event_id: event1Id, tickets_booked: 1 },
    });
    assert.equal(selfBook.status, 403);

    const pastBook = await req("POST", "/bookings", {
      token: attToken,
      body: { event_id: pastEventId, tickets_booked: 1 },
    });
    assert.equal(pastBook.status, 400);

    const tooMany = await req("POST", "/bookings", {
      token: attToken,
      body: { event_id: event1Id, tickets_booked: 11 },
    });
    assert.equal(tooMany.status, 400);
  });

  await test("POST /bookings -> 201 attendee books 4 tickets (exact shape, total_price '6000.00', seats drop to 6)", async () => {
    const res = await req<{
      id: number;
      event_id: number;
      attendee_id: number;
      tickets_booked: number;
      total_price: string;
      status: string;
      created_at: string;
      updated_at: string;
    }>("POST", "/bookings", {
      token: attToken,
      body: { event_id: event1Id, tickets_booked: 4 },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assertExactKeys(
      res.body.data,
      [
        "id",
        "event_id",
        "attendee_id",
        "tickets_booked",
        "total_price",
        "status",
        "created_at",
        "updated_at",
      ],
      "Booking data",
    );
    assert.equal(res.body.data?.attendee_id, attId);
    assert.equal(res.body.data?.total_price, "6000.00");
    assert.equal(res.body.data?.status, "confirmed");
    attBooking1Id = res.body.data!.id;

    const ev = await req<{ available_seats: number }>(
      "GET",
      `/events/${event1Id}`,
    );
    assert.equal(ev.body.data?.available_seats, 6);
  });

  await test("POST /bookings -> 201 Organizer B can book Organizer A's event (2 tickets, seats drop to 4)", async () => {
    const res = await req<{ id: number; total_price: string }>(
      "POST",
      "/bookings",
      {
        token: orgBToken,
        body: { event_id: event1Id, tickets_booked: 2 },
      },
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.data?.total_price, "3000.00");
    orgBBooking1Id = res.body.data!.id;

    const ev = await req<{ available_seats: number }>(
      "GET",
      `/events/${event1Id}`,
    );
    assert.equal(ev.body.data?.available_seats, 4);
  });

  await test("PATCH /events/:id -> 400 when total_seats < sold (6), 200 recalculates available_seats & preserves old booking prices", async () => {
    const tooLow = await req("PATCH", `/events/${event1Id}`, {
      token: orgAToken,
      body: { total_seats: 5 },
    });
    assert.equal(tooLow.status, 400);

    const raised = await req<{
      total_seats: number;
      available_seats: number;
      price: string;
    }>("PATCH", `/events/${event1Id}`, {
      token: orgAToken,
      body: { total_seats: 12, price: 2000.0 },
    });
    assert.equal(raised.status, 200);
    assert.equal(raised.body.data?.total_seats, 12);
    assert.equal(raised.body.data?.available_seats, 6); // 12 total - 6 sold
    assert.equal(raised.body.data?.price, "2000.00");
  });

  await test("GET /bookings -> 200 exact nested event shape & historical total_price unchanged ('6000.00')", async () => {
    const res = await req<
      Array<{
        id: number;
        event: { id: number; title: string; date: string; location: string };
        tickets_booked: number;
        total_price: string;
        status: string;
        created_at: string;
      }>
    >("GET", "/bookings", { token: attToken });

    assert.equal(res.status, 200);
    assert.equal(res.body.data?.length, 1);
    const item = res.body.data![0];
    assertExactKeys(
      item,
      ["id", "event", "tickets_booked", "total_price", "status", "created_at"],
      "User booking list item",
    );
    assertExactKeys(
      item.event,
      ["id", "title", "date", "location"],
      "Nested event",
    );
    assert.equal(item.total_price, "6000.00");
  });

  await test("DELETE /events/:id -> 404 before 403, 403 non-owner, 400 blocked while confirmed bookings exist", async () => {
    const missingAsAtt = await req("DELETE", "/events/99999999", {
      token: attToken,
    });
    assert.equal(missingAsAtt.status, 404, "Expected 404 before 403 on DELETE");

    const nonOwner = await req("DELETE", `/events/${event1Id}`, {
      token: orgBToken,
    });
    assert.equal(nonOwner.status, 403);

    const blocked = await req("DELETE", `/events/${event1Id}`, {
      token: orgAToken,
    });
    assert.equal(blocked.status, 400);
  });

  await test("PATCH /bookings/:id/cancel -> 400 invalid id, 404 missing, 403 non-owner", async () => {
    const badId = await req("PATCH", "/bookings/abc/cancel", {
      token: attToken,
    });
    assert.equal(badId.status, 400);

    const missing = await req("PATCH", "/bookings/99999999/cancel", {
      token: attToken,
    });
    assert.equal(missing.status, 404);

    const wrongUser = await req("PATCH", `/bookings/${attBooking1Id}/cancel`, {
      token: orgAToken,
    });
    assert.equal(wrongUser.status, 403);
  });

  await test("PATCH /bookings/:id/cancel -> 200 cancels booking, restores seats (+4 -> 10), refreshes updated_at; second cancel -> 409", async () => {
    await sleep(60);
    const cancelRes = await req<{
      id: number;
      status: string;
      created_at: string;
      updated_at: string;
    }>("PATCH", `/bookings/${attBooking1Id}/cancel`, { token: attToken });

    assert.equal(cancelRes.status, 200);
    assertExactKeys(
      cancelRes.body.data,
      [
        "id",
        "event_id",
        "attendee_id",
        "tickets_booked",
        "total_price",
        "status",
        "created_at",
        "updated_at",
      ],
      "Cancel booking data",
    );
    assert.equal(cancelRes.body.data?.status, "cancelled");
    assert.ok(
      new Date(cancelRes.body.data!.updated_at).getTime() >
        new Date(cancelRes.body.data!.created_at).getTime(),
      "updated_at must refresh on cancellation",
    );

    const ev = await req<{ available_seats: number }>(
      "GET",
      `/events/${event1Id}`,
    );
    assert.equal(ev.body.data?.available_seats, 10);

    const doubleCancel = await req(
      "PATCH",
      `/bookings/${attBooking1Id}/cancel`,
      {
        token: attToken,
      },
    );
    assert.equal(doubleCancel.status, 409);
  });

  await test("PATCH /bookings/:id/cancel -> 400 when event date has already passed", async () => {
    // Create future event, book it, move event date into the past, then try cancelling
    const ev2 = await req<{ id: number }>("POST", "/events", {
      token: orgAToken,
      body: {
        title: `Soon Started Event ${RUN_ID}`,
        description: "Tests past-event cancel block",
        category: "music",
        date: FUTURE_DATE,
        location: "Stage A",
        total_seats: 5,
        price: 100,
      },
    });
    assert.equal(ev2.status, 201);
    event2Id = ev2.body.data!.id;

    const bk2 = await req<{ id: number }>("POST", "/bookings", {
      token: attToken,
      body: { event_id: event2Id, tickets_booked: 1 },
    });
    assert.equal(bk2.status, 201);
    attBooking2Id = bk2.body.data!.id;

    const moveToPast = await req("PATCH", `/events/${event2Id}`, {
      token: orgAToken,
      body: { date: PAST_DATE },
    });
    assert.equal(moveToPast.status, 200);

    const lateCancel = await req("PATCH", `/bookings/${attBooking2Id}/cancel`, {
      token: attToken,
    });
    assert.equal(lateCancel.status, 400);
  });

  await test("DELETE /events/:id -> 200 deletes event with only cancelled bookings (data: null) & cascade-deletes bookings", async () => {
    // Cancel Organizer B's remaining confirmed booking on Event 1
    const cancelB = await req("PATCH", `/bookings/${orgBBooking1Id}/cancel`, {
      token: orgBToken,
    });
    assert.equal(cancelB.status, 200);

    // Delete Event 1 (now has 2 cancelled bookings, 0 confirmed)
    const delRes = await req<null>("DELETE", `/events/${event1Id}`, {
      token: orgAToken,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.success, true);
    assert.equal(delRes.body.data, null);

    // Verify event is gone
    const checkEvent = await req("GET", `/events/${event1Id}`);
    assert.equal(checkEvent.status, 404);

    // Verify Attendee's cancelled booking for Event 1 was cascade-deleted
    const attBookings = await req<Array<{ id: number }>>("GET", "/bookings", {
      token: attToken,
    });
    assert.equal(attBookings.status, 200);
    assert.equal(
      attBookings.body.data?.some((b) => b.id === attBooking1Id),
      false,
      "Cancelled booking should have been cascade-deleted with its event",
    );

    // Cleanup pastEventId (no bookings)
    const delPast = await req("DELETE", `/events/${pastEventId}`, {
      token: orgAToken,
    });
    assert.equal(delPast.status, 200);
  });

  await test("Unknown route -> 404 standard error envelope", async () => {
    const res = await req("GET", "/does-not-exist");
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
  });

  // =========================================================================
  // SUMMARY
  // =========================================================================
  console.log(`\n----------------------------------------`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log(`----------------------------------------\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
