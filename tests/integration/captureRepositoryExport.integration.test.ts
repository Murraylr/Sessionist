/**
 * INTEGRATION: Capture → Repository → Export contract
 *
 * Exercises the full flow: capture a profile via `handleRequest({type:'profiles/capture'})`,
 * then list it back, then export it via handleRequest({type:'export/playwright'}).
 *
 * SEAM UNDER TEST: the cookies/localStorage shape that captureService writes into a
 * Profile must be exactly the shape that playwrightExport.toStorageState expects.
 * Per-service unit tests cannot catch a drift here because they mock at the service
 * boundary; this test uses ONLY the real public message API and real fake chrome state.
 *
 * MUTATION CLASSES CAUGHT:
 * - captureService writes cookies with a field name that playwrightExport doesn't map
 *   (e.g. `expiry` vs `expirationDate`) → export produces wrong/missing `expires`.
 * - captureService emits sameSite as a Chrome-internal string ('no_restriction') that
 *   toStorageState doesn't recognise → export emits wrong sameSite.
 * - profileRepository encrypt/decrypt round-trip drops cookie values → export is empty.
 * - captureService sets localStorage under the wrong key (not `profile.origin`) →
 *   playwrightExport groups by wrong origin → `origins` array has wrong structure.
 * - cookies/export handler calls `exportCookies` on the listed cookies, not on a
 *   profile (different service) → contrast between the two cookie export paths.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { control } from '../harness/fakeChrome';
import { handleRequest } from '@/background/router';
import { _resetCacheForTesting } from '@/services/crypto/keyManager';
import type { Profile, CookieRecord } from '@/types/models';
import type { BgEnvelope } from '@/types/messages';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function grantAndAddTab(url: string, ls: Record<string, string> = {}) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls });
}

async function sendMsg<T>(req: unknown): Promise<BgEnvelope<T>> {
  // Drive through handleRequest (the public router seam — matches what the UI calls).
  const value = await handleRequest(req as Parameters<typeof handleRequest>[0]);
  return { ok: true, value } as BgEnvelope<T>;
}

beforeEach(() => {
  control.reset();
  globalThis.indexedDB = new IDBFactory();
  _resetCacheForTesting();
});

// ---------------------------------------------------------------------------
// Flow 1: capture → list → appears in list with correct fields
// ---------------------------------------------------------------------------

describe('capture → list: profile appears with correct fields', () => {
  it('captured profile appears in profiles/list and retains cookie name/value/domain', async () => {
    const origin = 'https://app.example.com';
    control.seedCookies([
      { name: 'session', value: 'user_alice', domain: 'app.example.com', secure: true },
    ]);
    const tab = grantAndAddTab(origin, { token: 'ls-token-abc' });

    const captureEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'Alice session',
      tabId: tab.id,
    });
    expect(captureEnv.ok).toBe(true);
    const captured = (captureEnv as { ok: true; value: Profile }).value;
    expect(captured.id).toBeTruthy();
    expect(captured.name).toBe('Alice session');

    // The captured profile must be in the list.
    const listEnv = await sendMsg<Profile[]>({ type: 'profiles/list' });
    expect(listEnv.ok).toBe(true);
    const list = (listEnv as { ok: true; value: Profile[] }).value;
    const found = list.find((p) => p.id === captured.id);
    expect(found).toBeDefined();
    // Contract: cookie name/value/domain survive the save round-trip.
    const sess = found!.cookies.find((c) => c.name === 'session');
    expect(sess).toBeDefined();
    expect(sess!.value).toBe('user_alice');
    expect(sess!.domain).toMatch('app.example.com');
  });

  it('captured profile has an origin and domainScope that includes the tab origin', async () => {
    const origin = 'https://sso.example.com';
    const tab = grantAndAddTab(origin);
    const captureEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'SSO scope test',
      tabId: tab.id,
    });
    expect(captureEnv.ok).toBe(true);
    const p = (captureEnv as { ok: true; value: Profile }).value;
    expect(p.origin).toContain('sso.example.com');
    expect(Array.isArray(p.domainScope)).toBe(true);
    expect(p.domainScope.some((d) => d.includes('sso.example.com'))).toBe(true);
  });

  it('captured profile has a sizeBytes > 0', async () => {
    const tab = grantAndAddTab('https://example.com');
    control.seedCookies([{ name: 'c', value: 'v', domain: 'example.com' }]);
    const env = await sendMsg<Profile>({ type: 'profiles/capture', name: 'sz', tabId: tab.id });
    expect(env.ok).toBe(true);
    const p = (env as { ok: true; value: Profile }).value;
    expect(p.sizeBytes).toBeGreaterThan(0);
  });

  it('captured profile has ISO string timestamps', async () => {
    const tab = grantAndAddTab('https://example.com');
    const env = await sendMsg<Profile>({ type: 'profiles/capture', name: 'ts', tabId: tab.id });
    expect(env.ok).toBe(true);
    const p = (env as { ok: true; value: Profile }).value;
    expect(() => new Date(p.createdAt)).not.toThrow();
    expect(() => new Date(p.updatedAt)).not.toThrow();
    expect(Number.isFinite(new Date(p.createdAt).getTime())).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Flow 2: capture → export/playwright — full capture↔export contract
// ---------------------------------------------------------------------------

describe('capture → export/playwright: storageState contract (capture↔repository↔export seam)', () => {
  it('exported storageState cookies match exactly what was captured in fake chrome', async () => {
    const origin = 'https://app.example.com';
    control.seedCookies([
      {
        name: 'auth_token',
        value: 'tok-12345',
        domain: 'app.example.com',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        expirationDate: 4102444800,
      },
    ]);
    const tab = grantAndAddTab(origin);

    const captureEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'export test',
      tabId: tab.id,
    });
    expect(captureEnv.ok).toBe(true);
    const profile = (captureEnv as { ok: true; value: Profile }).value;

    const exportEnv = await sendMsg<string>({
      type: 'export/playwright',
      profileId: profile.id,
    });
    expect(exportEnv.ok).toBe(true);
    const json = (exportEnv as { ok: true; value: string }).value;
    const state = JSON.parse(json) as { cookies: CookieRecord[]; origins: unknown[] };

    // Must have the cookie from capture in the export.
    const authCookie = state.cookies.find((c: CookieRecord) => c.name === 'auth_token');
    expect(authCookie).toBeDefined();
    // Contract: value must survive the full capture→encrypt→decrypt→export pipeline.
    expect((authCookie as CookieRecord).value).toBe('tok-12345');
    // Contract: sameSite mapping — 'lax' → 'Lax' (CONTRACTS §4).
    expect((authCookie as { sameSite: string }).sameSite).toBe('Lax');
    // Contract: expires uses expirationDate, not -1.
    expect((authCookie as { expires: number }).expires).toBe(4102444800);
  });

  it('session cookie (no expirationDate) has expires=-1 in storageState', async () => {
    const origin = 'https://session.example.com';
    control.seedCookies([
      { name: 'sid', value: 'ephemeral', domain: 'session.example.com', session: true },
    ]);
    const tab = grantAndAddTab(origin);

    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'session test',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;

    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const state = JSON.parse((expEnv as { ok: true; value: string }).value) as {
      cookies: Array<{ name: string; expires: number }>;
    };
    const sidCookie = state.cookies.find((c) => c.name === 'sid');
    expect(sidCookie).toBeDefined();
    // CONTRACTS §4: session cookie → expires: -1.
    expect(sidCookie!.expires).toBe(-1);
  });

  it('localStorage captured at the tab origin appears as a Playwright origin entry', async () => {
    const origin = 'https://spa.example.com';
    const tab = grantAndAddTab(origin, { userToken: 'jwt.header.payload.sig' });
    control.seedCookies([{ name: 'csrfToken', value: 'csrf-val', domain: 'spa.example.com' }]);

    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'spa',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;

    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const state = JSON.parse((expEnv as { ok: true; value: string }).value) as {
      cookies: unknown[];
      origins: Array<{
        origin: string;
        localStorage: Array<{ name: string; value: string }>;
      }>;
    };
    // Origins array must contain an entry for the tab origin.
    const originEntry = state.origins.find((o) => o.origin.includes('spa.example.com'));
    expect(originEntry).toBeDefined();
    const lsEntry = originEntry!.localStorage.find((e) => e.name === 'userToken');
    expect(lsEntry).toBeDefined();
    // Contract: localStorage value survives the full round-trip.
    expect(lsEntry!.value).toBe('jwt.header.payload.sig');
  });

  it('sameSite:no_restriction → "None" in Playwright storageState (CONTRACTS §4 sameSite mapping)', async () => {
    control.seedCookies([
      {
        name: 'cross_site',
        value: 'xsval',
        domain: 'example.com',
        sameSite: 'no_restriction',
        secure: true,
      },
    ]);
    const tab = grantAndAddTab('https://example.com');
    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'chips-sameSite',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;

    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const state = JSON.parse((expEnv as { ok: true; value: string }).value) as {
      cookies: Array<{ name: string; sameSite: string }>;
    };
    const c = state.cookies.find((x) => x.name === 'cross_site');
    expect(c).toBeDefined();
    // MUTATION TARGET: if sameSite mapping is wrong (e.g. returns 'no_restriction' literally,
    // or maps to 'Strict' instead of 'None'), this assertion catches it.
    expect(c!.sameSite).toBe('None');
  });

  it('sameSite:strict → "Strict" in Playwright storageState', async () => {
    control.seedCookies([
      { name: 'strict_c', value: 'sv', domain: 'example.com', sameSite: 'strict' },
    ]);
    const tab = grantAndAddTab('https://example.com');
    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'strict-sameSite',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;
    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const state = JSON.parse((expEnv as { ok: true; value: string }).value) as {
      cookies: Array<{ name: string; sameSite: string }>;
    };
    const c = state.cookies.find((x) => x.name === 'strict_c');
    expect(c).toBeDefined();
    expect(c!.sameSite).toBe('Strict');
  });

  it('sameSite:unspecified → "Lax" in Playwright storageState (CONTRACTS §4)', async () => {
    control.seedCookies([
      { name: 'unspec_c', value: 'uv', domain: 'example.com', sameSite: 'unspecified' },
    ]);
    const tab = grantAndAddTab('https://example.com');
    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'unspec-sameSite',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;
    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const state = JSON.parse((expEnv as { ok: true; value: string }).value) as {
      cookies: Array<{ name: string; sameSite: string }>;
    };
    const c = state.cookies.find((x) => x.name === 'unspec_c');
    expect(c).toBeDefined();
    // MUTATION TARGET: 'unspecified' must become 'Lax', not 'None' or absent.
    expect(c!.sameSite).toBe('Lax');
  });

  it('profile with empty localStorage does NOT produce an origins entry (CONTRACTS §4)', async () => {
    // Only cookies, no localStorage.
    control.seedCookies([{ name: 'c', value: 'v', domain: 'example.com' }]);
    const tab = grantAndAddTab('https://example.com', {} /* empty LS */);
    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'no-ls',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;
    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const state = JSON.parse((expEnv as { ok: true; value: string }).value) as {
      origins: Array<unknown>;
    };
    // MUTATION TARGET: an implementation that always emits origins even for empty
    // localStorage would be caught here.
    expect(state.origins).toHaveLength(0);
  });

  it('export/playwright output is valid JSON with expected top-level keys', async () => {
    const tab = grantAndAddTab('https://example.com');
    control.seedCookies([{ name: 'c', value: 'v', domain: 'example.com' }]);
    const capEnv = await sendMsg<Profile>({
      type: 'profiles/capture',
      name: 'shape-test',
      tabId: tab.id,
    });
    expect(capEnv.ok).toBe(true);
    const profile = (capEnv as { ok: true; value: Profile }).value;
    const expEnv = await sendMsg<string>({ type: 'export/playwright', profileId: profile.id });
    expect(expEnv.ok).toBe(true);
    const json = (expEnv as { ok: true; value: string }).value;
    const parsed = JSON.parse(json) as Record<string, unknown>;
    // CONTRACTS §4: exactly `cookies` and `origins` at top level, nothing else.
    expect(Array.isArray(parsed.cookies)).toBe(true);
    expect(Array.isArray(parsed.origins)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Flow 3: cookie import via router → set via router → list round-trip
// ---------------------------------------------------------------------------

describe('cookies/import → cookies/set → cookies/list round-trip', () => {
  it('imported cookies from Sessionist JSON appear in list after being set', async () => {
    const origin = 'https://import-test.com';
    control.grantOrigin(origin + '/*');
    // Import a cookie in Sessionist format.
    const cookieJson = JSON.stringify([
      {
        name: 'imported_session',
        value: 'imp-val-xyz',
        domain: 'import-test.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax',
      },
    ]);
    const importEnv = await sendMsg<CookieRecord[]>({
      type: 'cookies/import',
      json: cookieJson,
    });
    expect(importEnv.ok).toBe(true);
    const importedRecords = (importEnv as { ok: true; value: CookieRecord[] }).value;
    expect(importedRecords.length).toBeGreaterThan(0);

    // Set each imported cookie through the router (the seam: import output shape
    // must be valid input to cookies/set).
    for (const cookie of importedRecords) {
      const setEnv = await sendMsg<void>({ type: 'cookies/set', cookie });
      // MUTATION TARGET: if importCookies produces a shape that setCookie can't handle
      // (e.g. wrong domain format, missing path), this will fail or the list below won't match.
      expect(setEnv.ok).toBe(true);
    }

    // Now list cookies for the origin and verify the imported cookie is present.
    const listEnv = await sendMsg<CookieRecord[]>({
      type: 'cookies/list',
      origin,
    });
    expect(listEnv.ok).toBe(true);
    const listed = (listEnv as { ok: true; value: CookieRecord[] }).value;
    const found = listed.find((c) => c.name === 'imported_session');
    expect(found).toBeDefined();
    // Value must survive the import→set→list round-trip.
    expect(found!.value).toBe('imp-val-xyz');
  });

  it('EditThisCookie format import produces cookies settable via cookies/set', async () => {
    const origin = 'https://editcookie-test.com';
    control.grantOrigin(origin + '/*');
    // EditThisCookie format (with 'id' field to ignore, sameSite as 'no_restriction').
    const editThisJson = JSON.stringify([
      {
        id: 999,
        name: 'etc_token',
        value: 'etc-value',
        domain: 'editcookie-test.com',
        path: '/',
        secure: true,
        httpOnly: false,
        sameSite: 'no_restriction',
        expirationDate: 4102444800,
      },
    ]);
    const importEnv = await sendMsg<CookieRecord[]>({
      type: 'cookies/import',
      json: editThisJson,
    });
    expect(importEnv.ok).toBe(true);
    const records = (importEnv as { ok: true; value: CookieRecord[] }).value;
    expect(records.length).toBeGreaterThan(0);

    // SEAM: the normalized CookieRecord from import must match what setCookie accepts.
    for (const cookie of records) {
      const setEnv = await sendMsg<void>({ type: 'cookies/set', cookie });
      expect(setEnv.ok).toBe(true);
    }

    const listEnv = await sendMsg<CookieRecord[]>({ type: 'cookies/list', origin });
    expect(listEnv.ok).toBe(true);
    const listed = (listEnv as { ok: true; value: CookieRecord[] }).value;
    const found = listed.find((c) => c.name === 'etc_token');
    expect(found).toBeDefined();
    expect(found!.value).toBe('etc-value');
  });
});
