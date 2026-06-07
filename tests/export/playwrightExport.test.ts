/**
 * Contract tests for Playwright storageState export.
 *
 * References:
 *   PRD §9.3 (MVP), §13.7 (implementation notes)
 *   CONTRACTS.md §4 (authoritative sameSite mapping, expires, origins grouping)
 *
 * Every test fails against the current NotImplementedError stub and must pass
 * only when the implementation is correct. Never assert NotImplementedError.
 *
 * MUTATION CLASSES KILLED:
 *   - sameSite: wrong mapping for any of the 4 input values
 *   - sameSite: all-Lax, all-Strict, all-None implementations
 *   - expires: returns 0 instead of -1 for session cookies
 *   - expires: expirationDate:0 boundary (zero is a valid expiry, not session)
 *   - expires: uses session field instead of expirationDate presence
 *   - httpOnly/secure: swapped fields
 *   - origins: hardcoded URL instead of profile.origin
 *   - origins: emits origin when localStorage is empty
 *   - origins: uses [key, value] tuples instead of {name, value} objects
 *   - origins: includes sessionStorage or indexedDB
 *   - output shape: extra top-level keys, missing keys
 *   - exportStorageStateJson: not a valid JSON string
 *   - validateForPlaywright: always returns [] (never warns)
 *   - validateForPlaywright: warns for valid cookies
 *   - validateForPlaywright: only one warning for multiple issues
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

  it('maps httpOnly=true verbatim', () => {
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

  it('maps secure=true verbatim', () => {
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

  it('httpOnly and secure are NOT swapped — httpOnly=true,secure=false round-trips correctly', () => {
    // Kills mutant: httpOnly and secure fields are accidentally swapped.
    const profile = makeProfile({
      cookies: [makeCookie({ httpOnly: true, secure: false })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].httpOnly).toBe(true);
    expect(state.cookies[0].secure).toBe(false);
  });

  it('httpOnly and secure are NOT swapped — httpOnly=false,secure=true round-trips correctly', () => {
    // Kills mutant: swapped assignment; both false/true → true/false.
    const profile = makeProfile({
      cookies: [makeCookie({ httpOnly: false, secure: true })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].httpOnly).toBe(false);
    expect(state.cookies[0].secure).toBe(true);
  });

  it('maps a cookie value that contains special characters verbatim', () => {
    // Kills mutant: value gets encoded/escaped rather than passed verbatim.
    const value = 'val"with"quotes\nand\nnewlines';
    const profile = makeProfile({
      cookies: [makeCookie({ value })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].value).toBe(value);
  });
});

// ---------------------------------------------------------------------------
// toStorageState — expires mapping (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: expires mapping', () => {
  it('uses expirationDate as expires when set to a future timestamp', () => {
    const expirationDate = 4102444800; // 2100-01-01
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(expirationDate);
  });

  it('uses -1 for session cookies (expirationDate absent, session=true)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: undefined, session: true })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(-1);
  });

  it('uses -1 when expirationDate is undefined regardless of session flag', () => {
    // CONTRACTS.md §4: expires = expirationDate if set, else -1
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: undefined, session: false })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(-1);
  });

  it('uses expirationDate even when session=true is also set (expirationDate wins)', () => {
    // CONTRACTS.md §4: presence of expirationDate → use it, even if session:true
    const expirationDate = 9999999;
    const profile = makeProfile({
      cookies: [makeCookie({ session: true, expirationDate })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(expirationDate);
  });

  it('uses 0 (not -1) when expirationDate is exactly 0 — zero is a set value (epoch)', () => {
    // CONTRACTS.md §4: "expirationDate if set, else -1".
    // expirationDate:0 is set (Unix epoch 1970-01-01). It must NOT become -1.
    // Kills mutant: falsy-check (if (!expirationDate)) treating 0 as "not set".
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: 0 })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(0);
  });

  it('uses a near-future timestamp verbatim (not clamped)', () => {
    // Kills mutant: expires gets clamped or altered.
    const expirationDate = 1735689600; // 2025-01-01
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].expires).toBe(1735689600);
  });
});

// ---------------------------------------------------------------------------
// toStorageState — sameSite mapping (CONTRACTS.md §4)
// All four input values must be tested AND the specific output values pinned.
// ---------------------------------------------------------------------------

describe('toStorageState: sameSite mapping', () => {
  it('maps lax → Lax (lowercase l)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'lax' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('Lax');
  });

  it('maps lax → NOT Strict and NOT None', () => {
    // Kills mutant: lax → Strict or lax → None
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'lax' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).not.toBe('Strict');
    expect(state.cookies[0].sameSite).not.toBe('None');
  });

  it('maps strict → Strict (capital S)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'strict' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('Strict');
  });

  it('maps strict → NOT Lax and NOT None', () => {
    // Kills mutant: strict → Lax (common mistake: default case catches it)
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'strict' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).not.toBe('Lax');
    expect(state.cookies[0].sameSite).not.toBe('None');
  });

  it('maps no_restriction → None (capital N)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'no_restriction' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('None');
  });

  it('maps no_restriction → NOT Lax and NOT Strict', () => {
    // Kills mutant: no_restriction → Lax (falls through to default)
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'no_restriction' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).not.toBe('Lax');
    expect(state.cookies[0].sameSite).not.toBe('Strict');
  });

  it('maps unspecified → Lax (CONTRACTS.md §4: Playwright has no unspecified)', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'unspecified' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('Lax');
  });

  it('maps unspecified → NOT None and NOT Strict', () => {
    // Kills mutant: unspecified → None (e.g., treating "not specified" as "no restriction")
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'unspecified' })],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).not.toBe('None');
    expect(state.cookies[0].sameSite).not.toBe('Strict');
  });

  it('all four sameSite values map to exactly one of Strict|Lax|None', () => {
    // Kills mutant: any value maps outside the Playwright-accepted set.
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

  it('four distinct inputs produce the correct four outputs in order', () => {
    // Single test that pins the complete mapping table; kills all four swap mutants.
    const profile = makeProfile({
      cookies: [
        makeCookie({ sameSite: 'no_restriction', name: 'c0' }),
        makeCookie({ sameSite: 'lax', name: 'c1' }),
        makeCookie({ sameSite: 'strict', name: 'c2' }),
        makeCookie({ sameSite: 'unspecified', name: 'c3' }),
      ],
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies[0].sameSite).toBe('None');
    expect(state.cookies[1].sameSite).toBe('Lax');
    expect(state.cookies[2].sameSite).toBe('Strict');
    expect(state.cookies[3].sameSite).toBe('Lax');
  });
});

// ---------------------------------------------------------------------------
// toStorageState — origins grouping (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: origins grouping', () => {
  it('emits origins with localStorage as [{name, value}] pairs (not [key, value] tuples)', () => {
    // Kills mutant: [[key, value], ...] array instead of [{name, value}, ...]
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

  it('localStorage entry uses property name "name" (not "key")', () => {
    // Kills mutant: {key: k, value: v} instead of {name: k, value: v}
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: { myKey: 'myVal' },
      cookies: [],
    });
    const state = toStorageState(profile);
    const entry = state.origins[0].localStorage[0];
    expect(entry).toHaveProperty('name', 'myKey');
    expect(entry).not.toHaveProperty('key');
  });

  it('localStorage entry uses property name "value" (not "val" or "data")', () => {
    // Kills mutant: {name: k, val: v} or {name: k, data: v}
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: { myKey: 'myVal' },
      cookies: [],
    });
    const state = toStorageState(profile);
    const entry = state.origins[0].localStorage[0];
    expect(entry).toHaveProperty('value', 'myVal');
    expect(entry).not.toHaveProperty('val');
    expect(entry).not.toHaveProperty('data');
  });

  it('omits origin entirely when localStorage is empty', () => {
    // CONTRACTS.md §4: empty localStorage → that origin is omitted
    // Kills mutant: emits origins:[{origin, localStorage:[]}] even when empty
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: {},
      cookies: [],
    });
    const state = toStorageState(profile);
    expect(state.origins).toHaveLength(0);
  });

  it('produces origins:[] (not undefined/null) when localStorage is empty', () => {
    // Kills mutant: returns origins:undefined or omits origins field
    const profile = makeProfile({ localStorage: {}, cookies: [] });
    const state = toStorageState(profile);
    expect(state.origins).toEqual([]);
    expect(Array.isArray(state.origins)).toBe(true);
  });

  it('groups localStorage under the profile.origin URL (not a hardcoded value)', () => {
    // Kills mutant: hardcoded 'https://example.com' instead of profile.origin
    const profile = makeProfile({
      origin: 'https://staging.myapp.io',
      localStorage: { userId: '42' },
      cookies: [],
    });
    const state = toStorageState(profile);
    expect(state.origins[0].origin).toBe('https://staging.myapp.io');
    expect(state.origins[0].origin).not.toBe('https://example.com');
  });

  it('two profiles with different origins produce origins with different URLs', () => {
    // Kills mutant: hardcoded origin value
    const p1 = makeProfile({
      origin: 'https://app.one.com',
      localStorage: { k: 'v' },
      cookies: [],
    });
    const p2 = makeProfile({
      origin: 'https://app.two.com',
      localStorage: { k: 'v' },
      cookies: [],
    });
    expect(toStorageState(p1).origins[0].origin).toBe('https://app.one.com');
    expect(toStorageState(p2).origins[0].origin).toBe('https://app.two.com');
  });

  it('excludes sessionStorage keys from origins localStorage entries', () => {
    // Kills mutant: merges sessionStorage into localStorage entries
    const profile = makeProfile({
      origin: 'https://example.com',
      localStorage: { key: 'val' },
      sessionStorage: { sess: 'sesval' },
      cookies: [],
    });
    const state = toStorageState(profile);
    const lsNames = state.origins[0].localStorage.map((e) => e.name);
    expect(lsNames).toContain('key');
    expect(lsNames).not.toContain('sess');
  });

  it('produces empty origins[] when localStorage is empty (with cookies present)', () => {
    // Kills mutant: emits origins even when empty, treating cookies as the trigger
    const profile = makeProfile({
      localStorage: {},
      cookies: [makeCookie()],
    });
    const state = toStorageState(profile);
    expect(state.origins).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// toStorageState — excluded stores (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: excluded stores', () => {
  it('does not include a sessionStorage key in the output object', () => {
    // Kills mutant: passes sessionStorage through as top-level key
    const profile = makeProfile({
      sessionStorage: { key: 'should-not-appear' },
      localStorage: {},
      cookies: [],
    });
    const state = toStorageState(profile);
    expect((state as Record<string, unknown>)['sessionStorage']).toBeUndefined();
  });

  it('does not include an indexedDB key in the output object', () => {
    // Kills mutant: adds empty indexedDB array
    const profile = makeProfile({ cookies: [], localStorage: {} });
    const state = toStorageState(profile);
    expect((state as Record<string, unknown>)['indexedDB']).toBeUndefined();
  });

  it('sessionStorage values do not appear inside origins localStorage entries', () => {
    // Comprehensive: sessionStorage value must not appear anywhere in the output
    const profile = makeProfile({
      sessionStorage: { secretSess: 'session-only-value' },
      localStorage: { normalKey: 'normal-value' },
      cookies: [],
    });
    const state = toStorageState(profile);
    for (const origin of state.origins) {
      for (const entry of origin.localStorage) {
        expect(entry.name).not.toBe('secretSess');
        expect(entry.value).not.toBe('session-only-value');
      }
    }
  });
});

// ---------------------------------------------------------------------------
// toStorageState — output shape (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('toStorageState: output shape exactly matches Playwright storageState', () => {
  it('returns an object with exactly {cookies, origins} at the top level', () => {
    // Kills mutant: extra keys (e.g., sessionStorage, indexedDB, version) added
    const profile = makeProfile({
      cookies: [makeCookie()],
      localStorage: { k: 'v' },
    });
    const state = toStorageState(profile);
    const keys = Object.keys(state).sort();
    expect(keys).toEqual(['cookies', 'origins']);
  });

  it('each cookie entry has exactly the 8 documented Playwright cookie keys', () => {
    // Kills mutant: extra fields (e.g., hostOnly, storeId, partitionKey) leak into output
    const profile = makeProfile({
      cookies: [makeCookie()],
      localStorage: {},
    });
    const state = toStorageState(profile);
    const cookieKeys = Object.keys(state.cookies[0]).sort();
    expect(cookieKeys).toEqual(
      ['domain', 'expires', 'httpOnly', 'name', 'path', 'sameSite', 'secure', 'value'].sort(),
    );
  });

  it('each origin entry has exactly {origin, localStorage} keys', () => {
    // Kills mutant: extra keys on origin entries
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
    // Kills mutant: {key, value}, {name, val}, or extra properties
    const profile = makeProfile({
      cookies: [],
      origin: 'https://example.com',
      localStorage: { myKey: 'myVal' },
    });
    const state = toStorageState(profile);
    const entryKeys = Object.keys(state.origins[0].localStorage[0]).sort();
    expect(entryKeys).toEqual(['name', 'value'].sort());
  });
});

// ---------------------------------------------------------------------------
// toStorageState — multiple cookies
// ---------------------------------------------------------------------------

describe('toStorageState: multiple cookies', () => {
  it('maps all cookies preserving order', () => {
    // Kills mutant: reverses order, deduplicates, or drops some cookies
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
    expect(state.cookies.map((c) => c.value)).toEqual(['1', '2', '3']);
  });

  it('handles an empty cookies array gracefully', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    const state = toStorageState(profile);
    expect(state.cookies).toEqual([]);
  });

  it('handles 10 cookies correctly (boundary: large profile)', () => {
    // Kills mutant: off-by-one in loop
    const profile = makeProfile({
      cookies: Array.from({ length: 10 }, (_, i) => makeCookie({ name: `c${i}`, value: `v${i}` })),
      localStorage: {},
    });
    const state = toStorageState(profile);
    expect(state.cookies).toHaveLength(10);
    expect(state.cookies[9].name).toBe('c9');
    expect(state.cookies[9].value).toBe('v9');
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

  it('is valid JSON (does not throw on JSON.parse)', () => {
    const profile = makeProfile({ cookies: [makeCookie()], localStorage: {} });
    const json = exportStorageStateJson(profile);
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it('parses back to the same object as toStorageState (round-trip)', () => {
    // Kills mutant: exportStorageStateJson uses a different structure than toStorageState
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

  it('JSON string contains the cookie name from the profile', () => {
    const profile = makeProfile({
      cookies: [makeCookie({ name: 'special_auth' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    expect(json).toContain('special_auth');
  });

  it('pins no_restriction → "None" in the serialized JSON string', () => {
    // Kills mutant: any other value for no_restriction in JSON output
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'no_restriction', name: 'cross_site' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ sameSite: string }> };
    expect(parsed.cookies[0].sameSite).toBe('None');
    // Must not serialize the raw internal value
    expect(json).not.toContain('no_restriction');
  });

  it('pins lax → "Lax" in the serialized JSON string', () => {
    // Kills mutant: raw 'lax' leaks into the JSON
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'lax' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ sameSite: string }> };
    expect(parsed.cookies[0].sameSite).toBe('Lax');
    expect(json).not.toContain('"lax"');
  });

  it('pins strict → "Strict" in the serialized JSON string', () => {
    // Kills mutant: raw 'strict' or wrong case in JSON
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'strict' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ sameSite: string }> };
    expect(parsed.cookies[0].sameSite).toBe('Strict');
    expect(json).not.toContain('"strict"');
  });

  it('pins unspecified → "Lax" in the serialized JSON string', () => {
    // Kills mutant: unspecified leaks as raw value or maps to None
    const profile = makeProfile({
      cookies: [makeCookie({ sameSite: 'unspecified' })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ sameSite: string }> };
    expect(parsed.cookies[0].sameSite).toBe('Lax');
    expect(json).not.toContain('unspecified');
  });

  it('serializes expires:-1 for session cookies (not 0 or null)', () => {
    // Kills mutant: 0 or null used instead of -1 for session cookies
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: undefined, session: true })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ expires: number }> };
    expect(parsed.cookies[0].expires).toBe(-1);
  });

  it('serializes expirationDate:0 as expires:0 in JSON (zero is a valid epoch value)', () => {
    // Kills mutant: 0 treated as falsy → -1 instead
    const profile = makeProfile({
      cookies: [makeCookie({ expirationDate: 0 })],
      localStorage: {},
    });
    const json = exportStorageStateJson(profile);
    const parsed = JSON.parse(json) as { cookies: Array<{ expires: number }> };
    expect(parsed.cookies[0].expires).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// validateForPlaywright — warning logic (CONTRACTS.md §4)
// ---------------------------------------------------------------------------

describe('validateForPlaywright: returns [] for clean cookies', () => {
  it('returns empty array for a well-formed cookie set', () => {
    const cookies = [
      makeCookie({ name: 'a', domain: 'example.com', path: '/' }),
      makeCookie({ name: 'b', domain: 'api.example.com', path: '/' }),
    ];
    const warnings = validateForPlaywright(cookies);
    expect(warnings).toEqual([]);
  });

  it('returns an array (never null/undefined) for empty input', () => {
    const warnings = validateForPlaywright([]);
    expect(Array.isArray(warnings)).toBe(true);
    expect(warnings).toEqual([]);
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

  it('warns when path is empty', () => {
    // Playwright requires a non-empty path.
    // Kills mutant: validateForPlaywright only checks domain and name.
    const cookies = [makeCookie({ path: '' })];
    const warnings = validateForPlaywright(cookies);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('each malformed cookie produces at least one warning (two separate bad cookies → ≥2 warnings)', () => {
    // Kills mutant: stops after first warning regardless of number of bad cookies
    const cookies = [makeCookie({ domain: '' }), makeCookie({ name: '' })];
    const warnings = validateForPlaywright(cookies);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('all warnings are non-empty strings', () => {
    const cookies = [
      makeCookie({ domain: '' }),
      makeCookie({ name: '' }),
      makeCookie({ path: '' }),
    ];
    const warnings = validateForPlaywright(cookies);
    for (const w of warnings) {
      expect(typeof w).toBe('string');
      expect(w.length).toBeGreaterThan(0);
    }
  });

  it('one cookie with empty domain and empty name both generate warnings', () => {
    // Kills mutant: only one warning generated when one cookie has multiple issues.
    const cookies = [makeCookie({ domain: '', name: '' })];
    const warnings = validateForPlaywright(cookies);
    // At least 2 warnings — one for domain, one for name
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });
});
