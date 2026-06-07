/**
 * backgroundMessageListener + sanitizeError tests
 * CONTRACTS.md §13 / PRD §13.1 / §13.3 / §14.3.
 *
 * Implementation status:
 *   backgroundMessageListener and sanitizeError are IMPLEMENTED → all tests
 *   here should be GREEN now.
 *
 * Seam note: backgroundMessageListener calls handleRequest(), which in turn
 * calls stub services that throw NotImplementedError.  We exploit this by
 * letting valid requests through to the stubs; the envelope error surface is
 * what we assert, not NotImplementedError itself.  Where we need success paths
 * we spy on service modules to return canned values.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';

import { backgroundMessageListener, sanitizeError } from '@/background/messageHandler';
import { NotImplementedError, UserFacingError } from '@/lib/result';

// ── helpers ────────────────────────────────────────────────────────────────

const RUNTIME_ID = chrome.runtime.id; // 'sessionist-test-id' from fakeChrome

function ownSender(): chrome.runtime.MessageSender {
  return { id: RUNTIME_ID };
}

function foreignSender(): chrome.runtime.MessageSender {
  return { id: 'some-other-extension' };
}

/** Wrap backgroundMessageListener in a Promise-based helper. */
function invoke(
  message: unknown,
  sender: chrome.runtime.MessageSender = ownSender(),
): Promise<unknown> {
  return new Promise((resolve) => {
    const keepOpen = backgroundMessageListener(message, sender, resolve as (r: unknown) => void);
    // If the listener returned false it will never call sendResponse — resolve undefined.
    if (!keepOpen) resolve(undefined);
  });
}

beforeEach(() => {
  control.reset();
  vi.restoreAllMocks();
});

// ══════════════════════════════════════════════════════════════════════════
// sanitizeError
// ══════════════════════════════════════════════════════════════════════════

