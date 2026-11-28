import { z } from 'zod';

export const connectorTypeSchema = z.enum([
  'TYPE_2',
  'CCS2',
  'CHADEMO',
  'BHARAT_AC001',
  'BHARAT_DC001',
  'WALL_SOCKET_15A'
]);

export const currentTypeSchema = z.enum(['AC', 'DC']);
export const stationTypeSchema = z.enum(['RESIDENTIAL', 'COMMERCIAL']);
export const userModeSchema = z.enum(['DRIVER', 'HOST']);

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(100),
  phone: z.string().min(10).max(20).optional(),
  initialMode: userModeSchema.default('DRIVER')
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6)
});

export const googleAuthSchema = z.object({
  idToken: z.string().min(10),
  email: z.string().email().optional(),
  fullName: z.string().optional()
});

export const switchModeSchema = z.object({
  mode: userModeSchema
});

export const vehicleCreateSchema = z.object({
  make: z.string().min(1).max(60),
  model: z.string().min(1).max(60),
  year: z.number().int().min(2010).max(2030),
  registrationNumber: z.string().min(4).max(20),
  connectorType: connectorTypeSchema,
  batteryCapacityKwh: z.number().positive().max(300),
  currentSocPercent: z.number().min(0).max(100).optional(),
  maxChargingPowerKw: z.number().positive().max(500),
  isDefault: z.boolean().optional()
});

export const organizationCreateSchema = z.object({
  name: z.string().min(2).max(120),
  legalName: z.string().min(2).max(160),
  gstNumber: z.string().max(20).optional(),
  contactEmail: z.string().email(),
  contactPhone: z.string().min(10).max(20)
});

export const stationCreateSchema = z.object({
  organizationId: z.string().uuid().optional(),
  name: z.string().min(2).max(120),
  stationType: stationTypeSchema,
  addressLine1: z.string().min(5).max(200),
  addressLine2: z.string().max(200).optional(),
  landmark: z.string().max(120).optional(),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  postalCode: z.string().min(4).max(15),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accessInstructions: z.string().max(500).optional(),
  gateCode: z.string().max(30).optional(),
  amenities: z.array(z.string().max(40)).default([])
});

export const chargerCreateSchema = z.object({
  stationId: z.string().uuid(),
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  currentType: currentTypeSchema,
  maxPowerKw: z.number().positive().max(500),
  autoAcceptBookings: z.boolean().default(false),
  isSimulatedHardware: z.boolean().default(true),
  ocppIdentity: z.string().max(80).optional(),
  images: z.array(z.string().url()).default([]),
  verificationDocs: z.array(z.string().url()).default([]),
  connectors: z
    .array(
      z.object({
        connectorNumber: z.number().int().min(1).max(12),
        connectorType: connectorTypeSchema,
        currentType: currentTypeSchema,
        maxPowerKw: z.number().positive().max(500)
      })
    )
    .min(1),
  pricing: z.object({
    pricePerKwhPaise: z.number().int().min(100).max(50000),
    idleFeePerMinPaise: z.number().int().min(0).max(5000).default(0),
    minimumChargePaise: z.number().int().min(0).max(50000).default(0),
    minPriceLimitPaise: z.number().int().min(100).max(50000),
    maxPriceLimitPaise: z.number().int().min(100).max(50000),
    isDynamicPricingEnabled: z.boolean().default(false)
  })
});

export const discoveryQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(0.5).max(100).default(15),
  destLat: z.coerce.number().min(-90).max(90).optional(),
  destLng: z.coerce.number().min(-180).max(180).optional(),
  stationType: stationTypeSchema.optional(),
  connectorType: connectorTypeSchema.optional(),
  currentType: currentTypeSchema.optional(),
  minPowerKw: z.coerce.number().min(0).optional(),
  maxPricePaise: z.coerce.number().int().positive().optional(),
  availableOnly: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === 'true')
    .optional()
});

export const createBookingSchema = z.object({
  chargerId: z.string().uuid(),
  connectorId: z.string().uuid(),
  vehicleId: z.string().uuid().optional(),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  estimatedEnergyWh: z.number().int().positive().max(300000).default(20000),
  idempotencyKey: z.string().min(8).max(120).optional()
});

export const respondBookingSchema = z.object({
  action: z.enum(['ACCEPT', 'REJECT']),
  reason: z.string().max(300).optional()
});

export const cancelBookingSchema = z.object({
  reason: z.string().min(3).max(300)
});

export const checkInBookingSchema = z.object({
  qrToken: z.string().min(6).max(200)
});

export const startSessionSchema = z.object({
  bookingId: z.string().uuid(),
  mode: z.enum(['SIMULATION', 'HARDWARE']).default('SIMULATION'),
  initialMeterWh: z.number().int().min(0).default(0),
  targetEnergyWh: z.number().int().positive().max(200000).optional(),
  simulatedPowerKw: z.number().positive().max(350).optional()
});

export const meterTickSchema = z.object({
  energyDeltaWh: z.number().int().min(0).max(50000),
  powerWatts: z.number().int().min(0).max(500000)
});

export const createPaymentOrderSchema = z.object({
  bookingId: z.string().uuid(),
  sessionId: z.string().uuid().optional(),
  idempotencyKey: z.string().min(8).max(120).optional()
});

export const verifyPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  razorpayOrderId: z.string().min(5),
  razorpayPaymentId: z.string().min(5),
  razorpaySignature: z.string().min(5),
  simulate: z.boolean().optional()
});

export const createReviewSchema = z.object({
  bookingId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional()
});

export const createDisputeSchema = z.object({
  bookingId: z.string().uuid(),
  category: z.enum(['BILLING', 'CHARGER_FAULT', 'ACCESS_ISSUE', 'SAFETY', 'OTHER']),
  description: z.string().min(10).max(2000)
});

export const verifyChargerSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
  notes: z.string().max(1000).optional()
});

export const availabilityWindowSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
  isAvailable: z.boolean().default(true)
});

export const updateChargerPricingSchema = z.object({
  pricePerKwhPaise: z.number().int().min(100).max(50000),
  minPriceLimitPaise: z.number().int().min(100).max(50000).optional(),
  maxPriceLimitPaise: z.number().int().min(100).max(50000).optional(),
  isDynamicPricingEnabled: z.boolean().optional()
});
