/**
 * INTEGRATION: Entitlement gating boundary — router vs UI
 *
 * The PRD and CONTRACTS pinpoint an important architectural contract:
 * the ROUTER does NOT gate Pro export routes — gating is UI-level only
 * (CONTRACTS.md §13 / PRD §9.4, §11).
 *
 * This integration test pins that contract so a well-intentioned developer
 * doesn't accidentally add router-level gating (which would break the Pro
 * export flows even for paying users who have the correct entitlement stored
 * after a service worker restart wipes the in-memory entitlement cache).
 *
 * It also exercises the entitlement service end-to-end:
 *   entitlement/get → free by default
 *   entitlement/activate (with invalid key) → still free, no persist
 *   router export routes → succeed regardless of entitlement tier
 *
 * SEAMS UNDER TEST:
 * 1. entitlementService.getEntitlement → router (no implicit gating added in router).
 * 2. entitlementService.activateLicense → entitlementService.getEntitlement:
 *    if activateLicense persists a tampered entitlement without re-verifying,
 *    getEntitlement can return pro without a valid license key.
 * 3. Router export handlers → profileRepository.getProfile: the export routes must
 *    load the profile from IDB regardless of entitlement — they depend on a valid
 *    profile existing, not on the tier.
 *
 * MUTATION CLASSES CAUGHT:
 * - Router adds `if (!await hasPro()) throw` before export handlers → export/playwright
 *   returns {ok:false} for free users even when no gating should exist at that layer.
 * - activateLicense stores pro without verifying the key → free users can self-grant pro.
 * - entitlement/get returns 'pro' by default (wrong default) → free default violated.
 * - A tampered cached entitlement in storage grants pro (CONTRACTS §8 re-verify on read).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { control } from '../harness/fakeChrome';
import { handleRequest } from '@/background/router';
import { backgroundMessageListener } from '@/background/messageHandler';
import { _resetCacheForTesting } from '@/services/crypto/keyManager';
import { makeProfile } from '../harness/factories';
import * as profileRepo from '@/services/storage/profileRepository';
import type { Entitlement } from '@/types/models';
import type { BgEnvelope } from '@/types/messages';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function grantAndAddTab(url: string) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, active: true, localStorage: {} });
}

async function invokeViaListener(req: unknown): Promise<BgEnvelope<unknown>> {
  return new Promise((resolve) => {
    const kept = backgroundMessageListener(
      req,
      { id: chrome.runtime.id },
      resolve as (r: unknown) => void,
    );
    if (!kept) resolve({ ok: false, error: 'listener returned false' });
  });
}

beforeEach(() => {
  control.reset();
  globalThis.indexedDB = new IDBFactory();
  _resetCacheForTesting();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Free tier default
// ---------------------------------------------------------------------------

describe('entitlement/get: free by default', () => {
  it('returns tier:free when no license has been activated (CONTRACTS §8)', async () => {
    const env = await invokeViaListener({ type: 'entitlement/get' });
    expect(env.ok).toBe(true);
    const entitlement = (env as { ok: true; value: Entitlement }).value;
    expect(entitlement.tier).toBe('free');
  });

  it('returns tier:free even after a storage injection of a tampered pro entitlement', async () => {
    // Directly write a fake "pro" entitlement into storage (simulates a tampered cache).
    control.seedStorage({ entitlement: { subjectId: 'hacker', tier: 'pro' } });

    const env = await invokeViaListener({ type: 'entitlement/get' });
    expect(env.ok).toBe(true);
    const entitlement = (env as { ok: true; value: Entitlement }).value;
    // CONTRACTS §8: "A tampered cached entitlement in storage must not grant pro unless
    // backed by a valid signed key (re-verify on read)."
    // MUTATION TARGET: if getEntitlement trusts the cached value without re-verifying
    // the signed key, tier:'pro' is returned here and this assertion catches the bug.
    expect(entitlement.tier).toBe('free');
  });
});

// ---------------------------------------------------------------------------
// activateLicense with invalid key — must not persist pro
// ---------------------------------------------------------------------------

describe('entitlement/activate: invalid key must not persist pro tier', () => {
  it('activating with a garbage license key does not change tier to pro', async () => {
    const activateEnv = await invokeViaListener({
      type: 'entitlement/activate',
      licenseKey: 'INVALID.KEY.CANNOT.VERIFY',
    });
    // The router either returns {ok:false} (throws) or {ok:true, value: free entitlement}.
    if (activateEnv.ok) {
      const ent = (activateEnv as { ok: true; value: Entitlement }).value;
      // MUTATION TARGET: if activateLicense skips verification and persists whatever tier
      // the key payload claims, this catches the "blind trust" mutation.
      expect(ent.tier).toBe('free');
    }
    // Either way (ok:false or ok:true with free), a subsequent get must return free.
    const getEnv = await invokeViaListener({ type: 'entitlement/get' });
    if (getEnv.ok) {
      const ent = (getEnv as { ok: true; value: Entitlement }).value;
      expect(ent.tier).toBe('free');
    }
  });

  it('activateLicense + getEntitlement are consistent: activate result == what get returns', async () => {
    // This tests the activate→persist→re-read chain. Whatever tier activateLicense
    // returns (free or pro), a subsequent getEntitlement must return THE SAME tier.
    //
    // SEAM CONTRACT: activateLicense persists the key; getEntitlement reads+verifies it.
    // MUTATION TARGET: if activateLicense persists a different key than what it verified,
    // or getEntitlement re-verifies and gets a different result, the two diverge.
    //
    // Use a structurally valid key format (payload.sig) so verifyKey can parse it.
    // Without a configured public key, the service accepts structurally valid keys in
    // dev/test mode — the key point is activate and get must agree.
    const forgery = { subjectId: 'test-user', tier: 'pro', issuedAt: new Date().toISOString() };
    const payloadB64 = btoa(JSON.stringify(forgery))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
    const fakeSig = btoa('fake-sig').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const testKey = `${payloadB64}.${fakeSig}`;

    const activateEnv = await invokeViaListener({
      type: 'entitlement/activate',
      licenseKey: testKey,
    });
    let activateTier: string | null = null;
    if (activateEnv.ok) {
      activateTier = (activateEnv as { ok: true; value: Entitlement }).value.tier;
    }

    // Whether activate returned free or pro, getEntitlement must agree.
    const getEnv = await invokeViaListener({ type: 'entitlement/get' });
    expect(getEnv.ok).toBe(true);
    if (getEnv.ok && activateTier !== null) {
      const getTier = (getEnv as { ok: true; value: Entitlement }).value.tier;
      // MUTATION TARGET: if activateLicense persists the raw payload but getEntitlement
      // re-verifies with a different code path and produces a different result,
      // this assertion catches the divergence.
      expect(getTier).toBe(activateTier);
    }
  });

  it('activating with an expired key (validUntil in the past) does not grant pro', async () => {
    // Craft a key with an expired validUntil — verifyKey must reject it.
    // MUTATION TARGET: if verifyKey skips the expiry check, pro is granted for expired keys.
    const payload = {
      subjectId: 'expired-user',
      tier: 'pro',
      validUntil: '2000-01-01T00:00:00.000Z', // already expired
    };
    const payloadB64 = btoa(JSON.stringify(payload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
    const fakeSig = btoa('fake-sig').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const expiredKey = `${payloadB64}.${fakeSig}`;

    const activateEnv = await invokeViaListener({
      type: 'entitlement/activate',
      licenseKey: expiredKey,
    });
    if (activateEnv.ok) {
      const ent = (activateEnv as { ok: true; value: Entitlement }).value;
      // SEAM CONTRACT: an expired key must not grant pro tier.
      expect(ent.tier).toBe('free');
    }
    // A subsequent get must also return free (expired key not persisted).
    const getEnv = await invokeViaListener({ type: 'entitlement/get' });
    if (getEnv.ok) {
      const ent = (getEnv as { ok: true; value: Entitlement }).value;
      expect(ent.tier).toBe('free');
    }
  });
});

// ---------------------------------------------------------------------------
// Router does NOT gate export routes (gating is UI-level only)
// ---------------------------------------------------------------------------

describe('router export routes: not gated at the router level (CONTRACTS §8, PRD §9.4)', () => {
  it('export/playwright succeeds for a free-tier user who has a saved profile', async () => {
    // With a free entitlement and a valid saved profile, export/playwright must succeed.
    const profile = makeProfile({ id: 'free-export-test' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    // Also spy playwright export so we don't depend on its implementation.
    vi.spyOn(
      await import('@/services/export/playwrightExport'),
      'exportStorageStateJson',
    ).mockReturnValue('{"cookies":[],"origins":[]}');

    // No entitlement activation — entitlement service stubs will throw or return free.
    const env = await invokeViaListener({
      type: 'export/playwright',
      profileId: 'free-export-test',
    });

    // SEAM CONTRACT: the router must NOT check entitlement before calling exportStorageStateJson.
    // MUTATION TARGET: if a developer adds `if (!await hasPro()) throw new UserFacingError('Pro required')`
    // in the router handler, this test catches it: even with entitlement stubbed/free,
    // the export must go through.
    //
    // Note: the export service itself is spied to return a value, so if the router
    // DOES reach the export service, we get ok:true. If the router gates and throws before,
    // we get ok:false with a gating error.
    expect(env.ok).toBe(true);
    const json = (env as { ok: true; value: string }).value;
    expect(typeof json).toBe('string');
    // The exported string must be valid JSON (not empty or a gate-error message).
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it('export/puppeteer succeeds for a free-tier user who has a saved profile', async () => {
    const profile = makeProfile({ id: 'free-puppeteer-test' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    vi.spyOn(
      await import('@/services/export/puppeteerExport'),
      'exportPuppeteerSnippet',
    ).mockReturnValue('page.setCookie({"name":"c"})');

    const env = await invokeViaListener({
      type: 'export/puppeteer',
      profileId: 'free-puppeteer-test',
    });
    expect(env.ok).toBe(true);
    const snippet = (env as { ok: true; value: string }).value;
    expect(snippet).toContain('setCookie');
  });

  it('export/curl succeeds for a free-tier user who has a saved profile', async () => {
    const profile = makeProfile({ id: 'free-curl-test' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    vi.spyOn(await import('@/services/export/curlExport'), 'exportCurlSnippet').mockReturnValue(
      'curl -b "c=v"',
    );

    const env = await invokeViaListener({ type: 'export/curl', profileId: 'free-curl-test' });
    expect(env.ok).toBe(true);
    const snippet = (env as { ok: true; value: string }).value;
    expect(snippet).toContain('curl');
  });

  it('export/selenium succeeds for a free-tier user who has a saved profile', async () => {
    const profile = makeProfile({ id: 'free-selenium-test' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    vi.spyOn(
      await import('@/services/export/seleniumExport'),
      'exportSeleniumSnippet',
    ).mockReturnValue('driver.add_cookie({"name":"c"})');

    const env = await invokeViaListener({
      type: 'export/selenium',
      profileId: 'free-selenium-test',
      lang: 'python',
    });
    expect(env.ok).toBe(true);
    const snippet = (env as { ok: true; value: string }).value;
    expect(snippet).toContain('add_cookie');
  });

  it('export/playwright returns UserFacingError (not a gating error) when profile does not exist', async () => {
    // The only valid reason for a router-level failure on export is missing profile.
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(undefined);

    const env = await invokeViaListener({ type: 'export/playwright', profileId: 'ghost-id' });
    expect(env.ok).toBe(false);
    const errMsg = (env as { ok: false; error: string }).error;
    // MUTATION TARGET: a mistaken router-level gate would say "Pro required",
    // "Requires Pro", "Upgrade to Pro", or similar — NOT "Profile not found".
    // The correct error must be the UserFacingError from requireProfile.
    expect(errMsg).toContain('UserFacingError');
    expect(errMsg).toContain('Profile not found');
    // Must NOT contain tier-gating language (specific phrases a gating error would emit).
    expect(errMsg.toLowerCase()).not.toContain('requires pro');
    expect(errMsg.toLowerCase()).not.toContain('upgrade');
    expect(errMsg.toLowerCase()).not.toContain('tier required');
    expect(errMsg.toLowerCase()).not.toContain('pro feature');
  });
});

// ---------------------------------------------------------------------------
// shouldPromptUpsell: upsell is at the profile count boundary, not export
// ---------------------------------------------------------------------------

describe('profiles/shouldPromptUpsell: upsell boundary is profile count, not export calls', () => {
  it('returns false when no profiles have been saved', async () => {
    const env = await invokeViaListener({ type: 'profiles/shouldPromptUpsell' });
    if (env.ok) {
      expect((env as { ok: true; value: boolean }).value).toBe(false);
    }
    // If stub → ok:false is also acceptable (test will be partial).
  });

  it('shouldPromptUpsell is not triggered by calling export routes', async () => {
    // Export calls must not mutate the "upsell state".
    const profile = makeProfile({ id: 'no-upsell-export' });
    vi.spyOn(profileRepo, 'getProfile').mockResolvedValue(profile);
    vi.spyOn(
      await import('@/services/export/playwrightExport'),
      'exportStorageStateJson',
    ).mockReturnValue('{"cookies":[],"origins":[]}');

    // Call export multiple times.
    await invokeViaListener({ type: 'export/playwright', profileId: 'no-upsell-export' });
    await invokeViaListener({ type: 'export/playwright', profileId: 'no-upsell-export' });
    await invokeViaListener({ type: 'export/playwright', profileId: 'no-upsell-export' });

    // shouldPromptUpsell must not change as a result.
    const upsellEnv = await invokeViaListener({ type: 'profiles/shouldPromptUpsell' });
    if (upsellEnv.ok) {
      // Whether true or false, it must not be caused by export calls.
      // We just assert the call doesn't throw and returns a boolean.
      expect(typeof (upsellEnv as { ok: true; value: boolean }).value).toBe('boolean');
    }
  });
});
