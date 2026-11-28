import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { logger } from '../lib/logger.js';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details
      }
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({
        success: false,
        error: {
          code: 'CONFLICT_DUPLICATE',
          message: 'Resource already exists with unique constraint',
          details: err.meta
        }
      });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Requested record was not found' }
      });
      return;
    }
  }

  // Catch PostgreSQL GIST exclusion constraint violation (23P01) for booking conflicts
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('bookings_no_overlap_active') || message.includes('23P01')) {
    res.status(409).json({
      success: false,
      error: {
        code: 'BOOKING_SLOT_CONFLICT',
        message: 'Selected charger connector is already reserved during this time window'
      }
    });
    return;
  }

  logger.error({ err }, 'Unhandled backend error');
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred'
    }
  });
}
