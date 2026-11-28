import crypto from 'node:crypto';
import { Router } from 'express';
import {
  BOOKING_EXPIRY_GRACE_MINUTES,
  BOOKING_HOLD_TTL_SECONDS,
  BOOKING_TRANSITIONS,
  SOCKET_EVENTS
} from '@chargeshare/shared-config';
import {
  cancelBookingSchema,
  checkInBookingSchema,
  createBookingSchema,
  respondBookingSchema
} from '@chargeshare/validation';
import { prisma } from '../../lib/prisma.js';
import { acquireSlotHold, releaseSlotHold } from '../../lib/redis.js';
import { emitRealtime } from '../../lib/socket.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import { calculateSessionBill } from '../../utils/billing.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { sendNotification } from '../notifications/notification.service.js';

export const bookingRouter = Router();
bookingRouter.use(authenticateJwt);

const AUTHORIZED_ADDRESS_STATES = new Set(['CONFIRMED', 'CHECKED_IN', 'CHARGING', 'COMPLETED']);

function formatBookingResponse(booking: {
  id: string;
  bookingCode: string;
  driverId: string;
  hostId: string;
  chargerId: string;
  connectorId: string;
  vehicleId: string | null;
  status: string;
  startTime: Date;
  endTime: Date;
  agreedPricePerKwhPaise: number;
  estimatedEnergyWh: number;
  estimatedAmountPaise: number;
  qrCheckInToken: string | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  charger?: {
    id: string;
    name: string;
    maxPowerKw: number;
    station: {
      name: string;
      stationType: string;
      addressLine1: string;
      addressLine2: string | null;
      landmark: string | null;
      city: string;
      state: string;
      postalCode: string;
      latitude: number;
      longitude: number;
      accessInstructions: string | null;
      gateCode: string | null;
    };
  };
  session?: unknown;
  payments?: Array<unknown>;
}) {
  const revealExact = AUTHORIZED_ADDRESS_STATES.has(booking.status);
  return {
    id: booking.id,
    bookingCode: booking.bookingCode,
    driverId: booking.driverId,
    hostId: booking.hostId,
    chargerId: booking.chargerId,
    connectorId: booking.connectorId,
    vehicleId: booking.vehicleId,
    status: booking.status,
    startTime: booking.startTime.toISOString(),
    endTime: booking.endTime.toISOString(),
    agreedPricePerKwhPaise: booking.agreedPricePerKwhPaise,
    estimatedEnergyWh: booking.estimatedEnergyWh,
    estimatedAmountPaise: booking.estimatedAmountPaise,
    qrCheckInToken: revealExact ? booking.qrCheckInToken : null,
    cancellationReason: booking.cancellationReason,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
    charger: booking.charger
      ? {
          id: booking.charger.id,
          name: booking.charger.name,
          stationName: booking.charger.station.name,
          stationType: booking.charger.station.stationType,
          city: booking.charger.station.city,
          maxPowerKw: booking.charger.maxPowerKw
        }
      : undefined,
    authorizedAddress:
      revealExact && booking.charger
        ? {
            addressLine1: booking.charger.station.addressLine1,
            addressLine2: booking.charger.station.addressLine2,
            landmark: booking.charger.station.landmark,
            city: booking.charger.station.city,
            state: booking.charger.station.state,
            postalCode: booking.charger.station.postalCode,
            exactLatitude: booking.charger.station.latitude,
            exactLongitude: booking.charger.station.longitude,
            accessInstructions: booking.charger.station.accessInstructions,
            gateCode: booking.charger.station.gateCode
          }
        : null,
    session: booking.session ?? null,
    payment: booking.payments?.[0] ?? null
  };
}

bookingRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const role = req.query.role === 'host' ? 'host' : 'driver';
    const bookings = await prisma.booking.findMany({
      where: role === 'host' ? { hostId: req.user!.id } : { driverId: req.user!.id },
      include: {
        charger: { include: { station: true } },
        session: true,
        payments: { orderBy: { createdAt: 'desc' }, take: 1 }
      },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    res.json({ success: true, data: bookings.map(formatBookingResponse) });
  } catch (err) {
    next(err);
  }
});

bookingRouter.get('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        charger: { include: { station: true } },
        session: { include: { meterReadings: { orderBy: { recordedAt: 'asc' } } } },
        payments: { orderBy: { createdAt: 'desc' }, take: 1 }
      }
    });
    if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    const isAdmin = req.user!.roles.includes('ADMIN') || req.user!.roles.includes('SUPPORT_OPERATOR');
    if (booking.driverId !== req.user!.id && booking.hostId !== req.user!.id && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this booking');
    }
    res.json({ success: true, data: formatBookingResponse(booking) });
  } catch (err) {
    next(err);
  }
});