describe('sanitizeError', () => {
  it('forwards the message of NotImplementedError (name: message)', () => {
    const err = new NotImplementedError('cookies/list');
    const result = sanitizeError(err);
    expect(result).toBe('NotImplementedError: Not implemented: cookies/list');
  });

  it('forwards the message of UserFacingError (name: message)', () => {
    const err = new UserFacingError('Profile not found');
    const result = sanitizeError(err);
    expect(result).toBe('UserFacingError: Profile not found');
  });

  it('does NOT forward the message of a plain Error (generic string)', () => {
    const secretMsg = 'super-secret-db-password-12345';
    const err = new Error(secretMsg);
    const result = sanitizeError(err);
    expect(result).not.toContain(secretMsg);
  });

  it('plain Error becomes "Error: an unexpected error occurred"', () => {
    const err = new Error('any internal detail');
    const result = sanitizeError(err);
    expect(result).toBe('Error: an unexpected error occurred');
  });

  it('custom Error subclass that is not safe-listed: message is NOT forwarded', () => {
    class InternalError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = 'InternalError';
      }
    }
    const secretMsg = 'token=eyJhbGciOiJSUzI1NiJ9.payload.sig';
    const err = new InternalError(secretMsg);
    const result = sanitizeError(err);
    expect(result).not.toContain(secretMsg);
    expect(result).toContain('an unexpected error occurred');
  });

  it('non-Error value → "An unexpected error occurred"', () => {
    expect(sanitizeError('some string')).toBe('An unexpected error occurred');
    expect(sanitizeError(42)).toBe('An unexpected error occurred');
    expect(sanitizeError(null)).toBe('An unexpected error occurred');
    expect(sanitizeError(undefined)).toBe('An unexpected error occurred');
    expect(sanitizeError({ message: 'fake-error' })).toBe('An unexpected error occurred');
  });

  it('caps NotImplementedError message at 200 chars on the first line', () => {
    const longMsg = 'x'.repeat(250);
    const err = new NotImplementedError(longMsg);
    const result = sanitizeError(err);
    // The forwarded portion is "Not implemented: " + longMsg (first line, sliced to 200).
    // Total: "NotImplementedError: " + up to 200 chars of the original message.
    expect(result.length).toBeLessThanOrEqual('NotImplementedError: '.length + 200);
  });

  it('only the first line of a multi-line NotImplementedError message is forwarded', () => {
    class FakeNotImpl extends Error {
      constructor() {
        super('safe first line\nsecret second line with key=abc');
        this.name = 'NotImplementedError';
        Object.setPrototypeOf(this, NotImplementedError.prototype);
      }
    }
    const err = new FakeNotImpl();
    const result = sanitizeError(err);
    expect(result).toContain('safe first line');
    expect(result).not.toContain('secret second line');
  });

  it('UserFacingError: only the first line is forwarded', () => {
    const err = new UserFacingError('Profile not found\ninternal trace here');
    const result = sanitizeError(err);
    expect(result).toContain('Profile not found');
    expect(result).not.toContain('internal trace here');
  });

  it('UserFacingError message is also capped at 200 chars', () => {
    // Ensures the truncation applies to UserFacingError too, not only NotImplementedError.
    const longMsg = 'y'.repeat(250);
    const err = new UserFacingError(longMsg);
    const result = sanitizeError(err);
    expect(result.length).toBeLessThanOrEqual('UserFacingError: '.length + 200);
  });

  it('exactly 200-char error.message is not truncated; 201-char is (UserFacingError)', () => {
    // UserFacingError stores message verbatim (no prefix added by constructor).
    const msg200 = 'a'.repeat(200);
    const err200 = new UserFacingError(msg200);
    const result200 = sanitizeError(err200);
    // The full 200-char message must be present (not truncated at 200 boundary).
    const prefix = 'UserFacingError: ';
    expect(result200).toBe(`${prefix}${msg200}`);

    const msg201 = 'b'.repeat(201);
    const err201 = new UserFacingError(msg201);
    const result201 = sanitizeError(err201);
    // A 201-char message must be truncated to 200 chars.
    const forwarded201 = result201.slice(prefix.length);
    expect(forwarded201.length).toBe(200);
  });

  it('plain Error name is included but message is replaced (not absent)', () => {
    // e.g. "Error: an unexpected error occurred" — includes the name.
    const err = new Error('some secret payload');
    const result = sanitizeError(err);
    expect(result).toContain('Error');
    expect(result).toContain('an unexpected error occurred');
    expect(result).not.toContain('some secret payload');
  });

  it('a 300-char UserFacingError message is truncated to 200 chars after prefix', () => {
    const longMsg = 'z'.repeat(300);
    const err = new UserFacingError(longMsg);
    const result = sanitizeError(err);
    // prefix "UserFacingError: " + up to 200 chars of message
    const prefix = 'UserFacingError: ';
    expect(result.startsWith(prefix)).toBe(true);
    const forwarded = result.slice(prefix.length);
    expect(forwarded.length).toBeLessThanOrEqual(200);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// backgroundMessageListener — sender validation
// ══════════════════════════════════════════════════════════════════════════

describe('backgroundMessageListener — sender validation', () => {
  it('ignores messages from a foreign sender (returns false, no sendResponse)', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ type: 'settings/get' }, foreignSender(), sendResponse);
    expect(kept).toBe(false);
    // Give async tasks a chance to run; sendResponse must not be called.
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('ignores messages with no sender.id (returns false)', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ type: 'settings/get' }, {}, sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('ignores messages with sender.id set to empty string', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ type: 'settings/get' }, { id: '' }, sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// backgroundMessageListener — message shape validation
// ══════════════════════════════════════════════════════════════════════════

describe('backgroundMessageListener — message shape validation', () => {
  it('ignores a message that has no "type" property (returns false)', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ payload: 'something' }, ownSender(), sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('ignores a message where type is a number (not a string)', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ type: 42 }, ownSender(), sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('ignores a null message', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener(null, ownSender(), sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('ignores a plain string message', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener('hello', ownSender(), sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('ignores a message where type is null', async () => {
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ type: null }, ownSender(), sendResponse);
    expect(kept).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(sendResponse).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// backgroundMessageListener — returns true and calls sendResponse
// ══════════════════════════════════════════════════════════════════════════

describe('backgroundMessageListener — valid message dispatching', () => {
  it('returns true (keeps channel open) for a valid own-sender message', () => {
    const kept = backgroundMessageListener({ type: 'settings/get' }, ownSender(), vi.fn());
    expect(kept).toBe(true);
  });

  it('calls sendResponse eventually for a stub-handled request (error envelope)', async () => {
    const response = await invoke({ type: 'settings/get' });
    // settings/get IS IMPLEMENTED — it should resolve successfully.
    expect(response).toMatchObject({ ok: true });
  });

  it('success path: wraps value in { ok: true, value }', async () => {
    // settings/get is implemented; seed a known setting value.
    control.seedStorage({ settings: { telemetryOptIn: false, theme: 'dark' } });
    const response = (await invoke({ type: 'settings/get' })) as { ok: boolean; value: unknown };
    expect(response.ok).toBe(true);
    expect((response.value as Record<string, unknown>)?.theme).toBe('dark');
  });

  it('failure path: failing service → { ok: false, error: string }', async () => {
    // A service that throws (here: a real chrome.cookies.getAll failure) must be
    // wrapped into an error envelope rather than rejecting the listener.
    control.setFailure({ cookieGetAll: true });
    const response = (await invoke({ type: 'cookies/list', origin: 'https://example.com' })) as {
      ok: boolean;
      error: string;
    };
    expect(response.ok).toBe(false);
    expect(typeof response.error).toBe('string');
    expect(response.error.length).toBeGreaterThan(0);
  });

  it('error string from a failing service does NOT contain raw internal detail / secret input', async () => {
    // Force a real failure so the sanitizer runs on a non-safe Error.
    control.setFailure({ cookieGetAll: true });
    const response = (await invoke({
      type: 'cookies/list',
      origin: 'https://secret.bank.com',
    })) as { ok: boolean; error: string };
    expect(response.ok).toBe(false);
    // A non-safe error is reduced to a generic string and must not leak the origin.
    expect(response.error).not.toContain('secret.bank.com');
  });

  it('sendResponse is called EXACTLY once on success — kills double-sendResponse mutation', async () => {
    // Mutation survivor: sendResponse({ ok:true }) called twice.
    // This test uses a spy directly (not via invoke()) so we can count calls.
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener({ type: 'settings/get' }, ownSender(), sendResponse);
    expect(kept).toBe(true);

    // Wait for the async handler to complete (settings/get is implemented).
    await new Promise((r) => setTimeout(r, 50));

    expect(sendResponse).toHaveBeenCalledTimes(1);
    // The single call must be a success envelope.
    expect(sendResponse.mock.calls[0]?.[0]).toMatchObject({ ok: true });
  });

  it('sendResponse is called EXACTLY once on error — kills double-sendResponse mutation', async () => {
    // Force cookies/list to throw a real error via fault injection.
    control.setFailure({ cookieGetAll: true });
    const sendResponse = vi.fn();
    const kept = backgroundMessageListener(
      { type: 'cookies/list', origin: 'https://x.com' },
      ownSender(),
      sendResponse,
    );
    expect(kept).toBe(true);

    await new Promise((r) => setTimeout(r, 50));

    expect(sendResponse).toHaveBeenCalledTimes(1);
    // The single call must be a failure envelope.
    expect(sendResponse.mock.calls[0]?.[0]).toMatchObject({ ok: false });
  });

  it('sendResponse is NOT called for foreign sender (sendResponse count = 0)', async () => {
    const sendResponse = vi.fn();
    backgroundMessageListener({ type: 'settings/get' }, foreignSender(), sendResponse);
    await new Promise((r) => setTimeout(r, 20));
    expect(sendResponse).toHaveBeenCalledTimes(0);
  });

  it('sendResponse is NOT called for missing type (sendResponse count = 0)', async () => {
    const sendResponse = vi.fn();
    backgroundMessageListener({ payload: 'no-type' }, ownSender(), sendResponse);
    await new Promise((r) => setTimeout(r, 20));
    expect(sendResponse).toHaveBeenCalledTimes(0);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// backgroundMessageListener — via chrome.runtime.sendMessage integration
// ══════════════════════════════════════════════════════════════════════════

describe('backgroundMessageListener — chrome.runtime.sendMessage integration', () => {
  beforeEach(() => {
    chrome.runtime.onMessage.addListener(backgroundMessageListener);
  });

  it('fakeChrome.runtime.sendMessage routes to the listener', async () => {
    control.seedStorage({ settings: { telemetryOptIn: true, theme: 'system' } });
    const response = (await chrome.runtime.sendMessage({ type: 'settings/get' })) as {
      ok: boolean;
      value: Record<string, unknown>;
    };
    expect(response.ok).toBe(true);
    expect(response.value.theme).toBe('system');
  });

  it('a failing request is surfaced as an error envelope through sendMessage', async () => {
    // Force a genuine service failure (cookies/list → chrome.cookies.getAll throws)
    // and confirm it round-trips as { ok:false, error } rather than rejecting.
    control.setFailure({ cookieGetAll: true });
    const response = (await chrome.runtime.sendMessage({
      type: 'cookies/list',
      origin: 'https://example.com',
    })) as { ok: boolean; error: string };
    expect(response.ok).toBe(false);
    expect(typeof response.error).toBe('string');
  });

  it('unknown type with valid shape → routes to handler map, error envelope', async () => {
    // A type string that has no handler at all would throw in the handler map
    // lookup. It IS a string, so the listener accepts it — but the dispatch fails.
    // The envelope wraps the failure.
    const response = (await chrome.runtime.sendMessage({
      type: 'no_such_handler_xyzzy',
    })) as { ok: boolean; error: string };
    // Either the dispatch throws (ok:false) or it is undefined (sendMessage
    // returned undefined because the listener returned false for a non-string type).
    // Since 'no_such_handler_xyzzy' is a string, the listener accepts and
    // handleRequest throws → ok:false.
    expect(response.ok).toBe(false);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// backgroundMessageListener — mock-service success path
// ══════════════════════════════════════════════════════════════════════════

describe('backgroundMessageListener — mocked service success', () => {
  it('wraps a mocked success in { ok:true, value }', async () => {
    // Spy on the settings service to bypass the real storage.
    const mockSettings = {
      theme: 'light' as const,
      telemetryOptIn: true,
      onboardingComplete: false,
      grantedOrigins: [],
      freeProfileLimit: 3,
    };
    const spy = vi
      .spyOn(await import('@/services/storage/settingsRepository'), 'getSettings')
      .mockResolvedValueOnce(mockSettings);

    const response = (await invoke({ type: 'settings/get' })) as { ok: boolean; value: unknown };

    expect(response.ok).toBe(true);
    expect(response.value).toEqual(mockSettings);
    spy.mockRestore();
  });

  it('wraps a mocked rejection in { ok:false, error }', async () => {
    const spy = vi
      .spyOn(await import('@/services/storage/settingsRepository'), 'getSettings')
      .mockRejectedValueOnce(new UserFacingError('Storage unavailable'));

    const response = (await invoke({ type: 'settings/get' })) as {
      ok: boolean;
      error: string;
    };

    expect(response.ok).toBe(false);
    expect(response.error).toContain('UserFacingError');
    expect(response.error).toContain('Storage unavailable');
    spy.mockRestore();
  });

  it('generic Error thrown by a service produces a sanitized error string', async () => {
    const secretMsg = 'internal db password = secret123';
    const spy = vi
      .spyOn(await import('@/services/storage/settingsRepository'), 'getSettings')
      .mockRejectedValueOnce(new Error(secretMsg));

    const response = (await invoke({ type: 'settings/get' })) as {
      ok: boolean;
      error: string;
    };

    expect(response.ok).toBe(false);
    expect(response.error).not.toContain(secretMsg);
    expect(response.error).toContain('an unexpected error occurred');
    spy.mockRestore();
  });
});
