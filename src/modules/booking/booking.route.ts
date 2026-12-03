import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { validateBody } from "../../middleware/validate.middleware.js";
import { bookingController } from "./booking.controller.js";
import { createBookingSchema } from "./booking.validation.js";

const router = Router();

router.use(authenticate);

router.post(
  "/",
  validateBody(createBookingSchema),
  bookingController.createBooking,
);
router.get("/", bookingController.getUserBookings);
router.patch("/:id/cancel", bookingController.cancelBooking);

export default router;
