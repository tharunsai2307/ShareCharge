import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import mqtt from 'mqtt';
import { WebSocketServer, type WebSocket } from 'ws';
import type { OcppMessageEnvelope } from '@chargeshare/shared-types';
import { buildOcppCallResult, buildRemoteCommand, parseOcppFrame } from '../ocpp/adapter.js';

const PORT = Number(process.env.IOT_GATEWAY_PORT ?? 8085);
const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL ?? 'mqtt://localhost:1883';
const BACKEND_INTERNAL_URL = process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:4000';
const BACKEND_IOT_API_KEY = process.env.BACKEND_IOT_API_KEY ?? 'dev_iot_backend_bridge_key';
const IOT_DEVICE_JWT_SECRET =
  process.env.IOT_DEVICE_JWT_SECRET ?? 'dev_iot_device_secret_change_in_production';

interface ConnectedDevice {
  chargerIdentity: string;
  transport: 'WS_OCPP' | 'MQTT';
  isSimulated: boolean;
  lastSeenAt: string;
  status: string;
  ws?: WebSocket;
}

const connectedDevices = new Map<string, ConnectedDevice>();

async function forwardToBackend(envelope: OcppMessageEnvelope): Promise<void> {
  try {
    await fetch(`${BACKEND_INTERNAL_URL}/api/v1/iot/ocpp-event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-iot-api-key': BACKEND_IOT_API_KEY
      },
      body: JSON.stringify(envelope),
      signal: AbortSignal.timeout(3000)
    });
  } catch (err) {
    console.warn('[IoT Gateway] Backend bridge unreachable:', (err as Error).message);
  }
}

export function startIotGateway() {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      status: 'UP',
      service: 'chargeshare-iot-gateway',
      connectedDevices: connectedDevices.size,
      timestamp: new Date().toISOString()
    });
  });

  app.get('/devices', (_req, res) => {
    res.json({
      devices: Array.from(connectedDevices.values()).map(({ ws: _ws, ...rest }) => rest)
    });
  });

  app.post('/devices/:identity/remote-start', (req, res) => {
    const identity = String(req.params.identity);
    const frame = buildRemoteCommand('RemoteStartTransaction', {
      connectorId: Number(req.body?.connectorId ?? 1),
      idTag: String(req.body?.idTag ?? 'CS_REMOTE_START')
    });
    const device = connectedDevices.get(identity);
    if (device?.ws && device.ws.readyState === 1) {
      device.ws.send(JSON.stringify(frame));
    }
    mqttClient?.publish(`chargeshare/ocpp/${identity}/down`, JSON.stringify(frame));
    res.json({ dispatched: true, identity, frame });
  });

  app.post('/devices/:identity/remote-stop', (req, res) => {
    const identity = String(req.params.identity);
    const frame = buildRemoteCommand('RemoteStopTransaction', {
      transactionId: Number(req.body?.transactionId ?? 1)
    });
    const device = connectedDevices.get(identity);
    if (device?.ws && device.ws.readyState === 1) {
      device.ws.send(JSON.stringify(frame));
    }
    mqttClient?.publish(`chargeshare/ocpp/${identity}/down`, JSON.stringify(frame));
    res.json({ dispatched: true, identity, frame });
  });

  // Allow local simulator or HTTP webhooks to push OCPP telemetry frames
  app.post('/ocpp/ingest', async (req, res) => {
    try {
      const identity = String(req.body?.chargerIdentity ?? 'CS-BLR-HOME-001');
      const envelope = parseOcppFrame(JSON.stringify(req.body), identity, req.body?.isSimulated ?? true);
      connectedDevices.set(identity, {
        chargerIdentity: identity,
        transport: 'MQTT',
        isSimulated: envelope.isSimulated,
        lastSeenAt: envelope.timestamp,
        status: String(envelope.payload?.status ?? 'Online')
      });
      await forwardToBackend(envelope);
      res.json({ accepted: true, envelope });
    } catch (err) {
      res.status(400).json({ accepted: false, error: (err as Error).message });
    }
  });

  const server = http.createServer(app);

  // OCPP 1.6J WebSocket endpoint: ws://host:8085/ocpp/<chargerIdentity>
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws, req) => {
    const urlPath = req.url ?? '/ocpp/UNKNOWN';
    const chargerIdentity = urlPath.split('/').filter(Boolean).pop() ?? 'UNKNOWN';
    const token = req.headers['x-device-token'] as string | undefined;

    if (token) {
      try {
        jwt.verify(token, IOT_DEVICE_JWT_SECRET);
      } catch {
        ws.close(1008, 'Invalid device JWT');
        return;
      }
    }

    connectedDevices.set(chargerIdentity, {
      chargerIdentity,
      transport: 'WS_OCPP',
      isSimulated: true,
      lastSeenAt: new Date().toISOString(),
      status: 'Connected',
      ws
    });

    ws.on('message', async (data) => {
      try {
        const envelope = parseOcppFrame(data.toString(), chargerIdentity, true);
        const existing = connectedDevices.get(chargerIdentity);
        if (existing) {
          existing.lastSeenAt = envelope.timestamp;
          if (envelope.action === 'StatusNotification' && envelope.payload.status) {
            existing.status = String(envelope.payload.status);
          }
        }
        await forwardToBackend(envelope);
        if (envelope.action) {
          ws.send(JSON.stringify(buildOcppCallResult(envelope.uniqueId, envelope.action)));
        }
      } catch (err) {
        console.warn(`[IoT Gateway] Invalid OCPP frame from ${chargerIdentity}:`, (err as Error).message);
      }
    });

    ws.on('close', () => {
      connectedDevices.delete(chargerIdentity);
    });
  });

  // MQTT Broker Subscription
  let mqttClient: mqtt.MqttClient | null = null;
  try {
    mqttClient = mqtt.connect(MQTT_BROKER_URL, {
      reconnectPeriod: 5000,
      connectTimeout: 3000
    });
    mqttClient.on('connect', () => {
      console.log('[IoT Gateway] Connected to MQTT broker:', MQTT_BROKER_URL);
      mqttClient?.subscribe('chargeshare/ocpp/+/up');
    });
    mqttClient.on('message', async (topic, payload) => {
      const parts = topic.split('/');
      const identity = parts[2] ?? 'UNKNOWN';
      try {
        const envelope = parseOcppFrame(payload.toString(), identity, true);
        connectedDevices.set(identity, {
          chargerIdentity: identity,
          transport: 'MQTT',
          isSimulated: envelope.isSimulated,
          lastSeenAt: envelope.timestamp,
          status: String(envelope.payload?.status ?? 'Online')
        });
        await forwardToBackend(envelope);
      } catch (err) {
        console.warn('[IoT Gateway] Failed to parse MQTT OCPP payload:', (err as Error).message);
      }
    });
    mqttClient.on('error', (err) => {
      console.warn('[IoT Gateway] MQTT unavailable (WS & HTTP ingest still active):', err.message);
    });
  } catch {
    console.warn('[IoT Gateway] MQTT init skipped');
  }

  server.listen(PORT, () => {
    console.log(`[IoT Gateway] OCPP 1.6J + MQTT Gateway listening on port ${PORT}`);
  });
}
