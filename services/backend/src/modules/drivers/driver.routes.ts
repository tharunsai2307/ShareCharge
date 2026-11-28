import { Router } from 'express';
import { vehicleCreateSchema } from '@chargeshare/validation';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../middleware/errorHandler.js';

export const driverRouter = Router();

driverRouter.use(authenticateJwt);

driverRouter.get('/profile', async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await prisma.driverProfile.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: { userId: req.user!.id, preferredConnectors: ['CCS2', 'TYPE_2'] },
      include: { vehicles: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] } }
    });
    res.json({ success: true, data: profile });
  } catch (err) {
    next(err);
  }
});

driverRouter.get('/vehicles', async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await prisma.driverProfile.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: { userId: req.user!.id }
    });
    const vehicles = await prisma.vehicle.findMany({
      where: { driverProfileId: profile.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }]
    });
    res.json({ success: true, data: vehicles });
  } catch (err) {
    next(err);
  }
});

driverRouter.post(
  '/vehicles',
  validateBody(vehicleCreateSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await prisma.driverProfile.upsert({
        where: { userId: req.user!.id },
        update: {},
        create: { userId: req.user!.id }
      });

      const vehicle = await prisma.$transaction(async (tx) => {
        if (req.body.isDefault) {
          await tx.vehicle.updateMany({
            where: { driverProfileId: profile.id },
            data: { isDefault: false }
          });
        }
        return tx.vehicle.create({
          data: {
            driverProfileId: profile.id,
            ...req.body
          }
        });
      });

      res.status(201).json({ success: true, data: vehicle });
    } catch (err) {
      next(err);
    }
  }
);

driverRouter.patch('/vehicles/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await prisma.driverProfile.findUniqueOrThrow({ where: { userId: req.user!.id } });
    const existing = await prisma.vehicle.findFirst({
      where: { id: String(req.params.id), driverProfileId: profile.id }
    });
    if (!existing) throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found');

    const updated = await prisma.vehicle.update({
      where: { id: existing.id },
      data: {
        currentSocPercent:
          typeof req.body.currentSocPercent === 'number'
            ? Math.max(0, Math.min(100, req.body.currentSocPercent))
            : existing.currentSocPercent,
        isDefault: typeof req.body.isDefault === 'boolean' ? req.body.isDefault : existing.isDefault
      }
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

driverRouter.delete('/vehicles/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await prisma.driverProfile.findUniqueOrThrow({ where: { userId: req.user!.id } });
    const existing = await prisma.vehicle.findFirst({
      where: { id: String(req.params.id), driverProfileId: profile.id }
    });
    if (!existing) throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found');
    await prisma.vehicle.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});
