
      import { createRequire } from 'module';
      const require = createRequire(import.meta.url);
    

// src/app.ts
import express from "express";
import cors from "cors";

// src/utils/AppError.ts
var AppError = class _AppError extends Error {
  statusCode;
  errors;
  constructor(message, statusCode, errors) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    Object.setPrototypeOf(this, _AppError.prototype);
  }
};

// src/middleware/error.middleware.ts
import { ZodError } from "zod";
var errorHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation Error",
      errors: err.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        message: issue.message
      }))
    });
    return;
  }
  if (err instanceof AppError) {
    const payload = {
      success: false,
      message: err.message
    };
    if (err.errors) {
      payload.errors = err.errors;
    }
    res.status(err.statusCode).json(payload);
    return;
  }
  if (err instanceof SyntaxError && "status" in err && err.status === 400) {
    res.status(400).json({
      success: false,
      message: "Invalid JSON payload"
    });
    return;
  }
  const pgErr = err;
  if (pgErr?.code === "23505") {
    res.status(409).json({ success: false, message: "Resource already exists" });
    return;
  }
  if (pgErr?.code === "22P02" || pgErr?.code === "23514" || pgErr?.code === "23503") {
    res.status(400).json({ success: false, message: "Invalid request data" });
    return;
  }
  console.error("Unhandled error:", err);
  res.status(500).json({
    success: false,
    message: "Internal server error"
  });
};

// src/modules/auth/auth.route.ts
import { Router } from "express";

// src/middleware/validate.middleware.ts
var validateBody = (schema) => {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(result.error);
    }
    req.body = result.data;
    next();
  };
};
var parseIdParam = (rawId, label = "ID") => {
  const str = String(rawId ?? "");
  if (!/^\d+$/.test(str)) {
    throw new AppError(`Invalid ${label}`, 400);
  }
  const id = Number(str);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}`, 400);
  }
  return id;
};

// src/modules/auth/auth.service.ts
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

// src/config/env.ts
import dotenv from "dotenv";
import { z } from "zod";
dotenv.config();
var envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5e3),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  JWT_EXPIRES_IN: z.string().default("7d")
});
var parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    z.flattenError(parsed.error).fieldErrors
  );
  process.exit(1);
}
var env = parsed.data;

// src/config/db.ts
import { Pool } from "pg";
var dbUrl = new URL(env.DATABASE_URL);
var usesSsl = dbUrl.searchParams.get("sslmode") === "require" || dbUrl.hostname.endsWith("neon.tech");
dbUrl.searchParams.delete("sslmode");
dbUrl.searchParams.delete("channel_binding");
var pool = new Pool({
  connectionString: dbUrl.toString(),
  ssl: usesSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 3e4,
  connectionTimeoutMillis: 15e3
});
pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err.message);
});

// src/modules/auth/auth.repository.ts
var authRepository = {
  async findByEmail(email) {
    const result = await pool.query(
      `SELECT id, name, email, password, role, created_at, updated_at
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [email]
    );
    return result.rows[0] ?? null;
  },
  async createUser(params) {
    const result = await pool.query(
      `INSERT INTO users (name, email, password, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, created_at, updated_at`,
      [params.name, params.email, params.passwordHash, params.role]
    );
    const user = result.rows[0];
    if (!user) {
      throw new Error("Failed to create user");
    }
    return user;
  }
};

// src/modules/auth/auth.service.ts
var BCRYPT_SALT_ROUNDS = 10;
var INVALID_CREDENTIALS_MSG = "Invalid email or password";
var authService = {
  async signup(input) {
    const existingUser = await authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new AppError("Email is already registered", 409);
    }
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);
    try {
      return await authRepository.createUser({
        name: input.name,
        email: input.email,
        passwordHash,
        role: input.role
      });
    } catch (err) {
      if (err?.code === "23505") {
        throw new AppError("Email is already registered", 409);
      }
      throw err;
    }
  },
  async login(input) {
    const user = await authRepository.findByEmail(input.email);
    if (!user) {
      throw new AppError(INVALID_CREDENTIALS_MSG, 401);
    }
    const isPasswordValid = await bcrypt.compare(input.password, user.password);
    if (!isPasswordValid) {
      throw new AppError(INVALID_CREDENTIALS_MSG, 401);
    }
    const token = jwt.sign({ id: user.id, role: user.role }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN
    });
    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    };
  }
};

// src/modules/auth/auth.controller.ts
var authController = {
  async signup(req, res) {
    const user = await authService.signup(req.body);
    res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: user
    });
  },
  async login(req, res) {
    const result = await authService.login(req.body);
    res.status(200).json({
      success: true,
      message: "Login successful",
      data: result
    });
  }
};

