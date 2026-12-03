import { Pool, PoolClient } from "pg";
import { pool } from "../../config/db.js";

type Queryable = Pool | PoolClient;

export type BookingStatus = "confirmed" | "cancelled";

export interface BookingRecord {
  id: number;
  event_id: number;
  attendee_id: number;
  tickets_booked: number;
  total_price: string; // pg returns NUMERIC(10, 2) as "3000.00"
  status: BookingStatus;
  created_at: Date;
  updated_at: Date;
}

export interface UserBookingListItem {
  id: number;
  event: {
    id: number;
    title: string;
    date: Date;
    location: string;
  };
  tickets_booked: number;
  total_price: string;
  status: BookingStatus;
  created_at: Date;
}

interface UserBookingJoinRow {
  id: number;
  tickets_booked: number;
  total_price: string;
  status: BookingStatus;
  created_at: Date;
  event_id: number;
  event_title: string;
  event_date: Date;
  event_location: string;
}

export const bookingRepository = {
  async decrementEventSeats(
    eventId: number,
    tickets: number,
    client: PoolClient,
  ): Promise<boolean> {
    const result = await client.query(
      `UPDATE events
       SET available_seats = available_seats - $1,
           updated_at = NOW()
       WHERE id = $2 AND available_seats >= $1`,
      [tickets, eventId],
    );
    return (result.rowCount ?? 0) > 0;
  },

  async incrementEventSeats(
    eventId: number,
    tickets: number,
    client: PoolClient,
  ): Promise<void> {
    await client.query(
      `UPDATE events
       SET available_seats = available_seats + $1,
           updated_at = NOW()
       WHERE id = $2`,
      [tickets, eventId],
    );
  },

  async createBooking(
    params: {
      event_id: number;
      attendee_id: number;
      tickets_booked: number;
      total_price: string;
    },
    client: PoolClient,
  ): Promise<BookingRecord> {
    const result = await client.query<BookingRecord>(
      `INSERT INTO bookings (event_id, attendee_id, tickets_booked, total_price, status)
       VALUES ($1, $2, $3, $4, 'confirmed')
       RETURNING
         id, event_id, attendee_id, tickets_booked,
         total_price, status, created_at, updated_at`,
      [
        params.event_id,
        params.attendee_id,
        params.tickets_booked,
        params.total_price,
      ],
    );
    return result.rows[0];
  },

  async findByUserId(
    userId: number,
    db: Queryable = pool,
  ): Promise<UserBookingListItem[]> {
    const result = await db.query<UserBookingJoinRow>(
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
      [userId],
    );

    return result.rows.map((row) => ({
      id: row.id,
      event: {
        id: row.event_id,
        title: row.event_title,
        date: row.event_date,
        location: row.event_location,
      },
      tickets_booked: row.tickets_booked,
      total_price: row.total_price,
      status: row.status,
      created_at: row.created_at,
    }));
  },

  async findByIdForUpdate(
    bookingId: number,
    client: PoolClient,
  ): Promise<BookingRecord | null> {
    const result = await client.query<BookingRecord>(
      `SELECT
         id, event_id, attendee_id, tickets_booked,
         total_price, status, created_at, updated_at
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [bookingId],
    );
    return result.rows[0] ?? null;
  },

  async markCancelled(
    bookingId: number,
    client: PoolClient,
  ): Promise<BookingRecord> {
    const result = await client.query<BookingRecord>(
      `UPDATE bookings
       SET status = 'cancelled',
           updated_at = NOW()
       WHERE id = $1
       RETURNING
         id, event_id, attendee_id, tickets_booked,
         total_price, status, created_at, updated_at`,
      [bookingId],
    );
    return result.rows[0];
  },
};
