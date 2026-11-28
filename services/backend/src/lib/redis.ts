import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from './logger.js';

let redisClient: Redis | null = null;
let redisAvailable = false;

// In-memory TTL fallback ONLY when Redis is unreachable in local dev/unit tests
const localHoldFallback = new Map<string, { value: string; expiresAt: number }>();

export function getRedis(): Redis | null {
  if (redisClient) return redisClient;
  try {
    redisClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      retryStrategy(times: number) {
        if (times > 3) return null;
        return Math.min(times * 200, 1000);
      }
    });
    redisClient.on('ready', () => {
      redisAvailable = true;
      logger.info('Redis connected');
    });
    redisClient.on('error', (err: Error) => {
      redisAvailable = false;
      logger.warn({ err: err.message }, 'Redis connection error; fallback guard active');
    });
  } catch {
    redisClient = null;
  }
  return redisClient;
}

export function isRedisAvailable(): boolean {
  return redisAvailable;
}

/**
 * Acquires a short-lived distributed hold lock on a connector time slot.
 * Prevents concurrent race conditions before PostgreSQL exclusion constraints commit.
 */
export async function acquireSlotHold(
  key: string,
  value: string,
  ttlSeconds: number
): Promise<boolean> {
  const redis = getRedis();
  if (redis && redisAvailable) {
    const res = await redis.set(key, value, 'EX', ttlSeconds, 'NX');
    return res === 'OK';
  }
  const now = Date.now();
  const existing = localHoldFallback.get(key);
  if (existing && existing.expiresAt > now) {
    return false;
  }
  localHoldFallback.set(key, { value, expiresAt: now + ttlSeconds * 1000 });
  return true;
}

export async function releaseSlotHold(key: string): Promise<void> {
  const redis = getRedis();
  if (redis && redisAvailable) {
    await redis.del(key);
    return;
  }
  localHoldFallback.delete(key);
}
