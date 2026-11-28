import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { adminApi, formatInr } from '../lib/api';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import { EmptyState, ErrorState, LoadingState, PageHeader, RefreshButton, StatusBadge } from '../components/DataState';
import { OpenStreetMapView } from '../components/OpenStreetMapView';

export function AiDemandPage() {
  const [forecast, setForecast] = useState<{ points: any[]; metrics: Record<string, any> } | null>(null);
  const [models, setModels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [fRes, aRes] = await Promise.all([
        adminApi.getDemandForecast({ horizonHours: 24 }),
        adminApi.getAdminSection('ai-analytics')
      ]);
      setForecast(fRes.data);
      setModels((aRes.data as any).models ?? []);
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

  if (loading) return <LoadingState />;
  if (error || !forecast) return <ErrorState message={error ?? 'Error'} onRetry={load} />;

  const zoneSummary = Object.values(
    forecast.points.reduce((acc: Record<string, any>, p) => {
      if (!acc[p.zoneId]) {
        acc[p.zoneId] = { zoneName: p.zoneName, bookings: 0, energyKwh: 0 };
      }
      acc[p.zoneId].bookings = Number((acc[p.zoneId].bookings + p.predictedBookings).toFixed(1));
      acc[p.zoneId].energyKwh = Number((acc[p.zoneId].energyKwh + p.predictedEnergyKwh).toFixed(1));
      return acc;
    }, {})
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Demand Forecasting"
        subtitle="XGBoost and seasonal baseline zone demand predictions"
        action={<RefreshButton onClick={load} loading={loading} />}
      />

      {forecast.metrics?.xgboostMae !== undefined && (
        <div className="grid grid-cols-2 sm:grid-cols-4 bg-white border border-[#E2E8E4] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8E4]">
          <div className="p-4">
            <div className="text-xs text-slate-500">XGBoost MAE</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 mt-1">{forecast.metrics.xgboostMae}</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">XGBoost RMSE</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 mt-1">{forecast.metrics.xgboostRmse}</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">Baseline MAE</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 mt-1">{forecast.metrics.baselineMae ?? 'N/A'}</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">Training Basis</div>
            <div className="text-xs font-semibold text-amber-800 mt-2">
              {forecast.metrics.isSyntheticBaseline ? 'Synthetic Baseline' : 'Real Telemetry'}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#E2E8E4] bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">24-Hour Predicted Bookings by Zone</h2>
        {!zoneSummary.length ? (
          <EmptyState
            title="No demand forecast data available"
            description="Start the FastAPI AI Engine to compute live XGBoost hourly demand predictions."
          />
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={zoneSummary}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E4" />
                <XAxis dataKey="zoneName" stroke="#64748B" fontSize={12} />
                <YAxis stroke="#64748B" fontSize={12} />
                <Tooltip />
                <Bar dataKey="bookings" fill="#0F766E" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E2E8E4] bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Registered ML Model Versions</h2>
        {!models.length ? (
          <EmptyState
            title="No ML models registered"
            description="Trained model metadata will appear here once the AI Engine connects."
          />
        ) : (
          <div className="divide-y divide-[#E2E8E4]">
            {models.map((m) => (
              <div key={m.id} className="flex items-center justify-between py-3 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{m.modelName}</span>{' '}
                  <span className="text-slate-500">v{m.version} · {m.algorithm}</span>
                </div>
                <StatusBadge status={m.isSynthetic ? 'SYNTHETIC' : 'PRODUCTION'} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PricingAnalyticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    adminApi
      .getAdminSection('ai-analytics')
      .then((res) => setData(res.data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useAutoRefresh(load);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  const recs: any[] = data?.pricingRecommendations ?? [];

  return (
    <div>
      <PageHeader
        title="Dynamic Pricing Analytics"
        subtitle="Explainable tariff suggestions bounded by host price caps and approval status"
        action={<RefreshButton onClick={load} loading={loading} />}
      />
      {!recs.length ? (
        <EmptyState
          title="No pricing recommendations yet"
          description="Suggestions requested by hosts from the mobile app appear here."
        />
      ) : (
        <div className="space-y-3">
          {recs.map((r) => (
            <div key={r.id} className="rounded-xl border border-[#E2E8E4] bg-white p-4">
              <div className="flex items-center justify-between">
                <div className="font-medium text-slate-900">{r.charger?.name ?? r.chargerId}</div>
                <StatusBadge status={r.demandLevel} />
              </div>
              <div className="text-xs text-slate-600 mt-1 tabular-nums">
                Current {formatInr(r.currentPricePaise)}/kWh → Suggested {formatInr(r.suggestedPricePaise)}/kWh
                {' · '}Host Decision: {r.hostApproved === null ? 'Pending' : r.hostApproved ? 'Approved' : 'Declined'}
              </div>
              <ul className="mt-2 list-disc list-inside text-xs text-slate-500">
                {(r.reasons as string[]).map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DemandMapPage() {
  const [points, setPoints] = useState<any[]>([]);
  const [stations, setStations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    Promise.all([
      adminApi.getDemandForecast({ horizonHours: 1 }).catch(() => null),
      adminApi.getAdminSection('stations').catch(() => null)
    ])
      .then(([fRes, sRes]) => {
        setPoints(fRes?.data?.points ?? []);
        setStations((sRes?.data as any[]) ?? []);
      })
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
        title="Network & Demand Map"
        subtitle="OpenStreetMap view of stations, residential privacy radii, and predicted demand zones"
        action={<RefreshButton onClick={load} loading={loading} />}
      />
      <div className="rounded-xl border border-[#E2E8E4] bg-white p-3">
        <OpenStreetMapView
          heightClass="h-[440px]"
          stations={stations.map((s) => ({
            id: s.id,
            name: s.name,
            stationType: s.stationType,
            latitude: Number(s.publicLatitude ?? s.latitude),
            longitude: Number(s.publicLongitude ?? s.longitude),
            subtitle: `${s.city ?? ''} · ${s.chargers?.length ?? 0} charger(s)`
          }))}
          demandZones={points.map((p) => ({
            zoneName: p.zoneName,
            latitude: Number(p.latitude),
            longitude: Number(p.longitude),
            predictedBookings: Number(p.predictedBookings ?? 1)
          }))}
        />
      </div>

      {!stations.length ? (
        <EmptyState
          title="No stations plotted yet"
          description="Registered residential and commercial charging stations appear on the map automatically."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Station</th>
                <th className="px-4 py-3">Public Coordinates</th>
                <th className="px-4 py-3">Type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {stations.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    {Number(s.publicLatitude ?? s.latitude).toFixed(4)}, {Number(s.publicLongitude ?? s.longitude).toFixed(4)}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={s.stationType} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
