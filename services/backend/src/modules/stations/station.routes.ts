import { Router } from 'express';
import { stationCreateSchema } from '@chargeshare/validation';
import { invalidateCachePrefix } from '../../lib/cache.js';
import { syncToFirebaseRtdb } from '../../lib/firebaseSync.js';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { computePublicCoordinates } from '../../utils/geo.js';
import { AppError } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../audit/audit.service.js';

export const stationRouter = Router();

stationRouter.post(
  '/',
  authenticateJwt,
  validateBody(stationCreateSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const hostProfile = await prisma.hostProfile.upsert({
        where: { userId: req.user!.id },
        update: {},
        create: { userId: req.user!.id, displayName: 'Host Hub', hostType: req.body.stationType }
      });

      if (req.body.organizationId) {
        const member = await prisma.organizationMember.findUnique({
          where: {
            organizationId_userId: {
              organizationId: req.body.organizationId,
              userId: req.user!.id
            }
          }
        });
        if (!member) {
          throw new AppError(403, 'NOT_ORG_MEMBER', 'You are not a member of this organization');
        }
      }

      const { publicLatitude, publicLongitude } = computePublicCoordinates(
        req.body.latitude,
        req.body.longitude,
        req.body.stationType,
        `${req.user!.id}:${req.body.name}`
      );

      const station = await prisma.station.create({
        data: {
          hostProfileId: hostProfile.id,
          organizationId: req.body.organizationId ?? null,
          name: req.body.name,
          stationType: req.body.stationType,
          addressLine1: req.body.addressLine1,
          addressLine2: req.body.addressLine2 ?? null,
          landmark: req.body.landmark ?? null,
          city: req.body.city,
          state: req.body.state,
          postalCode: req.body.postalCode,
          latitude: req.body.latitude,
          longitude: req.body.longitude,
          publicLatitude,
          publicLongitude,
          accessInstructions: req.body.accessInstructions ?? null,
          gateCode: req.body.gateCode ?? null,
          amenities: req.body.amenities ?? []
        }
      });

      await recordAuditLog({
        actorId: req.user!.id,
        action: 'STATION_CREATED',
        resourceType: 'STATION',
        resourceId: station.id,
        metadata: { stationType: station.stationType, city: station.city }
      });

      await invalidateCachePrefix('discovery:');
      await invalidateCachePrefix('admin:');
      void syncToFirebaseRtdb(`stations/${station.id}`, {
        id: station.id,
        name: station.name,
        stationType: station.stationType,
        addressLine1: station.addressLine1,
        city: station.city,
        state: station.state,
        latitude: station.latitude,
        longitude: station.longitude,
        publicLatitude: station.publicLatitude,
        publicLongitude: station.publicLongitude,
        isActive: station.isActive
      });

      res.status(201).json({ success: true, data: station });
    } catch (err) {
      next(err);
    }
  }
);
