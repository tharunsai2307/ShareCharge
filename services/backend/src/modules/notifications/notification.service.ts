import { SOCKET_EVENTS } from '@chargeshare/shared-config';
import type { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { emitRealtime } from '../../lib/socket.js';

export async function sendNotification(params: {
  userId: string;
  title: string;
  body: string;
  category: string;
  data?: Record<string, unknown>;
}) {
  const notification = await prisma.notification.create({
    data: {
      userId: params.userId,
      title: params.title,
      body: params.body,
      category: params.category,
      data: (params.data as Prisma.InputJsonValue | undefined) ?? undefined
    }
  });

  emitRealtime(`user:${params.userId}`, SOCKET_EVENTS.NOTIFICATION_NEW, notification);

  // Best-effort Expo Push API dispatch when user has registered push token
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { expoPushToken: true }
  });
  if (user?.expoPushToken && user.expoPushToken.startsWith('ExponentPushToken')) {
    fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.expoAccessToken ? { Authorization: `Bearer ${env.expoAccessToken}` } : {})
      },
      body: JSON.stringify({
        to: user.expoPushToken,
        title: params.title,
        body: params.body,
        data: params.data ?? {}
      })
    }).catch((err: unknown) => {
      logger.warn({ err }, 'Expo push delivery failed');
    });
  }

  return notification;
}
