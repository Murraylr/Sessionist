/**
 * Tests for src/services/crypto/passphrase.ts (§13.5, CONTRACTS §6).
 *
 * Contract (CONTRACTS.md §6):
 *  - deriveKeyFromPassphrase(pass, salt) is deterministic for the same inputs
 *    (derive twice, encrypt with one / decrypt with other must succeed).
 *  - Different passphrase → different key (cross-decrypt must fail).
 *  - setPassphrase + unlockWithPassphrase: true for correct, false for wrong.
 *  - PBKDF2_ITERATIONS is 600_000 (checked as a constant).
 *
 * MUTATION CLASSES KILLED:
 *  - PBKDF2_ITERATIONS wrong value (e.g. 100_000 or 1) → exact check.
 *  - Non-deterministic derivation → two calls with same args produce compatible keys.
 *  - Salt ignored (same key for different salts) → cross-decrypt fails with different salt.
 *  - Passphrase ignored → cross-decrypt fails with different passphrase.
 *  - Wrong KDF (SHA-1 hash instead of SHA-256) → cannot be distinguished by API
 *    but determinism test catches it if encoding differs.
 *  - Unicode passphrase UTF-8 vs latin1 encoding → unicode round-trip test.
 *  - Empty passphrase rejected → empty passphrase round-trip test.
 *  - unlockWithPassphrase returns true for wrong passphrase (no verifier check).
 *  - unlockWithPassphrase returns true for empty string.
 *  - unlockWithPassphrase case-insensitive (lowercases passphrase before derive).
 *  - unlockWithPassphrase returns false for extra character (length sensitivity).
 *
 * Note: PBKDF2 with 600k iterations is intentionally slow (security). Tests
 * that call deriveKeyFromPassphrase are marked with generous timeouts.
 */

import { describe, it, expect } from 'vitest';
import {
  deriveKeyFromPassphrase,
  setPassphrase,
  unlockWithPassphrase,
  PBKDF2_ITERATIONS,
} from '@/services/crypto/passphrase';
import { encryptJson, decryptJson } from '@/services/crypto/encryption';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function randomSalt(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(16));
}

const KEY_ID = 'passphrase-derived';

// ---------------------------------------------------------------------------
// PBKDF2_ITERATIONS constant
// MUTATION-KILL: iterations changed to any other value.
// ---------------------------------------------------------------------------

