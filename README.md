# EventHive API

EventHive is a backend REST API for managing community events, ticket reservations, and seat inventory. Built with **Node.js**, **Express 5**, **TypeScript (strict mode)**, and **PostgreSQL** using raw parameterized SQL—no ORMs, no magic abstractions, just predictable queries and strict transactional integrity.

---

## Key Features

- **Role-Based Access Control (RBAC):** Supports `attendee` and `organizer` roles via JWT authentication. Organizers can manage their own events and book tickets to *other* organizers' events, while self-booking is blocked (`403`).
- **Concurrency-Safe Seat Inventory:** Ticket bookings, cancellations, and event capacity updates run inside PostgreSQL transactions using `SELECT ... FOR UPDATE` row locks so available seats never go negative or drift under concurrent requests.
- **Database-Level Guardrails:** Every core invariant (`total_seats > 0`, `0 <= available_seats <= total_seats`, unique emails, valid status enums, cascade cleanup of cancelled bookings, and automatic `updated_at` timestamps) is enforced both in application logic and directly in PostgreSQL constraints and triggers.
- **Dynamic Search & Partial Updates:** Case-insensitive `ILIKE` search across event titles and descriptions, plus dynamically built parameterized `PATCH` queries that recalculate available seats whenever capacity changes.
- **Consistent Error Handling:** Centralized Express 5 error middleware powered by a custom `AppError` class and Zod validation—never leaking stack traces or raw database errors.

---

## Tech Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Runtime** | Node.js (22.x / 24.x LTS) | Modern ES2022 target |
| **Language** | TypeScript | `strict: true` enabled across the entire codebase |
| **Framework** | Express 5.x | Native async error forwarding |
| **Database** | PostgreSQL (`pg` Pool) | Raw parameterized SQL (`$1, $2`), zero ORM overhead |
| **Auth & Security** | `bcrypt` & `jsonwebtoken` | 10 bcrypt salt rounds; signed JWTs (`{ id, role }`) |
| **Validation** | Zod | Strict request payload and environment validation |

---

## Architecture & Folder Structure

The codebase follows a **feature-based layered architecture** (`route → controller → service → repository`). Routes handle middleware and validation, controllers handle HTTP request/response formatting, services own business rules and transactions, and repositories execute parameterized SQL.

```text
eventhive/
├── README.md
├── package.json
├── tsconfig.json
└── src/
    ├── app.ts                      # Express app setup, routes, 404 & error middleware
    ├── server.ts                   # DB connection check and server bootstrap
    ├── config/
    │   ├── db.ts                   # PostgreSQL connection pool
    │   └── env.ts                  # Zod-validated environment variables
    ├── db/
    │   └── schema.sql              # Tables, CHECK constraints, FKs, and triggers
    ├── middleware/
    │   ├── auth.middleware.ts      # JWT verification & role checks
    │   ├── error.middleware.ts     # Centralized error formatter
    │   └── validate.middleware.ts  # Zod body validator & numeric ID parser
    ├── types/
    │   └── express.d.ts            # Express Request augmentation for req.user
    ├── utils/
    │   └── AppError.ts             # Custom operational error class
    └── modules/
        ├── auth/                   # Signup & login
        ├── event/                  # Event CRUD, search, seat recalculation
        └── booking/                # Transactional booking, history, cancellation
```

---

## Getting Started

### Prerequisites

- **Node.js** `v22.x` or `v24.x`
- **PostgreSQL** `v14+`

### 1. Clone and Install

```bash
git clone <your-repo-url>
cd eventhive
npm install
```

### 2. Configure Environment Variables

Create a `.env` file in the project root:

```env
PORT=5000
DATABASE_URL=postgresql://postgres:your_password@localhost:5432/eventhive
JWT_SECRET=replace_with_a_strong_random_secret
JWT_EXPIRES_IN=7d
```

### 3. Initialize the Database

Create the PostgreSQL database and apply the schema (tables, constraints, and `updated_at` triggers):

```bash
createdb eventhive
psql "$DATABASE_URL" -f src/db/schema.sql
```

### 4. Run the Server

```bash
# Development mode (hot reload with tsx)
npm run dev

# Production build & run
npm run build
npm start
```

