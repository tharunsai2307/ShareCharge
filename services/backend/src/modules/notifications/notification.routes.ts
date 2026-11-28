import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';

export const notificationRouter = Router();
notificationRouter.use(authenticateJwt);

notificationRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const items = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 40
    });
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

notificationRouter.patch('/:id/read', async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await prisma.notification.updateMany({
      where: { id: String(req.params.id), userId: req.user!.id },
      data: { isRead: true }
    });
    res.json({ success: true, data: { updated: updated.count } });
  } catch (err) {
    next(err);
  }
});
