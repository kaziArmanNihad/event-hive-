import { pool } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";
import { eventRepository } from "../event/event.repository.js";
import {
  BookingRecord,
  bookingRepository,
  UserBookingListItem,
} from "./booking.repository.js";
import { CreateBookingInput } from "./booking.validation.js";

const calculateTotalPrice = (unitPrice: string, tickets: number): string => {
  const unitCents = Math.round(Number(unitPrice) * 100);
  const totalCents = unitCents * tickets;
  return (totalCents / 100).toFixed(2);
};

export const bookingService = {
  async createBooking(
    input: CreateBookingInput,
    userId: number,
  ): Promise<BookingRecord> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Lock & find event (404 if missing)
      const event = await eventRepository.findByIdForUpdate(
        input.event_id,
        client,
      );
      if (!event) {
        throw new AppError("Event not found", 404);
      }

      // 2. Prevent organizer from booking their own event (403)
      if (event.organizer_id === userId) {
        throw new AppError(
          "Organizers cannot book tickets for their own events",
          403,
        );
      }

      // 3. Reject if event date has already passed (400)
      if (new Date(event.date).getTime() <= Date.now()) {
        throw new AppError(
          "Cannot book tickets for an event that has already passed",
          400,
        );
      }

      // 4. Verify seat availability (400)
      if (event.available_seats < input.tickets_booked) {
        throw new AppError("Insufficient available seats for this event", 400);
      }

      // 5. Calculate exact total price & decrement seats atomically
      const totalPrice = calculateTotalPrice(event.price, input.tickets_booked);

      const decremented = await bookingRepository.decrementEventSeats(
        event.id,
        input.tickets_booked,
        client,
      );
      if (!decremented) {
        throw new AppError("Insufficient available seats for this event", 400);
      }

      // 6. Insert confirmed booking
      const booking = await bookingRepository.createBooking(
        {
          event_id: event.id,
          attendee_id: userId,
          tickets_booked: input.tickets_booked,
          total_price: totalPrice,
        },
        client,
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

  async getUserBookings(userId: number): Promise<UserBookingListItem[]> {
    return bookingRepository.findByUserId(userId);
  },

  async cancelBooking(
    bookingId: number,
    userId: number,
  ): Promise<BookingRecord> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Lock & find booking (404 first, then 403 ownership)
      const booking = await bookingRepository.findByIdForUpdate(
        bookingId,
        client,
      );
      if (!booking) {
        throw new AppError("Booking not found", 404);
      }

      if (booking.attendee_id !== userId) {
        throw new AppError(
          "You do not have permission to cancel this booking",
          403,
        );
      }

      // 2. Reject if already cancelled (409)
      if (booking.status === "cancelled") {
        throw new AppError("Booking is already cancelled", 409);
      }

      // 3. Lock associated event & check if event date has already passed (400)
      const event = await eventRepository.findByIdForUpdate(
        booking.event_id,
        client,
      );
      if (!event) {
        throw new AppError("Associated event not found", 404);
      }

      if (new Date(event.date).getTime() <= Date.now()) {
        throw new AppError(
          "Cannot cancel a booking after the event has already started",
          400,
        );
      }

      // 4. Mark booking cancelled & restore event seats
      const cancelledBooking = await bookingRepository.markCancelled(
        booking.id,
        client,
      );
      await bookingRepository.incrementEventSeats(
        booking.event_id,
        booking.tickets_booked,
        client,
      );

      await client.query("COMMIT");
      return cancelledBooking;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
};
