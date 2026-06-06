/**
 * Optional passphrase lock (P1, PRD §9.8 / §13.5).
 * Derives a key from a passphrase using PBKDF2 (native WebCrypto).
 * Argon2-wasm is an optional later upgrade (PRD §13.5).
 */

import { NotImplementedError } from '@/lib/result';

export const PBKDF2_ITERATIONS = 600_000;

export async function deriveKeyFromPassphrase(
  _passphrase: string,
  _salt: Uint8Array,
): Promise<CryptoKey> {
  throw new NotImplementedError('crypto/passphrase.deriveKeyFromPassphrase');
}

export async function setPassphrase(_passphrase: string): Promise<void> {
  throw new NotImplementedError('crypto/passphrase.setPassphrase');
}

export async function unlockWithPassphrase(_passphrase: string): Promise<boolean> {
  throw new NotImplementedError('crypto/passphrase.unlockWithPassphrase');
}

/**
 * Test seam: clear in-memory unlocked-key state so locked/unlocked behaviour can
 * be exercised deterministically across cases. Real impl wires its module cache.
 */
export function _resetCacheForTesting(): void {
  // no-op until implemented.
}
