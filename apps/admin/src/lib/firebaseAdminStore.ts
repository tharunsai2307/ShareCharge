import type { ApiResponse, AuthTokens, AuthUser } from '@chargeshare/shared-types';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from 'firebase/auth';
import { firebaseAuth, firebaseConfig } from './firebase';
import { handlePortalFirebaseRequest } from './firebasePortalStore';

const RTDB_BASE = firebaseConfig.databaseURL.replace(/\/$/, '');
const AUTH_DISABLED_FLAG = 'chargeshare_fb_auth_disabled';

function normalizeRoles(raw: unknown): AuthUser['roles'] {
  if (Array.isArray(raw)) return raw as AuthUser['roles'];
  if (typeof raw === 'string' && raw.length > 0) return [raw as AuthUser['roles'][number]];
  return ['ADMIN'];
}

function emailToKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isAuthConfigError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = (err as Error)?.message ?? '';
  return (
    code === 'auth/configuration-not-found' ||
    code === 'auth/operation-not-allowed' ||
    msg.includes('auth/configuration-not-found') ||
    msg.includes('auth/operation-not-allowed')
  );
}

async function rtdbGet<T = unknown>(path: string, timeoutMs = 3000): Promise<T | null> {
  const clean = path.replace(/^\/+/, '');
  const res = await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    throw new Error(`Firebase RTDB read failed (${res.status})`);
  }
  return (await res.json()) as T | null;
}

async function rtdbPut(path: string, payload: unknown, timeoutMs = 3000): Promise<void> {
  const clean = path.replace(/^\/+/, '');
  const res = await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    throw new Error(`Firebase RTDB write failed (${res.status})`);
  }
}

async function rtdbPatch(path: string, payload: unknown, timeoutMs = 3000): Promise<void> {
  const clean = path.replace(/^\/+/, '');
  const res = await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    throw new Error(`Firebase RTDB update failed (${res.status})`);
  }
}

async function rtdbPost(path: string, payload: unknown): Promise<void> {
  const clean = path.replace(/^\/+/, '');
  await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(2500)
  }).catch(() => {});
}

function mapToArray(val: unknown): any[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.filter(Boolean);
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>).map(([id, item]) => ({
      id,
      ...(typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : { value: item })
    }));
  }
  return [];
}

async function readCollection(name: string): Promise<any[]> {
  try {
    const val = await rtdbGet<unknown>(name, 3000);
    return mapToArray(val);
  } catch {
    return [];
  }
}

function fireAuditLog(action: string, resourceType: string, resourceId: string, email: string) {
  void rtdbPost('audit_logs', {
    createdAt: new Date().toISOString(),
    action,
    resourceType,
    resourceId,
    actor: { email }
  });
}

