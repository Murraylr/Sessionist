/**
 * Central background message router (PRD §13.1 / §13.3).
 *
 * Every UI feature reaches its service through here. The router is the single
 * entry point in the (ephemeral) service worker — it holds no durable in-memory
 * state (PRD §13.3); each handler reads/writes persistent storage as needed.
 *
 * Dispatch is a handler map keyed by request type. Each handler's return type is
 * checked against BgResponseMap[K] with no per-case cast, and the map type forces
 * exhaustiveness — a new request type that lacks a handler is a compile error.
 *
 * Handlers are wired to real services but those services are still stubs, so
 * calls resolve the type contract and throw NotImplementedError until filled in.
 */

import type { BgRequest, BgResponse, BgResponseMap } from '@/types/messages';
import { logger } from '@/lib/logger';
import { UserFacingError } from '@/lib/result';

import * as cookies from '@/services/cookies/cookieService';
import * as cookieIO from '@/services/cookies/cookieImportExport';
import * as profiles from '@/services/profiles/profileService';
import * as capture from '@/services/profiles/captureService';
import * as switchEngine from '@/services/profiles/switchEngine';
import * as snapshots from '@/services/profiles/snapshotService';
import * as profileRepo from '@/services/storage/profileRepository';
import * as settings from '@/services/storage/settingsRepository';
import * as playwright from '@/services/export/playwrightExport';
import * as puppeteer from '@/services/export/puppeteerExport';
import * as selenium from '@/services/export/seleniumExport';
import * as curl from '@/services/export/curlExport';
import * as permissions from '@/services/permissions/permissionService';
import * as entitlements from '@/services/licensing/entitlementService';

/** One handler per request type; return type is checked against BgResponseMap. */
type Handlers = {
  [K in BgRequest['type']]: (
    req: Extract<BgRequest, { type: K }>,
  ) => Promise<BgResponseMap[K]> | BgResponseMap[K];
};

const handlers: Handlers = {
  // --- Cookies ---
  'cookies/list': (req) => cookies.listCookies(req.origin),
  'cookies/set': (req) => cookies.setCookie(req.cookie),
  'cookies/delete': (req) => cookies.deleteCookie(req.cookie),
  'cookies/deleteAll': (req) => cookies.deleteAllForSite(req.origin),
  'cookies/lock': (req) => cookies.lockCookie(req.cookie),
  'cookies/unlock': (req) => cookies.unlockCookie(req.cookie),
  'cookies/import': (req) => cookieIO.importCookies(req.json),
  'cookies/export': async (req) => cookieIO.exportCookies(await cookies.listCookies(req.origin)),

  // --- Profiles ---
  'profiles/list': () => profiles.listProfiles(),
  'profiles/capture': async (req) => {
    // Capture builds the Profile; persist it as a side-effect so it is
    // immediately retrievable via profiles/list, export/*, and switch by id.
    // Return the captured profile itself (the caller's source of truth).
    const profile = await capture.captureProfile({ name: req.name, tabId: req.tabId });
    await profiles.saveCapturedProfile(profile);
    return profile;
  },
  'profiles/switch': (req) => switchEngine.switchToProfile(req.profileId, req.tabId),
  'profiles/restore': (req) => switchEngine.restoreAdditive(req.profileId, req.tabId),
  'profiles/delete': (req) => profiles.deleteProfile(req.profileId),
  'profiles/shouldPromptUpsell': () => profiles.shouldPromptUpsell(),

  // --- Snapshots ---
  'snapshots/list': () => profileRepo.listSnapshots(),
  'snapshots/restore': (req) => snapshots.restoreSnapshotAsSwitch(req.snapshotId, req.tabId),

  // --- Export ---
  'export/playwright': async (req) =>
    playwright.exportStorageStateJson(await requireProfile(req.profileId)),
  'export/puppeteer': async (req) =>
    puppeteer.exportPuppeteerSnippet(await requireProfile(req.profileId)),
  'export/selenium': async (req) =>
    selenium.exportSeleniumSnippet(await requireProfile(req.profileId), req.lang),
  'export/curl': async (req) => curl.exportCurlSnippet(await requireProfile(req.profileId)),

  // --- Permissions ---
  'permissions/list': () => permissions.listGrantedOrigins(),
  'permissions/request': (req) => permissions.requestOrigin(req.origin),
  'permissions/revoke': (req) => permissions.revokeOrigin(req.origin),

  // --- Settings ---
  'settings/get': () => settings.getSettings(),
  'settings/patch': (req) => settings.patchSettings(req.patch),

  // --- Entitlements ---
  'entitlement/get': () => entitlements.getEntitlement(),
  'entitlement/activate': (req) => entitlements.activateLicense(req.licenseKey),
  'entitlement/startCheckout': () => entitlements.startCheckout(),
};

/** Route a single request to its handler. Returns the typed response. */
export async function handleRequest<T extends BgRequest>(req: T): Promise<BgResponse<T['type']>> {
  logger.debug('router', `handling ${req.type}`);
  // The map guarantees a handler exists for every type; the single boundary cast
  // bridges the per-key handler signature to the generic caller's response type.
  const handler = handlers[req.type] as (r: BgRequest) => Promise<unknown>;
  return (await handler(req)) as BgResponse<T['type']>;
}

async function requireProfile(id: string) {
  const profile = await profileRepo.getProfile(id);
  if (!profile) throw new UserFacingError('Profile not found');
  return profile;
}
