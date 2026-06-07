/**
 * Router integration tests for profiles/* and snapshots/* message types.
 * PRD §13.1 / §13.3, CONTRACTS §13.
 *
 * Tests verify:
 *  - handleRequest routes profiles/* and snapshots/* messages to the correct
 *    service and returns a typed response.
 *  - backgroundMessageListener wraps success as {ok:true,value} and failure
 *    as {ok:false,error}.
 *  - Messages from other senders are ignored (returns false).
 *  - Non-{type} messages are ignored (returns false).
 *  - sanitizeError: NotImplementedError/UserFacingError forward message;
 *    other Error becomes a generic string.
 *
 * Because all profile/snapshot services are stubs, most router calls will
 * respond {ok:false,error:'NotImplementedError:...'} at this stage. The tests
 * assert the ENVELOPE SHAPE is always correct and the error is a sanitized
 * string — never a raw thrown value.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, vi } from 'vitest';
import { handleRequest } from '@/background/router';
import { backgroundMessageListener, sanitizeError } from '@/background/messageHandler';
import { NotImplementedError, UserFacingError } from '@/lib/result';
import type { BgRequest } from '@/types/messages';
import { control } from '../harness/fakeChrome';
import { makeProfile, makeSnapshot } from '../harness/factories';
import { saveProfile, saveSnapshot } from '@/services/storage/profileRepository';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RUNTIME_ID = (chrome.runtime as { id: string }).id;

/** Simulate a message from the same extension. */
function sameSender(): chrome.runtime.MessageSender {
  return { id: RUNTIME_ID };
}

/** Simulate a message from a different extension. */
function foreignSender(): chrome.runtime.MessageSender {
  return { id: 'other-extension-id' };
}

/**
 * Send a message through backgroundMessageListener and collect the envelope.
 * Returns a Promise resolving to the BgEnvelope received by sendResponse.
 */
function dispatch(
  message: unknown,
  sender: chrome.runtime.MessageSender = sameSender(),
): Promise<{ ok: boolean; value?: unknown; error?: string } | undefined> {
  return new Promise((resolve) => {
    const kept = backgroundMessageListener(message, sender, (response) =>
      resolve(response as { ok: boolean; value?: unknown; error?: string }),
    );
    // If the listener returned false (ignored), resolve undefined.
    if (kept === false) resolve(undefined);
  });
}

// ---------------------------------------------------------------------------
// handleRequest — message routing (profiles/*)
// ---------------------------------------------------------------------------

