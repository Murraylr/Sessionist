/**
 * Tests for src/services/cookies/cookieImportExport.ts
 *
 * Contract: CONTRACTS.md §1 (cookie JSON import/export)
 * PRD: §9.1 (round-trip), §9.5 (import onboarding — EditThisCookie / Cookie-Editor)
 *
 * Every test must fail against the current stub (NotImplementedError or assertion)
 * and pass only against a correct implementation. Never assert NotImplementedError.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import { makeCookie } from '../harness/factories';
import { detectFormat, importCookies, exportCookies } from '@/services/cookies/cookieImportExport';
import type { CookieRecord } from '@/types/models';

beforeEach(() => {
  control.reset();
});

// ---------------------------------------------------------------------------
// Helper data fixtures
// ---------------------------------------------------------------------------

/** A minimal valid Sessionist JSON array (the exported format). */
function sessionistJson(overrides: Partial<CookieRecord>[] = []): string {
  const cookies: CookieRecord[] = overrides.length
    ? overrides.map((o) => makeCookie(o))
    : [makeCookie()];
  // Produce Sessionist JSON manually so we can test importCookies without
  // relying on exportCookies (chicken-and-egg).
  return JSON.stringify(
    cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      secure: c.secure,
      httpOnly: c.httpOnly,
      sameSite: c.sameSite,
      ...(c.expirationDate != null ? { expirationDate: c.expirationDate } : {}),
      ...(c.hostOnly != null ? { hostOnly: c.hostOnly } : {}),
      ...(c.session != null ? { session: c.session } : {}),
      ...(c.storeId != null ? { storeId: c.storeId } : {}),
      ...(c.partitionKey != null ? { partitionKey: c.partitionKey } : {}),
    })),
  );
}

/** EditThisCookie export sample for a typical session cookie. */
const ETC_SAMPLE = JSON.stringify([
  {
    id: 1,
    name: 'sessionId',
    value: 'abc123',
    domain: '.example.com',
    path: '/',
    secure: true,
    httpOnly: true,
    expirationDate: 4102444800,
    sameSite: 'no_restriction',
    session: false,
    storeId: '0',
  },
]);

/** EditThisCookie sample with sameSite = unspecified. */
const ETC_SAMPLE_UNSPECIFIED = JSON.stringify([
  {
    id: 2,
    name: 'pref',
    value: 'dark',
    domain: 'example.com',
    path: '/',
    secure: false,
    httpOnly: false,
    expirationDate: 4102444800,
    sameSite: 'unspecified',
    session: false,
  },
]);

/** Cookie-Editor export sample (camelCase, sameSite lowercase). */
const CE_SAMPLE = JSON.stringify([
  {
    name: 'token',
    value: 'xyz789',
    domain: 'example.com',
    path: '/api',
    secure: true,
    httpOnly: false,
    expirationDate: 4102444800,
    sameSite: 'lax',
    session: false,
  },
]);

/** Cookie-Editor sample with sameSite = no_restriction. */
const CE_SAMPLE_NO_RESTRICTION = JSON.stringify([
  {
    name: 'cross',
    value: 'val',
    domain: 'example.com',
    path: '/',
    secure: true,
    httpOnly: false,
    sameSite: 'no_restriction',
  },
]);

// ---------------------------------------------------------------------------
// detectFormat
// ---------------------------------------------------------------------------

