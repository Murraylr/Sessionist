/**
 * Tests for captureService.captureProfile and resolveDomainScope (PRD §9.2,
 * CONTRACTS §3). All tests start failing (NotImplementedError) and must pass
 * only after a correct implementation.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import { captureProfile, resolveDomainScope } from '@/services/profiles/captureService';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Seed a tab with localStorage / sessionStorage and grant the origin. */
function makeTab(url: string, ls: Record<string, string> = {}, ss: Record<string, string> = {}) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls, sessionStorage: ss });
}

// ---------------------------------------------------------------------------
// resolveDomainScope
// ---------------------------------------------------------------------------

describe('resolveDomainScope', () => {
  it('returns an array containing at least the active origin', async () => {
    const scope = await resolveDomainScope('https://example.com');
    expect(Array.isArray(scope)).toBe(true);
    expect(scope.length).toBeGreaterThanOrEqual(1);
    expect(scope).toContain('https://example.com');
  });

  it('is idempotent — same origin gives same scope on repeated calls', async () => {
    const a = await resolveDomainScope('https://app.example.com');
    const b = await resolveDomainScope('https://app.example.com');
    expect(a).toEqual(b);
    // Sorted comparison to ensure order-independent idempotency
    expect([...a].sort()).toEqual([...b].sort());
  });

  it('result contains no duplicate origins (deduplication)', async () => {
    const scope = await resolveDomainScope('https://example.com');
    // Each origin should appear exactly once
    const unique = [...new Set(scope)];
    expect(scope).toHaveLength(unique.length);
    // And the origin itself must be present exactly once
    const count = scope.filter((o) => o === 'https://example.com').length;
    expect(count).toBe(1);
  });

  it('different origins give different scopes', async () => {
    const a = await resolveDomainScope('https://alpha.com');
    const b = await resolveDomainScope('https://beta.com');
    // At minimum each contains its own origin; they should differ.
    expect(a).toContain('https://alpha.com');
    expect(b).toContain('https://beta.com');
    expect(a).not.toEqual(b);
  });
});

// ---------------------------------------------------------------------------
// captureProfile — basic shape guarantees
// ---------------------------------------------------------------------------

describe('captureProfile — shape guarantees (CONTRACTS §3)', () => {
  it('returns a Profile with a unique string id', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'test', tabId: tab.id });
    expect(typeof p.id).toBe('string');
    expect(p.id.length).toBeGreaterThan(0);
  });

  it('assigns unique ids across two captures', async () => {
    const tab = makeTab('https://example.com/');
    const a = await captureProfile({ name: 'a', tabId: tab.id });
    const b = await captureProfile({ name: 'b', tabId: tab.id });
    expect(a.id).not.toBe(b.id);
  });

  it('sets the supplied name on the profile', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'staging-admin', tabId: tab.id });
    expect(p.name).toBe('staging-admin');
  });

  it('sets createdAt and updatedAt as ISO 8601 strings', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'ts-test', tabId: tab.id });
    expect(() => new Date(p.createdAt)).not.toThrow();
    expect(() => new Date(p.updatedAt)).not.toThrow();
    expect(p.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(p.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('sizeBytes is a positive number', async () => {
    const tab = makeTab('https://example.com/');
    control.seedCookies([{ name: 'session', value: 'abc', domain: 'example.com' }]);
    const p = await captureProfile({ name: 'sz', tabId: tab.id });
    expect(typeof p.sizeBytes).toBe('number');
    expect(p.sizeBytes).toBeGreaterThan(0);
  });

  it('sets origin to the tab active origin', async () => {
    const tab = makeTab('https://example.com/app');
    const p = await captureProfile({ name: 'origin-test', tabId: tab.id });
    expect(p.origin).toBe('https://example.com');
  });

  it('sets domainScope to an array including the active origin', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'scope', tabId: tab.id });
    expect(Array.isArray(p.domainScope)).toBe(true);
    expect(p.domainScope).toContain('https://example.com');
  });
});

// ---------------------------------------------------------------------------
// captureProfile — cookie capture
// ---------------------------------------------------------------------------

describe('captureProfile — cookie capture (CONTRACTS §3)', () => {
  it('captures cookies from the active origin domain', async () => {
    control.seedCookies([
      { name: 'session', value: 'abc123', domain: 'example.com', path: '/' },
      { name: 'pref', value: 'dark', domain: 'example.com', path: '/' },
    ]);
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'cookies', tabId: tab.id });
    const names = p.cookies.map((c) => c.name);
    expect(names).toContain('session');
    expect(names).toContain('pref');
  });

  it('does not include cookies from an unrelated domain', async () => {
    control.seedCookies([
      { name: 'mine', value: '1', domain: 'example.com' },
      { name: 'theirs', value: '2', domain: 'other.com' },
    ]);
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'no-cross', tabId: tab.id });
    const names = p.cookies.map((c) => c.name);
    expect(names).toContain('mine');
    expect(names).not.toContain('theirs');
  });

  it('captures cookies across domainScope when extraOrigins supplied', async () => {
    control.seedCookies([
      { name: 'app_token', value: 'at', domain: 'app.example.com' },
      { name: 'auth_token', value: 'au', domain: 'auth.example.com' },
    ]);
    const tab = makeTab('https://app.example.com/');
    control.grantOrigin('https://auth.example.com/*');
    const p = await captureProfile({
      name: 'sso',
      tabId: tab.id,
      extraOrigins: ['https://auth.example.com'],
    });
    const names = p.cookies.map((c) => c.name);
    expect(names).toContain('app_token');
    expect(names).toContain('auth_token');
  });

  it('includes extraOrigins in domainScope', async () => {
    const tab = makeTab('https://app.example.com/');
    control.grantOrigin('https://auth.example.com/*');
    const p = await captureProfile({
      name: 'scope-extra',
      tabId: tab.id,
      extraOrigins: ['https://auth.example.com'],
    });
    expect(p.domainScope).toContain('https://app.example.com');
    expect(p.domainScope).toContain('https://auth.example.com');
  });

  it('preserves all cookie fields (name, value, domain, path, secure, httpOnly, sameSite)', async () => {
    control.seedCookies([
      {
        name: 'full',
        value: 'xyz',
        domain: 'example.com',
        path: '/secure',
        secure: true,
        httpOnly: true,
        sameSite: 'strict',
      },
    ]);
    const tab = makeTab('https://example.com/secure');
    const p = await captureProfile({ name: 'fields', tabId: tab.id });
    const c = p.cookies.find((x) => x.name === 'full');
    expect(c).toBeDefined();
    expect(c!.value).toBe('xyz');
    expect(c!.path).toBe('/secure');
    expect(c!.secure).toBe(true);
    expect(c!.httpOnly).toBe(true);
    expect(c!.sameSite).toBe('strict');
  });
});

