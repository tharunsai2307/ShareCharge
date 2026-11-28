import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { adminApi, formatInr } from '../lib/api';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import { EmptyState, ErrorState, LoadingState, PageHeader, RefreshButton } from '../components/DataState';
import { OpenStreetMapView } from '../components/OpenStreetMapView';

interface OverviewStats {
  totalUsers: number;
  totalStations: number;
  residentialChargers: number;
  commercialChargers: number;
  pendingVerifications: number;
  totalBookings: number;
  activeSessions: number;
  totalRevenuePaise: number;
  capturedPaymentsCount: number;
  totalEnergyDeliveredWh: number;
  openDisputes: number;
  openTickets: number;
}

export function OverviewPage() {
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [forecast, setForecast] = useState<Array<{ hour: string; bookings: number }>>([]);
  const [stations, setStations] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, forecastRes, stationsRes] = await Promise.all([
        adminApi.getAdminOverview(),
        adminApi.getDemandForecast({ horizonHours: 12 }).catch(() => null),
        adminApi.getAdminSection('stations').catch(() => null)
      ]);
      setStats(overviewRes.data as unknown as OverviewStats);
      setStations((stationsRes?.data as any[]) ?? []);

      if (forecastRes?.data?.points?.length) {
        const grouped = new Map<number, number>();
        for (const p of forecastRes.data.points) {
          grouped.set(p.hourOfDay, (grouped.get(p.hourOfDay) ?? 0) + p.predictedBookings);
        }
        setForecast(
          Array.from(grouped.entries()).map(([hour, bookings]) => ({
            hour: `${String(hour).padStart(2, '0')}:00`,
            bookings: Number(bookings.toFixed(1))
          }))
        );
      } else {
        setForecast([]);
      }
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
  if (error || !stats) return <ErrorState message={error ?? 'Failed to load'} onRetry={load} />;

  const attentionCount = stats.pendingVerifications + stats.openDisputes + stats.openTickets;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Network Overview"
        subtitle="Live operational status across charging infrastructure, sessions, and settlements"
        action={<RefreshButton onClick={load} loading={loading} />}
      />

      {/* Restrained 4-column summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E2E8E4] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8E4]">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Captured Revenue</div>
          <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
            {formatInr(stats.totalRevenuePaise)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{stats.capturedPaymentsCount} payments</div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Energy Delivered</div>
          <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
            {(stats.totalEnergyDeliveredWh / 1000).toFixed(1)} kWh
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{stats.activeSessions} active sessions</div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Network Infrastructure</div>
          <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
            {stats.residentialChargers + stats.commercialChargers} Chargers
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {stats.residentialChargers} residential · {stats.commercialChargers} commercial · {stats.totalUsers} users
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Pending Review</div>
          <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
            {attentionCount} Items
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {stats.pendingVerifications} verifications · {stats.openDisputes} disputes
          </div>
        </div>
      </div>

      {/* Actionable operations links when queues have items */}
      {attentionCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-amber-900">
            <span className="font-semibold">Action required:</span> {stats.pendingVerifications} charger(s) awaiting verification, {stats.openDisputes} open dispute(s), and {stats.openTickets} support ticket(s).
          </div>
          <div className="flex items-center gap-3">
            {stats.pendingVerifications > 0 && (
              <Link
                to="/verification"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                Review Chargers <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
            {stats.openDisputes > 0 && (
              <Link
                to="/disputes"
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline"
              >
                Open Disputes <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#E2E8E4] bg-white p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Station Network Map</h2>
            <p className="text-xs text-slate-500">
              Live OpenStreetMap distribution ({stations.length} registered site{stations.length === 1 ? '' : 's'})
            </p>
          </div>
          <OpenStreetMapView
            heightClass="h-72"
            stations={stations.map((s) => ({
              id: s.id,
              name: s.name,
              stationType: s.stationType,
              latitude: Number(s.publicLatitude ?? s.latitude),
              longitude: Number(s.publicLongitude ?? s.longitude),
              subtitle: s.city
            }))}
          />
        </div>

        <div className="rounded-xl border border-[#E2E8E4] bg-white p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Hourly Demand Forecast</h2>
            <p className="text-xs text-slate-500">
              Predicted hourly booking demand from AI Engine when active
            </p>
          </div>
          {!forecast.length ? (
            <EmptyState
              title="No forecast records available"
              description="Demand curves render automatically once the Python AI Engine or forecast store provides hourly projections."
            />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={forecast}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E4" />
                  <XAxis dataKey="hour" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="bookings"
                    stroke="#0F766E"
                    fill="#0F766E"
                    fillOpacity={0.14}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
