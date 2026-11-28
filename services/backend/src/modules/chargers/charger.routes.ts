import { Router } from 'express';
import {
  availabilityWindowSchema,
  chargerCreateSchema,
  updateChargerPricingSchema
} from '@chargeshare/validation';
import { z } from 'zod';
import { invalidateCachePrefix, withCache } from '../../lib/cache.js';
import { syncToFirebaseRtdb } from '../../lib/firebaseSync.js';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../audit/audit.service.js';

export const chargerRouter = Router();

// Public charger detail (protects residential exact address & gate code, cached 30s in Redis)
chargerRouter.get('/:id', async (req, res, next) => {
  try {
    const chargerId = String(req.params.id);
    const { value: data, hit } = await withCache(`charger:${chargerId}`, 30, async () => {
      const charger = await prisma.charger.findUnique({
        where: { id: chargerId },
        include: {
          station: {
            include: {
              hostProfile: {
                select: { id: true, displayName: true, isVerifiedHost: true }
              }
            }
          },
          connectors: true,
          pricing: true,
          availabilityWindows: { orderBy: { dayOfWeek: 'asc' } },
          reviews: {
            include: { driver: { select: { fullName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 10
          }
        }
      });

      if (!charger) {
        throw new AppError(404, 'CHARGER_NOT_FOUND', 'Charger not found');
      }

      const isCommercial = charger.station.stationType === 'COMMERCIAL';
      return {
        id: charger.id,
        stationId: charger.stationId,
        stationName: charger.station.name,
        stationType: charger.station.stationType,
        name: charger.name,
        description: charger.description,
        city: charger.station.city,
        state: charger.station.state,
        latitude: charger.station.publicLatitude,
        longitude: charger.station.publicLongitude,
        isExactLocation: isCommercial,
        // Never leak residential exact address or gate code publicly
        addressSummary: isCommercial
          ? `${charger.station.addressLine1}, ${charger.station.city}`
          : `Near ${charger.station.city} (exact address revealed after confirmed booking)`,
        maxPowerKw: charger.maxPowerKw,
        currentType: charger.currentType,
        operationalStatus: charger.operationalStatus,
        verificationStatus: charger.verificationStatus,
        autoAcceptBookings: charger.autoAcceptBookings,
        isSimulatedHardware: charger.isSimulatedHardware,
        ratingAvg: charger.ratingAvg,
        reviewCount: charger.reviewCount,
        amenities: charger.station.amenities,
        images: charger.images,
        connectors: charger.connectors,
        pricing: charger.pricing,
        availabilityWindows: charger.availabilityWindows,
        reviews: charger.reviews,
        hostSummary: {
          hostProfileId: charger.station.hostProfile.id,
          displayName: charger.station.hostProfile.displayName,
          isVerifiedHost: charger.station.hostProfile.isVerifiedHost
        }
      };
    });

    res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

chargerRouter.post(
  '/',
  authenticateJwt,
  validateBody(chargerCreateSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const hostProfile = await prisma.hostProfile.findUniqueOrThrow({
        where: { userId: req.user!.id }
      });
      const station = await prisma.station.findFirst({
        where: { id: req.body.stationId, hostProfileId: hostProfile.id }
      });
      if (!station) {
        throw new AppError(404, 'STATION_NOT_FOUND', 'Station not found for this host');
      }

      if (req.body.pricing.maxPriceLimitPaise < req.body.pricing.minPriceLimitPaise) {
        throw new AppError(400, 'INVALID_PRICE_LIMITS', 'maxPriceLimitPaise must be >= minPriceLimitPaise');
      }

      const charger = await prisma.charger.create({
        data: {
          stationId: station.id,
          name: req.body.name,
          description: req.body.description ?? null,
          currentType: req.body.currentType,
          maxPowerKw: req.body.maxPowerKw,
          autoAcceptBookings: req.body.autoAcceptBookings,
          isSimulatedHardware: req.body.isSimulatedHardware,
          ocppIdentity: req.body.ocppIdentity ?? `CS-${Date.now()}`,
          images: req.body.images,
          verificationDocs: req.body.verificationDocs,
          verificationStatus: 'PENDING',
          connectors: {
            create: req.body.connectors
          },
          pricing: {
            create: {
              ...req.body.pricing,
              currency: 'INR'
            }
          },
          availabilityWindows: {
            create: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
              dayOfWeek: day,
              startMinute: 0,
              endMinute: 1440,
              isAvailable: true
            }))
          },
          verifications: {
            create: {
              status: 'PENDING',
              notes: 'Submitted for ChargeShare verification review',
              documentUrls: req.body.verificationDocs
            }
          }
        },
        include: { connectors: true, pricing: true, availabilityWindows: true }
      });

      await recordAuditLog({
        actorId: req.user!.id,
        action: 'CHARGER_CREATED',
        resourceType: 'CHARGER',
        resourceId: charger.id
      });

      await invalidateCachePrefix('discovery:');
      await invalidateCachePrefix('admin:');
      void syncToFirebaseRtdb(`chargers/${charger.id}`, {
        id: charger.id,
        stationId: charger.stationId,
        name: charger.name,
        currentType: charger.currentType,
        maxPowerKw: charger.maxPowerKw,
        operationalStatus: charger.operationalStatus,
        verificationStatus: charger.verificationStatus,
        pricing: charger.pricing,
        connectors: charger.connectors,
        station: {
          id: station.id,
          name: station.name,
          stationType: station.stationType,
          city: station.city,
          state: station.state,
          latitude: station.latitude,
          longitude: station.longitude,
          publicLatitude: station.publicLatitude,
          publicLongitude: station.publicLongitude
        }
      });

      res.status(201).json({ success: true, data: charger });
    } catch (err) {
      next(err);
    }
  }
);

chargerRouter.put(
  '/:id/availability',
  authenticateJwt,
  validateBody(z.object({ windows: z.array(availabilityWindowSchema).min(1) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const chargerId = String(req.params.id);
      const charger = await prisma.charger.findFirst({
        where: { id: chargerId, station: { hostProfile: { userId: req.user!.id } } }
      });
      if (!charger) throw new AppError(404, 'CHARGER_NOT_FOUND', 'Charger not found for host');

      const windows = await prisma.$transaction(async (tx) => {
        await tx.chargerAvailability.deleteMany({ where: { chargerId } });
        return tx.chargerAvailability.createManyAndReturn({
          data: req.body.windows.map((w: z.infer<typeof availabilityWindowSchema>) => ({
            chargerId,
            ...w
          }))
        });
      });
      res.json({ success: true, data: windows });
    } catch (err) {
      next(err);
    }
  }
);

chargerRouter.patch(
  '/:id/pricing',
  authenticateJwt,
  validateBody(updateChargerPricingSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const chargerId = String(req.params.id);
      const charger = await prisma.charger.findFirst({
        where: { id: chargerId, station: { hostProfile: { userId: req.user!.id } } },
        include: { pricing: true }
      });
      if (!charger || !charger.pricing) {
        throw new AppError(404, 'CHARGER_NOT_FOUND', 'Charger not found for host');
      }

      const updated = await prisma.chargerPricing.update({
        where: { chargerId },
        data: req.body
      });

      await invalidateCachePrefix('discovery:');
      await invalidateCachePrefix(`charger:${chargerId}`);

      await recordAuditLog({
        actorId: req.user!.id,
        action: 'CHARGER_PRICING_UPDATED',
        resourceType: 'CHARGER',
        resourceId: chargerId,
        metadata: req.body
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);
