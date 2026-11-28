import type {
  ApiResponse,
  AuthTokens,
  AuthUser,
  BookingDTO,
  ChargingSessionDTO,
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

function fuzzResidential(lat: number, lng: number, stationType: string) {
  if (stationType === 'COMMERCIAL') {
    return { publicLatitude: lat, publicLongitude: lng };
  }
  return {
    publicLatitude: Number((lat + 0.0014).toFixed(6)),
    publicLongitude: Number((lng + 0.0014).toFixed(6))
  };
}

function emailToKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function normalizeRoles(raw: unknown): AuthUser['roles'] {
  if (Array.isArray(raw)) return raw as AuthUser['roles'];
  if (typeof raw === 'string' && raw.length > 0) return [raw as AuthUser['roles'][number]];
  return ['DRIVER', 'HOST'];
}

async function rtdbGet<T = unknown>(path: string, timeoutMs = 3500): Promise<T | null> {
  const clean = path.replace(/^\/+/, '');
  const res = await fetch(`${RTDB_BASE}/chargeshare/${clean}.json`, {
    signal: AbortSignal.timeout(timeoutMs)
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

export async function mobileFirebaseRegister(body: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  initialMode?: 'DRIVER' | 'HOST';
}): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const email = body.email.trim().toLowerCase();
  const key = emailToKey(email);
  const existing = await rtdbGet(`mobile_auth/${key}`).catch(() => null);
  if (existing) {
    throw new Error('An account with this email already exists.');
  }

  const id = `usr_${key}`;
  const createdAt = new Date().toISOString();
  const userObj: AuthUser = {
    id,
    email,
    fullName: body.fullName.trim(),
    phone: body.phone ?? null,
    avatarUrl: null,
    roles: ['DRIVER', 'HOST'],
    activeMode: body.initialMode ?? 'DRIVER',
    isVerified: true,
    createdAt
  };

  await rtdbPut(`mobile_auth/${key}`, {
    id,
    email,
    password: body.password,
    createdAt
  });
  await rtdbPut(`users/${id}`, { ...userObj, isActive: true });

  return {
    success: true,
    data: {
      user: userObj,
      tokens: { accessToken: `fb_mob:${id}`, expiresIn: 86400 }
    }
  };
}

export async function mobileFirebaseLogin(body: {
  email: string;
  password: string;
}): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const email = body.email.trim().toLowerCase();
  const key = emailToKey(email);
  const authRow = await rtdbGet<{ id: string; password: string }>(`mobile_auth/${key}`);
  if (!authRow || authRow.password !== body.password) {
    throw new Error('Invalid email or password.');
  }
  const userRow = (await rtdbGet<Record<string, any>>(`users/${authRow.id}`)) ?? {};
  const user: AuthUser = {
    id: authRow.id,
    email,
    fullName: userRow.fullName ?? email.split('@')[0],
    phone: userRow.phone ?? null,
    avatarUrl: null,
    roles: normalizeRoles(userRow.roles),
    activeMode: userRow.activeMode ?? 'DRIVER',
    isVerified: true,
    createdAt: userRow.createdAt ?? new Date().toISOString()
  };
  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_mob:${authRow.id}`, expiresIn: 86400 }
    }
  };
}

export async function mobileFirebaseOneClickDemo(
  mode: 'DRIVER' | 'HOST'
): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
  const uid = mode === 'HOST' ? 'demo_host' : 'demo_driver';
  const email = mode === 'HOST' ? 'host.home@chargeshare.in' : 'driver@chargeshare.in';
  const fullName = mode === 'HOST' ? 'Priya Nair (Demo Owner)' : 'Rohan Sharma (Demo Driver)';
  const createdAt = new Date().toISOString();

  const existing = await rtdbGet<Record<string, any>>(`users/${uid}`, 2000).catch(() => null);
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
    avatarUrl: null,
    roles: normalizeRoles(profile.roles),
    activeMode: mode,
    isVerified: true,
    createdAt: profile.createdAt ?? createdAt
  };

  return {
    success: true,
    data: {
      user,
      tokens: { accessToken: `fb_mob:${uid}`, expiresIn: 86400 }
    }
  };
}

export async function mobileFirebaseRequest<T>(
  path: string,
  userId: string | null,
  init: RequestInit = {}
): Promise<ApiResponse<T>> {
  const method = (init.method ?? 'GET').toUpperCase();
  const [cleanPath, qs] = path.split('?');
  const params = new URLSearchParams(qs ?? '');
  const body = init.body ? JSON.parse(String(init.body)) : {};

  if (cleanPath === '/auth/mode' && method === 'PATCH' && userId) {
    await rtdbPatch(`users/${userId}`, { activeMode: body.mode });
    const row = (await rtdbGet<Record<string, any>>(`users/${userId}`)) ?? {};
    return {
      success: true,
      data: {
        id: userId,
        email: row.email ?? '',
        fullName: row.fullName ?? 'User',
        roles: normalizeRoles(row.roles),
        activeMode: body.mode,
        isVerified: true,
        createdAt: row.createdAt ?? new Date().toISOString()
      } as T
    };
  }

  // Vehicles
  if (cleanPath === '/drivers/vehicles' && method === 'GET' && userId) {
    const all = mapToArray(await rtdbGet(`vehicles/${userId}`));
    return { success: true, data: all as T };
  }
  if (cleanPath === '/drivers/vehicles' && method === 'POST' && userId) {
    const id = makeId('veh');
    const vehicle: VehicleDTO = { id, driverProfileId: userId, ...body };
    await rtdbPut(`vehicles/${userId}/${id}`, vehicle);
    return { success: true, data: vehicle as T };
  }
  if (cleanPath.startsWith('/drivers/vehicles/') && method === 'DELETE' && userId) {
    const id = cleanPath.split('/').pop()!;
    await fetch(`${RTDB_BASE}/chargeshare/vehicles/${userId}/${id}.json`, { method: 'DELETE' });
    return { success: true, data: { deleted: true } as T };
  }

  // Stations & Chargers (Host)
  if (cleanPath === '/stations' && method === 'POST' && userId) {
    const id = makeId('st');
    const fuzzed = fuzzResidential(Number(body.latitude), Number(body.longitude), body.stationType);
    const station = {
      id,
      hostUserId: userId,
      name: body.name,
      stationType: body.stationType,
      addressLine1: body.addressLine1,
      city: body.city,
      state: body.state ?? '',
      postalCode: body.postalCode ?? '',
      latitude: Number(body.latitude),
      longitude: Number(body.longitude),
      publicLatitude: fuzzed.publicLatitude,
      publicLongitude: fuzzed.publicLongitude,
      amenities: body.amenities ?? [],
      isActive: true,
      createdAt: new Date().toISOString()
    };
    await rtdbPut(`stations/${id}`, station);
    return { success: true, data: station as T };
  }

  if (cleanPath === '/chargers' && method === 'POST' && userId) {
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
      // Commercial stations or host-submitted chargers start PENDING for admin verification
      verificationStatus: 'PENDING',
      autoAcceptBookings: Boolean(body.autoAcceptBookings),
      isSimulatedHardware: true,
      ocppIdentity: `CS-${id.slice(-6).toUpperCase()}`,
      ratingAvg: 0,
      reviewCount: 0,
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

  if (cleanPath === '/hosts/stations' && method === 'GET' && userId) {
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

  if (cleanPath.endsWith('/availability') && method === 'PUT') {
    const chargerId = cleanPath.split('/')[2];
    await rtdbPatch(`chargers/${chargerId}`, { availabilityWindows: body.windows });
    return { success: true, data: body.windows as T };
  }

  // Geospatial Discovery across ALL approved stations near (lat, lng) within radiusKm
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
            displayName: c.station.hostProfile?.displayName ?? 'ChargeShare Host',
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

  if (cleanPath.startsWith('/chargers/') && method === 'GET') {
    const id = cleanPath.split('/')[2];
    const c = await rtdbGet<Record<string, any>>(`chargers/${id}`);
    if (!c) throw new Error('Charger not found');
    const isCom = c.station?.stationType === 'COMMERCIAL';
    return {
      success: true,
      data: {
        ...c,
        stationName: c.station?.name ?? '',
        stationType: c.station?.stationType ?? 'RESIDENTIAL',
        addressSummary: isCom
          ? `${c.station?.addressLine1 ?? ''}, ${c.station?.city ?? ''}`
          : `Near ${c.station?.city ?? 'area'} (exact address revealed after booking)`
      } as T
    };
  }

  // Bookings
  if (cleanPath === '/bookings' && method === 'GET' && userId) {
    const role = params.get('role') === 'host' ? 'host' : 'driver';
    const all = mapToArray(await rtdbGet('bookings'));
    const filtered = all
      .filter((b) => (role === 'host' ? b.hostId === userId : b.driverId === userId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { success: true, data: filtered as T };
  }

  if (cleanPath === '/bookings' && method === 'POST' && userId) {
    const charger = await rtdbGet<Record<string, any>>(`chargers/${body.chargerId}`);
    if (!charger) throw new Error('Charger not found');
    const id = makeId('bk');
    const price = charger.pricing?.pricePerKwhPaise ?? 1500;
    const estPaise = Math.round(((body.estimatedEnergyWh ?? 15000) / 1000) * price * 1.118);
    const status = charger.autoAcceptBookings ? 'CONFIRMED' : 'PENDING';
    const booking: BookingDTO = {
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
    const updated = await rtdbGet(`bookings/${bookingId}`);
    return { success: true, data: updated as T };
  }

  if (cleanPath.endsWith('/cancel') && method === 'POST') {
    const bookingId = cleanPath.split('/')[2];
    await rtdbPatch(`bookings/${bookingId}`, { status: 'CANCELLED', updatedAt: new Date().toISOString() });
    const updated = await rtdbGet(`bookings/${bookingId}`);
    return { success: true, data: updated as T };
  }

  // Sessions & Payments (RTDB fallback)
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

  if (cleanPath.startsWith('/sessions/') && method === 'GET') {
    const sessionId = cleanPath.split('/')[2];
    const s = await rtdbGet(`sessions/${sessionId}`);
    if (!s) throw new Error('Session not found');
    return { success: true, data: s as T };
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
      driverId: userId ?? '',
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
    return { success: true, data: { ...p, ...patch } as T };
  }

  if (cleanPath === '/hosts/earnings' && method === 'GET' && userId) {
    const sessions = mapToArray(await rtdbGet('sessions'));
    const myBookings = mapToArray(await rtdbGet('bookings')).filter((b) => b.hostId === userId);
    const myIds = new Set(myBookings.map((b) => b.id));
    const completed = sessions.filter((s) => myIds.has(s.bookingId) && s.status === 'COMPLETED');
    const total = completed.reduce((acc, s) => acc + Number(s.energyChargePaise ?? 0), 0);
    return {
      success: true,
      data: {
        totalEarningsPaise: total,
        pendingPayoutPaise: total,
        recentSessions: completed
      } as T
    };
  }

  if (cleanPath === '/notifications' && method === 'GET' && userId) {
    const all = mapToArray(await rtdbGet(`notifications/${userId}`));
    return { success: true, data: all as T };
  }

  return { success: true, data: [] as unknown as T };
}
