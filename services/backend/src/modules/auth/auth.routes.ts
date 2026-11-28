import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
import {
  googleAuthSchema,
  loginSchema,
  registerSchema,
  switchModeSchema
} from '@chargeshare/validation';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../audit/audit.service.js';

export const authRouter = Router();

const supabase =
  env.supabaseUrl && env.supabaseAnonKey
    ? createClient(env.supabaseUrl, env.supabaseAnonKey)
    : null;

function issueAccessToken(user: { id: string; email: string; roles: string[] }) {
  const expiresIn = 60 * 60 * 24 * 7; // 7 days
  const accessToken = jwt.sign(
    { sub: user.id, email: user.email, roles: user.roles },
    env.jwtSecret,
    { expiresIn }
  );
  return { accessToken, expiresIn };
}

function serializeUser(user: {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  activeMode: string;
  isVerified: boolean;
  createdAt: Date;
  roles: Array<{ role: string }>;
}) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    roles: user.roles.map((r) => r.role),
    activeMode: user.activeMode,
    isVerified: user.isVerified,
    createdAt: user.createdAt.toISOString()
  };
}

authRouter.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const { email, password, fullName, phone, initialMode } = req.body;
    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: email.toLowerCase(),
          passwordHash,
          fullName,
          phone: phone ?? null,
          activeMode: initialMode,
          isVerified: true,
          roles: {
            create: [{ role: 'DRIVER' }, { role: 'HOST' }]
          },
          driverProfile: {
            create: { preferredConnectors: ['CCS2', 'TYPE_2'] }
          },
          hostProfile: {
            create: {
              displayName: `${fullName}'s Charging Hub`,
              hostType: 'RESIDENTIAL'
            }
          }
        },
        include: { roles: true }
      });

      await tx.ledgerAccount.create({
        data: {
          accountCode: `HOST_PAYABLE_${created.id}`,
          ownerUserId: created.id,
          accountType: 'HOST_PAYABLE',
          balancePaise: 0
        }
      });

      return created;
    });

    await recordAuditLog({
      actorId: user.id,
      action: 'USER_REGISTERED',
      resourceType: 'USER',
      resourceId: user.id,
      ipAddress: req.ip
    });

    const tokens = issueAccessToken({
      id: user.id,
      email: user.email,
      roles: user.roles.map((r) => r.role)
    });

    res.status(201).json({
      success: true,
      data: { user: serializeUser(user), tokens }
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { roles: true }
    });
    if (!user || !user.passwordHash) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'User account is suspended');
    }

    const tokens = issueAccessToken({
      id: user.id,
      email: user.email,
      roles: user.roles.map((r) => r.role)
    });

    res.json({
      success: true,
      data: { user: serializeUser(user), tokens }
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/google', validateBody(googleAuthSchema), async (req, res, next) => {
  try {
    const { idToken, email: fallbackEmail, fullName: fallbackName } = req.body;
    let verifiedEmail = fallbackEmail;
    let verifiedName = fallbackName ?? 'ChargeShare Driver';
    let supabaseUid: string | undefined;

    if (supabase && !env.supabaseUrl.includes('your-project')) {
      const { data, error } = await supabase.auth.getUser(idToken);
      if (error || !data.user?.email) {
        throw new AppError(401, 'GOOGLE_AUTH_FAILED', 'Unable to verify Google/Supabase OAuth token');
      }
      verifiedEmail = data.user.email;
      verifiedName = (data.user.user_metadata?.full_name as string | undefined) ?? verifiedName;
      supabaseUid = data.user.id;
    } else if (!verifiedEmail) {
      throw new AppError(
        400,
        'GOOGLE_AUTH_DEV_EMAIL_REQUIRED',
        'Configure SUPABASE_URL/ANON_KEY for Google OAuth or provide email in dev sandbox mode'
      );
    }

    let user = await prisma.user.findUnique({
      where: { email: verifiedEmail.toLowerCase() },
      include: { roles: true }
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email: verifiedEmail.toLowerCase(),
          supabaseUserId: supabaseUid,
          fullName: verifiedName,
          activeMode: 'DRIVER',
          isVerified: true,
          roles: { create: [{ role: 'DRIVER' }, { role: 'HOST' }] },
          driverProfile: { create: { preferredConnectors: ['CCS2', 'TYPE_2'] } },
          hostProfile: { create: { displayName: `${verifiedName}'s Hub`, hostType: 'RESIDENTIAL' } }
        },
        include: { roles: true }
      });
    }

    const tokens = issueAccessToken({
      id: user.id,
      email: user.email,
      roles: user.roles.map((r) => r.role)
    });

    res.json({ success: true, data: { user: serializeUser(user), tokens } });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.user!.id },
      include: { roles: true, driverProfile: true, hostProfile: true }
    });
    res.json({
      success: true,
      data: {
        ...serializeUser(user),
        driverProfile: user.driverProfile,
        hostProfile: user.hostProfile
      }
    });
  } catch (err) {
    next(err);
  }
});

authRouter.patch(
  '/mode',
  authenticateJwt,
  validateBody(switchModeSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await prisma.user.update({
        where: { id: req.user!.id },
        data: { activeMode: req.body.mode },
        include: { roles: true }
      });
      res.json({ success: true, data: serializeUser(updated) });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post('/push-token', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
  try {
    const token = String(req.body?.expoPushToken ?? '');
    if (!token) throw new AppError(400, 'INVALID_TOKEN', 'expoPushToken is required');
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { expoPushToken: token }
    });
    res.json({ success: true, data: { registered: true } });
  } catch (err) {
    next(err);
  }
});
