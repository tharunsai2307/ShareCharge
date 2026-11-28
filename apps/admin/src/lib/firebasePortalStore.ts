import type {
  ApiResponse,
  AuthTokens,
  AuthUser,
  BookingDTO,
  ChargingSessionDTO,
  DynamicPricingSuggestion,
  PaymentDTO,
  PublicChargerDiscoveryItem,
  VehicleDTO
} from '@chargeshare/shared-types';
import { firebaseConfig } from './firebase';

const RTDB_BASE = firebaseConfig.databaseURL.replace(/\/$/, '');

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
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

function normalizeRoles(raw: unknown): AuthUser['roles'] {
  if (Array.isArray(raw)) return raw as AuthUser['roles'];
  if (typeof raw === 'string' && raw.length > 0) return [raw as AuthUser['roles'][number]];
  return ['DRIVER', 'HOST'];
}

async function rtdbGet<T = unknown>(path: string): Promise<T | null> {
  const clean = path.replace(/^\/+/, '');
  const res = await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    signal: AbortSignal.timeout(3500)
  });
  if (!res.ok) throw new Error(`Firebase RTDB read failed (${res.status})`);
  return (await res.json()) as T | null;
}

async function rtdbPut(path: string, payload: unknown): Promise<void> {
  const clean = path.replace(/^\/+/, '');
  const res = await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3500)
  });
  if (!res.ok) throw new Error(`Firebase RTDB write failed (${res.status})`);
}

async function rtdbPatch(path: string, payload: unknown): Promise<void> {
  const clean = path.replace(/^\/+/, '');
  await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3500)
  });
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

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function portalFirebaseRegister(body: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  initialMode: 'DRIVER' | 'HOST';
}): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const email = body.email.trim().toLowerCase();
  const key = emailToKey(email);
  const existing = await rtdbGet(`portal_auth/${key}`).catch(() => null);
  if (existing) {
    throw new Error('An account with this email already exists. Please sign in.');
  }

  const uid = `usr_${key}`;
  const salt = crypto.randomUUID();
  const passwordHash = await hashPassword(body.password, salt);
  const createdAt = new Date().toISOString();

  const user: AuthUser = {
    id: uid,
    email,
    fullName: body.fullName.trim(),
    phone: body.phone?.trim() || null,
    avatarUrl: null,
    roles: ['DRIVER', 'HOST'],
    activeMode: body.initialMode,
    isVerified: true,
    createdAt
  };

  await rtdbPut(`portal_auth/${key}`, { id: uid, email, salt, passwordHash, createdAt });
  await rtdbPut(`users/${uid}`, { ...user, isActive: true });

  localStorage.setItem('chargeshare_fb_rtdb_user', JSON.stringify(user));
  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_rtdb:${uid}`, expiresIn: 86400 }
    }
  };
}

export async function portalFirebaseLogin(body: {
  email: string;
  password: string;
  preferredMode?: 'DRIVER' | 'HOST';
}): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const email = body.email.trim().toLowerCase();
  const key = emailToKey(email);
  const authRow = await rtdbGet<{
    id: string;
    salt: string;
    passwordHash: string;
  }>(`portal_auth/${key}`);

  if (!authRow) {
    throw new Error('Account not found. Switch to "Create Account" to register.');
  }

  const attempted = await hashPassword(body.password, authRow.salt);
  if (attempted !== authRow.passwordHash) {
    throw new Error('Incorrect password.');
  }

  const row = (await rtdbGet<Record<string, any>>(`users/${authRow.id}`)) ?? {};
  const activeMode = body.preferredMode ?? row.activeMode ?? 'DRIVER';
  if (body.preferredMode && row.activeMode !== body.preferredMode) {
    await rtdbPatch(`users/${authRow.id}`, { activeMode });
  }

  const user: AuthUser = {
    id: authRow.id,
    email,
    fullName: row.fullName ?? email.split('@')[0],
    phone: row.phone ?? null,
    avatarUrl: null,
    roles: normalizeRoles(row.roles),
    activeMode,
    isVerified: true,
    createdAt: row.createdAt ?? new Date().toISOString()
  };

  localStorage.setItem('chargeshare_fb_rtdb_user', JSON.stringify(user));
  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_rtdb:${authRow.id}`, expiresIn: 86400 }
    }
  };
}

