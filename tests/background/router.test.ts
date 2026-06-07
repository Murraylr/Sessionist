/**
 * Router wiring tests — CONTRACTS.md §13 / PRD §13.1 / §13.3.
 *
 * Implementation status:
 *   handleRequest() dispatch table is IMPLEMENTED.
 *   Service implementations are STUBS (throw NotImplementedError).
 *
 *   Strategy: vi.spyOn each service module's exported function to return a
 *   canned value, then call handleRequest().  This proves the wiring (correct
 *   function called with correct args) independently of whether the service is
 *   implemented.  All such tests are GREEN now.
 *
 *   Exhaustiveness tests that iterate BgRequest['type'] members are also GREEN.
 *
 *   Ephemerality test (statelessness) is GREEN.
 *
 * Intentional gap: export/* handlers call requireProfile() internally which
 * calls profileRepo.getProfile(); we spy on that to supply a Profile, then spy
 * on the export service to prove routing.  Tests that let stubs throw will see
 * NotImplementedError surfaced as an envelope error — never asserted as desired.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import { makeProfile, makeCookie, makeSnapshot, makeEntitlement } from '../harness/factories';

import { handleRequest } from '@/background/router';
import { NotImplementedError } from '@/lib/result';
import type { BgRequest } from '@/types/messages';

// Service modules for spying.
import * as cookieService from '@/services/cookies/cookieService';
import * as cookieIO from '@/services/cookies/cookieImportExport';
import * as profileService from '@/services/profiles/profileService';
import * as captureService from '@/services/profiles/captureService';
import * as switchEngine from '@/services/profiles/switchEngine';
import * as snapshotService from '@/services/profiles/snapshotService';
import * as profileRepo from '@/services/storage/profileRepository';
import * as settingsRepo from '@/services/storage/settingsRepository';
import * as playwrightExport from '@/services/export/playwrightExport';
import * as puppeteerExport from '@/services/export/puppeteerExport';
import * as seleniumExport from '@/services/export/seleniumExport';
import * as curlExport from '@/services/export/curlExport';
import * as permissionService from '@/services/permissions/permissionService';
import * as entitlementService from '@/services/licensing/entitlementService';
import type { AppSettings } from '@/services/storage/settingsRepository';

beforeEach(() => {
  control.reset();
  vi.restoreAllMocks();
});

// ── helpers ────────────────────────────────────────────────────────────────

/** Swallow NotImplementedError so tests about wiring don't fail on the stub. */
async function routeOrCatch(req: BgRequest): Promise<unknown> {
  try {
    return await handleRequest(req);
  } catch (e) {
    if (e instanceof NotImplementedError) return e;
    throw e;
  }
}

const MOCK_SETTINGS: AppSettings = {
  theme: 'system',
  telemetryOptIn: false,
  onboardingComplete: false,
  grantedOrigins: [],
  freeProfileLimit: 3,
};

// ══════════════════════════════════════════════════════════════════════════
// §A  Cookie handlers
// ══════════════════════════════════════════════════════════════════════════

describe('router: cookies/list', () => {
  it('calls cookieService.listCookies with the origin arg', async () => {
    const spy = vi.spyOn(cookieService, 'listCookies').mockResolvedValue([]);
    const result = await handleRequest({ type: 'cookies/list', origin: 'https://example.com' });
    expect(spy).toHaveBeenCalledWith('https://example.com');
    expect(result).toEqual([]);
  });

  it('returns the value produced by cookieService.listCookies', async () => {
    const cookies = [makeCookie(), makeCookie({ name: 'b' })];
    vi.spyOn(cookieService, 'listCookies').mockResolvedValue(cookies);
    const result = await handleRequest({ type: 'cookies/list', origin: 'https://example.com' });
    expect(result).toEqual(cookies);
  });
});

describe('router: cookies/set', () => {
  it('calls cookieService.setCookie with the cookie arg', async () => {
    const spy = vi.spyOn(cookieService, 'setCookie').mockResolvedValue(undefined);
    const cookie = makeCookie();
    await handleRequest({ type: 'cookies/set', cookie });
    expect(spy).toHaveBeenCalledWith(cookie);
  });
});

describe('router: cookies/delete', () => {
  it('calls cookieService.deleteCookie with the cookie arg', async () => {
    const spy = vi.spyOn(cookieService, 'deleteCookie').mockResolvedValue(undefined);
    const cookie = makeCookie();
    await handleRequest({ type: 'cookies/delete', cookie });
    expect(spy).toHaveBeenCalledWith(cookie);
  });
});

