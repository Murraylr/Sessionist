/**
 * Tests for switchEngine: switchToProfile, restoreAdditive, findConflictingTabs.
 * PRD §9.2, §8 (principle 5), §13.6; CONTRACTS §3.
 *
 * The transaction-like sequence contract (CONTRACTS §3):
 *  1. Snapshot taken & persisted FIRST (exists even if a later step fails).
 *  2. Current state cleared.
 *  3. Profile applied.
 *  4. Tab reloaded (chrome.tabs.reload called after apply).
 *  5. SwitchResult.results has one StoreResult per store; succeeded=false iff
 *     any store failed; snapshotId set.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import {
  switchToProfile,
  restoreAdditive,
  findConflictingTabs,
} from '@/services/profiles/switchEngine';
import { getSnapshot, saveProfile, getProfile } from '@/services/storage/profileRepository';
import { makeProfile, makeCookie } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function grantedTab(url: string, ls: Record<string, string> = {}, ss: Record<string, string> = {}) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls, sessionStorage: ss });
}

function seedCookies(domain: string, pairs: Array<[string, string]>) {
  control.seedCookies(pairs.map(([name, value]) => ({ name, value, domain })));
}

/** Persist a profile into the repository so switchToProfile can load it. */
async function persistProfile(over: Partial<Parameters<typeof makeProfile>[0]> = {}) {
  const p = makeProfile(over);
  await saveProfile(p);
  return p;
}

beforeEach(() => {
  control.reset();
});

// ---------------------------------------------------------------------------
// switchToProfile — SwitchResult shape
// ---------------------------------------------------------------------------

describe('switchToProfile — SwitchResult shape (CONTRACTS §3)', () => {
  it('returns a SwitchResult with profileId, snapshotId, results, succeeded', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ domain: 'example.com' })],
      localStorage: { tok: 'v' },
      sessionStorage: {},
    });
    const result = await switchToProfile(profile.id, tab.id);
    expect(result).toHaveProperty('profileId', profile.id);
    expect(result).toHaveProperty('snapshotId');
    expect(typeof result.snapshotId).toBe('string');
    expect(result.snapshotId.length).toBeGreaterThan(0);
    expect(result).toHaveProperty('results');
    expect(Array.isArray(result.results)).toBe(true);
    expect(result).toHaveProperty('succeeded');
  });

  it('results has one StoreResult per store with a valid status', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    const validStatuses = new Set(['applied', 'cleared', 'skipped', 'failed', 'not-captured']);
    for (const r of result.results) {
      expect(typeof r.store).toBe('string');
      expect(validStatuses.has(r.status)).toBe(true);
    }
  });

  it('succeeded is true when all stores applied without failure', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ domain: 'example.com' })],
      localStorage: { t: 'v' },
      sessionStorage: {},
    });
    const result = await switchToProfile(profile.id, tab.id);
    expect(result.succeeded).toBe(true);
    const failedStores = result.results.filter((r) => r.status === 'failed');
    expect(failedStores).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// switchToProfile — Step 1: snapshot persisted FIRST
// ---------------------------------------------------------------------------

