/**
 * Contract tests for Playwright storageState export.
 *
 * References:
 *   PRD §9.3 (MVP), §13.7 (implementation notes)
 *   CONTRACTS.md §4 (authoritative sameSite mapping, expires, origins grouping)
 *
 * Every test fails against the current NotImplementedError stub and must pass
 * only when the implementation is correct. Never assert NotImplementedError.
 */

import { describe, it, expect } from 'vitest';
import {
  toStorageState,
  exportStorageStateJson,
  validateForPlaywright,
  type PlaywrightStorageState,
} from '@/services/export/playwrightExport';
import { makeCookie, makeProfile } from '../harness/factories';

// ---------------------------------------------------------------------------
// toStorageState — cookie field mapping
// ---------------------------------------------------------------------------

describe('toStorageState: cookie field mapping', () => {
  it('maps name and value verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ name: 'auth_token', value: 'secret-xyz-789' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies).toHaveLength(1);
    expect(state.cookies[0].name).toBe('auth_token');
    expect(state.cookies[0].value).toBe('secret-xyz-789');
  });

  it('maps domain verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ domain: 'api.example.com' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].domain).toBe('api.example.com');
  });

  it('maps path verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ path: '/api/v2' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].path).toBe('/api/v2');
  });

  it('maps httpOnly verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ httpOnly: true })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].httpOnly).toBe(true);
  });

  it('maps httpOnly=false verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ httpOnly: false })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].httpOnly).toBe(false);
  });

  it('maps secure verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ secure: true })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].secure).toBe(true);
  });

  it('maps secure=false verbatim', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ secure: false })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].secure).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// toStorageState — expires mapping (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: expires mapping', () => {
  it('uses expirationDate as expires when set', () => {
    const expirationDate = 4102444800; // 2100-01-01
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(expirationDate);
  });

  it('uses -1 for session cookies (expirationDate absent)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: undefined, session: true })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(-1);
  });

  it('uses -1 when expirationDate is undefined, even when session=true is not explicitly set', () => {
    // Renamed: this test's actual edge is expirationDate:undefined → -1.
    // (The previous title implied session:true + expirationDate set was tested, which it was not.)
    // CONTRACTS.md §4: expires = expirationDate if set, else -1.
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: undefined })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(-1);
  });

  it('uses expirationDate when session=true but expirationDate is also set (expirationDate wins per CONTRACTS §4)', () => {
    // Real edge: session:true AND expirationDate set.
    // CONTRACTS.md §4: "expires: expirationDate if set, else -1" — expirationDate being set takes precedence.
    const expirationDate = 9999999;
    const profile = makeProfile({
      cookies: [makeCookie({ session: true, expirationDate })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(expirationDate);
  });
});

// ---------------------------------------------------------------------------
// toStorageState — sameSite mapping (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: sameSite mapping', () => {
  it('maps lax → Lax', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'lax' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('Lax');
  });

  it('maps strict → Strict', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'strict' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('Strict');
  });

  it('maps no_restriction → None', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'no_restriction' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('None');
  });

  it('maps unspecified → Lax (Playwright has no unspecified)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'unspecified' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    // CONTRACTS.md §4: unspecified → 'Lax'
    expect(state.cookies[0].sameSite).toBe('Lax');
  });
});

