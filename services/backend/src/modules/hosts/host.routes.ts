import { Router } from 'express';
import { organizationCreateSchema } from '@chargeshare/validation';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../audit/audit.service.js';

export const hostRouter = Router();

hostRouter.use(authenticateJwt);

hostRouter.get('/profile', async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const hostProfile = await prisma.hostProfile.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: {
        userId: req.user!.id,
        displayName: `${user.fullName}'s Hub`,
        hostType: 'RESIDENTIAL'
      }
    });
    res.json({ success: true, data: hostProfile });
  } catch (err) {
    next(err);
  }
});

hostRouter.patch('/profile', async (req: AuthenticatedRequest, res, next) => {
  try {
    const hostProfile = await prisma.hostProfile.update({
      where: { userId: req.user!.id },
      data: {
        displayName: req.body.displayName ?? undefined,
        hostType: req.body.hostType ?? undefined,
        kycDocumentUrl: req.body.kycDocumentUrl ?? undefined,
        upiOrBankMasked: req.body.upiOrBankMasked ?? undefined
      }
    });
    res.json({ success: true, data: hostProfile });
  } catch (err) {
    next(err);
  }
});

hostRouter.get('/stations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const hostProfile = await prisma.hostProfile.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: { userId: req.user!.id, displayName: 'Host Hub', hostType: 'RESIDENTIAL' }
    });
    const stations = await prisma.station.findMany({
      where: { hostProfileId: hostProfile.id },
      include: {
        chargers: {
          include: {
            connectors: true,
            pricing: true,
            availabilityWindows: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: stations });
  } catch (err) {
    next(err);
  }
});

hostRouter.get('/earnings', async (req: AuthenticatedRequest, res, next) => {
  try {
    const hostProfile = await prisma.hostProfile.findUniqueOrThrow({
      where: { userId: req.user!.id },
      include: {
        payouts: { orderBy: { createdAt: 'desc' }, take: 20 }
      }
    });

    const ledgerAccount = await prisma.ledgerAccount.findUnique({
      where: { accountCode: `HOST_PAYABLE_${req.user!.id}` },
      include: {
        entries: { orderBy: { createdAt: 'desc' }, take: 25, include: { transaction: true } }
      }
    });

    const completedSessions = await prisma.chargingSession.findMany({
      where: { charger: { station: { hostProfileId: hostProfile.id } }, status: 'COMPLETED' },
      select: { energyConsumedWh: true, energyChargePaise: true, startedAt: true },
      orderBy: { startedAt: 'desc' },
      take: 30
    });

    res.json({
      success: true,
      data: {
        totalEarningsPaise: hostProfile.totalEarningsPaise,
        pendingPayoutPaise: hostProfile.pendingPayoutPaise,
        ledgerBalancePaise: ledgerAccount?.balancePaise ?? 0,
        payouts: hostProfile.payouts,
        recentLedgerEntries: ledgerAccount?.entries ?? [],
        recentSessions: completedSessions
      }
    });
  } catch (err) {
    next(err);
  }
});

hostRouter.post('/payouts/request', async (req: AuthenticatedRequest, res, next) => {
  try {
    const payout = await prisma.$transaction(async (tx) => {
      const hostProfile = await tx.hostProfile.findUniqueOrThrow({
        where: { userId: req.user!.id }
      });
      if (hostProfile.pendingPayoutPaise < 10000) {
        throw new AppError(
          400,
          'MIN_PAYOUT_NOT_MET',
          'Minimum ₹100.00 (10000 paise) pending balance required to request payout'
        );
      }

      const amountPaise = hostProfile.pendingPayoutPaise;
      const createdPayout = await tx.hostPayout.create({
        data: {
          hostProfileId: hostProfile.id,
          amountPaise,
          status: 'PROCESSING',
          reference: `SIM_PAYOUT_${Date.now()}_${hostProfile.id.slice(0, 6)}`,
          isSimulated: true
        }
      });

      await tx.hostProfile.update({
        where: { id: hostProfile.id },
        data: { pendingPayoutPaise: 0 }
      });

      return createdPayout;
    });

    await recordAuditLog({
      actorId: req.user!.id,
      action: 'HOST_PAYOUT_REQUESTED',
      resourceType: 'HOST_PAYOUT',
      resourceId: payout.id,
      metadata: { amountPaise: payout.amountPaise, isSimulated: true }
    });

    res.status(201).json({ success: true, data: payout });
  } catch (err) {
    next(err);
  }
});

hostRouter.post(
  '/organizations',
  validateBody(organizationCreateSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const org = await prisma.$transaction(async (tx) => {
        const created = await tx.organization.create({
          data: {
            ...req.body,
            status: 'APPROVED',
            members: { create: [{ userId: req.user!.id, role: 'ORG_ADMIN' }] }
          }
        });
        await tx.userRole.upsert({
          where: { userId_role: { userId: req.user!.id, role: 'ORG_ADMIN' } },
          update: {},
          create: { userId: req.user!.id, role: 'ORG_ADMIN' }
        });
        await tx.hostProfile.update({
          where: { userId: req.user!.id },
          data: { hostType: 'COMMERCIAL', displayName: req.body.name }
        });
        return created;
      });
      res.status(201).json({ success: true, data: org });
    } catch (err) {
      next(err);
    }
  }
);

hostRouter.get('/organizations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const memberships = await prisma.organizationMember.findMany({
      where: { userId: req.user!.id },
      include: { organization: true }
    });
    res.json({ success: true, data: memberships.map((m) => m.organization) });
  } catch (err) {
    next(err);
  }
});
