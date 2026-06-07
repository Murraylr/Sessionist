/**
 * Transaction-like profile switching (PRD §9.2 / §13.6 / decision #7).
 *
 * NOT a true atomic browser transaction. The sequence is:
 *   1. Confirm target profile (caller/UI).
 *   2. Snapshot current supported state.
 *   3. Clear supported current state for the active site / domain scope.
 *   4. Apply selected profile.
 *   5. Reload the active tab.
 *   6. Report success/failure per store — never half-switch silently.
 *
 * Implementation contract for whoever fills these in:
 *  - Host permission for the active origin must be confirmed (permissionService)
 *    before any executeScript injection, or injection throws opaquely.
 *  - Steps 4 and 5 must be strictly awaited and ordered: apply web storage, then
 *    reload. A reload firing before the injected apply resolves drops the applied
 *    state; reloading before clear/apply lets the live page re-persist stale state.
 *  - Web storage is active-origin only (see captureService); cookies cover the
 *    domainScope. Report non-active origins as not-captured/applied.
 */

import type { SwitchResult, StoreResult } from '@/types/models';
import { getProfile } from '@/services/storage/profileRepository';
import { takeSnapshot } from '@/services/profiles/snapshotService';
import { listCookies, setCookie, deleteAllForSite } from '@/services/cookies/cookieService';
import { clearWebStorage, applyWebStorage } from '@/services/capture/webStorageCapture';
import { UserFacingError } from '@/lib/result';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Derive the active origin from a tab (via chrome.tabs.get). */
async function getTabOrigin(tabId: number): Promise<string> {
  const tab = await chrome.tabs.get(tabId);
  const tabUrl = tab.url ?? '';
  try {
    return new URL(tabUrl).origin;
  } catch {
    return tabUrl;
  }
}

// ---------------------------------------------------------------------------
// switchToProfile
// ---------------------------------------------------------------------------

/** Full clear-then-apply switch. Always produces a recoverable snapshot. */
export async function switchToProfile(profileId: string, tabId: number): Promise<SwitchResult> {
  // --- Load profile ---
  const profile = await getProfile(profileId);
  if (profile === undefined) {
    throw new UserFacingError(`Profile not found: ${profileId}`);
  }

  const activeOrigin = await getTabOrigin(tabId);

  // --- Step 1: Take a pre-switch snapshot and PERSIST it (must survive failures) ---
  const snapshot = await takeSnapshot(
    activeOrigin,
    tabId,
    'pre-switch',
    profile.domainScope,
  );
  const snapshotId = snapshot.id;

  const results: StoreResult[] = [];
  let succeeded = true;

  // --- Step 2: Clear current cookies across the full domain scope ---
  // --- Step 3: Apply profile cookies ---
  let cookieStatus: StoreResult['status'] = 'applied';
  try {
    // Clear: delete all cookies for each origin in the domain scope.
    for (const scopeOrigin of profile.domainScope) {
      await deleteAllForSite(scopeOrigin);
    }
    // Apply: set each cookie from the profile.
    for (const cookie of profile.cookies) {
      await setCookie(cookie);
    }
  } catch {
    cookieStatus = 'failed';
    succeeded = false;
  }
  results.push({ store: 'cookies', status: cookieStatus });

  // --- Web storage: clear then apply for the active origin ---
  // Non-active origins in the domain scope cannot have their web storage
  // touched (origin-partitioned / no executeScript access) — report as not-captured.
  const nonActiveOrigins = profile.domainScope.filter((o) => o !== activeOrigin);

  let lsStatus: StoreResult['status'] = 'applied';
  let ssStatus: StoreResult['status'] = 'applied';
  try {
    await clearWebStorage(tabId);
    await applyWebStorage(tabId, {
      localStorage: profile.localStorage,
      sessionStorage: profile.sessionStorage,
    });
  } catch {
    lsStatus = 'failed';
    ssStatus = 'failed';
    succeeded = false;
  }
  results.push({ store: 'localStorage', status: lsStatus });
  results.push({ store: 'sessionStorage', status: ssStatus });

  // Report non-active origins' web storage as not-captured (never silently dropped).
  for (const _nonActive of nonActiveOrigins) {
    results.push({ store: 'localStorage', status: 'not-captured' });
    results.push({ store: 'sessionStorage', status: 'not-captured' });
  }

  // IndexedDB is always not-captured (disclosed limitation, §9.2 / §3).
  results.push({ store: 'indexedDB', status: 'not-captured' });

  // --- Step 4: Reload the tab AFTER apply ---
  await chrome.tabs.reload(tabId);

  return {
    profileId,
    snapshotId,
    results,
    reloadedTabId: tabId,
    succeeded,
  };
}

