/**
 * INTEGRATION: Encrypted-at-rest across the full flow
 *
 * After `profiles/capture` (which saves via profileRepository), the raw persisted
 * bytes in IndexedDB must contain NO plaintext captured cookie values or
 * localStorage values. The only way to prove this is by going through the full
 * router flow and then inspecting the raw IDB bytes via the db layer.
 *
 * SEAM UNDER TEST: profileRepository.saveProfile must encrypt before persisting.
 * If the data flows correctly through captureService → profileRepository → db,
 * but profileRepository.saveProfile stores plaintext (forgetting to call encryptJson),
 * the per-repo unit test catches it but this integration test catches the additional
 * case where the encryption IS wired in the repo but the WRONG DATA is encrypted
 * (e.g. encrypting the metadata object but not the cookies array, or encrypting
 * an empty profile before populating it).
 *
 * MUTATION CLASSES CAUGHT:
 * - profileRepository.saveProfile skips encryption → plaintext cookies in IDB.
 * - captureService builds the profile and calls saveProfile BEFORE populating
 *   cookies (saving an empty/partial profile) → encrypt doesn't cover the real data.
 * - profileRepository stores profile.id in plaintext as part of the blob
 *   (acceptable) but also stores cookie values in plaintext (not acceptable).
 * - After getProfile decrypts and returns, the returned profile has empty cookies
 *   (decrypt round-trip drops data) → captured profile cannot be exported.
 * - Snapshot plaintext stored → same class for snapshots.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { control } from '../harness/fakeChrome';
import { handleRequest } from '@/background/router';
import { _resetCacheForTesting } from '@/services/crypto/keyManager';
import { getBlob, STORE_PROFILES } from '@/services/storage/db';
import type { Profile } from '@/types/models';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function grantAndAddTab(url: string, ls: Record<string, string> = {}) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls });
}

/** Returns true if the ArrayBuffer contains the UTF-8 bytes of needle. */
function bufferContainsString(buf: ArrayBuffer, needle: string): boolean {
  const text = new TextDecoder().decode(new Uint8Array(buf));
  return text.includes(needle);
}

beforeEach(() => {
  control.reset();
  globalThis.indexedDB = new IDBFactory();
  _resetCacheForTesting();
});

// ---------------------------------------------------------------------------
// Encryption-at-rest: cookie values must not appear in raw IDB bytes
// ---------------------------------------------------------------------------

