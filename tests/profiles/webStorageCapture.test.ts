/**
 * Tests for captureWebStorage / applyWebStorage / clearWebStorage
 * (PRD §9.2, §9.6, CONTRACTS §3).
 *
 * The functions inject page-context scripts via chrome.scripting.executeScript.
 * All tests use the fakeChrome harness whose scripting.executeScript actually
 * executes the injected function against the tab's in-memory web storage.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 *
 * SEAM NOTE: fakeChrome always has 'activeTab' in installPermissions, so a
 * missing grantedOrigin alone does not cause executeScript to throw. To test
 * error propagation from a failing executeScript, use control.setFailure({
 * executeScript: true }) which injects a real error from the fake API.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import {
  captureWebStorage,
  applyWebStorage,
  clearWebStorage,
} from '@/services/capture/webStorageCapture';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function grantedTab(url: string, ls: Record<string, string> = {}, ss: Record<string, string> = {}) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls, sessionStorage: ss });
}

beforeEach(() => {
  control.reset();
});

// ---------------------------------------------------------------------------
// captureWebStorage — basic capture
// ---------------------------------------------------------------------------

describe('captureWebStorage — basic capture', () => {
  it('returns an object with localStorage and sessionStorage keys', async () => {
    const tab = grantedTab('https://example.com/', { a: '1' }, { b: '2' });
    const snap = await captureWebStorage(tab.id);
    expect(snap).toHaveProperty('localStorage');
    expect(snap).toHaveProperty('sessionStorage');
  });

  it('captures localStorage key-value pairs from the tab', async () => {
    const tab = grantedTab('https://example.com/', { token: 'abc', user: 'alice' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({ token: 'abc', user: 'alice' });
  });

  it('captures sessionStorage key-value pairs from the tab', async () => {
    const tab = grantedTab('https://example.com/', {}, { csrf: 'xyz789' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.sessionStorage).toEqual({ csrf: 'xyz789' });
  });

  it('captures both stores together without mixing them', async () => {
    const tab = grantedTab('https://example.com/', { ls1: 'lsval' }, { ss1: 'ssval' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({ ls1: 'lsval' });
    expect(snap.sessionStorage).toEqual({ ss1: 'ssval' });
    // Mutation kill: localStorage must not contain sessionStorage keys
    expect('ss1' in snap.localStorage).toBe(false);
    // Mutation kill: sessionStorage must not contain localStorage keys
    expect('ls1' in snap.sessionStorage).toBe(false);
  });

  it('returns empty objects for a tab with no web storage', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({});
    expect(snap.sessionStorage).toEqual({});
  });

  it('propagates executeScript failure — throws when executeScript fails (permission or API error)', async () => {
    /**
     * SEAM: fakeChrome activeTab always prevents the host-permission throw, but
     * control.setFailure({ executeScript: true }) injects an error at the API level.
     * This test kills mutations that swallow executeScript errors.
     */
    const tab = grantedTab('https://example.com/');
    control.setFailure({ executeScript: true });
    await expect(captureWebStorage(tab.id)).rejects.toThrow();
    control.setFailure({ executeScript: false });
  });

  it('result.localStorage is a plain object (not undefined/null)', async () => {
    const tab = grantedTab('https://example.com/', { x: 'y' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).not.toBeNull();
    expect(snap.localStorage).not.toBeUndefined();
    expect(typeof snap.localStorage).toBe('object');
  });

  it('result.sessionStorage is a plain object (not undefined/null)', async () => {
    const tab = grantedTab('https://example.com/', {}, { x: 'y' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.sessionStorage).not.toBeNull();
    expect(snap.sessionStorage).not.toBeUndefined();
    expect(typeof snap.sessionStorage).toBe('object');
  });

  it('multiple keys all captured (not just the first)', async () => {
    const tab = grantedTab('https://example.com/', { a: '1', b: '2', c: '3', d: '4', e: '5' }, {});
    const snap = await captureWebStorage(tab.id);
    expect(Object.keys(snap.localStorage)).toHaveLength(5);
    expect(snap.localStorage['a']).toBe('1');
    expect(snap.localStorage['e']).toBe('5');
  });
});