The API will be available at `http://localhost:5000/api/v1`.

---

## Authentication

Protected endpoints expect a signed JWT in the `Authorization` header. Both formats are accepted:

```http
Authorization: Bearer <JWT_TOKEN>
```
or
```http
Authorization: <JWT_TOKEN>
```

Decoded tokens attach `{ id, role }` to `req.user`. Missing, malformed, or expired tokens return `401 Unauthorized`; valid tokens lacking permissions return `403 Forbidden`.

---

## API Reference

Base URL: `/api/v1`

### Authentication

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/signup` | Public | Register a new `attendee` (default) or `organizer`. Returns `201`. |
| `POST` | `/auth/login` | Public | Authenticate with email and password. Returns JWT + user profile (`200`). |

### Events

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/events` | Organizer | Create a new event (`available_seats` initializes to `total_seats`). Returns `201`. |
| `GET` | `/events` | Public | List all events newest first. Supports `?search=<term>` (`ILIKE` on title/description). |
| `GET` | `/events/:id` | Public | Fetch a single event along with nested `organizer` details. |
| `PATCH` | `/events/:id` | Event Owner | Partially update event fields. Recalculates `available_seats` if `total_seats` changes. |
| `DELETE` | `/events/:id` | Event Owner | Delete an event. Blocked with `400` if confirmed bookings exist; cascades cancelled ones. |

### Bookings

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/bookings` | Authenticated | Book tickets for an upcoming event. Deducts seats and computes `total_price`. Returns `201`. |
| `GET` | `/bookings` | Authenticated | List the logged-in user's bookings (newest first) with nested `event` summaries. |
| `PATCH` | `/bookings/:id/cancel` | Booking Owner | Cancel a confirmed booking before the event starts and restore seats. Returns `200`. |

---

## Response Format

Every endpoint follows a predictable envelope.

**Success (`200 OK` / `201 Created`)**
```json
{
  "success": true,
  "message": "Tickets booked successfully",
  "data": {
    "id": 1,
    "event_id": 1,
    "attendee_id": 2,
    "tickets_booked": 2,
    "total_price": "3000.00",
    "status": "confirmed",
    "created_at": "2026-11-15T11:15:00.000Z",
    "updated_at": "2026-11-15T11:15:00.000Z"
  }
}
```

**Error (`4xx` / `5xx`)**
```json
{
  "success": false,
  "message": "Validation Error",
  "errors": [
    {
      "field": "tickets_booked",
      "message": "Must be at least 1"
    }
  ]
}
```

### HTTP Status Codes

- `200 OK` — Successful read, update, cancellation, or deletion
- `201 Created` — Successful signup, event creation, or ticket booking
- `400 Bad Request` — Validation error, invalid ID, insufficient seats, past event, capacity below sold tickets, or deleting an event with confirmed bookings
- `401 Unauthorized` — Missing, expired, or invalid JWT, or invalid login credentials
- `403 Forbidden` — Insufficient role, modifying another user's resource, or organizer booking their own event
- `404 Not Found` — Requested route, event, or booking does not exist
- `409 Conflict` — Email already registered, or cancelling an already cancelled booking
- `500 Internal Server Error` — Unexpected server failure

---

## Engineering Decisions Worth Noting

- **Existence before Ownership (`404` before `403`):** On resource-scoped routes (`PATCH/DELETE /events/:id` and `PATCH /bookings/:id/cancel`), the service checks if the record exists before evaluating ownership or role permissions.
- **Exact Currency Precision:** Prices are stored as PostgreSQL `NUMERIC(10, 2)` and calculated in integer cents before saving, avoiding JavaScript floating-point drift while returning exact `"1500.00"` decimal strings.
- **Historical Price Stability:** Updating an event's `price` only applies to new bookings; existing bookings retain their original `total_price`.
- **Same Login Failure Message:** Login intentionally returns the same `401` error for both unknown emails and wrong passwords to avoid account enumeration.

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the development server with file watching (`tsx watch`) |
| `npm run build` | Type-check and compile TypeScript into `dist/` |
| `npm start` | Run the compiled production build from `dist/server.js` |
| `npm test` | Run API verification tests (`scripts/verify-api.ts`) |