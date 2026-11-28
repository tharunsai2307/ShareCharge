import { Router } from 'express';
import { SOCKET_EVENTS } from '@chargeshare/shared-config';
import { meterTickSchema, startSessionSchema } from '@chargeshare/validation';
import { prisma } from '../../lib/prisma.js';
import { syncToFirebaseRtdb } from '../../lib/firebaseSync.js';
import { emitRealtime } from '../../lib/socket.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import { calculateSessionBill } from '../../utils/billing.js';
import { sendNotification } from '../notifications/notification.service.js';

export const sessionRouter = Router();
sessionRouter.use(authenticateJwt);

sessionRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const sessions = await prisma.chargingSession.findMany({
      where: {
        OR: [{ driverId: req.user!.id }, { booking: { hostId: req.user!.id } }]
      },
      include: {
        charger: { include: { station: { select: { name: true, city: true, stationType: true } } } },
        booking: { select: { bookingCode: true, status: true } }
      },
      orderBy: { startedAt: 'desc' },
      take: 40
    });
    res.json({ success: true, data: sessions });
  } catch (err) {
    next(err);
  }
});

sessionRouter.get('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const session = await prisma.chargingSession.findUnique({
      where: { id: String(req.params.id) },
      include: {
        booking: true,
        charger: { include: { station: true } },
        meterReadings: { orderBy: { recordedAt: 'desc' }, take: 30 }
      }
    });
    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Charging session not found');
    const isAdmin = req.user!.roles.includes('ADMIN') || req.user!.roles.includes('SUPPORT_OPERATOR');
    if (session.driverId !== req.user!.id && session.booking.hostId !== req.user!.id && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied');
    }
    res.json({ success: true, data: session });
  } catch (err) {
    next(err);
  }
});

sessionRouter.post(
  '/start',
  validateBody(startSessionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { bookingId, mode, initialMeterWh, simulatedPowerKw } = req.body;
      const session = await prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { charger: { include: { pricing: true } }, session: true }
        });
        if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
        if (booking.driverId !== req.user!.id && booking.hostId !== req.user!.id) {
          throw new AppError(403, 'FORBIDDEN', 'Unauthorized to start charging session');
        }
        if (booking.session) return booking.session;
        if (!['CONFIRMED', 'CHECKED_IN'].includes(booking.status)) {
          throw new AppError(
            409,
            'INVALID_BOOKING_STATE',
            `Booking must be CONFIRMED or CHECKED_IN to start charging (current: ${booking.status})`
          );
        }

        const isSimulated = mode === 'SIMULATION' || booking.charger.isSimulatedHardware;
        const initialPowerWatts = Math.round(
          (simulatedPowerKw ?? booking.charger.maxPowerKw) * 1000
        );

        const createdSession = await tx.chargingSession.create({
          data: {
            bookingId: booking.id,
            chargerId: booking.chargerId,
            connectorId: booking.connectorId,
            driverId: booking.driverId,
            mode: isSimulated ? 'SIMULATION' : 'HARDWARE',
            isSimulated,
            status: 'ACTIVE',
            initialMeterWh,
            currentMeterWh: initialMeterWh,
            energyConsumedWh: 0,
            currentPowerWatts: initialPowerWatts,
            agreedPricePerKwhPaise: booking.agreedPricePerKwhPaise,
            meterReadings: {
              create: {
                meterWh: initialMeterWh,
                powerWatts: initialPowerWatts,
                isSimulated
              }
            },
            events: {
              create: {
                eventType: 'SESSION_STARTED',
                payload: { mode: isSimulated ? 'SIMULATION' : 'HARDWARE', initialMeterWh }
              }
            }
          }
        });

        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: 'CHARGING',
            events: {
              create: {
                actorId: req.user!.id,
                fromStatus: booking.status,
                toStatus: 'CHARGING',
                note: `Charging session started (${isSimulated ? 'Simulated' : 'Hardware'})`
              }
            }
          }
        });

        await tx.charger.update({
          where: { id: booking.chargerId },
          data: { operationalStatus: 'OCCUPIED' }
        });
        await tx.chargerConnector.update({
          where: { id: booking.connectorId },
          data: { status: 'OCCUPIED' }
        });

        return createdSession;
      });

      emitRealtime(`session:${session.id}`, SOCKET_EVENTS.SESSION_STARTED, session);
      emitRealtime(`charger:${session.chargerId}`, SOCKET_EVENTS.CHARGER_STATUS_UPDATED, {
        chargerId: session.chargerId,
        operationalStatus: 'OCCUPIED'
      });

      res.status(201).json({ success: true, data: session });
    } catch (err) {
      next(err);
    }
  }
);

