interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cacheStore = new Map<string, CacheEntry<unknown>>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

let hits = 0;
let misses = 0;
let blocked = 0;

export function getClientCacheStats() {
  const total = hits + misses;
  return {
    entries: cacheStore.size,
    hits,
    misses,
    hitRate: total === 0 ? 0 : Number((hits / total).toFixed(3)),
    rateLimitedRequests: blocked
  };
}

export function getClientCache<T>(key: string): T | null {
  const entry = cacheStore.get(key);
  if (!entry) {
    misses += 1;
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    cacheStore.delete(key);
    misses += 1;
    return null;
  }
  hits += 1;
  return entry.value as T;
}

export function setClientCache<T>(key: string, value: T, ttlMs = 15000): void {
  if (cacheStore.size > 200) {
    const oldest = cacheStore.keys().next().value;
    if (oldest) cacheStore.delete(oldest);
  }
  cacheStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  });
}

export function invalidateClientCachePrefix(prefix = ''): void {
  if (!prefix) {
    cacheStore.clear();
    return;
  }
  for (const key of cacheStore.keys()) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key);
    }
  }
}

/**
 * Client-side sliding-window burst rate limiter to protect Firebase/API quotas.
 */
export function checkClientRateLimit(bucket: string, maxRequests = 60, windowMs = 60000): void {
  const now = Date.now();
  const cur = rateBuckets.get(bucket);
  if (!cur || cur.resetAt <= now) {
    rateBuckets.set(bucket, { count: 1, resetAt: now + windowMs });
    return;
  }
  cur.count += 1;
  if (cur.count > maxRequests) {
    blocked += 1;
    const waitSec = Math.max(1, Math.ceil((cur.resetAt - now) / 1000));
    throw new Error(`Client rate limit reached (${maxRequests}/min). Please wait ${waitSec}s.`);
  }
}
