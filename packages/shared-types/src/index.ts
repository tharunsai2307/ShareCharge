// Core Enums matching PostgreSQL / Prisma schema

export type RoleName = 'DRIVER' | 'HOST' | 'ORG_ADMIN' | 'SUPPORT_OPERATOR' | 'ADMIN';

export type UserMode = 'DRIVER' | 'HOST';

export type StationType = 'RESIDENTIAL' | 'COMMERCIAL';

export type CurrentType = 'AC' | 'DC';

export type ConnectorType =
  | 'TYPE_2'
  | 'CCS2'
  | 'CHADEMO'
  | 'BHARAT_AC001'
  | 'BHARAT_DC001'
  | 'WALL_SOCKET_15A';

export type VerificationStatus = 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';

export type ChargerOperationalStatus =
  | 'AVAILABLE'
  | 'OCCUPIED'
  | 'RESERVED'
  | 'OFFLINE'
  | 'FAULTED'
  | 'MAINTENANCE';

export type BookingStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CHARGING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'INTERRUPTED';

export type SessionMode = 'SIMULATION' | 'HARDWARE';

export type SessionStatus = 'INITIALIZING' | 'ACTIVE' | 'STOPPING' | 'COMPLETED' | 'INTERRUPTED' | 'FAILED';

export type PaymentStatus = 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';

export type DisputeStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'ESCALATED' | 'CLOSED';

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';

export type PayoutStatus = 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED';

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    requestId?: string;
  };
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  roles: RoleName[];
  activeMode: UserMode;
  isVerified: boolean;
  createdAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}

export interface VehicleDTO {
  id: string;
  driverProfileId: string;
  make: string;
  model: string;
  year: number;
  registrationNumber: string;
  connectorType: ConnectorType;
  batteryCapacityKwh: number;
  currentSocPercent?: number | null;
  maxChargingPowerKw: number;
  isDefault: boolean;
}

export interface ConnectorDTO {
  id: string;
  chargerId: string;
  connectorNumber: number;
  connectorType: ConnectorType;
  currentType: CurrentType;
  maxPowerKw: number;
  status: ChargerOperationalStatus;
}

export interface ChargerPricingDTO {
  id: string;
  chargerId: string;
  pricePerKwhPaise: number;
  idleFeePerMinPaise: number;
  minimumChargePaise: number;
  minPriceLimitPaise: number;
  maxPriceLimitPaise: number;
  currency: 'INR';
  isDynamicPricingEnabled: boolean;
}

export interface PublicChargerDiscoveryItem {
  id: string;
  stationId: string;
  stationName: string;
  stationType: StationType;
  name: string;
  description?: string | null;
  city: string;
  state: string;
  /** Public coordinates: exact for commercial, fuzzed (~250m) for residential */
  latitude: number;
  longitude: number;
  isExactLocation: boolean;
  distanceMeters: number;
  maxPowerKw: number;
  currentType: CurrentType;
  operationalStatus: ChargerOperationalStatus;
  verificationStatus: VerificationStatus;
  autoAcceptBookings: boolean;
  isSimulatedHardware: boolean;
  ratingAvg: number;
  reviewCount: number;
  amenities: string[];
  images: string[];
  connectors: ConnectorDTO[];
  pricing: ChargerPricingDTO;
  hostSummary: {
    hostProfileId: string;
    displayName: string;
    isVerifiedHost: boolean;
  };
}

export interface AuthorizedChargerAddress {
  addressLine1: string;
  addressLine2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  postalCode: string;
  exactLatitude: number;
  exactLongitude: number;
  accessInstructions?: string | null;
  gateCode?: string | null;
}

