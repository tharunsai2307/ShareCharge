import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { getRedis } from './lib/redis.js';
import { initSocketServer } from './lib/socket.js';

async function bootstrap() {
  const app = createApp();
  const server = http.createServer(app);

  initSocketServer(server);
  getRedis();

  server.listen(env.port, () => {
    logger.info({ port: env.port, env: env.nodeEnv }, 'ChargeShare backend server listening');
  });

  const shutdown = async () => {
    logger.info('Shutting down ChargeShare backend...');
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Failed to start ChargeShare backend');
  process.exit(1);
});
