import { Router } from 'express';
import { SOCKET_EVENTS } from '@chargeshare/shared-config';
import { prisma } from '../../lib/prisma.js';
import { syncToFirebaseRtdb } from '../../lib/firebaseSync.js';
import { broadcastRealtime, emitRealtime } from '../../lib/socket.js';
import { authenticateIotBridge } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { calculateSessionBill } from '../../utils/billing.js';

export const iotRouter = Router();
iotRouter.use(authenticateIotBridge);

iotRouter.post('/ocpp-event', async (req, res, next) => {
  try {
    const { chargerIdentity, action, uniqueId, payload, isSimulated = true } = req.body as {
      chargerIdentity: string;
      action: string;
      uniqueId: string;
      payload: Record<string, unknown>;
      isSimulated?: boolean;
    };

    if (!chargerIdentity || !action) {
      throw new AppError(400, 'INVALID_OCPP_EVENT', 'chargerIdentity and action are required');
    }

    const charger = await prisma.charger.findUnique({
      where: { ocppIdentity: chargerIdentity },
      include: { connectors: true, pricing: true }
    });
    if (!charger) {
      throw new AppError(404, 'UNKNOWN_CHARGE_POINT', `No charger registered for OCPP identity ${chargerIdentity}`);
    }

    await prisma.deviceEvent.create({
      data: {
        chargerId: charger.id,
        ocppAction: action,
        messageId: uniqueId ?? `msg_${Date.now()}`,
        errorCode: (payload?.errorCode as string | undefined) ?? null,
        payload: payload as never,
        isSimulated
      }
    });

    if (action === 'BootNotification' || action === 'Heartbeat') {
      await prisma.charger.update({
        where: { id: charger.id },
        data: { lastHeartbeatAt: new Date() }
      });
    }

    if (action === 'StatusNotification') {
      const statusMap: Record<string, 'AVAILABLE' | 'OCCUPIED' | 'FAULTED' | 'OFFLINE'> = {
        Available: 'AVAILABLE',
        Preparing: 'RESERVED',
        Charging: 'OCCUPIED',
        Finishing: 'OCCUPIED',
        Faulted: 'FAULTED',
        Unavailable: 'OFFLINE'
      };
      const mappedStatus = statusMap[String(payload.status)] ?? 'AVAILABLE';
      await prisma.charger.update({
        where: { id: charger.id },
        data: { operationalStatus: mappedStatus, lastHeartbeatAt: new Date() }
      });
      await prisma.chargerTelemetry.create({
        data: {
          chargerId: charger.id,
          connectorStatus: String(payload.status ?? 'Available'),
          temperatureC: Number(payload.temperatureC ?? 34.5),
          voltageV: Number(payload.voltageV ?? 232),
          currentA: Number(payload.currentA ?? 0),
          powerWatts: Number(payload.powerWatts ?? 0),
          isSimulated
        }
      });

      emitRealtime(`charger:${charger.id}`, SOCKET_EVENTS.CHARGER_STATUS_UPDATED, {
        chargerId: charger.id,
        operationalStatus: mappedStatus
      });
    }

    if (action === 'MeterValues') {
      const meterWh = Number(payload.meterWh ?? 0);
      const powerWatts = Number(payload.powerWatts ?? 0);

      await prisma.chargerTelemetry.create({
        data: {
          chargerId: charger.id,
          connectorStatus: 'Charging',
          voltageV: Number(payload.voltageV ?? 400),
          currentA: Number(payload.currentA ?? 32),
          powerWatts,
          temperatureC: Number(payload.temperatureC ?? 38.2),
          isSimulated
        }
      });

      const activeSession = await prisma.chargingSession.findFirst({
        where: { chargerId: charger.id, status: 'ACTIVE' },
        orderBy: { startedAt: 'desc' }
      });

      if (activeSession && meterWh >= activeSession.initialMeterWh) {
        const consumedWh = meterWh - activeSession.initialMeterWh;
        const bill = calculateSessionBill(
          consumedWh,
          activeSession.agreedPricePerKwhPaise,
          charger.pricing?.minimumChargePaise ?? 0
        );

        await prisma.meterReading.create({
          data: {
            sessionId: activeSession.id,
            meterWh,
            powerWatts,
            socPercent: payload.socPercent ? Number(payload.socPercent) : null,
            isSimulated
          }
        });

        const updatedSession = await prisma.chargingSession.update({
          where: { id: activeSession.id },
          data: {
            currentMeterWh: meterWh,
            energyConsumedWh: consumedWh,
            currentPowerWatts: powerWatts,
            energyChargePaise: bill.energyChargePaise,
            platformFeePaise: bill.platformFeePaise,
            gstPaise: bill.gstPaise,
            totalBillPaise: bill.totalBillPaise
          }
        });

        emitRealtime(`session:${activeSession.id}`, SOCKET_EVENTS.SESSION_METER_UPDATE, updatedSession);
      }
    }

    broadcastRealtime(SOCKET_EVENTS.IOT_TELEMETRY, {
      chargerId: charger.id,
      chargerIdentity,
      action,
      payload,
      isSimulated,
      receivedAt: new Date().toISOString()
    });
    void syncToFirebaseRtdb(`chargers/${charger.id}/telemetry`, {
      chargerIdentity,
      action,
      isSimulated,
      operationalStatus: charger.operationalStatus
    });

    res.json({ success: true, data: { processed: true, chargerId: charger.id } });
  } catch (err) {
    next(err);
  }
});
