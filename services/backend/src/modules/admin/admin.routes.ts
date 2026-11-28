import { Router } from 'express';
import { verifyChargerSchema } from '@chargeshare/validation';
import { getCacheStats, invalidateCachePrefix, withCache } from '../../lib/cache.js';
import { syncToFirebaseRtdb } from '../../lib/firebaseSync.js';
import { prisma } from '../../lib/prisma.js';
import { isRedisAvailable } from '../../lib/redis.js';
import { authenticateJwt, requireRoles, type AuthenticatedRequest } from '../../middleware/auth.js';
import { getRateLimiterStats } from '../../middleware/rateLimiter.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { sendNotification } from '../notifications/notification.service.js';

export const adminRouter = Router();

adminRouter.use(authenticateJwt, requireRoles('ADMIN', 'SUPPORT_OPERATOR'));

// 1. Overview dashboard (cached 15s in Redis)
adminRouter.get('/overview', async (_req, res, next) => {
  try {
    const { value: data, hit } = await withCache('admin:overview', 15, async () => {
      const [
        totalUsers,
        totalStations,
        residentialChargers,
        commercialChargers,
        pendingVerifications,
        totalBookings,
        activeSessions,
        capturedPayments,
        openDisputes,
        openTickets,
        energyAgg
      ] = await Promise.all([
        prisma.user.count(),
        prisma.station.count(),
        prisma.charger.count({ where: { station: { stationType: 'RESIDENTIAL' } } }),
        prisma.charger.count({ where: { station: { stationType: 'COMMERCIAL' } } }),
        prisma.charger.count({ where: { verificationStatus: 'PENDING' } }),
        prisma.booking.count(),
        prisma.chargingSession.count({ where: { status: 'ACTIVE' } }),
        prisma.payment.aggregate({
          where: { status: 'CAPTURED' },
          _sum: { amountPaise: true },
          _count: { id: true }
        }),
        prisma.dispute.count({ where: { status: { in: ['OPEN', 'INVESTIGATING'] } } }),
        prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
        prisma.chargingSession.aggregate({
          _sum: { energyConsumedWh: true }
        })
      ]);

      return {
        totalUsers,
        totalStations,
        residentialChargers,
        commercialChargers,
        pendingVerifications,
        totalBookings,
        activeSessions,
        totalRevenuePaise: capturedPayments._sum.amountPaise ?? 0,
        capturedPaymentsCount: capturedPayments._count.id,
        totalEnergyDeliveredWh: energyAgg._sum.energyConsumedWh ?? 0,
        openDisputes,
        openTickets
      };
    });

    res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// 2. User management
adminRouter.get('/users', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      include: { roles: true, driverProfile: true, hostProfile: true },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    res.json({
      success: true,
      data: users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        phone: u.phone,
        activeMode: u.activeMode,
        isVerified: u.isVerified,
        isActive: u.isActive,
        roles: u.roles.map((r) => r.role),
        createdAt: u.createdAt
      }))
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/users/:id/status', requireRoles('ADMIN'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { isActive: Boolean(req.body?.isActive) }
    });
    await recordAuditLog({
      actorId: req.user!.id,
      action: updated.isActive ? 'USER_ACTIVATED' : 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: updated.id
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// 3. Organization management
adminRouter.get('/organizations', async (_req, res, next) => {
  try {
    const orgs = await prisma.organization.findMany({
      include: {
        _count: { select: { stations: true, members: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: orgs });
  } catch (err) {
    next(err);
  }
});

// 4 & 5 & 6. Residential verification, Commercial stations, All chargers
adminRouter.get('/chargers', async (req, res, next) => {
  try {
    const stationType = req.query.stationType as 'RESIDENTIAL' | 'COMMERCIAL' | undefined;
    const verificationStatus = req.query.verificationStatus as string | undefined;
    const chargers = await prisma.charger.findMany({
      where: {
        ...(stationType ? { station: { stationType } } : {}),
        ...(verificationStatus ? { verificationStatus: verificationStatus as never } : {})
      },
      include: {
        station: { include: { hostProfile: { include: { user: { select: { email: true, fullName: true } } } } } },
        connectors: true,
        pricing: true,
        verifications: { orderBy: { createdAt: 'desc' }, take: 3 }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: chargers });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/stations', async (req, res, next) => {
  try {
    const stationType = req.query.stationType as 'RESIDENTIAL' | 'COMMERCIAL' | undefined;
    const stations = await prisma.station.findMany({
      where: stationType ? { stationType } : undefined,
      include: {
        organization: true,
        hostProfile: true,
        chargers: { include: { pricing: true, connectors: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: stations });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/chargers/:id/verify',
  requireRoles('ADMIN'),
  validateBody(verifyChargerSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const chargerId = String(req.params.id);
      const updated = await prisma.$transaction(async (tx) => {
        const charger = await tx.charger.update({
          where: { id: chargerId },
          data: { verificationStatus: req.body.status },
          include: { station: { include: { hostProfile: true } } }
        });
        await tx.chargerVerification.create({
          data: {
            chargerId,
            reviewerId: req.user!.id,
            status: req.body.status,
            notes: req.body.notes ?? null,
            reviewedAt: new Date()
          }
        });
        return charger;
      });

      await sendNotification({
        userId: updated.station.hostProfile.userId,
        title: `Charger ${req.body.status}`,
        body: `Your charger "${updated.name}" verification status is now ${req.body.status}.`,
        category: 'VERIFICATION',
        data: { chargerId: updated.id, status: req.body.status }
      });

      await recordAuditLog({
        actorId: req.user!.id,
        action: `CHARGER_VERIFICATION_${req.body.status}`,
        resourceType: 'CHARGER',
        resourceId: chargerId,
        metadata: { notes: req.body.notes }
      });

      await invalidateCachePrefix('discovery:');
      await invalidateCachePrefix('admin:');
      void syncToFirebaseRtdb(`chargers/${chargerId}`, { verificationStatus: req.body.status }, 'PATCH');

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

// 7. Booking monitoring
adminRouter.get('/bookings', async (_req, res, next) => {
  try {
    const bookings = await prisma.booking.findMany({
      include: {
        driver: { select: { fullName: true, email: true } },
        charger: { include: { station: { select: { name: true, city: true, stationType: true } } } },
        session: true
      },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    res.json({ success: true, data: bookings });
  } catch (err) {
    next(err);
  }
});

// 8. Active charging sessions
adminRouter.get('/sessions', async (_req, res, next) => {
  try {
    const sessions = await prisma.chargingSession.findMany({
      include: {
        driver: { select: { fullName: true, email: true } },
        charger: { include: { station: { select: { name: true, city: true } } } },
        booking: { select: { bookingCode: true } }
      },
      orderBy: { startedAt: 'desc' },
      take: 100
    });
    res.json({ success: true, data: sessions });
  } catch (err) {
    next(err);
  }
});

// 9. Payments & transactions
adminRouter.get('/payments', async (_req, res, next) => {
  try {
    const [payments, transactions] = await Promise.all([
      prisma.payment.findMany({
        include: {
          driver: { select: { fullName: true, email: true } },
          booking: { select: { bookingCode: true } },
          refunds: true
        },
        orderBy: { createdAt: 'desc' },
        take: 100
      }),
      prisma.transaction.findMany({
        include: { ledgerEntries: { include: { account: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100
      })
    ]);
    res.json({ success: true, data: { payments, transactions } });
  } catch (err) {
    next(err);
  }
});

// 10. Host earnings & payouts
adminRouter.get('/payouts', async (_req, res, next) => {
  try {
    const [hosts, payouts] = await Promise.all([
      prisma.hostProfile.findMany({
        include: { user: { select: { fullName: true, email: true } } },
        orderBy: { totalEarningsPaise: 'desc' }
      }),
      prisma.hostPayout.findMany({
        include: { hostProfile: { include: { user: { select: { fullName: true, email: true } } } } },
        orderBy: { createdAt: 'desc' }
      })
    ]);
    res.json({ success: true, data: { hosts, payouts } });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/payouts/:id/settle', requireRoles('ADMIN'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const payout = await prisma.hostPayout.update({
      where: { id: String(req.params.id) },
      data: { status: 'SETTLED', settledAt: new Date() }
    });
    await recordAuditLog({
      actorId: req.user!.id,
      action: 'HOST_PAYOUT_SETTLED_SIMULATED',
      resourceType: 'HOST_PAYOUT',
      resourceId: payout.id
    });
    res.json({ success: true, data: payout });
  } catch (err) {
    next(err);
  }
});

// 11 & 12 & 13. AI demand analytics, dynamic pricing analytics, geo demand map
adminRouter.get('/ai-analytics', async (_req, res, next) => {
  try {
    const [models, pricingRecs, recLogs, stations] = await Promise.all([
      prisma.modelVersion.findMany({ orderBy: { trainedAt: 'desc' } }),
      prisma.pricingRecommendation.findMany({
        include: { charger: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 40
      }),
      prisma.recommendationLog.findMany({
        include: { charger: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 40
      }),
      prisma.station.findMany({
        select: {
          id: true,
          name: true,
          city: true,
          stationType: true,
          publicLatitude: true,
          publicLongitude: true,
          chargers: { select: { id: true, operationalStatus: true, maxPowerKw: true } }
        }
      })
    ]);
    res.json({
      success: true,
      data: { models, pricingRecommendations: pricingRecs, recommendationLogs: recLogs, stations }
    });
  } catch (err) {
    next(err);
  }
});

// 14. Disputes
adminRouter.get('/disputes', async (_req, res, next) => {
  try {
    const disputes = await prisma.dispute.findMany({
      include: {
        reporter: { select: { fullName: true, email: true } },
        booking: { select: { bookingCode: true, status: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: disputes });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/disputes/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const dispute = await prisma.dispute.update({
      where: { id: String(req.params.id) },
      data: {
        status: req.body.status,
        resolution: req.body.resolution ?? undefined,
        resolvedAt: req.body.status === 'RESOLVED' ? new Date() : undefined
      }
    });
    await recordAuditLog({
      actorId: req.user!.id,
      action: 'DISPUTE_UPDATED',
      resourceType: 'DISPUTE',
      resourceId: dispute.id,
      metadata: { status: dispute.status }
    });
    res.json({ success: true, data: dispute });
  } catch (err) {
    next(err);
  }
});

// 15. Support tickets
adminRouter.get('/support-tickets', async (_req, res, next) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      include: { creator: { select: { fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: tickets });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/support-tickets/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const ticket = await prisma.supportTicket.update({
      where: { id: String(req.params.id) },
      data: {
        status: req.body.status,
        assigneeId: req.user!.id
      }
    });
    res.json({ success: true, data: ticket });
  } catch (err) {
    next(err);
  }
});

// 16. Audit logs
adminRouter.get('/audit-logs', async (_req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 150
    });
    res.json({ success: true, data: logs });
  } catch (err) {
    next(err);
  }
});

// 17. IoT device monitoring
adminRouter.get('/iot-devices', async (_req, res, next) => {
  try {
    const [chargers, recentEvents] = await Promise.all([
      prisma.charger.findMany({
        include: {
          station: { select: { name: true, city: true, stationType: true } },
          telemetry: { orderBy: { recordedAt: 'desc' }, take: 1 }
        },
        orderBy: { lastHeartbeatAt: 'desc' }
      }),
      prisma.deviceEvent.findMany({
        include: { charger: { select: { name: true, ocppIdentity: true } } },
        orderBy: { createdAt: 'desc' },
        take: 60
      })
    ]);
    res.json({ success: true, data: { chargers, recentEvents } });
  } catch (err) {
    next(err);
  }
});

// 18. System health
adminRouter.get('/system-health', async (_req, res, next) => {
  try {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }

    let aiEngineOk = false;
    try {
      const aiRes = await fetch(`${process.env.AI_ENGINE_URL ?? 'http://localhost:8000'}/health`, {
        signal: AbortSignal.timeout(1500)
      });
      aiEngineOk = aiRes.ok;
    } catch {
      aiEngineOk = false;
    }

    res.json({
      success: true,
      data: {
        backend: { status: 'UP', uptimeSeconds: Math.round(process.uptime()) },
        database: { status: dbOk ? 'UP' : 'DOWN' },
        redis: { status: isRedisAvailable() ? 'UP' : 'FALLBACK_MEMORY' },
        cache: getCacheStats(),
        rateLimiter: getRateLimiterStats(),
        aiEngine: { status: aiEngineOk ? 'UP' : 'UNREACHABLE' },
        timestamp: new Date().toISOString()
      }
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.all('*', (_req, _res, next) => {
  next(new AppError(404, 'ADMIN_ROUTE_NOT_FOUND', 'Unknown admin endpoint'));
});