// src/modules/auth/auth.validation.ts
import { z as z2 } from "zod";
var signupSchema = z2.object({
  name: z2.string().trim().min(1, "Name is required").max(255, "Name is too long"),
  email: z2.string().trim().email("Valid email is required").max(255, "Email is too long"),
  password: z2.string().min(6, "Password must be at least 6 characters"),
  role: z2.enum(["attendee", "organizer"]).default("attendee")
});
var loginSchema = z2.object({
  email: z2.string().trim().email("Valid email is required"),
  password: z2.string().min(1, "Password is required")
});

// src/modules/auth/auth.route.ts
var router = Router();
router.post("/signup", validateBody(signupSchema), authController.signup);
router.post("/login", validateBody(loginSchema), authController.login);
var auth_route_default = router;

// src/modules/event/event.route.ts
import { Router as Router2 } from "express";

// src/middleware/auth.middleware.ts
import jwt2 from "jsonwebtoken";
var authenticate = (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== "string") {
    return next(new AppError("Authentication token is required", 401));
  }
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
  if (!token) {
    return next(new AppError("Authentication token is required", 401));
  }
  try {
    const decoded = jwt2.verify(token, env.JWT_SECRET);
    if (typeof decoded.id !== "number" || decoded.role !== "attendee" && decoded.role !== "organizer") {
      return next(new AppError("Invalid authentication token", 401));
    }
    req.user = { id: decoded.id, role: decoded.role };
    next();
  } catch {
    next(new AppError("Invalid or expired authentication token", 401));
  }
};
var requireRole = (...roles) => {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError("Authentication required", 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError("You do not have permission to perform this action", 403)
      );
    }
    next();
  };
};

// src/modules/event/event.repository.ts
var UPDATABLE_COLUMNS = [
  "title",
  "description",
  "category",
  "date",
  "location",
  "total_seats",
  "available_seats",
  "price"
];
var eventRepository = {
  async create(params, db = pool) {
    const result = await db.query(
      `INSERT INTO events (
         title, description, category, date, location,
         total_seats, available_seats, price, organizer_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8)
       RETURNING
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at`,
      [
        params.title,
        params.description,
        params.category,
        params.date,
        params.location,
        params.total_seats,
        params.price,
        params.organizer_id
      ]
    );
    return result.rows[0];
  },
  async findAll(search, db = pool) {
    if (search && search.length > 0) {
      const result2 = await db.query(
        `SELECT
           id, title, description, category, date, location,
           total_seats, available_seats, price, organizer_id,
           created_at, updated_at
         FROM events
         WHERE title ILIKE $1 OR description ILIKE $1
         ORDER BY created_at DESC`,
        [`%${search}%`]
      );
      return result2.rows;
    }
    const result = await db.query(
      `SELECT
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at
       FROM events
       ORDER BY created_at DESC`
    );
    return result.rows;
  },
  async findByIdWithOrganizer(id, db = pool) {
    const result = await db.query(
      `SELECT
         e.id, e.title, e.description, e.category, e.date, e.location,
         e.total_seats, e.available_seats, e.price, e.organizer_id,
         e.created_at, e.updated_at,
         u.id AS organizer_user_id,
         u.name AS organizer_name,
         u.email AS organizer_email
       FROM events e
       JOIN users u ON u.id = e.organizer_id
       WHERE e.id = $1
       LIMIT 1`,
      [id]
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      date: row.date,
      location: row.location,
      total_seats: row.total_seats,
      available_seats: row.available_seats,
      price: row.price,
      organizer_id: row.organizer_id,
      organizer: {
        id: row.organizer_user_id,
        name: row.organizer_name,
        email: row.organizer_email
      },
      created_at: row.created_at,
      updated_at: row.updated_at
    };
  },
  async findByIdForUpdate(id, client) {
    const result = await client.query(
      `SELECT
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    return result.rows[0] ?? null;
  },
  async getConfirmedTicketsSold(eventId, db = pool) {
    const result = await db.query(
      `SELECT COALESCE(SUM(tickets_booked), 0)::int AS sold
       FROM bookings
       WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId]
    );
    return result.rows[0].sold;
  },
  async hasConfirmedBookings(eventId, db = pool) {
    const result = await db.query(
      `SELECT EXISTS (
         SELECT 1
         FROM bookings
         WHERE event_id = $1 AND status = 'confirmed'
       ) AS has_confirmed`,
      [eventId]
    );
    return result.rows[0].has_confirmed;
  },
  async updateDynamic(id, fields, db = pool) {
    const setClauses = [];
    const values = [];
    for (const column of UPDATABLE_COLUMNS) {
      const value = fields[column];
      if (value !== void 0) {
        values.push(value);
        setClauses.push(`${column} = $${values.length}`);
      }
    }
    setClauses.push(`updated_at = NOW()`);
    values.push(id);
    const idPlaceholder = `$${values.length}`;
    const result = await db.query(
      `UPDATE events
       SET ${setClauses.join(", ")}
       WHERE id = ${idPlaceholder}
       RETURNING
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at`,
      values
    );
    return result.rows[0];
  },
  async deleteById(id, db = pool) {
    await db.query(`DELETE FROM events WHERE id = $1`, [id]);
  }
};