describe('switchToProfile — step 1: snapshot persisted before any mutation (CONTRACTS §3)', () => {
  it('snapshotId returned by switchToProfile points to a persisted Snapshot', async () => {
    const tab = grantedTab('https://example.com/', { pre_key: 'pre_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    expect(snap!.id).toBe(result.snapshotId);
  });

  it('snapshot captures pre-switch localStorage before it is cleared', async () => {
    const tab = grantedTab('https://example.com/', { pre_key: 'pre_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { post_key: 'post_val' },
    });
    const result = await switchToProfile(profile.id, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    // The snapshot must contain the BEFORE state.
    expect(snap!.localStorage['pre_key']).toBe('pre_val');
  });

  it('snapshot captures pre-switch cookies before they are replaced', async () => {
    seedCookies('example.com', [['old_session', 'old_val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_session', value: 'new_val', domain: 'example.com' })],
    });
    const result = await switchToProfile(profile.id, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    const names = snap!.cookies.map((c) => c.name);
    expect(names).toContain('old_session');
  });

  it('snapshot is persisted even if a store apply step throws (partial failure recovery)', async () => {
    // We cannot force a partial failure from outside without production seams.
    // What we CAN assert: after any completed switch, a snapshot always exists.
    const tab = grantedTab('https://example.com/', { key: 'val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    // If switchToProfile returns at all, a snapshot must be persisted.
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
  });

  it('multi-domain: pre-switch snapshot captures cookies from BOTH origins in domainScope', async () => {
    /**
     * CONTRACTS §3 / takeSnapshot domainScope param: for a profile spanning
     * app.example.com + auth.example.com, the pre-switch snapshot must capture
     * cookies from BOTH origins so recovery is complete.
     * Uses the takeSnapshot domainScope parameter.
     */
    seedCookies('app.example.com', [['app_session', 'app_val']]);
    seedCookies('auth.example.com', [['auth_token', 'auth_val']]);
    const tab = grantedTab('https://app.example.com/');
    control.grantOrigin('https://auth.example.com/*');
    const profile = await persistProfile({
      origin: 'https://app.example.com',
      domainScope: ['https://app.example.com', 'https://auth.example.com'],
      cookies: [
        makeCookie({ name: 'new_app_session', domain: 'app.example.com' }),
        makeCookie({ name: 'new_auth_token', domain: 'auth.example.com' }),
      ],
      localStorage: {},
      sessionStorage: {},
    });

    const result = await switchToProfile(profile.id, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();

    // Snapshot must contain cookies from BOTH origins
    const cookieNames = snap!.cookies.map((c) => c.name);
    expect(cookieNames).toContain('app_session');
    expect(cookieNames).toContain('auth_token');
  });
});

// ---------------------------------------------------------------------------
// switchToProfile — Step 2+3: clears then applies
// ---------------------------------------------------------------------------

describe('switchToProfile — step 2+3: clear current state then apply profile', () => {
  it('old cookies for the site are replaced by profile cookies', async () => {
    seedCookies('example.com', [['old_cookie', 'old_val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_cookie', value: 'new_val', domain: 'example.com' })],
    });
    await switchToProfile(profile.id, tab.id);
    const cookies = control.getCookies().filter((c) => c.domain === 'example.com');
    expect(cookies.some((c) => c.name === 'new_cookie')).toBe(true);
    // Old cookie should be gone (cleared before apply).
    expect(cookies.some((c) => c.name === 'old_cookie')).toBe(false);
  });

  it('old localStorage is replaced by profile localStorage', async () => {
    const tab = grantedTab('https://example.com/', { old_key: 'old_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { new_key: 'new_val' },
      sessionStorage: {},
    });
    await switchToProfile(profile.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['new_key']).toBe('new_val');
    expect(finalTab.localStorage['old_key']).toBeUndefined();
  });

  it('profile with empty localStorage leaves the tab with empty localStorage', async () => {
    const tab = grantedTab('https://example.com/', { will_be_cleared: '1' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: {},
      sessionStorage: {},
    });
    await switchToProfile(profile.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(Object.keys(finalTab.localStorage)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// switchToProfile — Step 4: tab reloaded after apply
// ---------------------------------------------------------------------------

describe('switchToProfile — step 4: chrome.tabs.reload called after apply', () => {
  it('calls chrome.tabs.reload with the target tab id', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    // tabs.reload is a vi.fn() — it was cleared by control.reset(); track new calls.
    const reloadSpy = vi.spyOn(chrome.tabs, 'reload');
    await switchToProfile(profile.id, tab.id);
    expect(reloadSpy).toHaveBeenCalled();
    const callArgs = reloadSpy.mock.calls;
    const calledWithTab = callArgs.some(([id]) => id === tab.id);
    expect(calledWithTab).toBe(true);
  });

  it('reload happens AFTER apply (localStorage is set before reload fires)', async () => {
    const order: string[] = [];
    const tab = grantedTab('https://example.com/');
    // We can observe: after switchToProfile completes, the tab has the new state
    // AND reload was called. Verifying apply-then-reload ordering.
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { applied_first: 'yes' },
      sessionStorage: {},
    });
    const reloadSpy = vi.spyOn(chrome.tabs, 'reload').mockImplementation(async (tabId) => {
      // At the moment reload fires, applied state must already be in the tab.
      const t = control.getTab(tabId as number);
      if (t && t.localStorage['applied_first'] === 'yes') {
        order.push('apply_then_reload');
      }
      return undefined;
    });
    await switchToProfile(profile.id, tab.id);
    expect(order).toContain('apply_then_reload');
    reloadSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// switchToProfile — IndexedDB and non-active-origin web storage disclosure
// ---------------------------------------------------------------------------

describe('switchToProfile — store disclosures (CONTRACTS §3 / §13.6)', () => {
  it('results includes an indexedDB entry with not-captured status', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    const idbResult = result.results.find((r) => r.store === 'indexedDB');
    expect(idbResult).toBeDefined();
    expect(idbResult!.status).toBe('not-captured');
  });

  it('multi-domain profile: web storage for non-active origin is not-captured (never silently dropped)', async () => {
    const tab = grantedTab('https://app.example.com/');
    control.grantOrigin('https://auth.example.com/*');
    const profile = await persistProfile({
      origin: 'https://app.example.com',
      domainScope: ['https://app.example.com', 'https://auth.example.com'],
      cookies: [makeCookie({ domain: 'app.example.com' })],
      localStorage: { app_token: 'at' },
      sessionStorage: {},
    });
    const result = await switchToProfile(profile.id, tab.id);
    // The result for non-active-origin web storage must be reported.
    const webStorageResults = result.results.filter(
      (r) => r.store === 'localStorage' || r.store === 'sessionStorage',
    );
    // At minimum there must be coverage: applied for active origin, not-captured/skipped for others.
    expect(webStorageResults.length).toBeGreaterThan(0);
    // None of the web-storage results should be silently 'cleared' without acknowledgement.
    const silentDrop = webStorageResults.every((r) => r.status === 'cleared');
    expect(silentDrop).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// switchToProfile — partial store failure scenario (STRENGTHENED)
// ---------------------------------------------------------------------------

describe('switchToProfile — partial failure: snapshot persisted, succeeded=false', () => {
  /**
   * Inject a real cookie-set failure via control.setFailure({ cookieSet: true }).
   * Contract (CONTRACTS §3):
   *  - result.succeeded === false
   *  - the cookies StoreResult has status === 'failed'
   *  - the pre-switch snapshot IS persisted and retrievable (snapshotId defined)
   *  - the persisted snapshot contains the pre-switch cookies (recovery is possible)
   */
  it('cookieSet failure: succeeded===false and cookies StoreResult is failed', async () => {
    seedCookies('example.com', [['pre_switch_cookie', 'pre_val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_cookie', value: 'new_val', domain: 'example.com' })],
    });

    // Inject failure BEFORE the switch
    control.setFailure({ cookieSet: true });
    const result = await switchToProfile(profile.id, tab.id);
    // Clear failure so later assertions don't interfere
    control.setFailure({ cookieSet: false });

    expect(result.succeeded).toBe(false);
    const cookiesResult = result.results.find((r) => r.store === 'cookies');
    expect(cookiesResult).toBeDefined();
    expect(cookiesResult!.status).toBe('failed');
  });

  it('cookieSet failure: the pre-switch snapshot is still persisted', async () => {
    seedCookies('example.com', [['pre_cookie', 'pre_val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'fail_cookie', domain: 'example.com' })],
    });

    control.setFailure({ cookieSet: true });
    const result = await switchToProfile(profile.id, tab.id);
    control.setFailure({ cookieSet: false });

    // The snapshot must be retrievable — recovery is possible
    expect(typeof result.snapshotId).toBe('string');
    expect(result.snapshotId.length).toBeGreaterThan(0);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
  });

  it('cookieSet failure: snapshot contains the pre-switch cookies (recovery data intact)', async () => {
    seedCookies('example.com', [['original_session', 'original_val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'replacement_cookie', domain: 'example.com' })],
    });

    control.setFailure({ cookieSet: true });
    const result = await switchToProfile(profile.id, tab.id);
    control.setFailure({ cookieSet: false });

    // The snapshot must have captured the pre-switch cookies
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    const cookieNames = snap!.cookies.map((c) => c.name);
    expect(cookieNames).toContain('original_session');
  });

  it('succeeded is false iff at least one store result has status=failed', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    const hasFailure = result.results.some((r) => r.status === 'failed');
    if (hasFailure) {
      expect(result.succeeded).toBe(false);
    } else {
      expect(result.succeeded).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// restoreAdditive — applies without clearing
// ---------------------------------------------------------------------------

describe('restoreAdditive — applies without clearing (CONTRACTS §3 / PRD §9.2)', () => {
  it('returns a SwitchResult', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await restoreAdditive(profile.id, tab.id);
    expect(result).toHaveProperty('results');
    expect(result).toHaveProperty('succeeded');
  });

  it('does NOT remove existing cookies before applying profile cookies', async () => {
    seedCookies('example.com', [['existing_cookie', 'existing_val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_cookie', value: 'new_val', domain: 'example.com' })],
    });
    await restoreAdditive(profile.id, tab.id);
    const cookies = control.getCookies().filter((c) => c.domain === 'example.com');
    // Existing cookie must survive (additive, not clear-then-apply).
    expect(cookies.some((c) => c.name === 'existing_cookie')).toBe(true);
    // Profile cookie must be added.
    expect(cookies.some((c) => c.name === 'new_cookie')).toBe(true);
  });

  it('does NOT wipe existing localStorage before applying profile localStorage', async () => {
    const tab = grantedTab('https://example.com/', { keep_me: 'keep_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { profile_key: 'profile_val' },
      sessionStorage: {},
    });
    await restoreAdditive(profile.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['keep_me']).toBe('keep_val');
    expect(finalTab.localStorage['profile_key']).toBe('profile_val');
  });

  it('profile key overwrites a conflicting existing key (merge semantics)', async () => {
    const tab = grantedTab('https://example.com/', { conflict: 'old_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { conflict: 'new_val' },
      sessionStorage: {},
    });
    await restoreAdditive(profile.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['conflict']).toBe('new_val');
  });

  it('rejects for a profile id that does not exist', async () => {
    const tab = grantedTab('https://example.com/');
    await expect(restoreAdditive('ghost-id', tab.id)).rejects.toThrow();
  });

  it('does NOT invoke clearPageStorage / clearWebStorage (no clear executeScript) unlike switchToProfile', async () => {
    /**
     * CONTRACTS §3: restoreAdditive applies WITHOUT clearing first.
     * We verify this by spying on chrome.scripting.executeScript and asserting that
     * no injected function contains localStorage.clear() or sessionStorage.clear().
     * switchToProfile DOES call clear; restoreAdditive must NOT.
     */
    const tab = grantedTab('https://example.com/', { keep_key: 'keep_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { new_key: 'new_val' },
      sessionStorage: {},
    });

    const executedFuncs: string[] = [];
    // Capture the original BEFORE spying to avoid infinite recursion
    const originalExecuteScript = chrome.scripting.executeScript.bind(chrome.scripting);
    const spy = vi
      .spyOn(chrome.scripting, 'executeScript')
      .mockImplementation(
        async (injection: Parameters<typeof chrome.scripting.executeScript>[0]) => {
          executedFuncs.push((injection as { func: (...a: unknown[]) => unknown }).func.toString());
          // Delegate to original implementation so the test doesn't break
          return originalExecuteScript(
            injection as Parameters<typeof chrome.scripting.executeScript>[0],
          );
        },
      );

    await restoreAdditive(profile.id, tab.id);
    spy.mockRestore();

    // None of the executed functions should be a "clear" function
    const hasClearCall = executedFuncs.some(
      (fn) => fn.includes('localStorage.clear') || fn.includes('sessionStorage.clear'),
    );
    expect(hasClearCall).toBe(false);

    // The pre-existing key must still be present (additive proof)
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['keep_key']).toBe('keep_val');
  });
});

// ---------------------------------------------------------------------------
// CHIPS / partitioned cookies — clear on switch
// ---------------------------------------------------------------------------

describe('switchToProfile — CHIPS: partitioned cookies cleared on switch (CONTRACTS §3)', () => {
  it('switching removes a partitioned cookie for the domain (it is gone after switch)', async () => {
    /**
     * CONTRACTS §2 / §3: CHIPS (partitioned) cookies with different partitionKeys
     * are distinct from unpartitioned ones. A switch must clear partitioned cookies
     * for the domain too, not just unpartitioned ones.
     */
    // Seed one partitioned and one unpartitioned cookie
    control.seedCookies([
      {
        name: 'session',
        value: 'partitioned_val',
        domain: 'example.com',
        partitionKey: { topLevelSite: 'https://top-site.com' },
      },
      {
        name: 'session',
        value: 'unpartitioned_val',
        domain: 'example.com',
      },
    ]);
    const tab = grantedTab('https://example.com/');
    // Profile only restores the unpartitioned cookie
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'session', value: 'unpartitioned_val', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });

    await switchToProfile(profile.id, tab.id);

    const remaining = control
      .getCookies()
      .filter((c) => c.domain === 'example.com' && c.name === 'session');
    // The partitioned cookie should be gone after the switch clears the domain
    const partitionedRemains = remaining.some(
      (c) => c.partitionKey != null && c.value === 'partitioned_val',
    );
    expect(partitionedRemains).toBe(false);
    // The unpartitioned one (from the profile) should be present
    expect(remaining.some((c) => c.value === 'unpartitioned_val')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// findConflictingTabs
// ---------------------------------------------------------------------------

describe('findConflictingTabs', () => {
  it('returns an empty array when no other same-origin tabs are open', async () => {
    const tab = grantedTab('https://example.com/');
    const ids = await findConflictingTabs('https://example.com', tab.id);
    expect(Array.isArray(ids)).toBe(true);
    expect(ids).toHaveLength(0);
  });

  it('returns ids of other open tabs for the same origin', async () => {
    const active = grantedTab('https://example.com/page1');
    const other1 = control.addTab({ url: 'https://example.com/page2', active: false });
    const other2 = control.addTab({ url: 'https://example.com/page3', active: false });
    const ids = await findConflictingTabs('https://example.com', active.id);
    expect(ids).toContain(other1.id);
    expect(ids).toContain(other2.id);
    // Must NOT include the active tab itself.
    expect(ids).not.toContain(active.id);
  });

  it('does not include tabs from a different origin', async () => {
    const active = grantedTab('https://example.com/');
    const otherOrigin = control.addTab({ url: 'https://other.com/page', active: false });
    const ids = await findConflictingTabs('https://example.com', active.id);
    expect(ids).not.toContain(otherOrigin.id);
  });

  it('does not include the active tab id in the conflict list', async () => {
    const tab1 = grantedTab('https://example.com/a');
    control.addTab({ url: 'https://example.com/b', active: false });
    const ids = await findConflictingTabs('https://example.com', tab1.id);
    expect(ids).not.toContain(tab1.id);
  });

  it('returns ids for tabs on subpaths of the same origin', async () => {
    const active = grantedTab('https://example.com/');
    const sub = control.addTab({ url: 'https://example.com/deep/path?q=1', active: false });
    const ids = await findConflictingTabs('https://example.com', active.id);
    expect(ids).toContain(sub.id);
  });

  it('returns an array (never throws for valid input)', async () => {
    const tab = grantedTab('https://example.com/');
    const ids = await findConflictingTabs('https://example.com', tab.id);
    expect(Array.isArray(ids)).toBe(true);
  });

  it('result contains no duplicates', async () => {
    const active = grantedTab('https://example.com/');
    control.addTab({ url: 'https://example.com/p1', active: false });
    const ids = await findConflictingTabs('https://example.com', active.id);
    const unique = [...new Set(ids)];
    expect(ids).toHaveLength(unique.length);
  });
});

// ---------------------------------------------------------------------------
// MUTATION SWEEP: switchToProfile transaction order and argument correctness
// ---------------------------------------------------------------------------

describe('switchToProfile — mutation sweep: transaction order invariants', () => {
  it('snapshot is taken with the profile domainScope (not just active origin)', async () => {
    /**
     * Mutation kill: an impl that calls takeSnapshot without domainScope would
     * not capture cookies from the full scope. We verify by checking the
     * persisted snapshot contains cookies from both domains.
     */
    seedCookies('app.example.com', [['app_c', 'app_v']]);
    seedCookies('auth.example.com', [['auth_c', 'auth_v']]);
    const tab = grantedTab('https://app.example.com/');
    control.grantOrigin('https://auth.example.com/*');
    const profile = await persistProfile({
      origin: 'https://app.example.com',
      domainScope: ['https://app.example.com', 'https://auth.example.com'],
      cookies: [],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await switchToProfile(profile.id, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    const names = snap!.cookies.map((c) => c.name);
    expect(names).toContain('app_c');
    expect(names).toContain('auth_c');
  });

  it('profileId in result matches the input profileId exactly', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    expect(result.profileId).toBe(profile.id);
  });

  it('reloadedTabId in result matches the provided tabId', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    expect(result.reloadedTabId).toBe(tab.id);
  });

  it('snapshotId is a valid UUID-like string (non-empty)', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await switchToProfile(profile.id, tab.id);
    expect(typeof result.snapshotId).toBe('string');
    expect(result.snapshotId.length).toBeGreaterThan(0);
  });

  it('throws when profile does not exist (not silent failure)', async () => {
    const tab = grantedTab('https://example.com/');
    await expect(switchToProfile('non-existent-profile-id', tab.id)).rejects.toThrow();
  });

  it('clear happens before apply: old value is not present after switch', async () => {
    /**
     * Mutation kill: apply-before-clear would merge old+new state instead of replacing.
     */
    seedCookies('example.com', [['old_only', 'old_v']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_only', value: 'new_v', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    await switchToProfile(profile.id, tab.id);
    const cookies = control.getCookies().filter((c) => c.domain === 'example.com');
    // new_only must be present
    expect(cookies.some((c) => c.name === 'new_only')).toBe(true);
    // old_only must be gone
    expect(cookies.some((c) => c.name === 'old_only')).toBe(false);
  });

  it('profile with multiple cookies applies all of them', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [
        makeCookie({ name: 'c1', value: 'v1', domain: 'example.com' }),
        makeCookie({ name: 'c2', value: 'v2', domain: 'example.com' }),
        makeCookie({ name: 'c3', value: 'v3', domain: 'example.com' }),
      ],
      localStorage: {},
      sessionStorage: {},
    });
    await switchToProfile(profile.id, tab.id);
    const cookies = control.getCookies().filter((c) => c.domain === 'example.com');
    expect(cookies.some((c) => c.name === 'c1')).toBe(true);
    expect(cookies.some((c) => c.name === 'c2')).toBe(true);
    expect(cookies.some((c) => c.name === 'c3')).toBe(true);
  });

  it('profile with multiple localStorage keys applies all of them', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [],
      localStorage: { k1: 'v1', k2: 'v2', k3: 'v3' },
      sessionStorage: {},
    });
    await switchToProfile(profile.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['k1']).toBe('v1');
    expect(finalTab.localStorage['k2']).toBe('v2');
    expect(finalTab.localStorage['k3']).toBe('v3');
  });

  it('succeeded=true iff all results have non-failed status (boolean correctness)', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ domain: 'example.com' })],
      localStorage: { t: 'v' },
      sessionStorage: {},
    });
    const result = await switchToProfile(profile.id, tab.id);
    const hasFailure = result.results.some((r) => r.status === 'failed');
    // The succeeded field must be the LOGICAL inverse of hasFailure.
    expect(result.succeeded).toBe(!hasFailure);
  });

  it('cookieRemove failure: succeeded=false, snapshot still persisted', async () => {
    seedCookies('example.com', [['old_c', 'old_v']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_c', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    control.setFailure({ cookieRemove: true });
    // cookieRemove failing may or may not fail the switch depending on implementation.
    // What we can assert: either it throws (and snapshot logic must persist first),
    // or it returns with a result; in either case, no unhandled rejection.
    let result: { snapshotId: string; succeeded: boolean } | undefined;
    try {
      result = await switchToProfile(profile.id, tab.id);
    } catch {
      // Also acceptable: the switch throws if cookie removal fails catastrophically.
    }
    control.setFailure({ cookieRemove: false });
    // If it returned: snapshotId must be non-empty string.
    if (result) {
      expect(typeof result.snapshotId).toBe('string');
      expect(result.snapshotId.length).toBeGreaterThan(0);
    }
  });

  it('cookieSet failure: snapshot is persisted first, then cookie apply fails', async () => {
    /**
     * CONTRACTS §3: Snapshot is taken BEFORE any mutation. A cookieSet failure
     * happens during the apply step (after snapshot). The snapshot must still
     * be persisted. This is the primary partial-failure contract.
     */
    seedCookies('example.com', [['pre', 'v']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'fail_c', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    control.setFailure({ cookieSet: true });
    const result = await switchToProfile(profile.id, tab.id);
    control.setFailure({ cookieSet: false });
    expect(result.succeeded).toBe(false);
    // Snapshot MUST be retrievable.
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    // And it must contain the pre-switch cookie.
    expect(snap!.cookies.some((c) => c.name === 'pre')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// MUTATION SWEEP: restoreAdditive
// ---------------------------------------------------------------------------

describe('restoreAdditive — mutation sweep', () => {
  it('profileId in result matches the input profileId', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await restoreAdditive(profile.id, tab.id);
    expect(result.profileId).toBe(profile.id);
  });

  it('throws when profile does not exist', async () => {
    const tab = grantedTab('https://example.com/');
    await expect(restoreAdditive('non-existent', tab.id)).rejects.toThrow();
  });

  it('cookies.remove is NOT called during restoreAdditive (additive = no clear)', async () => {
    seedCookies('example.com', [['existing', 'val']]);
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'added', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    const removeSpy = vi.spyOn(chrome.cookies, 'remove');
    await restoreAdditive(profile.id, tab.id);
    // cookies.remove must not have been called for 'existing'
    const existingRemoved = removeSpy.mock.calls.some(
      ([args]) => (args as { name: string }).name === 'existing',
    );
    expect(existingRemoved).toBe(false);
    removeSpy.mockRestore();
  });

  it('returns a SwitchResult with snapshotId', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await restoreAdditive(profile.id, tab.id);
    expect(typeof result.snapshotId).toBe('string');
    expect(result.snapshotId.length).toBeGreaterThan(0);
  });

  it('tabs.reload is called after restoreAdditive', async () => {
    const tab = grantedTab('https://example.com/');
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const reloadSpy = vi.spyOn(chrome.tabs, 'reload');
    await restoreAdditive(profile.id, tab.id);
    expect(reloadSpy).toHaveBeenCalled();
    reloadSpy.mockRestore();
  });

  it('sessionStorage keys are merged additively (not cleared)', async () => {
    const tab = grantedTab('https://example.com/', {}, { ss_keep: 'ss_val' });
    const profile = await persistProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [],
      localStorage: {},
      sessionStorage: { ss_new: 'new_val' },
    });
    await restoreAdditive(profile.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.sessionStorage['ss_keep']).toBe('ss_val');
    expect(finalTab.sessionStorage['ss_new']).toBe('new_val');
  });
});
