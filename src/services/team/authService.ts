/**
 * Team account auth (P2 — PRD §9.7 / §13.9). Build only after validation gates.
 * Google OAuth + email magic link; short-lived JWT access + refresh.
 */

export interface Session {
  userId: string;
  accessToken: string;
  expiresAt: string;
}

/** The key used in chrome.storage.local to persist the team session. */
const SESSION_KEY = 'team_session';

/** Base URL for the team auth backend. */
const AUTH_BASE_URL = 'https://auth.sessionist.app';

export async function signInWithGoogle(): Promise<Session> {
  const response = await fetch(`${AUTH_BASE_URL}/auth/google`);
  if (!response.ok) {
    throw new Error(`Google sign-in failed: ${response.status}`);
  }
  const data = (await response.json()) as { session: Session };
  const session = data.session;
  await chrome.storage.local.set({ [SESSION_KEY]: session });
  return session;
}

export async function signInWithMagicLink(email: string): Promise<void> {
  const response = await fetch(`${AUTH_BASE_URL}/auth/magic-link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) {
    throw new Error(`Magic link request failed: ${response.status}`);
  }
}

export async function signOut(): Promise<void> {
  await chrome.storage.local.remove(SESSION_KEY);
}

export async function getSession(): Promise<Session | null> {
  const result = await chrome.storage.local.get(SESSION_KEY);
  const session = result[SESSION_KEY];
  if (
    session == null ||
    typeof session !== 'object' ||
    !('userId' in session) ||
    !('accessToken' in session) ||
    !('expiresAt' in session)
  ) {
    return null;
  }
  return session as Session;
}