describe('captureWebStorage — round-trip with various value types', () => {
  it('preserves values with special characters', async () => {
    const tab = grantedTab('https://example.com/', {
      json: '{"a":1}',
      url: 'https://sub.example.com/path?q=1&r=2',
    });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['json']).toBe('{"a":1}');
    expect(snap.localStorage['url']).toBe('https://sub.example.com/path?q=1&r=2');
  });

  it('preserves empty-string values', async () => {
    const tab = grantedTab('https://example.com/', { emptyKey: '' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['emptyKey']).toBe('');
    // Mutation kill: '' is different from undefined
    expect(snap.localStorage['emptyKey']).not.toBeUndefined();
  });

  it('preserves keys with dots and slashes', async () => {
    const tab = grantedTab('https://example.com/', { 'my.key/1': 'val' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['my.key/1']).toBe('val');
  });

  it('preserves unicode values', async () => {
    const tab = grantedTab('https://example.com/', { emoji: '🔑', arabic: 'مرحبا' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['emoji']).toBe('🔑');
    expect(snap.localStorage['arabic']).toBe('مرحبا');
  });

  it('values are strings not other types', async () => {
    const tab = grantedTab('https://example.com/', { num: '42', bool: 'true' });
    const snap = await captureWebStorage(tab.id);
    expect(typeof snap.localStorage['num']).toBe('string');
    expect(typeof snap.localStorage['bool']).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// captureWebStorage — uses executeScript (not direct storage access)
// ---------------------------------------------------------------------------

describe('captureWebStorage — delegates to executeScript (structural)', () => {
  it('calls chrome.scripting.executeScript exactly once per capture', async () => {
    const tab = grantedTab('https://example.com/', { x: 'y' });
    const spy = vi.spyOn(chrome.scripting, 'executeScript');
    await captureWebStorage(tab.id);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('executeScript is called with the correct tabId', async () => {
    const tab = grantedTab('https://example.com/');
    const spy = vi.spyOn(chrome.scripting, 'executeScript');
    await captureWebStorage(tab.id);
    const call = spy.mock.calls[0]![0] as { target: { tabId: number } };
    expect(call.target.tabId).toBe(tab.id);
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// applyWebStorage
// ---------------------------------------------------------------------------

describe('applyWebStorage', () => {
  it('writes localStorage entries into the tab', async () => {
    const tab = grantedTab('https://example.com/');
    await applyWebStorage(tab.id, { localStorage: { tok: 'applied' }, sessionStorage: {} });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['tok']).toBe('applied');
  });

  it('writes sessionStorage entries into the tab', async () => {
    const tab = grantedTab('https://example.com/');
    await applyWebStorage(tab.id, { localStorage: {}, sessionStorage: { csrf: 'c1' } });
    const snap = await captureWebStorage(tab.id);
    expect(snap.sessionStorage['csrf']).toBe('c1');
  });

  it('applies both stores in one call', async () => {
    const tab = grantedTab('https://example.com/');
    await applyWebStorage(tab.id, {
      localStorage: { ls: 'lv' },
      sessionStorage: { ss: 'sv' },
    });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['ls']).toBe('lv');
    expect(snap.sessionStorage['ss']).toBe('sv');
  });

  it('full round-trip: capture → apply to blank tab → re-capture gives same data', async () => {
    const src = grantedTab('https://example.com/', { k: 'v1' }, { m: 'n2' });
    const snap = await captureWebStorage(src.id);

    const dst = grantedTab('https://example.com/');
    await applyWebStorage(dst.id, snap);
    const snap2 = await captureWebStorage(dst.id);
    expect(snap2.localStorage).toEqual(snap.localStorage);
    expect(snap2.sessionStorage).toEqual(snap.sessionStorage);
  });

  it('does not erase existing keys not present in the applied snapshot (additive, not replace)', async () => {
    const tab = grantedTab('https://example.com/', { pre: 'existing' });
    await applyWebStorage(tab.id, { localStorage: { tok: 'new' }, sessionStorage: {} });
    const snap = await captureWebStorage(tab.id);
    // Apply is additive (merge), not a full replace; pre-existing key survives.
    expect(snap.localStorage['pre']).toBe('existing');
    expect(snap.localStorage['tok']).toBe('new');
  });

  it('overwrites an existing key value when the applied snapshot has that key', async () => {
    /**
     * Mutation kill: a mutation that skips applying when key already exists would
     * leave the old value, which is wrong. The new value must win.
     */
    const tab = grantedTab('https://example.com/', { conflict: 'old_val' });
    await applyWebStorage(tab.id, { localStorage: { conflict: 'new_val' }, sessionStorage: {} });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['conflict']).toBe('new_val');
  });

  it('propagates executeScript failure — throws when executeScript fails', async () => {
    const tab = grantedTab('https://example.com/');
    control.setFailure({ executeScript: true });
    await expect(
      applyWebStorage(tab.id, { localStorage: { x: '1' }, sessionStorage: {} }),
    ).rejects.toThrow();
    control.setFailure({ executeScript: false });
  });

  it('applyWebStorage applies localStorage keys to the correct tab (not a different tab)', async () => {
    const tab1 = grantedTab('https://example.com/', { orig1: 'v1' });
    const tab2 = grantedTab('https://example.com/', { orig2: 'v2' });
    await applyWebStorage(tab1.id, { localStorage: { injected: 'into-tab1' }, sessionStorage: {} });
    const snap1 = await captureWebStorage(tab1.id);
    const snap2 = await captureWebStorage(tab2.id);
    expect(snap1.localStorage['injected']).toBe('into-tab1');
    // Mutation kill: must not inject into tab2
    expect(snap2.localStorage['injected']).toBeUndefined();
  });

  it('applies multiple sessionStorage keys', async () => {
    const tab = grantedTab('https://example.com/');
    await applyWebStorage(tab.id, {
      localStorage: {},
      sessionStorage: { a: '1', b: '2', c: '3' },
    });
    const snap = await captureWebStorage(tab.id);
    expect(snap.sessionStorage['a']).toBe('1');
    expect(snap.sessionStorage['b']).toBe('2');
    expect(snap.sessionStorage['c']).toBe('3');
  });

  it('applies empty snapshot without error (no-op for both stores)', async () => {
    const tab = grantedTab('https://example.com/', { keep: 'me' });
    await applyWebStorage(tab.id, { localStorage: {}, sessionStorage: {} });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['keep']).toBe('me');
  });

  it('delegates to executeScript with the correct tabId', async () => {
    const tab = grantedTab('https://example.com/');
    const spy = vi.spyOn(chrome.scripting, 'executeScript');
    await applyWebStorage(tab.id, { localStorage: { x: '1' }, sessionStorage: {} });
    const call = spy.mock.calls[0]![0] as { target: { tabId: number } };
    expect(call.target.tabId).toBe(tab.id);
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// clearWebStorage
// ---------------------------------------------------------------------------

describe('clearWebStorage', () => {
  it('removes all localStorage entries from the tab', async () => {
    const tab = grantedTab('https://example.com/', { a: '1', b: '2' });
    await clearWebStorage(tab.id);
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({});
  });

  it('removes all sessionStorage entries from the tab', async () => {
    const tab = grantedTab('https://example.com/', {}, { x: 'y' });
    await clearWebStorage(tab.id);
    const snap = await captureWebStorage(tab.id);
    expect(snap.sessionStorage).toEqual({});
  });

  it('clears both stores together', async () => {
    const tab = grantedTab('https://example.com/', { ls: '1' }, { ss: '2' });
    await clearWebStorage(tab.id);
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({});
    expect(snap.sessionStorage).toEqual({});
  });

  it('is idempotent — clearing an already-empty tab does not throw', async () => {
    const tab = grantedTab('https://example.com/');
    await expect(clearWebStorage(tab.id)).resolves.not.toThrow();
  });

  it('propagates executeScript failure — throws when executeScript fails', async () => {
    const tab = grantedTab('https://example.com/');
    control.setFailure({ executeScript: true });
    await expect(clearWebStorage(tab.id)).rejects.toThrow();
    control.setFailure({ executeScript: false });
  });

  it('clears only the target tab (not other tabs)', async () => {
    const tab1 = grantedTab('https://example.com/', { keep_in_tab2: 'v' });
    const tab2 = grantedTab('https://example.com/', { keep_in_tab2: 'v' });
    await clearWebStorage(tab1.id);
    // tab2 must be unaffected
    const snap2 = await captureWebStorage(tab2.id);
    expect(snap2.localStorage['keep_in_tab2']).toBe('v');
  });

  it('clears multiple keys (not just the first)', async () => {
    const tab = grantedTab('https://example.com/', { a: '1', b: '2', c: '3' }, { x: 'y' });
    await clearWebStorage(tab.id);
    const snap = await captureWebStorage(tab.id);
    expect(Object.keys(snap.localStorage)).toHaveLength(0);
    expect(Object.keys(snap.sessionStorage)).toHaveLength(0);
  });

  it('delegates to executeScript with the correct tabId', async () => {
    const tab = grantedTab('https://example.com/', { k: 'v' });
    const spy = vi.spyOn(chrome.scripting, 'executeScript');
    await clearWebStorage(tab.id);
    const call = spy.mock.calls[0]![0] as { target: { tabId: number } };
    expect(call.target.tabId).toBe(tab.id);
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Interaction: clear then apply (the switch sequence core)
// ---------------------------------------------------------------------------

describe('clearWebStorage then applyWebStorage (switch core)', () => {
  it('clear-then-apply replaces old state with new state entirely', async () => {
    const tab = grantedTab('https://example.com/', { old_key: 'old_val' }, { old_ss: 'old_ss_v' });
    await clearWebStorage(tab.id);
    await applyWebStorage(tab.id, {
      localStorage: { new_key: 'new_val' },
      sessionStorage: { new_ss: 'new_ss_v' },
    });
    const snap = await captureWebStorage(tab.id);
    // New state present
    expect(snap.localStorage['new_key']).toBe('new_val');
    expect(snap.sessionStorage['new_ss']).toBe('new_ss_v');
    // Old state gone
    expect(snap.localStorage['old_key']).toBeUndefined();
    expect(snap.sessionStorage['old_ss']).toBeUndefined();
  });

  it('applyWebStorage alone (additive) leaves old keys alongside new ones', async () => {
    const tab = grantedTab('https://example.com/', { existing: 'keep_me' });
    await applyWebStorage(tab.id, { localStorage: { new_key: 'new_val' }, sessionStorage: {} });
    const snap = await captureWebStorage(tab.id);
    // Both must coexist
    expect(snap.localStorage['existing']).toBe('keep_me');
    expect(snap.localStorage['new_key']).toBe('new_val');
  });
});
