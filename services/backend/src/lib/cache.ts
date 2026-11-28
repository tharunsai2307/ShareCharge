import { getRedis, isRedisAvailable } from './redis.js';
import { logger } from './logger.js';

interface MemoryCacheEntry {
  json: string;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();
const MAX_MEMORY_ENTRIES = 500;

let cacheHits = 0;
let cacheMisses = 0;

export function getCacheStats() {
  const total = cacheHits + cacheMisses;
  return {
    backend: isRedisAvailable() ? 'REDIS' : 'MEMORY_FALLBACK',
    hits: cacheHits,
    misses: cacheMisses,
    hitRate: total === 0 ? 0 : Number((cacheHits / total).toFixed(3)),
    memoryEntries: memoryCache.size
  };
}

export async function getCache<T>(key: string): Promise<T | null> {
  const redis = getRedis();
  if (redis && isRedisAvailable()) {
    try {
      const raw = await redis.get(key);
      if (raw !== null) {
        cacheHits += 1;
        return JSON.parse(raw) as T;
      }
      cacheMisses += 1;
      return null;
    } catch (err) {
      logger.warn({ err: (err as Error).message, key }, 'Redis getCache error');
    }
  }

  const entry = memoryCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    cacheHits += 1;
    return JSON.parse(entry.json) as T;
  }
  if (entry) {
    memoryCache.delete(key);
  }
  cacheMisses += 1;
  return null;
}

export async function setCache(key: string, value: unknown, ttlSeconds = 30): Promise<void> {
  const json = JSON.stringify(value);
  const redis = getRedis();
  if (redis && isRedisAvailable()) {
    try {
      await redis.set(key, json, 'EX', Math.max(1, ttlSeconds));
      return;
    } catch (err) {
      logger.warn({ err: (err as Error).message, key }, 'Redis setCache error');
    }
  }

  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, {
    json,
    expiresAt: Date.now() + ttlSeconds * 1000
  });
}

export async function invalidateCachePrefix(prefix: string): Promise<void> {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }

  const redis = getRedis();
  if (redis && isRedisAvailable()) {
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          await redis.del(...keys);
        }
      } while (cursor !== '0');
    } catch (err) {
      logger.warn({ err: (err as Error).message, prefix }, 'Redis invalidateCachePrefix error');
    }
  }
}

export async function withCache<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<{ value: T; hit: boolean }> {
  const cached = await getCache<T>(key);
  if (cached !== null) {
    return { value: cached, hit: true };
  }
  const fresh = await fetcher();
  await setCache(key, fresh, ttlSeconds);
  return { value: fresh, hit: false };
}
