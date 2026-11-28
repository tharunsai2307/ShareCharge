import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Building2,
  CalendarClock,
  Car,
  ClipboardList,
  Compass,
  Cpu,
  CreditCard,
  FileText,
  Headphones,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PlugZap,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users,
  Wallet,
  X,
  Zap
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getDataSourceMode } from '../lib/api';

const ADMIN_NAV_GROUPS = [
  {
    label: 'Operations',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard },
      { to: '/bookings', label: 'Bookings', icon: CalendarClock },
      { to: '/sessions', label: 'Live Sessions', icon: Zap },
      { to: '/iot-devices', label: 'IoT & OCPP', icon: Cpu },
      { to: '/system-health', label: 'System Health', icon: Activity }
    ]
  },
  {
    label: 'Infrastructure',
    items: [
      { to: '/verification', label: 'Home Verification', icon: ShieldCheck },
      { to: '/commercial-stations', label: 'Commercial Sites', icon: Home },
      { to: '/chargers', label: 'All Chargers', icon: PlugZap },
      { to: '/organizations', label: 'Operators', icon: Building2 },
      { to: '/users', label: 'Users', icon: Users }
    ]
  },
  {
    label: 'Finance & AI',
    items: [
      { to: '/payments', label: 'Payments & Ledger', icon: CreditCard },
      { to: '/payouts', label: 'Host Payouts', icon: Wallet },
      { to: '/ai-demand', label: 'Demand Forecast', icon: BarChart3 },
      { to: '/pricing-analytics', label: 'Dynamic Pricing', icon: TrendingUp },
      { to: '/demand-map', label: 'Network Map', icon: MapPin }
    ]
  },
  {
    label: 'Trust & Support',
    items: [
      { to: '/disputes', label: 'Disputes', icon: AlertTriangle },
      { to: '/support', label: 'Support Queue', icon: Headphones },
      { to: '/audit-logs', label: 'Audit Trail', icon: FileText }
    ]
  }
];

const DRIVER_NAV_GROUPS = [
  {
    label: 'EV Driver',
    items: [
      { to: '/driver/explore', label: 'Find Chargers', icon: Compass },
      { to: '/driver/bookings', label: 'Bookings & Sessions', icon: CalendarClock },
      { to: '/driver/vehicles', label: 'My Vehicles', icon: Car }
    ]
  }
];

const OWNER_NAV_GROUPS = [
  {
    label: 'Station Owner',
    items: [
      { to: '/owner/stations', label: 'My Stations & Chargers', icon: PlugZap },
      { to: '/owner/requests', label: 'Booking Requests', icon: ClipboardList },
      { to: '/owner/earnings', label: 'Earnings & Payouts', icon: Wallet }
    ]
  }
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, isAdmin, portalRole, switchPortalMode, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navGroups =
    portalRole === 'DRIVER'
      ? DRIVER_NAV_GROUPS
      : portalRole === 'HOST'
      ? OWNER_NAV_GROUPS
      : ADMIN_NAV_GROUPS;

  const portalLabel =
    portalRole === 'DRIVER'
      ? 'Driver Portal'
      : portalRole === 'HOST'
      ? 'Owner Portal'
      : 'Operations Console';

  const roleSummary =
    portalRole === 'DRIVER'
      ? 'EV Driver'
      : portalRole === 'HOST'
      ? 'Station Owner'
      : isAdmin
      ? 'Administrator'
      : 'Support Operator';

  const sourceLabel =
    getDataSourceMode() === 'FIREBASE_CLOUD_DB'
      ? 'Firebase RTDB'
      : 'Backend + PostGIS';

  const handlePortalSwitch = () => {
    const target = portalRole === 'DRIVER' ? 'HOST' : 'DRIVER';
    switchPortalMode(target);
    setMobileOpen(false);
    navigate(target === 'HOST' ? '/owner/stations' : '/driver/explore');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#E2E8E4]">
      <div className="px-4 h-14 border-b border-[#E2E8E4] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-[#0F766E] flex items-center justify-center text-white">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-900">ChargeShare</div>
            <div className="text-[11px] text-slate-500 leading-none">{portalLabel}</div>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors ${
                      isActive
                        ? 'bg-[#E6F4F1] text-[#0F766E] font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-[#E2E8E4] bg-slate-50/70 space-y-2">
        {portalRole !== 'ADMIN' && (
          <button
            type="button"
            onClick={handlePortalSwitch}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[#0F766E]/30 bg-[#E6F4F1] hover:bg-[#d5ece7] text-xs font-semibold text-[#0F766E] transition-colors"
          >
            <span>{portalRole === 'DRIVER' ? 'Switch to Station Owner' : 'Switch to EV Driver'}</span>
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors"
        >
          <span>{theme === 'light' ? 'Switch to Dark Theme' : 'Switch to Light Theme'}</span>
          {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5 text-amber-400" />}
        </button>
        <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
          <span>Data source</span>
          <span className="font-medium text-slate-700">{sourceLabel}</span>
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
          <span>Sync: 1 min</span>
          <span>Idle lock: 5 min</span>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E2E8E4]">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">{user?.fullName}</div>
            <div className="text-[11px] text-slate-500 truncate">
              {roleSummary}
            </div>
          </div>
          <button
            onClick={() => logout()}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F8F7] text-slate-900">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden h-14 bg-white border-b border-[#E2E8E4] px-4 flex items-center justify-between sticky top-0 z-30">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 -ml-2 rounded-lg text-slate-700 hover:bg-slate-100"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-slate-900">ChargeShare Operations</span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle light or dark theme"
            className="p-1.5 rounded-lg border border-[#DCE3DF] bg-white text-slate-700"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4 text-amber-400" />}
          </button>
        </header>

        <main className="flex-1 min-w-0">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
