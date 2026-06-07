/**
 * Tests for src/services/crypto/keyManager.ts (§13.5, CONTRACTS §6).
 *
 * Contract (CONTRACTS.md §6):
 *  - getOrCreateDataKey() returns a non-extractable AES-GCM CryptoKey
 *    (key.extractable === false, key.algorithm.name === 'AES-GCM').
 *  - First call generates + persists; second call returns the same key
 *    (encrypt with key from first call / decrypt with key from second call works).
 *  - isPassphraseSet() returns false initially (no passphrase configured).
 *  - isUnlocked() returns false initially (vault not yet unlocked).
 *
 * MUTATION CLASSES KILLED:
 *  - Memory-only key (never persisted) → persistence test clears cache between calls.
 *  - extractable=true key returned → extractable === false checked.
 *  - AES-128 instead of AES-256 → key length === 256 checked.
 *  - Wrong usages (e.g. only encrypt) → both encrypt and decrypt in key.usages.
 *  - isPassphraseSet always false → checked before and after setPassphrase.
 *  - isUnlocked always false → checked after getOrCreateDataKey + after reset.
 *  - Concurrent calls generating two different keys → concurrent Promise.all test.
 *  - Non-string isUnlocked return → strict === false / true checks.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  getOrCreateDataKey,
  isPassphraseSet,
  isUnlocked,
  _resetCacheForTesting,
} from '@/services/crypto/keyManager';
import { encryptJson, decryptJson } from '@/services/crypto/encryption';
import { setPassphrase, unlockWithPassphrase } from '@/services/crypto/passphrase';

// ---------------------------------------------------------------------------
// Note on state: chrome.storage is reset and IndexedDB is reset by setup.ts
// beforeEach, so each test starts with a clean key store.
// Each test also explicitly resets the module cache where relevant.
// ---------------------------------------------------------------------------

describe('keyManager.getOrCreateDataKey', () => {
  beforeEach(() => {
    // Ensure each test starts with a clean module-level cache so chrome.storage
    // is the sole source of truth.
    _resetCacheForTesting();
  });

  // -------------------------------------------------------------------------
  // Shape and properties of the returned CryptoKey
  // -------------------------------------------------------------------------

  it('returns a CryptoKey (object, not null)', async () => {
    const key = await getOrCreateDataKey();
    expect(key).toBeDefined();
    expect(typeof key).toBe('object');
    expect(key).not.toBeNull();
  });

  it('returns a non-extractable key (key.extractable === false)', async () => {
    const key = await getOrCreateDataKey();
    expect(key.extractable).toBe(false);
  });

  it('returns an AES-GCM key (key.algorithm.name === "AES-GCM")', async () => {
    const key = await getOrCreateDataKey();
    expect(key.algorithm.name).toBe('AES-GCM');
  });

  it('returns an AES-256 key (256-bit, not 128-bit)', async () => {
    const key = await getOrCreateDataKey();
    expect((key.algorithm as AesKeyAlgorithm).length).toBe(256);
  });

  it('key.usages includes both "encrypt" and "decrypt"', async () => {
    const key = await getOrCreateDataKey();
    expect(key.usages).toContain('encrypt');
    expect(key.usages).toContain('decrypt');
  });

  it('the returned key can actually encrypt and decrypt a payload', async () => {
    const key = await getOrCreateDataKey();
    const value = { test: 'payload' };
    const blob = await encryptJson(key, 'k', value);
    expect(await decryptJson(key, blob)).toEqual(value);
  });

  // -------------------------------------------------------------------------
  // Persistence: second call must reload from storage, not return a new key.
  // MUTATION-KILL: memory-only implementation (generates new key on every first call).
  // -------------------------------------------------------------------------

  it('second call (after cache reset) returns the same key (persistence proven)', async () => {
    const key1 = await getOrCreateDataKey();
    const payload = { secret: 'round-trip-check', id: 'profile-42' };
    const blob = await encryptJson(key1, 'test-key', payload);

    // Clear the in-memory cache — next call MUST reload from storage.
    // A memory-only impl generates a NEW key → decryption fails → test fails.
    _resetCacheForTesting();

    const key2 = await getOrCreateDataKey();
    const decrypted = await decryptJson<typeof payload>(key2, blob);
    expect(decrypted).toEqual(payload);
  });

  it('persisted key survives cache reset for multiple blobs', async () => {
    const key1 = await getOrCreateDataKey();
    const blob1 = await encryptJson(key1, 'k', { a: 1 });
    const blob2 = await encryptJson(key1, 'k', { b: 2 });

    _resetCacheForTesting();

    const key2 = await getOrCreateDataKey();
    expect(await decryptJson(key2, blob1)).toEqual({ a: 1 });
    expect(await decryptJson(key2, blob2)).toEqual({ b: 2 });
  });

  it('persisted key is still non-extractable after reload from storage', async () => {
    await getOrCreateDataKey();
    _resetCacheForTesting();
    const key2 = await getOrCreateDataKey();
    expect(key2.extractable).toBe(false);
  });

  it('persisted key is still AES-256 after reload from storage', async () => {
    await getOrCreateDataKey();
    _resetCacheForTesting();
    const key2 = await getOrCreateDataKey();
    expect((key2.algorithm as AesKeyAlgorithm).length).toBe(256);
  });

  it('second call without cache reset returns cached key (same crypto operations work)', async () => {
    const key1 = await getOrCreateDataKey();
    const blob = await encryptJson(key1, 'k', { cached: true });
    // No reset — should use cache
    const key2 = await getOrCreateDataKey();
    expect(await decryptJson(key2, blob)).toEqual({ cached: true });
  });

  // -------------------------------------------------------------------------
  // Concurrent calls — both must resolve to the same key.
  // MUTATION-KILL: race condition generates two different keys (second call
  // hits storage before first call persists, generating a brand-new key).
  // -------------------------------------------------------------------------

  it('concurrent first calls produce compatible keys (both resolve to same material)', async () => {
    // Both calls racing from a cold cache must settle on the same key.
    const [key1, key2] = await Promise.all([getOrCreateDataKey(), getOrCreateDataKey()]);
    const blob = await encryptJson(key1, 'k', { concurrent: true });
    await expect(decryptJson(key2, blob)).resolves.toEqual({ concurrent: true });
  });

  it('concurrent calls all return a non-extractable AES-GCM-256 key', async () => {
    const keys = await Promise.all([
      getOrCreateDataKey(),
      getOrCreateDataKey(),
      getOrCreateDataKey(),
    ]);
    for (const k of keys) {
      expect(k.extractable).toBe(false);
      expect(k.algorithm.name).toBe('AES-GCM');
      expect((k.algorithm as AesKeyAlgorithm).length).toBe(256);
    }
  });
});

// ---------------------------------------------------------------------------
// isPassphraseSet
// ---------------------------------------------------------------------------

describe('keyManager.isPassphraseSet', () => {
  it('returns false when no passphrase has been configured', async () => {
    expect(await isPassphraseSet()).toBe(false);
  });

  it('return type is strictly boolean false (not falsy 0 / undefined)', async () => {
    const result = await isPassphraseSet();
    expect(result).toBe(false);
    expect(typeof result).toBe('boolean');
  });

  it('returns true after setPassphrase() has been called', async () => {
    expect(await isPassphraseSet()).toBe(false);
    await setPassphrase('test-passphrase-123');
    expect(await isPassphraseSet()).toBe(true);
  }, 35_000);

  it('return type is strictly boolean true after setPassphrase', async () => {
    await setPassphrase('pass');
    const result = await isPassphraseSet();
    expect(typeof result).toBe('boolean');
    expect(result).toBe(true);
  }, 20_000);

  it('persists across chrome.storage calls (not just in-memory)', async () => {
    await setPassphrase('persisted-pass');
    // Re-read from storage (isPassphraseSet hits chrome.storage each call)
    expect(await isPassphraseSet()).toBe(true);
    expect(await isPassphraseSet()).toBe(true);
  }, 20_000);
});

// ---------------------------------------------------------------------------
// isUnlocked
// ---------------------------------------------------------------------------

describe('keyManager.isUnlocked', () => {
  beforeEach(() => {
    _resetCacheForTesting();
  });

  it('returns false initially (vault not yet unlocked in this session)', () => {
    expect(isUnlocked()).toBe(false);
  });

  it('return type is strictly boolean (not truthy/falsy)', () => {
    const result = isUnlocked();
    expect(typeof result).toBe('boolean');
    expect(result).toBe(false);
  });

  it('returns true after getOrCreateDataKey() has been called', async () => {
    expect(isUnlocked()).toBe(false);
    await getOrCreateDataKey();
    expect(isUnlocked()).toBe(true);
  });

  it('returns false after _resetCacheForTesting() clears the cache', async () => {
    await getOrCreateDataKey();
    expect(isUnlocked()).toBe(true);

    _resetCacheForTesting();
    expect(isUnlocked()).toBe(false);
  });

  it('returns true again after re-loading key post-reset', async () => {
    await getOrCreateDataKey();
    _resetCacheForTesting();
    expect(isUnlocked()).toBe(false);

    await getOrCreateDataKey();
    expect(isUnlocked()).toBe(true);
  });

  it('isUnlocked reflects data-key cache, not passphrase cache', async () => {
    // Loading the data key sets keyManager cache → unlocked
    await getOrCreateDataKey();
    expect(isUnlocked()).toBe(true);

    // Resetting only keyManager cache → locked
    _resetCacheForTesting();
    expect(isUnlocked()).toBe(false);
  }, 5_000);

  it('is synchronous (no await needed)', () => {
    // isUnlocked() must be synchronous — it reads in-memory state only
    const result = isUnlocked();
    expect(result).toBe(false);
  });
});