bookingRouter.post('/', validateBody(createBookingSchema), async (req: AuthenticatedRequest, res, next) => {
  const idempotencyKey =
    (req.headers['idempotency-key'] as string | undefined) ?? req.body.idempotencyKey;
  const startTime = new Date(req.body.startTime);
  const endTime = new Date(req.body.endTime);

  if (endTime <= startTime) {
    next(new AppError(400, 'INVALID_TIME_RANGE', 'endTime must be after startTime'));
    return;
  }

  const holdKey = `slot_hold:${req.body.connectorId}:${startTime.toISOString()}:${endTime.toISOString()}`;
  const acquired = await acquireSlotHold(holdKey, req.user!.id, BOOKING_HOLD_TTL_SECONDS);
  if (!acquired) {
    next(
      new AppError(
        409,
        'SLOT_TEMP_HELD',
        'Another driver is currently completing a reservation for this slot'
      )
    );
    return;
  }

  try {
    if (idempotencyKey) {
      const existingByKey = await prisma.booking.findUnique({
        where: { idempotencyKey },
        include: { charger: { include: { station: true } }, session: true, payments: true }
      });
      if (existingByKey) {
        res.status(200).json({ success: true, data: formatBookingResponse(existingByKey) });
        return;
      }
    }

    const booking = await prisma.$transaction(async (tx) => {
      const charger = await tx.charger.findUnique({
        where: { id: req.body.chargerId },
        include: {
          station: { include: { hostProfile: true } },
          pricing: true,
          connectors: true,
          availabilityWindows: true
        }
      });

      if (!charger || charger.verificationStatus !== 'APPROVED') {
        throw new AppError(404, 'CHARGER_UNAVAILABLE', 'Approved charger not found');
      }
      if (charger.operationalStatus === 'OFFLINE' || charger.operationalStatus === 'MAINTENANCE') {
        throw new AppError(409, 'CHARGER_OFFLINE', 'Charger is currently offline or in maintenance');
      }

      const connector = charger.connectors.find((c) => c.id === req.body.connectorId);
      if (!connector) {
        throw new AppError(400, 'CONNECTOR_NOT_FOUND', 'Connector does not belong to charger');
      }

      const dayOfWeek = startTime.getUTCDay();
      const windowForDay = charger.availabilityWindows.find((w) => w.dayOfWeek === dayOfWeek);
      if (windowForDay && !windowForDay.isAvailable) {
        throw new AppError(409, 'OUTSIDE_AVAILABILITY', 'Host has marked this day unavailable');
      }

      const overlap = await tx.booking.findFirst({
        where: {
          connectorId: connector.id,
          status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHARGING'] },
          AND: [{ startTime: { lt: endTime } }, { endTime: { gt: startTime } }]
        }
      });
      if (overlap) {
        throw new AppError(
          409,
          'BOOKING_SLOT_CONFLICT',
          'Connector is already booked during the requested time slot'
        );
      }

      const agreedPricePerKwhPaise = charger.pricing?.pricePerKwhPaise ?? 1500;
      const estimatedBill = calculateSessionBill(
        req.body.estimatedEnergyWh,
        agreedPricePerKwhPaise,
        charger.pricing?.minimumChargePaise ?? 0
      );

      const initialStatus = charger.autoAcceptBookings ? 'CONFIRMED' : 'PENDING';
      const bookingCode = `CS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const qrCheckInToken = `CSQR-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

      const created = await tx.booking.create({
        data: {
          bookingCode,
          driverId: req.user!.id,
          hostId: charger.station.hostProfile.userId,
          chargerId: charger.id,
          connectorId: connector.id,
          vehicleId: req.body.vehicleId ?? null,
          status: initialStatus,
          startTime,
          endTime,
          agreedPricePerKwhPaise,
          estimatedEnergyWh: req.body.estimatedEnergyWh,
          estimatedAmountPaise: estimatedBill.totalBillPaise,
          qrCheckInToken,
          idempotencyKey: idempotencyKey ?? null,
          expiresAt: new Date(startTime.getTime() + BOOKING_EXPIRY_GRACE_MINUTES * 60000),
          events: {
            create: {
              actorId: req.user!.id,
              toStatus: initialStatus,
              note: charger.autoAcceptBookings
                ? 'Auto-confirmed per host configuration'
                : 'Awaiting host confirmation'
            }
          }
        },
        include: {
          charger: { include: { station: true } },
          session: true,
          payments: true
        }
      });

      return created;
    });

    emitRealtime(`user:${booking.hostId}`, SOCKET_EVENTS.BOOKING_CREATED, formatBookingResponse(booking));
    emitRealtime(`charger:${booking.chargerId}`, SOCKET_EVENTS.CHARGER_STATUS_UPDATED, {
      chargerId: booking.chargerId,
      bookingId: booking.id,
      status: booking.status
    });

    await sendNotification({
      userId: booking.hostId,
      title: booking.status === 'CONFIRMED' ? 'New Confirmed Booking' : 'New Booking Request',
      body: `Booking ${booking.bookingCode} for ${booking.charger?.name ?? 'your charger'}`,
      category: 'BOOKING',
      data: { bookingId: booking.id, status: booking.status }
    });

    res.status(201).json({ success: true, data: formatBookingResponse(booking) });
  } catch (err) {
    next(err);
  } finally {
    await releaseSlotHold(holdKey);
  }
});

