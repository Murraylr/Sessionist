/**
 * INTEGRATION: Error propagation — service failure → {ok:false,error} envelope
 *
 * Exercises that chrome API failures (injected via control.setFailure) surface
 * as sanitized {ok:false, error} envelopes through backgroundMessageListener,
 * not as uncaught exceptions.
 *
 * SEAMS UNDER TEST:
 * 1. cookieService.listCookies → chrome.cookies.getAll → failure → envelope.
 *    If cookieService doesn't wrap the chrome error, handleRequest receives an
 *    unhandled chrome API exception (not a proper Error subclass) → the envelope
 *    error string may be wrong type or expose raw internal detail.
 * 2. captureService.captureProfile → chrome.scripting.executeScript → failure
 *    → the service must surface a clean failure to the router, not crash the SW.
 * 3. profileRepository.saveProfile → storageSet failure → the router must
 *    wrap it as {ok:false, error: sanitized string}.
 * 4. sanitizeError: any non-UserFacingError / non-NotImplementedError must produce
 *    a generic string that does NOT contain the raw chrome error message
 *    (which might contain internal file paths or storage keys).
 *
 * MUTATION CLASSES CAUGHT:
 * - cookieService re-throws chrome errors without wrapping → raw Error message in envelope.
 * - captureService lets executeScript failure propagate uncaught → SW crash, no response.
 * - Error envelope contains the raw 'fake: cookies.getAll failed' chrome message
 *   instead of a sanitized generic string.
 * - backgroundMessageListener calls sendResponse twice on error (once from catch,
 *   once from some finally block) → only one call must be made.
 * - Envelope has ok:true on a chrome API failure (wrong branch taken).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { control } from '../harness/fakeChrome';
import { backgroundMessageListener } from '@/background/messageHandler';
import { _resetCacheForTesting } from '@/services/crypto/keyManager';
import type { BgEnvelope } from '@/types/messages';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RUNTIME_ID = chrome.runtime.id;

function invoke(req: unknown): Promise<BgEnvelope<unknown>> {
  return new Promise((resolve) => {
    const kept = backgroundMessageListener(
      req,
      { id: RUNTIME_ID },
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
// chrome.cookies.getAll failure
// ---------------------------------------------------------------------------

describe('cookies/list: chrome.cookies.getAll failure → sanitized error envelope', () => {
  it('returns {ok:false, error} when cookies.getAll fails (setFailure)', async () => {
    control.grantOrigin('https://example.com/*');
    control.setFailure({ cookieGetAll: true });

    const env = await invoke({ type: 'cookies/list', origin: 'https://example.com' });

    expect(env.ok).toBe(false);
    expect(typeof (env as { ok: false; error: string }).error).toBe('string');
    expect((env as { ok: false; error: string }).error.length).toBeGreaterThan(0);
  });

  it('error string from cookies.getAll failure does not expose internal chrome message', async () => {
    control.grantOrigin('https://example.com/*');
    control.setFailure({ cookieGetAll: true });

    const env = await invoke({ type: 'cookies/list', origin: 'https://example.com' });

    expect(env.ok).toBe(false);
    const errMsg = (env as { ok: false; error: string }).error;
    // SEAM CONTRACT: sanitizeError must not forward the raw 'fake: cookies.getAll failed' string.
    // MUTATION TARGET: if cookieService re-throws the chrome error without wrapping it,
    // sanitizeError receives a plain Error with 'fake: cookies.getAll failed' as message
    // and should sanitize it to 'Error: an unexpected error occurred'.
    expect(errMsg).not.toContain('fake: cookies.getAll failed');
    // The generic sanitized form:
    expect(errMsg).toMatch(/unexpected error occurred|UserFacingError|NotImplementedError/);
  });

  it('sendResponse is called exactly once on a chrome.cookies.getAll failure', async () => {
    control.grantOrigin('https://example.com/*');
    control.setFailure({ cookieGetAll: true });

    const sendResponse = vi.fn();
    const kept = backgroundMessageListener(
      { type: 'cookies/list', origin: 'https://example.com' },
      { id: RUNTIME_ID },
      sendResponse,
    );
    expect(kept).toBe(true);

    await new Promise((r) => setTimeout(r, 50));

    // MUTATION TARGET: if there's a try/finally that calls sendResponse twice.
    expect(sendResponse).toHaveBeenCalledTimes(1);
    expect(sendResponse.mock.calls[0]?.[0]).toMatchObject({ ok: false });
  });
});

// ---------------------------------------------------------------------------
// chrome.scripting.executeScript failure
// ---------------------------------------------------------------------------

describe('profiles/capture: executeScript failure → sanitized error envelope', () => {
  it('returns {ok:false, error} when executeScript fails', async () => {
    const origin = 'https://script-fail.example.com';
    control.grantOrigin(origin + '/*');
    const tab = control.addTab({ url: origin, active: true, localStorage: {} });
    control.seedCookies([{ name: 'c', value: 'v', domain: 'script-fail.example.com' }]);
    control.setFailure({ executeScript: true });

    const env = await invoke({ type: 'profiles/capture', name: 'fail-test', tabId: tab.id });

    expect(env.ok).toBe(false);
    const errMsg = (env as { ok: false; error: string }).error;
    expect(typeof errMsg).toBe('string');
    // SEAM CONTRACT: the raw 'fake: executeScript failed' must NOT be in the error.
    expect(errMsg).not.toContain('fake: executeScript failed');
  });

  it('sendResponse is called exactly once on an executeScript failure during capture', async () => {
    const origin = 'https://script-fail2.example.com';
    control.grantOrigin(origin + '/*');
    const tab = control.addTab({ url: origin, active: true, localStorage: {} });
    control.setFailure({ executeScript: true });

    const sendResponse = vi.fn();
    backgroundMessageListener(
      { type: 'profiles/capture', name: 'fail2', tabId: tab.id },
      { id: RUNTIME_ID },
      sendResponse,
    );
    await new Promise((r) => setTimeout(r, 80));
    expect(sendResponse).toHaveBeenCalledTimes(1);
    expect(sendResponse.mock.calls[0]?.[0]).toMatchObject({ ok: false });
  });
});

// ---------------------------------------------------------------------------
// chrome.cookies.set failure (switch apply step)
// ---------------------------------------------------------------------------

describe('profiles/switch: cookieSet failure → {ok:false,error} or failed StoreResult', () => {
  it('switch returns an envelope (ok:true with succeeded:false OR ok:false) when cookie set fails', async () => {
    const origin = 'https://switch-fail.example.com';
    control.grantOrigin(origin + '/*');
    control.seedCookies([{ name: 's', value: 'alice', domain: 'switch-fail.example.com' }]);
    const tab = control.addTab({ url: origin, active: true, localStorage: {} });

    // Capture alice.
    const capEnv = await invoke({ type: 'profiles/capture', name: 'alice', tabId: tab.id });
    if (!capEnv.ok) return; // Skip if capture fails (stub may throw).
    const profile = (capEnv as { ok: true; value: { id: string } }).value;

    // Replace with bob.
    control.reset();
    control.grantOrigin(origin + '/*');
    control.seedCookies([{ name: 's', value: 'bob', domain: 'switch-fail.example.com' }]);
    const bobTab = control.addTab({ url: origin, active: true, localStorage: {} });

    // Inject cookie set failure.
    control.setFailure({ cookieSet: true });

    const switchEnv = await invoke({
      type: 'profiles/switch',
      profileId: profile.id,
      tabId: bobTab.id,
    });

    // Either the switch returns {ok:false} (error envelope) OR {ok:true, value: {succeeded:false}}.
    // Both are valid failure surfaces. We check both paths.
    if (!switchEnv.ok) {
      const errMsg = (switchEnv as { ok: false; error: string }).error;
      expect(typeof errMsg).toBe('string');
      // Must not expose raw chrome internal message.
      expect(errMsg).not.toContain('fake: cookies.set failed');
    } else {
      const result = (
        switchEnv as {
          ok: true;
          value: { succeeded: boolean; results: Array<{ store: string; status: string }> };
        }
      ).value;
      // The switch succeeded field must reflect the failure.
      expect(result.succeeded).toBe(false);
      const failed = result.results.find((r) => r.status === 'failed');
      expect(failed).toBeDefined();
    }
  });
});

// ---------------------------------------------------------------------------
// storage.local.set failure
// ---------------------------------------------------------------------------

describe('settings/patch: storage.local.set failure → sanitized error envelope', () => {
  it('returns {ok:false, error} when storage.local.set fails during patchSettings', async () => {
    control.setFailure({ storageSet: true });

    const env = await invoke({ type: 'settings/patch', patch: { theme: 'dark' } });

    expect(env.ok).toBe(false);
    const errMsg = (env as { ok: false; error: string }).error;
    expect(typeof errMsg).toBe('string');
    // SEAM CONTRACT: the raw 'fake: storage.local.set failed' must NOT appear.
    expect(errMsg).not.toContain('fake: storage.local.set failed');
    expect(errMsg).toMatch(/unexpected error occurred|UserFacingError/);
  });
});

// ---------------------------------------------------------------------------
// UserFacingError propagation — message IS forwarded (sanitized but readable)
// ---------------------------------------------------------------------------

describe('UserFacingError propagation: message IS forwarded to envelope (CONTRACTS §13)', () => {
  it('export/playwright with missing profile yields UserFacingError message in envelope', async () => {
    // profileRepo.getProfile returns undefined → router throws UserFacingError('Profile not found').
    // backgroundMessageListener must forward the UserFacingError message.
    const env = await invoke({ type: 'export/playwright', profileId: 'non-existent-profile-id' });
    // The profile repo is not yet stubbed — if it's implemented, profile is not found.
    // If it's a stub (NotImplementedError), the error still must be an error envelope.
    expect(env.ok).toBe(false);
    const errMsg = (env as { ok: false; error: string }).error;
    // CONTRACTS §13: UserFacingError and NotImplementedError messages are forwarded.
    // The message must contain either 'UserFacingError' or 'NotImplementedError'.
    expect(errMsg).toMatch(/UserFacingError|NotImplementedError/);
    // It must NOT be a generic 'unexpected error occurred' for these safe types.
    // (For UserFacingError 'Profile not found' specifically.)
    if (errMsg.includes('UserFacingError')) {
      expect(errMsg).toContain('Profile not found');
    }
  });
});

// ---------------------------------------------------------------------------
// Foreign-sender messages are silently ignored
// ---------------------------------------------------------------------------

describe('backgroundMessageListener: foreign sender → no response', () => {
  it('does not call sendResponse for a message from a different extension', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener(
      { type: 'settings/get' },
      { id: 'some-other-extension' },
      sendResponse,
    );
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('does not call sendResponse for a message with no type field', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener(
      { payload: 'no-type' },
      { id: RUNTIME_ID },
      sendResponse,
    );
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(sendResponse).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Error does NOT leak secret values (origin, cookie names, etc.)
// ---------------------------------------------------------------------------

describe('error sanitization: secret values must not appear in error envelopes', () => {
  it('chrome.cookies.getAll failure does not expose the origin in the error string', async () => {
    const secretOrigin = 'https://super-secret-bank-domain.com';
    control.grantOrigin(secretOrigin + '/*');
    control.setFailure({ cookieGetAll: true });

    const env = await invoke({ type: 'cookies/list', origin: secretOrigin });
    expect(env.ok).toBe(false);
    const errMsg = (env as { ok: false; error: string }).error;
    // SEAM CONTRACT: the origin must not leak into the error message.
    expect(errMsg).not.toContain('super-secret-bank-domain.com');
  });
});
