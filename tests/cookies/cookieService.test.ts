/**
 * Tests for src/services/cookies/cookieService.ts
 *
 * Contract: CONTRACTS.md §2
 * PRD: §9.1 (cookie editor — free forever)
 *
 * Every test MUST:
 *   - fail against the current stub (NotImplementedError or clean assertion)
 *   - pass only against a correct implementation
 *   - fail if the implementation is wrong or an edge case is unhandled
 * Never assert that a function throws NotImplementedError.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { control } from '../harness/fakeChrome';
import { makeCookie } from '../harness/factories';
import {
  listCookies,
  setCookie,
  deleteCookie,
  deleteAllForSite,
  lockCookie,
  unlockCookie,
} from '@/services/cookies/cookieService';
import type { CookieRecord } from '@/types/models';

beforeEach(() => {
  control.reset();
});

// ---------------------------------------------------------------------------
// listCookies
// ---------------------------------------------------------------------------

describe('listCookies', () => {
  it('returns an empty array when no cookies exist for the origin', async () => {
    control.seedCookies([{ name: 'other', domain: 'other.com' }]);
    const result = await listCookies('https://example.com');
    expect(result).toEqual([]);
  });

  it('returns cookies whose domain exactly matches the origin registrable domain', async () => {
    control.seedCookies([
      { name: 'exact', domain: 'example.com', value: 'v1' },
      { name: 'other', domain: 'other.com', value: 'v2' },
    ]);
    const result = await listCookies('https://example.com');
    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe('exact');
  });

  it('includes cookies set on subdomains of the origin', async () => {
    control.seedCookies([
      { name: 'root', domain: 'example.com', value: 'r' },
      { name: 'sub', domain: 'api.example.com', value: 's' },
      { name: 'deep', domain: 'cdn.static.example.com', value: 'd' },
    ]);
    const result = await listCookies('https://example.com');
    const names = result.map((c) => c.name).sort();
    expect(names).toContain('root');
    expect(names).toContain('sub');
    expect(names).toContain('deep');
  });

  it('does NOT include cookies from unrelated domains', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'notexample.com' },
      { name: 'c', domain: 'evil-example.com' },
    ]);
    const result = await listCookies('https://example.com');
    const names = result.map((c) => c.name);
    expect(names).not.toContain('b');
    expect(names).not.toContain('c');
  });

  it('maps secure flag faithfully', async () => {
    control.seedCookies([
      { name: 'sec', domain: 'example.com', secure: true },
      { name: 'plain', domain: 'example.com', secure: false },
    ]);
    const result = await listCookies('https://example.com');
    const byName = Object.fromEntries(result.map((c) => [c.name, c]));
    expect(byName['sec']!.secure).toBe(true);
    expect(byName['plain']!.secure).toBe(false);
  });

  it('maps httpOnly flag faithfully', async () => {
    control.seedCookies([
      { name: 'ho', domain: 'example.com', httpOnly: true },
      { name: 'nho', domain: 'example.com', httpOnly: false },
    ]);
    const result = await listCookies('https://example.com');
    const byName = Object.fromEntries(result.map((c) => [c.name, c]));
    expect(byName['ho']!.httpOnly).toBe(true);
    expect(byName['nho']!.httpOnly).toBe(false);
  });

  it('maps sameSite values faithfully (all four variants)', async () => {
    const sameSiteValues = ['no_restriction', 'lax', 'strict', 'unspecified'] as const;
    for (const ss of sameSiteValues) {
      control.reset();
      control.seedCookies([{ name: 'c', domain: 'example.com', sameSite: ss }]);
      const result = await listCookies('https://example.com');
      expect(result[0]!.sameSite).toBe(ss);
    }
  });

  it('maps expirationDate faithfully (session cookie has no expirationDate)', async () => {
    const expiry = 4102444800; // 2100-01-01
    control.seedCookies([
      { name: 'persistent', domain: 'example.com', expirationDate: expiry, session: false },
      { name: 'session', domain: 'example.com', session: true },
    ]);
    const result = await listCookies('https://example.com');
    const byName = Object.fromEntries(result.map((c) => [c.name, c]));
    expect(byName['persistent']!.expirationDate).toBe(expiry);
    expect(byName['session']!.expirationDate).toBeUndefined();
  });

  it('maps partitionKey faithfully when present', async () => {
    control.seedCookies([
      {
        name: 'partitioned',
        domain: 'example.com',
        partitionKey: { topLevelSite: 'https://top.com' },
      },
    ]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.partitionKey).toBeTruthy();
  });

  it('maps storeId faithfully', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', storeId: '42' }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.storeId).toBe('42');
  });

  it('maps hostOnly faithfully', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', hostOnly: true }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.hostOnly).toBe(true);
  });

  it('maps session flag faithfully', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', session: true }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.session).toBe(true);
  });

  it('returns CookieRecord[] (has required fields: name, value, domain, path, secure, httpOnly, sameSite)', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', value: 'val', path: '/app' }]);
    const result = await listCookies('https://example.com');
    expect(result).toHaveLength(1);
    const c = result[0]!;
    expect(typeof c.name).toBe('string');
    expect(typeof c.value).toBe('string');
    expect(typeof c.domain).toBe('string');
    expect(typeof c.path).toBe('string');
    expect(typeof c.secure).toBe('boolean');
    expect(typeof c.httpOnly).toBe('boolean');
    expect(typeof c.sameSite).toBe('string');
  });

  it('locked defaults to absent/false on listed records (not set by listCookies)', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com' }]);
    const result = await listCookies('https://example.com');
    // locked is a UI-layer annotation; listCookies should not set it to true
    expect(result[0]!.locked).toBeFalsy();
  });

  it('path field is preserved on each cookie record', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', path: '/api/v2' }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.path).toBe('/api/v2');
  });

  it('handles origin with path component (uses domain portion only)', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com' }]);
    const result = await listCookies('https://example.com/some/deep/path');
    expect(result).toHaveLength(1);
  });

  it('handles origin with port (ignores port, matches on domain)', async () => {
    control.seedCookies([{ name: 'c', domain: 'localhost' }]);
    const result = await listCookies('http://localhost:3000');
    expect(result).toHaveLength(1);
  });

  it('returns multiple cookies in an array (not just the first)', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'example.com' },
      { name: 'c', domain: 'example.com' },
    ]);
    const result = await listCookies('https://example.com');
    expect(result.length).toBeGreaterThanOrEqual(3);
    const names = result.map((c) => c.name);
    expect(names).toContain('a');
    expect(names).toContain('b');
    expect(names).toContain('c');
  });
});

// ---------------------------------------------------------------------------
// setCookie — create
// ---------------------------------------------------------------------------

describe('setCookie — create', () => {
  it('creates a new cookie in the chrome store', async () => {
    const cookie = makeCookie({
      name: 'newCookie',
      value: 'hello',
      domain: 'example.com',
      secure: false,
    });
    await setCookie(cookie);
    const stored = control.getCookies();
    expect(stored.some((c) => c.name === 'newCookie' && c.value === 'hello')).toBe(true);
  });

  it('uses https scheme in url when secure is true', async () => {
    const cookie = makeCookie({ name: 'sec', domain: 'example.com', secure: true });
    await setCookie(cookie);
    // Verify chrome.cookies.set was called with a url starting with https://
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringMatching(/^https:\/\//) }),
    );
  });

  it('uses http scheme in url when secure is false', async () => {
    const cookie = makeCookie({ name: 'plain', domain: 'example.com', secure: false });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringMatching(/^http:\/\//) }),
    );
  });

  it('constructs url from domain + path', async () => {
    const cookie = makeCookie({ name: 'c', domain: 'example.com', path: '/app', secure: false });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('example.com') }),
    );
  });

  it('passes name and value to chrome.cookies.set', async () => {
    const cookie = makeCookie({ name: 'myKey', value: 'myVal', domain: 'example.com' });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'myKey', value: 'myVal' }),
    );
  });

  it('passes domain to chrome.cookies.set', async () => {
    const cookie = makeCookie({ name: 'c', domain: 'example.com' });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ domain: expect.stringContaining('example.com') }),
    );
  });

  it('passes path to chrome.cookies.set', async () => {
    const cookie = makeCookie({ name: 'c', domain: 'example.com', path: '/deep/path' });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/deep/path' }),
    );
  });

  it('passes httpOnly flag to chrome.cookies.set', async () => {
    const cookie = makeCookie({ name: 'c', domain: 'example.com', httpOnly: true });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(expect.objectContaining({ httpOnly: true }));
  });

  it('passes sameSite to chrome.cookies.set', async () => {
    const cookie = makeCookie({ name: 'c', domain: 'example.com', sameSite: 'strict' });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ sameSite: 'strict' }),
    );
  });

  it('passes expirationDate when present', async () => {
    const expiry = 4102444800;
    const cookie = makeCookie({ name: 'c', domain: 'example.com', expirationDate: expiry });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ expirationDate: expiry }),
    );
  });

  it('passes storeId when present', async () => {
    const cookie = makeCookie({ name: 'c', domain: 'example.com', storeId: '1' });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(expect.objectContaining({ storeId: '1' }));
  });

  it('passes partitionKey when present', async () => {
    const cookie = makeCookie({
      name: 'c',
      domain: 'example.com',
      partitionKey: 'https://top.com',
    });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ partitionKey: 'https://top.com' }),
    );
  });

  it('does NOT include partitionKey when absent', async () => {
    const { partitionKey: _pk, ...rest } = makeCookie({ name: 'c', domain: 'example.com' });
    const cookie: CookieRecord = { ...rest };
    await setCookie(cookie);
    const call = (chrome.cookies.set as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<
      string,
      unknown
    >;
    // partitionKey should not be explicitly set (or should be undefined/absent)
    expect(call['partitionKey']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// setCookie — update (idempotent / upsert)
// ---------------------------------------------------------------------------

describe('setCookie — update', () => {
  it('updates an existing cookie value without duplicating it', async () => {
    control.seedCookies([{ name: 'session', domain: 'example.com', value: 'old', path: '/' }]);
    const updated = makeCookie({ name: 'session', domain: 'example.com', value: 'new', path: '/' });
    await setCookie(updated);
    const stored = control
      .getCookies()
      .filter((c) => c.name === 'session' && c.domain === 'example.com');
    expect(stored).toHaveLength(1);
    expect(stored[0]!.value).toBe('new');
  });

  it('can update flags on an existing cookie', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', httpOnly: false }]);
    await setCookie(
      makeCookie({ name: 'c', domain: 'example.com', httpOnly: true, secure: false }),
    );
    const stored = control.getCookies().filter((c) => c.name === 'c');
    expect(stored[0]!.httpOnly).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// deleteCookie
// ---------------------------------------------------------------------------

describe('deleteCookie', () => {
  it('removes the targeted cookie by name + domain + path', async () => {
    control.seedCookies([
      { name: 'target', domain: 'example.com', path: '/' },
      { name: 'keep', domain: 'example.com', path: '/' },
    ]);
    await deleteCookie({ name: 'target', domain: 'example.com', path: '/' });
    const remaining = control.getCookies().map((c) => c.name);
    expect(remaining).not.toContain('target');
    expect(remaining).toContain('keep');
  });

  it('calls chrome.cookies.remove with the correct url', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', path: '/', secure: false }]);
    await deleteCookie({ name: 'c', domain: 'example.com', path: '/' });
    expect(chrome.cookies.remove).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'c', url: expect.stringContaining('example.com') }),
    );
  });

  it('does not remove a cookie with a different name', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'example.com' },
    ]);
    await deleteCookie({ name: 'a', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'b')).toBe(true);
  });

  it('does not remove a cookie with a different domain', async () => {
    control.seedCookies([
      { name: 'c', domain: 'example.com' },
      { name: 'c', domain: 'other.com' },
    ]);
    await deleteCookie({ name: 'c', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.domain === 'other.com')).toBe(true);
  });

  it('does not remove a cookie with a different path', async () => {
    control.seedCookies([
      { name: 'c', domain: 'example.com', path: '/admin' },
      { name: 'c', domain: 'example.com', path: '/public' },
    ]);
    await deleteCookie({ name: 'c', domain: 'example.com', path: '/admin' });
    expect(control.getCookies().some((c) => c.path === '/public')).toBe(true);
  });

  it('is a no-op (does not throw) when the cookie does not exist', async () => {
    await expect(
      deleteCookie({ name: 'nonexistent', domain: 'example.com', path: '/' }),
    ).resolves.not.toThrow();
  });

  it('does NOT delete a locked cookie — cookie remains after attempt', async () => {
    // The lock set is stored in chrome.storage.local under 'lockedCookies'.
    // Seed both the cookie and the lock set, then attempt deletion.
    control.seedCookies([{ name: 'locked', domain: 'example.com', path: '/' }]);
    control.seedStorage({
      lockedCookies: [{ name: 'locked', domain: 'example.com', path: '/' }],
    });
    await deleteCookie({ name: 'locked', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'locked')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// deleteCookie — CHIPS / partitioned cookies
// ---------------------------------------------------------------------------

describe('deleteCookie — CHIPS partitioned cookies', () => {
  it('deletes only the cookie matching the specified partitionKey, leaving the other', async () => {
    control.seedCookies([
      {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://site-a.com' },
      },
      {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://site-b.com' },
      },
    ]);

    // Delete only the site-a partition
    await deleteCookie({
      name: 'token',
      domain: 'example.com',
      path: '/',
      partitionKey: 'https://site-a.com',
    });

    // site-b cookie must survive
    const remaining = control.getCookies();
    const siteB = remaining.find(
      (c) => c.name === 'token' && JSON.stringify(c.partitionKey ?? null).includes('site-b'),
    );
    expect(siteB).toBeDefined();
  });

  it('both partitioned cookies exist before any deletion', async () => {
    control.seedCookies([
      {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://site-a.com' },
      },
      {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://site-b.com' },
      },
    ]);
    const all = control.getCookies();
    const tokens = all.filter((c) => c.name === 'token' && c.domain === 'example.com');
    expect(tokens).toHaveLength(2);
  });

  it('passes partitionKey to chrome.cookies.remove with { topLevelSite } shape', async () => {
    control.seedCookies([
      {
        name: 'c',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://top.com' },
      },
    ]);
    await deleteCookie({
      name: 'c',
      domain: 'example.com',
      path: '/',
      partitionKey: 'https://top.com',
    });
    expect(chrome.cookies.remove).toHaveBeenCalledWith(
      expect.objectContaining({ partitionKey: { topLevelSite: 'https://top.com' } }),
    );
  });
});

// ---------------------------------------------------------------------------
// deleteAllForSite
// ---------------------------------------------------------------------------

describe('deleteAllForSite', () => {
  it('returns 0 when there are no cookies for the origin', async () => {
    control.seedCookies([{ name: 'other', domain: 'other.com' }]);
    const count = await deleteAllForSite('https://example.com');
    expect(count).toBe(0);
  });

  it('deletes all non-locked cookies for the origin and returns count', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'example.com' },
      { name: 'c', domain: 'example.com' },
    ]);
    const count = await deleteAllForSite('https://example.com');
    expect(count).toBe(3);
    const remaining = control.getCookies().filter((c) => c.domain.includes('example.com'));
    expect(remaining).toHaveLength(0);
  });

  it('does NOT delete cookies from other sites', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'other.com' },
    ]);
    await deleteAllForSite('https://example.com');
    expect(control.getCookies().some((c) => c.name === 'b')).toBe(true);
  });

  it('count includes subdomain cookies that were deleted', async () => {
    control.seedCookies([
      { name: 'root', domain: 'example.com' },
      { name: 'api', domain: 'api.example.com' },
    ]);
    const count = await deleteAllForSite('https://example.com');
    expect(count).toBeGreaterThanOrEqual(2);
  });

  it('preserves locked cookies and does NOT count them in the return value', async () => {
    control.seedCookies([
      { name: 'normal', domain: 'example.com' },
      { name: 'protected', domain: 'example.com' },
    ]);
    control.seedStorage({
      lockedCookies: [{ name: 'protected', domain: 'example.com', path: '/' }],
    });
    const count = await deleteAllForSite('https://example.com');
    // Only the non-locked cookie should be deleted; count must NOT include locked ones
    expect(count).toBe(1);
    expect(control.getCookies().some((c) => c.name === 'protected')).toBe(true);
  });

  it('returns an integer (not a float or string)', async () => {
    control.seedCookies([{ name: 'a', domain: 'example.com' }]);
    const count = await deleteAllForSite('https://example.com');
    expect(Number.isInteger(count)).toBe(true);
  });

  it('actually removes subdomain cookies from the store (not just counts them)', async () => {
    control.seedCookies([
      { name: 'root', domain: 'example.com' },
      { name: 'api', domain: 'api.example.com' },
    ]);
    await deleteAllForSite('https://example.com');
    const remaining = control.getCookies();
    expect(remaining.some((c) => c.name === 'root')).toBe(false);
    expect(remaining.some((c) => c.name === 'api')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Gap tests: listCookies locked flag, deleteCookie storeId scoping
// ---------------------------------------------------------------------------

describe('listCookies — locked flag from storage', () => {
  it('sets locked:true on a cookie present in chrome.storage.local lockedCookies', async () => {
    control.seedCookies([
      { name: 'protected', domain: 'example.com', path: '/' },
      { name: 'free', domain: 'example.com', path: '/' },
    ]);
    control.seedStorage({
      lockedCookies: [{ name: 'protected', domain: 'example.com', path: '/' }],
    });
    const result = await listCookies('https://example.com');
    const byName = Object.fromEntries(result.map((c) => [c.name, c]));
    expect(byName['protected']!.locked).toBe(true);
    expect(byName['free']!.locked).toBeFalsy();
  });
});

describe('deleteCookie — storeId scoping', () => {
  it('deletes only the cookie with the matching storeId, leaving the other store intact', async () => {
    control.seedCookies([
      { name: 'tok', domain: 'example.com', path: '/', storeId: 'store-1' },
      { name: 'tok', domain: 'example.com', path: '/', storeId: 'store-2' },
    ]);
    await deleteCookie({ name: 'tok', domain: 'example.com', path: '/', storeId: 'store-1' });
    const remaining = control.getCookies();
    expect(remaining.some((c) => c.name === 'tok' && c.storeId === 'store-2')).toBe(true);
    expect(remaining.some((c) => c.name === 'tok' && c.storeId === 'store-1')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// isLocked domain-specificity — kills the "name-only" lock-check mutation
// ---------------------------------------------------------------------------

describe('locked flag is domain-specific (not name-only)', () => {
  it('does NOT prevent deletion of same-name cookie on a different domain (lock is domain-scoped)', async () => {
    // Lock a cookie named "session" on example.com
    // There is also a cookie named "session" on other.com — it must NOT be protected.
    control.seedCookies([
      { name: 'session', domain: 'example.com', path: '/' },
      { name: 'session', domain: 'other.com', path: '/' },
    ]);
    control.seedStorage({
      lockedCookies: [{ name: 'session', domain: 'example.com', path: '/' }],
    });
    // Delete the other.com cookie — it is NOT locked
    await deleteCookie({ name: 'session', domain: 'other.com', path: '/' });
    const remaining = control.getCookies();
    // other.com cookie must be gone (not protected by the example.com lock)
    expect(remaining.some((c) => c.name === 'session' && c.domain === 'other.com')).toBe(false);
    // example.com cookie must still be protected
    expect(remaining.some((c) => c.name === 'session' && c.domain === 'example.com')).toBe(true);
  });

  it('does NOT prevent deletion of same-name cookie on a different path (lock is path-scoped)', async () => {
    // Lock a cookie named "tok" on example.com at path /admin only
    control.seedCookies([
      { name: 'tok', domain: 'example.com', path: '/admin' },
      { name: 'tok', domain: 'example.com', path: '/public' },
    ]);
    control.seedStorage({
      lockedCookies: [{ name: 'tok', domain: 'example.com', path: '/admin' }],
    });
    // Delete the /public cookie — it is NOT locked
    await deleteCookie({ name: 'tok', domain: 'example.com', path: '/public' });
    const remaining = control.getCookies();
    // /public must be deleted
    expect(remaining.some((c) => c.path === '/public')).toBe(false);
    // /admin must survive
    expect(remaining.some((c) => c.path === '/admin')).toBe(true);
  });

  it('listCookies sets locked only on the exact (name+domain+path) match', async () => {
    control.seedCookies([
      { name: 'tok', domain: 'example.com', path: '/admin' },
      { name: 'tok', domain: 'example.com', path: '/public' },
      { name: 'tok', domain: 'other.com', path: '/admin' },
    ]);
    control.seedStorage({
      lockedCookies: [{ name: 'tok', domain: 'example.com', path: '/admin' }],
    });
    const result = await listCookies('https://example.com');
    const byPath = Object.fromEntries(result.map((c) => [c.path, c]));
    // Only the /admin cookie on example.com is locked
    expect(byPath['/admin']?.locked).toBe(true);
    expect(byPath['/public']?.locked).toBeFalsy();
  });

  it('deleteAllForSite respects lock by domain — same-name cookies on other domains are deleted', async () => {
    // "sess" locked on example.com; another domain has a cookie named "sess" too
    control.seedCookies([
      { name: 'sess', domain: 'example.com', path: '/' },
      { name: 'other', domain: 'example.com', path: '/' },
    ]);
    control.seedStorage({
      lockedCookies: [{ name: 'sess', domain: 'example.com', path: '/' }],
    });
    const count = await deleteAllForSite('https://example.com');
    // Only 'other' is deleted; 'sess' is locked
    expect(count).toBe(1);
    const remaining = control.getCookies();
    expect(remaining.some((c) => c.name === 'sess')).toBe(true);
    expect(remaining.some((c) => c.name === 'other')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// setCookie — partitionKey NOT forwarded when absent (contrast test)
// ---------------------------------------------------------------------------

describe('setCookie — explicit field forwarding edge cases', () => {
  it('does NOT forward expirationDate when absent (session cookie)', async () => {
    const { expirationDate: _e, ...rest } = makeCookie({ name: 'sc', domain: 'example.com' });
    const sessionCookie: CookieRecord = { ...rest, session: true };
    await setCookie(sessionCookie);
    const call = (chrome.cookies.set as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<
      string,
      unknown
    >;
    expect(call['expirationDate']).toBeUndefined();
  });

  it('forwards expirationDate when present (persistent cookie)', async () => {
    const expiry = 4102444800;
    const cookie = makeCookie({ name: 'pc', domain: 'example.com', expirationDate: expiry });
    await setCookie(cookie);
    expect(chrome.cookies.set).toHaveBeenCalledWith(
      expect.objectContaining({ expirationDate: expiry }),
    );
  });
});

// ---------------------------------------------------------------------------
// listCookies — cookie with empty value
// ---------------------------------------------------------------------------

describe('listCookies — edge cases', () => {
  it('maps a cookie with an empty string value correctly', async () => {
    control.seedCookies([{ name: 'empty', domain: 'example.com', value: '' }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.value).toBe('');
    expect(typeof result[0]!.value).toBe('string');
  });

  it('includes partitioned cookies in results', async () => {
    control.seedCookies([
      { name: 'part', domain: 'example.com', partitionKey: { topLevelSite: 'https://top.com' } },
      { name: 'nopart', domain: 'example.com' },
    ]);
    const result = await listCookies('https://example.com');
    const names = result.map((c) => c.name);
    expect(names).toContain('part');
    expect(names).toContain('nopart');
  });

  it('maps sameSite "no_restriction" correctly', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', sameSite: 'no_restriction' }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.sameSite).toBe('no_restriction');
  });

  it('maps sameSite "strict" correctly', async () => {
    control.seedCookies([{ name: 'c', domain: 'example.com', sameSite: 'strict' }]);
    const result = await listCookies('https://example.com');
    expect(result[0]!.sameSite).toBe('strict');
  });
});

// ---------------------------------------------------------------------------
// deleteAllForSite — partitioned cookies are deleted
// ---------------------------------------------------------------------------

describe('deleteAllForSite — partitioned cookies', () => {
  it('deletes partitioned cookies for the site (not just unpartitioned)', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com', path: '/' },
      {
        name: 'b',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://top.com' },
      },
    ]);
    const count = await deleteAllForSite('https://example.com');
    expect(count).toBe(2);
    expect(control.getCookies().filter((c) => c.domain === 'example.com')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// lockCookie — persistence
// ---------------------------------------------------------------------------

describe('lockCookie — persists {name,domain,path} to chrome.storage.local', () => {
  it('writes exactly {name,domain,path} to lockedCookies in storage', async () => {
    await lockCookie({ name: 'session', domain: 'example.com', path: '/' });
    const storage = control.getStorage();
    const locked = storage['lockedCookies'] as Array<{
      name: string;
      domain: string;
      path: string;
    }>;
    expect(Array.isArray(locked)).toBe(true);
    expect(locked).toHaveLength(1);
    expect(locked[0]).toEqual({ name: 'session', domain: 'example.com', path: '/' });
    // No extra fields — shape must be exactly {name,domain,path}
    expect(Object.keys(locked[0]!).sort()).toEqual(['domain', 'name', 'path']);
  });

  it('is idempotent — locking the same cookie twice does not add a duplicate', async () => {
    await lockCookie({ name: 'tok', domain: 'example.com', path: '/' });
    await lockCookie({ name: 'tok', domain: 'example.com', path: '/' });
    const locked = (control.getStorage()['lockedCookies'] as unknown[]) ?? [];
    expect(locked).toHaveLength(1);
  });

  it('locking a second distinct cookie appends to the list', async () => {
    await lockCookie({ name: 'a', domain: 'example.com', path: '/' });
    await lockCookie({ name: 'b', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as unknown[];
    expect(locked).toHaveLength(2);
  });

  it('lock is path-specific — locking name@/a does not lock name@/b', async () => {
    await lockCookie({ name: 'tok', domain: 'example.com', path: '/admin' });
    const locked = control.getStorage()['lockedCookies'] as Array<{ path: string }>;
    // Only /admin is locked; /public is not present
    expect(locked.some((e) => e.path === '/admin')).toBe(true);
    expect(locked.some((e) => e.path === '/public')).toBe(false);
  });

  it('lock is domain-specific — locking name@example.com does not affect name@other.com', async () => {
    await lockCookie({ name: 'tok', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as Array<{ domain: string }>;
    expect(locked.some((e) => e.domain === 'example.com')).toBe(true);
    expect(locked.some((e) => e.domain === 'other.com')).toBe(false);
  });

  it('uses the key "lockedCookies" (not any other key)', async () => {
    await lockCookie({ name: 'x', domain: 'example.com', path: '/' });
    const storage = control.getStorage();
    expect('lockedCookies' in storage).toBe(true);
    // No other unexpected cookie-lock key is written
    const unexpectedKeys = Object.keys(storage).filter(
      (k) => k !== 'lockedCookies' && k.toLowerCase().includes('lock'),
    );
    expect(unexpectedKeys).toHaveLength(0);
  });

  it('idempotency check: second lock call on same cookie writes to storage only once (dedup)', async () => {
    await lockCookie({ name: 'dup', domain: 'example.com', path: '/api' });
    const setCallCount1 = (chrome.storage.local.set as ReturnType<typeof vi.fn>).mock.calls.length;
    await lockCookie({ name: 'dup', domain: 'example.com', path: '/api' });
    const setCallCount2 = (chrome.storage.local.set as ReturnType<typeof vi.fn>).mock.calls.length;
    // On the second call (duplicate), storage.set should NOT be called again
    expect(setCallCount2).toBe(setCallCount1);
  });
});

// ---------------------------------------------------------------------------
// unlockCookie — removal
// ---------------------------------------------------------------------------

describe('unlockCookie — removes exactly one entry, leaves others', () => {
  it('removes the specified entry from lockedCookies', async () => {
    control.seedStorage({
      lockedCookies: [
        { name: 'a', domain: 'example.com', path: '/' },
        { name: 'b', domain: 'example.com', path: '/' },
      ],
    });
    await unlockCookie({ name: 'a', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as Array<{ name: string }>;
    expect(locked.some((e) => e.name === 'a')).toBe(false);
    expect(locked.some((e) => e.name === 'b')).toBe(true);
  });

  it('unlocking a non-locked entry is a no-op (storage unchanged)', async () => {
    control.seedStorage({
      lockedCookies: [{ name: 'kept', domain: 'example.com', path: '/' }],
    });
    await unlockCookie({ name: 'nonexistent', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as Array<{ name: string }>;
    expect(locked).toHaveLength(1);
    expect(locked[0]!.name).toBe('kept');
  });

  it('unlocking when lockedCookies is empty is a no-op (no throw)', async () => {
    control.seedStorage({ lockedCookies: [] });
    await expect(
      unlockCookie({ name: 'ghost', domain: 'example.com', path: '/' }),
    ).resolves.not.toThrow();
  });

  it('unlock removes only exact (name+domain+path) match — does not touch different path', async () => {
    control.seedStorage({
      lockedCookies: [
        { name: 'tok', domain: 'example.com', path: '/admin' },
        { name: 'tok', domain: 'example.com', path: '/public' },
      ],
    });
    await unlockCookie({ name: 'tok', domain: 'example.com', path: '/admin' });
    const locked = control.getStorage()['lockedCookies'] as Array<{ path: string }>;
    // /admin must be gone; /public must remain
    expect(locked.some((e) => e.path === '/admin')).toBe(false);
    expect(locked.some((e) => e.path === '/public')).toBe(true);
  });

  it('unlock removes only exact match — does not remove different-domain entry with same name', async () => {
    control.seedStorage({
      lockedCookies: [
        { name: 'tok', domain: 'example.com', path: '/' },
        { name: 'tok', domain: 'other.com', path: '/' },
      ],
    });
    await unlockCookie({ name: 'tok', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as Array<{ domain: string }>;
    // example.com entry gone; other.com entry survives
    expect(locked.some((e) => e.domain === 'example.com')).toBe(false);
    expect(locked.some((e) => e.domain === 'other.com')).toBe(true);
  });

  it('unlocking the only entry leaves an empty array in storage', async () => {
    control.seedStorage({
      lockedCookies: [{ name: 'solo', domain: 'example.com', path: '/' }],
    });
    await unlockCookie({ name: 'solo', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as unknown[];
    expect(locked).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Lock → list(locked:true) → delete(no-op) → unlock → delete(succeeds) lifecycle
// ---------------------------------------------------------------------------

describe('full lock lifecycle — lock then list then delete then unlock then delete', () => {
  it('after lockCookie: listCookies returns locked:true for that cookie only', async () => {
    control.seedCookies([
      { name: 'protected', domain: 'example.com', path: '/' },
      { name: 'free', domain: 'example.com', path: '/' },
    ]);
    await lockCookie({ name: 'protected', domain: 'example.com', path: '/' });
    const result = await listCookies('https://example.com');
    const byName = Object.fromEntries(result.map((c) => [c.name, c]));
    expect(byName['protected']!.locked).toBe(true);
    expect(byName['free']!.locked).toBeFalsy();
  });

  it('deleteCookie on a locked cookie is a no-op — cookie remains in store', async () => {
    control.seedCookies([{ name: 'lock-me', domain: 'example.com', path: '/' }]);
    await lockCookie({ name: 'lock-me', domain: 'example.com', path: '/' });
    await deleteCookie({ name: 'lock-me', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'lock-me')).toBe(true);
  });

  it('deleteAllForSite preserves a locked cookie', async () => {
    control.seedCookies([
      { name: 'safe', domain: 'example.com', path: '/' },
      { name: 'gone', domain: 'example.com', path: '/' },
    ]);
    await lockCookie({ name: 'safe', domain: 'example.com', path: '/' });
    await deleteAllForSite('https://example.com');
    expect(control.getCookies().some((c) => c.name === 'safe')).toBe(true);
    expect(control.getCookies().some((c) => c.name === 'gone')).toBe(false);
  });

  it('after unlockCookie: deleteCookie successfully removes the cookie', async () => {
    control.seedCookies([{ name: 'tmp', domain: 'example.com', path: '/' }]);
    await lockCookie({ name: 'tmp', domain: 'example.com', path: '/' });
    await unlockCookie({ name: 'tmp', domain: 'example.com', path: '/' });
    await deleteCookie({ name: 'tmp', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'tmp')).toBe(false);
  });

  it('full lifecycle: lockCookie → listCookies(locked:true) → delete(no-op) → unlockCookie → delete(removed)', async () => {
    // Seed the cookie
    control.seedCookies([{ name: 'lifecycle', domain: 'example.com', path: '/' }]);

    // STEP 1: lock it
    await lockCookie({ name: 'lifecycle', domain: 'example.com', path: '/' });

    // STEP 2: list shows locked:true
    const listed = await listCookies('https://example.com');
    const rec = listed.find((c) => c.name === 'lifecycle');
    expect(rec).toBeDefined();
    expect(rec!.locked).toBe(true);

    // STEP 3: delete is a no-op
    await deleteCookie({ name: 'lifecycle', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'lifecycle')).toBe(true);

    // STEP 4: unlock
    await unlockCookie({ name: 'lifecycle', domain: 'example.com', path: '/' });

    // STEP 5: delete now succeeds
    await deleteCookie({ name: 'lifecycle', domain: 'example.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'lifecycle')).toBe(false);
  });

  it('after unlock: listCookies no longer shows locked:true', async () => {
    control.seedCookies([{ name: 'waslocked', domain: 'example.com', path: '/' }]);
    await lockCookie({ name: 'waslocked', domain: 'example.com', path: '/' });
    await unlockCookie({ name: 'waslocked', domain: 'example.com', path: '/' });
    const result = await listCookies('https://example.com');
    const rec = result.find((c) => c.name === 'waslocked');
    expect(rec).toBeDefined();
    expect(rec!.locked).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// Mutation killers — aggressive set: catches every specified mutation
// ---------------------------------------------------------------------------

describe('lockCookie mutation killers', () => {
  it('MUTATION: lock writes to wrong storage key — must fail (key must be "lockedCookies")', async () => {
    // If lock writes to e.g. "locked_cookies" or "cookieLocks", this test catches it.
    await lockCookie({ name: 'k', domain: 'example.com', path: '/' });
    const storage = control.getStorage();
    // The canonical key must be present
    expect(storage['lockedCookies']).toBeDefined();
    // Nothing under any of these wrong keys
    expect(storage['locked_cookies']).toBeUndefined();
    expect(storage['cookieLocks']).toBeUndefined();
    expect(storage['locks']).toBeUndefined();
  });

  it('MUTATION: lock writes wrong shape (e.g. only name, missing domain/path) — must fail', async () => {
    await lockCookie({ name: 'k', domain: 'specific.com', path: '/api' });
    const locked = control.getStorage()['lockedCookies'] as Array<Record<string, unknown>>;
    expect(locked[0]!['domain']).toBe('specific.com');
    expect(locked[0]!['path']).toBe('/api');
    expect(locked[0]!['name']).toBe('k');
  });

  it('MUTATION: lock does not deduplicate — catches duplicate-append mutation', async () => {
    await lockCookie({ name: 'nodup', domain: 'example.com', path: '/' });
    await lockCookie({ name: 'nodup', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as unknown[];
    // A mutant that always pushes would have 2 entries; correct impl has 1
    expect(locked.length).toBe(1);
  });

  it('MUTATION: lock matches by name only (ignores domain) — path variation test', async () => {
    // Lock cookie "tok" at /admin only
    await lockCookie({ name: 'tok', domain: 'example.com', path: '/admin' });
    // A name-only mutant would report /public as locked too — this must NOT happen
    control.seedCookies([
      { name: 'tok', domain: 'example.com', path: '/admin' },
      { name: 'tok', domain: 'example.com', path: '/public' },
    ]);
    // Deleting /public should succeed (not locked)
    await deleteCookie({ name: 'tok', domain: 'example.com', path: '/public' });
    expect(control.getCookies().some((c) => c.path === '/public')).toBe(false);
    // /admin should survive (is locked)
    expect(control.getCookies().some((c) => c.path === '/admin')).toBe(true);
  });

  it('MUTATION: unlock removes wrong/all entries instead of exact match', async () => {
    control.seedStorage({
      lockedCookies: [
        { name: 'target', domain: 'example.com', path: '/' },
        { name: 'bystander', domain: 'example.com', path: '/' },
        { name: 'target', domain: 'other.com', path: '/' }, // same name, different domain
      ],
    });
    await unlockCookie({ name: 'target', domain: 'example.com', path: '/' });
    const locked = control.getStorage()['lockedCookies'] as Array<{
      name: string;
      domain: string;
    }>;
    // 'bystander' and 'target@other.com' must still be there
    expect(locked.some((e) => e.name === 'bystander')).toBe(true);
    expect(locked.some((e) => e.name === 'target' && e.domain === 'other.com')).toBe(true);
    // 'target@example.com' must be gone
    expect(locked.some((e) => e.name === 'target' && e.domain === 'example.com')).toBe(false);
    // Exactly 2 remain
    expect(locked).toHaveLength(2);
  });

  it('MUTATION: listCookies ignores lock set — locked cookie must show locked:true', async () => {
    control.seedCookies([{ name: 'flagged', domain: 'example.com', path: '/' }]);
    control.seedStorage({
      lockedCookies: [{ name: 'flagged', domain: 'example.com', path: '/' }],
    });
    const result = await listCookies('https://example.com');
    const rec = result.find((c) => c.name === 'flagged');
    // If listCookies ignores the storage lock set, locked would be falsy — this kills that mutant
    expect(rec!.locked).toBe(true);
  });

  it('MUTATION: delete ignores lock set — locked cookie must survive deleteCookie', async () => {
    control.seedCookies([{ name: 'armor', domain: 'example.com', path: '/' }]);
    control.seedStorage({
      lockedCookies: [{ name: 'armor', domain: 'example.com', path: '/' }],
    });
    await deleteCookie({ name: 'armor', domain: 'example.com', path: '/' });
    // A mutant that ignores the lock would delete it; correct impl must leave it
    expect(control.getCookies().some((c) => c.name === 'armor')).toBe(true);
  });

  it('MUTATION: lock is name-only (ignores domain) — cross-domain specificity', async () => {
    // Lock "session" on example.com only
    await lockCookie({ name: 'session', domain: 'example.com', path: '/' });
    control.seedCookies([
      { name: 'session', domain: 'example.com', path: '/' },
      { name: 'session', domain: 'other.com', path: '/' },
    ]);
    // Deleting session@other.com must succeed (not locked by example.com lock)
    await deleteCookie({ name: 'session', domain: 'other.com', path: '/' });
    expect(control.getCookies().some((c) => c.name === 'session' && c.domain === 'other.com')).toBe(
      false,
    );
    // session@example.com must survive
    expect(
      control.getCookies().some((c) => c.name === 'session' && c.domain === 'example.com'),
    ).toBe(true);
  });
});