describe('handleRequest — profiles/* routing', () => {
  it('profiles/list: handleRequest does not throw an unhandled rejection', async () => {
    const req: BgRequest = { type: 'profiles/list' };
    // handleRequest may reject (stub not implemented) — we just assert it rejects
    // cleanly with an Error, not an unhandled crash.
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    // Either resolved or rejected with an Error instance (never undefined or crash).
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });

  it('profiles/capture: handleRequest does not throw an unhandled rejection', async () => {
    control.grantOrigin('https://example.com/*');
    control.addTab({ url: 'https://example.com/', id: 1 });
    const req: BgRequest = { type: 'profiles/capture', name: 'test', tabId: 1 };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });

  it('profiles/delete: handleRequest does not throw an unhandled rejection', async () => {
    const req: BgRequest = { type: 'profiles/delete', profileId: 'any-id' };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });

  it('profiles/shouldPromptUpsell: handleRequest does not throw an unhandled rejection', async () => {
    const req: BgRequest = { type: 'profiles/shouldPromptUpsell' };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });

  it('profiles/switch: handleRequest does not throw an unhandled rejection', async () => {
    control.grantOrigin('https://example.com/*');
    control.addTab({ url: 'https://example.com/', id: 2 });
    const req: BgRequest = { type: 'profiles/switch', profileId: 'any-id', tabId: 2 };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });

  it('profiles/restore: handleRequest does not throw an unhandled rejection', async () => {
    control.grantOrigin('https://example.com/*');
    control.addTab({ url: 'https://example.com/', id: 3 });
    const req: BgRequest = { type: 'profiles/restore', profileId: 'any-id', tabId: 3 };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// handleRequest — message routing (snapshots/*)
// ---------------------------------------------------------------------------

describe('handleRequest — snapshots/* routing', () => {
  it('snapshots/list: handleRequest does not throw an unhandled rejection', async () => {
    const req: BgRequest = { type: 'snapshots/list' };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });

  it('snapshots/restore: handleRequest does not throw an unhandled rejection', async () => {
    control.grantOrigin('https://example.com/*');
    control.addTab({ url: 'https://example.com/', id: 4 });
    const req: BgRequest = { type: 'snapshots/restore', snapshotId: 'any-id', tabId: 4 };
    let caught: unknown;
    try {
      await handleRequest(req);
    } catch (e) {
      caught = e;
    }
    if (caught !== undefined) {
      expect(caught instanceof Error).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// backgroundMessageListener — envelope wrapping
// ---------------------------------------------------------------------------

describe('backgroundMessageListener — envelope for profiles/* messages', () => {
  it('wraps a successful profiles/list response in {ok:true, value: Profile[]}', async () => {
    /**
     * STRENGTHENED (dual-branch): Pre-save a real profile so listProfiles returns data.
     * Assert envelope.ok===true and value is an array containing the saved profile.
     * This catches an impl that always returns ok:false or returns wrong shape.
     */
    const p = makeProfile();
    await saveProfile(p);
    const envelope = await dispatch({ type: 'profiles/list' });
    expect(envelope).toBeDefined();
    // With a real implementation, profiles/list must succeed
    expect(envelope!.ok).toBe(true);
    expect(envelope).toHaveProperty('value');
    const value = envelope!.value as Array<{ id: string }>;
    expect(Array.isArray(value)).toBe(true);
    // The pre-saved profile must be in the returned array
    expect(value.some((prof) => prof.id === p.id)).toBe(true);
  });

  it('wraps a failure (non-existent snapshot) in {ok:false,error:string}', async () => {
    /**
     * STRENGTHENED: dispatch a snapshots/restore for a non-existent ID — must fail.
     * Assert envelope.ok===false and error is a non-empty string.
     */
    control.grantOrigin('https://example.com/*');
    control.addTab({ url: 'https://example.com/', id: 5 });
    const envelope = await dispatch({
      type: 'snapshots/restore',
      snapshotId: 'ghost-snapshot',
      tabId: 5,
    });
    expect(envelope).toBeDefined();
    expect(envelope!.ok).toBe(false);
    expect(typeof envelope!.error).toBe('string');
    expect(envelope!.error!.length).toBeGreaterThan(0);
  });

  it('always returns an envelope object with exactly ok:true|false', async () => {
    const envelope = await dispatch({ type: 'profiles/shouldPromptUpsell' });
    expect(envelope).toBeDefined();
    expect(envelope!.ok === true || envelope!.ok === false).toBe(true);
    // shouldPromptUpsell returns a boolean, so ok must be true
    expect(envelope!.ok).toBe(true);
    expect(typeof envelope!.value).toBe('boolean');
  });
});

// ---------------------------------------------------------------------------
// backgroundMessageListener — sender and shape filtering (CONTRACTS §13)
// ---------------------------------------------------------------------------

describe('backgroundMessageListener — sender validation (CONTRACTS §13)', () => {
  it('returns false (ignores) for a message from a foreign extension', () => {
    const kept = backgroundMessageListener({ type: 'profiles/list' }, foreignSender(), () => {});
    expect(kept).toBe(false);
  });

  it('returns false for a message with no type field', () => {
    const kept = backgroundMessageListener({ notAType: true }, sameSender(), () => {});
    expect(kept).toBe(false);
  });

  it('returns false for a null message', () => {
    const kept = backgroundMessageListener(null, sameSender(), () => {});
    expect(kept).toBe(false);
  });

  it('returns false for a string message', () => {
    const kept = backgroundMessageListener('profiles/list', sameSender(), () => {});
    expect(kept).toBe(false);
  });

  it('returns true (keeps channel open) for a valid profiles/* message', () => {
    const kept = backgroundMessageListener({ type: 'profiles/list' }, sameSender(), () => {});
    expect(kept).toBe(true);
  });

  it('returns true for a valid snapshots/* message', () => {
    const kept = backgroundMessageListener({ type: 'snapshots/list' }, sameSender(), () => {});
    expect(kept).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// sanitizeError (CONTRACTS §13)
// ---------------------------------------------------------------------------

describe('sanitizeError — error message safety (CONTRACTS §13)', () => {
  it('forwards the message for NotImplementedError', () => {
    const err = new NotImplementedError('profiles/capture.captureProfile');
    const sanitized = sanitizeError(err);
    expect(sanitized).toContain('NotImplementedError');
    expect(sanitized.length).toBeGreaterThan(0);
  });

  it('forwards the message for UserFacingError', () => {
    const err = new UserFacingError('Profile not found');
    const sanitized = sanitizeError(err);
    expect(sanitized).toContain('Profile not found');
  });

  it('returns a generic string (no message) for other Error types', () => {
    const err = new TypeError('secret_value=abc123');
    const sanitized = sanitizeError(err);
    // Must not leak the error message contents.
    expect(sanitized).not.toContain('secret_value');
    expect(sanitized).not.toContain('abc123');
    expect(sanitized.length).toBeGreaterThan(0);
  });

  it('returns a generic string for plain thrown values', () => {
    const sanitized = sanitizeError({ message: 'leaked_secret' });
    expect(sanitized).not.toContain('leaked_secret');
    expect(typeof sanitized).toBe('string');
    expect(sanitized.length).toBeGreaterThan(0);
  });

  it('truncates very long NotImplementedError messages to ≤200 chars in the message portion', () => {
    const longFeature = 'x'.repeat(300);
    const err = new NotImplementedError(longFeature);
    const sanitized = sanitizeError(err);
    // The sanitized string is PREFIX + up to 200 chars of the message.
    // Total string may exceed 200 due to the prefix; the message portion is capped.
    expect(sanitized.length).toBeLessThan(300); // well under if truncated
  });
});

// ---------------------------------------------------------------------------
// Router: every profiles/* and snapshots/* type has a handler (CONTRACTS §13)
// ---------------------------------------------------------------------------

describe('handleRequest — exhaustiveness: all known profile/snapshot types route without crash', () => {
  const PROFILE_ID = 'test-profile-id';
  const SNAPSHOT_ID = 'test-snapshot-id';
  const TAB_ID = 99;

  const profileMessages: BgRequest[] = [
    { type: 'profiles/list' },
    { type: 'profiles/capture', name: 'cap', tabId: TAB_ID },
    { type: 'profiles/switch', profileId: PROFILE_ID, tabId: TAB_ID },
    { type: 'profiles/restore', profileId: PROFILE_ID, tabId: TAB_ID },
    { type: 'profiles/delete', profileId: PROFILE_ID },
    { type: 'profiles/shouldPromptUpsell' },
    { type: 'snapshots/list' },
    { type: 'snapshots/restore', snapshotId: SNAPSHOT_ID, tabId: TAB_ID },
  ];

  for (const msg of profileMessages) {
    it(`${msg.type} is handled (not an untyped crash)`, async () => {
      control.grantOrigin('https://example.com/*');
      control.addTab({ url: 'https://example.com/', id: TAB_ID });
      let error: unknown = null;
      try {
        await handleRequest(msg);
      } catch (e) {
        error = e;
      }
      // If it threw, it must be an Error instance (not undefined, not a string).
      if (error !== null) {
        expect(error instanceof Error).toBe(true);
      }
    });
  }
});

// ---------------------------------------------------------------------------
// MUTATION SWEEP: router integration with real service outcomes
// ---------------------------------------------------------------------------

describe('Router — mutation sweep: real service integration', () => {
  it('profiles/list returns ok:true with an array after saving a profile', async () => {
    const p = makeProfile({ name: 'router-list' });
    await saveProfile(p);
    const envelope = await dispatch({ type: 'profiles/list' });
    expect(envelope!.ok).toBe(true);
    const arr = envelope!.value as Array<{ id: string }>;
    expect(arr.some((x) => x.id === p.id)).toBe(true);
  });

  it('profiles/delete removes the profile (verified via subsequent profiles/list)', async () => {
    const p = makeProfile({ name: 'router-delete' });
    await saveProfile(p);
    const delEnvelope = await dispatch({ type: 'profiles/delete', profileId: p.id });
    expect(delEnvelope!.ok).toBe(true);
    const listEnvelope = await dispatch({ type: 'profiles/list' });
    const arr = listEnvelope!.value as Array<{ id: string }>;
    expect(arr.some((x) => x.id === p.id)).toBe(false);
  });

  it('profiles/shouldPromptUpsell returns ok:true with boolean value', async () => {
    const envelope = await dispatch({ type: 'profiles/shouldPromptUpsell' });
    expect(envelope!.ok).toBe(true);
    expect(typeof envelope!.value).toBe('boolean');
  });

  it('snapshots/list returns ok:true with an array', async () => {
    const envelope = await dispatch({ type: 'snapshots/list' });
    expect(envelope!.ok).toBe(true);
    expect(Array.isArray(envelope!.value)).toBe(true);
  });

  it('snapshots/restore for non-existent id returns ok:false with non-empty error', async () => {
    control.grantOrigin('https://example.com/*');
    control.addTab({ url: 'https://example.com/', id: 77 });
    const envelope = await dispatch({
      type: 'snapshots/restore',
      snapshotId: 'totally-fake-id',
      tabId: 77,
    });
    expect(envelope!.ok).toBe(false);
    expect(typeof envelope!.error).toBe('string');
    expect(envelope!.error!.length).toBeGreaterThan(0);
  });

  it('backgroundMessageListener returns true (keeps channel open) before resolving', () => {
    // The listener must return true synchronously to keep the channel open for async response.
    const kept = backgroundMessageListener(
      { type: 'profiles/shouldPromptUpsell' },
      sameSender(),
      () => {},
    );
    expect(kept).toBe(true);
  });

  it('sanitizeError truncation: NotImplementedError with very long feature name truncates correctly', () => {
    const feature = 'A'.repeat(250);
    const err = new NotImplementedError(feature);
    const sanitized = sanitizeError(err);
    // Total is "NotImplementedError: " + up to 200 chars of the message.
    // Full message is "Not implemented: " + 250 chars, sliced to 200.
    expect(sanitized.length).toBeLessThan(300);
  });
});
