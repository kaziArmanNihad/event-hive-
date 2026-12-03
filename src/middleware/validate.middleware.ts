import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";
import { AppError } from "../utils/AppError.js";

export const validateBody = (schema: ZodType) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(result.error);
    }
    req.body = result.data;
    next();
  };
};

export const parseIdParam = (rawId: unknown, label = "ID"): number => {
  const str = String(rawId ?? "");
  if (!/^\d+$/.test(str)) {
    throw new AppError(`Invalid ${label}`, 400);
  }
  const id = Number(str);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}`, 400);
  }
  return id;
};
