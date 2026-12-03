import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";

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
    throw new Error(`INVALID_ID:${label}`);
  }
  const id = Number(str);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`INVALID_ID:${label}`);
  }
  return id;
};
