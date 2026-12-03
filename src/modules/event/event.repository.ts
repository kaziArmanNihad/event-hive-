import { Pool, PoolClient } from "pg";
import { pool } from "../../config/db.js";

type Queryable = Pool | PoolClient;

export interface EventRecord {
  id: number;
  title: string;
  description: string;
  category: string;
  date: Date;
  location: string;
  total_seats: number;
  available_seats: number;
  price: string; // pg returns NUMERIC(10, 2) as "1500.00"
  organizer_id: number;
  created_at: Date;
  updated_at: Date;
}

export interface EventWithOrganizer extends EventRecord {
  organizer: {
    id: number;
    name: string;
    email: string;
  };
}

interface EventJoinRow extends EventRecord {
  organizer_user_id: number;
  organizer_name: string;
  organizer_email: string;
}

export interface UpdateEventFields {
  title?: string;
  description?: string;
  category?: string;
  date?: string;
  location?: string;
  total_seats?: number;
  available_seats?: number;
  price?: number;
}

const UPDATABLE_COLUMNS: ReadonlyArray<keyof UpdateEventFields> = [
  "title",
  "description",
  "category",
  "date",
  "location",
  "total_seats",
  "available_seats",
  "price",
];

export const eventRepository = {
  async create(
    params: {
      title: string;
      description: string;
      category: string;
      date: string;
      location: string;
      total_seats: number;
      price: number;
      organizer_id: number;
    },
    db: Queryable = pool,
  ): Promise<EventRecord> {
    const result = await db.query<EventRecord>(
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
        params.organizer_id,
      ],
    );
    return result.rows[0];
  },

  async findAll(search?: string, db: Queryable = pool): Promise<EventRecord[]> {
    if (search && search.length > 0) {
      const result = await db.query<EventRecord>(
        `SELECT
           id, title, description, category, date, location,
           total_seats, available_seats, price, organizer_id,
           created_at, updated_at
         FROM events
         WHERE title ILIKE $1 OR description ILIKE $1
         ORDER BY created_at DESC`,
        [`%${search}%`],
      );
      return result.rows;
    }

    const result = await db.query<EventRecord>(
      `SELECT
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at
       FROM events
       ORDER BY created_at DESC`,
    );
    return result.rows;
  },

  async findByIdWithOrganizer(
    id: number,
    db: Queryable = pool,
  ): Promise<EventWithOrganizer | null> {
    const result = await db.query<EventJoinRow>(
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
      [id],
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
        email: row.organizer_email,
      },
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  },

  async findByIdForUpdate(
    id: number,
    client: PoolClient,
  ): Promise<EventRecord | null> {
    const result = await client.query<EventRecord>(
      `SELECT
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    return result.rows[0] ?? null;
  },

  async getConfirmedTicketsSold(
    eventId: number,
    db: Queryable = pool,
  ): Promise<number> {
    const result = await db.query<{ sold: number }>(
      `SELECT COALESCE(SUM(tickets_booked), 0)::int AS sold
       FROM bookings
       WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    return result.rows[0].sold;
  },

  async hasConfirmedBookings(
    eventId: number,
    db: Queryable = pool,
  ): Promise<boolean> {
    const result = await db.query<{ has_confirmed: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM bookings
         WHERE event_id = $1 AND status = 'confirmed'
       ) AS has_confirmed`,
      [eventId],
    );
    return result.rows[0].has_confirmed;
  },

  async updateDynamic(
    id: number,
    fields: UpdateEventFields,
    db: Queryable = pool,
  ): Promise<EventRecord> {
    const setClauses: string[] = [];
    const values: unknown[] = [];

    for (const column of UPDATABLE_COLUMNS) {
      const value = fields[column];
      if (value !== undefined) {
        values.push(value);
        setClauses.push(`${column} = $${values.length}`);
      }
    }

    // Explicitly refresh updated_at alongside the DB trigger
    setClauses.push(`updated_at = NOW()`);

    values.push(id);
    const idPlaceholder = `$${values.length}`;

    const result = await db.query<EventRecord>(
      `UPDATE events
       SET ${setClauses.join(", ")}
       WHERE id = ${idPlaceholder}
       RETURNING
         id, title, description, category, date, location,
         total_seats, available_seats, price, organizer_id,
         created_at, updated_at`,
      values,
    );

    return result.rows[0];
  },

  async deleteById(id: number, db: Queryable = pool): Promise<void> {
    await db.query(`DELETE FROM events WHERE id = $1`, [id]);
  },
};
