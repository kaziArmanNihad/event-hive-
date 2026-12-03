import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/AppError.js";

interface PgError extends Error {
  code?: string;
}

export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  // 1. Zod Validation Error
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation Error",
      errors: err.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        message: issue.message,
      })),
    });
    return;
  }

  // 2. Custom AppError
  if (err instanceof AppError) {
    const payload: { success: false; message: string; errors?: unknown } = {
      success: false,
      message: err.message,
    };
    if (err.errors) {
      payload.errors = err.errors;
    }
    res.status(err.statusCode).json(payload);
    return;
  }

  // 3. Malformed JSON syntax error from express.json()
  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid JSON payload",
    });
    return;
  }

  // 4. PostgreSQL safety-net errors (never expose raw SQL)
  const pgErr = err as PgError;
  if (pgErr?.code === "23505") {
    res
      .status(409)
      .json({ success: false, message: "Resource already exists" });
    return;
  }
  if (
    pgErr?.code === "22P02" ||
    pgErr?.code === "23514" ||
    pgErr?.code === "23503"
  ) {
    res.status(400).json({ success: false, message: "Invalid request data" });
    return;
  }

  // 5. Fallback 500
  console.error("Unhandled error:", err);
  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
};
