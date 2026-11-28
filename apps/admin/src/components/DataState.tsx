import React from 'react';
import { AlertCircle, Inbox, Loader2, RefreshCw, Search } from 'lucide-react';

export function PageHeader({
  title,
  subtitle,
  action
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function RefreshButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE3DF] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-60 transition-colors"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
      <span>Refresh</span>
    </button>
  );
}

export function DataToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search...',
  filters,
  activeFilter,
  onFilterChange,
  onRefresh,
  loading
}: {
  search?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  filters?: Array<{ label: string; value: string }>;
  activeFilter?: string;
  onFilterChange?: (val: string) => void;
  onRefresh?: () => void;
  loading?: boolean;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
      <div className="flex flex-wrap items-center gap-2">
        {onSearchChange !== undefined && (
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="pl-8 pr-3 py-1.5 w-60 rounded-lg border border-[#DCE3DF] bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
            />
          </div>
        )}
        {filters && onFilterChange && (
          <div className="inline-flex items-center rounded-lg border border-[#DCE3DF] bg-white p-0.5">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => onFilterChange(f.value)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  activeFilter === f.value
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {onRefresh && <RefreshButton onClick={onRefresh} loading={loading} />}
    </div>
  );
}

export function LoadingState({ label = 'Loading records...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-14 text-slate-500 gap-2">
      <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start justify-between gap-4">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
        <div>
          <div className="text-sm font-medium text-red-900">Unable to load data</div>
          <div className="text-xs text-red-700 mt-0.5">{message}</div>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 rounded-lg bg-white border border-red-200 hover:bg-red-100 text-xs font-medium text-red-800"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-[#E2E8E4] bg-white p-10 text-center">
      <Inbox className="h-6 w-6 text-slate-400 mx-auto mb-2.5" />
      <div className="text-sm font-medium text-slate-800">{title}</div>
      <div className="text-xs text-slate-500 mt-1 max-w-md mx-auto">{description}</div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const upper = String(status).toUpperCase();
  const style =
    ['APPROVED', 'AVAILABLE', 'COMPLETED', 'CAPTURED', 'SETTLED', 'RESOLVED', 'UP', 'ACTIVE', 'PRODUCTION'].includes(upper)
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHARGING', 'PROCESSING', 'INVESTIGATING', 'UNDER_REVIEW', 'IN_PROGRESS', 'MODERATE', 'HIGH', 'FIREBASE_DIRECT'].includes(upper)
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-red-50 text-red-800 border-red-200';

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${style}`}>
      {status}
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  busy = false,
  onCancel,
  onConfirm
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
      <div className="w-full max-w-sm rounded-xl bg-white border border-[#E2E8E4] p-5 shadow-lg">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="text-sm text-slate-600 mt-1.5">{description}</p>
        <div className="flex items-center justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-3.5 py-2 rounded-lg border border-[#DCE3DF] text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-60 ${
              destructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#0F766E] hover:bg-[#115E59]'
            }`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