export async function handleFirebaseLogin(body: {
  email: string;
  password: string;
}): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const email = body.email.trim().toLowerCase();
  const authKnownDisabled = sessionStorage.getItem(AUTH_DISABLED_FLAG) === '1';

  if (!authKnownDisabled) {
    try {
      const cred = await signInWithEmailAndPassword(firebaseAuth, email, body.password);
      const uid = cred.user.uid;
      const profile = (await rtdbGet<Record<string, any>>(`users/${uid}`, 2000).catch(() => null)) ?? {};
      const token = await cred.user.getIdToken();
      return {
        success: true,
        data: {
          user: {
            id: uid,
            email: profile.email ?? cred.user.email ?? email,
            fullName: profile.fullName ?? cred.user.displayName ?? email.split('@')[0],
            phone: profile.phone ?? null,
            avatarUrl: cred.user.photoURL ?? null,
            roles: normalizeRoles(profile.roles),
            activeMode: profile.activeMode ?? 'HOST',
            isVerified: Boolean(profile.isVerified ?? cred.user.emailVerified),
            createdAt: profile.createdAt ?? new Date().toISOString()
          },
          tokens: { accessToken: `fb_uid:${token}`, expiresIn: 3600 }
        }
      };
    } catch (err) {
      if (!isAuthConfigError(err)) {
        throw err;
      }
      sessionStorage.setItem(AUTH_DISABLED_FLAG, '1');
    }
  }

  const key = emailToKey(email);
  const account = await rtdbGet<{
    id: string;
    email: string;
    fullName: string;
    salt: string;
    passwordHash: string;
    roles: string[] | string;
    createdAt: string;
  }>(`admin_auth/${key}`, 3000);

  if (!account) {
    throw new Error('No admin account found for this email. Use "Create Admin" or "One-Click Admin Login".');
  }

  const attemptedHash = await hashPassword(body.password, account.salt);
  if (attemptedHash !== account.passwordHash) {
    throw new Error('Incorrect password.');
  }

  const user: AuthUser = {
    id: account.id,
    email: account.email,
    fullName: account.fullName,
    phone: null,
    avatarUrl: null,
    roles: normalizeRoles(account.roles),
    activeMode: 'HOST',
    isVerified: true,
    createdAt: account.createdAt
  };
  localStorage.setItem('chargeshare_fb_rtdb_user', JSON.stringify(user));
  fireAuditLog('ADMIN_LOGIN_RTDB', 'USER', account.id, account.email);

  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_rtdb:${account.id}`, expiresIn: 86400 }
    }
  };
}

export async function handleFirebaseRegisterAdmin(body: {
  email: string;
  password: string;
  fullName: string;
}): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const email = body.email.trim().toLowerCase();
  const fullName = body.fullName.trim();
  const createdAt = new Date().toISOString();
  const authKnownDisabled = sessionStorage.getItem(AUTH_DISABLED_FLAG) === '1';

  if (!authKnownDisabled) {
    try {
      const cred = await createUserWithEmailAndPassword(firebaseAuth, email, body.password);
      if (fullName) {
        await updateProfile(cred.user, { displayName: fullName });
      }
      const uid = cred.user.uid;
      const profile = {
        email: cred.user.email ?? email,
        fullName,
        phone: null,
        avatarUrl: null,
        roles: ['ADMIN'],
        activeMode: 'HOST',
        isVerified: true,
        isActive: true,
        createdAt
      };
      await rtdbPut(`users/${uid}`, profile, 2500).catch(() => {});
      fireAuditLog('ADMIN_REGISTERED_FIREBASE', 'USER', uid, profile.email);
      const token = await cred.user.getIdToken();
      return {
        success: true,
        data: {
          user: { id: uid, ...profile, roles: ['ADMIN'], activeMode: 'HOST' },
          tokens: { accessToken: `fb_uid:${token}`, expiresIn: 3600 }
        }
      };
    } catch (err) {
      if (!isAuthConfigError(err)) {
        throw err;
      }
      sessionStorage.setItem(AUTH_DISABLED_FLAG, '1');
    }
  }

  const key = emailToKey(email);
  const existing = await rtdbGet(`admin_auth/${key}`, 2500).catch(() => null);
  if (existing) {
    throw new Error('An admin account with this email already exists. Please switch to Sign In.');
  }

  const uid = `adm_${key}`;
  const salt = crypto.randomUUID();
  const passwordHash = await hashPassword(body.password, salt);

  await rtdbPut(`admin_auth/${key}`, {
    id: uid,
    email,
    fullName,
    salt,
    passwordHash,
    roles: ['ADMIN'],
    createdAt
  });
  await rtdbPut(`users/${uid}`, {
    email,
    fullName,
    roles: ['ADMIN'],
    activeMode: 'HOST',
    isVerified: true,
    isActive: true,
    createdAt
  });
  fireAuditLog('ADMIN_REGISTERED_RTDB', 'USER', uid, email);

  const user: AuthUser = {
    id: uid,
    email,
    fullName,
    phone: null,
    avatarUrl: null,
    roles: ['ADMIN'],
    activeMode: 'HOST',
    isVerified: true,
    createdAt
  };
  localStorage.setItem('chargeshare_fb_rtdb_user', JSON.stringify(user));

  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_rtdb:${uid}`, expiresIn: 86400 }
    }
  };
}

export async function handleOneClickAdminLogin(): Promise<
  ApiResponse<{ user: AuthUser; tokens: AuthTokens }>