sessionRouter.post(
  '/:id/tick',
  validateBody(meterTickSchema.partial()),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const sessionId = String(req.params.id);
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.chargingSession.findUnique({
          where: { id: sessionId },
          include: { charger: { include: { pricing: true } }, booking: true }
        });
        if (!existing) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');
        if (existing.status !== 'ACTIVE') {
          throw new AppError(409, 'SESSION_NOT_ACTIVE', 'Session is not active');
        }

        const defaultDeltaWh = Math.max(500, Math.round((existing.charger.maxPowerKw * 1000) / 12));
        const energyDeltaWh = req.body.energyDeltaWh ?? defaultDeltaWh;
        const powerWatts =
          req.body.powerWatts ?? Math.round(existing.charger.maxPowerKw * 1000);
        const newMeterWh = existing.currentMeterWh + energyDeltaWh;
        const consumedWh = newMeterWh - existing.initialMeterWh;

        const bill = calculateSessionBill(
          consumedWh,
          existing.agreedPricePerKwhPaise,
          existing.charger.pricing?.minimumChargePaise ?? 0
        );

        await tx.meterReading.create({
          data: {
            sessionId: existing.id,
            meterWh: newMeterWh,
            powerWatts,
            isSimulated: existing.isSimulated
          }
        });

        return tx.chargingSession.update({
          where: { id: existing.id },
          data: {
            currentMeterWh: newMeterWh,
            energyConsumedWh: consumedWh,
            currentPowerWatts: powerWatts,
            energyChargePaise: bill.energyChargePaise,
            platformFeePaise: bill.platformFeePaise,
            gstPaise: bill.gstPaise,
            totalBillPaise: bill.totalBillPaise
          }
        });
      });

      emitRealtime(`session:${updated.id}`, SOCKET_EVENTS.SESSION_METER_UPDATE, updated);
      void syncToFirebaseRtdb(`sessions/${updated.id}`, {
        status: updated.status,
        energyConsumedWh: updated.energyConsumedWh,
        currentPowerWatts: updated.currentPowerWatts,
        totalBillPaise: updated.totalBillPaise,
        isSimulated: updated.isSimulated
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

sessionRouter.post('/:id/stop', async (req: AuthenticatedRequest, res, next) => {
  try {
    const sessionId = String(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.chargingSession.findUnique({
        where: { id: sessionId },
        include: { charger: { include: { pricing: true } }, booking: true }
      });
      if (!existing) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');
      if (existing.driverId !== req.user!.id && existing.booking.hostId !== req.user!.id) {
        throw new AppError(403, 'FORBIDDEN', 'Unauthorized to stop this session');
      }
      if (existing.status === 'COMPLETED') return existing;

      // Ensure at least realistic minimum simulated energy if stopped immediately in demo
      const finalMeterWh =
        existing.currentMeterWh > existing.initialMeterWh
          ? existing.currentMeterWh
          : existing.initialMeterWh + 5000;
      const energyConsumedWh = finalMeterWh - existing.initialMeterWh;
      const bill = calculateSessionBill(
        energyConsumedWh,
        existing.agreedPricePerKwhPaise,
        existing.charger.pricing?.minimumChargePaise ?? 0
      );

      const completed = await tx.chargingSession.update({
        where: { id: existing.id },
        data: {
          status: 'COMPLETED',
          currentMeterWh: finalMeterWh,
          finalMeterWh,
          energyConsumedWh,
          currentPowerWatts: 0,
          energyChargePaise: bill.energyChargePaise,
          platformFeePaise: bill.platformFeePaise,
          gstPaise: bill.gstPaise,
          totalBillPaise: bill.totalBillPaise,
          endedAt: new Date(),
          events: {
            create: {
              eventType: 'SESSION_COMPLETED',
              payload: { finalMeterWh, energyConsumedWh, totalBillPaise: bill.totalBillPaise }
            }
          }
        }
      });

      await tx.booking.update({
        where: { id: existing.bookingId },
        data: {
          status: 'COMPLETED',
          events: {
            create: {
              actorId: req.user!.id,
              fromStatus: 'CHARGING',
              toStatus: 'COMPLETED',
              note: `Session completed. Energy: ${(energyConsumedWh / 1000).toFixed(2)} kWh`
            }
          }
        }
      });

      await tx.charger.update({
        where: { id: existing.chargerId },
        data: { operationalStatus: 'AVAILABLE' }
      });
      await tx.chargerConnector.update({
        where: { id: existing.connectorId },
        data: { status: 'AVAILABLE' }
      });
      await tx.driverProfile.updateMany({
        where: { userId: existing.driverId },
        data: {
          totalSessions: { increment: 1 },
          totalEnergyWh: { increment: energyConsumedWh }
        }
      });

      return completed;
    });

    const booking = await prisma.booking.findUnique({ where: { id: result.bookingId } });
    emitRealtime(`session:${result.id}`, SOCKET_EVENTS.SESSION_COMPLETED, result);
    emitRealtime(`charger:${result.chargerId}`, SOCKET_EVENTS.CHARGER_STATUS_UPDATED, {
      chargerId: result.chargerId,
      operationalStatus: 'AVAILABLE'
    });

    await sendNotification({
      userId: result.driverId,
      title: 'Charging Completed — Invoice Ready',
      body: `Consumed ${(result.energyConsumedWh / 1000).toFixed(2)} kWh. Total bill ₹${(
        result.totalBillPaise / 100
      ).toFixed(2)}.`,
      category: 'SESSION',
      data: { sessionId: result.id, bookingId: result.bookingId }
    });
    if (booking) {
      await sendNotification({
        userId: booking.hostId,
        title: 'Charging Session Completed',
        body: `Driver finished charging (${(result.energyConsumedWh / 1000).toFixed(2)} kWh).`,
        category: 'SESSION',
        data: { sessionId: result.id, bookingId: result.bookingId }
      });
    }

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});
