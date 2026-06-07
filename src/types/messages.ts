/**
 * Type-safe message protocol (PRD §13.1).
 *
 * UI -> background (service worker): the `BgRequest` union, answered with a
 * `BgEnvelope` wrapping the typed `BgResponse`.
 *
 * Page-context web storage (localStorage/sessionStorage) is reached by injecting
 * a function via chrome.scripting.executeScript on a granted, active tab — not a
 * persistent content script — so no broad host permission is needed (PRD §9.6).
 */

import type { CookieRecord, Entitlement, Profile, Snapshot, SwitchResult } from './models';
import type { AppSettings } from '@/services/storage/settingsRepository';

// --- UI -> background -------------------------------------------------------

export type BgRequest =
  // Cookie editor
  | { type: 'cookies/list'; origin: string }
  | { type: 'cookies/set'; cookie: CookieRecord }
  | {
      type: 'cookies/delete';
      cookie: Pick<CookieRecord, 'name' | 'domain' | 'path' | 'partitionKey' | 'storeId'>;
    }
  | { type: 'cookies/deleteAll'; origin: string }
  | { type: 'cookies/lock'; cookie: Pick<CookieRecord, 'name' | 'domain' | 'path'> }
  | { type: 'cookies/unlock'; cookie: Pick<CookieRecord, 'name' | 'domain' | 'path'> }
  | { type: 'cookies/import'; json: string }
  | { type: 'cookies/export'; origin: string }
  // Profiles
  | { type: 'profiles/list' }
  | { type: 'profiles/capture'; name: string; tabId: number }
  | { type: 'profiles/switch'; profileId: string; tabId: number }
  | { type: 'profiles/restore'; profileId: string; tabId: number }
  | { type: 'profiles/delete'; profileId: string }
  | { type: 'profiles/shouldPromptUpsell' }
  // Snapshots
  | { type: 'snapshots/list' }
  | { type: 'snapshots/restore'; snapshotId: string; tabId: number }
  // Export
  | { type: 'export/playwright'; profileId: string }
  | { type: 'export/puppeteer'; profileId: string }
  | { type: 'export/selenium'; profileId: string; lang: 'python' | 'js' }
  | { type: 'export/curl'; profileId: string }
  // Permissions
  | { type: 'permissions/list' }
  | { type: 'permissions/request'; origin: string }
  | { type: 'permissions/revoke'; origin: string }
  // Settings
  | { type: 'settings/get' }
  | { type: 'settings/patch'; patch: Partial<AppSettings> }
  // Licensing / entitlements
  | { type: 'entitlement/get' }
  | { type: 'entitlement/activate'; licenseKey: string }
  | { type: 'entitlement/startCheckout' };

// Map each request to its response payload.
export interface BgResponseMap {
  'cookies/list': CookieRecord[];
  'cookies/set': void;
  'cookies/delete': void;
  'cookies/deleteAll': number;
  'cookies/lock': void;
  'cookies/unlock': void;
  'cookies/import': CookieRecord[];
  'cookies/export': string;
  'profiles/list': Profile[];
  'profiles/capture': Profile;
  'profiles/switch': SwitchResult;
  'profiles/restore': SwitchResult;
  'profiles/delete': void;
  'profiles/shouldPromptUpsell': boolean;
  'snapshots/list': Snapshot[];
  'snapshots/restore': SwitchResult;
  'export/playwright': string;
  'export/puppeteer': string;
  'export/selenium': string;
  'export/curl': string;
  'permissions/list': string[];
  'permissions/request': boolean;
  'permissions/revoke': boolean;
  'settings/get': AppSettings;
  'settings/patch': AppSettings;
  'entitlement/get': Entitlement;
  'entitlement/activate': Entitlement;
  'entitlement/startCheckout': { checkoutUrl: string };
}

export type BgResponse<T extends BgRequest['type']> = T extends keyof BgResponseMap
  ? BgResponseMap[T]
  : never;

/** Wire envelope every background reply is wrapped in (success or failure). */
export type BgEnvelope<V> = { ok: true; value: V } | { ok: false; error: string };

// --- Page-context web storage (injected via executeScript) ------------------

export interface WebStorageSnapshot {
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
}
