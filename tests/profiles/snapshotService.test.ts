/**
 * Tests for snapshotService: takeSnapshot and restoreSnapshotAsSwitch.
 * PRD §8 (principle 5 — snapshot before destructive), §9.2, CONTRACTS §3.
 *
 * REVISED: avoids control.reset() mid-test (it clears chrome.storage.local,
 * losing persisted snapshots). Instead, cookies are cleared via the real
 * cookie API to simulate state changes without losing storage.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import { takeSnapshot, restoreSnapshotAsSwitch } from '@/services/profiles/snapshotService';
import { getSnapshot } from '@/services/storage/profileRepository';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function grantedTab(url: string, ls: Record<string, string> = {}, ss: Record<string, string> = {}) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls, sessionStorage: ss });
}

function seedOriginCookies(domain: string, pairs: Array<[string, string]>) {
  control.seedCookies(pairs.map(([name, value]) => ({ name, value, domain })));
}

// ---------------------------------------------------------------------------
// takeSnapshot — shape
// ---------------------------------------------------------------------------

describe('takeSnapshot — shape guarantees', () => {
  it('returns a Snapshot with a unique string id', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(typeof snap.id).toBe('string');
    expect(snap.id.length).toBeGreaterThan(0);
  });

  it('ids are unique across two snapshots', async () => {
    const tab = grantedTab('https://example.com/');
    const a = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const b = await takeSnapshot('https://example.com', tab.id, 'pre-clear');
    expect(a.id).not.toBe(b.id);
  });

  it('sets createdAt to an ISO 8601 timestamp', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(snap.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(Number.isNaN(new Date(snap.createdAt).getTime())).toBe(false);
  });

  it('records the supplied reason', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(snap.reason).toBe('pre-switch');
  });

  it('records the active origin', async () => {
    const tab = grantedTab('https://staging.example.com/');
    const snap = await takeSnapshot('https://staging.example.com', tab.id, 'pre-switch');
    expect(snap.origin).toBe('https://staging.example.com');
  });

  it('domainScope is an array containing at least the origin', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(Array.isArray(snap.domainScope)).toBe(true);
    expect(snap.domainScope).toContain('https://example.com');
  });
});

// ---------------------------------------------------------------------------
// takeSnapshot — captures current state
// ---------------------------------------------------------------------------

describe('takeSnapshot — captures current state', () => {
  it('captures cookies present for the origin', async () => {
    seedOriginCookies('example.com', [
      ['sess', 'abc'],
      ['pref', 'dark'],
    ]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const names = snap.cookies.map((c) => c.name);
    expect(names).toContain('sess');
    expect(names).toContain('pref');
  });

  it('captures localStorage from the active tab', async () => {
    const tab = grantedTab('https://example.com/', { token: 'tok1', lang: 'en' });
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(snap.localStorage['token']).toBe('tok1');
    expect(snap.localStorage['lang']).toBe('en');
  });

  it('captures sessionStorage from the active tab', async () => {
    const tab = grantedTab('https://example.com/', {}, { csrf: 'csrf-snap' });
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(snap.sessionStorage['csrf']).toBe('csrf-snap');
  });

  it('empty tab gives empty maps (not undefined)', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(snap.localStorage).toEqual({});
    expect(snap.sessionStorage).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// takeSnapshot — persisted to repository (PRD §8 principle 5)
// ---------------------------------------------------------------------------

describe('takeSnapshot — persists to profileRepository', () => {
  it('snapshot is retrievable from storage by id after takeSnapshot', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const retrieved = await getSnapshot(snap.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(snap.id);
  });

  it('persisted snapshot has same cookies as returned snapshot', async () => {
    seedOriginCookies('example.com', [['persisted_cookie', 'pval']]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const retrieved = await getSnapshot(snap.id);
    const names = retrieved!.cookies.map((c) => c.name);
    expect(names).toContain('persisted_cookie');
  });

  it('persisted snapshot has same localStorage as returned snapshot', async () => {
    const tab = grantedTab('https://example.com/', { persist_key: 'persist_val' });
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const retrieved = await getSnapshot(snap.id);
    expect(retrieved!.localStorage['persist_key']).toBe('persist_val');
  });
});

// ---------------------------------------------------------------------------
// restoreSnapshotAsSwitch — returns SwitchResult
// ---------------------------------------------------------------------------

describe('restoreSnapshotAsSwitch — returns SwitchResult', () => {
  it('returns an object with profileId, snapshotId, results, and succeeded fields', async () => {
    const tab = grantedTab('https://example.com/');
    seedOriginCookies('example.com', [['s', 'v']]);
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    expect(result).toHaveProperty('snapshotId');
    expect(result).toHaveProperty('results');
    expect(result).toHaveProperty('succeeded');
    expect(Array.isArray(result.results)).toBe(true);
  });

  it('succeeded is true when no store failed', async () => {
    const tab = grantedTab('https://example.com/', { k: 'v' });
    seedOriginCookies('example.com', [['s', 'v']]);
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    expect(result.succeeded).toBe(true);
  });

  it('restores cookies from the snapshot back to the cookie store', async () => {
    /**
     * FIXED: Do NOT use control.reset() here — it would clear chrome.storage.local
     * and lose the persisted snapshot. Instead, manually clear cookies via the
     * cookie API to simulate a different state, keeping storage intact.
     */
    seedOriginCookies('example.com', [['original_cookie', 'original_val']]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');

    // Simulate state change: remove cookies without touching storage.
    const toRemove = control.getCookies().filter((c) => c.domain === 'example.com');
    for (const c of toRemove) {
      const url = `${c.secure ? 'https' : 'http'}://${c.domain.replace(/^\./, '')}${c.path}`;
      await chrome.cookies.remove({ url, name: c.name });
    }
    // Verify cookies are cleared.
    expect(control.getCookies().filter((c) => c.domain === 'example.com')).toHaveLength(0);

    // Restore from snapshot.
    await restoreSnapshotAsSwitch(snap.id, tab.id);
    const stored = control.getCookies().filter((c) => c.domain === 'example.com');
    expect(stored.some((c) => c.name === 'original_cookie')).toBe(true);
  });

  it('restores localStorage from the snapshot into the tab', async () => {
    const tab = grantedTab('https://example.com/', { restore_key: 'restore_val' });
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');

    // Wipe the tab's storage.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        window.localStorage.clear();
      },
    });

    await restoreSnapshotAsSwitch(snap.id, tab.id);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['restore_key']).toBe('restore_val');
  });

  it('rejects with an error for a non-existent snapshotId', async () => {
    const tab = grantedTab('https://example.com/');
    await expect(restoreSnapshotAsSwitch('does-not-exist', tab.id)).rejects.toThrow();
  });

  it('results array has at least one StoreResult entry', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    expect(result.results.length).toBeGreaterThan(0);
    for (const r of result.results) {
      expect(r).toHaveProperty('store');
      expect(r).toHaveProperty('status');
    }
  });
});

