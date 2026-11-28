import type { OcppMessageEnvelope } from '@chargeshare/shared-types';

export type OcppAction =
  | 'BootNotification'
  | 'Heartbeat'
  | 'StatusNotification'
  | 'MeterValues'
  | 'StartTransaction'
  | 'StopTransaction'
  | 'RemoteStartTransaction'
  | 'RemoteStopTransaction';

const SUPPORTED_ACTIONS = new Set<OcppAction>([
  'BootNotification',
  'Heartbeat',
  'StatusNotification',
  'MeterValues',
  'StartTransaction',
  'StopTransaction',
  'RemoteStartTransaction',
  'RemoteStopTransaction'
]);

/**
 * Parses OCPP 1.6J JSON tuple frames `[messageTypeId, uniqueId, action, payload]`
 * or JSON envelope objects into a typed OcppMessageEnvelope.
 */
export function parseOcppFrame(
  raw: string,
  chargerIdentity: string,
  isSimulated = true
): OcppMessageEnvelope {
  const parsed = JSON.parse(raw) as unknown;

  if (Array.isArray(parsed)) {
    const [messageTypeId, uniqueId, action, payload] = parsed;
    if (messageTypeId !== 2 || typeof uniqueId !== 'string' || !SUPPORTED_ACTIONS.has(action)) {
      throw new Error(`Unsupported OCPP frame action: ${String(action)}`);
    }
    return {
      messageTypeId: 2,
      uniqueId,
      action,
      payload: (payload as Record<string, unknown>) ?? {},
      chargerIdentity,
      isSimulated,
      timestamp: new Date().toISOString()
    };
  }

  const obj = parsed as Partial<OcppMessageEnvelope>;
  if (!obj.action || !SUPPORTED_ACTIONS.has(obj.action)) {
    throw new Error(`Unsupported OCPP action: ${String(obj.action)}`);
  }

  return {
    messageTypeId: obj.messageTypeId ?? 2,
    uniqueId: obj.uniqueId ?? `ocpp_${Date.now()}`,
    action: obj.action,
    payload: obj.payload ?? {},
    chargerIdentity: obj.chargerIdentity ?? chargerIdentity,
    isSimulated: obj.isSimulated ?? isSimulated,
    timestamp: obj.timestamp ?? new Date().toISOString()
  };
}

export function buildOcppCallResult(uniqueId: string, action: OcppAction): [3, string, Record<string, unknown>] {
  const now = new Date().toISOString();
  switch (action) {
    case 'BootNotification':
      return [3, uniqueId, { status: 'Accepted', currentTime: now, interval: 60 }];
    case 'Heartbeat':
      return [3, uniqueId, { currentTime: now }];
    case 'StartTransaction':
      return [3, uniqueId, { transactionId: Math.floor(100000 + Math.random() * 900000), idTagInfo: { status: 'Accepted' } }];
    case 'StopTransaction':
      return [3, uniqueId, { idTagInfo: { status: 'Accepted' } }];
    default:
      return [3, uniqueId, {}];
  }
}

export function buildRemoteCommand(
  action: 'RemoteStartTransaction' | 'RemoteStopTransaction',
  payload: Record<string, unknown>
): [2, string, OcppAction, Record<string, unknown>] {
  return [2, `cmd_${Date.now()}`, action, payload];
}
