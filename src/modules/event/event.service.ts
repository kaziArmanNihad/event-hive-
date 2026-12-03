import { pool } from "../../config/db.js";
import { AuthUser } from "../../types/express.js";
import { AppError } from "../../utils/AppError.js";
import {
  EventRecord,
  eventRepository,
  EventWithOrganizer,
  UpdateEventFields,
} from "./event.repository.js";
import { CreateEventInput, UpdateEventInput } from "./event.validation.js";

export const eventService = {
  async createEvent(
    input: CreateEventInput,
    organizerId: number,
  ): Promise<EventRecord> {
    return eventRepository.create({
      ...input,
      organizer_id: organizerId,
    });
  },

  async getAllEvents(search?: string): Promise<EventRecord[]> {
    const normalizedSearch = search?.trim();
    return eventRepository.findAll(normalizedSearch);
  },

  async getEventById(eventId: number): Promise<EventWithOrganizer> {
    const event = await eventRepository.findByIdWithOrganizer(eventId);
    if (!event) {
      throw new AppError("Event not found", 404);
    }
    return event;
  },

  async updateEvent(
    eventId: number,
    input: UpdateEventInput,
    user: AuthUser,
  ): Promise<EventRecord> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Check resource existence first (404)
      const existing = await eventRepository.findByIdForUpdate(eventId, client);
      if (!existing) {
        throw new AppError("Event not found", 404);
      }

      // 2. Check role & ownership second (403)
      if (user.role !== "organizer" || existing.organizer_id !== user.id) {
        throw new AppError(
          "You do not have permission to update this event",
          403,
        );
      }

      // 3. Build update payload & recalculate available_seats if total_seats changed
      const fieldsToUpdate: UpdateEventFields = { ...input };

      if (input.total_seats !== undefined) {
        const soldTickets = await eventRepository.getConfirmedTicketsSold(
          eventId,
          client,
        );
        const newAvailableSeats = input.total_seats - soldTickets;

        if (newAvailableSeats < 0) {
          throw new AppError(
            `total_seats (${input.total_seats}) cannot be less than confirmed tickets already sold (${soldTickets})`,
            400,
          );
        }

        fieldsToUpdate.available_seats = newAvailableSeats;
      }

      const updated = await eventRepository.updateDynamic(
        eventId,
        fieldsToUpdate,
        client,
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

  async deleteEvent(eventId: number, user: AuthUser): Promise<void> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Check resource existence first (404)
      const existing = await eventRepository.findByIdForUpdate(eventId, client);
      if (!existing) {
        throw new AppError("Event not found", 404);
      }

      // 2. Check role & ownership second (403)
      if (user.role !== "organizer" || existing.organizer_id !== user.id) {
        throw new AppError(
          "You do not have permission to delete this event",
          403,
        );
      }

      // 3. Block deletion if any confirmed bookings exist (400)
      const hasConfirmed = await eventRepository.hasConfirmedBookings(
        eventId,
        client,
      );
      if (hasConfirmed) {
        throw new AppError(
          "Cannot delete an event that has confirmed bookings",
          400,
        );
      }

      // 4. Delete event (ON DELETE CASCADE removes any cancelled bookings)
      await eventRepository.deleteById(eventId, client);

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
};
