import { useEffect, useState } from 'react';
import { adminApi, formatInr } from '../lib/api';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import { useAuth } from '../context/AuthContext';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  RefreshButton,
  StatusBadge
} from '../components/DataState';

export function PaymentsPage() {
  const [data, setData] = useState<{ payments: any[]; transactions: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminSection('payments');
      setData(res.data as { payments: any[]; transactions: any[] });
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
  if (error || !data) return <ErrorState message={error ?? 'Error'} onRetry={load} />;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Payments & Financial Ledger"
        subtitle="Razorpay orders, verification status, and double-entry ledger postings"
        action={<RefreshButton onClick={load} loading={loading} />}
      />

      <div>
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Razorpay Payments</h2>
        {!data.payments.length ? (
          <EmptyState title="No payments recorded" description="Captured driver payments will appear here." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">Booking</th>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Gateway Mode</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E4]">
                {data.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">{p.razorpayOrderId}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.booking?.bookingCode}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.driver?.fullName}</td>
                    <td className="px-4 py-3 font-medium tabular-nums text-slate-900">{formatInr(p.amountPaise)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.isSimulated ? 'Sandbox Sim' : 'Live Razorpay'}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Double-Entry Ledger</h2>
        {!data.transactions.length ? (
          <EmptyState title="No ledger entries" description="Ledger transactions post automatically upon verified payment capture." />
        ) : (
          <div className="space-y-3">
            {data.transactions.map((t) => (
              <div key={t.id} className="rounded-xl border border-[#E2E8E4] bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#0F766E]">{t.reference}</span>
                  <span className="text-sm font-semibold tabular-nums text-slate-900">{formatInr(t.amountPaise)}</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">{t.description}</div>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {t.ledgerEntries?.map((e: any) => (
                    <div key={e.id} className="flex justify-between rounded-lg bg-slate-50 border border-[#E2E8E4] px-3 py-1.5">
                      <span className="text-slate-600">{e.direction} · {e.account?.accountType}</span>
                      <span className="font-medium tabular-nums text-slate-900">{formatInr(e.amountPaise)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PayoutsPage() {
  const { isAdmin } = useAuth();
  const [data, setData] = useState<{ hosts: any[]; payouts: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmPayout, setConfirmPayout] = useState<{ id: string; reference: string; amountPaise: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminSection('payouts');
      setData(res.data as { hosts: any[]; payouts: any[] });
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

  const settle = async () => {
    if (!confirmPayout) return;
    setBusy(true);
    try {
      await adminApi.request(`/admin/payouts/${confirmPayout.id}/settle`, { method: 'POST', body: '{}' });
      setConfirmPayout(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? 'Error'} onRetry={load} />;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Host Earnings & Payouts"
        subtitle="Host payable balances and simulated settlement tracking"
        action={<RefreshButton onClick={load} loading={loading} />}
      />

      {!data.hosts.length ? (
        <EmptyState title="No host balances" description="Host earnings accumulate once driver payments settle." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Host</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Lifetime Earned</th>
                <th className="px-4 py-3">Pending Payout</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {data.hosts.map((h) => (
                <tr key={h.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{h.displayName}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{h.user?.email}</td>
                  <td className="px-4 py-3 tabular-nums font-medium text-slate-900">{formatInr(h.totalEarningsPaise)}</td>
                  <td className="px-4 py-3 tabular-nums font-medium text-amber-700">{formatInr(h.pendingPayoutPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Payout Requests (Simulated)</h2>
        {!data.payouts.length ? (
          <EmptyState title="No payout requests" description="Host withdrawal requests will appear here." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E2E8E4] bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Host</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E4]">
                {data.payouts.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">{p.reference}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.hostProfile?.displayName}</td>
                    <td className="px-4 py-3 tabular-nums font-medium text-slate-900">{formatInr(p.amountPaise)}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        {p.status === 'PROCESSING' && (
                          <button
                            type="button"
                            onClick={() => setConfirmPayout({ id: p.id, reference: p.reference, amountPaise: p.amountPaise })}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-white"
                          >
                            Mark Settled (Sim)
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmPayout)}
        title="Mark simulated payout as settled?"
        description={`Confirm simulated settlement of ${formatInr(confirmPayout?.amountPaise ?? 0)} for ${confirmPayout?.reference}. This does not transfer real bank funds.`}
        confirmLabel="Mark Settled"
        busy={busy}
        onCancel={() => setConfirmPayout(null)}
        onConfirm={() => void settle()}
      />
    </div>
  );
}
