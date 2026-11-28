import { logger } from './logger.js';

const FIREBASE_RTDB_URL =
  process.env.FIREBASE_DATABASE_URL ?? 'https://sharecharge-adb2f-default-rtdb.firebaseio.com';
const FIREBASE_DB_SECRET = process.env.FIREBASE_DATABASE_SECRET ?? '';

/**
 * Mirrors live charger availability, active session telemetry, and booking status
 * to Firebase Realtime Database (sharecharge-adb2f) so mobile/admin clients receive
 * cloud-synced real-time updates alongside Socket.IO and PostgreSQL persistence.
 */
export async function syncToFirebaseRtdb(
  path: string,
  payload: Record<string, unknown>,
  method: 'PUT' | 'PATCH' = 'PUT'
): Promise<void> {
  try {
    const cleanPath = path.replace(/^\/+/, '');
    const authParam = FIREBASE_DB_SECRET ? `?auth=${encodeURIComponent(FIREBASE_DB_SECRET)}` : '';
    const url = `${FIREBASE_RTDB_URL.replace(/\/$/, '')}/${cleanPath}.json${authParam}`;
    await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        syncedAt: new Date().toISOString()
      }),
      signal: AbortSignal.timeout(2500)
    });
  } catch (err) {
    logger.debug({ err: (err as Error).message, path }, 'Firebase RTDB mirror skipped');
  }
}