bookingRouter.post(
  '/:id/respond',
  validateBody(respondBookingSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const bookingId = String(req.params.id);
      const targetStatus = req.body.action === 'ACCEPT' ? 'CONFIRMED' : 'REJECTED';

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.booking.findUnique({ where: { id: bookingId } });
        if (!existing) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
        if (existing.hostId !== req.user!.id) {
          throw new AppError(403, 'FORBIDDEN', 'Only the charger host can accept or reject');
        }
        if (!BOOKING_TRANSITIONS[existing.status]?.includes(targetStatus)) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            `Cannot transition booking from ${existing.status} to ${targetStatus}`
          );
        }

        return tx.booking.update({
          where: { id: bookingId },
          data: {
            status: targetStatus,
            cancellationReason: targetStatus === 'REJECTED' ? req.body.reason ?? 'Declined by host' : null,
            events: {
              create: {
                actorId: req.user!.id,
                fromStatus: existing.status,
                toStatus: targetStatus,
                note: req.body.reason ?? `Host ${req.body.action.toLowerCase()}ed booking`
              }
            }
          },
          include: { charger: { include: { station: true } }, session: true, payments: true }
        });
      });

      emitRealtime(`user:${updated.driverId}`, SOCKET_EVENTS.BOOKING_UPDATED, formatBookingResponse(updated));
      await sendNotification({
        userId: updated.driverId,
        title: targetStatus === 'CONFIRMED' ? 'Booking Confirmed!' : 'Booking Declined',
        body:
          targetStatus === 'CONFIRMED'
            ? `Your booking ${updated.bookingCode} is confirmed. Exact location & QR code unlocked.`
            : `Your booking ${updated.bookingCode} was declined by the host.`,
        category: 'BOOKING',
        data: { bookingId: updated.id, status: updated.status }
      });

      res.json({ success: true, data: formatBookingResponse(updated) });
    } catch (err) {
      next(err);
    }
  }
);

bookingRouter.post(
  '/:id/check-in',
  validateBody(checkInBookingSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const bookingId = String(req.params.id);
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.booking.findUnique({ where: { id: bookingId } });
        if (!existing) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
        if (existing.driverId !== req.user!.id && existing.hostId !== req.user!.id) {
          throw new AppError(403, 'FORBIDDEN', 'Not authorized to check in');
        }
        if (existing.status !== 'CONFIRMED') {
          throw new AppError(409, 'BOOKING_NOT_CONFIRMED', 'Booking must be CONFIRMED before QR check-in');
        }
        if (existing.qrCheckInToken !== req.body.qrToken) {
          throw new AppError(400, 'INVALID_QR_TOKEN', 'Invalid QR check-in token');
        }

        return tx.booking.update({
          where: { id: bookingId },
          data: {
            status: 'CHECKED_IN',
            events: {
              create: {
                actorId: req.user!.id,
                fromStatus: 'CONFIRMED',
                toStatus: 'CHECKED_IN',
                note: 'Driver checked in via QR token'
              }
            }
          },
          include: { charger: { include: { station: true } }, session: true, payments: true }
        });
      });

      emitRealtime(`user:${updated.hostId}`, SOCKET_EVENTS.BOOKING_UPDATED, formatBookingResponse(updated));
      res.json({ success: true, data: formatBookingResponse(updated) });
    } catch (err) {
      next(err);
    }
  }
);

bookingRouter.post(
  '/:id/cancel',
  validateBody(cancelBookingSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const bookingId = String(req.params.id);
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.booking.findUnique({ where: { id: bookingId } });
        if (!existing) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
        if (existing.driverId !== req.user!.id && existing.hostId !== req.user!.id) {
          throw new AppError(403, 'FORBIDDEN', 'Not authorized to cancel this booking');
        }
        if (!BOOKING_TRANSITIONS[existing.status]?.includes('CANCELLED')) {
          throw new AppError(409, 'CANNOT_CANCEL', `Cannot cancel booking in ${existing.status} state`);
        }

        return tx.booking.update({
          where: { id: bookingId },
          data: {
            status: 'CANCELLED',
            cancellationReason: req.body.reason,
            events: {
              create: {
                actorId: req.user!.id,
                fromStatus: existing.status,
                toStatus: 'CANCELLED',
                note: req.body.reason
              }
            }
          },
          include: { charger: { include: { station: true } }, session: true, payments: true }
        });
      });

      await recordAuditLog({
        actorId: req.user!.id,
        action: 'BOOKING_CANCELLED',
        resourceType: 'BOOKING',
        resourceId: bookingId,
        metadata: { reason: req.body.reason }
      });

      emitRealtime(`user:${updated.hostId}`, SOCKET_EVENTS.BOOKING_UPDATED, formatBookingResponse(updated));
      emitRealtime(`user:${updated.driverId}`, SOCKET_EVENTS.BOOKING_UPDATED, formatBookingResponse(updated));

      res.json({ success: true, data: formatBookingResponse(updated) });
    } catch (err) {
      next(err);
    }
  }
);