describe('detectFormat', () => {
  it('detects Sessionist format', () => {
    const json = sessionistJson();
    const fmt = detectFormat(json);
    expect(fmt).toBe('sessionist');
  });

  it('detects EditThisCookie format (has id field)', () => {
    expect(detectFormat(ETC_SAMPLE)).toBe('editthiscookie');
  });

  it('detects EditThisCookie format with sameSite=unspecified', () => {
    expect(detectFormat(ETC_SAMPLE_UNSPECIFIED)).toBe('editthiscookie');
  });

  it('detects Cookie-Editor format', () => {
    expect(detectFormat(CE_SAMPLE)).toBe('cookie-editor');
  });

  it('returns "unknown" for malformed JSON', () => {
    expect(detectFormat('not json at all {')).toBe('unknown');
  });

  it('returns "unknown" for a non-array JSON value', () => {
    expect(detectFormat(JSON.stringify({ name: 'c' }))).toBe('unknown');
  });

  it('returns "unknown" for an empty string', () => {
    expect(detectFormat('')).toBe('unknown');
  });

  it('returns "unknown" for JSON null', () => {
    expect(detectFormat('null')).toBe('unknown');
  });

  it('returns "unknown" for a JSON number', () => {
    expect(detectFormat('42')).toBe('unknown');
  });

  it('returns "unknown" for an empty array []', () => {
    // An empty array has no items to inspect for format signals; must be unknown or sessionist.
    // Contract §1 says detectFormat returns one of the four literals. Empty array is ambiguous.
    // We accept either 'unknown' or 'sessionist' here — both are safe.
    const result = detectFormat('[]');
    expect(['unknown', 'sessionist']).toContain(result);
  });

  it('importCookies returns [] for an empty array — user-observable behaviour', () => {
    // The user-observable outcome of importing an empty array is no cookies.
    // This test is stronger than checking detectFormat('[]') which is ambiguous.
    const result = importCookies('[]');
    expect(result).toEqual([]);
  });

  it('returns "sessionist" for a minimal Sessionist record (session:true, lacks storeId)', () => {
    // session:true is a Sessionist-exclusive marker; Cookie-Editor uses session:false at most.
    const minimal = JSON.stringify([
      {
        name: 'c',
        value: 'v',
        domain: 'x.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax',
        session: true,
      },
    ]);
    expect(detectFormat(minimal)).toBe('sessionist');
  });

  it('returns a known format string (never throws) for well-formed JSON', () => {
    const knownFormats = ['sessionist', 'editthiscookie', 'cookie-editor', 'unknown'];
    const result = detectFormat(sessionistJson());
    expect(knownFormats).toContain(result);
  });
});

// ---------------------------------------------------------------------------
// exportCookies
// ---------------------------------------------------------------------------

describe('exportCookies', () => {
  it('returns a JSON string (parseable)', () => {
    const cookies = [makeCookie()];
    const json = exportCookies(cookies);
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it('returns a JSON array', () => {
    const cookies = [makeCookie()];
    const result = JSON.parse(exportCookies(cookies));
    expect(Array.isArray(result)).toBe(true);
  });

  it('exports empty array when given empty input', () => {
    const result = JSON.parse(exportCookies([]));
    expect(result).toEqual([]);
  });

  it('serializes name field', () => {
    const cookies = [makeCookie({ name: 'myName' })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].name).toBe('myName');
  });

  it('serializes value field', () => {
    const cookies = [makeCookie({ value: 'myValue' })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].value).toBe('myValue');
  });

  it('serializes domain field', () => {
    const cookies = [makeCookie({ domain: 'test.example.com' })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].domain).toBe('test.example.com');
  });

  it('serializes path field', () => {
    const cookies = [makeCookie({ path: '/some/path' })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].path).toBe('/some/path');
  });

  it('serializes secure flag', () => {
    const cookies = [makeCookie({ secure: true })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].secure).toBe(true);
  });

  it('serializes httpOnly flag', () => {
    const cookies = [makeCookie({ httpOnly: true })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].httpOnly).toBe(true);
  });

  it('serializes sameSite field', () => {
    for (const ss of ['no_restriction', 'lax', 'strict', 'unspecified'] as const) {
      const cookies = [makeCookie({ sameSite: ss })];
      const result = JSON.parse(exportCookies(cookies));
      expect(result[0].sameSite).toBe(ss);
    }
  });

  it('serializes expirationDate when present', () => {
    const expiry = 4102444800;
    const cookies = [makeCookie({ expirationDate: expiry })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].expirationDate).toBe(expiry);
  });

  it('omits or leaves undefined expirationDate for session cookies', () => {
    const { expirationDate: _e, ...rest } = makeCookie();
    const sessionCookie: CookieRecord = { ...rest, session: true };
    const result = JSON.parse(exportCookies([sessionCookie]));
    expect(result[0].expirationDate).toBeUndefined();
  });

  it('serializes storeId when present', () => {
    const cookies = [makeCookie({ storeId: '5' })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].storeId).toBe('5');
  });

  it('serializes partitionKey when present', () => {
    const cookies = [makeCookie({ partitionKey: 'https://top.com' })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].partitionKey).toBe('https://top.com');
  });

  it('serializes hostOnly when present', () => {
    const cookies = [makeCookie({ hostOnly: true })];
    const result = JSON.parse(exportCookies(cookies));
    expect(result[0].hostOnly).toBe(true);
  });

  it('serializes session flag when present', () => {
    const cookies = [makeCookie({ session: false })];
    const result = JSON.parse(exportCookies(cookies));
    // session:false should be preserved (not undefined)
    expect(result[0].session).toBe(false);
  });

  it('does NOT include locked field (internal UI annotation — not part of transfer format)', () => {
    const cookies = [makeCookie({ locked: true })];
    const result = JSON.parse(exportCookies(cookies));
    // The locked field is a UI-layer concept; it must not be exported
    expect(result[0].locked).toBeUndefined();
  });

  it('exports multiple cookies', () => {
    const cookies = [
      makeCookie({ name: 'a' }),
      makeCookie({ name: 'b' }),
      makeCookie({ name: 'c' }),
    ];
    const result = JSON.parse(exportCookies(cookies));
    expect(result).toHaveLength(3);
    const names = result.map((c: { name: string }) => c.name);
    expect(names).toContain('a');
    expect(names).toContain('b');
    expect(names).toContain('c');
  });
});

