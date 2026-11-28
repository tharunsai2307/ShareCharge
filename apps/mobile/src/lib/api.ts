import { ChargeShareApiClient } from '@chargeshare/api-client';
import type { ApiResponse, AuthTokens, AuthUser } from '@chargeshare/shared-types';
import { useAppStore } from '../store/useAppStore';
import {
  mobileFirebaseLogin,
  mobileFirebaseOneClickDemo,
  mobileFirebaseRegister,
  mobileFirebaseRequest
} from './firebaseMobileStore';

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

const rawClient = new ChargeShareApiClient({
  baseUrl: API_BASE_URL,
  getToken: () => useAppStore.getState().token
});

let checkedAt = 0;
let backendUp = false;

async function isBackendReachable(): Promise<boolean> {
  const now = Date.now();
  if (now - checkedAt < 30000) return backendUp;
  try {
    const healthUrl = API_BASE_URL.replace(/\/api\/v1$/, '/health');
    const res = await fetch(healthUrl, { signal: AbortSignal.timeout(700) });
    backendUp = res.ok;
  } catch {
    backendUp = false;
  }
  checkedAt = now;
  return backendUp;
}

class ResilientMobileClient extends ChargeShareApiClient {
  override async request<T>(
    path: string,
    init: RequestInit & { idempotencyKey?: string } = {}
  ): Promise<ApiResponse<T>> {
    const token = useAppStore.getState().token;
    const userId = useAppStore.getState().user?.id ?? null;

    if (token?.startsWith('fb_mob:') || !(await isBackendReachable())) {
      return mobileFirebaseRequest<T>(path, userId, init);
    }

    try {
      return await rawClient.request<T>(path, init);
    } catch {
      backendUp = false;
      return mobileFirebaseRequest<T>(path, userId, init);
    }
  }

  override async login(body: {
    email: string;
    password: string;
  }): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    if (!(await isBackendReachable())) {
      return mobileFirebaseLogin(body);
    }
    try {
      return await rawClient.login(body);
    } catch {
      backendUp = false;
      return mobileFirebaseLogin(body);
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
      return mobileFirebaseRegister(body);
    }
    try {
      return await rawClient.register(body);
    } catch {
      backendUp = false;
      return mobileFirebaseRegister(body);
    }
  }

  async oneClickDemoLogin(
    mode: 'DRIVER' | 'HOST'
  ): Promise<ApiResponse<{ user: AuthUser; tokens: AuthTokens }>> {
    if (await isBackendReachable()) {
      try {
        return await rawClient.login({
          email: mode === 'HOST' ? 'host.home@chargeshare.in' : 'driver@chargeshare.in',
          password: 'ChargeShare@2026'
        });
      } catch {
        backendUp = false;
      }
    }
    return mobileFirebaseOneClickDemo(mode);
  }
}

export const mobileApi = new ResilientMobileClient({
  baseUrl: API_BASE_URL,
  getToken: () => useAppStore.getState().token
});

export function formatInr(paise: number): string {
  return `₹${((paise ?? 0) / 100).toFixed(2)}`;
}
