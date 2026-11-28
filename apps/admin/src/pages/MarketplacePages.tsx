import { useEffect, useMemo, useState } from 'react';
import { Check, MapPin, Plus, X } from 'lucide-react';
import { adminApi, formatInr } from '../lib/api';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import { useAuth } from '../context/AuthContext';
import {
  ConfirmDialog,
  DataToolbar,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  RefreshButton,
  StatusBadge
} from '../components/DataState';

function useAdminResource<T>(sectionPath: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminSection(sectionPath);
      setData(res.data as T);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [sectionPath]);

  useAutoRefresh(load);

  return { data, loading, error, reload: load };
}

export function UsersPage() {
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>('users');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{ id: string; fullName: string; isActive: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter((u) => {
      if (statusFilter === 'ACTIVE' && !u.isActive) return false;
      if (statusFilter === 'SUSPENDED' && u.isActive) return false;
      if (!q) return true;
      return (
        String(u.fullName ?? '').toLowerCase().includes(q) ||
        String(u.email ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  const confirmToggle = async () => {
    if (!confirmTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      await adminApi.request(`/admin/users/${confirmTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !confirmTarget.isActive })
      });
      setConfirmTarget(null);
      await reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div>
      <PageHeader
        title="Users"
        subtitle="Drivers, residential hosts, commercial operators, and staff accounts"
      />
      <DataToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name or email..."
        filters={[
          { label: 'All', value: 'ALL' },
          { label: 'Active', value: 'ACTIVE' },
          { label: 'Suspended', value: 'SUSPENDED' }
        ]}
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        onRefresh={reload}
        loading={loading}
      />

      {actionError && <div className="mb-4"><ErrorState message={actionError} /></div>}

      {!filtered.length ? (
        <EmptyState title="No matching users" description="Users matching your filters will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Roles</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Status</th>
                {isAdmin && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{u.fullName}</div>
                    <div className="text-xs text-slate-500">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {(Array.isArray(u.roles) ? u.roles : [u.roles]).filter(Boolean).join(', ')}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{u.activeMode}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={u.isActive ? 'ACTIVE' : 'SUSPENDED'} />
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmTarget({ id: u.id, fullName: u.fullName, isActive: Boolean(u.isActive) })
                        }
                        className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] bg-white hover:bg-slate-50 text-slate-700"
                      >
                        {u.isActive ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmTarget?.isActive ? 'Suspend user account?' : 'Activate user account?'}
        description={
          confirmTarget?.isActive
            ? `${confirmTarget?.fullName} will be blocked from signing in or initiating sessions.`
            : `${confirmTarget?.fullName} will regain access to ChargeShare.`
        }
        confirmLabel={confirmTarget?.isActive ? 'Suspend User' : 'Activate User'}
        destructive={Boolean(confirmTarget?.isActive)}
        busy={busy}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => void confirmToggle()}
      />
    </div>
  );
}

export function OrganizationsPage() {
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>('organizations');
  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader
        title="Commercial Operators"
        subtitle="Charging point operator (CPO) organizations and fleet partners"
        action={<RefreshButton onClick={reload} loading={loading} />}
      />
      {!data?.length ? (
        <EmptyState title="No organizations registered" description="Commercial operators will appear here once onboarded." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Organization</th>
                <th className="px-4 py-3">GSTIN</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Stations</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {data.map((org) => (
                <tr key={org.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{org.name}</div>
                    <div className="text-xs text-slate-500">{org.legalName}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{org.gstNumber ?? 'N/A'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{org.contactEmail} · {org.contactPhone}</td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-700">{org._count?.stations ?? 0}</td>
                  <td className="px-4 py-3"><StatusBadge status={org.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ResidentialVerificationPage() {
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>(
    'chargers?stationType=RESIDENTIAL'
  );
  const [filter, setFilter] = useState('ALL');
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    name: string;
    status: 'APPROVED' | 'REJECTED';
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    return (data ?? []).filter((c) => filter === 'ALL' || c.verificationStatus === filter);
  }, [data, filter]);

  const executeVerify = async () => {
    if (!pendingAction) return;
    setBusy(true);
    setActionError(null);
    try {
      await adminApi.verifyCharger(pendingAction.id, {
        status: pendingAction.status,
        notes: `${pendingAction.status} via ChargeShare Verification Console`
      });
      setPendingAction(null);
      await reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div>
      <PageHeader
        title="Residential Charger Verification"
        subtitle="Review home charger specs and approve verified hosts onto the public map"
      />
      <DataToolbar
        filters={[
          { label: 'All', value: 'ALL' },
          { label: 'Pending', value: 'PENDING' },
          { label: 'Approved', value: 'APPROVED' },
          { label: 'Rejected', value: 'REJECTED' }
        ]}
        activeFilter={filter}
        onFilterChange={setFilter}
        onRefresh={reload}
        loading={loading}
      />

      {actionError && <div className="mb-4"><ErrorState message={actionError} /></div>}

      {!filtered.length ? (
        <EmptyState title="No residential chargers" description="No home chargers match the selected verification status." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Charger & Site</th>
                <th className="px-4 py-3">Host</th>
                <th className="px-4 py-3">Spec & Tariff</th>
                <th className="px-4 py-3">Status</th>
                {isAdmin && <th className="px-4 py-3 text-right">Decision</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">{c.station?.name} ({c.station?.city})</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {c.station?.hostProfile?.user?.fullName ?? 'Host'}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-700">
                    {c.currentType} · {c.maxPowerKw} kW · {formatInr(c.pricing?.pricePerKwhPaise ?? 0)}/kWh
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={c.verificationStatus} /></td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setPendingAction({ id: c.id, name: c.name, status: 'APPROVED' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-white"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingAction({ id: c.id, name: c.name, status: 'REJECTED' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-medium text-red-700"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.status === 'APPROVED' ? 'Approve home charger?' : 'Reject home charger?'}
        description={
          pendingAction?.status === 'APPROVED'
            ? `"${pendingAction?.name}" will become discoverable to EV drivers on the map.`
            : `"${pendingAction?.name}" will be rejected and hidden from driver discovery.`
        }
        confirmLabel={pendingAction?.status === 'APPROVED' ? 'Approve Charger' : 'Reject Charger'}
        destructive={pendingAction?.status === 'REJECTED'}
        busy={busy}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void executeVerify()}
      />
    </div>
  );
}

export function CommercialStationsPage() {
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>('stations?stationType=COMMERCIAL');
  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader
        title="Commercial Stations"
        subtitle="Public fast-charging plazas operated by commercial hosts"
        action={<RefreshButton onClick={reload} loading={loading} />}
      />
      {!data?.length ? (
        <EmptyState title="No commercial stations" description="Commercial charging sites will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Station</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Operator</th>
                <th className="px-4 py-3">Chargers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {data.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{s.addressLine1}, {s.city}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">{s.organization?.name ?? s.hostProfile?.displayName}</td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-700">{s.chargers?.length ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ChargersPage() {
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>('chargers');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [stationType, setStationType] = useState<'RESIDENTIAL' | 'COMMERCIAL'>('COMMERCIAL');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [powerKw, setPowerKw] = useState('22');
  const [priceInr, setPriceInr] = useState('18');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lookupAddress = async () => {
    const q = [addressLine1, city].filter(Boolean).join(', ');
    if (q.trim().length < 2) {
      setLookupMsg('Enter an address or city to locate on OpenStreetMap.');
      return;
    }
    setLookupMsg('Looking up coordinates...');
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      );
      const rows = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
      if (!rows.length) {
        setLookupMsg('Location not found. Try a clearer city or area name.');
        return;
      }
      setLat(Number(rows[0].lat).toFixed(6));
      setLng(Number(rows[0].lon).toFixed(6));
      setLookupMsg(`Located: ${rows[0].display_name.split(',').slice(0, 3).join(',')}`);
    } catch {
      setLookupMsg('Unable to reach OpenStreetMap geocoder.');
    }
  };

  const handleAddStation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lat || !lng) {
      setLookupMsg('Find coordinates first so the charger appears accurately on the map.');
      return;
    }
    setSaving(true);
    try {
      await adminApi.request('/admin/stations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          stationType,
          addressLine1,
          city,
          latitude: Number(lat),
          longitude: Number(lng),
          maxPowerKw: Number(powerKw) || 22,
          priceInr: Number(priceInr) || 18,
          currentType: stationType === 'COMMERCIAL' ? 'DC' : 'AC',
          connectorType: stationType === 'COMMERCIAL' ? 'CCS2' : 'TYPE_2'
        })
      });
      setAddOpen(false);
      setName('');
      setAddressLine1('');
      setCity('');
      setLat('');
      setLng('');
      setLookupMsg(null);
      await reload();
    } catch (err) {
      setLookupMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter((c) => {
      if (typeFilter !== 'ALL' && (c.station?.stationType ?? c.stationType) !== typeFilter) return false;
      if (!q) return true;
      return (
        String(c.name ?? '').toLowerCase().includes(q) ||
        String(c.station?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, search, typeFilter]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div>
      <PageHeader
        title="All Chargers"
        subtitle="Unified inventory of residential and commercial EVSE hardware"
        action={
          isAdmin ? (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add Station
            </button>
          ) : undefined
        }
      />

      {addOpen && (
        <form onSubmit={handleAddStation} className="mb-6 rounded-xl border border-[#E2E8E4] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Register Charging Station on Map</h2>
            <button type="button" onClick={() => setAddOpen(false)} className="text-xs text-slate-500 hover:text-slate-800">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Station Name" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <select value={stationType} onChange={(e) => setStationType(e.target.value as 'RESIDENTIAL' | 'COMMERCIAL')} className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs bg-white">
              <option value="COMMERCIAL">Commercial Hub</option>
              <option value="RESIDENTIAL">Residential Host</option>
            </select>
            <input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="City (e.g. Hyderabad, Mumbai)" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="Street Address / Area" className="sm:col-span-2 rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <button type="button" onClick={() => void lookupAddress()} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE3DF] bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800">
              <MapPin className="h-3.5 w-3.5 text-[#0F766E]" /> Locate on OpenStreetMap
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <input required value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Latitude" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input required value={lng} onChange={(e) => setLng(e.target.value)} placeholder="Longitude" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input required type="number" step="0.1" value={powerKw} onChange={(e) => setPowerKw(e.target.value)} placeholder="Power kW" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
            <input required type="number" step="0.5" value={priceInr} onChange={(e) => setPriceInr(e.target.value)} placeholder="₹ / kWh" className="rounded-lg border border-[#DCE3DF] px-3 py-2 text-xs" />
          </div>
          {lookupMsg && <div className="text-xs text-[#0F766E]">{lookupMsg}</div>}
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white disabled:opacity-60">
            {saving ? 'Saving Station...' : 'Save & Publish to Map'}
          </button>
        </form>
      )}
      <DataToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search charger or station..."
        filters={[
          { label: 'All', value: 'ALL' },
          { label: 'Residential', value: 'RESIDENTIAL' },
          { label: 'Commercial', value: 'COMMERCIAL' }
        ]}
        activeFilter={typeFilter}
        onFilterChange={setTypeFilter}
        onRefresh={reload}
        loading={loading}
      />
      {!filtered.length ? (
        <EmptyState title="No chargers found" description="No EVSE units matched your filters." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Charger</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Output</th>
                <th className="px-4 py-3">Tariff</th>
                <th className="px-4 py-3">Operational</th>
                <th className="px-4 py-3">Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">{c.station?.name}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{c.station?.stationType} · {c.currentType}</td>
                  <td className="px-4 py-3 tabular-nums text-slate-800">{c.maxPowerKw} kW</td>
                  <td className="px-4 py-3 tabular-nums text-slate-800">{formatInr(c.pricing?.pricePerKwhPaise ?? 0)}/kWh</td>
                  <td className="px-4 py-3"><StatusBadge status={c.operationalStatus} /></td>
                  <td className="px-4 py-3"><StatusBadge status={c.verificationStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function BookingsPage() {
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>('bookings');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(b.bookingCode ?? '').toLowerCase().includes(q) ||
        String(b.driver?.fullName ?? '').toLowerCase().includes(q) ||
        String(b.charger?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div>
      <PageHeader title="Bookings" subtitle="Reservation lifecycle tracking across all stations" />
      <DataToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search booking code, driver, charger..."
        filters={[
          { label: 'All', value: 'ALL' },
          { label: 'Pending', value: 'PENDING' },
          { label: 'Charging', value: 'CHARGING' },
          { label: 'Completed', value: 'COMPLETED' }
        ]}
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        onRefresh={reload}
        loading={loading}
      />
      {!filtered.length ? (
        <EmptyState title="No bookings found" description="Driver reservations will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Booking Code</th>
                <th className="px-4 py-3">Driver</th>
                <th className="px-4 py-3">Charger</th>
                <th className="px-4 py-3">Slot Start</th>
                <th className="px-4 py-3">Est. Total</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0F766E]">{b.bookingCode}</td>
                  <td className="px-4 py-3 text-slate-900">{b.driver?.fullName}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{b.charger?.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">
                    {new Date(b.startTime).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-900">{formatInr(b.estimatedAmountPaise)}</td>
                  <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SessionsPage() {
  const { data, loading, error, reload } = useAdminResource<Array<Record<string, any>>>('sessions');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = useMemo(
    () => (data ?? []).filter((s) => statusFilter === 'ALL' || s.status === statusFilter),
    [data, statusFilter]
  );

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div>
      <PageHeader title="Charging Sessions" subtitle="Live energy metering, power draw, and telemetry origin" />
      <DataToolbar
        filters={[
          { label: 'All', value: 'ALL' },
          { label: 'Active', value: 'ACTIVE' },
          { label: 'Completed', value: 'COMPLETED' }
        ]}
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        onRefresh={reload}
        loading={loading}
      />
      {!filtered.length ? (
        <EmptyState title="No charging sessions yet" description="Active and completed charging sessions appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Booking</th>
                <th className="px-4 py-3">Charger</th>
                <th className="px-4 py-3">Telemetry Source</th>
                <th className="px-4 py-3">Energy</th>
                <th className="px-4 py-3">Power</th>
                <th className="px-4 py-3">Total Bill</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">{s.booking?.bookingCode}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">{s.charger?.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {s.isSimulated ? 'Simulated Meter' : 'OCPP Hardware'}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-900">{(s.energyConsumedWh / 1000).toFixed(2)} kWh</td>
                  <td className="px-4 py-3 tabular-nums text-slate-700">{(s.currentPowerWatts / 1000).toFixed(1)} kW</td>
                  <td className="px-4 py-3 tabular-nums font-medium text-slate-900">{formatInr(s.totalBillPaise)}</td>
                  <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
