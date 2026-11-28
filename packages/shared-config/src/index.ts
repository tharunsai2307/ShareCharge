export const API_VERSION = 'v1';
export const API_PREFIX = `/api/${API_VERSION}`;

export const PLATFORM_FEE_BPS = 1000; // 10.00% platform commission
export const GST_ON_FEE_BPS = 1800; // 18.00% GST on platform fee
export const BOOKING_HOLD_TTL_SECONDS = 300; // 5 minutes temporary Redis hold
export const BOOKING_EXPIRY_GRACE_MINUTES = 15;
export const DEFAULT_SEARCH_RADIUS_KM = 15;
export const MAX_SEARCH_RADIUS_KM = 100;
export const PUBLIC_LOCATION_FUZZ_METERS = 250;

export const CURRENCY_CODE = 'INR' as const;

export const CONNECTOR_SPECS = {
  TYPE_2: { label: 'Type 2 (IEC 62196)', current: 'AC', maxPowerKw: 22 },
  CCS2: { label: 'CCS2 (Combined Charging System)', current: 'DC', maxPowerKw: 350 },
  CHADEMO: { label: 'CHAdeMO', current: 'DC', maxPowerKw: 100 },
  BHARAT_AC001: { label: 'Bharat AC-001 (3.3 kW)', current: 'AC', maxPowerKw: 3.3 },
  BHARAT_DC001: { label: 'Bharat DC-001 (15 kW)', current: 'DC', maxPowerKw: 15 },
  WALL_SOCKET_15A: { label: '15A 3-Pin Domestic Socket', current: 'AC', maxPowerKw: 3.3 }
} as const;

export const BOOKING_TRANSITIONS: Record<string, readonly string[]> = {
  PENDING: ['CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  CONFIRMED: ['CHECKED_IN', 'CANCELLED', 'EXPIRED'],
  CHECKED_IN: ['CHARGING', 'CANCELLED', 'INTERRUPTED'],
  CHARGING: ['COMPLETED', 'INTERRUPTED'],
  COMPLETED: [],
  REJECTED: [],
  EXPIRED: [],
  CANCELLED: [],
  INTERRUPTED: ['COMPLETED']
};

export const ROLE_PERMISSIONS = {
  DRIVER: [
    'profile:read',
    'profile:write',
    'vehicle:manage',
    'charger:discover',
    'booking:create',
    'booking:read_own',
    'booking:cancel_own',
    'session:read_own',
    'session:control_own',
    'payment:create_own',
    'review:create_own',
    'dispute:create_own'
  ],
  HOST: [
    'profile:read',
    'profile:write',
    'station:manage_own',
    'charger:manage_own',
    'booking:read_host',
    'booking:respond_host',
    'session:read_host',
    'session:control_host',
    'earnings:read_own',
    'payout:request_own',
    'pricing:apply_own'
  ],
  ORG_ADMIN: [
    'org:manage',
    'station:manage_org',
    'charger:manage_org',
    'booking:read_org',
    'earnings:read_org'
  ],
  SUPPORT_OPERATOR: [
    'admin:overview',
    'user:read',
    'booking:read_all',
    'session:read_all',
    'dispute:manage',
    'support:manage',
    'iot:read'
  ],
  ADMIN: [
    '*'
  ]
} as const;

export const SOCKET_EVENTS = {
  CHARGER_STATUS_UPDATED: 'charger:status_updated',
  BOOKING_CREATED: 'booking:created',
  BOOKING_UPDATED: 'booking:updated',
  SESSION_STARTED: 'session:started',
  SESSION_METER_UPDATE: 'session:meter_update',
  SESSION_COMPLETED: 'session:completed',
  PAYMENT_CONFIRMED: 'payment:confirmed',
  HOST_EARNINGS_UPDATED: 'host:earnings_updated',
  IOT_TELEMETRY: 'iot:telemetry',
  NOTIFICATION_NEW: 'notification:new'
} as const;

export function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

export function inrToPaise(inr: number): number {
  return Math.round(inr * 100);
}

export function whToKwh(wh: number): number {
  return Math.round((wh / 1000) * 1000) / 1000;
}
