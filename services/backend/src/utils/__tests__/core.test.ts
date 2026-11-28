import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOKING_TRANSITIONS } from '@chargeshare/shared-config';
import { calculateSessionBill } from '../billing.js';
import { computePublicCoordinates, haversineMeters } from '../geo.js';

test('calculateSessionBill computes integer paise accurately', () => {
  // 10 kWh (10,000 Wh) @ ₹15.00/kWh (1500 paise) -> 15000 energy + 1500 fee (10%) + 270 GST (18% of fee)
  const bill = calculateSessionBill(10000, 1500, 0);
  assert.equal(bill.energyConsumedWh, 10000);
  assert.equal(bill.energyChargePaise, 15000);
  assert.equal(bill.platformFeePaise, 1500);
  assert.equal(bill.gstPaise, 270);
  assert.equal(bill.totalBillPaise, 16770);
  assert.equal(bill.hostNetEarningsPaise, 15000);
});

test('computePublicCoordinates fuzzes residential locations while keeping commercial exact', () => {
  const res = computePublicCoordinates(12.9718, 77.6412, 'RESIDENTIAL', 'user-1:villa');
  const dist = haversineMeters(12.9718, 77.6412, res.publicLatitude, res.publicLongitude);
  assert.ok(dist >= 140 && dist <= 275, `Expected residential fuzzing ~160-250m, got ${dist}m`);

  const com = computePublicCoordinates(12.9352, 77.6245, 'COMMERCIAL', 'user-2:hub');
  assert.equal(com.publicLatitude, 12.9352);
  assert.equal(com.publicLongitude, 77.6245);
});

test('BOOKING_TRANSITIONS enforces valid lifecycle states', () => {
  assert.ok(BOOKING_TRANSITIONS.PENDING.includes('CONFIRMED'));
  assert.ok(BOOKING_TRANSITIONS.CONFIRMED.includes('CHECKED_IN'));
  assert.ok(BOOKING_TRANSITIONS.CHARGING.includes('COMPLETED'));
  assert.equal(BOOKING_TRANSITIONS.COMPLETED.length, 0);
});
