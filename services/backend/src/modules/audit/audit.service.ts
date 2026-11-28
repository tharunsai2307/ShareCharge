import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

export async function recordAuditLog(params: {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}) {
  return prisma.auditLog.create({
    data: {
      actorId: params.actorId ?? null,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      ipAddress: params.ipAddress ?? null,
      metadata: (params.metadata as Prisma.InputJsonValue | undefined) ?? undefined
    }
  });
}
