import React, { useCallback, useEffect, useState } from 'react';
import { LocateFixed, MapPin, Plus, TrendingUp } from 'lucide-react';
import type { BookingDTO, ConnectorType } from '@chargeshare/shared-types';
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

const CONNECTORS: ConnectorType[] = ['TYPE_2', 'CCS2', 'BHARAT_AC001', 'BHARAT_DC001'];

export function OwnerStationsPage() {
  const [stations, setStations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [stationType, setStationType] = useState<'RESIDENTIAL' | 'COMMERCIAL'>('RESIDENTIAL');
  const [stationName, setStationName] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [chargerName, setChargerName] = useState('');
  const [currentType, setCurrentType] = useState<'AC' | 'DC'>('AC');
  const [connectorType, setConnectorType] = useState<ConnectorType>('TYPE_2');
  const [powerKw, setPowerKw] = useState('7.4');
  const [priceInr, setPriceInr] = useState('15');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listHostStations();
      setStations((res.data as any[]) ?? []);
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

  const useGps = () => {
    if (!navigator.geolocation) {
      setGeoMsg('Browser geolocation is unavailable.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setGeoMsg('Captured current GPS coordinates.');
      },
      () => setGeoMsg('Permission denied. Use Locate on OpenStreetMap instead.')
    );
  };

  const locateAddress = async () => {
    const q = [addressLine1, city, stateName, postalCode].filter(Boolean).join(', ');
    if (q.trim().length < 3) {
      setGeoMsg('Enter street address or city first.');
      return;
    }
    setGeoMsg('Searching OpenStreetMap...');
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      );
      const rows = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
      if (!rows.length) {
        setGeoMsg('Address not found on OpenStreetMap.');
        return;
      }
      setLat(Number(rows[0].lat).toFixed(6));
      setLng(Number(rows[0].lon).toFixed(6));
      setGeoMsg(`Located: ${rows[0].display_name.split(',').slice(0, 3).join(',')}`);
    } catch {
      setGeoMsg('Unable to reach OpenStreetMap.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lat || !lng) {
      setGeoMsg('Capture GPS or locate address on OpenStreetMap first.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const stRes = await adminApi.createStation({
        name: stationName.trim(),
        stationType,
        addressLine1: addressLine1.trim(),
        city: city.trim(),
        state: stateName.trim() || 'India',
        postalCode: postalCode.trim() || '560001',
        latitude: Number(lat),
        longitude: Number(lng),
        amenities: []
      });
      const station = stRes.data as { id: string };
      const paise = Math.round((Number(priceInr) || 15) * 100);
      await adminApi.createCharger({
        stationId: station.id,
        name: chargerName.trim() || `${stationName.trim()} Charger`,
        currentType,
        maxPowerKw: Number(powerKw) || 7.4,
        autoAcceptBookings: false,
        isSimulatedHardware: true,
        connectors: [{ connectorNumber: 1, connectorType, currentType, maxPowerKw: Number(powerKw) || 7.4 }],
        pricing: {
          pricePerKwhPaise: paise,
          idleFeePerMinPaise: 200,
          minimumChargePaise: 3000,
          minPriceLimitPaise: Math.max(100, Math.round(paise * 0.8)),
          maxPriceLimitPaise: Math.round(paise * 1.4),
          isDynamicPricingEnabled: true
        }
      });
      setFormOpen(false);
      setStationName('');
      setAddressLine1('');
      setCity('');
      setChargerName('');
      setLat('');
      setLng('');
      setGeoMsg(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggleSunday = async (charger: any) => {
    const cur = (charger.availabilityWindows ?? []).find((w: any) => w.dayOfWeek === 0);
    const nextOpen = cur ? !cur.isAvailable : false;
    const windows = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startMinute: 0,
      endMinute: 1440,
      isAvailable: dayOfWeek === 0 ? nextOpen : true
    }));
    await adminApi.request(`/chargers/${charger.id}/availability`, {
      method: 'PUT',
      body: JSON.stringify({ windows })
    });
    await load();
  };

  const fetchPricing = async (chargerId: string) => {
    const res = await adminApi.getPricingSuggestion(chargerId);
    setAiSuggestion(res.data);
  };

  const decidePricing = async (recommendationId: string, approve: boolean) => {
    await adminApi.request(`/ai/pricing-suggestion/${recommendationId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approve })
    });
    setAiSuggestion(null);
    await load();
  };

  if (loading) return <LoadingState label="Loading your stations & chargers..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Stations & Chargers"
        subtitle="Register charging locations anywhere on OpenStreetMap, configure pricing, and manage availability"
        action={
          <div className="flex items-center gap-2">
            <RefreshButton onClick={() => void load()} loading={loading} />
            <button
              type="button"
              onClick={() => setFormOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Register Station
            </button>
          </div>
        }
      />

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {formOpen && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-[#E2E8E4] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Register New Charging Station</h2>
            <button type="button" onClick={() => setFormOpen(false)} className="text-xs text-slate-500">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={stationType} onChange={(e) => setStationType(e.target.value as 'RESIDENTIAL' | 'COMMERCIAL')} className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs bg-white">
              <option value="RESIDENTIAL">Residential Host</option>
              <option value="COMMERCIAL">Commercial Station</option>
            </select>
            <input required value={stationName} onChange={(e) => setStationName(e.target.value)} placeholder="Station Name" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input required value={chargerName} onChange={(e) => setChargerName(e.target.value)} placeholder="Charger Label (e.g. Bay #1)" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input required value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="Street Address" className="sm:col-span-2 rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input value={stateName} onChange={(e) => setStateName(e.target.value)} placeholder="State" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={useGps} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E6F4F1] text-xs font-semibold text-[#0F766E]">
              <LocateFixed className="h-3.5 w-3.5" /> Use GPS
            </button>
            <button type="button" onClick={() => void locateAddress()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE3DF] text-xs font-medium text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-[#0F766E]" /> Locate on OpenStreetMap
            </button>
            <input required value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Latitude" className="w-32 rounded-lg border border-[#DCE3DF] px-2.5 py-1.5 text-xs" />
            <input required value={lng} onChange={(e) => setLng(e.target.value)} placeholder="Longitude" className="w-32 rounded-lg border border-[#DCE3DF] px-2.5 py-1.5 text-xs" />
            <input value={postalCode} onChange={(e) => setPostalCode(e.target.value)} placeholder="Postal Code" className="w-28 rounded-lg border border-[#DCE3DF] px-2.5 py-1.5 text-xs" />
          </div>
          {geoMsg && <div className="text-xs text-[#0F766E]">{geoMsg}</div>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <select value={currentType} onChange={(e) => setCurrentType(e.target.value as 'AC' | 'DC')} className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs bg-white">
              <option value="AC">AC</option>
              <option value="DC">DC</option>
            </select>
            <select value={connectorType} onChange={(e) => setConnectorType(e.target.value as ConnectorType)} className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs bg-white">
              {CONNECTORS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input required type="number" step="0.1" value={powerKw} onChange={(e) => setPowerKw(e.target.value)} placeholder="Power kW" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input required type="number" step="0.5" value={priceInr} onChange={(e) => setPriceInr(e.target.value)} placeholder="₹ / kWh" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white">
            {saving ? 'Submitting...' : 'Submit for Admin Verification'}
          </button>
        </form>
      )}

      {aiSuggestion && (
        <div className="rounded-xl border border-[#0F766E] bg-[#E6F4F1] p-4 space-y-2">
          <div className="text-xs font-semibold text-[#0F766E]">AI Dynamic Pricing Suggestion</div>
          <div className="text-sm font-semibold text-slate-900">
            {formatInr(aiSuggestion.currentPricePaise)}/kWh → {formatInr(aiSuggestion.suggestedPricePaise)}/kWh ({aiSuggestion.deltaPercent}%)
          </div>
          <ul className="text-xs text-slate-600 list-disc list-inside">
            {(aiSuggestion.reasons ?? []).map((r: string, i: number) => <li key={i}>{r}</li>)}
          </ul>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => void decidePricing(aiSuggestion.recommendationId, true)} className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-xs font-semibold text-white">Apply Tariff</button>
            <button type="button" onClick={() => void decidePricing(aiSuggestion.recommendationId, false)} className="px-3 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-xs">Dismiss</button>
          </div>
        </div>
      )}

      {stations.length > 0 && (
        <div className="rounded-xl border border-[#E2E8E4] bg-white p-3">
          <OpenStreetMapView
            heightClass="h-64"
            stations={stations.map((s) => ({
              id: s.id,
              name: s.name,
              stationType: s.stationType,
              latitude: Number(s.latitude),
              longitude: Number(s.longitude),
              subtitle: s.city
            }))}
          />
        </div>
      )}

      {!stations.length ? (
        <EmptyState
          title="No stations registered yet"
          description="Click Register Station above to publish your residential or commercial EV charger."
        />
      ) : (
        <div className="space-y-4">
          {stations.map((s) => (
            <div key={s.id} className="rounded-xl border border-[#E2E8E4] bg-white p-5 space-y-3">
              <div>
                <div className="font-semibold text-slate-900">{s.name}</div>
                <div className="text-xs text-slate-500">{s.stationType} · {s.addressLine1}, {s.city}</div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(s.chargers ?? []).map((c: any) => {
                  const sunOpen = (c.availabilityWindows ?? []).find((w: any) => w.dayOfWeek === 0)?.isAvailable ?? true;
                  return (
                    <div key={c.id} className="rounded-lg border border-[#E2E8E4] bg-slate-50 p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-sm text-slate-900">{c.name}</span>
                        <StatusBadge status={c.verificationStatus} />
                      </div>
                      <div className="text-xs text-slate-600">
                        {c.currentType} · {c.maxPowerKw} kW · {formatInr(c.pricing?.pricePerKwhPaise ?? 0)}/kWh
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button type="button" onClick={() => void fetchPricing(c.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#E6F4F1] text-xs font-semibold text-[#0F766E]">
                          <TrendingUp className="h-3 w-3" /> AI Pricing
                        </button>
                        <button type="button" onClick={() => void toggleSunday(c)} className="px-2.5 py-1 rounded-md border border-[#DCE3DF] bg-white text-xs text-slate-700">
                          Sundays: {sunOpen ? 'Open' : 'Closed'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function OwnerRequestsPage() {
  const [bookings, setBookings] = useState<BookingDTO[]>([]);
  const [tab, setTab] = useState<'PENDING' | 'ACTIVE' | 'ALL'>('PENDING');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<BookingDTO | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listMyBookings('host');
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

  const respond = async (id: string, action: 'ACCEPT' | 'REJECT') => {
    setBusyId(id);
    setError(null);
    try {
      await adminApi.respondToBooking(id, { action });
      setRejectTarget(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const filtered = bookings.filter((b) => {
    if (tab === 'PENDING') return b.status === 'PENDING';
    if (tab === 'ACTIVE') return ['CONFIRMED', 'CHECKED_IN', 'CHARGING'].includes(b.status);
    return true;
  });

  if (loading) return <LoadingState label="Loading driver booking requests..." />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Driver Booking Requests"
        subtitle="Approve or decline slot reservations and monitor active sessions"
        action={<RefreshButton onClick={() => void load()} loading={loading} />}
      />

      <div className="inline-flex rounded-lg border border-[#DCE3DF] bg-white p-0.5">
        {(['PENDING', 'ACTIVE', 'ALL'] as const).map((t) => (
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
        <EmptyState title="No booking requests" description="Incoming driver reservations for your chargers will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Charger</th>
                <th className="px-4 py-3">Slot Start</th>
                <th className="px-4 py-3">Est. Value</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0F766E]">{b.bookingCode}</td>
                  <td className="px-4 py-3 text-xs text-slate-800">{b.charger?.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">{new Date(b.startTime).toLocaleString()}</td>
                  <td className="px-4 py-3 tabular-nums">{formatInr(b.estimatedAmountPaise)}</td>
                  <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {b.status === 'PENDING' && (
                      <>
                        <button type="button" disabled={busyId === b.id} onClick={() => void respond(b.id, 'ACCEPT')} className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-xs font-semibold text-white">Accept</button>
                        <button type="button" disabled={busyId === b.id} onClick={() => setRejectTarget(b)} className="px-2.5 py-1 rounded-lg border border-red-200 text-xs font-medium text-red-700">Reject</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title="Reject booking request?"
        description={`Decline reservation ${rejectTarget?.bookingCode}?`}
        confirmLabel="Reject Request"
        destructive
        busy={busyId === rejectTarget?.id}
        onCancel={() => setRejectTarget(null)}
        onConfirm={() => rejectTarget && void respond(rejectTarget.id, 'REJECT')}
      />
    </div>
  );
}

export function OwnerEarningsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getHostEarnings();
      setData(res.data);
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

  const requestPayout = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.request('/hosts/payouts/request', { method: 'POST', body: '{}' });
      setConfirmOpen(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading owner earnings..." />;

  const sessions: any[] = data?.recentSessions ?? [];
  const totalKwh = sessions.reduce((acc, s) => acc + Number(s.energyConsumedWh ?? 0), 0) / 1000;
  const canRequest = (data?.pendingPayoutPaise ?? 0) >= 10000;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Owner Earnings & Payouts"
        subtitle="Energy throughput, completed session revenue, and simulated payout requests"
        action={<RefreshButton onClick={() => void load()} loading={loading} />}
      />

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-[#E2E8E4] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8E4]">
        <div className="p-4">
          <div className="text-xs text-slate-500">Lifetime Earnings</div>
          <div className="text-xl font-semibold tabular-nums text-slate-900 mt-1">{formatInr(data?.totalEarningsPaise ?? 0)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Available Balance</div>
          <div className="text-xl font-semibold tabular-nums text-[#0F766E] mt-1">{formatInr(data?.pendingPayoutPaise ?? 0)}</div>
        </div>
        <div className="p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-slate-500">Energy Delivered</div>
            <div className="text-xl font-semibold tabular-nums text-slate-900 mt-1">{totalKwh.toFixed(1)} kWh</div>
          </div>
          <button
            type="button"
            disabled={!canRequest}
            onClick={() => setConfirmOpen(true)}
            className="px-3 py-2 rounded-lg bg-[#0F766E] disabled:opacity-50 text-xs font-semibold text-white"
          >
            Request Payout
          </button>
        </div>
      </div>

      {!sessions.length ? (
        <EmptyState title="No completed session revenue yet" description="Earnings from completed charging sessions appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Energy Delivered</th>
                <th className="px-4 py-3 text-right">Host Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {sessions.map((s, idx) => (
                <tr key={idx}>
                  <td className="px-4 py-3 tabular-nums text-slate-800">{(s.energyConsumedWh / 1000).toFixed(2)} kWh</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-[#0F766E]">{formatInr(s.energyChargePaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Request simulated payout?"
        description={`Create a simulated payout request for ${formatInr(data?.pendingPayoutPaise ?? 0)}?`}
        confirmLabel="Request Payout"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void requestPayout()}
      />
    </div>
  );
}
