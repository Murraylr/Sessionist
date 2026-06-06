/**
 * Tests for captureWebStorage / applyWebStorage / clearWebStorage
 * (PRD §9.2, §9.6, CONTRACTS §3).
 *
 * The functions inject page-context scripts via chrome.scripting.executeScript.
 * All tests use the fakeChrome harness whose scripting.executeScript actually
 * executes the injected function against the tab's in-memory web storage.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, beforeEach } from 'vitest';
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

// ---------------------------------------------------------------------------
// captureWebStorage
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
    const tab = grantedTab(
      'https://example.com/',
      { ls1: 'lsval' },
      { ss1: 'ssval' },
    );
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({ ls1: 'lsval' });
    expect(snap.sessionStorage).toEqual({ ss1: 'ssval' });
  });

  it('returns empty objects for a tab with no web storage', async () => {
    const tab = grantedTab('https://example.com/');
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage).toEqual({});
    expect(snap.sessionStorage).toEqual({});
  });

  it('requires host permission — throws without a granted origin', async () => {
    // Deliberately do NOT grant.
    control.addTab({ url: 'https://no-grant.com/', id: 50 });
    await expect(captureWebStorage(50)).rejects.toThrow();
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
  });

  it('preserves keys with dots and slashes', async () => {
    const tab = grantedTab('https://example.com/', { 'my.key/1': 'val' });
    const snap = await captureWebStorage(tab.id);
    expect(snap.localStorage['my.key/1']).toBe('val');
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

  it('requires host permission — throws without a granted origin', async () => {
    control.addTab({ url: 'https://no-grant.com/', id: 51 });
    await expect(
      applyWebStorage(51, { localStorage: { x: '1' }, sessionStorage: {} }),
    ).rejects.toThrow();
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

  it('requires host permission — throws without a granted origin', async () => {
    control.addTab({ url: 'https://no-grant.com/', id: 52 });
    await expect(clearWebStorage(52)).rejects.toThrow();
  });
});