export async function portalFirebaseOneClickDemo(
  mode: 'DRIVER' | 'HOST'
): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const uid = mode === 'HOST' ? 'demo_host' : 'demo_driver';
  const email = mode === 'HOST' ? 'host.home@chargeshare.in' : 'driver@chargeshare.in';
  const fullName = mode === 'HOST' ? 'Priya Nair (Demo Owner)' : 'Rohan Sharma (Demo Driver)';
  const createdAt = new Date().toISOString();

  const existing = await rtdbGet<Record<string, any>>(`users/${uid}`).catch(() => null);
  const profile = existing ?? {
    email,
    fullName,
    phone: mode === 'HOST' ? '+919845011223' : '+919820000010',
    avatarUrl: null,
    roles: ['DRIVER', 'HOST'],
    activeMode: mode,
    isVerified: true,
    isActive: true,
    createdAt
  };

  if (!existing) {
    void rtdbPut(`users/${uid}`, profile).catch(() => {});
  } else if (existing.activeMode !== mode) {
    void rtdbPatch(`users/${uid}`, { activeMode: mode }).catch(() => {});
  }

  const user: AuthUser = {
    id: uid,
    email: profile.email ?? email,
    fullName: profile.fullName ?? fullName,
    phone: profile.phone ?? null,
    avatarUrl: profile.avatarUrl ?? null,
    roles: normalizeRoles(profile.roles),
    activeMode: mode,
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

export async function handlePortalFirebaseRequest<T>(
  path: string,
  userId: string,
  init: RequestInit = {}
): Promise<ApiResponse<T> | null> {
  const method = (init.method ?? 'GET').toUpperCase();
  const [cleanPath, qs] = path.split('?');
  const params = new URLSearchParams(qs ?? '');
  const body = init.body ? JSON.parse(String(init.body)) : {};

  if (cleanPath === '/auth/mode' && method === 'PATCH') {
    await rtdbPatch(`users/${userId}`, { activeMode: body.mode });
    const raw = localStorage.getItem('chargeshare_fb_rtdb_user');
    const current = raw ? (JSON.parse(raw) as AuthUser) : null;
    const updated: AuthUser = {
      ...(current ?? {
        id: userId,
        email: '',
        fullName: 'User',
        roles: ['DRIVER', 'HOST'],
        isVerified: true,
        createdAt: new Date().toISOString()
      }),
      activeMode: body.mode
    };
    localStorage.setItem('chargeshare_fb_rtdb_user', JSON.stringify(updated));
    return { success: true, data: updated as T };
  }

  // Vehicles
  if (cleanPath === '/drivers/vehicles' && method === 'GET') {
    return { success: true, data: mapToArray(await rtdbGet(`vehicles/${userId}`)) as T };
  }
  if (cleanPath === '/drivers/vehicles' && method === 'POST') {
    const id = makeId('veh');
    const vehicle: VehicleDTO = { id, driverProfileId: userId, ...body };
    await rtdbPut(`vehicles/${userId}/${id}`, vehicle);
    return { success: true, data: vehicle as T };
  }
  if (cleanPath.startsWith('/drivers/vehicles/') && method === 'DELETE') {
    const id = cleanPath.split('/').pop()!;
    await fetch(`${RTDB_BASE}/chargeshare/vehicles/${userId}/${id}.json`, { method: 'DELETE' });
    return { success: true, data: { deleted: true } as T };
  }

  // Discovery
  if (cleanPath === '/discovery/chargers' && method === 'GET') {
    const lat = Number(params.get('lat') ?? 0);
    const lng = Number(params.get('lng') ?? 0);
    const radiusMeters = Number(params.get('radiusKm') ?? 25) * 1000;
    const stationType = params.get('stationType');
    const connectorType = params.get('connectorType');
    const minPowerKw = Number(params.get('minPowerKw') ?? 0);
    const maxPricePaise = Number(params.get('maxPricePaise') ?? 0);
    const availableOnly = params.get('availableOnly') === 'true';

    const chargers = mapToArray(await rtdbGet('chargers'));
    const items: PublicChargerDiscoveryItem[] = chargers
      .filter((c) => c.verificationStatus === 'APPROVED' && c.station)
      .map((c) => {
        const cLat = Number(c.station.publicLatitude ?? c.station.latitude);
        const cLng = Number(c.station.publicLongitude ?? c.station.longitude);
        const distanceMeters = haversineMeters(lat, lng, cLat, cLng);
        return {
          id: c.id,
          stationId: c.stationId,
          stationName: c.station.name,
          stationType: c.station.stationType,
          name: c.name,
          description: c.description ?? null,
          city: c.station.city ?? '',
          state: c.station.state ?? '',
          latitude: cLat,
          longitude: cLng,
          isExactLocation: c.station.stationType === 'COMMERCIAL',
          distanceMeters,
          maxPowerKw: Number(c.maxPowerKw),
          currentType: c.currentType,
          operationalStatus: c.operationalStatus ?? 'AVAILABLE',
          verificationStatus: c.verificationStatus,
          autoAcceptBookings: Boolean(c.autoAcceptBookings),
          isSimulatedHardware: true,
          ratingAvg: Number(c.ratingAvg ?? 0),
          reviewCount: Number(c.reviewCount ?? 0),
          amenities: c.station.amenities ?? [],
          images: c.images ?? [],
          connectors: c.connectors ?? [],
          pricing: c.pricing,
          hostSummary: {
            hostProfileId: c.station.hostProfile?.id ?? c.hostUserId,
            displayName: c.station.hostProfile?.displayName ?? 'Host',
            isVerifiedHost: true
          }
        } as PublicChargerDiscoveryItem;
      })
      .filter((item) => {
        if (item.distanceMeters > radiusMeters) return false;
        if (stationType && item.stationType !== stationType) return false;
        if (minPowerKw && item.maxPowerKw < minPowerKw) return false;
        if (maxPricePaise && (item.pricing?.pricePerKwhPaise ?? 0) > maxPricePaise) return false;
        if (availableOnly && item.operationalStatus !== 'AVAILABLE') return false;
        if (connectorType && !item.connectors.some((cn) => cn.connectorType === connectorType)) return false;
        return true;
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);

    return { success: true, data: items as T };
  }

  // Host Stations & Chargers
  if (cleanPath === '/hosts/stations' && method === 'GET') {
    const [stations, chargers] = await Promise.all([
      rtdbGet('stations').then(mapToArray),
      rtdbGet('chargers').then(mapToArray)
    ]);
    const myStations = stations
      .filter((s) => s.hostUserId === userId)
      .map((s) => ({
        ...s,
        chargers: chargers.filter((c) => c.stationId === s.id)
      }));
    return { success: true, data: myStations as T };
  }

  if (cleanPath === '/stations' && method === 'POST') {
    const id = makeId('st');
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    const isCom = body.stationType === 'COMMERCIAL';
    const station = {
      id,
      hostUserId: userId,
      name: body.name,
      stationType: body.stationType,
      addressLine1: body.addressLine1,
      city: body.city,
      state: body.state ?? '',
      postalCode: body.postalCode ?? '',
      latitude: lat,
      longitude: lng,
      publicLatitude: isCom ? lat : Number((lat + 0.0014).toFixed(6)),
      publicLongitude: isCom ? lng : Number((lng + 0.0014).toFixed(6)),
      isActive: true,
      createdAt: new Date().toISOString()
    };
    await rtdbPut(`stations/${id}`, station);
    return { success: true, data: station as T };
  }

  if (cleanPath === '/chargers' && method === 'POST') {
    const id = makeId('chg');
    const station = await rtdbGet<Record<string, any>>(`stations/${body.stationId}`);
    const hostUser = await rtdbGet<Record<string, any>>(`users/${userId}`).catch(() => null);
    const connectors = (body.connectors ?? []).map((cn: any, idx: number) => ({
      id: `${id}_cn_${idx + 1}`,
      chargerId: id,
      ...cn,
      status: 'AVAILABLE'
    }));
    const charger = {
      id,
      stationId: body.stationId,
      hostUserId: userId,
      name: body.name,
      currentType: body.currentType,
      maxPowerKw: Number(body.maxPowerKw),
      operationalStatus: 'AVAILABLE',
      verificationStatus: 'PENDING',
      autoAcceptBookings: Boolean(body.autoAcceptBookings),
      isSimulatedHardware: true,
      ocppIdentity: `CS-${id.slice(-6).toUpperCase()}`,
      connectors,
      pricing: { id: `${id}_pr`, chargerId: id, currency: 'INR', ...body.pricing },
      availabilityWindows: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        dayOfWeek,
        startMinute: 0,
        endMinute: 1440,
        isAvailable: true
      })),
      station: station
        ? {
            ...station,
            hostProfile: {
              id: `hp_${userId}`,
              displayName: hostUser?.fullName ?? 'Host',
              isVerifiedHost: true,
              user: { fullName: hostUser?.fullName ?? 'Host', email: hostUser?.email ?? '' }
            }
          }
        : null,
      createdAt: new Date().toISOString()
    };
    await rtdbPut(`chargers/${id}`, charger);
    return { success: true, data: charger as T };
  }

  if (cleanPath.endsWith('/availability') && method === 'PUT') {
    const chargerId = cleanPath.split('/')[2];
    await rtdbPatch(`chargers/${chargerId}`, { availabilityWindows: body.windows });
    return { success: true, data: body.windows as T };
  }

  if (cleanPath.startsWith('/ai/pricing-suggestion/') && method === 'GET') {
    const chargerId = cleanPath.split('/').pop()!;
    const charger = await rtdbGet<Record<string, any>>(`chargers/${chargerId}`);
    if (!charger) throw new Error('Charger not found');
    const cur = Number(charger.pricing?.pricePerKwhPaise ?? 1500);
    const minP = Number(charger.pricing?.minPriceLimitPaise ?? Math.round(cur * 0.8));
    const maxP = Number(charger.pricing?.maxPriceLimitPaise ?? Math.round(cur * 1.4));
    const suggested = Math.min(maxP, Math.max(minP, Math.round(cur * 1.08)));
    const recId = makeId('prec');
    const suggestion: DynamicPricingSuggestion & { recommendationId: string } = {
      recommendationId: recId,
      chargerId,
      currentPricePaise: cur,
      suggestedPricePaise: suggested,
      minPriceLimitPaise: minP,
      maxPriceLimitPaise: maxP,
      deltaPercent: 8,
      demandLevel: 'MODERATE',
      utilizationRatio: 0.55,
      reasons: [
        'Bounded within host-configured min/max price guardrails',
        'Applies only to future bookings after explicit host approval'
      ],
      requiresHostApproval: true
    };
    await rtdbPut(`pricing_recommendations/${recId}`, { ...suggestion, charger: { name: charger.name }, hostApproved: null });
    return { success: true, data: suggestion as T };
  }

  if (cleanPath.startsWith('/ai/pricing-suggestion/') && cleanPath.endsWith('/approve') && method === 'POST') {
    const recId = cleanPath.split('/')[3];
    const rec = await rtdbGet<Record<string, any>>(`pricing_recommendations/${recId}`);
    if (rec && body.approve) {
      await rtdbPatch(`chargers/${rec.chargerId}/pricing`, { pricePerKwhPaise: rec.suggestedPricePaise });
    }
    await rtdbPatch(`pricing_recommendations/${recId}`, { hostApproved: Boolean(body.approve) });
    return { success: true, data: { updated: true } as T };
  }

  // Bookings
  if (cleanPath === '/bookings' && method === 'GET') {
    const role = params.get('role') === 'host' ? 'host' : 'driver';
    const all = mapToArray(await rtdbGet('bookings'));
    const filtered = all
      .filter((b) => (role === 'host' ? b.hostId === userId : b.driverId === userId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { success: true, data: filtered as T };
  }

  if (cleanPath === '/bookings' && method === 'POST') {
    const charger = await rtdbGet<Record<string, any>>(`chargers/${body.chargerId}`);
    if (!charger) throw new Error('Charger not found');
    const driver = await rtdbGet<Record<string, any>>(`users/${userId}`).catch(() => null);
    const id = makeId('bk');
    const price = charger.pricing?.pricePerKwhPaise ?? 1500;
    const estPaise = Math.round(((body.estimatedEnergyWh ?? 15000) / 1000) * price * 1.118);
    const status = charger.autoAcceptBookings ? 'CONFIRMED' : 'PENDING';
    const booking: BookingDTO & { driver?: { fullName: string; email: string } } = {
      id,
      bookingCode: `CS-${id.slice(-6).toUpperCase()}`,
      driverId: userId,
      hostId: charger.hostUserId,
      chargerId: charger.id,
      connectorId: body.connectorId,
      vehicleId: body.vehicleId ?? null,
      status,
      startTime: body.startTime,
      endTime: body.endTime,
      agreedPricePerKwhPaise: price,
      estimatedEnergyWh: body.estimatedEnergyWh ?? 15000,
      estimatedAmountPaise: estPaise,
      qrCheckInToken: status === 'CONFIRMED' ? `CSQR-${id.slice(-6).toUpperCase()}` : null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      driver: { fullName: driver?.fullName ?? 'Driver', email: driver?.email ?? '' },
      charger: {
        id: charger.id,
        name: charger.name,
        stationName: charger.station?.name ?? '',
        stationType: charger.station?.stationType ?? 'RESIDENTIAL',
        city: charger.station?.city ?? '',
        maxPowerKw: charger.maxPowerKw
      },
      authorizedAddress:
        status === 'CONFIRMED' && charger.station
          ? {
              addressLine1: charger.station.addressLine1,
              city: charger.station.city,
              state: charger.station.state ?? '',
              postalCode: charger.station.postalCode ?? '',
              exactLatitude: charger.station.latitude,
              exactLongitude: charger.station.longitude
            }
          : null
    };
    await rtdbPut(`bookings/${id}`, booking);
    return { success: true, data: booking as T };
  }

  if (cleanPath.endsWith('/respond') && method === 'POST') {
    const bookingId = cleanPath.split('/')[2];
    const existing = await rtdbGet<Record<string, any>>(`bookings/${bookingId}`);
    if (!existing) throw new Error('Booking not found');
    const nextStatus = body.action === 'ACCEPT' ? 'CONFIRMED' : 'REJECTED';
    const charger = await rtdbGet<Record<string, any>>(`chargers/${existing.chargerId}`).catch(() => null);
    const patch = {
      status: nextStatus,
      qrCheckInToken: nextStatus === 'CONFIRMED' ? `CSQR-${bookingId.slice(-6).toUpperCase()}` : null,
      authorizedAddress:
        nextStatus === 'CONFIRMED' && charger?.station
          ? {
              addressLine1: charger.station.addressLine1,
              city: charger.station.city,
              state: charger.station.state ?? '',
              postalCode: charger.station.postalCode ?? '',
              exactLatitude: charger.station.latitude,
              exactLongitude: charger.station.longitude
            }
          : null,
      updatedAt: new Date().toISOString()
    };
    await rtdbPatch(`bookings/${bookingId}`, patch);
    return { success: true, data: { ...existing, ...patch } as T };
  }

  if (cleanPath.endsWith('/check-in') && method === 'POST') {
    const bookingId = cleanPath.split('/')[2];
    await rtdbPatch(`bookings/${bookingId}`, { status: 'CHECKED_IN', updatedAt: new Date().toISOString() });
    return { success: true, data: (await rtdbGet(`bookings/${bookingId}`)) as T };
  }

  if (cleanPath.endsWith('/cancel') && method === 'POST') {
    const bookingId = cleanPath.split('/')[2];
    await rtdbPatch(`bookings/${bookingId}`, { status: 'CANCELLED', updatedAt: new Date().toISOString() });
    return { success: true, data: (await rtdbGet(`bookings/${bookingId}`)) as T };
  }

  // Sessions & Payments
  if (cleanPath === '/sessions/start' && method === 'POST') {
    const booking = await rtdbGet<Record<string, any>>(`bookings/${body.bookingId}`);
    if (!booking) throw new Error('Booking not found');
    const id = makeId('sess');
    const session: ChargingSessionDTO = {
      id,
      bookingId: booking.id,
      chargerId: booking.chargerId,
      connectorId: booking.connectorId,
      driverId: booking.driverId,
      mode: 'SIMULATION',
      isSimulated: true,
      status: 'ACTIVE',
      initialMeterWh: 0,
      currentMeterWh: 0,
      energyConsumedWh: 0,
      currentPowerWatts: Math.round((booking.charger?.maxPowerKw ?? 7.4) * 1000),
      agreedPricePerKwhPaise: booking.agreedPricePerKwhPaise,
      energyChargePaise: 0,
      platformFeePaise: 0,
      gstPaise: 0,
      totalBillPaise: 0,
      startedAt: new Date().toISOString()
    };
    await rtdbPut(`sessions/${id}`, { ...session, booking: { bookingCode: booking.bookingCode }, charger: booking.charger });
    await rtdbPatch(`bookings/${booking.id}`, { status: 'CHARGING', session });
    return { success: true, data: session as T };
  }

  if (cleanPath.startsWith('/sessions/') && cleanPath.endsWith('/tick') && method === 'POST') {
    const sessionId = cleanPath.split('/')[2];
    const s = await rtdbGet<Record<string, any>>(`sessions/${sessionId}`);
    if (!s) throw new Error('Session not found');
    const nextWh = Number(s.currentMeterWh ?? 0) + Number(body.energyDeltaWh ?? 2500);
    const energyChargePaise = Math.round((nextWh / 1000) * s.agreedPricePerKwhPaise);
    const platformFeePaise = Math.round(energyChargePaise * 0.1);
    const gstPaise = Math.round(platformFeePaise * 0.18);
    const totalBillPaise = energyChargePaise + platformFeePaise + gstPaise;
    const patch = {
      currentMeterWh: nextWh,
      energyConsumedWh: nextWh,
      energyChargePaise,
      platformFeePaise,
      gstPaise,
      totalBillPaise
    };
    await rtdbPatch(`sessions/${sessionId}`, patch);
    await rtdbPatch(`bookings/${s.bookingId}/session`, patch);
    return { success: true, data: { ...s, ...patch } as T };
  }

  if (cleanPath.startsWith('/sessions/') && cleanPath.endsWith('/stop') && method === 'POST') {
    const sessionId = cleanPath.split('/')[2];
    const s = await rtdbGet<Record<string, any>>(`sessions/${sessionId}`);
    if (!s) throw new Error('Session not found');
    const finalWh = Number(s.currentMeterWh ?? 0) > 0 ? Number(s.currentMeterWh) : 5000;
    const energyChargePaise = Math.round((finalWh / 1000) * s.agreedPricePerKwhPaise);
    const platformFeePaise = Math.round(energyChargePaise * 0.1);
    const gstPaise = Math.round(platformFeePaise * 0.18);
    const totalBillPaise = energyChargePaise + platformFeePaise + gstPaise;
    const patch = {
      status: 'COMPLETED',
      currentMeterWh: finalWh,
      finalMeterWh: finalWh,
      energyConsumedWh: finalWh,
      currentPowerWatts: 0,
      energyChargePaise,
      platformFeePaise,
      gstPaise,
      totalBillPaise,
      endedAt: new Date().toISOString()
    };
    await rtdbPatch(`sessions/${sessionId}`, patch);
    await rtdbPatch(`bookings/${s.bookingId}`, { status: 'COMPLETED', session: { ...s, ...patch } });
    return { success: true, data: { ...s, ...patch } as T };
  }

  if (cleanPath === '/payments/orders' && method === 'POST') {
    const session = body.sessionId ? await rtdbGet<Record<string, any>>(`sessions/${body.sessionId}`) : null;
    const booking = await rtdbGet<Record<string, any>>(`bookings/${body.bookingId}`);
    const amountPaise = session?.totalBillPaise ?? booking?.estimatedAmountPaise ?? 0;
    const orderId = `order_sim_${Date.now()}`;
    const payment: PaymentDTO = {
      id: makeId('pay'),
      bookingId: body.bookingId,
      sessionId: body.sessionId ?? null,
      driverId: userId,
      razorpayOrderId: orderId,
      amountPaise,
      currency: 'INR',
      status: 'CREATED',
      isSimulated: true,
      createdAt: new Date().toISOString()
    };
    await rtdbPut(`payments/${payment.id}`, payment);
    return {
      success: true,
      data: {
        payment,
        razorpayOrder: { id: orderId, amount: amountPaise, currency: 'INR', keyId: 'rzp_test_placeholder', isSimulated: true }
      } as T
    };
  }

  if (cleanPath === '/payments/verify' && method === 'POST') {
    const all = mapToArray(await rtdbGet('payments'));
    const p = all.find((x) => x.razorpayOrderId === body.razorpayOrderId);
    if (!p) throw new Error('Order not found');
    const patch = { status: 'CAPTURED', razorpayPaymentId: body.razorpayPaymentId, paidAt: new Date().toISOString() };
    await rtdbPatch(`payments/${p.id}`, patch);
    await rtdbPatch(`bookings/${p.bookingId}`, { payment: { ...p, ...patch } });
    return { success: true, data: { ...p, ...patch } as T };
  }

  if (cleanPath === '/hosts/earnings' && method === 'GET') {
    const sessions = mapToArray(await rtdbGet('sessions'));
    const myBookings = mapToArray(await rtdbGet('bookings')).filter((b) => b.hostId === userId);
    const myIds = new Set(myBookings.map((b) => b.id));
    const completed = sessions.filter((s) => myIds.has(s.bookingId) && s.status === 'COMPLETED');
    const total = completed.reduce((acc, s) => acc + Number(s.energyChargePaise ?? 0), 0);
    const payouts = mapToArray(await rtdbGet('payouts')).filter((p) => p.hostUserId === userId);
    const paidOut = payouts.reduce((acc, p) => acc + Number(p.amountPaise ?? 0), 0);
    return {
      success: true,
      data: {
        totalEarningsPaise: total,
        pendingPayoutPaise: Math.max(0, total - paidOut),
        payouts,
        recentSessions: completed
      } as T
    };
  }

  if (cleanPath === '/hosts/payouts/request' && method === 'POST') {
    const earnings = await handlePortalFirebaseRequest<any>('/hosts/earnings', userId, { method: 'GET' });
    const pending = Number(earnings?.data?.pendingPayoutPaise ?? 0);
    if (pending < 10000) throw new Error('Minimum ₹100.00 pending earnings required.');
    const id = makeId('po');
    const payout = {
      id,
      hostUserId: userId,
      reference: `SIM_PAYOUT_${Date.now()}`,
      amountPaise: pending,
      status: 'PROCESSING',
      isSimulated: true,
      createdAt: new Date().toISOString()
    };
    await rtdbPut(`payouts/${id}`, payout);
    return { success: true, data: payout as T };
  }

  if (cleanPath === '/marketplace/reviews' && method === 'POST') {
    const id = makeId('rev');
    await rtdbPut(`reviews/${id}`, { id, driverId: userId, ...body, createdAt: new Date().toISOString() });
    return { success: true, data: { id } as T };
  }

  if (cleanPath === '/marketplace/disputes' && method === 'POST') {
    const id = makeId('dsp');
    await rtdbPut(`disputes/${id}`, { id, reporterId: userId, status: 'OPEN', ...body, createdAt: new Date().toISOString() });
    return { success: true, data: { id } as T };
  }

  return null;
}
