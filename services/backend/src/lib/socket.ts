import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { logger } from './logger.js';

let io: Server | null = null;

export function initSocketServer(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: env.corsOrigins,
      credentials: true
    }
  });

  // Authenticate Socket.IO connections with JWT
  io.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) {
      return next(new Error('Authentication token required for realtime channel'));
    }
    try {
      const payload = jwt.verify(token, env.jwtSecret) as { sub: string; roles?: string[] };
      socket.data.userId = payload.sub;
      socket.data.roles = payload.roles ?? [];
      return next();
    } catch {
      return next(new Error('Invalid realtime auth token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string;
    const roles = (socket.data.roles as string[]) ?? [];
    socket.join(`user:${userId}`);
    if (roles.includes('ADMIN') || roles.includes('SUPPORT_OPERATOR')) {
      socket.join('admin:telemetry');
    }

    socket.on('subscribe:charger', (chargerId: string) => {
      if (typeof chargerId === 'string' && chargerId.length > 0) {
        socket.join(`charger:${chargerId}`);
      }
    });

    socket.on('subscribe:session', (sessionId: string) => {
      if (typeof sessionId === 'string' && sessionId.length > 0) {
        socket.join(`session:${sessionId}`);
      }
    });

    logger.debug({ userId, socketId: socket.id }, 'Realtime client connected');
  });

  return io;
}

export function emitRealtime(room: string, event: string, payload: unknown): void {
  if (!io) return;
  io.to(room).emit(event, payload);
}

export function broadcastRealtime(event: string, payload: unknown): void {
  if (!io) return;
  io.emit(event, payload);
}
