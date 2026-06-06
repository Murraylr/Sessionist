/**
 * Small key/value metadata in chrome.storage.local (PRD §13.4).
 *
 * Profile *index* metadata, granted origins, theme, telemetry opt-in, and the
 * cached entitlement live here. Bulk encrypted blobs live in IndexedDB.
 *
 * This module is implemented (not stubbed): it's foundational plumbing that
 * onboarding routing, theming, and the telemetry opt-in all depend on to make
 * the skeleton actually runnable.
 */

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  telemetryOptIn: boolean;
  onboardingComplete: boolean;
  /** Origins the user has granted host access to (PRD §9.6). */
  grantedOrigins: string[];
  /** Soft cap for free tier; usage-milestone gating (PRD §9.2). */
  freeProfileLimit: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  telemetryOptIn: false, // telemetry off by default (PRD §15).
  onboardingComplete: false,
  grantedOrigins: [],
  freeProfileLimit: 3,
};

const KEY = 'settings';

export async function getSettings(): Promise<AppSettings> {
  const raw = await chrome.storage.local.get(KEY);
  return { ...DEFAULT_SETTINGS, ...(raw[KEY] as Partial<AppSettings> | undefined) };
}

export async function patchSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}
