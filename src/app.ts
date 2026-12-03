import express from "express";
import cors from "cors";
import { AppError } from "./utils/AppError.js";
import { errorHandler } from "./middleware/error.middleware.js";

import authRoutes from "./modules/auth/auth.route.js";
import eventRoutes from "./modules/event/event.route.js";
import bookingRoutes from "./modules/booking/booking.route.js";

const app = express();

app.use(cors());
app.use(express.json());

// Health check route
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "EventHive API is running on the server.",
  });
});

// Routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/events", eventRoutes);
app.use("/api/v1/bookings", bookingRoutes);

app.use((_req, _res, next) => {
  next(new AppError("Route not found", 404));
});

app.use(errorHandler);

export default app;
