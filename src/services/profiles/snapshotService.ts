/**
 * Pre-switch safety snapshots (PRD §8 principle 5 / §9.2).
 * A switch must always leave a recoverable snapshot, even on partial failure.
 */

import type { Snapshot, SwitchResult, StoreResult } from '@/types/models';
import { UserFacingError } from '@/lib/result';
import { saveSnapshot, getSnapshot } from '@/services/storage/profileRepository';
import { listCookies, setCookie, deleteCookie } from '@/services/cookies/cookieService';
import { captureWebStorage, applyWebStorage } from '@/services/capture/webStorageCapture';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateId(): string {
  return crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// takeSnapshot
// ---------------------------------------------------------------------------

/**
 * Snapshot current supported state for an origin/domain scope. `domainScope`
 * lets a multi-domain pre-switch snapshot capture cookies across every origin
 * the profile spans (so recovery is complete), not just the active origin.
 */
export async function takeSnapshot(
  origin: string,
  tabId: number,
  reason: string,
  domainScope?: string[],
): Promise<Snapshot> {
  const scope = domainScope && domainScope.length > 0 ? domainScope : [origin];
  // Ensure the active origin is always included in domainScope.
  if (!scope.includes(origin)) {
    scope.push(origin);
  }

  // Capture cookies across all origins in the domain scope.
  const cookieSets = await Promise.all(scope.map((o) => listCookies(o)));
  // Deduplicate cookies by (name, domain, path, storeId, partitionKey).
  const seen = new Set<string>();
  const cookies = cookieSets.flat().filter((c) => {
    const key = `${c.name}::${c.domain}::${c.path}::${c.storeId ?? ''}::${c.partitionKey ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Capture web storage from the active tab.
  const webStorage = await captureWebStorage(tabId);

  const snapshot: Snapshot = {
    id: generateId(),
    origin,
    domainScope: scope,
    cookies,
    localStorage: webStorage.localStorage,
    sessionStorage: webStorage.sessionStorage,
    createdAt: new Date().toISOString(),
    reason,
  };

  await saveSnapshot(snapshot);
  return snapshot;
}

// ---------------------------------------------------------------------------
// restoreSnapshotAsSwitch
// ---------------------------------------------------------------------------

/**
 * Re-apply a snapshot (the recovery path, PRD §8 principle 5). Reports per-store
 * results just like a switch so the UI can show exactly what was restored.
 */
export async function restoreSnapshotAsSwitch(
  snapshotId: string,
  tabId: number,
): Promise<SwitchResult> {
  const snapshot = await getSnapshot(snapshotId);
  if (snapshot === undefined) {
    throw new UserFacingError(`Snapshot not found: ${snapshotId}`);
  }

  const results: StoreResult[] = [];
  let succeeded = true;

  // --- Restore cookies ---
  let cookieStatus: StoreResult['status'] = 'applied';
  try {
    // Clear existing cookies for the origin scope first.
    for (const origin of snapshot.domainScope) {
      const existing = await listCookies(origin);
      for (const c of existing) {
        await deleteCookie(c);
      }
    }
    // Apply snapshot cookies.
    for (const cookie of snapshot.cookies) {
      await setCookie(cookie);
    }
  } catch {
    cookieStatus = 'failed';
    succeeded = false;
  }
  results.push({ store: 'cookies', status: cookieStatus });

  // --- Restore localStorage + sessionStorage ---
  let webStorageStatus: StoreResult['status'] = 'applied';
  try {
    await applyWebStorage(tabId, {
      localStorage: snapshot.localStorage,
      sessionStorage: snapshot.sessionStorage,
    });
  } catch {
    webStorageStatus = 'failed';
    succeeded = false;
  }
  results.push({ store: 'localStorage', status: webStorageStatus });
  results.push({ store: 'sessionStorage', status: webStorageStatus });

  // --- Reload tab ---
  await chrome.tabs.reload(tabId);

  return {
    profileId: snapshotId,
    snapshotId,
    results,
    reloadedTabId: tabId,
    succeeded,
  };
}