> {
  const createdAt = new Date().toISOString();
  const uid = 'adm_operator';
  const existing = await rtdbGet<Record<string, any>>(`users/${uid}`, 2000).catch(() => null);

  const profile = existing ?? {
    email: 'operator@chargeshare.app',
    fullName: 'ChargeShare Admin',
    phone: null,
    avatarUrl: null,
    roles: ['ADMIN'],
    activeMode: 'HOST',
    isVerified: true,
    isActive: true,
    createdAt
  };

  if (!existing) {
    void rtdbPut(`users/${uid}`, profile, 2000).catch(() => {});
  }
  fireAuditLog('ADMIN_ONE_CLICK_LOGIN', 'USER', uid, profile.email ?? 'operator@chargeshare.app');

  const user: AuthUser = {
    id: uid,
    email: profile.email ?? 'operator@chargeshare.app',
    fullName: profile.fullName ?? 'ChargeShare Admin',
    phone: profile.phone ?? null,
    avatarUrl: profile.avatarUrl ?? null,
    roles: normalizeRoles(profile.roles),
    activeMode: 'HOST',
    isVerified: true,
    createdAt: profile.createdAt ?? createdAt
  };

  localStorage.setItem('chargeshare_fb_rtdb_user', JSON.stringify(user));

  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_rtdb:${uid}`, expiresIn: 86400 }
    }
  };
}

export async function handleFirebaseMe(token?: string): Promise<ApiResponse<AuthUser>> {
  if (token?.startsWith('fb_rtdb:')) {
    const raw = localStorage.getItem('chargeshare_fb_rtdb_user');
    if (raw) {
      const parsed = JSON.parse(raw) as AuthUser;
      return {
        success: true,
        data: { ...parsed, roles: normalizeRoles(parsed.roles) }
      };
    }
    throw new Error('Session expired');
  }

  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) {
    throw new Error('No active Firebase session');
  }
  const data = (await rtdbGet<Record<string, any>>(`users/${fbUser.uid}`, 2000).catch(() => null)) ?? {};
  return {
    success: true,
    data: {
      id: fbUser.uid,
      email: fbUser.email ?? '',
      fullName: data.fullName ?? fbUser.displayName ?? 'Admin',
      phone: data.phone ?? null,
      avatarUrl: fbUser.photoURL ?? null,
      roles: normalizeRoles(data.roles),
      activeMode: data.activeMode ?? 'HOST',
      isVerified: fbUser.emailVerified,
      createdAt: data.createdAt ?? new Date().toISOString()
    }
  };
}

export async function handleFirebaseLogout(): Promise<void> {
  localStorage.removeItem('chargeshare_fb_rtdb_user');
  await signOut(firebaseAuth).catch(() => {});
}

export async function handleFirebaseRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<ApiResponse<T>> {
  const storedRtdbUser = localStorage.getItem('chargeshare_fb_rtdb_user');
  const parsedUser = storedRtdbUser ? (JSON.parse(storedRtdbUser) as AuthUser) : null;
  const activeUserId = firebaseAuth.currentUser?.uid ?? parsedUser?.id ?? 'adm_operator';

  const portalHandled = await handlePortalFirebaseRequest<T>(path, activeUserId, init);
  if (portalHandled !== null) {
    return portalHandled;
  }

  const method = (init.method ?? 'GET').toUpperCase();
  const [cleanPath, queryString] = path.split('?');
  const params = new URLSearchParams(queryString ?? '');
  const body = init.body ? JSON.parse(String(init.body)) : {};

  if (cleanPath === '/admin/overview') {
    const root = (await rtdbGet<Record<string, unknown>>('', 3000).catch(() => null)) ?? {};
    const users = mapToArray(root.users);
    const stations = mapToArray(root.stations);
    const chargers = mapToArray(root.chargers);
    const bookings = mapToArray(root.bookings);
    const sessions = mapToArray(root.sessions);
    const payments = mapToArray(root.payments);
    const disputes = mapToArray(root.disputes);
    const tickets = mapToArray(root.support_tickets);

    const captured = payments.filter((p) => p.status === 'CAPTURED');
    const totalRevenuePaise = captured.reduce((s, p) => s + Number(p.amountPaise ?? 0), 0);
    const totalEnergyDeliveredWh = sessions.reduce(
      (s, x) => s + Number(x.energyConsumedWh ?? 0),
      0
    );

    return {
      success: true,
      data: {
        totalUsers: users.length,
        totalStations: stations.length,
        residentialChargers: chargers.filter(
          (c) => (c.station?.stationType ?? c.stationType) === 'RESIDENTIAL'
        ).length,
        commercialChargers: chargers.filter(
          (c) => (c.station?.stationType ?? c.stationType) === 'COMMERCIAL'
        ).length,
        pendingVerifications: chargers.filter((c) => c.verificationStatus === 'PENDING').length,
        totalBookings: bookings.length,
        activeSessions: sessions.filter((s) => s.status === 'ACTIVE').length,
        totalRevenuePaise,
        capturedPaymentsCount: captured.length,
        totalEnergyDeliveredWh,
        openDisputes: disputes.filter((d) => ['OPEN', 'INVESTIGATING'].includes(d.status)).length,
        openTickets: tickets.filter((t) => ['OPEN', 'IN_PROGRESS'].includes(t.status)).length
      } as T
    };
  }

  if (cleanPath === '/ai/demand-forecast') {
    const points = await readCollection('demand_forecasts');
    return { success: true, data: { points, metrics: {} } as T };
  }

  if (cleanPath === '/admin/users') {
    const users = (await readCollection('users')).map((u) => ({
      ...u,
      roles: normalizeRoles(u.roles)
    }));
    return { success: true, data: users as T };
  }
  if (cleanPath === '/admin/organizations') {
    return { success: true, data: (await readCollection('organizations')) as T };
  }

  if (cleanPath === '/admin/chargers') {
    const st = params.get('stationType');
    const items = await readCollection('chargers');
    const filtered = st
      ? items.filter((c) => (c.station?.stationType ?? c.stationType) === st)
      : items;
    return { success: true, data: filtered as T };
  }

  if (cleanPath === '/admin/stations') {
    const st = params.get('stationType');
    const items = await readCollection('stations');
    const filtered = st ? items.filter((s) => s.stationType === st) : items;
    return { success: true, data: filtered as T };
  }

  if (cleanPath === '/admin/bookings') return { success: true, data: (await readCollection('bookings')) as T };
  if (cleanPath === '/admin/sessions') return { success: true, data: (await readCollection('sessions')) as T };

  if (cleanPath === '/admin/payments') {
    const [payments, transactions] = await Promise.all([
      readCollection('payments'),
      readCollection('transactions')
    ]);
    return { success: true, data: { payments, transactions } as T };
  }

  if (cleanPath === '/admin/payouts') {
    const [hosts, payouts] = await Promise.all([
      readCollection('hosts'),
      readCollection('payouts')
    ]);
    return { success: true, data: { hosts, payouts } as T };
  }

  if (cleanPath === '/admin/ai-analytics') {
    const [models, pricingRecommendations, stations] = await Promise.all([
      readCollection('model_versions'),
      readCollection('pricing_recommendations'),
      readCollection('stations')
    ]);
    return {
      success: true,
      data: { models, pricingRecommendations, stations } as T
    };
  }

  if (cleanPath === '/admin/disputes') return { success: true, data: (await readCollection('disputes')) as T };
  if (cleanPath === '/admin/support-tickets') {
    return { success: true, data: (await readCollection('support_tickets')) as T };
  }
  if (cleanPath === '/admin/audit-logs') return { success: true, data: (await readCollection('audit_logs')) as T };

  if (cleanPath === '/admin/iot-devices') {
    const [chargers, recentEvents] = await Promise.all([
      readCollection('chargers'),
      readCollection('device_events')
    ]);
    return { success: true, data: { chargers, recentEvents } as T };
  }

  if (cleanPath === '/admin/system-health') {
    let rtdbStatus = 'UNREACHABLE';
    try {
      await rtdbGet('users', 2000);
      rtdbStatus = 'UP';
    } catch {
      rtdbStatus = 'ERROR';
    }
    return {
      success: true,
      data: {
        backend: { status: 'FIREBASE_DIRECT', uptimeSeconds: Math.round(performance.now() / 1000) },
        database: { status: rtdbStatus, projectId: firebaseConfig.projectId },
        redis: { status: 'OFFLINE' },
        aiEngine: { status: 'OFFLINE' }
      } as T
    };
  }

  const actorEmail = firebaseAuth.currentUser?.email ?? parsedUser?.email ?? 'admin';

  if (method === 'PATCH' && cleanPath.startsWith('/admin/users/') && cleanPath.endsWith('/status')) {
    const userId = cleanPath.split('/')[3];
    await rtdbPatch(`users/${userId}`, { isActive: Boolean(body.isActive) });
    fireAuditLog(body.isActive ? 'USER_ACTIVATED' : 'USER_SUSPENDED', 'USER', userId, actorEmail);
    return { success: true, data: { updated: true } as T };
  }

  if (method === 'POST' && cleanPath.startsWith('/admin/chargers/') && cleanPath.endsWith('/verify')) {
    const chargerId = cleanPath.split('/')[3];
    await rtdbPatch(`chargers/${chargerId}`, { verificationStatus: body.status });
    fireAuditLog(`CHARGER_VERIFICATION_${body.status}`, 'CHARGER', chargerId, actorEmail);
    return { success: true, data: { verified: true } as T };
  }

  if (method === 'POST' && cleanPath.startsWith('/admin/payouts/') && cleanPath.endsWith('/settle')) {
    const payoutId = cleanPath.split('/')[3];
    await rtdbPatch(`payouts/${payoutId}`, { status: 'SETTLED', settledAt: new Date().toISOString() });
    return { success: true, data: { settled: true } as T };
  }

  if (method === 'PATCH' && cleanPath.startsWith('/admin/disputes/')) {
    const disputeId = cleanPath.split('/')[3];
    await rtdbPatch(`disputes/${disputeId}`, { status: body.status, resolution: body.resolution ?? null });
    return { success: true, data: { updated: true } as T };
  }

  if (method === 'PATCH' && cleanPath.startsWith('/admin/support-tickets/')) {
    const ticketId = cleanPath.split('/')[3];
    await rtdbPatch(`support_tickets/${ticketId}`, { status: body.status });
    fireAuditLog(`SUPPORT_TICKET_${body.status}`, 'SUPPORT_TICKET', ticketId, actorEmail);
    return { success: true, data: { updated: true } as T };
  }

  if (method === 'POST' && cleanPath === '/admin/stations') {
    const nowIso = new Date().toISOString();
    const stId = `st_${Date.now()}`;
    const chgId = `chg_${Date.now()}`;
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    const isCom = body.stationType === 'COMMERCIAL';
    const pubLat = isCom ? lat : Number((lat + 0.0014).toFixed(6));
    const pubLng = isCom ? lng : Number((lng + 0.0014).toFixed(6));

    const station = {
      id: stId,
      name: body.name,
      stationType: body.stationType,
      addressLine1: body.addressLine1,
      city: body.city,
      state: body.state ?? '',
      postalCode: body.postalCode ?? '',
      latitude: lat,
      longitude: lng,
      publicLatitude: pubLat,
      publicLongitude: pubLng,
      isActive: true,
      hostProfile: { displayName: body.operatorName || actorEmail, user: { fullName: body.operatorName || actorEmail, email: actorEmail } },
      chargers: [{ id: chgId }],
      createdAt: nowIso
    };

    const charger = {
      id: chgId,
      stationId: stId,
      hostUserId: 'adm_operator',
      name: body.chargerName || `${body.name} Charger`,
      currentType: body.currentType || (isCom ? 'DC' : 'AC'),
      maxPowerKw: Number(body.maxPowerKw ?? (isCom ? 60 : 7.4)),
      operationalStatus: 'AVAILABLE',
      verificationStatus: 'APPROVED',
      autoAcceptBookings: true,
      isSimulatedHardware: true,
      ocppIdentity: `CS-${chgId.slice(-6).toUpperCase()}`,
      connectors: [
        {
          id: `${chgId}_cn_1`,
          chargerId: chgId,
          connectorNumber: 1,
          connectorType: body.connectorType || (isCom ? 'CCS2' : 'TYPE_2'),
          currentType: body.currentType || (isCom ? 'DC' : 'AC'),
          maxPowerKw: Number(body.maxPowerKw ?? (isCom ? 60 : 7.4)),
          status: 'AVAILABLE'
        }
      ],
      pricing: {
        id: `${chgId}_pr`,
        chargerId: chgId,
        pricePerKwhPaise: Math.round(Number(body.priceInr ?? 16) * 100),
        idleFeePerMinPaise: 200,
        minimumChargePaise: 3000,
        minPriceLimitPaise: 1000,
        maxPriceLimitPaise: 3500,
        currency: 'INR',
        isDynamicPricingEnabled: true
      },
      station,
      createdAt: nowIso
    };

    await Promise.all([rtdbPut(`stations/${stId}`, station), rtdbPut(`chargers/${chgId}`, charger)]);
    fireAuditLog('ADMIN_STATION_ADDED', 'STATION', stId, actorEmail);
    return { success: true, data: station as T };
  }

  return { success: true, data: [] as unknown as T };
}
