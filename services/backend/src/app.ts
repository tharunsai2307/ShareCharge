import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { API_PREFIX } from '@chargeshare/shared-config';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import {
  apiRateLimiter,
  authRateLimiter,
  discoveryRateLimiter
} from './middleware/rateLimiter.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { aiRouter } from './modules/ai/ai.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { bookingRouter } from './modules/bookings/booking.routes.js';
import { chargerRouter } from './modules/chargers/charger.routes.js';
import { discoveryRouter } from './modules/discovery/discovery.routes.js';
import { driverRouter } from './modules/drivers/driver.routes.js';
import { hostRouter } from './modules/hosts/host.routes.js';
import { iotRouter } from './modules/iot/iot.routes.js';
import { notificationRouter } from './modules/notifications/notification.routes.js';
import { paymentRouter } from './modules/payments/payment.routes.js';
import { reviewRouter } from './modules/reviews/review.routes.js';
import { sessionRouter } from './modules/sessions/session.routes.js';
import { stationRouter } from './modules/stations/station.routes.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true
    })
  );
  app.use(express.json({ limit: '2mb' }));

  app.use(apiRateLimiter);

  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      service: 'chargeshare-backend',
      timestamp: new Date().toISOString()
    });
  });

  app.use(`${API_PREFIX}/auth`, authRateLimiter, authRouter);
  app.use(`${API_PREFIX}/drivers`, driverRouter);
  app.use(`${API_PREFIX}/hosts`, hostRouter);
  app.use(`${API_PREFIX}/stations`, stationRouter);
  app.use(`${API_PREFIX}/chargers`, chargerRouter);
  app.use(`${API_PREFIX}/discovery`, discoveryRateLimiter, discoveryRouter);
  app.use(`${API_PREFIX}/bookings`, bookingRouter);
  app.use(`${API_PREFIX}/sessions`, sessionRouter);
  app.use(`${API_PREFIX}/payments`, paymentRouter);
  app.use(`${API_PREFIX}/marketplace`, reviewRouter);
  app.use(`${API_PREFIX}/notifications`, notificationRouter);
  app.use(`${API_PREFIX}/ai`, aiRouter);
  app.use(`${API_PREFIX}/iot`, iotRouter);
  app.use(`${API_PREFIX}/admin`, adminRouter);

  app.use(errorHandler);
  return app;
}
