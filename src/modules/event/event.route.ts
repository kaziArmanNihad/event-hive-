import { Router } from "express";
import { authenticate, requireRole } from "../../middleware/auth.middleware.js";
import { validateBody } from "../../middleware/validate.middleware.js";
import { eventController } from "./event.controller.js";
import { createEventSchema, updateEventSchema } from "./event.validation.js";

const router = Router();

// Public routes
router.get("/", eventController.getAllEvents);
router.get("/:id", eventController.getEventById);

// Protected routes
router.post(
  "/",
  authenticate,
  requireRole("organizer"),
  validateBody(createEventSchema),
  eventController.createEvent,
);

router.patch(
  "/:id",
  authenticate,
  validateBody(updateEventSchema),
  eventController.updateEvent,
);

router.delete("/:id", authenticate, eventController.deleteEvent);

export default router;
