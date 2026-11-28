import { GST_ON_FEE_BPS, PLATFORM_FEE_BPS } from '@chargeshare/shared-config';

export interface BillBreakdown {
  energyConsumedWh: number;
  energyChargePaise: number;
  platformFeePaise: number;
  gstPaise: number;
  totalBillPaise: number;
  hostNetEarningsPaise: number;
}

/**
 * Calculates deterministic integer paise billing from watt-hour meter delta.
 */
export function calculateSessionBill(
  energyConsumedWh: number,
  agreedPricePerKwhPaise: number,
  minimumChargePaise = 0
): BillBreakdown {
  const safeWh = Math.max(0, Math.round(energyConsumedWh));
  const rawEnergyCharge = Math.round((safeWh / 1000) * agreedPricePerKwhPaise);
  const energyChargePaise = Math.max(rawEnergyCharge, minimumChargePaise);
  const platformFeePaise = Math.round((energyChargePaise * PLATFORM_FEE_BPS) / 10000);
  const gstPaise = Math.round((platformFeePaise * GST_ON_FEE_BPS) / 10000);
  const totalBillPaise = energyChargePaise + platformFeePaise + gstPaise;
  const hostNetEarningsPaise = energyChargePaise;

  return {
    energyConsumedWh: safeWh,
    energyChargePaise,
    platformFeePaise,
    gstPaise,
    totalBillPaise,
    hostNetEarningsPaise
  };
}
