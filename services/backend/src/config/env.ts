import dotenv from 'dotenv';

dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:8081,http://localhost:19006')
    .split(',')
    .map((s) => s.trim()),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://chargeshare:chargeshare_dev_password@localhost:5432/chargeshare?schema=public',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret:
    process.env.JWT_SECRET ?? 'dev_only_super_secret_jwt_key_change_in_production_min_32_chars',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  supabaseJwtSecret: process.env.SUPABASE_JWT_SECRET ?? '',
  supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET ?? 'chargeshare-media',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID ?? 'rzp_test_placeholder',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET ?? 'rzp_test_secret_placeholder',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET ?? 'rzp_webhook_secret_placeholder',
  paymentSimulationMode:
    process.env.PAYMENT_SIMULATION_MODE === 'true' ||
    !process.env.RAZORPAY_KEY_ID ||
    process.env.RAZORPAY_KEY_ID.includes('placeholder'),
  aiEngineUrl: process.env.AI_ENGINE_URL ?? 'http://localhost:8000',
  aiInternalApiKey: process.env.AI_INTERNAL_API_KEY ?? 'dev_ai_internal_key',
  backendIotApiKey: process.env.BACKEND_IOT_API_KEY ?? 'dev_iot_backend_bridge_key',
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN ?? ''
} as const;
