import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { RoleName } from '@chargeshare/shared-types';
import { ROLE_PERMISSIONS } from '@chargeshare/shared-config';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    roles: RoleName[];
  };
}

export async function authenticateJwt(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Missing Bearer authorization token' }
    });
    return;
  }

  const token = header.slice(7).trim();
  try {
    let decoded: { sub: string; email?: string; roles?: RoleName[] } | null = null;
    try {
      decoded = jwt.verify(token, env.jwtSecret) as { sub: string; email?: string; roles?: RoleName[] };
    } catch {
      if (env.supabaseJwtSecret) {
        decoded = jwt.verify(token, env.supabaseJwtSecret) as { sub: string; email?: string };
      } else {
        throw new Error('Invalid token');
      }
    }

    const dbUser = await prisma.user.findFirst({
      where: {
        OR: [{ id: decoded.sub }, { supabaseUserId: decoded.sub }]
      },
      include: { roles: true }
    });

    if (!dbUser || !dbUser.isActive) {
      res.status(401).json({
        success: false,
        error: { code: 'USER_INACTIVE', message: 'User account is inactive or not found' }
      });
      return;
    }

    req.user = {
      id: dbUser.id,
      email: dbUser.email,
      roles: dbUser.roles.map((r) => r.role as RoleName)
    };
    next();
  } catch {
    res.status(401).json({
      success: false,
      error: { code: 'INVALID_TOKEN', message: 'Invalid or expired authentication token' }
    });
  }
}

export function requireRoles(...allowedRoles: RoleName[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const userRoles = req.user?.roles ?? [];
    const hasMatch =
      userRoles.includes('ADMIN') || allowedRoles.some((r) => userRoles.includes(r));
    if (!hasMatch) {
      res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: `Requires one of roles: ${allowedRoles.join(', ')}`
        }
      });
      return;
    }
    next();
  };
}

export function requirePermission(permission: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const userRoles = req.user?.roles ?? [];
    const granted = userRoles.some((role) => {
      const perms = ROLE_PERMISSIONS[role] as readonly string[] | undefined;
      return perms?.includes('*') || perms?.includes(permission);
    });
    if (!granted) {
      res.status(403).json({
        success: false,
        error: { code: 'PERMISSION_DENIED', message: `Missing permission: ${permission}` }
      });
      return;
    }
    next();
  };
}

export function authenticateIotBridge(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const key = req.headers['x-iot-api-key'];
  if (key !== env.backendIotApiKey) {
    res.status(401).json({
      success: false,
      error: { code: 'INVALID_IOT_KEY', message: 'Unauthorized IoT gateway bridge request' }
    });
    return;
  }
  next();
}