// ---------------------------------------------------------------------------
// captureProfile — web storage (via executeScript)
// ---------------------------------------------------------------------------

describe('captureProfile — web storage capture (CONTRACTS §3)', () => {
  it('captures localStorage from the active tab', async () => {
    const tab = makeTab('https://example.com/', { token: 'my-token', user: 'alice' });
    const p = await captureProfile({ name: 'ls', tabId: tab.id });
    expect(p.localStorage['token']).toBe('my-token');
    expect(p.localStorage['user']).toBe('alice');
  });

  it('captures sessionStorage from the active tab', async () => {
    const tab = makeTab('https://example.com/', {}, { csrfToken: 'csrf123' });
    const p = await captureProfile({ name: 'ss', tabId: tab.id });
    expect(p.sessionStorage['csrfToken']).toBe('csrf123');
  });

  it('captures both localStorage and sessionStorage together', async () => {
    const tab = makeTab('https://example.com/', { ls_key: 'ls_val' }, { ss_key: 'ss_val' });
    const p = await captureProfile({ name: 'both', tabId: tab.id });
    expect(p.localStorage['ls_key']).toBe('ls_val');
    expect(p.sessionStorage['ss_key']).toBe('ss_val');
  });

  it('empty web storage yields empty objects (not null/undefined)', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'empty', tabId: tab.id });
    expect(p.localStorage).toEqual({});
    expect(p.sessionStorage).toEqual({});
  });

  it('requires host permission for executeScript — capture without grant throws', async () => {
    // Do NOT grant the origin. The fake scripting API will throw a permission error.
    control.addTab({ url: 'https://no-permission.com/', id: 99 });
    // captureProfile must propagate the permission error rather than silently skipping.
    await expect(captureProfile({ name: 'no-perm', tabId: 99 })).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// captureProfile — UnsupportedStoreNotice for IndexedDB (CONTRACTS §3)
// ---------------------------------------------------------------------------

describe('captureProfile — IndexedDB notice (CONTRACTS §3 / PRD §9.2)', () => {
  it('includes an UnsupportedStoreNotice with store=indexedDB', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'idb', tabId: tab.id });
    expect(Array.isArray(p.unsupportedStores)).toBe(true);
    const notice = p.unsupportedStores!.find((n) => n.store === 'indexedDB');
    expect(notice).toBeDefined();
  });

  it('the indexedDB notice reason explicitly mentions IndexedDB', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'idb-reason', tabId: tab.id });
    const notice = p.unsupportedStores!.find((n) => n.store === 'indexedDB');
    expect(typeof notice!.reason).toBe('string');
    expect(notice!.reason.length).toBeGreaterThan(0);
    // The reason must explicitly mention IndexedDB — a generic "not supported" is not enough
    expect(notice!.reason).toMatch(/IndexedDB/i);
  });
});

// ---------------------------------------------------------------------------
// captureProfile — multi-domain SSO web-storage disclosure
// ---------------------------------------------------------------------------

describe('captureProfile — non-active origin web storage disclosure (CONTRACTS §3 / §13.6)', () => {
  it('web storage for non-active extraOrigins is disclosed as not-captured (never silently dropped)', async () => {
    // Only the active tab origin has web storage; the extra origin cannot have
    // its web storage captured (different origin = different JS execution context).
    const tab = makeTab('https://app.example.com/', { active_token: '123' });
    control.grantOrigin('https://auth.example.com/*');
    const p = await captureProfile({
      name: 'multi-domain',
      tabId: tab.id,
      extraOrigins: ['https://auth.example.com'],
    });
    // The profile's localStorage/sessionStorage belongs to the active origin only.
    // The non-active origin must be disclosed, not silently skipped.
    // Disclosure may appear either as an UnsupportedStoreNotice or a separate
    // per-origin field — we check the invariant: profile must acknowledge the
    // limitation explicitly.
    const hasDisclosure =
      p.unsupportedStores?.some((n) => n.reason.toLowerCase().includes('auth.example.com')) ||
      p.unsupportedStores?.some((n) => n.store === 'localStorage' || n.store === 'sessionStorage');
    expect(hasDisclosure).toBe(true);
  });
});
