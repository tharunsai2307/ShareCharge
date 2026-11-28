import { create } from 'zustand';
import type { AuthUser, UserMode } from '@chargeshare/shared-types';

interface AppState {
  token: string | null;
  user: AuthUser | null;
  activeMode: UserMode;
  colorScheme: 'dark' | 'light';
  selectedVehicleId: string | null;
  setSession: (token: string, user: AuthUser) => void;
  setUser: (user: AuthUser) => void;
  setActiveMode: (mode: UserMode) => void;
  toggleColorScheme: () => void;
  setSelectedVehicleId: (id: string | null) => void;
  logout: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  token: null,
  user: null,
  activeMode: 'DRIVER',
  colorScheme: 'light',
  selectedVehicleId: null,
  setSession: (token, user) =>
    set({
      token,
      user,
      activeMode: user.activeMode ?? 'DRIVER'
    }),
  setUser: (user) => set({ user, activeMode: user.activeMode }),
  setActiveMode: (activeMode) => set({ activeMode }),
  toggleColorScheme: () =>
    set((s) => ({ colorScheme: s.colorScheme === 'dark' ? 'light' : 'dark' })),
  setSelectedVehicleId: (selectedVehicleId) => set({ selectedVehicleId }),
  logout: () => set({ token: null, user: null, activeMode: 'DRIVER', selectedVehicleId: null })
}));
