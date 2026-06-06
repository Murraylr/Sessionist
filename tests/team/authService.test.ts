/**
 * Tests for src/services/team/authService.ts (PRD §9.7 / §13.9, CONTRACTS §9.7).
 *
 * Auth contracts:
 *  - signInWithGoogle() -> Session { userId, accessToken, expiresAt }
 *  - signInWithMagicLink(email) -> void (triggers server-side email; no session returned)
 *  - signOut() -> void; clears any persisted session
 *  - getSession() -> Session | null; null when no session; returns persisted session after sign-in
 *
 * MUTATION SWEEP COVERAGE (new killing tests beyond baseline):
 *  - persist to wrong storage key: getSession returns null (no false positive)
 *  - signOut uses wrong key: session remains (caught by removal check)
 *  - signInWithMagicLink creates a session: storage check catches it
 *  - signInWithMagicLink drops the email: sentinel email in body check
 *  - signInWithGoogle ignores non-OK: 401/500 must reject
 *  - signInWithGoogle returns wrong field: sentinel userId/accessToken/expiresAt round-trips
 *  - getSession reads wrong field: decoy storage key does not fool it
 *  - Multiple sign-ins: latest session wins, not first
 *  - signOut writes null instead of removing: getSession still returns null
 *  - signOut affects only session key (unrelated storage key preserved)
 *  - storage has exactly one session entry after one sign-in (no duplication)
 *  - signInWithMagicLink uses POST not GET
 *  - fetch called with a real URL (https://)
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

function makeFetchMock(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

function googleSessionResponse(): { session: Session } {
  return {
    session: {
      userId: 'user-google-001',
      accessToken: 'eyJhbGciOiJFZERTQSJ9.google-stub',
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    },
  };
}

function googleSessionResponse2(): { session: Session } {
  return {
    session: {
      userId: 'user-google-002',
      accessToken: 'eyJhbGciOiJFZERTQSJ9.google-stub-2',
      expiresAt: new Date(Date.now() + 7200 * 1000).toISOString(),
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
    expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('persists the session to chrome.storage.local after sign-in', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));

    const session = await signInWithGoogle();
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

  it('MUTATION: round-trips userId exactly from server response', async () => {
    const SENTINEL_USER_ID = 'sentinel-user-id-xyz-99';
    vi.stubGlobal(
      'fetch',
      makeFetchMock({
        session: {
          userId: SENTINEL_USER_ID,
          accessToken: 'tok',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        },
      }),
    );
    const session = await signInWithGoogle();
    expect(session.userId).toBe(SENTINEL_USER_ID);
    const stored = await getSession();
    expect(stored!.userId).toBe(SENTINEL_USER_ID);
  });

  it('MUTATION: round-trips accessToken exactly from server response', async () => {
    const SENTINEL_TOKEN = 'sentinel-access-token-abc-12345';
    vi.stubGlobal(
      'fetch',
      makeFetchMock({
        session: {
          userId: 'some-user',
          accessToken: SENTINEL_TOKEN,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        },
      }),
    );
    const session = await signInWithGoogle();
    expect(session.accessToken).toBe(SENTINEL_TOKEN);
    const stored = await getSession();
    expect(stored!.accessToken).toBe(SENTINEL_TOKEN);
  });

  it('MUTATION: round-trips expiresAt exactly from server response', async () => {
    const SENTINEL_EXPIRY = '2030-06-01T12:00:00.000Z';
    vi.stubGlobal(
      'fetch',
      makeFetchMock({
        session: { userId: 'some-user', accessToken: 'some-token', expiresAt: SENTINEL_EXPIRY },
      }),
    );
    const session = await signInWithGoogle();
    expect(session.expiresAt).toBe(SENTINEL_EXPIRY);
    const stored = await getSession();
    expect(stored!.expiresAt).toBe(SENTINEL_EXPIRY);
  });

  it('MUTATION: rejects (throws) when server returns 401', async () => {
    const fetchMock = makeFetchMock({ error: 'Unauthorized' }, 401);
    vi.stubGlobal('fetch', fetchMock);
    await expect(signInWithGoogle()).rejects.toThrow();
    // fetch must have been called — stub throwing before fetch is not acceptable
    expect(fetchMock).toHaveBeenCalled();
  });

  it('MUTATION: rejects when server returns 500', async () => {
    const fetchMock = makeFetchMock({ error: 'Server Error' }, 500);
    vi.stubGlobal('fetch', fetchMock);
    await expect(signInWithGoogle()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('MUTATION: makes a network call (fetch called at least once)', async () => {
    const fetchMock = makeFetchMock(googleSessionResponse());
    vi.stubGlobal('fetch', fetchMock);
    await signInWithGoogle();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('MUTATION: fetch called with a real https URL', async () => {
    const fetchMock = makeFetchMock(googleSessionResponse());
    vi.stubGlobal('fetch', fetchMock);
    await signInWithGoogle();
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(typeof url).toBe('string');
    expect(url.length).toBeGreaterThan(0);
    expect(url).toMatch(/^https?:\/\//);
  });

  it('MUTATION: second sign-in overwrites the first session in storage', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse2()));
    const session2 = await signInWithGoogle();

    const stored = await getSession();
    expect(stored!.userId).toBe(session2.userId);
    expect(stored!.accessToken).toBe(session2.accessToken);
  });

  it('MUTATION: session stored in chrome.storage.local (not in-memory only)', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    const session = await signInWithGoogle();

    const storage = control.getStorage();
    const found = Object.values(storage).some(
      (v) =>
        v != null &&
        typeof v === 'object' &&
        'accessToken' in (v as object) &&
        (v as Record<string, unknown>)['accessToken'] === session.accessToken,
    );
    expect(found).toBe(true);
  });

  it('MUTATION: sign-in then sign-out then sign-in again stores new session', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();

    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse2()));
    const session2 = await signInWithGoogle();

    const stored = await getSession();
    expect(stored).not.toBeNull();
    expect(stored!.userId).toBe(session2.userId);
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
    vi.stubGlobal('fetch', makeFetchMock({ ok: true }));
    await expect(signInWithMagicLink('dev@example.com')).resolves.toBeUndefined();
  });

  it('sends a request that includes the email address', async () => {
    const fetchMock = makeFetchMock({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await signInWithMagicLink('qa@example.com');

    expect(fetchMock).toHaveBeenCalled();
    const callArgs = fetchMock.mock.calls[0] as [string, RequestInit?];
    const [url, init] = callArgs;
    const bodyStr = typeof init?.body === 'string' ? init.body : JSON.stringify(init?.body ?? '');
    const hasEmail = url.includes('qa@example.com') || bodyStr.includes('qa@example.com');
    expect(hasEmail).toBe(true);
  });

  it('does not create a local session (user has not clicked the link yet)', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ ok: true }));
    await signInWithMagicLink('pending@example.com');

    const session = await getSession();
    expect(session).toBeNull();
  });

  it('MUTATION: includes the exact email address (not hardcoded)', async () => {
    const fetchMock = makeFetchMock({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    const SPECIFIC_EMAIL = 'specific-sentinel-email-abc@example.org';
    await signInWithMagicLink(SPECIFIC_EMAIL);

    const callArgs = fetchMock.mock.calls[0] as [string, RequestInit?];
    const [url, init] = callArgs;
    const bodyStr = typeof init?.body === 'string' ? init.body : JSON.stringify(init?.body ?? '');
    expect(url + ' ' + bodyStr).toContain(SPECIFIC_EMAIL);
  });

  it('MUTATION: uses POST method (not GET)', async () => {
    const fetchMock = makeFetchMock({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await signInWithMagicLink('user@example.com');

    const callArgs = fetchMock.mock.calls[0] as [string, RequestInit?];
    const [, init] = callArgs;
    expect((init?.method ?? 'GET').toUpperCase()).toBe('POST');
  });

  it('MUTATION: makes exactly one network call per invocation', async () => {
    const fetchMock = makeFetchMock({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await signInWithMagicLink('user@example.com');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('MUTATION: each call uses the email provided — second call not contaminated by first', async () => {
    const fetchMock = makeFetchMock({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await signInWithMagicLink('first@example.com');
    await signInWithMagicLink('second@example.com');

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstCall = fetchMock.mock.calls[0] as [string, RequestInit?];
    const secondCall = fetchMock.mock.calls[1] as [string, RequestInit?];
    const firstBody =
      typeof firstCall[1]?.body === 'string'
        ? firstCall[1].body
        : JSON.stringify(firstCall[1]?.body ?? '');
    const secondBody =
      typeof secondCall[1]?.body === 'string'
        ? secondCall[1].body
        : JSON.stringify(secondCall[1]?.body ?? '');

    expect(firstBody + firstCall[0]).toContain('first@example.com');
    expect(secondBody + secondCall[0]).toContain('second@example.com');
    expect(secondBody + secondCall[0]).not.toContain('first@example.com');
  });

  it('MUTATION: rejects when server returns non-OK status (422)', async () => {
    const fetchMock = makeFetchMock({ error: 'Invalid email' }, 422);
    vi.stubGlobal('fetch', fetchMock);
    await expect(signInWithMagicLink('bad@example.com')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('MUTATION: storage remains empty after magic-link call (no session written)', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ ok: true }));
    await signInWithMagicLink('notsession@example.com');

    const storage = control.getStorage();
    const hasSessionLike = Object.values(storage).some(
      (v) =>
        v != null &&
        typeof v === 'object' &&
        ('accessToken' in (v as object) || 'userId' in (v as object)),
    );
    expect(hasSessionLike).toBe(false);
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
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    const before = await getSession();
    expect(before).not.toBeNull();

    await signOut();

    const after = await getSession();
    expect(after).toBeNull();
  });

  it('removes the session from chrome.storage.local', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    await signOut();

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

  it('MUTATION: getSession returns null after signOut (not stale from memory)', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    const session = await signInWithGoogle();
    await signOut();
    const afterSignOut = await getSession();
    expect(afterSignOut).toBeNull();
    expect(session.userId).toBeTruthy();
  });

  it('MUTATION: signOut does not affect other storage keys', async () => {
    control.seedStorage({ unrelated_key: 'unrelated_value_xyz' });

    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();

    const storage = control.getStorage();
    expect(storage['unrelated_key']).toBe('unrelated_value_xyz');
  });

  it('MUTATION: triple signOut does not throw', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();
    await signOut();
    await expect(signOut()).resolves.toBeUndefined();
    expect(await getSession()).toBeNull();
  });

  it('MUTATION: after signOut, new sign-in restores a fresh session', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();
    expect(await getSession()).toBeNull();

    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse2()));
    const newSession = await signInWithGoogle();
    expect(await getSession()).not.toBeNull();
    expect((await getSession())!.userId).toBe(newSession.userId);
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
    expect(isNaN(new Date(session!.expiresAt).getTime())).toBe(false);
  });

  it('MUTATION: reads same storage key that signInWithGoogle wrote (decoy under wrong key)', async () => {
    control.seedStorage({
      team_session_wrong: {
        userId: 'decoy-user',
        accessToken: 'decoy-token',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
    expect(await getSession()).toBeNull();
  });

  it('MUTATION: getSession returns null when session-shaped object is under a different key', async () => {
    control.seedStorage({
      other_service_session: {
        userId: 'other-user',
        accessToken: 'other-token',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
    expect(await getSession()).toBeNull();
  });

  it('MUTATION: getSession is stable — multiple calls return same session', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    const session = await signInWithGoogle();

    const s1 = await getSession();
    const s2 = await getSession();
    const s3 = await getSession();

    expect(s1!.userId).toBe(session.userId);
    expect(s2!.userId).toBe(session.userId);
    expect(s3!.userId).toBe(session.userId);
  });

  it('MUTATION: getSession returns null after signOut (not cached stale)', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();
    await signOut();

    expect(await getSession()).toBeNull();
    expect(await getSession()).toBeNull();
  });

  it('MUTATION: getSession returns full session — accessToken and expiresAt preserved in storage', async () => {
    const SENTINEL_TOKEN = 'must-survive-storage-roundtrip-token-xyz';
    vi.stubGlobal(
      'fetch',
      makeFetchMock({
        session: {
          userId: 'user-abc',
          accessToken: SENTINEL_TOKEN,
          expiresAt: '2029-01-01T00:00:00.000Z',
        },
      }),
    );
    await signInWithGoogle();

    const session = await getSession();
    expect(session!.accessToken).toBe(SENTINEL_TOKEN);
    expect(session!.expiresAt).toBe('2029-01-01T00:00:00.000Z');
  });
});

// ---------------------------------------------------------------------------
// Suite: Persistence edge cases
// ---------------------------------------------------------------------------

describe('authService — persistence edge cases', () => {
  beforeEach(() => {
    control.reset();
  });

  it('a session with an expiresAt far in the future is persisted and returned', async () => {
    const FAR_FUTURE = '2099-12-31T23:59:59.000Z';
    vi.stubGlobal(
      'fetch',
      makeFetchMock({
        session: { userId: 'user-future', accessToken: 'future-token', expiresAt: FAR_FUTURE },
      }),
    );
    await signInWithGoogle();
    const session = await getSession();
    expect(session).not.toBeNull();
    expect(session!.expiresAt).toBe(FAR_FUTURE);
  });

  it('signOut after two sign-ins clears the latest session', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse2()));
    await signInWithGoogle();

    await signOut();
    expect(await getSession()).toBeNull();
  });

  it('storage contains exactly one session-shaped entry after one sign-in', async () => {
    vi.stubGlobal('fetch', makeFetchMock(googleSessionResponse()));
    await signInWithGoogle();

    const storage = control.getStorage();
    const sessionEntries = Object.values(storage).filter(
      (v) => v != null && typeof v === 'object' && 'accessToken' in (v as object),
    );
    expect(sessionEntries.length).toBe(1);
  });
});
