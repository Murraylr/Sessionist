/**
 * UI state (PRD §13.1). Zustand, hydrated from the background via messaging.
 * Holds no secrets longer than needed; durable truth lives in the worker/storage.
 */

import { create } from 'zustand';
import type { CookieRecord, Entitlement, Profile, Snapshot } from '@/types/models';
import type { AppSettings } from '@/services/storage/settingsRepository';

export type View =
  | 'onboarding'
  | 'cookies'
  | 'profiles'
  | 'export'
  | 'siteAccess'
  | 'settings'
  | 'team'
  | 'upgrade';

interface UiState {
  view: View;
  activeOrigin: string | null;
  activeTabId: number | null;

  cookies: CookieRecord[];
  profiles: Profile[];
  snapshots: Snapshot[];
  entitlement: Entitlement | null;
  grantedOrigins: string[];
  settings: AppSettings | null;

  loading: boolean;
  error: string | null;

  setView: (view: View) => void;
  setActive: (origin: string | null, tabId: number | null) => void;
  setCookies: (cookies: CookieRecord[]) => void;
  setProfiles: (profiles: Profile[]) => void;
  setSnapshots: (snapshots: Snapshot[]) => void;
  setEntitlement: (entitlement: Entitlement | null) => void;
  setGrantedOrigins: (origins: string[]) => void;
  setSettings: (settings: AppSettings | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
}

export const useStore = create<UiState>((set) => ({
  view: 'cookies',
  activeOrigin: null,
  activeTabId: null,
  cookies: [],
  profiles: [],
  snapshots: [],
  entitlement: null,
  grantedOrigins: [],
  settings: null,
  loading: false,
  error: null,

  setView: (view) => set({ view }),
  setActive: (activeOrigin, activeTabId) => set({ activeOrigin, activeTabId }),
  setCookies: (cookies) => set({ cookies }),
  setProfiles: (profiles) => set({ profiles }),
  setSnapshots: (snapshots) => set({ snapshots }),
  setEntitlement: (entitlement) => set({ entitlement }),
  setGrantedOrigins: (grantedOrigins) => set({ grantedOrigins }),
  setSettings: (settings) => set({ settings }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
}));
