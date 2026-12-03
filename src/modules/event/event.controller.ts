import { Request, Response } from "express";
import { parseIdParam } from "../../middleware/validate.middleware.js";
import { AppError } from "../../utils/AppError.js";
import { eventService } from "./event.service.js";
import { CreateEventInput, UpdateEventInput } from "./event.validation.js";

export const eventController = {
  async createEvent(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const event = await eventService.createEvent(
      req.body as CreateEventInput,
      req.user.id,
    );

    res.status(201).json({
      success: true,
      message: "Event created successfully",
      data: event,
    });
  },

  async getAllEvents(req: Request, res: Response): Promise<void> {
    const search =
      typeof req.query.search === "string" ? req.query.search : undefined;
    const events = await eventService.getAllEvents(search);

    res.status(200).json({
      success: true,
      message: "Events retrieved successfully",
      data: events,
    });
  },

  async getEventById(req: Request, res: Response): Promise<void> {
    const eventId = parseIdParam(req.params.id, "event ID");
    const event = await eventService.getEventById(eventId);

    res.status(200).json({
      success: true,
      message: "Event retrieved successfully",
      data: event,
    });
  },

  async updateEvent(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const eventId = parseIdParam(req.params.id, "event ID");
    const updated = await eventService.updateEvent(
      eventId,
      req.body as UpdateEventInput,
      req.user,
    );

    res.status(200).json({
      success: true,
      message: "Event updated successfully",
      data: updated,
    });
  },

  async deleteEvent(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const eventId = parseIdParam(req.params.id, "event ID");
    await eventService.deleteEvent(eventId, req.user);

    res.status(200).json({
      success: true,
      message: "Event deleted successfully",
      data: null,
    });
  },
};
