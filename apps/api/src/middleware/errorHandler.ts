import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { MoneyMathError } from "@paysplit/shared";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, "ROUTE_NOT_FOUND", "Endpoint not found"));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.flatten(),
      },
    });
    return;
  }

  if (err instanceof MoneyMathError) {
    res.status(400).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  // Handle MySQL duplicate key error
  const mysqlErr = err as { code?: string; cause?: { code?: string } } | null;
  const errCode = mysqlErr?.code ?? mysqlErr?.cause?.code;
  if (errCode === "ER_DUP_ENTRY") {
    res.status(409).json({
      error: {
        code: "DUPLICATE_RESOURCE",
        message: "A record with this unique identifier already exists",
      },
    });
    return;
  }

  logger.error({ err }, "Unhandled server error");
  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}
