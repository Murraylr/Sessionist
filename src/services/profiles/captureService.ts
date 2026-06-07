/**
 * Capture the current session for the active site as a Profile (PRD §9.2).
 *
 * Scope: cookies (cookies API) + localStorage + active-tab sessionStorage
 * (read by injecting a function via chrome.scripting.executeScript — see
 * services/capture/webStorageCapture.ts). IndexedDB capture is gated on the
 * auth-storage spike (PRD §9.2 / §17) and surfaced as an UnsupportedStoreNotice
 * until then.
 *
 * Web-storage limitation (PRD §13.6): localStorage/sessionStorage are
 * origin-partitioned and only reachable in the active tab's origin. For
 * multi-domain SSO (domainScope spanning several origins), cookies cover the
 * full scope but web storage is captured for the active origin only — surface
 * the other origins as not-captured rather than half-applying silently.
 */

import type { Profile, UnsupportedStoreNotice } from '@/types/models';
import { listCookies } from '@/services/cookies/cookieService';
import { captureWebStorage } from '@/services/capture/webStorageCapture';

export interface CaptureOptions {
  name: string;
  tabId: number;
  /** Origins beyond the active one to include (multi-domain SSO, PRD §13.6). */
  extraOrigins?: string[];
}

/**
 * Resolve the full domain scope (at minimum the active origin itself).
 * For the current implementation this is just the origin; multi-domain SSO
 * expansion is additive via extraOrigins at capture time.
 */
export async function resolveDomainScope(origin: string): Promise<string[]> {
  // Normalise to scheme+host (strip path/query/hash).
  const normalised = normaliseOrigin(origin);
  // Return deduplicated array containing at least the active origin.
  return [...new Set([normalised])];
}

/** Capture supported stores into a new Profile (not yet persisted). */
export async function captureProfile(opts: CaptureOptions): Promise<Profile> {
  const { name, tabId, extraOrigins = [] } = opts;

  // Resolve the tab's URL to get its origin.
  const tab = await chrome.tabs.get(tabId);
  const tabUrl = tab.url ?? '';
  const activeOrigin = normaliseOrigin(tabUrl);

  // Build domain scope: active origin + any extra origins, deduplicated.
  const scopeSet = new Set<string>([activeOrigin]);
  for (const o of extraOrigins) {
    if (o) scopeSet.add(normaliseOrigin(o));
  }
  const domainScope = [...scopeSet];

  // Gather cookies across the full domain scope (each origin's hostname).
  const cookieArrays = await Promise.all(domainScope.map((o) => listCookies(o)));
  // Flatten and deduplicate by identity (name+domain+path+partitionKey).
  const seen = new Set<string>();
  const cookies = cookieArrays.flat().filter((c) => {
    const key = `${c.name}|${c.domain}|${c.path}|${c.partitionKey ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Capture web storage from the active tab via executeScript.
  // This throws if executeScript fails — let the error propagate per §3 contract.
  const webStorage = await captureWebStorage(tabId);

  // Build the unsupported-store notices.
  const unsupportedStores: UnsupportedStoreNotice[] = [];

  // IndexedDB is always disclosed (§9.2 / §3).
  unsupportedStores.push({
    store: 'indexedDB',
    reason:
      'IndexedDB capture is not yet supported. This store is excluded from the profile.',
  });

  // Non-active origins in domainScope cannot have their web storage captured
  // (origin-partitioned; only the active tab context is accessible). Disclose each.
  const nonActiveOrigins = domainScope.filter((o) => o !== activeOrigin);
  for (const origin of nonActiveOrigins) {
    unsupportedStores.push({
      // 'other' is the only valid UnsupportedStoreNotice.store value for this
      // case; the reason names the affected origin + stores explicitly so the
      // multi-domain SSO limitation is disclosed, never silently dropped.
      store: 'other',
      reason: `Web storage (localStorage/sessionStorage) for ${origin} cannot be captured — only the active tab's origin (${activeOrigin}) is accessible via executeScript.`,
    });
  }

  // Compute size as UTF-8 byte length of the serialised profile body.
  // We serialise the data we have so far (minus sizeBytes itself) to measure.
  const now = new Date().toISOString();
  const id = generateId();

  const profileData = {
    id,
    name,
    tags: [] as string[],
    origin: activeOrigin,
    domainScope,
    cookies,
    localStorage: webStorage.localStorage,
    sessionStorage: webStorage.sessionStorage,
    unsupportedStores,
    createdAt: now,
    updatedAt: now,
  };

  const sizeBytes = new TextEncoder().encode(JSON.stringify(profileData)).length;

  const profile: Profile = {
    ...profileData,
    sizeBytes,
  };

  return profile;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Strip path/query/hash, returning only scheme+host (and port if non-default). */
function normaliseOrigin(urlOrOrigin: string): string {
  try {
    const u = new URL(urlOrOrigin);
    return u.origin; // e.g. "https://example.com"
  } catch {
    return urlOrOrigin;
  }
}

/** Generate a unique string ID (crypto-random hex). */
function generateId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
