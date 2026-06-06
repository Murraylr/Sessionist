/**
 * Tests for src/services/crypto/encryption.ts (§13.5, CONTRACTS §6).
 *
 * WebCrypto (globalThis.crypto.subtle) is real in the jsdom test environment.
 * Tests generate their own AES-GCM keys so they are self-contained and do not
 * depend on keyManager.
 *
 * Contract (CONTRACTS.md §6):
 *  - encryptJson / decryptJson round-trip arbitrary JSON-serializable values.
 *  - EncryptedBlob has: v:1, alg:'AES-GCM', keyId (string), ciphertext (ArrayBuffer), iv (Uint8Array).
 *  - Fresh random 96-bit IV per call → two encryptions of the same value differ.
 *  - Decrypting with the WRONG key rejects.
 *  - Decrypting with a DIFFERENT aad than used to encrypt rejects (AAD binding).
 *  - Decrypting with the SAME aad as used to encrypt succeeds.
 *
 * HARDENING notes:
 *  - ciphertext instanceof ArrayBuffer fails in jsdom due to cross-realm ArrayBuffer.
 *    We use Object.prototype.toString.call() instead, which is realm-agnostic.
 *  - IV uniqueness: compare full hex-encoded bytes (not just byteLength).
 *  - AAD binding: encrypt with 'A', decrypt with 'B' rejects; decrypt with 'A' succeeds.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { encryptJson, decryptJson } from '@/services/crypto/encryption';
import type { EncryptedBlob } from '@/services/crypto/encryption';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function makeKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    /* extractable */ true,
    ['encrypt', 'decrypt'],
  );
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('encryption.encryptJson / decryptJson', () => {
  let key: CryptoKey;
  const KEY_ID = 'test-key-1';

  beforeAll(async () => {
    key = await makeKey();
  });

  // -------------------------------------------------------------------------
  // EncryptedBlob shape
  // HARDENED: Use Object.prototype.toString.call() for cross-realm ArrayBuffer check.
  // The Node WebCrypto and jsdom have different ArrayBuffer realms, so
  // `instanceof ArrayBuffer` fails even for real ArrayBuffers.
  // -------------------------------------------------------------------------

  it('returns a blob with v:1, alg:AES-GCM, keyId, ciphertext, iv', async () => {
    const blob = await encryptJson(key, KEY_ID, { hello: 'world' });

    expect(blob.v).toBe(1);
    expect(blob.alg).toBe('AES-GCM');
    expect(blob.keyId).toBe(KEY_ID);
    // Cross-realm safe check: Object.prototype.toString works across realms
    expect(Object.prototype.toString.call(blob.ciphertext)).toBe('[object ArrayBuffer]');
    expect(blob.ciphertext.byteLength).toBeGreaterThan(0);
    expect(blob.iv).toBeInstanceOf(Uint8Array);
  });

  it('iv is exactly 12 bytes (96 bits)', async () => {
    const blob = await encryptJson(key, KEY_ID, 42);
    expect(blob.iv.byteLength).toBe(12);
  });

  it('ciphertext is non-empty for a non-trivial value', async () => {
    const blob = await encryptJson(key, KEY_ID, { data: 'some data' });
    // Cross-realm safe check
    expect(Object.prototype.toString.call(blob.ciphertext)).toBe('[object ArrayBuffer]');
    expect(blob.ciphertext.byteLength).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // Round-trip: arbitrary JSON-serializable values
  // -------------------------------------------------------------------------

  it('round-trips a plain object', async () => {
    const value = { name: 'admin', cookies: [{ name: 'session', value: 'abc' }] };
    const blob = await encryptJson(key, KEY_ID, value);
    const out = await decryptJson<typeof value>(key, blob);
    expect(out).toEqual(value);
  });

  it('round-trips an array', async () => {
    const value = [1, 2, 3, 'hello', null, true];
    const blob = await encryptJson(key, KEY_ID, value);
    const out = await decryptJson<typeof value>(key, blob);
    expect(out).toEqual(value);
  });

  it('round-trips a string', async () => {
    const value = 'a plain string with "quotes" and \\slashes';
    const blob = await encryptJson(key, KEY_ID, value);
    const out = await decryptJson<string>(key, blob);
    expect(out).toBe(value);
  });

  it('round-trips a number', async () => {
    const blob = await encryptJson(key, KEY_ID, 3.14);
    expect(await decryptJson<number>(key, blob)).toBe(3.14);
  });

  it('round-trips a boolean true', async () => {
    const blob = await encryptJson(key, KEY_ID, true);
    expect(await decryptJson<boolean>(key, blob)).toBe(true);
  });

  it('round-trips null', async () => {
    const blob = await encryptJson(key, KEY_ID, null);
    expect(await decryptJson<null>(key, blob)).toBeNull();
  });

  it('round-trips a deeply-nested object', async () => {
    const value = { a: { b: { c: { d: [1, 2, { e: 'deep' }] } } } };
    const blob = await encryptJson(key, KEY_ID, value);
    expect(await decryptJson(key, blob)).toEqual(value);
  });

  it('round-trips an empty object', async () => {
    const blob = await encryptJson(key, KEY_ID, {});
    expect(await decryptJson(key, blob)).toEqual({});
  });

  it('round-trips a large payload (simulates a profile blob)', async () => {
    const value = {
      id: 'profile-1',
      cookies: Array.from({ length: 50 }, (_, i) => ({
        name: `cookie_${i}`,
        value: `value_${'x'.repeat(80)}`,
      })),
      localStorage: Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [`key_${i}`, `val_${'y'.repeat(200)}`]),
      ),
    };
    const blob = await encryptJson(key, KEY_ID, value);
    expect(await decryptJson(key, blob)).toEqual(value);
  });

  // -------------------------------------------------------------------------
  // Random IV: two encryptions of the same value produce different iv/ciphertext.
  // HARDENED: Compare full IV bytes as hex, not just byteLength.
  // -------------------------------------------------------------------------

  it('produces a different IV each call for the same value', async () => {
    const value = { test: 'random-iv' };
    const blob1 = await encryptJson(key, KEY_ID, value);
    const blob2 = await encryptJson(key, KEY_ID, value);

    // IVs must differ — compare full 12-byte sequences (hex-encoded), not just length.
    // A buggy implementation that reuses a counter or static IV will fail here.
    const hex1 = Array.from(blob1.iv)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const hex2 = Array.from(blob2.iv)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(hex1).not.toBe(hex2);
    // Both should be 12 bytes
    expect(blob1.iv.byteLength).toBe(12);
    expect(blob2.iv.byteLength).toBe(12);
  });

  it('produces different ciphertext each call for the same value (random IV)', async () => {
    const value = 'same plaintext';
    const blob1 = await encryptJson(key, KEY_ID, value);
    const blob2 = await encryptJson(key, KEY_ID, value);

    expect(Buffer.from(blob1.ciphertext).toString('hex')).not.toBe(
      Buffer.from(blob2.ciphertext).toString('hex'),
    );
  });

  // -------------------------------------------------------------------------
  // Wrong-key rejection
  // -------------------------------------------------------------------------

  it('rejects decryption with a different key', async () => {
    const otherKey = await makeKey();
    const blob = await encryptJson(key, KEY_ID, { secret: 'data' });

    // Must reject — wrong key means AES-GCM authentication fails
    await expect(decryptJson(otherKey, blob)).rejects.toThrow();
  });

  it('rejects decryption with a freshly generated key (not the encrypting key)', async () => {
    const encryptor = await makeKey();
    const decryptor = await makeKey();

    const blob = await encryptJson(encryptor, KEY_ID, [1, 2, 3]);
    await expect(decryptJson(decryptor, blob)).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // AAD binding — HARDENED: explicitly test all four combinations.
  // A correct implementation uses additionalData in AES-GCM; a buggy one that
  // ignores aad will fail the rejection tests.
  // -------------------------------------------------------------------------

  it('round-trips when the same aad is provided to both encrypt and decrypt', async () => {
    const value = { profile: 'admin' };
    const aad = 'profile-id-abc';
    const blob = await encryptJson(key, KEY_ID, value, aad);
    const out = await decryptJson<typeof value>(key, blob, aad);
    expect(out).toEqual(value);
  });

  it('rejects when aad is omitted on decrypt but was provided on encrypt', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'some-aad');
    // decryptJson without aad should fail (different additional data)
    await expect(decryptJson(key, blob)).rejects.toThrow();
  });

  it('rejects when a different aad is provided on decrypt', async () => {
    // Encrypt with 'A', decrypt with 'B' — the GCM tag covers the AAD,
    // so a wrong AAD must cause authentication failure.
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'correct-aad');
    await expect(decryptJson(key, blob, 'wrong-aad')).rejects.toThrow();
  });

  it('rejects when aad is provided on decrypt but was not used on encrypt', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }); // no aad
    await expect(decryptJson(key, blob, 'unexpected-aad')).rejects.toThrow();
  });

  it('rejects when the aad is a substring of the correct aad', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'profile-id-long');
    await expect(decryptJson(key, blob, 'profile-id')).rejects.toThrow();
  });

  it('rejects when the aad is a superset of the correct aad', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'profile');
    await expect(decryptJson(key, blob, 'profile-extra')).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // keyId: stored on blob, reflects key used; wrong-key decrypt rejects.
  // ADDED GAP: proves keyId is metadata (stored literally), and that
  // AES-GCM tag enforcement catches key mismatch even if keyId matches.
  // -------------------------------------------------------------------------

  it('stores the keyId string in the blob unmodified', async () => {
    const blob1 = await encryptJson(key, 'mvp-key-v1', {});
    expect(blob1.keyId).toBe('mvp-key-v1');

    const blob2 = await encryptJson(key, 'passphrase-derived-key', {});
    expect(blob2.keyId).toBe('passphrase-derived-key');
  });

  it('keyId on blob reflects the key used at encrypt time', async () => {
    const keyIdA = 'key-id-alpha';
    const keyIdB = 'key-id-beta';
    const blobA = await encryptJson(key, keyIdA, { data: 1 });
    const blobB = await encryptJson(key, keyIdB, { data: 2 });

    expect(blobA.keyId).toBe(keyIdA);
    expect(blobB.keyId).toBe(keyIdB);
  });

  it('decrypt of a blob with the wrong key rejects even when keyId matches (GCM tag enforcement)', async () => {
    // Construct a blob where keyId matches but the actual key is different.
    // This proves keyId is only metadata — the GCM authentication tag is the real guard.
    const rightKey = await makeKey();
    const wrongKey = await makeKey();
    const sharedKeyId = 'shared-key-id';

    const blob = await encryptJson(rightKey, sharedKeyId, { sensitive: 'data' });
    // blob.keyId === sharedKeyId, but wrongKey has different material
    expect(blob.keyId).toBe(sharedKeyId);
    // GCM tag must reject the wrong key regardless of matching keyId
    await expect(decryptJson(wrongKey, blob)).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // Tampered blob
  // -------------------------------------------------------------------------

  it('rejects if the ciphertext bytes are mutated (integrity protection)', async () => {
    const blob = await encryptJson(key, KEY_ID, { important: true });

    // Flip the first byte of the ciphertext
    const tampered: EncryptedBlob = {
      ...blob,
      ciphertext: (() => {
        const buf = blob.ciphertext.slice(0);
        const view = new Uint8Array(buf);
        view[0] ^= 0xff;
        return buf;
      })(),
    };

    await expect(decryptJson(key, tampered)).rejects.toThrow();
  });

  it('rejects if the iv bytes are mutated', async () => {
    const blob = await encryptJson(key, KEY_ID, { important: true });

    const tamperedIv = new Uint8Array(blob.iv);
    tamperedIv[0] ^= 0xff;

    const tampered: EncryptedBlob = { ...blob, iv: tamperedIv };
    await expect(decryptJson(key, tampered)).rejects.toThrow();
  });
});
