/**
 * Optional passphrase lock (P1, PRD §9.8 / §13.5).
 * Derives a key from a passphrase using PBKDF2 (native WebCrypto).
 * Argon2-wasm is an optional later upgrade (PRD §13.5).
 */

import { encryptJson, decryptJson } from './encryption';
import type { EncryptedBlob } from './encryption';

export const PBKDF2_ITERATIONS = 600_000;

const PASSPHRASE_STORAGE_KEY = '__sessionist_passphrase_verifier__';
const PASSPHRASE_FLAG_KEY = '__sessionist_passphrase_set__';
/** A fixed sentinel value encrypted under the derived key. */
const SENTINEL = 'sessionist-passphrase-ok';

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// JSON-safe serialisation helpers for EncryptedBlob fields.
//
// chrome.storage.local uses JSON serialisation in production (real Chrome),
// so ArrayBuffer and Uint8Array values are silently destroyed.  We encode
// ciphertext (ArrayBuffer) and iv (Uint8Array) as base64 strings before
// storing and decode them on read.  The salt is already a number[] — kept as-is.
// ---------------------------------------------------------------------------

function bufferToBase64(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

function base64ToBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function uint8ToBase64(u8: Uint8Array): string {
  return bufferToBase64(u8.buffer);
}

function base64ToUint8(b64: string): Uint8Array {
  return new Uint8Array(base64ToBuffer(b64));
}

/** Serialised form stored in chrome.storage.local (JSON-safe). */
interface StoredVerifier {
  salt: number[];
  blob: {
    v: 1;
    alg: 'AES-GCM';
    keyId: string;
    ciphertext: string; // base64
    iv: string;         // base64
  };
}

function serialiseBlob(blob: EncryptedBlob): StoredVerifier['blob'] {
  return {
    v: blob.v,
    alg: blob.alg,
    keyId: blob.keyId,
    ciphertext: bufferToBase64(blob.ciphertext),
    iv: uint8ToBase64(blob.iv),
  };
}

function deserialiseBlob(stored: StoredVerifier['blob']): EncryptedBlob {
  return {
    v: stored.v,
    alg: stored.alg,
    keyId: stored.keyId,
    ciphertext: base64ToBuffer(stored.ciphertext),
    iv: base64ToUint8(stored.iv),
  };
}

/**
 * Derive an AES-GCM key from a passphrase and salt using PBKDF2 with
 * SHA-256 and 600,000 iterations. Deterministic for the same inputs.
 */
export async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    /* extractable */ false,
    ['deriveKey'],
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    /* extractable */ false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Configure a passphrase lock. Generates a random salt, derives a key, and
 * persists an encrypted sentinel so unlockWithPassphrase can verify later.
 * The EncryptedBlob is serialised to JSON-safe base64 strings before storage
 * so it survives chrome.storage.local's JSON round-trip in production.
 */
export async function setPassphrase(passphrase: string): Promise<void> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKeyFromPassphrase(passphrase, salt);
  const blob = await encryptJson(key, 'passphrase', SENTINEL);

  const verifier: StoredVerifier = {
    salt: Array.from(salt),
    blob: serialiseBlob(blob),
  };

  await chrome.storage.local.set({
    [PASSPHRASE_STORAGE_KEY]: verifier,
    [PASSPHRASE_FLAG_KEY]: true,
  });
}

/**
 * Attempt to unlock the vault with the supplied passphrase.
 * Returns true if correct, false otherwise.
 */
export async function unlockWithPassphrase(passphrase: string): Promise<boolean> {
  const stored = await chrome.storage.local.get(PASSPHRASE_STORAGE_KEY);
  const verifier = stored[PASSPHRASE_STORAGE_KEY] as StoredVerifier | undefined;

  if (!verifier) return false;

  try {
    const salt = new Uint8Array(verifier.salt);
    const key = await deriveKeyFromPassphrase(passphrase, salt);
    const blob = deserialiseBlob(verifier.blob);
    const result = await decryptJson<string>(key, blob);
    return result === SENTINEL;
  } catch {
    return false;
  }
}

/**
 * Test seam: clear in-memory unlocked-key state so locked/unlocked behaviour
 * can be exercised deterministically across cases.
 */
export function _resetCacheForTesting(): void {
  // passphrase.ts currently holds no in-memory key cache — all state is in
  // chrome.storage.local (which the test harness resets via control.reset()).
}