// ---------------------------------------------------------------------------
// toStorageState — origins grouping (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: origins grouping', () => {
  it('emits origins with localStorage as [{name, value}] pairs', () => {
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: { token: 'lsval', theme: 'dark' },
      cookies: [],
    });
    const state = toStorageState(profile);
    expect(state.origins).toHaveLength(1);
    expect(state.origins[0].origin).toBe('https://example.com');
    expect(state.origins[0].localStorage).toEqual(
      expect.arrayContaining([
        { name: 'token', value: 'lsval' },
        { name: 'theme', value: 'dark' },
      ]),
    );
    expect(state.origins[0].localStorage).toHaveLength(2);
  });

  it('omits origin entirely when localStorage is empty', () => {
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: {},
      cookies: [],
    });
    const state = toStorageState(profile);
    // CONTRACTS.md §4: empty localStorage → that origin is omitted
    expect(state.origins).toHaveLength(0);
  });

  it('excludes sessionStorage from origins (not part of standard storageState)', () => {
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: { key: 'val' },
      sessionStorage: { sess: 'sesval' },
      cookies: [],
    });
    const state = toStorageState(profile);
    // sessionStorage must not appear anywhere in origins
    for (const origin of state.origins) {
      const lsNames = origin.localStorage.map((e) => e.name);
      expect(lsNames).not.toContain('sess');
    }
  });

  it('groups localStorage under profile.origin URL', () => {
    const profile = makeProfile({
      origin: 'https://staging.myapp.io',
      localStorage: { userId: '42' },
      cookies: [],
    });
    const state = toStorageState(profile);
    expect(state.origins[0].origin).toBe('https://staging.myapp.io');
  });

  it('produces empty origins[] when localStorage is empty for all origins', () => {
    const profile = makeProfile({
      localStorage: {},
      cookies: [makeCookie()],
    });
    const state = toStorageState(profile);
    expect(state.origins).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// toStorageState — IndexedDB and sessionStorage exclusion (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: excluded stores', () => {
  it('does not include sessionStorage in the output object at all', () => {
    const profile = makeProfile({
      sessionStorage: { key: 'should-not-appear' },
      localStorage: {},
      cookies: [],
    });
    const state = toStorageState(profile);
    // sessionStorage must be absent from the returned object
    expect((state as Record<string, unknown>)['sessionStorage']).toBeUndefined();
  });

  it('does not include indexedDB in the output object', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    const state = toStorageState(profile);
    expect((state as Record<string, unknown>)['indexedDB']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// toStorageState — exact Playwright storageState shape (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: output shape exactly matches Playwright storageState', () => {
  it('returns an object with exactly {cookies, origins} at the top level', () => {
    const profile = makeProfile({
      cookies: [makeCookie()],
      localStorage: { k: 'v' },
    });
    const state = toStorageState(profile);
    const keys = Object.keys(state).sort();
    expect(keys).toEqual(['cookies', 'origins']);
  });

  it('each cookie entry has exactly the documented Playwright cookie keys', () => {
    const profile = makeProfile({
      cookies: [makeCookie()],
      localStorage: {},
    });
    const state = toStorageState(profile);
    const cookieKeys = Object.keys(state.cookies[0]).sort();
    // Playwright cookie shape: name, value, domain, path, expires, httpOnly, secure, sameSite
    expect(cookieKeys).toEqual(
      ['domain', 'expires', 'httpOnly', 'name', 'path', 'sameSite', 'secure', 'value'].sort(),
    );
  });

  it('each origin entry has exactly {origin, localStorage} keys', () => {
    const profile = makeProfile({
      cookies: [],
      origin: 'https://example.com',
      localStorage: { x: 'y' },
    });
    const state = toStorageState(profile);
    const originKeys = Object.keys(state.origins[0]).sort();
    expect(originKeys).toEqual(['localStorage', 'origin'].sort());
  });

  it('localStorage entries have exactly {name, value} keys', () => {
    const profile = makeProfile({
      cookies: [],
      origin: 'https://example.com',
      localStorage: { myKey: 'myVal' },
    });
    const state = toStorageState(profile);
    const entryKeys = Object.keys(state.origins[0].localStorage[0]).sort();
    expect(entryKeys).toEqual(['name', 'value'].sort());
  });

  it('sameSite is one of the Playwright-accepted values (Strict|Lax|None)', () => {
    const sameSiteValues: Array<'no_restriction' | 'lax' | 'strict' | 'unspecified'> = [
      'no_restriction',
      'lax',
      'strict',
      'unspecified',
    ];
    const profile = makeProfile({
      cookies: sameSiteValues.map((ss, i) => makeCookie({ sameSite: ss, name: `cookie_${i}` })),
      localStorage: {},
    });
    const state = toStorageState(profile);
    const allowed = new Set(['Strict', 'Lax', 'None']);
    for (const c of state.cookies) {
      expect(allowed.has(c.sameSite)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// toStorageState — multi-cookie profile
// ---------------------------------------------------------------------------

describe('toStorageState: multiple cookies', () => {
  it('maps all cookies in the profile, preserving order', () => {
    const profile = makeProfile({
      cookies: [
        makeCookie({ name: 'a', value: '1' }),
        makeCookie({ name: 'b', value: '2' }),
        makeCookie({ name: 'c', value: '3' }),
      ],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies).toHaveLength(3);
    expect(state.cookies.map((c) => c.name)).toEqual(['a', 'b', 'c']);
  });

  it('handles an empty cookies array gracefully', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    const state = toStorageState(profile);
    expect(state.cookies).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// exportStorageStateJson — serialization (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('exportStorageStateJson', () => {
  it('returns a string', () => {
    const profile = makeProfile({ cookies: [makeCookie()], localStorage: { k: 'v' } });
    const json = exportStorageStateJson(profile);
    expect(typeof json).toBe('string');
  });

  it('parses back to the same object as toStorageState (round-trip)', () => {
    const profile = makeProfile({
      cookies: [
        makeCookie({ name: 'sess', value: 'tok', sameSite: 'lax', expirationDate: 9999999 }),
      ],
      localStorage: { userId: '99' },
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as PlaywrightStorageState;
    const direct = toStorageState(profile);
    expect(parsed).toEqual(direct);
  });

  it('is valid JSON (does not throw on JSON.parse)', () => {
    const profile = makeProfile({ cookies: [makeCookie()], localStorage: {} });
    const json = exportStorageStateJson(profile);
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it('JSON string contains the cookie name from the profile', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ name: 'special_auth' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    expect(json).toContain('special_auth');
  });
});

// ---------------------------------------------------------------------------
// validateForPlaywright — warning logic (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('validateForPlaywright: returns [] for clean cookies', () => {
  it('returns empty array for a well-formed cookie set', () => {
    const cookies = [
      makeCookie({ name: 'a', domain: 'example.com' }),
      makeCookie({ name: 'b', domain: 'api.example.com' }),
    ];
    const warnings = validateForPlaywright(cookies);
    expect(warnings).toEqual([]);
  });

  it('returns an array (not null/undefined) for empty input', () => {
    const warnings = validateForPlaywright([]);
    expect(Array.isArray(warnings)).toBe(true);
    expect(warnings).toEqual([]);
  });
});

describe('validateForPlaywright: warns for malformed cookies', () => {
  it('warns when domain is missing/empty', () => {
    const cookies = [makeCookie({ domain: '' })];
    const warnings = validateForPlaywright(cookies);
    expect(warnings.length).toBeGreaterThan(0);
    // Warning must be a non-empty string
    expect(typeof warnings[0]).toBe('string');
    expect(warnings[0].length).toBeGreaterThan(0);
  });

  it('warns when name is missing/empty', () => {
    const cookies = [makeCookie({ name: '' })];
    const warnings = validateForPlaywright(cookies);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('warns for multiple malformed cookies (one warning per issue at minimum)', () => {
    const cookies = [makeCookie({ domain: '' }), makeCookie({ name: '' })];
    const warnings = validateForPlaywright(cookies);
    // At least 2 warnings: one per malformed cookie
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('does not warn for a cookie with all required fields present', () => {
    const cookies = [
      makeCookie({
        name: 'auth',
        value: 'token123',
        domain: 'example.com',
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        expirationDate: 4102444800,
      }),
    ];
    const warnings = validateForPlaywright(cookies);
    expect(warnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// GAP TESTS: validateForPlaywright — empty path and empty value (gap)
// ---------------------------------------------------------------------------

describe('validateForPlaywright: warns on empty path and empty value (gap)', () => {
  it('warns when path is empty', () => {
    // Playwright requires a non-empty path. An empty path is malformed.
    const cookies = [makeCookie({ path: '' })];
    const warnings = validateForPlaywright(cookies);
    expect(warnings.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// GAP TESTS: exportStorageStateJson round-trip pins no_restriction → None
// ---------------------------------------------------------------------------

describe('exportStorageStateJson: round-trip pins sameSite no_restriction → None (gap)', () => {
  it('round-trips a cookie with sameSite=no_restriction: JSON parses to sameSite="None"', () => {
    // This pins the specific mapping so a future code change to a different
    // value (e.g. "no_restriction" or "NoRestriction") would break the test.
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'no_restriction', name: 'cross_site' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ sameSite: string }> };
    expect(parsed.cookies[0].sameSite).toBe('None');
  });

  it('round-trips a cookie with sameSite=lax: JSON parses to sameSite="Lax"', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'lax' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ sameSite: string }> };
    expect(parsed.cookies[0].sameSite).toBe('Lax');
  });
});