// ---------------------------------------------------------------------------
// MUTATION SWEEP: restoreSnapshotAsSwitch
// ---------------------------------------------------------------------------

describe('restoreSnapshotAsSwitch — mutation sweep', () => {
  it('reloadedTabId matches the provided tabId', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    expect(result.reloadedTabId).toBe(tab.id);
  });

  it('cookies result has status applied when restore succeeds', async () => {
    seedOriginCookies('example.com', [['c', 'v']]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    const cookiesResult = result.results.find((r) => r.store === 'cookies');
    expect(cookiesResult).toBeDefined();
    expect(cookiesResult!.status).toBe('applied');
  });

  it('localStorage result has status applied when restore succeeds', async () => {
    const tab = grantedTab('https://example.com/', { k: 'v' });
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    const lsResult = result.results.find((r) => r.store === 'localStorage');
    expect(lsResult).toBeDefined();
    expect(lsResult!.status).toBe('applied');
  });

  it('succeeded=false when cookieSet fails', async () => {
    seedOriginCookies('example.com', [['c', 'v']]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    control.setFailure({ cookieSet: true });
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    control.setFailure({ cookieSet: false });
    expect(result.succeeded).toBe(false);
  });

  it('cookies StoreResult is failed when cookieSet fails', async () => {
    seedOriginCookies('example.com', [['c', 'v']]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    control.setFailure({ cookieSet: true });
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    control.setFailure({ cookieSet: false });
    const cookiesResult = result.results.find((r) => r.store === 'cookies');
    expect(cookiesResult!.status).toBe('failed');
  });

  it('tabs.reload is called with the correct tabId', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const reloadSpy = vi.spyOn(chrome.tabs, 'reload');
    await restoreSnapshotAsSwitch(snap.id, tab.id);
    expect(reloadSpy).toHaveBeenCalled();
    const calledWithTab = reloadSpy.mock.calls.some(([id]) => id === tab.id);
    expect(calledWithTab).toBe(true);
    reloadSpy.mockRestore();
  });

  it('all statuses in results are from the valid enum', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const result = await restoreSnapshotAsSwitch(snap.id, tab.id);
    const valid = new Set(['applied', 'cleared', 'skipped', 'failed', 'not-captured']);
    for (const r of result.results) {
      expect(valid.has(r.status)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// MUTATION SWEEP: takeSnapshot
// ---------------------------------------------------------------------------

describe('takeSnapshot — mutation sweep: argument usage', () => {
  it('origin is recorded exactly as passed (not normalized)', async () => {
    const tab = grantedTab('https://staging.example.com/');
    const snap = await takeSnapshot('https://staging.example.com', tab.id, 'pre-switch');
    // Mutation kill: recording the wrong origin (e.g. from tab.url instead of param)
    expect(snap.origin).toBe('https://staging.example.com');
  });

  it('without domainScope param, domainScope defaults to include the origin', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    expect(snap.domainScope).toContain('https://example.com');
  });

  it('snapshot captures zero cookies when there are none for the domain', async () => {
    const tab = grantedTab('https://empty.com/');
    const snap = await takeSnapshot('https://empty.com', tab.id, 'pre-switch');
    expect(snap.cookies).toHaveLength(0);
  });

  it('snapshot preserves the exact cookie values (not stale or cached)', async () => {
    seedOriginCookies('example.com', [['sess', 'value_at_snapshot_time']]);
    const tab = grantedTab('https://example.com/');
    const snap = await takeSnapshot('https://example.com', tab.id, 'pre-switch');
    const c = snap.cookies.find((x) => x.name === 'sess');
    expect(c!.value).toBe('value_at_snapshot_time');
  });
});
