import { z } from "zod";

const validDateString = z
  .string()
  .trim()
  .min(1, "Date is required")
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Date must be a valid ISO date string",
  });

const validPrice = z
  .number({ message: "Price must be a number" })
  .finite("Price must be a finite number")
  .min(0, "Price must be 0 or greater")
  .refine((val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6, {
    message: "Price can have at most 2 decimal places",
  });

const baseEventFields = {
  title: z
    .string()
    .trim()
    .min(1, "Title is required")
    .max(255, "Title is too long"),
  description: z.string().trim().min(1, "Description is required"),
  category: z
    .string()
    .trim()
    .min(1, "Category is required")
    .max(100, "Category is too long"),
  date: validDateString,
  location: z
    .string()
    .trim()
    .min(1, "Location is required")
    .max(255, "Location is too long"),
  total_seats: z
    .number({ message: "total_seats must be a number" })
    .int("total_seats must be an integer")
    .positive("total_seats must be greater than 0"),
  price: validPrice,
};

export const createEventSchema = z.object(baseEventFields);

export const updateEventSchema = z
  .object({
    title: baseEventFields.title.optional(),
    description: baseEventFields.description.optional(),
    category: baseEventFields.category.optional(),
    date: baseEventFields.date.optional(),
    location: baseEventFields.location.optional(),
    total_seats: baseEventFields.total_seats.optional(),
    price: baseEventFields.price.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one updatable field is required",
  });

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