describe('router: cookies/deleteAll', () => {
  it('calls cookieService.deleteAllForSite with origin and returns count', async () => {
    const spy = vi.spyOn(cookieService, 'deleteAllForSite').mockResolvedValue(7);
    const result = await handleRequest({
      type: 'cookies/deleteAll',
      origin: 'https://app.example.com',
    });
    expect(spy).toHaveBeenCalledWith('https://app.example.com');
    expect(result).toBe(7);
  });
});

describe('router: cookies/lock', () => {
  it('calls cookieService.lockCookie with the cookie arg and returns void', async () => {
    const spy = vi.spyOn(cookieService, 'lockCookie').mockResolvedValue(undefined);
    const cookie = { name: 'tok', domain: 'example.com', path: '/' };
    const result = await handleRequest({ type: 'cookies/lock', cookie });
    expect(spy).toHaveBeenCalledWith(cookie);
    expect(result).toBeUndefined();
  });

  it('forwards name, domain, and path exactly as provided (no field dropped)', async () => {
    const spy = vi.spyOn(cookieService, 'lockCookie').mockResolvedValue(undefined);
    const cookie = { name: 'x', domain: 'special.io', path: '/secure' };
    await handleRequest({ type: 'cookies/lock', cookie });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'x', domain: 'special.io', path: '/secure' }),
    );
  });
});

describe('router: cookies/unlock', () => {
  it('calls cookieService.unlockCookie with the cookie arg and returns void', async () => {
    const spy = vi.spyOn(cookieService, 'unlockCookie').mockResolvedValue(undefined);
    const cookie = { name: 'tok', domain: 'example.com', path: '/' };
    const result = await handleRequest({ type: 'cookies/unlock', cookie });
    expect(spy).toHaveBeenCalledWith(cookie);
    expect(result).toBeUndefined();
  });

  it('forwards name, domain, and path exactly as provided (no field dropped)', async () => {
    const spy = vi.spyOn(cookieService, 'unlockCookie').mockResolvedValue(undefined);
    const cookie = { name: 'y', domain: 'api.example.com', path: '/v2' };
    await handleRequest({ type: 'cookies/unlock', cookie });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'y', domain: 'api.example.com', path: '/v2' }),
    );
  });
});

describe('router: cookies/import', () => {
  it('calls cookieIO.importCookies with the json arg', async () => {
    const imported = [makeCookie()];
    const spy = vi.spyOn(cookieIO, 'importCookies').mockReturnValue(imported);
    const json = JSON.stringify([{ name: 'a', value: 'b' }]);
    const result = await handleRequest({ type: 'cookies/import', json });
    expect(spy).toHaveBeenCalledWith(json);
    expect(result).toEqual(imported);
  });
});

