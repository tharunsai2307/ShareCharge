import type {
  ApiResponse,
  AuthTokens,
  AuthUser,
  BookingDTO,
  ChargingSessionDTO,
  DemandForecastPoint,
  DynamicPricingSuggestion,
  PaymentDTO,
  PublicChargerDiscoveryItem,
  RecommendationResultItem,
  VehicleDTO
} from '@chargeshare/shared-types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken?: () => string | null | Promise<string | null>;
}

export class ChargeShareApiClient {
  private readonly baseUrl: string;
  private readonly getToken?: () => string | null | Promise<string | null>;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getToken = options.getToken;
  }

  async request<T>(
    path: string,
    init: RequestInit & { idempotencyKey?: string } = {}
  ): Promise<ApiResponse<T>> {
    const token = this.getToken ? await this.getToken() : null;
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (init.idempotencyKey) {
      headers.set('Idempotency-Key', init.idempotencyKey);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errObj = (json.error as { code?: string; message?: string; details?: unknown }) || {};
      throw new ApiClientError(
        res.status,
        errObj.code ?? 'HTTP_ERROR',
        errObj.message ?? `Request failed with status ${res.status}`,
        errObj.details
      );
    }
    return json as unknown as ApiResponse<T>;
  }

  // Auth
  login(body: { email: string; password: string }) {
    return this.request<{ user: AuthUser; tokens: AuthTokens }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  register(body: { email: string; password: string; fullName: string; phone?: string; initialMode?: 'DRIVER' | 'HOST' }) {
    return this.request<{ user: AuthUser; tokens: AuthTokens }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  me() {
    return this.request<AuthUser>('/auth/me');
  }

  switchMode(mode: 'DRIVER' | 'HOST') {
    return this.request<AuthUser>('/auth/mode', {
      method: 'PATCH',
      body: JSON.stringify({ mode })
    });
  }

  // Vehicles
  listVehicles() {
    return this.request<VehicleDTO[]>('/drivers/vehicles');
  }

  createVehicle(body: Omit<VehicleDTO, 'id' | 'driverProfileId'>) {
    return this.request<VehicleDTO>('/drivers/vehicles', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  // Discovery
  discoverChargers(params: Record<string, string | number | boolean | undefined>) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return this.request<PublicChargerDiscoveryItem[]>(`/discovery/chargers?${qs.toString()}`);
  }

  getChargerDetails(chargerId: string) {
    return this.request<PublicChargerDiscoveryItem>(`/chargers/${chargerId}`);
  }

  // AI Recommendations & Forecasts
  recommendChargers(body: Record<string, unknown>) {
    return this.request<{
      recommendations: RecommendationResultItem[];
      chargers: PublicChargerDiscoveryItem[];
    }>('/ai/recommendations', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  getDemandForecast(params?: { city?: string; horizonHours?: number }) {
    const qs = new URLSearchParams();
    if (params?.city) qs.set('city', params.city);
    if (params?.horizonHours) qs.set('horizonHours', String(params.horizonHours));
    return this.request<{ points: DemandForecastPoint[]; metrics: Record<string, unknown> }>(
      `/ai/demand-forecast?${qs.toString()}`
    );
  }

  getPricingSuggestion(chargerId: string) {
    return this.request<DynamicPricingSuggestion>(`/ai/pricing-suggestion/${chargerId}`);
  }

  // Bookings
  listMyBookings(role: 'driver' | 'host' = 'driver') {
    return this.request<BookingDTO[]>(`/bookings?role=${role}`);
  }

  createBooking(body: Record<string, unknown>, idempotencyKey?: string) {
    return this.request<BookingDTO>('/bookings', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey
    });
  }

  respondToBooking(bookingId: string, body: { action: 'ACCEPT' | 'REJECT'; reason?: string }) {
    return this.request<BookingDTO>(`/bookings/${bookingId}/respond`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  checkInBooking(bookingId: string, qrToken: string) {
    return this.request<BookingDTO>(`/bookings/${bookingId}/check-in`, {
      method: 'POST',
      body: JSON.stringify({ qrToken })
    });
  }

  cancelBooking(bookingId: string, reason: string) {
    return this.request<BookingDTO>(`/bookings/${bookingId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
  }

  // Sessions
  startSession(body: { bookingId: string; mode?: 'SIMULATION' | 'HARDWARE'; targetEnergyWh?: number }) {
    return this.request<ChargingSessionDTO>('/sessions/start', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  simulateTick(sessionId: string, body?: { energyDeltaWh?: number; powerWatts?: number }) {
    return this.request<ChargingSessionDTO>(`/sessions/${sessionId}/tick`, {
      method: 'POST',
      body: JSON.stringify(body ?? {})
    });
  }

  stopSession(sessionId: string) {
    return this.request<ChargingSessionDTO>(`/sessions/${sessionId}/stop`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  }

  getSession(sessionId: string) {
    return this.request<ChargingSessionDTO>(`/sessions/${sessionId}`);
  }

  // Payments
  createPaymentOrder(body: { bookingId: string; sessionId?: string }, idempotencyKey?: string) {
    return this.request<{
      payment: PaymentDTO;
      razorpayOrder: { id: string; amount: number; currency: 'INR'; keyId: string; isSimulated: boolean };
    }>('/payments/orders', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey
    });
  }

  verifyPayment(body: {
    bookingId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    simulate?: boolean;
  }) {
    return this.request<PaymentDTO>('/payments/verify', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  // Host
  listHostStations() {
    return this.request<unknown[]>('/hosts/stations');
  }

  createStation(body: Record<string, unknown>) {
    return this.request<unknown>('/stations', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  createCharger(body: Record<string, unknown>) {
    return this.request<unknown>('/chargers', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  getHostEarnings() {
    return this.request<Record<string, unknown>>('/hosts/earnings');
  }

  // Admin
  getAdminOverview() {
    return this.request<Record<string, unknown>>('/admin/overview');
  }

  getAdminSection(sectionPath: string) {
    return this.request<unknown>(`/admin/${sectionPath}`);
  }

  verifyCharger(chargerId: string, body: { status: 'APPROVED' | 'REJECTED' | 'SUSPENDED'; notes?: string }) {
    return this.request<unknown>(`/admin/chargers/${chargerId}/verify`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }
}