// ---------------------------------------------------------------------------
// Round-trip: exportCookies → importCookies (Sessionist format)
// ---------------------------------------------------------------------------

describe('round-trip: exportCookies → importCookies', () => {
  it('round-trips name', () => {
    const cookies = [makeCookie({ name: 'roundTrip' })];
    const imported = importCookies(exportCookies(cookies));
    expect(imported[0]!.name).toBe('roundTrip');
  });

  it('round-trips value', () => {
    const cookies = [makeCookie({ value: 'secret-val-42' })];
    const imported = importCookies(exportCookies(cookies));
    expect(imported[0]!.value).toBe('secret-val-42');
  });

  it('round-trips domain', () => {
    const cookies = [makeCookie({ domain: 'api.example.com' })];
    const imported = importCookies(exportCookies(cookies));
    expect(imported[0]!.domain).toBe('api.example.com');
  });

  it('round-trips path', () => {
    const cookies = [makeCookie({ path: '/v2/auth' })];
    const imported = importCookies(exportCookies(cookies));
    expect(imported[0]!.path).toBe('/v2/auth');
  });

  it('round-trips secure flag', () => {
    for (const secure of [true, false]) {
      const imported = importCookies(exportCookies([makeCookie({ secure })]));
      expect(imported[0]!.secure).toBe(secure);
    }
  });

  it('round-trips httpOnly flag', () => {
    for (const httpOnly of [true, false]) {
      const imported = importCookies(exportCookies([makeCookie({ httpOnly })]));
      expect(imported[0]!.httpOnly).toBe(httpOnly);
    }
  });

  it('round-trips sameSite for all four values', () => {
    for (const ss of ['no_restriction', 'lax', 'strict', 'unspecified'] as const) {
      const imported = importCookies(exportCookies([makeCookie({ sameSite: ss })]));
      expect(imported[0]!.sameSite).toBe(ss);
    }
  });

  it('round-trips expirationDate', () => {
    const expiry = 4102444800;
    const imported = importCookies(exportCookies([makeCookie({ expirationDate: expiry })]));
    expect(imported[0]!.expirationDate).toBe(expiry);
  });

  it('round-trips storeId', () => {
    const imported = importCookies(exportCookies([makeCookie({ storeId: '7' })]));
    expect(imported[0]!.storeId).toBe('7');
  });

  it('round-trips partitionKey', () => {
    const imported = importCookies(
      exportCookies([makeCookie({ partitionKey: 'https://top.com' })]),
    );
    expect(imported[0]!.partitionKey).toBe('https://top.com');
  });

  it('round-trips hostOnly', () => {
    const imported = importCookies(exportCookies([makeCookie({ hostOnly: true })]));
    expect(imported[0]!.hostOnly).toBe(true);
  });

  it('round-trips multiple cookies with no data loss', () => {
    const original = [
      makeCookie({ name: 'a', value: 'va', secure: true, sameSite: 'strict' }),
      makeCookie({ name: 'b', value: 'vb', httpOnly: true, sameSite: 'lax' }),
    ];
    const imported = importCookies(exportCookies(original));
    expect(imported).toHaveLength(2);
    const byName = Object.fromEntries(imported.map((c) => [c.name, c]));
    expect(byName['a']!.value).toBe('va');
    expect(byName['a']!.secure).toBe(true);
    expect(byName['a']!.sameSite).toBe('strict');
    expect(byName['b']!.value).toBe('vb');
    expect(byName['b']!.httpOnly).toBe(true);
    expect(byName['b']!.sameSite).toBe('lax');
  });
});