// src/modules/event/event.service.ts
var eventService = {
  async createEvent(input, organizerId) {
    return eventRepository.create({
      ...input,
      organizer_id: organizerId
    });
  },
  async getAllEvents(search) {
    const normalizedSearch = search?.trim();
    return eventRepository.findAll(normalizedSearch);
  },
  async getEventById(eventId) {
    const event = await eventRepository.findByIdWithOrganizer(eventId);
    if (!event) {
      throw new AppError("Event not found", 404);
    }
    return event;
  },
  async updateEvent(eventId, input, user) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await eventRepository.findByIdForUpdate(eventId, client);
      if (!existing) {
        throw new AppError("Event not found", 404);
      }
      if (user.role !== "organizer" || existing.organizer_id !== user.id) {
        throw new AppError(
          "You do not have permission to update this event",
          403
        );
      }
      const fieldsToUpdate = { ...input };
      if (input.total_seats !== void 0) {
        const soldTickets = await eventRepository.getConfirmedTicketsSold(
          eventId,
          client
        );
        const newAvailableSeats = input.total_seats - soldTickets;
        if (newAvailableSeats < 0) {
          throw new AppError(
            `total_seats (${input.total_seats}) cannot be less than confirmed tickets already sold (${soldTickets})`,
            400
          );
        }
        fieldsToUpdate.available_seats = newAvailableSeats;
      }
      const updated = await eventRepository.updateDynamic(
        eventId,
        fieldsToUpdate,
        client
      );
      await client.query("COMMIT");
      return updated;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
  async deleteEvent(eventId, user) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await eventRepository.findByIdForUpdate(eventId, client);
      if (!existing) {
        throw new AppError("Event not found", 404);
      }
      if (user.role !== "organizer" || existing.organizer_id !== user.id) {
        throw new AppError(
          "You do not have permission to delete this event",
          403
        );
      }
      const hasConfirmed = await eventRepository.hasConfirmedBookings(
        eventId,
        client
      );
      if (hasConfirmed) {
        throw new AppError(
          "Cannot delete an event that has confirmed bookings",
          400
        );
      }
      await eventRepository.deleteById(eventId, client);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
};

// src/modules/event/event.controller.ts
var eventController = {
  async createEvent(req, res) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }
    const event = await eventService.createEvent(
      req.body,
      req.user.id
    );
    res.status(201).json({
      success: true,
      message: "Event created successfully",
      data: event
    });
  },
  async getAllEvents(req, res) {
    const search = typeof req.query.search === "string" ? req.query.search : void 0;
    const events = await eventService.getAllEvents(search);
    res.status(200).json({
      success: true,
      message: "Events retrieved successfully",
      data: events
    });
  },
  async getEventById(req, res) {
    const eventId = parseIdParam(req.params.id, "event ID");
    const event = await eventService.getEventById(eventId);
    res.status(200).json({
      success: true,
      message: "Event retrieved successfully",
      data: event
    });
  },
  async updateEvent(req, res) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }
    const eventId = parseIdParam(req.params.id, "event ID");
    const updated = await eventService.updateEvent(
      eventId,
      req.body,
      req.user
    );
    res.status(200).json({
      success: true,
      message: "Event updated successfully",
      data: updated
    });
  },
  async deleteEvent(req, res) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }
    const eventId = parseIdParam(req.params.id, "event ID");
    await eventService.deleteEvent(eventId, req.user);
    res.status(200).json({
      success: true,
      message: "Event deleted successfully",
      data: null
    });
  }
};

