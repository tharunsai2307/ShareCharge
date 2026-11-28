import type { NextFunction, Request, Response } from 'express';
import { getRedis, isRedisAvailable } from '../lib/redis.js';
import type { AuthenticatedRequest } from './auth.js';

interface MemoryWindow {
  count: number;
  resetAt: number;
}

const memoryLimiterMap = new Map<string, MemoryWindow>();
let blockedRequestsCount = 0;

export function getRateLimiterStats() {
  return {
    store: isRedisAvailable() ? 'REDIS_DISTRIBUTED' : 'MEMORY_FALLBACK',
    blockedRequests: blockedRequestsCount
  };
}

export function createRedisRateLimiter(options: {
  name: string;
  windowSeconds: number;
  maxRequests: number;
}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const identity = authReq.user?.id ?? req.ip ?? 'anonymous';
    const bucketKey = `rl:${options.name}:${identity}`;

    let currentCount = 1;
    let ttlRemaining = options.windowSeconds;

    const redis = getRedis();
    if (redis && isRedisAvailable()) {
      try {
        const multi = redis.multi();
        multi.incr(bucketKey);
        multi.ttl(bucketKey);
        const results = await multi.exec();
        const countVal = Number(results?.[0]?.[1] ?? 1);
        const ttlVal = Number(results?.[1]?.[1] ?? -1);

        currentCount = countVal;
        if (ttlVal < 0) {
          await redis.expire(bucketKey, options.windowSeconds);
          ttlRemaining = options.windowSeconds;
        } else {
          ttlRemaining = ttlVal;
        }
      } catch {
        // Fallback to in-memory window below
        const now = Date.now();
        const existing = memoryLimiterMap.get(bucketKey);
        if (!existing || existing.resetAt <= now) {
          memoryLimiterMap.set(bucketKey, {
            count: 1,
            resetAt: now + options.windowSeconds * 1000
          });
          currentCount = 1;
          ttlRemaining = options.windowSeconds;
        } else {
          existing.count += 1;
          currentCount = existing.count;
          ttlRemaining = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        }
      }
    } else {
      const now = Date.now();
      const existing = memoryLimiterMap.get(bucketKey);
      if (!existing || existing.resetAt <= now) {
        memoryLimiterMap.set(bucketKey, {
          count: 1,
          resetAt: now + options.windowSeconds * 1000
        });
        currentCount = 1;
        ttlRemaining = options.windowSeconds;
      } else {
        existing.count += 1;
        currentCount = existing.count;
        ttlRemaining = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      }
    }

    const remaining = Math.max(0, options.maxRequests - currentCount);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(ttlRemaining));

    if (currentCount > options.maxRequests) {
      blockedRequestsCount += 1;
      res.setHeader('Retry-After', String(ttlRemaining));
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many requests on ${options.name}. Retry after ${ttlRemaining}s.`
        }
      });
      return;
    }

    next();
  };
}

export const authRateLimiter = createRedisRateLimiter({
  name: 'auth',
  windowSeconds: 900, // 15 minutes
  maxRequests: 25
});

export const discoveryRateLimiter = createRedisRateLimiter({
  name: 'discovery',
  windowSeconds: 60,
  maxRequests: 90
});

export const apiRateLimiter = createRedisRateLimiter({
  name: 'api',
  windowSeconds: 60,
  maxRequests: 240
});
