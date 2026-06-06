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
 * Note: PBKDF2 with 600k iterations is intentionally slow (security). Tests
 * that call deriveKeyFromPassphrase are marked with a 10-second timeout.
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
// Constants
// ---------------------------------------------------------------------------

describe('PBKDF2_ITERATIONS constant', () => {
  it('is 600_000 as mandated by PRD §13.5', () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });
});

// ---------------------------------------------------------------------------
// deriveKeyFromPassphrase
// ---------------------------------------------------------------------------

describe('passphrase.deriveKeyFromPassphrase', () => {
  it(
    'returns a CryptoKey',
    async () => {
      const salt = randomSalt();
      const key = await deriveKeyFromPassphrase('hunter2', salt);
      expect(key).toBeDefined();
      expect(typeof key).toBe('object');
    },
    10_000,
  );

  it(
    'returned key has algorithm AES-GCM',
    async () => {
      const key = await deriveKeyFromPassphrase('pass', randomSalt());
      expect(key.algorithm.name).toBe('AES-GCM');
    },
    10_000,
  );

  it(
    'returned key has usages that include encrypt and decrypt',
    async () => {
      const key = await deriveKeyFromPassphrase('pass', randomSalt());
      expect(key.usages).toContain('encrypt');
      expect(key.usages).toContain('decrypt');
    },
    10_000,
  );

  it(
    'is deterministic: same passphrase + salt → same key material (cross-call decrypt succeeds)',
    async () => {
      const salt = randomSalt();
      const passphrase = 'deterministic-pass-1';

      const key1 = await deriveKeyFromPassphrase(passphrase, salt);
      const key2 = await deriveKeyFromPassphrase(passphrase, salt);

      const value = { deterministic: true, payload: 'hello' };
      const blob = await encryptJson(key1, KEY_ID, value);
      const out = await decryptJson<typeof value>(key2, blob);

      expect(out).toEqual(value);
    },
    20_000,
  );

  it(
    'different passphrase → different key (cross-decrypt fails)',
    async () => {
      const salt = randomSalt();
      const key1 = await deriveKeyFromPassphrase('correct-horse', salt);
      const key2 = await deriveKeyFromPassphrase('wrong-battery', salt);

      const blob = await encryptJson(key1, KEY_ID, { sensitive: 'data' });
      await expect(decryptJson(key2, blob)).rejects.toThrow();
    },
    20_000,
  );

  it(
    'different salt → different key (same passphrase, cross-decrypt fails)',
    async () => {
      const passphrase = 'same-password';
      const salt1 = randomSalt();
      const salt2 = randomSalt();

      const key1 = await deriveKeyFromPassphrase(passphrase, salt1);
      const key2 = await deriveKeyFromPassphrase(passphrase, salt2);

      const blob = await encryptJson(key1, KEY_ID, { x: 1 });
      await expect(decryptJson(key2, blob)).rejects.toThrow();
    },
    20_000,
  );

  it(
    'works with a Unicode passphrase',
    async () => {
      const salt = randomSalt();
      const pass = 'パスワード🔐ñoño';
      const key1 = await deriveKeyFromPassphrase(pass, salt);
      const key2 = await deriveKeyFromPassphrase(pass, salt);

      const blob = await encryptJson(key1, KEY_ID, 'unicode ok');
      expect(await decryptJson<string>(key2, blob)).toBe('unicode ok');
    },
    20_000,
  );

  it(
    'works with an empty passphrase (degenerate input)',
    async () => {
      const salt = randomSalt();
      const key1 = await deriveKeyFromPassphrase('', salt);
      const key2 = await deriveKeyFromPassphrase('', salt);

      const blob = await encryptJson(key1, KEY_ID, null);
      expect(await decryptJson(key2, blob)).toBeNull();
    },
    20_000,
  );
});

// ---------------------------------------------------------------------------
// setPassphrase / unlockWithPassphrase
// ---------------------------------------------------------------------------

describe('passphrase.setPassphrase + unlockWithPassphrase', () => {
  it(
    'unlockWithPassphrase returns true for the correct passphrase after setPassphrase',
    async () => {
      await setPassphrase('my-secure-pass');
      const ok = await unlockWithPassphrase('my-secure-pass');
      expect(ok).toBe(true);
    },
    30_000,
  );

  it(
    'unlockWithPassphrase returns false for a wrong passphrase',
    async () => {
      await setPassphrase('correct-pass');
      const ok = await unlockWithPassphrase('wrong-pass');
      expect(ok).toBe(false);
    },
    30_000,
  );

  it(
    'unlockWithPassphrase returns false for an empty string when the passphrase is non-empty',
    async () => {
      await setPassphrase('non-empty');
      const ok = await unlockWithPassphrase('');
      expect(ok).toBe(false);
    },
    30_000,
  );

  it(
    'unlockWithPassphrase returns false for a passphrase with an extra character appended',
    async () => {
      await setPassphrase('exactpass');
      const ok = await unlockWithPassphrase('exactpass!');
      expect(ok).toBe(false);
    },
    30_000,
  );

  it(
    'unlockWithPassphrase is case-sensitive',
    async () => {
      await setPassphrase('Password');
      const ok = await unlockWithPassphrase('password');
      expect(ok).toBe(false);
    },
    30_000,
  );

  it(
    'unlockWithPassphrase returns true again after correct passphrase (idempotent unlock)',
    async () => {
      await setPassphrase('repeat-me');
      expect(await unlockWithPassphrase('repeat-me')).toBe(true);
      expect(await unlockWithPassphrase('repeat-me')).toBe(true);
    },
    40_000,
  );
});
