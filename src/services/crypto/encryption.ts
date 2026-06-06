/**
 * At-rest encryption for profile blobs (PRD §9.8 / §13.5).
 * WebCrypto AES-GCM only — no third-party crypto, no remote code (PRD §14.2).
 */

import { NotImplementedError } from '@/lib/result';

export interface EncryptedBlob {
  /** Format version, so the on-disk shape can evolve. */
  v: 1;
  /** Algorithm tag (only AES-GCM today). */
  alg: 'AES-GCM';
  /** Which key encrypted this — needed for the MVP-key -> passphrase-key
   *  migration and future rotation (PRD §13.5). */
  keyId: string;
  /** AES-GCM ciphertext. */
  ciphertext: ArrayBuffer;
  /** 96-bit IV, unique per encryption. */
  iv: Uint8Array;
}

/**
 * Encrypt a JSON-serializable value. `aad` (Additional Authenticated Data, e.g.
 * the record id) binds the blob to its record so it cannot be swapped between
 * records undetected.
 */
export async function encryptJson(
  _key: CryptoKey,
  _keyId: string,
  _value: unknown,
  _aad?: string,
): Promise<EncryptedBlob> {
  // TODO: JSON.stringify -> TextEncoder -> crypto.subtle.encrypt (AES-GCM, additionalData=aad).
  throw new NotImplementedError('crypto/encryption.encryptJson');
}

export async function decryptJson<T>(
  _key: CryptoKey,
  _blob: EncryptedBlob,
  _aad?: string,
): Promise<T> {
  throw new NotImplementedError('crypto/encryption.decryptJson');
}
