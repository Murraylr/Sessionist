/**
 * Team account auth (P2 — PRD §9.7 / §13.9). Build only after validation gates.
 * Google OAuth + email magic link; short-lived JWT access + refresh.
 */

import { NotImplementedError } from '@/lib/result';

export interface Session {
  userId: string;
  accessToken: string;
  expiresAt: string;
}

export async function signInWithGoogle(): Promise<Session> {
  throw new NotImplementedError('team/auth.signInWithGoogle');
}

export async function signInWithMagicLink(_email: string): Promise<void> {
  throw new NotImplementedError('team/auth.signInWithMagicLink');
}

export async function signOut(): Promise<void> {
  throw new NotImplementedError('team/auth.signOut');
}

export async function getSession(): Promise<Session | null> {
  throw new NotImplementedError('team/auth.getSession');
}
