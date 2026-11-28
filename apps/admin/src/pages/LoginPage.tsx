import React, { useState } from 'react';
import { ArrowRight, Building2, Car, Lock, Moon, ShieldCheck, Sun, UserPlus, Zap } from 'lucide-react';
import { useAuth, type WebPortalRole } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const PORTAL_TABS: Array<{ id: WebPortalRole; label: string; demoSub: string; icon: typeof Car }> = [
  { id: 'DRIVER', label: 'EV Driver', demoSub: 'Map & charge', icon: Car },
  { id: 'HOST', label: 'Station Owner', demoSub: 'Sites & payouts', icon: Building2 },
  { id: 'ADMIN', label: 'Admin', demoSub: 'Ops console', icon: ShieldCheck }
];

export function LoginPage() {
  const {
    login,
    registerUser,
    registerAdmin,
    oneClickLogin,
    sessionNotice,
    clearSessionNotice
  } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [portal, setPortal] = useState<WebPortalRole>('DRIVER');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleOneClick = async (targetPortal: WebPortalRole = portal) => {
    clearSessionNotice();
    setError(null);
    setPortal(targetPortal);
    setSubmitting(true);
    try {
      await oneClickLogin(targetPortal);
    } catch (err) {
      setError((err as Error).message || 'One-click login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearSessionNotice();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password, portal);
      } else if (portal === 'ADMIN') {
        await registerAdmin(fullName, email, password);
      } else {
        await registerUser(fullName, email, password, portal, phone || undefined);
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E8E4] bg-white p-7 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#0F766E] flex items-center justify-center text-white">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">ChargeShare</h1>
              <p className="text-xs text-slate-500">EV Charging Marketplace Portal</p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'light' ? 'Switch to Dark Theme' : 'Switch to Light Theme'}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-[#DCE3DF] bg-white hover:bg-slate-50 text-slate-700"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4 text-amber-400" />}
          </button>
        </div>

        {/* Role Portal Selector */}
        <div className="grid grid-cols-3 gap-1.5 mb-5 p-1 rounded-xl bg-slate-100">
          {PORTAL_TABS.map(({ id, label, icon: Icon }) => {
            const active = portal === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setPortal(id);
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white text-[#0F766E] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        {sessionNotice && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            {sessionNotice}
          </div>
        )}

        <div className="mb-4 rounded-xl border border-[#DCE3DF] bg-slate-50 p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              Instant Demo Access
            </span>
            <span className="text-[11px] font-medium text-[#0F766E]">No password needed</span>
          </div>

          {(() => {
            const activeTab = PORTAL_TABS.find((t) => t.id === portal) ?? PORTAL_TABS[0];
            const ActiveIcon = activeTab.icon;
            return (
              <button
                type="button"
                onClick={() => void handleOneClick(portal)}
                disabled={submitting}
                className="w-full mb-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-white font-semibold px-3.5 py-2.5 text-sm transition-colors"
              >
                <span className="flex items-center gap-2">
                  <ActiveIcon className="h-4 w-4 shrink-0" />
                  <span>
                    {submitting
                      ? 'Signing in...'
                      : `One-Click ${activeTab.label} Demo Login`}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            );
          })()}

          <div className="grid grid-cols-3 gap-2">
            {PORTAL_TABS.map(({ id, label, demoSub, icon: Icon }) => {
              const selected = portal === id;
              return (
                <button
                  key={`demo-${id}`}
                  type="button"
                  onClick={() => void handleOneClick(id)}
                  disabled={submitting}
                  className={`flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${
                    selected
                      ? 'border-[#0F766E] bg-[#E6F4F1] text-[#0F766E]'
                      : 'border-[#DCE3DF] bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold w-full">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                    <span className="truncate">{id === 'HOST' ? 'Owner' : label}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 truncate w-full">{demoSub}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative mb-4">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[#E2E8E4]" />
          </div>
          <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
            <span className="bg-white px-2.5 text-slate-400">or use account credentials</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 mb-4 p-1 rounded-lg bg-slate-100">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
              mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {portal === 'ADMIN' ? 'Create Admin' : 'Create Account'}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="Enter your full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE3DF] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              {portal !== 'ADMIN' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone (Optional)</label>
                  <input
                    type="tel"
                    placeholder="+91 98XXXXXXXX"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE3DF] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              )}
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-[#DCE3DF] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
            <input
              type="password"
              required
              minLength={6}
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-[#DCE3DF] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`w-full flex items-center justify-center gap-2 rounded-lg font-medium py-2.5 text-sm transition-colors disabled:opacity-60 ${
              portal === 'ADMIN'
                ? 'border border-[#DCE3DF] bg-slate-900 hover:bg-slate-800 text-white'
                : 'bg-[#0F766E] hover:bg-[#115E59] text-white'
            }`}
          >
            {mode === 'login' ? <Lock className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            <span>
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                  ? `Sign In as ${portal === 'DRIVER' ? 'Driver' : portal === 'HOST' ? 'Owner' : 'Admin'}`
                  : `Register as ${portal === 'DRIVER' ? 'Driver' : portal === 'HOST' ? 'Owner' : 'Admin'}`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
