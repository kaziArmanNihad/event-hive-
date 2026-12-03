import express from "express";
import cors from "cors";
import { AppError } from "./utils/AppError.js";
import { errorHandler } from "./middleware/error.middleware.js";

// Module routers will be mounted here in Phases 4-6:
// import authRoutes from './modules/auth/auth.route';
// import eventRoutes from './modules/event/event.route';
// import bookingRoutes from './modules/booking/booking.route';

const app = express();

app.use(cors());
app.use(express.json());

// Mount routes here:
// app.use('/api/v1/auth', authRoutes);
// app.use('/api/v1/events', eventRoutes);
// app.use('/api/v1/bookings', bookingRoutes);

// Express 5 safe 404 handler
app.use((_req, _res, next) => {
  next(new AppError("Route not found", 404));
});

app.use(errorHandler);

export default app;
