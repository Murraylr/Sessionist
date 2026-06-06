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
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { getOrCreateDataKey, isPassphraseSet, isUnlocked } from '@/services/crypto/keyManager';
import { encryptJson, decryptJson } from '@/services/crypto/encryption';

// ---------------------------------------------------------------------------
// Note on state: chrome.storage is reset and IndexedDB is reset by setup.ts
// beforeEach, so each test starts with a clean key store.
// ---------------------------------------------------------------------------

describe('keyManager.getOrCreateDataKey', () => {
  it('returns a CryptoKey', async () => {
    const key = await getOrCreateDataKey();
    expect(key).toBeDefined();
    // CryptoKey is a native platform type; check duck-typed properties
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

  it('key supports encrypt and decrypt usages', async () => {
    const key = await getOrCreateDataKey();
    expect(key.usages).toContain('encrypt');
    expect(key.usages).toContain('decrypt');
  });

  it('is AES-256 (256-bit key length)', async () => {
    const key = await getOrCreateDataKey();
    // AesKeyAlgorithm exposes `length`
    expect((key.algorithm as AesKeyAlgorithm).length).toBe(256);
  });

  it('second call returns the same key (can decrypt blob encrypted with first call key)', async () => {
    const key1 = await getOrCreateDataKey();
    const payload = { secret: 'round-trip-check', id: 'profile-42' };
    const blob = await encryptJson(key1, 'test-key', payload);

    // Second call should retrieve the persisted key, not generate a new one
    const key2 = await getOrCreateDataKey();
    const decrypted = await decryptJson<typeof payload>(key2, blob);

    expect(decrypted).toEqual(payload);
  });

  it('second call returns the same key identity (cross-call decryption succeeds for multiple payloads)', async () => {
    const key1 = await getOrCreateDataKey();
    const blob1 = await encryptJson(key1, 'k', { a: 1 });
    const blob2 = await encryptJson(key1, 'k', { b: 2 });

    const key2 = await getOrCreateDataKey();
    expect(await decryptJson(key2, blob1)).toEqual({ a: 1 });
    expect(await decryptJson(key2, blob2)).toEqual({ b: 2 });
  });

  it('generates the key (first call) even when called concurrently', async () => {
    // Both calls should resolve to a key that decrypts the same blob
    const [key1, key2] = await Promise.all([getOrCreateDataKey(), getOrCreateDataKey()]);
    const blob = await encryptJson(key1, 'k', { concurrent: true });
    // key2 must be compatible (same underlying key material)
    await expect(decryptJson(key2, blob)).resolves.toEqual({ concurrent: true });
  });
});

describe('keyManager.isPassphraseSet', () => {
  it('returns false when no passphrase has been configured', async () => {
    const result = await isPassphraseSet();
    expect(result).toBe(false);
  });
});

describe('keyManager.isUnlocked', () => {
  it('returns false initially (vault not yet unlocked in this session)', () => {
    // isUnlocked is synchronous — it reflects in-memory session state
    const result = isUnlocked();
    expect(result).toBe(false);
  });
});