// src/modules/event/event.validation.ts
import { z as z3 } from "zod";
var validDateString = z3.string().trim().min(1, "Date is required").refine((val) => !Number.isNaN(Date.parse(val)), {
  message: "Date must be a valid ISO date string"
});
var validPrice = z3.number({ message: "Price must be a number" }).finite("Price must be a finite number").min(0, "Price must be 0 or greater").refine((val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6, {
  message: "Price can have at most 2 decimal places"
});
var baseEventFields = {
  title: z3.string().trim().min(1, "Title is required").max(255, "Title is too long"),
  description: z3.string().trim().min(1, "Description is required"),
  category: z3.string().trim().min(1, "Category is required").max(100, "Category is too long"),
  date: validDateString,
  location: z3.string().trim().min(1, "Location is required").max(255, "Location is too long"),
  total_seats: z3.number({ message: "total_seats must be a number" }).int("total_seats must be an integer").positive("total_seats must be greater than 0"),
  price: validPrice
};
var createEventSchema = z3.object(baseEventFields);
var updateEventSchema = z3.object({
  title: baseEventFields.title.optional(),
  description: baseEventFields.description.optional(),
  category: baseEventFields.category.optional(),
  date: baseEventFields.date.optional(),
  location: baseEventFields.location.optional(),
  total_seats: baseEventFields.total_seats.optional(),
  price: baseEventFields.price.optional()
}).refine((data) => Object.keys(data).length > 0, {
  message: "At least one updatable field is required"
});

// src/modules/event/event.route.ts
var router2 = Router2();
router2.get("/", eventController.getAllEvents);
router2.get("/:id", eventController.getEventById);
router2.post(
  "/",
  authenticate,
  requireRole("organizer"),
  validateBody(createEventSchema),
  eventController.createEvent
);
router2.patch(
  "/:id",
  authenticate,
  validateBody(updateEventSchema),
  eventController.updateEvent
);
router2.delete("/:id", authenticate, eventController.deleteEvent);
var event_route_default = router2;

// src/modules/booking/booking.route.ts
import { Router as Router3 } from "express";

// src/modules/booking/booking.repository.ts
var bookingRepository = {
  async decrementEventSeats(eventId, tickets, client) {
    const result = await client.query(
      `UPDATE events
       SET available_seats = available_seats - $1,
           updated_at = NOW()
       WHERE id = $2 AND available_seats >= $1`,
      [tickets, eventId]
    );
    return (result.rowCount ?? 0) > 0;
  },
  async incrementEventSeats(eventId, tickets, client) {
    await client.query(
      `UPDATE events
       SET available_seats = available_seats + $1,
           updated_at = NOW()
       WHERE id = $2`,
      [tickets, eventId]
    );
  },
  async createBooking(params, client) {
    const result = await client.query(
      `INSERT INTO bookings (event_id, attendee_id, tickets_booked, total_price, status)
       VALUES ($1, $2, $3, $4, 'confirmed')
       RETURNING
         id, event_id, attendee_id, tickets_booked,
         total_price, status, created_at, updated_at`,
      [
        params.event_id,
        params.attendee_id,
        params.tickets_booked,
        params.total_price
      ]
    );
    return result.rows[0];
  },
  async findByUserId(userId, db = pool) {
    const result = await db.query(
      `SELECT
         b.id,
         b.tickets_booked,
         b.total_price,
         b.status,
         b.created_at,
         e.id AS event_id,
         e.title AS event_title,
         e.date AS event_date,
         e.location AS event_location
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       WHERE b.attendee_id = $1
       ORDER BY b.created_at DESC, b.id DESC`,
      [userId]
    );
    return result.rows.map((row) => ({
      id: row.id,
      event: {
        id: row.event_id,
        title: row.event_title,
        date: row.event_date,
        location: row.event_location
      },
      tickets_booked: row.tickets_booked,
      total_price: row.total_price,
      status: row.status,
      created_at: row.created_at
    }));
  },
  async findByIdForUpdate(bookingId, client) {
    const result = await client.query(
      `SELECT
         id, event_id, attendee_id, tickets_booked,
         total_price, status, created_at, updated_at
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [bookingId]
    );
    return result.rows[0] ?? null;
  },
  async markCancelled(bookingId, client) {
    const result = await client.query(
      `UPDATE bookings
       SET status = 'cancelled',
           updated_at = NOW()
       WHERE id = $1
       RETURNING
         id, event_id, attendee_id, tickets_booked,
         total_price, status, created_at, updated_at`,
      [bookingId]
    );
    return result.rows[0];
  }
};

// src/modules/booking/booking.service.ts
var calculateTotalPrice = (unitPrice, tickets) => {
  const unitCents = Math.round(Number(unitPrice) * 100);
  const totalCents = unitCents * tickets;
  return (totalCents / 100).toFixed(2);
};
var bookingService = {
  async createBooking(input, userId) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const event = await eventRepository.findByIdForUpdate(
        input.event_id,
        client
      );
      if (!event) {
        throw new AppError("Event not found", 404);
      }
      if (event.organizer_id === userId) {
        throw new AppError(
          "Organizers cannot book tickets for their own events",
          403
        );
      }
      if (new Date(event.date).getTime() <= Date.now()) {
        throw new AppError(
          "Cannot book tickets for an event that has already passed",
          400
        );
      }
      if (event.available_seats < input.tickets_booked) {
        throw new AppError("Insufficient available seats for this event", 400);
      }
      const totalPrice = calculateTotalPrice(event.price, input.tickets_booked);
      const decremented = await bookingRepository.decrementEventSeats(
        event.id,
        input.tickets_booked,
        client
      );
      if (!decremented) {
        throw new AppError("Insufficient available seats for this event", 400);
      }
      const booking = await bookingRepository.createBooking(
        {
          event_id: event.id,
          attendee_id: userId,
          tickets_booked: input.tickets_booked,
          total_price: totalPrice
        },
        client
      );
      await client.query("COMMIT");
      return booking;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
  async getUserBookings(userId) {
    return bookingRepository.findByUserId(userId);
  },
  async cancelBooking(bookingId, userId) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const booking = await bookingRepository.findByIdForUpdate(
        bookingId,
        client
      );
      if (!booking) {
        throw new AppError("Booking not found", 404);
      }
      if (booking.attendee_id !== userId) {
        throw new AppError(
          "You do not have permission to cancel this booking",
          403
        );
      }
      if (booking.status === "cancelled") {
        throw new AppError("Booking is already cancelled", 409);
      }
      const event = await eventRepository.findByIdForUpdate(
        booking.event_id,
        client
      );
      if (!event) {
        throw new AppError("Associated event not found", 404);
      }
      if (new Date(event.date).getTime() <= Date.now()) {
        throw new AppError(
          "Cannot cancel a booking after the event has already started",
          400
        );
      }
      const cancelledBooking = await bookingRepository.markCancelled(
        booking.id,
        client
      );
      await bookingRepository.incrementEventSeats(
        booking.event_id,
        booking.tickets_booked,
        client
      );
      await client.query("COMMIT");
      return cancelledBooking;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
};

// src/modules/booking/booking.controller.ts
var bookingController = {
  async createBooking(req, res) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }
    const booking = await bookingService.createBooking(
      req.body,
      req.user.id
    );
    res.status(201).json({
      success: true,
      message: "Tickets booked successfully",
      data: booking
    });
  },
  async getUserBookings(req, res) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }
    const bookings = await bookingService.getUserBookings(req.user.id);
    res.status(200).json({
      success: true,
      message: "Bookings retrieved successfully",
      data: bookings
    });
  },
  async cancelBooking(req, res) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }
    const bookingId = parseIdParam(req.params.id, "booking ID");
    const cancelled = await bookingService.cancelBooking(
      bookingId,
      req.user.id
    );
    res.status(200).json({
      success: true,
      message: "Booking cancelled successfully",
      data: cancelled
    });
  }
};

// src/modules/booking/booking.validation.ts
import { z as z4 } from "zod";
var createBookingSchema = z4.object({
  event_id: z4.number({ message: "event_id must be a number" }).int("event_id must be an integer").positive("event_id must be greater than 0"),
  tickets_booked: z4.number({ message: "tickets_booked must be a number" }).int("tickets_booked must be an integer").min(1, "Must be at least 1")
});

// src/modules/booking/booking.route.ts
var router3 = Router3();
router3.use(authenticate);
router3.post(
  "/",
  validateBody(createBookingSchema),
  bookingController.createBooking
);
router3.get("/", bookingController.getUserBookings);
router3.patch("/:id/cancel", bookingController.cancelBooking);
var booking_route_default = router3;

// src/app.ts
var app = express();
app.use(cors());
app.use(express.json());
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "EventHive API is running on the server."
  });
});
app.use("/api/v1/auth", auth_route_default);
app.use("/api/v1/events", event_route_default);
app.use("/api/v1/bookings", booking_route_default);
app.use((_req, _res, next) => {
  next(new AppError("Route not found", 404));
});
app.use(errorHandler);
var app_default = app;

// src/server.ts
var startServer = async () => {
  try {
    await pool.query("SELECT 1");
    console.log("Connected to PostgreSQL");
    app_default.listen(env.PORT, () => {
      console.log(`EventHive API running on port ${env.PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
};
startServer();
//# sourceMappingURL=server.js.map