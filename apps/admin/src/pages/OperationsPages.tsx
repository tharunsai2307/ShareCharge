import { useEffect, useMemo, useState } from 'react';
import { adminApi } from '../lib/api';
import { getClientCacheStats } from '../lib/clientCache';
import { firebaseConfig } from '../lib/firebase';
import { useAutoRefresh } from '../lib/useAutoRefresh';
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

export function DisputesPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmResolveId, setConfirmResolveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminSection('disputes');
      setItems(res.data as any[]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoRefresh(load);

  const resolveDispute = async () => {
    if (!confirmResolveId) return;
    setBusy(true);
    try {
      await adminApi.request(`/admin/disputes/${confirmResolveId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED', resolution: 'Resolved by ChargeShare support team' })
      });
      setConfirmResolveId(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div>
      <PageHeader
        title="Disputes & Complaints"
        subtitle="Investigate billing, charger fault, or station access issues"
        action={<RefreshButton onClick={load} loading={loading} />}
      />
      {!items.length ? (
        <EmptyState title="No active disputes" description="All driver and host disputes are resolved." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Booking</th>
                <th className="px-4 py-3">Category & Summary</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {items.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-mono text-xs text-slate-800">{d.booking?.bookingCode ?? d.id}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{d.category}</div>
                    <div className="text-xs text-slate-500">{d.description}</div>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {d.status !== 'RESOLVED' && (
                      <button
                        type="button"
                        onClick={() => setConfirmResolveId(d.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-white"
                      >
                        Resolve
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmResolveId)}
        title="Mark dispute as resolved?"
        description="This closes the dispute and records the resolution in the audit trail."
        confirmLabel="Resolve Dispute"
        busy={busy}
        onCancel={() => setConfirmResolveId(null)}
        onConfirm={() => void resolveDispute()}
      />
    </div>
  );
}

export function SupportPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminSection('support-tickets');
      setItems(res.data as any[]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoRefresh(load);

  const updateStatus = async (id: string, status: 'IN_PROGRESS' | 'RESOLVED') => {
    setUpdatingId(id);
    try {
      await adminApi.request(`/admin/support-tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div>
      <PageHeader
        title="Support Queue"
        subtitle="Driver and host support inquiries"
        action={<RefreshButton onClick={load} loading={loading} />}
      />
      {!items.length ? (
        <EmptyState title="Support queue clear" description="New support tickets will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Reporter</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {items.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{t.subject}</div>
                    <div className="text-xs text-slate-500">{t.description}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{t.creator?.fullName ?? 'User'}</td>
                  <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {t.status === 'OPEN' && (
                      <button
                        type="button"
                        disabled={updatingId === t.id}
                        onClick={() => void updateStatus(t.id, 'IN_PROGRESS')}
                        className="px-2.5 py-1 rounded-lg border border-[#DCE3DF] text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Start
                      </button>
                    )}
                    {t.status !== 'RESOLVED' && (
                      <button
                        type="button"
                        disabled={updatingId === t.id}
                        onClick={() => void updateStatus(t.id, 'RESOLVED')}
                        className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-xs font-medium text-white hover:bg-[#115E59]"
                      >
                        Resolve
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AuditLogsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = () => {
    setLoading(true);
    adminApi
      .getAdminSection('audit-logs')
      .then((res) => setItems(res.data as any[]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useAutoRefresh(load);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter(
        (l) =>
          !q ||
          String(l.action ?? '').toLowerCase().includes(q) ||
          String(l.actor?.email ?? '').toLowerCase().includes(q)
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [items, search]);

  if (loading) return <LoadingState />;

  return (
    <div>
      <PageHeader title="Audit Trail" subtitle="Chronological administrative, verification, and auth events" />
      <DataToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Filter by action or actor email..."
        onRefresh={load}
        loading={loading}
      />
      {!filtered.length ? (
        <EmptyState title="No audit events" description="System and administrative actions will be logged here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Resource</th>
                <th className="px-4 py-3">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 tabular-nums text-slate-500">{new Date(log.createdAt).toLocaleString()}</td>
                  <td className="px-4 py-2.5 font-mono font-medium text-[#0F766E]">{log.action}</td>
                  <td className="px-4 py-2.5 text-slate-700">{log.resourceType} {log.resourceId ?? ''}</td>
                  <td className="px-4 py-2.5 text-slate-600">{log.actor?.email ?? 'SYSTEM'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function IotDevicesPage() {
  const [data, setData] = useState<{ chargers: any[]; recentEvents: any[] } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    adminApi
      .getAdminSection('iot-devices')
      .then((res) => setData(res.data as { chargers: any[]; recentEvents: any[] }))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useAutoRefresh(load);

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="IoT & OCPP 1.6J Monitoring"
        subtitle="Charge point heartbeats, connector states, and telemetry events"
        action={<RefreshButton onClick={load} loading={loading} />}
      />

      {!data?.chargers.length ? (
        <EmptyState title="No connected charge points" description="Registered OCPP chargers and simulators will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">OCPP Identity</th>
                <th className="px-4 py-3">Charger</th>
                <th className="px-4 py-3">Telemetry Mode</th>
                <th className="px-4 py-3">Last Heartbeat</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {data.chargers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono text-xs text-slate-800">{c.ocppIdentity ?? c.id}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">{c.name} · {c.station?.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{c.isSimulatedHardware ? 'Simulator' : 'Hardware'}</td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-500">
                    {c.lastHeartbeatAt ? new Date(c.lastHeartbeatAt).toLocaleString() : 'Never'}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={c.operationalStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent OCPP Device Events</h2>
        {!data?.recentEvents.length ? (
          <EmptyState title="No OCPP events yet" description="Start the IoT Gateway and Simulator to stream OCPP frames." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-[#E2E8E4]">
                {data.recentEvents.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 font-mono font-medium text-[#0F766E]">{e.ocppAction}</td>
                    <td className="px-4 py-2.5 text-slate-700">{e.charger?.ocppIdentity}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">{new Date(e.createdAt).toLocaleTimeString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function SystemHealthPage() {
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAdminSection('system-health').catch(() => null);
      if (res) setHealth(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoRefresh(load);

  if (loading) return <LoadingState />;

  const clientStats = getClientCacheStats();

  const services = [
    { name: 'Backend API Server', status: health?.backend?.status ?? 'OFFLINE', detail: `Uptime ${health?.backend?.uptimeSeconds ?? 0}s` },
    { name: 'Primary Database', status: health?.database?.status ?? 'UNKNOWN', detail: health?.database?.projectId ? `Firebase RTDB (${firebaseConfig.projectId})` : 'PostgreSQL + PostGIS' },
    { name: 'Redis & Cache Layer', status: health?.redis?.status ?? 'FALLBACK', detail: `Cache ${health?.cache?.backend ?? 'CLIENT_TTL'} · Hits: ${clientStats.hits} (${Math.round(clientStats.hitRate * 100)}%)` },
    { name: 'Rate Limiter', status: 'ACTIVE', detail: `${health?.rateLimiter?.store ?? 'CLIENT_SLIDING_WINDOW'} · Blocked: ${(health?.rateLimiter?.blockedRequests ?? 0) + clientStats.rateLimitedRequests}` },
    { name: 'Python FastAPI AI Engine', status: health?.aiEngine?.status ?? 'OFFLINE', detail: 'XGBoost & Recommender' }
  ];

  return (
    <div>
      <PageHeader
        title="System Health"
        subtitle="Infrastructure diagnostics across API, database, cache, rate limiter, and AI service"
        action={<RefreshButton onClick={load} loading={loading} />}
      />
      <div className="overflow-hidden rounded-xl border border-[#E2E8E4] bg-white divide-y divide-[#E2E8E4]">
        {services.map((s) => (
          <div key={s.name} className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900">{s.name}</div>
              <div className="text-xs text-slate-500 mt-0.5">{s.detail}</div>
            </div>
            <StatusBadge status={s.status} />
          </div>
        ))}
      </div>
    </div>
  );
}
