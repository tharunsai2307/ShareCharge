/**
 * ChargeShare OCPP 1.6J Charger Simulator
 * Simulates physical EV charger telemetry (BootNotification, Heartbeat, StatusNotification,
 * StartTransaction, MeterValues, StopTransaction) over HTTP/MQTT to the IoT Gateway.
 * Explicitly tagged `isSimulated: true`.
 */

const IOT_GATEWAY_URL = process.env.IOT_GATEWAY_URL ?? 'http://localhost:8085';
const CHARGER_IDENTITY = process.env.SIM_CHARGER_IDENTITY ?? 'CS-BLR-HOME-001';
const POWER_WATTS = Number(process.env.SIM_POWER_WATTS ?? 7400);

async function emitOcpp(action: string, payload: Record<string, unknown>) {
  const body = {
    messageTypeId: 2,
    uniqueId: `sim_${Date.now()}`,
    action,
    chargerIdentity: CHARGER_IDENTITY,
    isSimulated: true,
    payload
  };

  try {
    const res = await fetch(`${IOT_GATEWAY_URL}/ocpp/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    console.log(`[Simulator:${CHARGER_IDENTITY}] ${action} -> HTTP ${res.status}`);
  } catch (err) {
    console.error(`[Simulator:${CHARGER_IDENTITY}] Failed ${action}:`, (err as Error).message);
  }
}

async function runSimulationCycle() {
  console.log(`Starting simulated OCPP 1.6J charger stream for ${CHARGER_IDENTITY}...`);
  await emitOcpp('BootNotification', {
    chargePointVendor: 'ChargeShare-Sim',
    chargePointModel: 'CS-AC-7.4kW-Sim',
    firmwareVersion: '1.6J-sim-1.0'
  });

  await emitOcpp('StatusNotification', {
    connectorId: 1,
    status: 'Available',
    errorCode: 'NoError',
    temperatureC: 31.2,
    voltageV: 231.5
  });

  let meterWh = 120000;
  let tick = 0;

  setInterval(async () => {
    tick += 1;
    if (tick % 3 === 0) {
      await emitOcpp('Heartbeat', {});
    }
    meterWh += Math.round(POWER_WATTS / 360); // 10-second energy slice
    await emitOcpp('MeterValues', {
      connectorId: 1,
      meterWh,
      powerWatts: POWER_WATTS,
      voltageV: 230.8,
      currentA: Number((POWER_WATTS / 230.8).toFixed(1)),
      temperatureC: 35.4,
      socPercent: Math.min(98, 35 + tick * 1.5)
    });
  }, 10000);
}

runSimulationCycle().catch((err) => {
  console.error(err);
  process.exit(1);
});