describe('PBKDF2_ITERATIONS constant', () => {
  it('is exactly 600_000 as mandated by PRD §13.5', () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('is a positive integer (not a float, not negative)', () => {
    expect(Number.isInteger(PBKDF2_ITERATIONS)).toBe(true);
    expect(PBKDF2_ITERATIONS).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// deriveKeyFromPassphrase
// ---------------------------------------------------------------------------

describe('passphrase.deriveKeyFromPassphrase', () => {
  it('returns a CryptoKey (truthy object)', async () => {
    const key = await deriveKeyFromPassphrase('hunter2', randomSalt());
    expect(key).toBeDefined();
    expect(typeof key).toBe('object');
    expect(key).not.toBeNull();
  }, 10_000);

  it('returned key has algorithm AES-GCM', async () => {
    const key = await deriveKeyFromPassphrase('pass', randomSalt());
    expect(key.algorithm.name).toBe('AES-GCM');
  }, 10_000);

  it('returned key has usages that include encrypt and decrypt', async () => {
    const key = await deriveKeyFromPassphrase('pass', randomSalt());
    expect(key.usages).toContain('encrypt');
    expect(key.usages).toContain('decrypt');
  }, 10_000);

  it('returned key is non-extractable (extractable === false)', async () => {
    const key = await deriveKeyFromPassphrase('pass', randomSalt());
    expect(key.extractable).toBe(false);
  }, 10_000);

  // -------------------------------------------------------------------------
  // Determinism — same (passphrase, salt) → same key material.
  // MUTATION-KILL: uses random salt internally ignoring the argument; non-deterministic.
  // -------------------------------------------------------------------------

  it('is deterministic: same passphrase + salt → same key (cross-call decrypt succeeds)', async () => {
    const salt = randomSalt();
    const passphrase = 'deterministic-pass-1';

    const key1 = await deriveKeyFromPassphrase(passphrase, salt);
    const key2 = await deriveKeyFromPassphrase(passphrase, salt);

    const value = { deterministic: true, payload: 'hello' };
    const blob = await encryptJson(key1, KEY_ID, value);
    const out = await decryptJson<typeof value>(key2, blob);
    expect(out).toEqual(value);
  }, 20_000);

  it('determinism holds across multiple values (3 blobs)', async () => {
    const salt = randomSalt();
    const pass = 'multi-blob-determinism';

    const key1 = await deriveKeyFromPassphrase(pass, salt);
    const key2 = await deriveKeyFromPassphrase(pass, salt);

    const blobs = await Promise.all([
      encryptJson(key1, KEY_ID, 'value-1'),
      encryptJson(key1, KEY_ID, { nested: true }),
      encryptJson(key1, KEY_ID, [1, 2, 3]),
    ]);

    expect(await decryptJson<string>(key2, blobs[0]!)).toBe('value-1');
    expect(await decryptJson(key2, blobs[1]!)).toEqual({ nested: true });
    expect(await decryptJson(key2, blobs[2]!)).toEqual([1, 2, 3]);
  }, 25_000);

  // -------------------------------------------------------------------------
  // Different passphrase → different key.
  // MUTATION-KILL: passphrase argument ignored; always derives from fixed passphrase.
  // -------------------------------------------------------------------------

  it('different passphrase → different key (cross-decrypt fails)', async () => {
    const salt = randomSalt();
    const key1 = await deriveKeyFromPassphrase('correct-horse', salt);
    const key2 = await deriveKeyFromPassphrase('wrong-battery', salt);

    const blob = await encryptJson(key1, KEY_ID, { sensitive: 'data' });
    await expect(decryptJson(key2, blob)).rejects.toThrow();
  }, 20_000);

  it('two different passphrases both fail cross-decrypt (not just one direction)', async () => {
    const salt = randomSalt();
    const key1 = await deriveKeyFromPassphrase('pass-A', salt);
    const key2 = await deriveKeyFromPassphrase('pass-B', salt);

    const blobA = await encryptJson(key1, KEY_ID, 'secret-A');
    const blobB = await encryptJson(key2, KEY_ID, 'secret-B');

    await expect(decryptJson(key2, blobA)).rejects.toThrow();
    await expect(decryptJson(key1, blobB)).rejects.toThrow();
  }, 25_000);

  // -------------------------------------------------------------------------
  // Different salt → different key.
  // MUTATION-KILL: salt argument ignored; always uses fixed salt.
  // -------------------------------------------------------------------------

  it('different salt → different key (same passphrase, cross-decrypt fails)', async () => {
    const passphrase = 'same-password';
    const salt1 = randomSalt();
    const salt2 = randomSalt();

    const key1 = await deriveKeyFromPassphrase(passphrase, salt1);
    const key2 = await deriveKeyFromPassphrase(passphrase, salt2);

    const blob = await encryptJson(key1, KEY_ID, { x: 1 });
    await expect(decryptJson(key2, blob)).rejects.toThrow();
  }, 20_000);

  it('two salt bytes flipped → different key (single-byte salt sensitivity)', async () => {
    const pass = 'same-password';
    const salt1 = new Uint8Array(16).fill(0xaa);
    const salt2 = new Uint8Array(16).fill(0xaa);
    salt2[0] = 0x55; // flip one byte

    const key1 = await deriveKeyFromPassphrase(pass, salt1);
    const key2 = await deriveKeyFromPassphrase(pass, salt2);

    await expect(decryptJson(key2, await encryptJson(key1, KEY_ID, { x: 1 }))).rejects.toThrow();
  }, 20_000);

  // -------------------------------------------------------------------------
  // Edge inputs — unicode and empty passphrase
  // MUTATION-KILL: TextEncoder not used (latin1 encoding); empty passphrase throws.
  // -------------------------------------------------------------------------

  it('works with a Unicode passphrase (multi-byte UTF-8)', async () => {
    const salt = randomSalt();
    const pass = 'パスワード🔐ñoño';
    const key1 = await deriveKeyFromPassphrase(pass, salt);
    const key2 = await deriveKeyFromPassphrase(pass, salt);

    const blob = await encryptJson(key1, KEY_ID, 'unicode ok');
    expect(await decryptJson<string>(key2, blob)).toBe('unicode ok');
  }, 20_000);

  it('different unicode passphrases produce different keys', async () => {
    const salt = randomSalt();
    const key1 = await deriveKeyFromPassphrase('パスワード', salt);
    const key2 = await deriveKeyFromPassphrase('パスワードX', salt);

    await expect(decryptJson(key2, await encryptJson(key1, KEY_ID, 'x'))).rejects.toThrow();
  }, 20_000);

  it('works with an empty passphrase (degenerate input, should not throw)', async () => {
    const salt = randomSalt();
    const key1 = await deriveKeyFromPassphrase('', salt);
    const key2 = await deriveKeyFromPassphrase('', salt);

    const blob = await encryptJson(key1, KEY_ID, null);
    expect(await decryptJson(key2, blob)).toBeNull();
  }, 20_000);

  it('empty passphrase differs from non-empty (different keys)', async () => {
    const salt = randomSalt();
    const keyEmpty = await deriveKeyFromPassphrase('', salt);
    const keyNonEmpty = await deriveKeyFromPassphrase('x', salt);

    await expect(
      decryptJson(keyNonEmpty, await encryptJson(keyEmpty, KEY_ID, 'a')),
    ).rejects.toThrow();
  }, 20_000);
});

// ---------------------------------------------------------------------------
// setPassphrase / unlockWithPassphrase
// ---------------------------------------------------------------------------

describe('passphrase.setPassphrase + unlockWithPassphrase', () => {
  it('unlockWithPassphrase returns true for the correct passphrase after setPassphrase', async () => {
    await setPassphrase('my-secure-pass');
    expect(await unlockWithPassphrase('my-secure-pass')).toBe(true);
  }, 30_000);

  it('unlockWithPassphrase returns strictly boolean true (not a truthy non-boolean)', async () => {
    await setPassphrase('truthy-check');
    const result = await unlockWithPassphrase('truthy-check');
    expect(result).toBe(true);
    expect(typeof result).toBe('boolean');
  }, 25_000);

  it('unlockWithPassphrase returns false for a wrong passphrase', async () => {
    await setPassphrase('correct-pass');
    expect(await unlockWithPassphrase('wrong-pass')).toBe(false);
  }, 30_000);

  it('unlockWithPassphrase returns strictly boolean false (not null/undefined/0)', async () => {
    await setPassphrase('type-check-pass');
    const result = await unlockWithPassphrase('wrong');
    expect(result).toBe(false);
    expect(typeof result).toBe('boolean');
  }, 25_000);

  it('unlockWithPassphrase returns false for an empty string when passphrase is non-empty', async () => {
    await setPassphrase('non-empty');
    expect(await unlockWithPassphrase('')).toBe(false);
  }, 30_000);

  it('unlockWithPassphrase returns false for a passphrase with one extra character appended', async () => {
    await setPassphrase('exactpass');
    expect(await unlockWithPassphrase('exactpass!')).toBe(false);
  }, 30_000);

  it('unlockWithPassphrase returns false for a passphrase with one character removed', async () => {
    await setPassphrase('exactpass');
    expect(await unlockWithPassphrase('exactpas')).toBe(false);
  }, 30_000);

  it('unlockWithPassphrase is case-sensitive (uppercase ≠ lowercase)', async () => {
    await setPassphrase('Password');
    expect(await unlockWithPassphrase('password')).toBe(false);
  }, 30_000);

  it('unlockWithPassphrase is case-sensitive (lowercase ≠ uppercase)', async () => {
    await setPassphrase('password');
    expect(await unlockWithPassphrase('PASSWORD')).toBe(false);
  }, 30_000);

  it('unlockWithPassphrase returns true again for correct passphrase (idempotent unlock)', async () => {
    await setPassphrase('repeat-me');
    expect(await unlockWithPassphrase('repeat-me')).toBe(true);
    expect(await unlockWithPassphrase('repeat-me')).toBe(true);
  }, 40_000);

  it('returns false for wrong passphrase even after a successful unlock (no state leak)', async () => {
    await setPassphrase('stateful-test');
    expect(await unlockWithPassphrase('stateful-test')).toBe(true);
    expect(await unlockWithPassphrase('wrong-after-success')).toBe(false);
  }, 40_000);

  it('works with a unicode passphrase', async () => {
    const pass = 'パスワード🔐';
    await setPassphrase(pass);
    expect(await unlockWithPassphrase(pass)).toBe(true);
    expect(await unlockWithPassphrase('パスワード')).toBe(false);
  }, 35_000);
});
