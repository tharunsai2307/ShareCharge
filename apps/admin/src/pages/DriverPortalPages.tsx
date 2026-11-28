import React, { useCallback, useEffect, useState } from 'react';
import { LocateFixed, MapPin, Search, Star, Trash2, Zap } from 'lucide-react';
import type {
  BookingDTO,
  ConnectorType,
  PublicChargerDiscoveryItem,
  VehicleDTO
} from '@chargeshare/shared-types';
import { adminApi, formatInr } from '../lib/api';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  RefreshButton,
  StatusBadge
} from '../components/DataState';
import { OpenStreetMapView } from '../components/OpenStreetMapView';

const CONNECTORS: ConnectorType[] = ['CCS2', 'TYPE_2', 'CHADEMO', 'BHARAT_DC001', 'BHARAT_AC001'];

export function DriverExplorePage() {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState('Detecting GPS location...');
  const [placeInput, setPlaceInput] = useState('');
  const [radiusKm, setRadiusKm] = useState(25);
  const [stationType, setStationType] = useState('');
  const [connectorType, setConnectorType] = useState('');
  const [availableOnly, setAvailableOnly] = useState(true);
  const [chargers, setChargers] = useState<PublicChargerDiscoveryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [bookingTarget, setBookingTarget] = useState<PublicChargerDiscoveryItem | null>(null);
  const [slotHours, setSlotHours] = useState(1);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingFeedback, setBookingFeedback] = useState<string | null>(null);

  const detectGps = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationLabel('GPS unavailable — search any city or area');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocationLabel('Near your current GPS location');
      },
      () => {
        setLocationLabel('Location permission denied — search any city or area');
      },
      { timeout: 5000 }
    );
  }, []);

  useEffect(() => {
    detectGps();
  }, [detectGps]);

  const loadChargers = useCallback(async () => {
    if (!coords) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.discoverChargers({
        lat: coords.lat,
        lng: coords.lng,
        radiusKm,
        stationType: stationType || undefined,
        connectorType: connectorType || undefined,
        availableOnly
      });
      setChargers(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [coords, radiusKm, stationType, connectorType, availableOnly]);

  useEffect(() => {
    void loadChargers();
  }, [loadChargers]);

  useAutoRefresh(loadChargers);

  const searchPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (placeInput.trim().length < 2) return;
    setError(null);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(placeInput.trim())}`
      );
      const rows = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
      if (!rows.length) {
        setError('Could not locate that city or address on OpenStreetMap.');
        return;
      }
      setCoords({ lat: Number(rows[0].lat), lng: Number(rows[0].lon) });
      setLocationLabel(rows[0].display_name.split(',').slice(0, 2).join(','));
    } catch {
      setError('Unable to reach OpenStreetMap geocoding service.');
    }
  };

  const confirmReservation = async () => {
    if (!bookingTarget) return;
    const connectorId = bookingTarget.connectors?.[0]?.id;
    if (!connectorId) {
      setError('No active connector configured on this charger.');
      return;
    }
    setBookingBusy(true);
    setError(null);
    try {
      const start = new Date(Date.now() + 5 * 60000);
      const end = new Date(start.getTime() + slotHours * 3600000);
      const estWh = Math.max(5000, Math.round(bookingTarget.maxPowerKw * 1000 * slotHours * 0.7));
      const res = await adminApi.createBooking(
        {
          chargerId: bookingTarget.id,
          connectorId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          estimatedEnergyWh: estWh
        },
        `web_bk_${bookingTarget.id}_${Date.now()}`
      );
      setBookingTarget(null);
      setBookingFeedback(`Reservation ${res.data.bookingCode} created (${res.data.status}). Go to My Bookings & Sessions to check in and charge.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBookingBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Explore Nearby Chargers"
        subtitle={`${locationLabel} · ${radiusKm} km radius`}
        action={<RefreshButton onClick={() => void loadChargers()} loading={loading} />}
      />

      {bookingFeedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
          {bookingFeedback}
        </div>
      )}

      {/* Search & Filters */}
      <div className="rounded-xl border border-[#E2E8E4] bg-white p-4 space-y-3">
        <form onSubmit={searchPlace} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={placeInput}
              onChange={(e) => setPlaceInput(e.target.value)}
              placeholder="Search any city, area, or street (OpenStreetMap)..."
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#DCE3DF] text-xs"
            />
          </div>
          <button type="submit" className="px-3.5 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white">
            Locate Area
          </button>
          <button type="button" onClick={detectGps} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE3DF] text-xs font-medium text-slate-700 hover:bg-slate-50">
            <LocateFixed className="h-3.5 w-3.5 text-[#0F766E]" /> Use GPS
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={stationType} onChange={(e) => setStationType(e.target.value)} className="rounded-lg border border-[#DCE3DF] px-2.5 py-1.5 bg-white">
            <option value="">All Station Types</option>
            <option value="RESIDENTIAL">Home (Residential)</option>
            <option value="COMMERCIAL">Commercial Hubs</option>
          </select>
          <select value={connectorType} onChange={(e) => setConnectorType(e.target.value)} className="rounded-lg border border-[#DCE3DF] px-2.5 py-1.5 bg-white">
            <option value="">All Connectors</option>
            {CONNECTORS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} className="rounded-lg border border-[#DCE3DF] px-2.5 py-1.5 bg-white">
            {[10, 25, 50, 100].map((km) => <option key={km} value={km}>Within {km} km</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 text-slate-700 px-2">
            <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} />
            Available only
          </label>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadChargers()} />}

      <div className="rounded-xl border border-[#E2E8E4] bg-white p-3">
        <OpenStreetMapView
          heightClass="h-80"
          center={coords ? [coords.lat, coords.lng] : undefined}
          zoom={coords ? 12 : 5}
          stations={chargers.map((c) => ({
            id: c.id,
            name: c.name,
            stationType: c.stationType,
            latitude: c.latitude,
            longitude: c.longitude,
            subtitle: `${c.maxPowerKw} kW · ${formatInr(c.pricing?.pricePerKwhPaise ?? 0)}/kWh`
          }))}
        />
      </div>

      {!coords ? (
        <EmptyState
          title="Set your location to discover chargers"
          description="Allow browser GPS or search any city above to see approved residential and commercial chargers nearby."
        />
      ) : loading ? (
        <LoadingState label="Searching nearby chargers..." />
      ) : !chargers.length ? (
        <EmptyState
          title="No verified chargers found nearby"
          description="Try widening the search radius or clearing connector filters."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {chargers.map((c) => (
            <div key={c.id} className="rounded-xl border border-[#E2E8E4] bg-white p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <MapPin className="h-3 w-3" /> {c.stationName} · {(c.distanceMeters / 1000).toFixed(1)} km away
                    </div>
                  </div>
                  <StatusBadge status={c.operationalStatus} />
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                  <span>{c.stationType} · {c.currentType} · {c.maxPowerKw} kW</span>
                  <span className="font-semibold text-[#0F766E] tabular-nums">
                    {formatInr(c.pricing?.pricePerKwhPaise ?? 0)}/kWh
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBookingTarget(c)}
                className="mt-4 w-full py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white"
              >
                Reserve Slot
              </button>
            </div>
          ))}
        </div>
      )}

      {bookingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-sm rounded-xl bg-white border border-[#E2E8E4] p-5 shadow-lg space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Reserve {bookingTarget.name}</h3>
              <p className="text-xs text-slate-500 mt-1">
                {bookingTarget.maxPowerKw} kW · {formatInr(bookingTarget.pricing?.pricePerKwhPaise ?? 0)}/kWh
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Slot Duration</label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => setSlotHours(hrs)}
                    className={`py-2 rounded-lg border text-xs font-semibold ${
                      slotHours === hrs
                        ? 'border-[#0F766E] bg-[#E6F4F1] text-[#0F766E]'
                        : 'border-[#DCE3DF] text-slate-700'
                    }`}
                  >
                    {hrs} hour{hrs > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBookingTarget(null)} className="px-3.5 py-2 rounded-lg border border-[#DCE3DF] text-xs font-medium">
                Cancel
              </button>
              <button type="button" disabled={bookingBusy} onClick={() => void confirmReservation()} className="px-4 py-2 rounded-lg bg-[#0F766E] text-xs font-semibold text-white">
                {bookingBusy ? 'Reserving...' : 'Confirm Booking'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function DriverBookingsPage() {
  const [bookings, setBookings] = useState<BookingDTO[]>([]);
  const [tab, setTab] = useState<'ALL' | 'ACTIVE' | 'COMPLETED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingDTO | null>(null);
  const [reviewTarget, setReviewTarget] = useState<BookingDTO | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listMyBookings('driver');
      setBookings(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useAutoRefresh(load);

  const runAction = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const payBooking = async (b: BookingDTO) => {
    if (!b.session) return;
    await runAction(b.id, async () => {
      const order = await adminApi.createPaymentOrder(
        { bookingId: b.id, sessionId: b.session!.id },
        `web_pay_${b.session!.id}`
      );
      const oid = order.data.razorpayOrder.id;
      await adminApi.verifyPayment({
        bookingId: b.id,
        razorpayOrderId: oid,
        razorpayPaymentId: `pay_sim_${Date.now()}`,
        razorpaySignature: `sim_sig_${oid}`,
        simulate: true
      });
    });
  };

  const submitReview = async () => {
    if (!reviewTarget) return;
    await runAction(reviewTarget.id, () =>
      adminApi.request('/marketplace/reviews', {
        method: 'POST',
        body: JSON.stringify({ bookingId: reviewTarget.id, rating, comment: comment.trim() || undefined })
      })
    );
    setReviewTarget(null);
    setComment('');
  };

  const filtered = bookings.filter((b) => {
    if (tab === 'ACTIVE') return ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHARGING'].includes(b.status);
    if (tab === 'COMPLETED') return b.status === 'COMPLETED';
    return true;
  });

  if (loading) return <LoadingState label="Loading your bookings & sessions..." />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="My Bookings & Charging Sessions"
        subtitle="Check in, monitor simulated meter readings, pay invoices, and review hosts"
        action={<RefreshButton onClick={() => void load()} loading={loading} />}
      />

      <div className="inline-flex rounded-lg border border-[#DCE3DF] bg-white p-0.5">
        {(['ALL', 'ACTIVE', 'COMPLETED'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1 rounded-md text-xs font-medium ${tab === t ? 'bg-[#0F766E] text-white' : 'text-slate-600'}`}
          >
            {t}
          </button>
        ))}
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {!filtered.length ? (
        <EmptyState title="No bookings yet" description="Use Explore Nearby Chargers to reserve your first charging slot." />
      ) : (
        <div className="space-y-3">
          {filtered.map((b) => (
            <div key={b.id} className="rounded-xl border border-[#E2E8E4] bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-semibold text-[#0F766E]">{b.bookingCode}</span>
                  <div className="font-semibold text-slate-900 mt-0.5">{b.charger?.name ?? 'EV Charger'}</div>
                  <div className="text-xs text-slate-500">
                    {new Date(b.startTime).toLocaleString()} · Est. {formatInr(b.estimatedAmountPaise)}
                  </div>
                </div>
                <StatusBadge status={b.status} />
              </div>

              {b.authorizedAddress && (
                <div className="rounded-lg bg-[#E6F4F1] border border-[#DCE3DF] p-3 text-xs">
                  <div className="font-semibold text-[#0F766E]">Unlocked Address & Check-in Token</div>
                  <div className="text-slate-800 mt-0.5">{b.authorizedAddress.addressLine1}, {b.authorizedAddress.city}</div>
                  {b.qrCheckInToken && <div className="font-mono text-slate-700 mt-1">Token: {b.qrCheckInToken}</div>}
                </div>
              )}

              {b.session && (
                <div className="rounded-lg bg-slate-50 border border-[#E2E8E4] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-800">
                      {(b.session.energyConsumedWh / 1000).toFixed(2)} kWh
                    </span>{' '}
                    · Total: <span className="font-semibold text-[#0F766E]">{formatInr(b.session.totalBillPaise)}</span>
                    {' · '}{b.session.isSimulated ? 'Simulated Meter' : 'Hardware'} ({b.session.status})
                  </div>
                  {b.payment?.status === 'CAPTURED' && <StatusBadge status="CAPTURED" />}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {b.status === 'CONFIRMED' && b.qrCheckInToken && (
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => void runAction(b.id, () => adminApi.checkInBooking(b.id, b.qrCheckInToken!))}
                    className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-xs font-semibold text-white"
                  >
                    Check In
                  </button>
                )}

                {(b.status === 'CONFIRMED' || b.status === 'CHECKED_IN') && !b.session && (
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => void runAction(b.id, () => adminApi.startSession({ bookingId: b.id, mode: 'SIMULATION' }))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-700 text-xs font-semibold text-white"
                  >
                    <Zap className="h-3.5 w-3.5" /> Start Charging
                  </button>
                )}

                {b.session?.status === 'ACTIVE' && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => void runAction(b.id, () => adminApi.simulateTick(b.session!.id, { energyDeltaWh: 2500, powerWatts: 7400 }))}
                      className="px-3 py-1.5 rounded-lg border border-[#DCE3DF] text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Simulate +2.5 kWh
                    </button>
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => void runAction(b.id, () => adminApi.stopSession(b.session!.id))}
                      className="px-3 py-1.5 rounded-lg bg-red-600 text-xs font-semibold text-white"
                    >
                      Stop & Finalize Bill
                    </button>
                  </>
                )}

                {b.session?.status === 'COMPLETED' && b.payment?.status !== 'CAPTURED' && (
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => void payBooking(b)}
                    className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-xs font-semibold text-white"
                  >
                    Pay {formatInr(b.session.totalBillPaise)} (Razorpay Sandbox)
                  </button>
                )}

                {b.status === 'COMPLETED' && (
                  <button
                    type="button"
                    onClick={() => { setReviewTarget(b); setRating(5); }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DCE3DF] text-xs font-medium text-slate-700"
                  >
                    <Star className="h-3.5 w-3.5" /> Rate Charger
                  </button>
                )}

                {['PENDING', 'CONFIRMED'].includes(b.status) && (
                  <button
                    type="button"
                    onClick={() => setCancelTarget(b)}
                    className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel reservation?"
        description={`Cancel booking ${cancelTarget?.bookingCode}?`}
        confirmLabel="Cancel Booking"
        destructive
        busy={busyId === cancelTarget?.id}
        onCancel={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          await runAction(cancelTarget.id, () => adminApi.cancelBooking(cancelTarget.id, 'Cancelled by driver'));
          setCancelTarget(null);
        }}
      />

      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-sm rounded-xl bg-white border border-[#E2E8E4] p-5 shadow-lg space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Rate {reviewTarget.charger?.name}</h3>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((s) => (
                <button key={s} type="button" onClick={() => setRating(s)} className="p-1">
                  <Star className={`h-5 w-5 ${s <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                </button>
              ))}
            </div>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Write a review..."
              className="w-full rounded-lg border border-[#DCE3DF] p-2.5 text-xs min-h-[72px]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="px-3 py-1.5 rounded-lg border border-[#DCE3DF] text-xs">Cancel</button>
              <button type="button" onClick={() => void submitReview()} className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-xs font-semibold text-white">Submit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function DriverVehiclesPage() {
  const [vehicles, setVehicles] = useState<VehicleDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [regNo, setRegNo] = useState('');
  const [connectorType, setConnectorType] = useState<ConnectorType>('CCS2');
  const [batteryKwh, setBatteryKwh] = useState('');
  const [soc, setSoc] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VehicleDTO | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listVehicles();
      setVehicles(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useAutoRefresh(load);

  const addVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await adminApi.createVehicle({
        make: make.trim(),
        model: model.trim(),
        year: new Date().getFullYear(),
        registrationNumber: regNo.trim().toUpperCase(),
        connectorType,
        batteryCapacityKwh: Number(batteryKwh) || 40,
        currentSocPercent: soc ? Number(soc) : undefined,
        maxChargingPowerKw: connectorType === 'CCS2' ? 50 : 7.4,
        isDefault: true
      });
      setMake('');
      setModel('');
      setRegNo('');
      setBatteryKwh('');
      setSoc('');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading your EV garage..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My EV Vehicles"
        subtitle="Manage registered vehicles and connector compatibility"
        action={<RefreshButton onClick={() => void load()} loading={loading} />}
      />

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      <form onSubmit={addVehicle} className="rounded-xl border border-[#E2E8E4] bg-white p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Register Vehicle</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input required value={make} onChange={(e) => setMake(e.target.value)} placeholder="Make (e.g. Tata)" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          <input required value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model (e.g. Nexon EV)" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          <input required value={regNo} onChange={(e) => setRegNo(e.target.value)} placeholder="Registration No." className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs uppercase" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select value={connectorType} onChange={(e) => setConnectorType(e.target.value as ConnectorType)} className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs bg-white">
            {CONNECTORS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input required type="number" step="0.1" value={batteryKwh} onChange={(e) => setBatteryKwh(e.target.value)} placeholder="Battery Capacity (kWh)" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          <input type="number" value={soc} onChange={(e) => setSoc(e.target.value)} placeholder="Current SoC % (Optional)" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
        </div>
        <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white">
          {saving ? 'Saving...' : 'Save Vehicle'}
        </button>
      </form>

      {!vehicles.length ? (
        <EmptyState title="No vehicles registered" description="Add your electric vehicle above to filter compatible chargers." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {vehicles.map((v) => (
            <div key={v.id} className="rounded-xl border border-[#E2E8E4] bg-white p-4 flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-900">{v.make} {v.model} ({v.registrationNumber})</div>
                <div className="text-xs text-slate-500 mt-1">
                  {v.connectorType} · {v.batteryCapacityKwh} kWh{v.currentSocPercent != null ? ` · SoC ${v.currentSocPercent}%` : ''}
                </div>
              </div>
              <button type="button" onClick={() => setDeleteTarget(v)} className="p-2 rounded-lg text-red-600 hover:bg-red-50">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove vehicle?"
        description={`Remove ${deleteTarget?.make} ${deleteTarget?.model} from your profile?`}
        confirmLabel="Remove"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await adminApi.request(`/drivers/vehicles/${deleteTarget.id}`, { method: 'DELETE' });
          setDeleteTarget(null);
          await load();
        }}
      />
    </div>
  );
}