export interface BookingDTO {
  id: string;
  bookingCode: string;
  driverId: string;
  hostId: string;
  chargerId: string;
  connectorId: string;
  vehicleId?: string | null;
  status: BookingStatus;
  startTime: string;
  endTime: string;
  agreedPricePerKwhPaise: number;
  estimatedEnergyWh: number;
  estimatedAmountPaise: number;
  qrCheckInToken?: string | null;
  cancellationReason?: string | null;
  createdAt: string;
  updatedAt: string;
  charger?: {
    id: string;
    name: string;
    stationName: string;
    stationType: StationType;
    city: string;
    maxPowerKw: number;
  };
  authorizedAddress?: AuthorizedChargerAddress | null;
  session?: ChargingSessionDTO | null;
  payment?: PaymentDTO | null;
}

export interface ChargingSessionDTO {
  id: string;
  bookingId: string;
  chargerId: string;
  connectorId: string;
  driverId: string;
  mode: SessionMode;
  isSimulated: boolean;
  status: SessionStatus;
  initialMeterWh: number;
  currentMeterWh: number;
  finalMeterWh?: number | null;
  energyConsumedWh: number;
  currentPowerWatts: number;
  agreedPricePerKwhPaise: number;
  energyChargePaise: number;
  platformFeePaise: number;
  gstPaise: number;
  totalBillPaise: number;
  startedAt: string;
  endedAt?: string | null;
}

export interface PaymentDTO {
  id: string;
  bookingId: string;
  sessionId?: string | null;
  driverId: string;
  razorpayOrderId: string;
  razorpayPaymentId?: string | null;
  amountPaise: number;
  currency: 'INR';
  status: PaymentStatus;
  isSimulated: boolean;
  paidAt?: string | null;
  createdAt: string;
}

export interface RecommendationRequest {
  driverLat: number;
  driverLng: number;
  destinationLat?: number;
  destinationLng?: number;
  connectorType?: ConnectorType;
  batteryCapacityKwh?: number;
  currentSocPercent?: number;
  targetSocPercent?: number;
  maxPricePaisePerKwh?: number;
  minPowerKw?: number;
  preferences?: {
    weightDistance?: number;
    weightPrice?: number;
    weightSpeed?: number;
    weightAvailability?: number;
    weightRoute?: number;
  };
  candidates: Array<{
    chargerId: string;
    latitude: number;
    longitude: number;
    distanceMeters: number;
    maxPowerKw: number;
    pricePerKwhPaise: number;
    isAvailable: boolean;
    connectorTypes: ConnectorType[];
    ratingAvg: number;
    stationType: StationType;
  }>;
}

export interface RecommendationResultItem {
  chargerId: string;
  rank: number;
  score: number;
  estimatedEnergyKwh: number;
  estimatedCostPaise: number;
  estimatedDurationMinutes: number;
  detourKm: number;
  explanation: string[];
  breakdown: {
    distanceScore: number;
    priceScore: number;
    speedScore: number;
    availabilityScore: number;
    routeScore: number;
  };
}

export interface DemandForecastPoint {
  timestamp: string;
  hourOfDay: number;
  dayOfWeek: number;
  zoneId: string;
  zoneName: string;
  latitude: number;
  longitude: number;
  predictedBookings: number;
  predictedEnergyKwh: number;
  utilizationRatio: number;
  demandLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'PEAK';
  isSyntheticBaseline: boolean;
}

export interface DynamicPricingSuggestion {
  chargerId: string;
  currentPricePaise: number;
  suggestedPricePaise: number;
  minPriceLimitPaise: number;
  maxPriceLimitPaise: number;
  deltaPercent: number;
  demandLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'PEAK';
  utilizationRatio: number;
  reasons: string[];
  requiresHostApproval: true;
}

export interface OcppMessageEnvelope<T = Record<string, unknown>> {
  messageTypeId: 2 | 3 | 4; // Call=2, CallResult=3, CallError=4
  uniqueId: string;
  action?:
    | 'BootNotification'
    | 'Heartbeat'
    | 'StatusNotification'
    | 'MeterValues'
    | 'StartTransaction'
    | 'StopTransaction'
    | 'RemoteStartTransaction'
    | 'RemoteStopTransaction';
  payload: T;
  chargerIdentity: string;
  isSimulated: boolean;
  timestamp: string;
}
