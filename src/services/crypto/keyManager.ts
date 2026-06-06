/**
 * Encryption key lifecycle.
 *
 * MVP: a locally generated AES-GCM key protected by extension storage
 * (PRD §13.5). P1: passphrase-derived key via PBKDF2 (see passphrase.ts).
 */

import { NotImplementedError } from '@/lib/result';

/** Return the active data key, generating + persisting one on first use. */
export async function getOrCreateDataKey(): Promise<CryptoKey> {
  throw new NotImplementedError('crypto/keyManager.getOrCreateDataKey');
}

/** True once a passphrase lock is configured (P1). */
export async function isPassphraseSet(): Promise<boolean> {
  throw new NotImplementedError('crypto/keyManager.isPassphraseSet');
}

/** Whether the vault is currently unlocked in this worker session. */
export function isUnlocked(): boolean {
  throw new NotImplementedError('crypto/keyManager.isUnlocked');
}

/**
 * Test seam: clear any in-memory key cache so the next getOrCreateDataKey()
 * reloads from storage. Lets tests prove the key is actually persisted (not just
 * memoized). The real implementation wires this to its module cache.
 */
export function _resetCacheForTesting(): void {
  // no-op until implemented; see contract in tests/CONTRACTS.md §6.
}