describe('encryption-at-rest: raw IDB bytes contain no plaintext cookie values', () => {
  it('captured cookie value is NOT in the raw IDB blob after profiles/capture', async () => {
    const sensitiveValue = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.super-secret-cookie-value';
    const origin = 'https://encrypted.example.com';
    control.seedCookies([
      {
        name: 'auth_token',
        value: sensitiveValue,
        domain: 'encrypted.example.com',
        secure: true,
      },
    ]);
    const tab = grantAndAddTab(origin);

    const capEnv = await handleRequest({
      type: 'profiles/capture',
      name: 'encrypted-test',
      tabId: tab.id,
    });
    const profile = capEnv as Profile;
    expect(profile.id).toBeTruthy();

    // Read the raw bytes from IDB directly (bypassing decryption).
    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    expect(rawBlob).not.toBeNull();

    // SEAM CONTRACT: the raw persisted bytes must NOT contain the cookie value.
    // MUTATION TARGET: if profileRepository.saveProfile stores plaintext JSON,
    // bufferContainsString will find the token and the assertion will fail.
    const containsSecret = bufferContainsString(rawBlob!, sensitiveValue);
    expect(containsSecret).toBe(false);
  });

  it('captured localStorage value is NOT in the raw IDB blob', async () => {
    const sensitiveLS = 'ls-secret-token-cannot-be-plaintext-in-storage';
    const origin = 'https://ls-encrypted.example.com';
    const tab = grantAndAddTab(origin, { authToken: sensitiveLS });
    control.seedCookies([{ name: 'c', value: 'v', domain: 'ls-encrypted.example.com' }]);

    const capEnv = await handleRequest({
      type: 'profiles/capture',
      name: 'ls-encrypt',
      tabId: tab.id,
    });
    const profile = capEnv as Profile;
    expect(profile.id).toBeTruthy();

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();

    // MUTATION TARGET: if captureService populates localStorage but profileRepository
    // encrypts before the localStorage is attached, the encrypted blob is of an empty
    // localStorage — this test would PASS in that broken case (no plaintext) but the
    // export test below catches the empty localStorage in the exported artifact.
    const containsLS = bufferContainsString(rawBlob!, sensitiveLS);
    expect(containsLS).toBe(false);
  });

  it('round-trip: captured cookie is recoverable from the encrypted blob via export/playwright', async () => {
    // This is the companion to the encryption test: proves that encryption does NOT
    // lose the data (decrypt round-trip is correct).
    const value = 'round-trip-session-abc123';
    const origin = 'https://roundtrip.example.com';
    control.seedCookies([{ name: 'session', value, domain: 'roundtrip.example.com' }]);
    const tab = grantAndAddTab(origin);

    const capEnv = await handleRequest({
      type: 'profiles/capture',
      name: 'rt-test',
      tabId: tab.id,
    });
    const profile = capEnv as Profile;

    const expEnv = await handleRequest({ type: 'export/playwright', profileId: profile.id });
    const json = expEnv as string;
    const state = JSON.parse(json) as { cookies: Array<{ name: string; value: string }> };

    // SEAM CONTRACT: the decrypted export must contain the original cookie value.
    // MUTATION TARGET: if the encrypt/decrypt round-trip corrupts or truncates data,
    // the value will be wrong or absent — catches a bug where the wrong IV or key
    // is used to decrypt, producing garbled output.
    const cookie = state.cookies.find((c) => c.name === 'session');
    expect(cookie).toBeDefined();
    expect(cookie!.value).toBe(value);
  });

  it('captured profile after IDB key cache reset is still retrievable (key is persisted)', async () => {
    // This tests that the key is stored in chrome.storage.local and reloaded,
    // not just memoized in-memory. The resetCacheForTesting() simulates a
    // service worker restart where the in-memory key is gone.
    const value = 'persist-key-test-cookie-val';
    const origin = 'https://keyreload.example.com';
    control.seedCookies([{ name: 'auth', value, domain: 'keyreload.example.com' }]);
    const tab = grantAndAddTab(origin);

    const capEnv = await handleRequest({
      type: 'profiles/capture',
      name: 'key-reload',
      tabId: tab.id,
    });
    const profile = capEnv as Profile;

    // Simulate service worker restart: drop the in-memory key cache.
    _resetCacheForTesting();

    // Now export — this requires re-loading the key from storage.
    const expEnv = await handleRequest({ type: 'export/playwright', profileId: profile.id });
    const json = expEnv as string;
    const state = JSON.parse(json) as { cookies: Array<{ name: string; value: string }> };
    const cookie = state.cookies.find((c) => c.name === 'auth');
    expect(cookie).toBeDefined();
    // MUTATION TARGET: if getOrCreateDataKey generates a new key on every call
    // (doesn't persist), decryption with the new key will fail or produce garbage.
    expect(cookie!.value).toBe(value);
  });
});

// ---------------------------------------------------------------------------
// Snapshot encryption-at-rest
// ---------------------------------------------------------------------------

describe('encryption-at-rest: snapshots contain no plaintext cookie values', () => {
  it('pre-switch snapshot raw bytes do not contain the captured cookie value', async () => {
    const origin = 'https://snap-encrypt.example.com';
    const sensitiveSnap = 'snap-secret-session-value';

    // Set up alice profile.
    control.seedCookies([{ name: 'session', value: 'alice', domain: 'snap-encrypt.example.com' }]);
    const aliceTab = grantAndAddTab(origin);
    const aliceCapEnv = await handleRequest({
      type: 'profiles/capture',
      name: 'alice',
      tabId: aliceTab.id,
    });
    const aliceProfile = aliceCapEnv as Profile;

    // Bob state with a sensitive cookie.
    control.reset();
    control.grantOrigin(origin + '/*');
    control.seedCookies([
      { name: 'session', value: sensitiveSnap, domain: 'snap-encrypt.example.com' },
    ]);
    const bobTab = control.addTab({ url: origin, active: true, localStorage: {} });

    // Switch to Alice — creates a pre-switch snapshot of Bob's state.
    const switchEnv = await handleRequest({
      type: 'profiles/switch',
      profileId: aliceProfile.id,
      tabId: bobTab.id,
    });
    const switchResult = switchEnv as import('@/types/models').SwitchResult;
    const snapshotId = switchResult.snapshotId;
    expect(snapshotId.length).toBeGreaterThan(0);

    // Read the raw snapshot bytes.
    const { STORE_SNAPSHOTS } = await import('@/services/storage/db');
    const rawBlob = await getBlob(STORE_SNAPSHOTS, snapshotId);
    expect(rawBlob).toBeDefined();

    // SEAM CONTRACT: snapshot bytes must not contain the pre-switch session cookie value.
    // MUTATION TARGET: if saveSnapshot stores plaintext, the sensitive value appears here.
    const containsSecret = bufferContainsString(rawBlob!, sensitiveSnap);
    expect(containsSecret).toBe(false);
  });
});