// ---------------------------------------------------------------------------
// importCookies — Sessionist format
// ---------------------------------------------------------------------------

describe('importCookies — Sessionist format', () => {
  it('imports a single Sessionist cookie record', () => {
    const json = sessionistJson([{ name: 'tok', value: 'xyz' }]);
    const result = importCookies(json);
    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe('tok');
    expect(result[0]!.value).toBe('xyz');
  });

  it('imports empty Sessionist array', () => {
    const result = importCookies('[]');
    expect(result).toEqual([]);
  });

  it('applies default path "/" if missing from import', () => {
    const minimal = JSON.stringify([{ name: 'c', value: 'v', domain: 'example.com' }]);
    const result = importCookies(minimal);
    expect(result[0]!.path).toBe('/');
  });

  it('applies default secure:false if missing', () => {
    const minimal = JSON.stringify([{ name: 'c', value: 'v', domain: 'example.com', path: '/' }]);
    const result = importCookies(minimal);
    expect(result[0]!.secure).toBe(false);
  });

  it('applies default httpOnly:false if missing', () => {
    const minimal = JSON.stringify([{ name: 'c', value: 'v', domain: 'example.com', path: '/' }]);
    const result = importCookies(minimal);
    expect(result[0]!.httpOnly).toBe(false);
  });

  it('applies default sameSite:"unspecified" if missing', () => {
    const minimal = JSON.stringify([{ name: 'c', value: 'v', domain: 'example.com', path: '/' }]);
    const result = importCookies(minimal);
    expect(result[0]!.sameSite).toBe('unspecified');
  });

  it('returns CookieRecord[] (has all required fields after normalization)', () => {
    const result = importCookies(sessionistJson());
    const c = result[0]!;
    expect(typeof c.name).toBe('string');
    expect(typeof c.value).toBe('string');
    expect(typeof c.domain).toBe('string');
    expect(typeof c.path).toBe('string');
    expect(typeof c.secure).toBe('boolean');
    expect(typeof c.httpOnly).toBe('boolean');
    expect(typeof c.sameSite).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// importCookies — EditThisCookie format
// ---------------------------------------------------------------------------

describe('importCookies — EditThisCookie format', () => {
  it('imports the ETC sample without errors', () => {
    expect(() => importCookies(ETC_SAMPLE)).not.toThrow();
  });

  it('maps name correctly from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.name).toBe('sessionId');
  });

  it('maps value correctly from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.value).toBe('abc123');
  });

  it('maps domain correctly from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.domain).toBe('.example.com');
  });

  it('maps secure flag from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.secure).toBe(true);
  });

  it('maps httpOnly from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.httpOnly).toBe(true);
  });

  it('maps expirationDate from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.expirationDate).toBe(4102444800);
  });

  it('maps sameSite "no_restriction" from ETC format to "no_restriction"', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.sameSite).toBe('no_restriction');
  });

  it('maps sameSite "unspecified" from ETC format to "unspecified"', () => {
    const result = importCookies(ETC_SAMPLE_UNSPECIFIED);
    expect(result[0]!.sameSite).toBe('unspecified');
  });

  it('ignores the "id" field (does not appear on CookieRecord)', () => {
    const result = importCookies(ETC_SAMPLE);
    expect((result[0] as Record<string, unknown>)['id']).toBeUndefined();
  });

  it('maps path correctly from ETC format', () => {
    const result = importCookies(ETC_SAMPLE);
    expect(result[0]!.path).toBe('/');
  });

  it('imports multiple ETC cookies', () => {
    const multi = JSON.stringify([
      {
        id: 1,
        name: 'a',
        value: '1',
        domain: 'example.com',
        path: '/',
        secure: false,
        httpOnly: false,
        expirationDate: 9999999999,
        sameSite: 'lax',
      },
      {
        id: 2,
        name: 'b',
        value: '2',
        domain: 'example.com',
        path: '/',
        secure: true,
        httpOnly: true,
        expirationDate: 9999999999,
        sameSite: 'strict',
      },
    ]);
    const result = importCookies(multi);
    expect(result).toHaveLength(2);
    expect(result.map((c) => c.name)).toContain('a');
    expect(result.map((c) => c.name)).toContain('b');
  });
});

