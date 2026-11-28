import { ChargeShareApiClient } from '@chargeshare/api-client';
import type { ApiResponse, AuthTokens, AuthUser } from '@chargeshare/shared-types';
import {
  checkClientRateLimit,
  getClientCache,
  invalidateClientCachePrefix,
  setClientCache
} from './clientCache';
import {
  handleFirebaseLogin,
  handleFirebaseLogout,
  handleFirebaseMe,
  handleFirebaseRegisterAdmin,
  handleFirebaseRequest,
  handleOneClickAdminLogin
} from './firebaseAdminStore';
import {
  portalFirebaseLogin,
  portalFirebaseOneClickDemo,
  portalFirebaseRegister
} from './firebasePortalStore';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';

const TOKEN_STORAGE_KEY = 'chargeshare_admin_token';

export type DataSourceMode = 'BACKEND_API' | 'FIREBASE_CLOUD_DB';

let currentSourceMode: DataSourceMode = 'BACKEND_API';

export function getDataSourceMode(): DataSourceMode {
  return currentSourceMode;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

const rawClient = new ChargeShareApiClient({
  baseUrl: API_BASE_URL,
  getToken: () => getStoredToken()
});

let backendCheckedAt = 0;
let backendOnline = false;

async function isBackendReachable(): Promise<boolean> {
  const now = Date.now();
  if (now - backendCheckedAt < 30000) {
    return backendOnline;
  }
  const healthUrl = API_BASE_URL.replace(/\/api\/v1$/, '/health');
  try {
    const res = await fetch(healthUrl, { signal: AbortSignal.timeout(700) });
    backendOnline = res.ok;
  } catch {
    backendOnline = false;
  }
  backendCheckedAt = now;
  return backendOnline;
}

function isNetworkFailure(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    err instanceof TypeError ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed') ||
    msg.includes('ERR_CONNECTION_REFUSED')
  );
}

class ResilientAdminClient extends ChargeShareApiClient {
  override async request<T>(
    path: string,
    init: RequestInit & { idempotencyKey?: string } = {}
  ): Promise<ApiResponse<T>> {
    const method = (init.method ?? 'GET').toUpperCase();
    checkClientRateLimit(`admin:${method}`, method === 'GET' ? 120 : 40, 60000);

    if (method === 'GET') {
      const cached = getClientCache<ApiResponse<T>>(path);
      if (cached) return cached;
    } else {
      invalidateClientCachePrefix('');
    }

    const token = getStoredToken();
    const useFirebase = token?.startsWith('fb_uid:') || token?.startsWith('fb_rtdb:') || !(await isBackendReachable());
    if (useFirebase) {
      currentSourceMode = 'FIREBASE_CLOUD_DB';
      const res = await handleFirebaseRequest<T>(path, init);
      if (method === 'GET') setClientCache(path, res, 15000);
      return res;
    }

    try {
      const res = await rawClient.request<T>(path, init);
      currentSourceMode = 'BACKEND_API';
      if (method === 'GET') setClientCache(path, res, 15000);
      return res;
    } catch (err) {
      if (isNetworkFailure(err)) {
        backendOnline = false;
        currentSourceMode = 'FIREBASE_CLOUD_DB';
        const res = await handleFirebaseRequest<T>(path, init);
        if (method === 'GET') setClientCache(path, res, 15000);
        return res;
      }
      throw err;
    }
  }

  override async login(body: {
    email: string;
    password: string;
    portal?: 'ADMIN' | 'DRIVER' | 'HOST';
  }): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    if (!(await isBackendReachable())) {
      currentSourceMode = 'FIREBASE_CLOUD_DB';
      if (body.portal === 'DRIVER' || body.portal === 'HOST') {
        return portalFirebaseLogin({
          email: body.email,
          password: body.password,
          preferredMode: body.portal
        });
      }
      return handleFirebaseLogin(body);
    }
    try {
      const res = await rawClient.login(body);
      currentSourceMode = 'BACKEND_API';
      return res;
    } catch (err) {
      if (isNetworkFailure(err)) {
        backendOnline = false;
        currentSourceMode = 'FIREBASE_CLOUD_DB';
        if (body.portal === 'DRIVER' || body.portal === 'HOST') {
          return portalFirebaseLogin({
            email: body.email,
            password: body.password,
            preferredMode: body.portal
          });
        }
        return handleFirebaseLogin(body);
      }
      throw err;
    }
  }

  override async register(body: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    initialMode?: 'DRIVER' | 'HOST';
  }): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    if (!(await isBackendReachable())) {
      currentSourceMode = 'FIREBASE_CLOUD_DB';
      return portalFirebaseRegister({
        email: body.email,
        password: body.password,
        fullName: body.fullName,
        phone: body.phone,
        initialMode: body.initialMode ?? 'DRIVER'
      });
    }
    try {
      const res = await rawClient.register(body);
      currentSourceMode = 'BACKEND_API';
      return res;
    } catch (err) {
      if (isNetworkFailure(err)) {
        backendOnline = false;
        currentSourceMode = 'FIREBASE_CLOUD_DB';
        return portalFirebaseRegister({
          email: body.email,
          password: body.password,
          fullName: body.fullName,
          phone: body.phone,
          initialMode: body.initialMode ?? 'DRIVER'
        });
      }
      throw err;
    }
  }

  async registerFirebaseAdmin(body: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    currentSourceMode = 'FIREBASE_CLOUD_DB';
    return handleFirebaseRegisterAdmin(body);
  }

  async oneClickDemoLogin(
    portal: 'ADMIN' | 'DRIVER' | 'HOST' = 'ADMIN'
  ): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    if (await isBackendReachable()) {
      const demoEmail =
        portal === 'ADMIN'
          ? 'admin@chargeshare.in'
          : portal === 'HOST'
          ? 'host.home@chargeshare.in'
          : 'driver@chargeshare.in';
      try {
        const res = await rawClient.login({ email: demoEmail, password: 'ChargeShare@2026' });
        currentSourceMode = 'BACKEND_API';
        return res;
      } catch {
        // Fallback to Firebase RTDB demo profile if backend isn't seeded
      }
    }
    currentSourceMode = 'FIREBASE_CLOUD_DB';
    if (portal === 'DRIVER' || portal === 'HOST') {
      return portalFirebaseOneClickDemo(portal);
    }
    return handleOneClickAdminLogin();
  }

  async oneClickAdminLogin(): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    return this.oneClickDemoLogin('ADMIN');
  }

  override async me(): Promise<ApiResponse<AuthUser>> {
    const token = getStoredToken() ?? '';
    if (token.startsWith('fb_uid:') || token.startsWith('fb_rtdb:')) {
      currentSourceMode = 'FIREBASE_CLOUD_DB';
      return handleFirebaseMe(token);
    }
    try {
      const res = await rawClient.me();
      currentSourceMode = 'BACKEND_API';
      return res;
    } catch (err) {
      if (isNetworkFailure(err)) {
        currentSourceMode = 'FIREBASE_CLOUD_DB';
        return handleFirebaseMe(token);
      }
      throw err;
    }
  }

  async logoutFirebase(): Promise<void> {
    await handleFirebaseLogout();
  }
}

export const adminApi = new ResilientAdminClient({
  baseUrl: API_BASE_URL,
  getToken: () => getStoredToken()
});

export function formatInr(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format((paise ?? 0) / 100);
}
