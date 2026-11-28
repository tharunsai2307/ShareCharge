import { Router } from 'express';
import { createDisputeSchema, createReviewSchema } from '@chargeshare/validation';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';

export const reviewRouter = Router();
reviewRouter.use(authenticateJwt);

reviewRouter.post(
  '/reviews',
  validateBody(createReviewSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const booking = await prisma.booking.findUnique({ where: { id: req.body.bookingId } });
      if (!booking || booking.driverId !== req.user!.id) {
        throw new AppError(404, 'BOOKING_NOT_FOUND', 'Completed booking not found for driver');
      }
      if (booking.status !== 'COMPLETED') {
        throw new AppError(409, 'BOOKING_NOT_COMPLETED', 'Only completed bookings can be reviewed');
      }

      const review = await prisma.$transaction(async (tx) => {
        const created = await tx.review.create({
          data: {
            bookingId: booking.id,
            chargerId: booking.chargerId,
            driverId: req.user!.id,
            rating: req.body.rating,
            comment: req.body.comment ?? null
          }
        });

        const agg = await tx.review.aggregate({
          where: { chargerId: booking.chargerId },
          _avg: { rating: true },
          _count: { rating: true }
        });

        await tx.charger.update({
          where: { id: booking.chargerId },
          data: {
            ratingAvg: Number((agg._avg.rating ?? req.body.rating).toFixed(2)),
            reviewCount: agg._count.rating
          }
        });

        return created;
      });

      res.status(201).json({ success: true, data: review });
    } catch (err) {
      next(err);
    }
  }
);

reviewRouter.post(
  '/disputes',
  validateBody(createDisputeSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const booking = await prisma.booking.findUnique({ where: { id: req.body.bookingId } });
      if (!booking || (booking.driverId !== req.user!.id && booking.hostId !== req.user!.id)) {
        throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
      }

      const dispute = await prisma.dispute.create({
        data: {
          bookingId: booking.id,
          reporterId: req.user!.id,
          category: req.body.category,
          description: req.body.description
        }
      });
      res.status(201).json({ success: true, data: dispute });
    } catch (err) {
      next(err);
    }
  }
);

reviewRouter.get('/support-tickets', async (req: AuthenticatedRequest, res, next) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { creatorId: req.user!.id },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: tickets });
  } catch (err) {
    next(err);
  }
});

reviewRouter.post('/support-tickets', async (req: AuthenticatedRequest, res, next) => {
  try {
    const ticket = await prisma.supportTicket.create({
      data: {
        creatorId: req.user!.id,
        subject: String(req.body?.subject ?? 'Support inquiry'),
        description: String(req.body?.description ?? ''),
        priority: String(req.body?.priority ?? 'MEDIUM')
      }
    });
    res.status(201).json({ success: true, data: ticket });
  } catch (err) {
    next(err);
  }
});
