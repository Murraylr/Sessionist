/**
 * Tests for src/services/team/authService.ts (PRD §9.7 / §13.9, CONTRACTS §9.7).
 *
 * Auth contracts:
 *  - signInWithGoogle() → Session { userId, accessToken, expiresAt }
 *  - signInWithMagicLink(email) → void (triggers server-side email; no session returned)
 *  - signOut() → void; clears any persisted session
 *  - getSession() → Session | null; null when no session; returns persisted session after sign-in
 *
 * Token persistence contract:
 *  - After a successful signInWithGoogle(), getSession() returns the same session.
 *  - After signOut(), getSession() returns null.
 *  - Sessions persist across re-instantiation (stored in chrome.storage.local).
 *
 * Network boundary:
 *  - signInWithGoogle() and signInWithMagicLink() call fetch (or chrome.identity).
 *    Tests stub globalThis.fetch; the service MUST NOT be called without fetch being wired.
 *
 * These tests must FAIL with NotImplementedError against the current stubs and
 * PASS only against a correct implementation. Never assert NotImplementedError.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { control } from '../harness/fakeChrome';
import {
  signInWithGoogle,
  signInWithMagicLink,
  signOut,
  getSession,
} from '@/services/team/authService';
import type { Session } from '@/services/team/authService';

// ---------------------------------------------------------------------------
// fetch stub helpers
// ---------------------------------------------------------------------------

/** Build a minimal fetch mock that resolves to a JSON body. */
function makeFetchMock(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

/** A realistic server response for a completed Google OAuth sign-in. */
function googleSessionResponse(): { session: Session } {
  return {
    session: {
      userId: 'user-google-001',
      accessToken: 'eyJhbGciOiJFZERTQSJ9.google-stub',
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Suite: signInWithGoogle
// ---------------------------------------------------------------------------

describe('authService.signInWithGoogle', () => {
  beforeEach(() => {
    control.reset();
  });

  it('returns a Session with userId, accessToken, and expiresAt', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));

    const session = await signInWithGoogle();

    expect(session).toMatchObject<Session>({
      userId: expect.any(String),
      accessToken: expect.any(String),
      expiresAt: expect.any(String),
    });
    expect(session.userId.length).toBeGreaterThan(0);
    expect(session.accessToken.length).toBeGreaterThan(0);
    // expiresAt must be a parseable ISO date string in the future
    expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('persists the session to chrome.storage.local after sign-in', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));

    const session = await signInWithGoogle();
    // After sign-in getSession() must return the same session without a
    // network call (reads from storage).
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));

    const stored = await getSession();
    expect(stored).not.toBeNull();
    expect(stored!.userId).toBe(session.userId);
    expect(stored!.accessToken).toBe(session.accessToken);
  });

  it('accessToken is a non-empty string (not a placeholder)', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    const session = await signInWithGoogle();
    expect(session.accessToken).not.toBe('');
    expect(session.accessToken).not.toMatch(/^placeholder/i);
  });
});

// ---------------------------------------------------------------------------
// Suite: signInWithMagicLink
// ---------------------------------------------------------------------------

describe('authService.signInWithMagicLink', () => {
  beforeEach(() => {
    control.reset();
  });

  it('resolves without error for a valid email address', async () => {
    // Server acknowledges the magic-link request; no session is returned yet —
    // the user will click the link in their email.
    vi.stubGlobal('fetch', makeFetchMock({ ok: true }));
    await expect(signInWithMagicLink('dev@example.com')).resolves.toBeUndefined();
  });

  it('sends a request that includes the email address', async () => {
    const fetchMock = makeFetchMock({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await signInWithMagicLink('qa@example.com');

    expect(fetchMock).toHaveBeenCalled();
    // The outgoing request (body or URL) must reference the email.
    const callArgs = fetchMock.mock.calls[0] as [string, RequestInit?];
    const [url, init] = callArgs;
    const bodyStr = typeof init?.body === 'string' ? init.body : JSON.stringify(init?.body ?? '');
    const hasEmail = url.includes('qa@example.com') || bodyStr.includes('qa@example.com');
    expect(hasEmail).toBe(true);
  });

  it('does not create a local session (user has not clicked the link yet)', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ ok: true }));
    await signInWithMagicLink('pending@example.com');

    // getSession must return null — the flow is async, token arrives later.
    const session = await getSession();
    expect(session).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Suite: signOut
// ---------------------------------------------------------------------------

describe('authService.signOut', () => {
  beforeEach(() => {
    control.reset();
  });

  it('resolves without error when no session exists', async () => {
    await expect(signOut()).resolves.toBeUndefined();
  });

  it('clears a persisted session — getSession() returns null after sign-out', async () => {
    // Establish a session.
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    // Confirm session is present.
    const before = await getSession();
    expect(before).not.toBeNull();

    // Sign out.
    await signOut();

    // Session must be gone.
    const after = await getSession();
    expect(after).toBeNull();
  });

  it('removes the session from chrome.storage.local', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    await signOut();

    // Confirm nothing session-shaped remains in storage.
    const storage = control.getStorage();
    const values = Object.values(storage);
    const hasSession = values.some(
      (v) => v != null && typeof v === 'object' && 'accessToken' in (v as object),
    );
    expect(hasSession).toBe(false);
  });

  it('is idempotent — calling signOut twice does not throw', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();
    await expect(signOut()).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Suite: getSession
// ---------------------------------------------------------------------------

describe('authService.getSession', () => {
  beforeEach(() => {
    control.reset();
  });

  it('returns null when no session has been established', async () => {
    expect(await getSession()).toBeNull();
  });

  it('returns the session established by signInWithGoogle()', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    const session = await signInWithGoogle();

    const stored = await getSession();
    expect(stored).not.toBeNull();
    expect(stored!.userId).toBe(session.userId);
    expect(stored!.accessToken).toBe(session.accessToken);
    expect(stored!.expiresAt).toBe(session.expiresAt);
  });

  it('returns null after signOut()', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();
    expect(await getSession()).toBeNull();
  });

  it('reads from storage without a network call on the second invocation', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    // Replace fetch with a spy that must not be called.
    const noFetch = vi.fn().mockRejectedValue(new Error('unexpected fetch'));
    vi.stubGlobal('fetch', noFetch);

    const session = await getSession();
    expect(session).not.toBeNull();
    expect(noFetch).not.toHaveBeenCalled();
  });

  it('session shape has the required fields', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    const session = await getSession();
    expect(session).not.toBeNull();
    expect(typeof session!.userId).toBe('string');
    expect(typeof session!.accessToken).toBe('string');
    expect(typeof session!.expiresAt).toBe('string');
    // expiresAt must be a valid ISO date
    expect(isNaN(new Date(session!.expiresAt).getTime())).toBe(false);
  });
});
