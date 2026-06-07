/**
 * Tests for captureService.captureProfile and resolveDomainScope (PRD §9.2,
 * CONTRACTS §3). All tests start failing (NotImplementedError) and must pass
 * only after a correct implementation.
 *
 * SEAM NOTE: fakeChrome always has 'activeTab' in installPermissions, so a
 * missing grantedOrigin alone does NOT cause executeScript to throw. Use
 * control.setFailure({ executeScript: true }) to inject an executeScript failure.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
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

beforeEach(() => {
  control.reset();
});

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

  it('propagates executeScript failure — throws when scripting fails', async () => {
    /**
     * SEAM NOTE: fakeChrome always has 'activeTab' in installPermissions, so a
     * missing grantedOrigin alone does not cause executeScript to throw. Using
     * control.setFailure({ executeScript: true }) injects a real API error, which
     * kills mutations that silently swallow captureWebStorage errors.
     */
    const tab = makeTab('https://example.com/');
    control.setFailure({ executeScript: true });
    await expect(captureProfile({ name: 'exec-fail', tabId: tab.id })).rejects.toThrow();
    control.setFailure({ executeScript: false });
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

// ---------------------------------------------------------------------------
// MUTATION SWEEP: captureProfile edge cases and argument verification
// ---------------------------------------------------------------------------

describe('captureProfile — mutation sweep: id uniqueness and field correctness', () => {
  it('id is a non-empty string (not null, not 0, not "")', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'id-check', tabId: tab.id });
    expect(p.id).toBeTruthy();
    expect(typeof p.id).toBe('string');
  });

  it('name is exactly the passed string (not a default or trimmed version)', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: '  admin / staging  ', tabId: tab.id });
    // The implementation must pass through the name exactly as given.
    expect(p.name).toBe('  admin / staging  ');
  });

  it('sizeBytes reflects cookie content: profile with cookies has larger sizeBytes than without', async () => {
    const tabEmpty = makeTab('https://example.com/');
    const pEmpty = await captureProfile({ name: 'empty', tabId: tabEmpty.id });

    control.reset();
    // Seed many large cookies.
    control.seedCookies(
      Array.from({ length: 10 }, (_, i) => ({
        name: `cookie_${i}`,
        value: 'x'.repeat(100),
        domain: 'example.com',
      })),
    );
    const tabFull = makeTab('https://example.com/');
    const pFull = await captureProfile({ name: 'full', tabId: tabFull.id });

    expect(pFull.sizeBytes).toBeGreaterThan(pEmpty.sizeBytes);
  });

  it('origin is always the scheme+host without path (not full URL with path)', async () => {
    const tab = makeTab('https://example.com/some/deep/path?query=1');
    const p = await captureProfile({ name: 'path-origin', tabId: tab.id });
    expect(p.origin).toBe('https://example.com');
    expect(p.origin).not.toContain('/some');
    expect(p.origin).not.toContain('?');
  });

  it('domainScope has no duplicates even with a repeated extraOrigin', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({
      name: 'dedup',
      tabId: tab.id,
      extraOrigins: ['https://example.com', 'https://other.com'],
    });
    const uniqueScope = [...new Set(p.domainScope)];
    expect(p.domainScope).toHaveLength(uniqueScope.length);
  });

  it('createdAt and updatedAt are recent (within 5 seconds of now)', async () => {
    const before = Date.now();
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'ts-recent', tabId: tab.id });
    const after = Date.now();
    const created = new Date(p.createdAt).getTime();
    expect(created).toBeGreaterThanOrEqual(before);
    expect(created).toBeLessThanOrEqual(after + 100);
  });

  it('localStorage does not contain sessionStorage keys and vice versa', async () => {
    const tab = makeTab('https://example.com/', { ls_only: 'ls_v' }, { ss_only: 'ss_v' });
    const p = await captureProfile({ name: 'no-mix', tabId: tab.id });
    expect('ss_only' in p.localStorage).toBe(false);
    expect('ls_only' in p.sessionStorage).toBe(false);
  });

  it('cookie count matches exactly the cookies seeded for the domain', async () => {
    control.seedCookies([
      { name: 'c1', value: 'v1', domain: 'count.com' },
      { name: 'c2', value: 'v2', domain: 'count.com' },
      { name: 'c3', value: 'v3', domain: 'count.com' },
      { name: 'other', value: 'v', domain: 'other.com' },
    ]);
    const tab = makeTab('https://count.com/');
    const p = await captureProfile({ name: 'count', tabId: tab.id });
    expect(p.cookies).toHaveLength(3);
    const names = p.cookies.map((c) => c.name);
    expect(names).toContain('c1');
    expect(names).toContain('c2');
    expect(names).toContain('c3');
    expect(names).not.toContain('other');
  });

  it('unsupportedStores is always an array (never undefined) on a successful capture', async () => {
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'stores-check', tabId: tab.id });
    expect(Array.isArray(p.unsupportedStores)).toBe(true);
  });

  it('capture with empty extraOrigins is equivalent to no extraOrigins', async () => {
    control.seedCookies([{ name: 'sess', value: 'v', domain: 'example.com' }]);
    const tab = makeTab('https://example.com/', { ls: 'v' });
    const p1 = await captureProfile({ name: 'no-extras', tabId: tab.id });

    control.reset();
    control.seedCookies([{ name: 'sess', value: 'v', domain: 'example.com' }]);
    const tab2 = makeTab('https://example.com/', { ls: 'v' });
    const p2 = await captureProfile({ name: 'empty-extras', tabId: tab2.id, extraOrigins: [] });

    // Both should have same scope size, same cookies, same localStorage.
    expect(p1.domainScope).toHaveLength(p2.domainScope.length);
    expect(p1.cookies).toHaveLength(p2.cookies.length);
    expect(p1.localStorage).toEqual(p2.localStorage);
  });

  it('captures CHIPS/partitioned cookies (partitionKey preserved)', async () => {
    control.seedCookies([
      {
        name: 'partitioned_sess',
        value: 'p_val',
        domain: 'example.com',
        partitionKey: { topLevelSite: 'https://top-site.com' },
      },
    ]);
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'chips', tabId: tab.id });
    const pc = p.cookies.find((c) => c.name === 'partitioned_sess');
    expect(pc).toBeDefined();
    // partitionKey must be preserved (not dropped).
    expect(pc!.partitionKey).toBeDefined();
  });

  it('two cookies with same name but different partitionKey are both captured', async () => {
    control.seedCookies([
      {
        name: 'sess',
        value: 'val_p1',
        domain: 'example.com',
        partitionKey: { topLevelSite: 'https://site-a.com' },
      },
      {
        name: 'sess',
        value: 'val_p2',
        domain: 'example.com',
        partitionKey: { topLevelSite: 'https://site-b.com' },
      },
    ]);
    const tab = makeTab('https://example.com/');
    const p = await captureProfile({ name: 'chips-multi', tabId: tab.id });
    const sessCookies = p.cookies.filter((c) => c.name === 'sess');
    expect(sessCookies.length).toBe(2);
  });
});
