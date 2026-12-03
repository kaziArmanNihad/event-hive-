import { z } from "zod";

export const createBookingSchema = z.object({
  event_id: z
    .number({ message: "event_id must be a number" })
    .int("event_id must be an integer")
    .positive("event_id must be greater than 0"),
  tickets_booked: z
    .number({ message: "tickets_booked must be a number" })
    .int("tickets_booked must be an integer")
    .min(1, "Must be at least 1"),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
