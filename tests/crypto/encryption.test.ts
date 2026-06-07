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
 *
 * MUTATION CLASSES KILLED:
 *  - Wrong blob.v value (e.g. 0 or 2) → v is exactly 1 as a number.
 *  - Wrong blob.alg value → alg is exactly 'AES-GCM'.
 *  - keyId trimmed/lowercased/dropped → checked verbatim for multiple formats.
 *  - Static/zero/counter IV reuse → full hex comparison across 3 calls.
 *  - AAD ignored or partial → all 4 combinations + prefix/superset variants.
 *  - ciphertext not cross-realm ArrayBuffer → Object.prototype.toString check.
 *  - Tampered ciphertext (first byte, last byte, appended, truncated) → rejects.
 *  - Tampered IV (first byte, last byte) → rejects.
 *  - Wrong key → rejects; GCM tag is the guard even when keyId matches.
 *  - JSON round-trip for every primitive type + nested + empty + unicode + large.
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

function ivHex(blob: EncryptedBlob): string {
  return Array.from(blob.iv)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function ciphertextHex(blob: EncryptedBlob): string {
  return Buffer.from(blob.ciphertext).toString('hex');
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
  // MUTATION-KILL: wrong v (0, 2, "1"), wrong alg, missing fields
  // -------------------------------------------------------------------------

  it('blob.v is exactly the number 1 (not string "1", not 0, not 2)', async () => {
    const blob = await encryptJson(key, KEY_ID, { hello: 'world' });
    expect(blob.v).toBe(1);
    expect(typeof blob.v).toBe('number');
  });

  it('blob.alg is exactly the string "AES-GCM"', async () => {
    const blob = await encryptJson(key, KEY_ID, { hello: 'world' });
    expect(blob.alg).toBe('AES-GCM');
  });

  it('blob.keyId equals the keyId argument (verbatim string)', async () => {
    const blob = await encryptJson(key, KEY_ID, { hello: 'world' });
    expect(blob.keyId).toBe(KEY_ID);
  });

  it('blob.ciphertext is an ArrayBuffer (cross-realm safe check via Object.prototype.toString)', async () => {
    const blob = await encryptJson(key, KEY_ID, { hello: 'world' });
    // Object.prototype.toString is realm-agnostic — works even when ArrayBuffer
    // was created in a different realm (Node WebCrypto vs jsdom realm differ).
    expect(Object.prototype.toString.call(blob.ciphertext)).toBe('[object ArrayBuffer]');
    expect(blob.ciphertext.byteLength).toBeGreaterThan(0);
  });

  it('blob.iv is a Uint8Array of exactly 12 bytes (96-bit IV per AES-GCM spec)', async () => {
    const blob = await encryptJson(key, KEY_ID, 42);
    expect(blob.iv).toBeInstanceOf(Uint8Array);
    expect(blob.iv.byteLength).toBe(12);
  });

  it('returns all 5 required fields on the blob', async () => {
    const blob = await encryptJson(key, KEY_ID, {});
    expect(blob).toHaveProperty('v');
    expect(blob).toHaveProperty('alg');
    expect(blob).toHaveProperty('keyId');
    expect(blob).toHaveProperty('ciphertext');
    expect(blob).toHaveProperty('iv');
  });

  it('ciphertext is non-empty for any non-empty value', async () => {
    const blob = await encryptJson(key, KEY_ID, { data: 'some data' });
    expect(blob.ciphertext.byteLength).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // Round-trip: every JSON-serializable value type
  // MUTATION-KILL: JSON.stringify skips null/false/0; TextEncoder/Decoder breaks unicode.
  // -------------------------------------------------------------------------

  it('round-trips a plain object', async () => {
    const value = { name: 'admin', cookies: [{ name: 'session', value: 'abc' }] };
    expect(await decryptJson<typeof value>(key, await encryptJson(key, KEY_ID, value))).toEqual(
      value,
    );
  });

  it('round-trips an array with mixed types', async () => {
    const value = [1, 2, 3, 'hello', null, true, false];
    expect(await decryptJson<typeof value>(key, await encryptJson(key, KEY_ID, value))).toEqual(
      value,
    );
  });

  it('round-trips a plain string (with quotes and backslashes)', async () => {
    const value = 'a plain string with "quotes" and \\slashes';
    expect(await decryptJson<string>(key, await encryptJson(key, KEY_ID, value))).toBe(value);
  });

  it('round-trips a float number', async () => {
    expect(await decryptJson<number>(key, await encryptJson(key, KEY_ID, 3.14))).toBe(3.14);
  });

  it('round-trips the number 0 (falsy number must not be coerced to false/null)', async () => {
    expect(await decryptJson<number>(key, await encryptJson(key, KEY_ID, 0))).toBe(0);
  });

  it('round-trips boolean true', async () => {
    expect(await decryptJson<boolean>(key, await encryptJson(key, KEY_ID, true))).toBe(true);
  });

  it('round-trips boolean false', async () => {
    expect(await decryptJson<boolean>(key, await encryptJson(key, KEY_ID, false))).toBe(false);
  });

  it('round-trips null (must be null, not undefined)', async () => {
    expect(await decryptJson<null>(key, await encryptJson(key, KEY_ID, null))).toBeNull();
  });

  it('round-trips a deeply-nested object', async () => {
    const value = { a: { b: { c: { d: [1, 2, { e: 'deep' }] } } } };
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, value))).toEqual(value);
  });

  it('round-trips an empty object', async () => {
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, {}))).toEqual({});
  });

  it('round-trips an empty array', async () => {
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, []))).toEqual([]);
  });

  it('round-trips an empty string', async () => {
    expect(await decryptJson<string>(key, await encryptJson(key, KEY_ID, ''))).toBe('');
  });

  it('round-trips a Unicode string (multi-byte UTF-8)', async () => {
    const value = 'パスワード🔐 ñoño Ω≈ç√∫˜µ≤≥÷';
    expect(await decryptJson<string>(key, await encryptJson(key, KEY_ID, value))).toBe(value);
  });

  it('round-trips an object with Unicode keys and values', async () => {
    const value = { キー一: 'ﾊﾛｰ', emoji: '🔐✓' };
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, value))).toEqual(value);
  });

  it('round-trips a large payload (50 cookies × 80-char values + 20 localStorage entries)', async () => {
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
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, value))).toEqual(value);
  });

  it('round-trips a very large payload (~100 KB)', async () => {
    const value = { data: 'z'.repeat(100_000) };
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, value))).toEqual(value);
  });

  // -------------------------------------------------------------------------
  // Random IV uniqueness
  // MUTATION-KILL: static IV; counter IV reset to 0 each module load; all-zero IV.
  // -------------------------------------------------------------------------

  it('produces a different IV each call (full 12-byte hex comparison)', async () => {
    const value = { test: 'random-iv' };
    const blob1 = await encryptJson(key, KEY_ID, value);
    const blob2 = await encryptJson(key, KEY_ID, value);
    // Full hex — catches counter implementations and static implementations.
    expect(ivHex(blob1)).not.toBe(ivHex(blob2));
    expect(blob1.iv.byteLength).toBe(12);
    expect(blob2.iv.byteLength).toBe(12);
  });

  it('produces different ciphertext for each call even with identical plaintext', async () => {
    const blob1 = await encryptJson(key, KEY_ID, 'same plaintext');
    const blob2 = await encryptJson(key, KEY_ID, 'same plaintext');
    expect(ciphertextHex(blob1)).not.toBe(ciphertextHex(blob2));
  });

  it('IV is not all-zeros (static-zero IV implementation would fail)', async () => {
    const blob = await encryptJson(key, KEY_ID, 'test');
    const allZero = blob.iv.every((b) => b === 0);
    expect(allZero).toBe(false);
  });

  it('three consecutive IVs are all distinct (catches fast-wrap counter bugs)', async () => {
    const ivs = new Set([
      ivHex(await encryptJson(key, KEY_ID, 'a')),
      ivHex(await encryptJson(key, KEY_ID, 'b')),
      ivHex(await encryptJson(key, KEY_ID, 'c')),
    ]);
    expect(ivs.size).toBe(3);
  });

  // -------------------------------------------------------------------------
  // Wrong-key rejection
  // MUTATION-KILL: decryptJson ignores key argument; uses global state key.
  // -------------------------------------------------------------------------

  it('rejects decryption with a different AES-GCM key', async () => {
    const otherKey = await makeKey();
    const blob = await encryptJson(key, KEY_ID, { secret: 'data' });
    await expect(decryptJson(otherKey, blob)).rejects.toThrow();
  });

  it('rejects decryption with a freshly generated key (independent of encrypt key)', async () => {
    const encryptor = await makeKey();
    const decryptor = await makeKey();
    const blob = await encryptJson(encryptor, KEY_ID, [1, 2, 3]);
    await expect(decryptJson(decryptor, blob)).rejects.toThrow();
  });

  it('correct key works after wrong-key rejection (no key corruption)', async () => {
    const wrongKey = await makeKey();
    const blob = await encryptJson(key, KEY_ID, { sanity: true });
    // This reject should not corrupt state
    await decryptJson(wrongKey, blob).catch(() => {});
    // Correct key must still work
    await expect(decryptJson(key, blob)).resolves.toEqual({ sanity: true });
  });

  // -------------------------------------------------------------------------
  // AAD binding — all 4 combinations + prefix/superset/unicode variants
  // MUTATION-KILL: aad parameter ignored; aad passed as latin1 not UTF-8;
  //               aad not forwarded to subtle.encrypt/decrypt.
  // -------------------------------------------------------------------------

  it('round-trips when the same aad is provided to both encrypt and decrypt', async () => {
    const value = { profile: 'admin' };
    const aad = 'profile-id-abc';
    expect(
      await decryptJson<typeof value>(key, await encryptJson(key, KEY_ID, value, aad), aad),
    ).toEqual(value);
  });

  it('[AAD combo 1] rejects when aad omitted on decrypt but provided on encrypt', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'some-aad');
    await expect(decryptJson(key, blob)).rejects.toThrow();
  });

  it('[AAD combo 2] rejects when a different aad is provided on decrypt', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'correct-aad');
    await expect(decryptJson(key, blob, 'wrong-aad')).rejects.toThrow();
  });

  it('[AAD combo 3] rejects when aad provided on decrypt but was not used on encrypt', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }); // no aad
    await expect(decryptJson(key, blob, 'unexpected-aad')).rejects.toThrow();
  });

  it('[AAD combo 4] no-aad encrypt, no-aad decrypt succeeds', async () => {
    const blob = await encryptJson(key, KEY_ID, { plain: true });
    expect(await decryptJson(key, blob)).toEqual({ plain: true });
  });

  it('rejects when aad is a strict prefix of the correct aad (no substring match)', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'profile-id-long');
    await expect(decryptJson(key, blob, 'profile-id')).rejects.toThrow();
  });

  it('rejects when aad is a strict superset of the correct aad', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 }, 'profile');
    await expect(decryptJson(key, blob, 'profile-extra')).rejects.toThrow();
  });

  it('aad with unicode characters round-trips correctly (UTF-8 encoding)', async () => {
    const aad = 'プロファイル-🔑';
    const value = { secure: 'value' };
    expect(await decryptJson(key, await encryptJson(key, KEY_ID, value, aad), aad)).toEqual(value);
  });

  it('unicode aad: different unicode aad rejects', async () => {
    const aadA = 'プロ'; // 9 UTF-8 bytes
    const aadB = 'アイ'; // also 6 UTF-8 bytes but different code points
    const blob = await encryptJson(key, KEY_ID, { v: 1 }, aadA);
    await expect(decryptJson(key, blob, aadB)).rejects.toThrow();
  });

  it('AAD asymmetry: encrypt(aad-A)→decrypt(aad-A) ok; encrypt(aad-B)→decrypt(aad-A) rejects', async () => {
    const blobA = await encryptJson(key, KEY_ID, 'data', 'aad-A');
    const blobB = await encryptJson(key, KEY_ID, 'data', 'aad-B');
    await expect(decryptJson<string>(key, blobA, 'aad-A')).resolves.toBe('data');
    await expect(decryptJson(key, blobB, 'aad-A')).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // keyId semantics — metadata only (stored verbatim); GCM tag is the real guard.
  // MUTATION-KILL: keyId trimmed/lowercased; keyId used as additional AAD; keyId dropped.
  // -------------------------------------------------------------------------

  it('stores keyId verbatim — "mvp-key-v1" round-trips as-is', async () => {
    expect((await encryptJson(key, 'mvp-key-v1', {})).keyId).toBe('mvp-key-v1');
  });

  it('stores keyId verbatim — preserves case ("UPPER-KEY" not lowercased)', async () => {
    expect((await encryptJson(key, 'UPPER-KEY', {})).keyId).toBe('UPPER-KEY');
  });

  it('stores keyId verbatim — preserves spaces and special chars', async () => {
    const specialId = 'key id with spaces & symbols!';
    expect((await encryptJson(key, specialId, {})).keyId).toBe(specialId);
  });

  it('stores different keyIds on different blobs correctly', async () => {
    const blobA = await encryptJson(key, 'key-id-alpha', { data: 1 });
    const blobB = await encryptJson(key, 'key-id-beta', { data: 2 });
    expect(blobA.keyId).toBe('key-id-alpha');
    expect(blobB.keyId).toBe('key-id-beta');
  });

  it('GCM tag enforces key identity: shared keyId + wrong key → rejects', async () => {
    // keyId is metadata only — the GCM authentication tag is the real guard.
    const rightKey = await makeKey();
    const wrongKey = await makeKey();
    const blob = await encryptJson(rightKey, 'shared-key-id', { sensitive: 'data' });
    expect(blob.keyId).toBe('shared-key-id');
    // wrongKey has different material despite matching keyId
    await expect(decryptJson(wrongKey, blob)).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // Tampered blob — integrity protection
  // MUTATION-KILL: ciphertext not covered by GCM tag; iv not used in decryption algorithm.
  // -------------------------------------------------------------------------

  it('rejects if the first byte of ciphertext is flipped (bit-flip attack)', async () => {
    const blob = await encryptJson(key, KEY_ID, { important: true });
    const buf = blob.ciphertext.slice(0);
    new Uint8Array(buf)[0] ^= 0xff;
    await expect(decryptJson(key, { ...blob, ciphertext: buf })).rejects.toThrow();
  });

  it('rejects if the last byte of ciphertext is flipped (GCM tag region)', async () => {
    const blob = await encryptJson(key, KEY_ID, { important: true });
    const buf = blob.ciphertext.slice(0);
    const view = new Uint8Array(buf);
    view[view.length - 1] ^= 0x01;
    await expect(decryptJson(key, { ...blob, ciphertext: buf })).rejects.toThrow();
  });

  it('rejects if the first IV byte is flipped', async () => {
    const blob = await encryptJson(key, KEY_ID, { important: true });
    const iv = new Uint8Array(blob.iv);
    iv[0] ^= 0xff;
    await expect(decryptJson(key, { ...blob, iv })).rejects.toThrow();
  });

  it('rejects if the last IV byte is flipped', async () => {
    const blob = await encryptJson(key, KEY_ID, { important: true });
    const iv = new Uint8Array(blob.iv);
    iv[iv.length - 1] ^= 0x01;
    await expect(decryptJson(key, { ...blob, iv })).rejects.toThrow();
  });

  it('rejects a ciphertext with one extra byte appended (length extension)', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 });
    const extended = new Uint8Array(blob.ciphertext.byteLength + 1);
    extended.set(new Uint8Array(blob.ciphertext));
    extended[extended.length - 1] = 0xab;
    await expect(decryptJson(key, { ...blob, ciphertext: extended.buffer })).rejects.toThrow();
  });

  it('rejects a ciphertext truncated by one byte', async () => {
    const blob = await encryptJson(key, KEY_ID, { x: 1 });
    const truncated = blob.ciphertext.slice(0, blob.ciphertext.byteLength - 1);
    await expect(decryptJson(key, { ...blob, ciphertext: truncated })).rejects.toThrow();
  });
});
