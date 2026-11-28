import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { AuthUser, UserMode } from '@chargeshare/shared-types';
import { adminApi, getStoredToken, setStoredToken } from '../lib/api';
import { invalidateClientCachePrefix } from '../lib/clientCache';
import { firebaseAuth } from '../lib/firebase';

const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const LAST_ACTIVITY_KEY = 'chargeshare_admin_last_activity';
const PORTAL_VIEW_KEY = 'chargeshare_web_portal_view';

export type WebPortalRole = 'ADMIN' | 'DRIVER' | 'HOST';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  portalRole: WebPortalRole;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (email: string, password: string, portal?: WebPortalRole) => Promise<void>;
  registerUser: (fullName: string, email: string, password: string, mode: 'DRIVER' | 'HOST', phone?: string) => Promise<void>;
  registerAdmin: (fullName: string, email: string, password: string) => Promise<void>;
  oneClickLogin: (portal?: WebPortalRole) => Promise<void>;
  switchPortalMode: (mode: UserMode) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function recordActivityNow() {
  localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
}

function isIdleExpired(): boolean {
  const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
  if (!raw) return false;
  const last = Number(raw);
  return Number.isFinite(last) && Date.now() - last >= IDLE_TIMEOUT_MS;
}

function inferPortalRole(user: AuthUser | null): WebPortalRole {
  const saved = localStorage.getItem(PORTAL_VIEW_KEY) as WebPortalRole | null;
  if (!user) return 'DRIVER';
  const hasAdmin = user.roles.includes('ADMIN') || user.roles.includes('SUPPORT_OPERATOR');
  if (saved === 'ADMIN' && hasAdmin) return 'ADMIN';
  if (saved === 'DRIVER' || saved === 'HOST') return saved;
  if (hasAdmin) return 'ADMIN';
  return user.activeMode === 'HOST' ? 'HOST' : 'DRIVER';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [portalRole, setPortalRole] = useState<WebPortalRole>('DRIVER');
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const lastThrottleRef = useRef(0);

  const logout = useCallback((notice?: string) => {
    setStoredToken(null);
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    localStorage.removeItem(PORTAL_VIEW_KEY);
    invalidateClientCachePrefix('');
    setUser(null);
    if (notice) {
      setSessionNotice(notice);
    }
    void adminApi.logoutFirebase();
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    if (isIdleExpired()) {
      logout('Your session expired after 5 minutes of inactivity. Please sign in again.');
      setLoading(false);
      return;
    }

    recordActivityNow();

    if (token.startsWith('fb_rtdb:')) {
      adminApi
        .me()
        .then((res) => {
          setUser(res.data);
          setPortalRole(inferPortalRole(res.data));
        })
        .catch(() => setStoredToken(null))
        .finally(() => setLoading(false));
      return;
    }

    if (token.startsWith('fb_uid:')) {
      const unsub = onAuthStateChanged(firebaseAuth, (fbUser) => {
        if (!fbUser) {
          setStoredToken(null);
          setUser(null);
          setLoading(false);
          return;
        }
        adminApi
          .me()
          .then((res) => {
            setUser(res.data);
            setPortalRole(inferPortalRole(res.data));
          })
          .catch(() => setStoredToken(null))
          .finally(() => setLoading(false));
      });
      return unsub;
    }

    adminApi
      .me()
      .then((res) => {
        setUser(res.data);
        setPortalRole(inferPortalRole(res.data));
      })
      .catch(() => setStoredToken(null))
      .finally(() => setLoading(false));
  }, [logout]);

  useEffect(() => {
    if (!user) return;
    recordActivityNow();

    const onActivity = () => {
      const now = Date.now();
      if (now - lastThrottleRef.current > 5000) {
        lastThrottleRef.current = now;
        recordActivityNow();
      }
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'] as const;
    for (const evt of events) {
      window.addEventListener(evt, onActivity, { passive: true });
    }

    const checkExpiry = () => {
      if (isIdleExpired()) {
        logout('Your session expired after 5 minutes of inactivity. Please sign in again.');
      }
    };

    const intervalId = window.setInterval(checkExpiry, 10_000);
    document.addEventListener('visibilitychange', checkExpiry);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, onActivity);
      }
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [user, logout]);

  const login = async (email: string, password: string, portal: WebPortalRole = 'DRIVER') => {
    const res = await adminApi.login({ email, password, portal });
    const roles = res.data.user.roles;
    if (portal === 'ADMIN' && !roles.includes('ADMIN') && !roles.includes('SUPPORT_OPERATOR')) {
      throw new Error('This account does not have Administrator or Support Operator permissions.');
    }
    setSessionNotice(null);
    recordActivityNow();
    localStorage.setItem(PORTAL_VIEW_KEY, portal);
    setStoredToken(res.data.tokens.accessToken);
    setUser(res.data.user);
    setPortalRole(portal);
  };

  const registerUser = async (
    fullName: string,
    email: string,
    password: string,
    mode: 'DRIVER' | 'HOST',
    phone?: string
  ) => {
    const res = await adminApi.register({
      fullName,
      email,
      password,
      phone,
      initialMode: mode
    });
    setSessionNotice(null);
    recordActivityNow();
    localStorage.setItem(PORTAL_VIEW_KEY, mode);
    setStoredToken(res.data.tokens.accessToken);
    setUser(res.data.user);
    setPortalRole(mode);
  };

  const registerAdmin = async (fullName: string, email: string, password: string) => {
    const res = await adminApi.registerFirebaseAdmin({ fullName, email, password });
    setSessionNotice(null);
    recordActivityNow();
    localStorage.setItem(PORTAL_VIEW_KEY, 'ADMIN');
    setStoredToken(res.data.tokens.accessToken);
    setUser(res.data.user);
    setPortalRole('ADMIN');
  };

  const oneClickLogin = async (portal: WebPortalRole = 'ADMIN') => {
    const res = await adminApi.oneClickDemoLogin(portal);
    setSessionNotice(null);
    recordActivityNow();
    localStorage.setItem(PORTAL_VIEW_KEY, portal);
    setStoredToken(res.data.tokens.accessToken);
    setUser(res.data.user);
    setPortalRole(portal);
  };

  const switchPortalMode = async (mode: UserMode) => {
    const res = await adminApi.switchMode(mode);
    localStorage.setItem(PORTAL_VIEW_KEY, mode);
    invalidateClientCachePrefix('');
    setUser(res.data);
    setPortalRole(mode);
  };

  const isAdmin = Boolean(user?.roles.includes('ADMIN'));

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAdmin,
        portalRole,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        login,
        registerUser,
        registerAdmin,
        oneClickLogin,
        switchPortalMode,
        logout: () => logout()
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
