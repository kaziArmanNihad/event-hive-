import { Request, Response } from "express";
import { parseIdParam } from "../../middleware/validate.middleware.js";
import { AppError } from "../../utils/AppError.js";
import { bookingService } from "./booking.service.js";
import { CreateBookingInput } from "./booking.validation.js";

export const bookingController = {
  async createBooking(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const booking = await bookingService.createBooking(
      req.body as CreateBookingInput,
      req.user.id,
    );

    res.status(201).json({
      success: true,
      message: "Tickets booked successfully",
      data: booking,
    });
  },

  async getUserBookings(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const bookings = await bookingService.getUserBookings(req.user.id);

    res.status(200).json({
      success: true,
      message: "Bookings retrieved successfully",
      data: bookings,
    });
  },

  async cancelBooking(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const bookingId = parseIdParam(req.params.id, "booking ID");
    const cancelled = await bookingService.cancelBooking(
      bookingId,
      req.user.id,
    );

    res.status(200).json({
      success: true,
      message: "Booking cancelled successfully",
      data: cancelled,
    });
  },
};