// ---------------------------------------------------------------------------
// importCookies — Cookie-Editor format
// ---------------------------------------------------------------------------

describe('importCookies — Cookie-Editor format', () => {
  it('imports the Cookie-Editor sample without errors', () => {
    expect(() => importCookies(CE_SAMPLE)).not.toThrow();
  });

  it('maps name from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.name).toBe('token');
  });

  it('maps value from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.value).toBe('xyz789');
  });

  it('maps sameSite "lax" from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.sameSite).toBe('lax');
  });

  it('maps sameSite "no_restriction" from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE_NO_RESTRICTION);
    expect(result[0]!.sameSite).toBe('no_restriction');
  });

  it('maps expirationDate from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.expirationDate).toBe(4102444800);
  });

  it('maps path from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.path).toBe('/api');
  });

  it('maps secure from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.secure).toBe(true);
  });

  it('maps httpOnly from Cookie-Editor format', () => {
    const result = importCookies(CE_SAMPLE);
    expect(result[0]!.httpOnly).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// importCookies — error / malformed input
// ---------------------------------------------------------------------------

describe('importCookies — malformed/invalid input', () => {
  it('throws a normal Error (not NotImplementedError) for malformed JSON', () => {
    expect(() => importCookies('{bad json')).toThrow();
    try {
      importCookies('{bad json');
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).name).not.toBe('NotImplementedError');
    }
  });

  it('throws a normal Error for a JSON object (non-array)', () => {
    expect(() => importCookies(JSON.stringify({ name: 'c' }))).toThrow();
    try {
      importCookies(JSON.stringify({ name: 'c' }));
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).name).not.toBe('NotImplementedError');
    }
  });

  it('throws a normal Error for JSON null', () => {
    expect(() => importCookies('null')).toThrow();
  });

  it('throws a normal Error for a JSON number', () => {
    expect(() => importCookies('42')).toThrow();
  });

  it('throws a normal Error for a JSON string', () => {
    expect(() => importCookies('"hello"')).toThrow();
  });

  it('throws for an empty string', () => {
    expect(() => importCookies('')).toThrow();
  });

  it('does NOT throw NotImplementedError for malformed input', () => {
    // The error must be a normal (non-stub) Error
    let caught: unknown;
    try {
      importCookies('not json');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeDefined();
    expect((caught as Error).name).not.toBe('NotImplementedError');
  });
});

// ---------------------------------------------------------------------------
// Field normalization defaults
// ---------------------------------------------------------------------------