// ---------------------------------------------------------------------------
// restoreAdditive
// ---------------------------------------------------------------------------

/** Additive apply: restore a profile without clearing current state (§9.2). */
export async function restoreAdditive(profileId: string, tabId: number): Promise<SwitchResult> {
  // --- Load profile ---
  const profile = await getProfile(profileId);
  if (profile === undefined) {
    throw new UserFacingError(`Profile not found: ${profileId}`);
  }

  const activeOrigin = await getTabOrigin(tabId);

  // --- Take a pre-restore snapshot (same recoverability guarantee) ---
  const snapshot = await takeSnapshot(
    activeOrigin,
    tabId,
    'pre-restore-additive',
    profile.domainScope,
  );
  const snapshotId = snapshot.id;

  const results: StoreResult[] = [];
  let succeeded = true;

  // --- Apply cookies (no clear — additive) ---
  let cookieStatus: StoreResult['status'] = 'applied';
  try {
    for (const cookie of profile.cookies) {
      await setCookie(cookie);
    }
  } catch {
    cookieStatus = 'failed';
    succeeded = false;
  }
  results.push({ store: 'cookies', status: cookieStatus });

  // --- Apply web storage (additive: writePageStorage merges, no clear) ---
  // CONTRACTS §3: restoreAdditive applies WITHOUT clearing first.
  // applyWebStorage uses writePageStorage which only calls setItem (no .clear()).
  const nonActiveOrigins = profile.domainScope.filter((o) => o !== activeOrigin);

  let lsStatus: StoreResult['status'] = 'applied';
  let ssStatus: StoreResult['status'] = 'applied';
  try {
    await applyWebStorage(tabId, {
      localStorage: profile.localStorage,
      sessionStorage: profile.sessionStorage,
    });
  } catch {
    lsStatus = 'failed';
    ssStatus = 'failed';
    succeeded = false;
  }
  results.push({ store: 'localStorage', status: lsStatus });
  results.push({ store: 'sessionStorage', status: ssStatus });

  // Report non-active origins' web storage as not-captured.
  for (const _nonActive of nonActiveOrigins) {
    results.push({ store: 'localStorage', status: 'not-captured' });
    results.push({ store: 'sessionStorage', status: 'not-captured' });
  }

  // IndexedDB is always not-captured.
  results.push({ store: 'indexedDB', status: 'not-captured' });

  // --- Reload the tab ---
  await chrome.tabs.reload(tabId);

  return {
    profileId,
    snapshotId,
    results,
    reloadedTabId: tabId,
    succeeded,
  };
}

// ---------------------------------------------------------------------------
// findConflictingTabs
// ---------------------------------------------------------------------------

/** Warn if other same-origin tabs are open and could race the switch (§13.6). */
export async function findConflictingTabs(
  origin: string,
  activeTabId: number,
): Promise<number[]> {
  // Query all tabs and filter by origin match, excluding the active tab.
  const allTabs = await chrome.tabs.query({});
  const conflicting: number[] = [];
  for (const tab of allTabs) {
    if (tab.id == null || tab.id === activeTabId) continue;
    const tabUrl = (tab as chrome.tabs.Tab & { url?: string }).url ?? '';
    let tabOrigin: string;
    try {
      tabOrigin = new URL(tabUrl).origin;
    } catch {
      continue;
    }
    if (tabOrigin === origin) {
      conflicting.push(tab.id);
    }
  }
  // Deduplicate (should not occur but guard against it).
  return [...new Set(conflicting)];
}