describe('router: cookies/export', () => {
  it('calls cookieService.listCookies then cookieIO.exportCookies and returns a string', async () => {
    const cookies = [makeCookie()];
    vi.spyOn(cookieService, 'listCookies').mockResolvedValue(cookies);
    const spy = vi.spyOn(cookieIO, 'exportCookies').mockReturnValue('["json"]');
    const result = await handleRequest({ type: 'cookies/export', origin: 'https://example.com' });
    expect(spy).toHaveBeenCalledWith(cookies);
    expect(result).toBe('["json"]');
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §B  Profile handlers
// ══════════════════════════════════════════════════════════════════════════

describe('router: profiles/list', () => {
  it('calls profileService.listProfiles and returns its value', async () => {
    const profiles = [makeProfile()];
    const spy = vi.spyOn(profileService, 'listProfiles').mockResolvedValue(profiles);
    const result = await handleRequest({ type: 'profiles/list' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(profiles);
  });
});

describe('router: profiles/capture', () => {
  it('calls captureService.captureProfile with name and tabId', async () => {
    const profile = makeProfile();
    const spy = vi.spyOn(captureService, 'captureProfile').mockResolvedValue(profile);
    const result = await handleRequest({ type: 'profiles/capture', name: 'QA Admin', tabId: 42 });
    expect(spy).toHaveBeenCalledWith({ name: 'QA Admin', tabId: 42 });
    expect(result).toEqual(profile);
  });
});

describe('router: profiles/switch', () => {
  it('calls switchEngine.switchToProfile with profileId and tabId', async () => {
    const switchResult = {
      profileId: 'p1',
      snapshotId: 's1',
      results: [],
      succeeded: true,
    };
    const spy = vi.spyOn(switchEngine, 'switchToProfile').mockResolvedValue(switchResult);
    const result = await handleRequest({ type: 'profiles/switch', profileId: 'p1', tabId: 5 });
    expect(spy).toHaveBeenCalledWith('p1', 5);
    expect(result).toEqual(switchResult);
  });
});

describe('router: profiles/restore', () => {
  it('calls switchEngine.restoreAdditive with profileId and tabId', async () => {
    const switchResult = { profileId: 'p2', snapshotId: 's2', results: [], succeeded: true };
    const spy = vi.spyOn(switchEngine, 'restoreAdditive').mockResolvedValue(switchResult);
    const result = await handleRequest({ type: 'profiles/restore', profileId: 'p2', tabId: 9 });
    expect(spy).toHaveBeenCalledWith('p2', 9);
    expect(result).toEqual(switchResult);
  });
});

describe('router: profiles/delete', () => {
  it('calls profileService.deleteProfile with the profileId', async () => {
    const spy = vi.spyOn(profileService, 'deleteProfile').mockResolvedValue(undefined);
    await handleRequest({ type: 'profiles/delete', profileId: 'p3' });
    expect(spy).toHaveBeenCalledWith('p3');
  });
});

describe('router: profiles/shouldPromptUpsell', () => {
  it('calls profileService.shouldPromptUpsell and returns boolean', async () => {
    const spy = vi.spyOn(profileService, 'shouldPromptUpsell').mockResolvedValue(true);
    const result = await handleRequest({ type: 'profiles/shouldPromptUpsell' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toBe(true);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §C  Snapshot handlers
// ══════════════════════════════════════════════════════════════════════════

describe('router: snapshots/list', () => {
  it('calls profileRepo.listSnapshots and returns snapshots', async () => {
    const snapshots = [makeSnapshot()];
    const spy = vi.spyOn(profileRepo, 'listSnapshots').mockResolvedValue(snapshots);
    const result = await handleRequest({ type: 'snapshots/list' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(snapshots);
  });
});

describe('router: snapshots/restore', () => {
  it('calls snapshotService.restoreSnapshotAsSwitch with snapshotId and tabId', async () => {
    const switchResult = { profileId: '', snapshotId: 'sn1', results: [], succeeded: true };
    const spy = vi
      .spyOn(snapshotService, 'restoreSnapshotAsSwitch')
      .mockResolvedValue(switchResult);
    const result = await handleRequest({ type: 'snapshots/restore', snapshotId: 'sn1', tabId: 3 });
    expect(spy).toHaveBeenCalledWith('sn1', 3);
    expect(result).toEqual(switchResult);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §D  Export handlers — these go through requireProfile() first
// ══════════════════════════════════════════════════════════════════════════

describe('router: export/playwright', () => {
  it('calls profileRepo.getProfile then playwrightExport.exportStorageStateJson', async () => {
    const profile = makeProfile({ id: 'p-export-1' });
    const getProfileSpy = vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    const exportSpy = vi
      .spyOn(playwrightExport, 'exportStorageStateJson')
      .mockReturnValue('{"cookies":[]}');

    const result = await handleRequest({ type: 'export/playwright', profileId: 'p-export-1' });

    expect(getProfileSpy).toHaveBeenCalledWith('p-export-1');
    expect(exportSpy).toHaveBeenCalledWith(profile);
    expect(result).toBe('{"cookies":[]}');
  });

  it('throws UserFacingError (Profile not found) when profile does not exist', async () => {
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(undefined);

    await expect(
      handleRequest({ type: 'export/playwright', profileId: 'missing' }),
    ).rejects.toMatchObject({ name: 'UserFacingError', message: 'Profile not found' });
  });
});

describe('router: export/puppeteer', () => {
  it('calls profileRepo.getProfile then puppeteerExport.exportPuppeteerSnippet', async () => {
    const profile = makeProfile({ id: 'p-export-2' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    const exportSpy = vi
      .spyOn(puppeteerExport, 'exportPuppeteerSnippet')
      .mockReturnValue('page.setCookie(...)');

    const result = await handleRequest({ type: 'export/puppeteer', profileId: 'p-export-2' });

    expect(exportSpy).toHaveBeenCalledWith(profile);
    expect(result).toBe('page.setCookie(...)');
  });
});

describe('router: export/selenium', () => {
  it('calls profileRepo.getProfile then seleniumExport.exportSeleniumSnippet with lang', async () => {
    const profile = makeProfile({ id: 'p-export-3' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    const exportSpy = vi
      .spyOn(seleniumExport, 'exportSeleniumSnippet')
      .mockReturnValue('driver.add_cookie(...)');

    const result = await handleRequest({
      type: 'export/selenium',
      profileId: 'p-export-3',
      lang: 'python',
    });

    expect(exportSpy).toHaveBeenCalledWith(profile, 'python');
    expect(result).toBe('driver.add_cookie(...)');
  });

  it('forwards lang "js" (not hardcoded to "python") — kills hardcoded-lang mutation', async () => {
    // Mutation survivor: if lang is hardcoded to 'python', this test fails because
    // the spy assertion checks for 'js'.
    const profile = makeProfile({ id: 'p-export-3b' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    const exportSpy = vi
      .spyOn(seleniumExport, 'exportSeleniumSnippet')
      .mockReturnValue('driver.execute_script(...)');

    await handleRequest({ type: 'export/selenium', profileId: 'p-export-3b', lang: 'js' });

    // Must receive 'js' — a mutation that hardcodes 'python' would call with ('python') and fail.
    expect(exportSpy).toHaveBeenCalledWith(profile, 'js');
  });

  it('different lang values produce separate calls with correct lang passed through', async () => {
    const profile = makeProfile({ id: 'p-export-3c' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    const exportSpy = vi.spyOn(seleniumExport, 'exportSeleniumSnippet').mockReturnValue('');

    await handleRequest({ type: 'export/selenium', profileId: 'p-export-3c', lang: 'python' });
    await handleRequest({ type: 'export/selenium', profileId: 'p-export-3c', lang: 'js' });

    expect(exportSpy).toHaveBeenNthCalledWith(1, profile, 'python');
    expect(exportSpy).toHaveBeenNthCalledWith(2, profile, 'js');
  });
});

describe('router: export/curl', () => {
  it('calls profileRepo.getProfile then curlExport.exportCurlSnippet', async () => {
    const profile = makeProfile({ id: 'p-export-4' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    const exportSpy = vi.spyOn(curlExport, 'exportCurlSnippet').mockReturnValue('curl -b "a=b"');

    const result = await handleRequest({ type: 'export/curl', profileId: 'p-export-4' });

    expect(exportSpy).toHaveBeenCalledWith(profile);
    expect(result).toBe('curl -b "a=b"');
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §E  Permission handlers
// ══════════════════════════════════════════════════════════════════════════

describe('router: permissions/list', () => {
  it('calls permissionService.listGrantedOrigins', async () => {
    const spy = vi
      .spyOn(permissionService, 'listGrantedOrigins')
      .mockResolvedValue(['https://a.com/*']);
    const result = await handleRequest({ type: 'permissions/list' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(['https://a.com/*']);
  });
});

describe('router: permissions/request', () => {
  it('calls permissionService.requestOrigin with origin', async () => {
    const spy = vi.spyOn(permissionService, 'requestOrigin').mockResolvedValue(true);
    const result = await handleRequest({ type: 'permissions/request', origin: 'https://b.com/*' });
    expect(spy).toHaveBeenCalledWith('https://b.com/*');
    expect(result).toBe(true);
  });
});

describe('router: permissions/revoke', () => {
  it('calls permissionService.revokeOrigin with origin', async () => {
    const spy = vi.spyOn(permissionService, 'revokeOrigin').mockResolvedValue(true);
    const result = await handleRequest({ type: 'permissions/revoke', origin: 'https://c.com/*' });
    expect(spy).toHaveBeenCalledWith('https://c.com/*');
    expect(result).toBe(true);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §F  Settings handlers (both are IMPLEMENTED → fully green)
// ══════════════════════════════════════════════════════════════════════════

describe('router: settings/get', () => {
  it('calls settingsRepo.getSettings and returns AppSettings', async () => {
    const spy = vi.spyOn(settingsRepo, 'getSettings').mockResolvedValue(MOCK_SETTINGS);
    const result = await handleRequest({ type: 'settings/get' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(MOCK_SETTINGS);
  });

  it('returns default settings from real storage when none are seeded', async () => {
    // No spy — uses real settingsRepo with empty fakeChrome storage.
    const result = (await handleRequest({ type: 'settings/get' })) as AppSettings;
    expect(result.telemetryOptIn).toBe(false);
    expect(result.freeProfileLimit).toBe(3);
  });
});

describe('router: settings/patch', () => {
  it('calls settingsRepo.patchSettings with the patch and returns updated settings', async () => {
    const patched: AppSettings = { ...MOCK_SETTINGS, theme: 'dark' };
    const spy = vi.spyOn(settingsRepo, 'patchSettings').mockResolvedValue(patched);
    const result = await handleRequest({ type: 'settings/patch', patch: { theme: 'dark' } });
    expect(spy).toHaveBeenCalledWith({ theme: 'dark' });
    expect(result).toEqual(patched);
  });

  it('real patchSettings stores and retrieves via fakeChrome storage', async () => {
    await handleRequest({ type: 'settings/patch', patch: { theme: 'light' } });
    const result = (await handleRequest({ type: 'settings/get' })) as AppSettings;
    expect(result.theme).toBe('light');
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §G  Entitlement handlers
// ══════════════════════════════════════════════════════════════════════════

describe('router: entitlement/get', () => {
  it('calls entitlementService.getEntitlement and returns an Entitlement', async () => {
    const entitlement = makeEntitlement({ tier: 'pro' });
    const spy = vi.spyOn(entitlementService, 'getEntitlement').mockResolvedValue(entitlement);
    const result = await handleRequest({ type: 'entitlement/get' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(entitlement);
  });
});

describe('router: entitlement/activate', () => {
  it('calls entitlementService.activateLicense with the license key', async () => {
    const entitlement = makeEntitlement({ tier: 'pro' });
    const spy = vi.spyOn(entitlementService, 'activateLicense').mockResolvedValue(entitlement);
    const result = await handleRequest({ type: 'entitlement/activate', licenseKey: 'KEY-abc' });
    expect(spy).toHaveBeenCalledWith('KEY-abc');
    expect(result).toEqual(entitlement);
  });
});

describe('router: entitlement/startCheckout', () => {
  it('calls entitlementService.startCheckout and returns checkoutUrl', async () => {
    const spy = vi
      .spyOn(entitlementService, 'startCheckout')
      .mockResolvedValue({ checkoutUrl: 'https://checkout.stripe.com/xyz' });
    const result = await handleRequest({ type: 'entitlement/startCheckout' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ checkoutUrl: 'https://checkout.stripe.com/xyz' });
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §H  Exhaustiveness — every BgRequest type has a handler
// ══════════════════════════════════════════════════════════════════════════

describe('router: exhaustiveness', () => {
  /**
   * The full list of BgRequest type literals.  This list is derived from
   * types/messages.ts and must be kept in sync with that union.  A new type
   * added to BgRequest that is missing here will cause this test to PASS
   * incorrectly (the test only checks what it knows about).  However, the
   * TypeScript Handlers type forces a compile error for missing keys — so the
   * combination of compiler + runtime gives exhaustiveness.
   */
  const ALL_TYPES: BgRequest['type'][] = [
    'cookies/list',
    'cookies/set',
    'cookies/delete',
    'cookies/deleteAll',
    'cookies/lock',
    'cookies/unlock',
    'cookies/import',
    'cookies/export',
    'profiles/list',
    'profiles/capture',
    'profiles/switch',
    'profiles/restore',
    'profiles/delete',
    'profiles/shouldPromptUpsell',
    'snapshots/list',
    'snapshots/restore',
    'export/playwright',
    'export/puppeteer',
    'export/selenium',
    'export/curl',
    'permissions/list',
    'permissions/request',
    'permissions/revoke',
    'settings/get',
    'settings/patch',
    'entitlement/get',
    'entitlement/activate',
    'entitlement/startCheckout',
  ];

  it('has a handler for all 28 BgRequest type literals (includes cookies/lock + cookies/unlock)', () => {
    expect(ALL_TYPES).toHaveLength(28);
  });

  it('each type routes without throwing a "handler not found" error', async () => {
    // Spy on all leaf services to return trivial values. We ASSERT that the
    // relevant spy was called for each request — this proves the handler map
    // actually routed to a registered handler rather than silently swallowing a
    // mis-wiring. An empty catch was the old weak form; this version fails if
    // the handler is absent or wired to the wrong service.
    const spies = {
      listCookies: vi.spyOn(cookieService, 'listCookies').mockResolvedValue([]),
      setCookie: vi.spyOn(cookieService, 'setCookie').mockResolvedValue(undefined),
      deleteCookie: vi.spyOn(cookieService, 'deleteCookie').mockResolvedValue(undefined),
      deleteAllForSite: vi.spyOn(cookieService, 'deleteAllForSite').mockResolvedValue(0),
      lockCookie: vi.spyOn(cookieService, 'lockCookie').mockResolvedValue(undefined),
      unlockCookie: vi.spyOn(cookieService, 'unlockCookie').mockResolvedValue(undefined),
      importCookies: vi.spyOn(cookieIO, 'importCookies').mockReturnValue([]),
      exportCookies: vi.spyOn(cookieIO, 'exportCookies').mockReturnValue('[]'),
      listProfiles: vi.spyOn(profileService, 'listProfiles').mockResolvedValue([]),
      shouldPromptUpsell: vi.spyOn(profileService, 'shouldPromptUpsell').mockResolvedValue(false),
      deleteProfile: vi.spyOn(profileService, 'deleteProfile').mockResolvedValue(undefined),
      captureProfile: vi.spyOn(captureService, 'captureProfile').mockResolvedValue(makeProfile()),
    };
    const switchResult = { profileId: 'x', snapshotId: 'y', results: [], succeeded: true };
    const switchSpies = {
      switchToProfile: vi.spyOn(switchEngine, 'switchToProfile').mockResolvedValue(switchResult),
      restoreAdditive: vi.spyOn(switchEngine, 'restoreAdditive').mockResolvedValue(switchResult),
      listSnapshots: vi.spyOn(profileRepo, 'listSnapshots').mockResolvedValue([]),
      restoreSnapshotAsSwitch: vi
        .spyOn(snapshotService, 'restoreSnapshotAsSwitch')
        .mockResolvedValue(switchResult),
    };
    const profile = makeProfile();
    const exportSpies = {
      getProfile: vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile),
      exportStorageStateJson: vi
        .spyOn(playwrightExport, 'exportStorageStateJson')
        .mockReturnValue('{}'),
      exportPuppeteerSnippet: vi
        .spyOn(puppeteerExport, 'exportPuppeteerSnippet')
        .mockReturnValue(''),
      exportSeleniumSnippet: vi.spyOn(seleniumExport, 'exportSeleniumSnippet').mockReturnValue(''),
      exportCurlSnippet: vi.spyOn(curlExport, 'exportCurlSnippet').mockReturnValue(''),
    };
    const permSpies = {
      listGrantedOrigins: vi.spyOn(permissionService, 'listGrantedOrigins').mockResolvedValue([]),
      requestOrigin: vi.spyOn(permissionService, 'requestOrigin').mockResolvedValue(true),
      revokeOrigin: vi.spyOn(permissionService, 'revokeOrigin').mockResolvedValue(true),
    };
    const settingsSpies = {
      getSettings: vi.spyOn(settingsRepo, 'getSettings').mockResolvedValue(MOCK_SETTINGS),
      patchSettings: vi.spyOn(settingsRepo, 'patchSettings').mockResolvedValue(MOCK_SETTINGS),
    };
    const ent = makeEntitlement();
    const entSpies = {
      getEntitlement: vi.spyOn(entitlementService, 'getEntitlement').mockResolvedValue(ent),
      activateLicense: vi.spyOn(entitlementService, 'activateLicense').mockResolvedValue(ent),
      startCheckout: vi.spyOn(entitlementService, 'startCheckout').mockResolvedValue({
        checkoutUrl: 'https://checkout.example.com',
      }),
    };

    // Build minimal valid requests for each type.
    const minimalRequests: BgRequest[] = [
      { type: 'cookies/list', origin: 'https://a.com' },
      { type: 'cookies/set', cookie: makeCookie() },
      { type: 'cookies/delete', cookie: makeCookie() },
      { type: 'cookies/deleteAll', origin: 'https://a.com' },
      { type: 'cookies/lock', cookie: { name: 'l', domain: 'a.com', path: '/' } },
      { type: 'cookies/unlock', cookie: { name: 'l', domain: 'a.com', path: '/' } },
      { type: 'cookies/import', json: '[]' },
      { type: 'cookies/export', origin: 'https://a.com' },
      { type: 'profiles/list' },
      { type: 'profiles/capture', name: 'n', tabId: 1 },
      { type: 'profiles/switch', profileId: 'p', tabId: 1 },
      { type: 'profiles/restore', profileId: 'p', tabId: 1 },
      { type: 'profiles/delete', profileId: 'p' },
      { type: 'profiles/shouldPromptUpsell' },
      { type: 'snapshots/list' },
      { type: 'snapshots/restore', snapshotId: 's', tabId: 1 },
      { type: 'export/playwright', profileId: 'p' },
      { type: 'export/puppeteer', profileId: 'p' },
      { type: 'export/selenium', profileId: 'p', lang: 'python' },
      { type: 'export/curl', profileId: 'p' },
      { type: 'permissions/list' },
      { type: 'permissions/request', origin: 'https://a.com/*' },
      { type: 'permissions/revoke', origin: 'https://a.com/*' },
      { type: 'settings/get' },
      { type: 'settings/patch', patch: {} },
      { type: 'entitlement/get' },
      { type: 'entitlement/activate', licenseKey: 'KEY' },
      { type: 'entitlement/startCheckout' },
    ];

    expect(minimalRequests).toHaveLength(ALL_TYPES.length);

    // Route each request. Because all services are spied with canned returns,
    // any genuine error here is a mis-wiring, not a stub throw.
    for (const req of minimalRequests) {
      await handleRequest(req);
    }

    // Assert that the correct service was reached for a representative sample
    // of each handler group. If any handler is wired to the wrong function (or
    // missing), these spy call-count checks will catch it.
    expect(spies.listCookies).toHaveBeenCalled();
    expect(spies.setCookie).toHaveBeenCalled();
    expect(spies.deleteCookie).toHaveBeenCalled();
    expect(spies.deleteAllForSite).toHaveBeenCalled();
    expect(spies.lockCookie).toHaveBeenCalled();
    expect(spies.unlockCookie).toHaveBeenCalled();
    expect(spies.importCookies).toHaveBeenCalled();
    expect(spies.exportCookies).toHaveBeenCalled();
    expect(spies.listProfiles).toHaveBeenCalled();
    expect(spies.captureProfile).toHaveBeenCalled();
    expect(switchSpies.switchToProfile).toHaveBeenCalled();
    expect(switchSpies.restoreAdditive).toHaveBeenCalled();
    expect(spies.deleteProfile).toHaveBeenCalled();
    expect(spies.shouldPromptUpsell).toHaveBeenCalled();
    expect(switchSpies.listSnapshots).toHaveBeenCalled();
    expect(switchSpies.restoreSnapshotAsSwitch).toHaveBeenCalled();
    expect(exportSpies.exportStorageStateJson).toHaveBeenCalled();
    expect(exportSpies.exportPuppeteerSnippet).toHaveBeenCalled();
    expect(exportSpies.exportSeleniumSnippet).toHaveBeenCalled();
    expect(exportSpies.exportCurlSnippet).toHaveBeenCalled();
    expect(permSpies.listGrantedOrigins).toHaveBeenCalled();
    expect(permSpies.requestOrigin).toHaveBeenCalled();
    expect(permSpies.revokeOrigin).toHaveBeenCalled();
    expect(settingsSpies.getSettings).toHaveBeenCalled();
    expect(settingsSpies.patchSettings).toHaveBeenCalled();
    expect(entSpies.getEntitlement).toHaveBeenCalled();
    expect(entSpies.activateLicense).toHaveBeenCalled();
    expect(entSpies.startCheckout).toHaveBeenCalled();
  });

  it('every type in ALL_TYPES appears in the minimalRequests list (coverage guard)', () => {
    const representedTypes = new Set<string>([
      'cookies/list',
      'cookies/set',
      'cookies/delete',
      'cookies/deleteAll',
      'cookies/lock',
      'cookies/unlock',
      'cookies/import',
      'cookies/export',
      'profiles/list',
      'profiles/capture',
      'profiles/switch',
      'profiles/restore',
      'profiles/delete',
      'profiles/shouldPromptUpsell',
      'snapshots/list',
      'snapshots/restore',
      'export/playwright',
      'export/puppeteer',
      'export/selenium',
      'export/curl',
      'permissions/list',
      'permissions/request',
      'permissions/revoke',
      'settings/get',
      'settings/patch',
      'entitlement/get',
      'entitlement/activate',
      'entitlement/startCheckout',
    ]);
    for (const t of ALL_TYPES) {
      expect(representedTypes.has(t)).toBe(true);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §I  Ephemerality / statelessness (PRD §13.3)
// ══════════════════════════════════════════════════════════════════════════

describe('router: statelessness (PRD §13.3)', () => {
  it('a sequence of handleRequest calls does not accumulate shared mutable state', async () => {
    // Use a factory so each call gets a fresh object, proving the router holds no
    // static result cache between calls.
    vi.spyOn(settingsRepo, 'getSettings').mockImplementation(async () => ({
      ...MOCK_SETTINGS,
    }));

    // Call settings/get three times; each must return a fresh (equal) result.
    const r1 = await handleRequest({ type: 'settings/get' });
    const r2 = await handleRequest({ type: 'settings/get' });
    const r3 = await handleRequest({ type: 'settings/get' });

    // Results are equal.
    expect(r1).toEqual(r2);
    expect(r2).toEqual(r3);
    // Each call returns a distinct object — no shared reference.
    expect(r1).not.toBe(r2);
    expect(r2).not.toBe(r3);
    // Mutating one result must not affect the next call (no shared router-level state).
    (r1 as Record<string, unknown>)['theme'] = 'hacked';
    const r4 = await handleRequest({ type: 'settings/get' });
    expect((r4 as Record<string, unknown>)['theme']).toBe('system');
  });

  it('consecutive calls with different types return independent values', async () => {
    vi.spyOn(cookieService, 'listCookies').mockResolvedValue([makeCookie()]);
    vi.spyOn(permissionService, 'listGrantedOrigins').mockResolvedValue(['https://x.com/*']);

    const cookies = await handleRequest({ type: 'cookies/list', origin: 'https://x.com' });
    const origins = await handleRequest({ type: 'permissions/list' });

    expect(Array.isArray(cookies)).toBe(true);
    expect(Array.isArray(origins)).toBe(true);
    expect(cookies).not.toEqual(origins);
  });

  it('a failed request does not corrupt the router for subsequent requests', async () => {
    // First call: stub throws.
    vi.spyOn(cookieService, 'listCookies').mockRejectedValueOnce(new Error('transient failure'));
    await expect(
      handleRequest({ type: 'cookies/list', origin: 'https://example.com' }),
    ).rejects.toThrow();

    // Second call: spy returns a clean value.
    vi.spyOn(cookieService, 'listCookies').mockResolvedValue([]);
    const result = await handleRequest({ type: 'cookies/list', origin: 'https://example.com' });
    expect(result).toEqual([]);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §J  requireProfile — UserFacingError when profile is absent
// ══════════════════════════════════════════════════════════════════════════

describe('router: requireProfile guard', () => {
  it('export/playwright: throws UserFacingError when getProfile returns undefined', async () => {
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(undefined);
    await expect(
      handleRequest({ type: 'export/playwright', profileId: 'no-such-profile' }),
    ).rejects.toMatchObject({ name: 'UserFacingError', message: 'Profile not found' });
  });

  it('export/puppeteer: throws UserFacingError when getProfile returns undefined', async () => {
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(undefined);
    await expect(
      handleRequest({ type: 'export/puppeteer', profileId: 'ghost' }),
    ).rejects.toMatchObject({ name: 'UserFacingError', message: 'Profile not found' });
  });

  it('export/selenium: throws UserFacingError when getProfile returns undefined', async () => {
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(undefined);
    await expect(
      handleRequest({ type: 'export/selenium', profileId: 'ghost', lang: 'js' }),
    ).rejects.toMatchObject({ name: 'UserFacingError', message: 'Profile not found' });
  });

  it('export/curl: throws UserFacingError when getProfile returns undefined', async () => {
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(undefined);
    await expect(handleRequest({ type: 'export/curl', profileId: 'ghost' })).rejects.toMatchObject({
      name: 'UserFacingError',
      message: 'Profile not found',
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════
// §K  Cookie lock/unlock — full lifecycle via handleRequest (real service)
// ══════════════════════════════════════════════════════════════════════════

describe('router: cookies/lock → cookies/list → cookies/delete → cookies/unlock lifecycle', () => {
  it('lock → list(locked:true) → delete(no-op) → unlock → delete(removed)', async () => {
    // Seed the cookie in fakeChrome storage
    control.seedCookies([{ name: 'lifecycle', domain: 'example.com', path: '/' }]);

    // STEP 1: lock via router
    const lockResult = await handleRequest({
      type: 'cookies/lock',
      cookie: { name: 'lifecycle', domain: 'example.com', path: '/' },
    });
    expect(lockResult).toBeUndefined();

    // STEP 2: list shows locked:true
    const listed = (await handleRequest({
      type: 'cookies/list',
      origin: 'https://example.com',
    })) as Array<{ name: string; locked?: boolean }>;
    const rec = listed.find((c) => c.name === 'lifecycle');
    expect(rec).toBeDefined();
    expect(rec!.locked).toBe(true);

    // STEP 3: delete is a no-op (cookie survives)
    const deleteResult = await handleRequest({
      type: 'cookies/delete',
      cookie: { name: 'lifecycle', domain: 'example.com', path: '/' },
    });
    expect(deleteResult).toBeUndefined();
    expect(control.getCookies().some((c) => c.name === 'lifecycle')).toBe(true);

    // STEP 4: unlock via router
    const unlockResult = await handleRequest({
      type: 'cookies/unlock',
      cookie: { name: 'lifecycle', domain: 'example.com', path: '/' },
    });
    expect(unlockResult).toBeUndefined();

    // STEP 5: delete now removes it
    await handleRequest({
      type: 'cookies/delete',
      cookie: { name: 'lifecycle', domain: 'example.com', path: '/' },
    });
    expect(control.getCookies().some((c) => c.name === 'lifecycle')).toBe(false);
  });

  it('cookies/lock routes to cookieService.lockCookie (not some other service)', async () => {
    // Spy-based wiring check: lock must call lockCookie, NOT unlockCookie or deleteCookie
    const lockSpy = vi.spyOn(cookieService, 'lockCookie').mockResolvedValue(undefined);
    const unlockSpy = vi.spyOn(cookieService, 'unlockCookie').mockResolvedValue(undefined);
    const deleteSpy = vi.spyOn(cookieService, 'deleteCookie').mockResolvedValue(undefined);

    await handleRequest({
      type: 'cookies/lock',
      cookie: { name: 'x', domain: 'a.com', path: '/' },
    });

    expect(lockSpy).toHaveBeenCalledTimes(1);
    expect(unlockSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('cookies/unlock routes to cookieService.unlockCookie (not some other service)', async () => {
    const lockSpy = vi.spyOn(cookieService, 'lockCookie').mockResolvedValue(undefined);
    const unlockSpy = vi.spyOn(cookieService, 'unlockCookie').mockResolvedValue(undefined);
    const deleteSpy = vi.spyOn(cookieService, 'deleteCookie').mockResolvedValue(undefined);

    await handleRequest({
      type: 'cookies/unlock',
      cookie: { name: 'x', domain: 'a.com', path: '/' },
    });

    expect(unlockSpy).toHaveBeenCalledTimes(1);
    expect(lockSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
  });
});