describe('importCookies — field normalization', () => {
  it('applies path default "/" when field is missing', () => {
    const result = importCookies(JSON.stringify([{ name: 'c', value: 'v', domain: 'x.com' }]));
    expect(result[0]!.path).toBe('/');
  });

  it('applies secure default false when field is missing', () => {
    const result = importCookies(
      JSON.stringify([{ name: 'c', value: 'v', domain: 'x.com', path: '/' }]),
    );
    expect(result[0]!.secure).toBe(false);
  });

  it('applies httpOnly default false when field is missing', () => {
    const result = importCookies(
      JSON.stringify([{ name: 'c', value: 'v', domain: 'x.com', path: '/' }]),
    );
    expect(result[0]!.httpOnly).toBe(false);
  });

  it('applies sameSite default "unspecified" when field is missing', () => {
    const result = importCookies(
      JSON.stringify([{ name: 'c', value: 'v', domain: 'x.com', path: '/' }]),
    );
    expect(result[0]!.sameSite).toBe('unspecified');
  });

  it('preserves explicitly-set fields over defaults', () => {
    const result = importCookies(
      JSON.stringify([
        {
          name: 'c',
          value: 'v',
          domain: 'x.com',
          path: '/sub',
          secure: true,
          httpOnly: true,
          sameSite: 'strict',
        },
      ]),
    );
    expect(result[0]!.path).toBe('/sub');
    expect(result[0]!.secure).toBe(true);
    expect(result[0]!.httpOnly).toBe(true);
    expect(result[0]!.sameSite).toBe('strict');
  });

  it('defaults missing value field to empty string (not undefined)', () => {
    // A cookie record in the wild may omit value; it must be normalized to ''
    const result = importCookies(JSON.stringify([{ name: 'c', domain: 'x.com' }]));
    expect(result[0]!.value).toBe('');
    expect(typeof result[0]!.value).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// exportCookies — locked field never exported (even when true)
// ---------------------------------------------------------------------------

describe('exportCookies — locked field excluded', () => {
  it('does NOT export locked:true on a locked cookie', () => {
    const cookie = makeCookie({ locked: true });
    const result = JSON.parse(exportCookies([cookie]));
    expect(result[0].locked).toBeUndefined();
  });

  it('does NOT export locked:false either (always absent)', () => {
    const cookie = makeCookie({ locked: false });
    const result = JSON.parse(exportCookies([cookie]));
    expect(result[0].locked).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// detectFormat — edge: storeId distinguishes sessionist vs cookie-editor
// ---------------------------------------------------------------------------

describe('detectFormat — additional format signals', () => {
  it('returns sessionist for array with storeId field (no id, no session:true)', () => {
    const json = JSON.stringify([
      {
        name: 'c',
        value: 'v',
        domain: 'x.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax',
        storeId: '0',
      },
    ]);
    const fmt = detectFormat(json);
    expect(fmt).toBe('sessionist');
  });

  it('returns cookie-editor for array without storeId, with session:false', () => {
    // Cookie-Editor typically has no storeId and has session:false
    const json = JSON.stringify([
      {
        name: 'token',
        value: 'xyz789',
        domain: 'example.com',
        path: '/api',
        secure: true,
        httpOnly: false,
        expirationDate: 4102444800,
        sameSite: 'lax',
        session: false,
      },
    ]);
    const fmt = detectFormat(json);
    expect(fmt).toBe('cookie-editor');
  });

  it('returns editthiscookie for an array with numeric id (even if other fields look like sessionist)', () => {
    const json = JSON.stringify([
      {
        id: 99,
        name: 'c',
        value: 'v',
        domain: 'x.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax',
        storeId: '0',
        session: true,
      },
    ]);
    const fmt = detectFormat(json);
    expect(fmt).toBe('editthiscookie');
  });
});

// ---------------------------------------------------------------------------
// importCookies — duplicate cookies in same import batch
// ---------------------------------------------------------------------------

describe('importCookies — duplicate cookies in same batch', () => {
  it('imports all records including duplicates (no deduplication during import)', () => {
    // importCookies is a pure parser; deduplication is chrome.cookies.set's job
    const json = JSON.stringify([
      { name: 'dup', value: 'a', domain: 'x.com' },
      { name: 'dup', value: 'b', domain: 'x.com' },
    ]);
    const result = importCookies(json);
    expect(result).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// importCookies — unicode values are preserved
// ---------------------------------------------------------------------------

describe('importCookies — unicode and long values', () => {
  it('preserves unicode values in import', () => {
    const unicodeVal = '日本語テスト 🍪';
    const json = JSON.stringify([{ name: 'u', value: unicodeVal, domain: 'x.com' }]);
    const result = importCookies(json);
    expect(result[0]!.value).toBe(unicodeVal);
  });

  it('preserves very long values (>4000 chars) in import', () => {
    const longVal = 'x'.repeat(4001);
    const json = JSON.stringify([{ name: 'big', value: longVal, domain: 'x.com' }]);
    const result = importCookies(json);
    expect(result[0]!.value).toBe(longVal);
    expect(result[0]!.value.length).toBe(4001);
  });
});

// ---------------------------------------------------------------------------
// exportCookies + importCookies round-trip — unicode and long values
// ---------------------------------------------------------------------------

describe('round-trip — unicode and long values', () => {
  it('round-trips unicode cookie values without corruption', () => {
    const unicodeVal = 'テスト 🔐 אבג';
    const cookies = [makeCookie({ value: unicodeVal })];
    const imported = importCookies(exportCookies(cookies));
    expect(imported[0]!.value).toBe(unicodeVal);
  });

  it('round-trips very long cookie names', () => {
    const longName = 'n'.repeat(500);
    const cookies = [makeCookie({ name: longName })];
    const imported = importCookies(exportCookies(cookies));
    expect(imported[0]!.name).toBe(longName);
  });
});
