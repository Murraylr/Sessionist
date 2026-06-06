/**
 * Tests for src/services/storage/profileRepository.ts (§13.4, §13.5, CONTRACTS §11).
 *
 * Contract (CONTRACTS.md §11):
 *  - saveProfile then getProfile round-trips a Profile.
 *  - The PERSISTED bytes contain NO plaintext cookie/localStorage values
 *    (encrypted at rest — inspected via the db layer).
 *  - sizeBytes tracked; estimateSizeBytes increases with payload.
 *  - listProfiles / deleteProfile.
 *  - Snapshots: saveSnapshot / getSnapshot / listSnapshots.
 *
 * ADDED GAP — estimateSizeBytes quota note:
 *   The tests verify estimateSizeBytes grows linearly with payload size, and that
 *   it returns a positive finite number. There is NO quota-warning seam exposed
 *   by profileRepository (saveProfile does not throw or warn on large payloads).
 *   A missing seam is documented at the bottom of this file.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveProfile,
  getProfile,
  listProfiles,
  deleteProfile,
  saveSnapshot,
  getSnapshot,
  listSnapshots,
  estimateSizeBytes,
} from '@/services/storage/profileRepository';
import { _resetCacheForTesting } from '@/services/crypto/keyManager';
import { getBlob, listKeys, STORE_PROFILES, STORE_SNAPSHOTS } from '@/services/storage/db';
import { makeProfile, makeSnapshot } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Check whether a raw ArrayBuffer contains a given string as a UTF-8 subsequence. */
function bufferContainsString(buf: ArrayBuffer, needle: string): boolean {
  const bytes = new Uint8Array(buf);
  const text = new TextDecoder().decode(bytes);
  return text.includes(needle);
}

// Reset keyManager cache before each test so storage is the source of truth.
beforeEach(() => {
  _resetCacheForTesting();
});

// ---------------------------------------------------------------------------
// listProfiles (empty state)
// ---------------------------------------------------------------------------

describe('profileRepository.listProfiles', () => {
  it('returns an empty array when no profiles have been saved', async () => {
    const profiles = await listProfiles();
    expect(profiles).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// saveProfile / getProfile
// ---------------------------------------------------------------------------

describe('profileRepository.saveProfile / getProfile', () => {
  it('round-trips a profile (getProfile returns the same shape as saveProfile received)', async () => {
    const profile = makeProfile({ name: 'test-profile' });
    await saveProfile(profile);

    const retrieved = await getProfile(profile.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(profile.id);
    expect(retrieved!.name).toBe(profile.name);
    expect(retrieved!.origin).toBe(profile.origin);
  });

  it('round-trips all standard profile fields faithfully', async () => {
    const profile = makeProfile({
      name: 'admin / staging',
      environment: 'staging',
      tags: ['admin', 'qa'],
      origin: 'https://example.com',
      domainScope: ['https://example.com', 'https://api.example.com'],
      cookies: [
        {
          name: 'session',
          value: 'very-secret-session-token',
          domain: 'example.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
        },
      ],
      localStorage: { token: 'bearer-secret-value', user: 'admin' },
      sessionStorage: { tab_id: 'xyz' },
    });

    await saveProfile(profile);
    const out = await getProfile(profile.id);

    expect(out).toBeDefined();
    expect(out!.cookies).toEqual(profile.cookies);
    expect(out!.localStorage).toEqual(profile.localStorage);
    expect(out!.sessionStorage).toEqual(profile.sessionStorage);
    expect(out!.tags).toEqual(profile.tags);
    expect(out!.environment).toBe(profile.environment);
    expect(out!.domainScope).toEqual(profile.domainScope);
    expect(out!.createdAt).toBe(profile.createdAt);
    expect(out!.updatedAt).toBe(profile.updatedAt);
  });

  it('returns undefined for a profile id that was never saved', async () => {
    const out = await getProfile('nonexistent-id');
    expect(out).toBeUndefined();
  });

  it('can save and retrieve multiple profiles independently', async () => {
    const p1 = makeProfile({ name: 'profile-A' });
    const p2 = makeProfile({ name: 'profile-B' });

    await saveProfile(p1);
    await saveProfile(p2);

    const out1 = await getProfile(p1.id);
    const out2 = await getProfile(p2.id);

    expect(out1!.name).toBe('profile-A');
    expect(out2!.name).toBe('profile-B');
  });

  it('overwrites a profile when saved again with the same id', async () => {
    const profile = makeProfile({ name: 'original' });
    await saveProfile(profile);

    const updated = { ...profile, name: 'updated', updatedAt: '2026-06-01T00:00:00.000Z' };
    await saveProfile(updated);

    const out = await getProfile(profile.id);
    expect(out!.name).toBe('updated');
    expect(out!.updatedAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('sizeBytes on the retrieved profile is a positive number', async () => {
    const profile = makeProfile();
    await saveProfile(profile);

    const out = await getProfile(profile.id);
    expect(out!.sizeBytes).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // Encrypted at rest (CONTRACTS §11)
  // -------------------------------------------------------------------------

  it('persisted bytes in IndexedDB do NOT contain plaintext cookie values', async () => {
    const sensitiveValue = 'super-secret-session-token-xyz';
    const profile = makeProfile({
      cookies: [
        {
          name: 'session',
          value: sensitiveValue,
          domain: 'example.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
        },
      ],
    });

    await saveProfile(profile);

    // Inspect the raw bytes in IndexedDB via the db layer
    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();

    // The plaintext must NOT appear in the stored bytes
    expect(bufferContainsString(rawBlob!, sensitiveValue)).toBe(false);
  });

  it('persisted bytes do NOT contain plaintext localStorage values', async () => {
    const sensitiveToken = 'bearer-eyJhbGciOiJFZERTQSJ9-secret';
    const profile = makeProfile({
      localStorage: { authToken: sensitiveToken, userId: '42' },
    });

    await saveProfile(profile);

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, sensitiveToken)).toBe(false);
  });

  it('persisted bytes do NOT contain the profile name as plaintext (full blob is ciphertext)', async () => {
    // The profile name is not a secret, but if any plaintext leaks it would
    // mean the blob is not fully encrypted. A uniquely-identifiable name in
    // plaintext storage would mean cookie/localStorage values would also leak.
    const uniqueName = 'DO-NOT-STORE-PLAINTEXT-' + Math.random().toString(36);
    const profile = makeProfile({ name: uniqueName });

    await saveProfile(profile);

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    // If the entire blob is ciphertext, the name should not appear literally
    expect(bufferContainsString(rawBlob!, uniqueName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// listProfiles (populated)
// ---------------------------------------------------------------------------

describe('profileRepository.listProfiles (populated)', () => {
  it('returns all saved profiles', async () => {
    const p1 = makeProfile({ name: 'list-test-1' });
    const p2 = makeProfile({ name: 'list-test-2' });
    const p3 = makeProfile({ name: 'list-test-3' });

    await saveProfile(p1);
    await saveProfile(p2);
    await saveProfile(p3);

    const list = await listProfiles();
    const ids = list.map((p) => p.id).sort();
    expect(ids).toEqual([p1.id, p2.id, p3.id].sort());
  });

  it('returns Profile objects (not raw blobs)', async () => {
    const profile = makeProfile();
    await saveProfile(profile);

    const list = await listProfiles();
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) {
      expect(p).toHaveProperty('id');
      expect(p).toHaveProperty('name');
      expect(p).toHaveProperty('cookies');
      expect(p).toHaveProperty('localStorage');
    }
  });
});

// ---------------------------------------------------------------------------
// deleteProfile
// ---------------------------------------------------------------------------

describe('profileRepository.deleteProfile', () => {
  it('removes the profile so getProfile returns undefined', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    await deleteProfile(profile.id);

    expect(await getProfile(profile.id)).toBeUndefined();
  });

  it('removes the profile from listProfiles', async () => {
    const p1 = makeProfile();
    const p2 = makeProfile();

    await saveProfile(p1);
    await saveProfile(p2);
    await deleteProfile(p1.id);

    const list = await listProfiles();
    const ids = list.map((p) => p.id);
    expect(ids).not.toContain(p1.id);
    expect(ids).toContain(p2.id);
  });

  it('removes the blob from IndexedDB', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    await deleteProfile(profile.id);

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeUndefined();
  });

  it('is a no-op for an id that does not exist (does not throw)', async () => {
    await expect(deleteProfile('not-a-real-id')).resolves.toBeUndefined();
  });

  it('only deletes the specified profile (sibling profiles untouched)', async () => {
    const keep = makeProfile({ name: 'keep-me' });
    const gone = makeProfile({ name: 'gone' });

    await saveProfile(keep);
    await saveProfile(gone);
    await deleteProfile(gone.id);

    expect(await getProfile(keep.id)).toBeDefined();
    expect(await getProfile(gone.id)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// estimateSizeBytes — ADDED GAP: verify linear growth with payload.
// ---------------------------------------------------------------------------

describe('profileRepository.estimateSizeBytes', () => {
  it('returns a positive number for a non-empty profile', () => {
    const profile = makeProfile();
    expect(estimateSizeBytes(profile)).toBeGreaterThan(0);
  });

  it('increases when localStorage has more data', () => {
    const small = makeProfile({ localStorage: { k: 'v' } });
    const large = makeProfile({
      localStorage: Object.fromEntries(
        Array.from({ length: 50 }, (_, i) => [`key_${i}`, 'x'.repeat(200)]),
      ),
    });

    expect(estimateSizeBytes(large)).toBeGreaterThan(estimateSizeBytes(small));
  });

  it('increases when more cookies are present', () => {
    const few = makeProfile({
      cookies: [
        {
          name: 'a',
          value: 'b',
          domain: 'x.com',
          path: '/',
          secure: false,
          httpOnly: false,
          sameSite: 'lax',
        },
      ],
    });
    const many = makeProfile({
      cookies: Array.from({ length: 20 }, (_, i) => ({
        name: `cookie_${i}`,
        value: 'a'.repeat(100),
        domain: 'x.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax' as const,
      })),
    });

    expect(estimateSizeBytes(many)).toBeGreaterThan(estimateSizeBytes(few));
  });

  it('returns a number (not NaN, not Infinity)', () => {
    const size = estimateSizeBytes(makeProfile());
    expect(Number.isFinite(size)).toBe(true);
    expect(Number.isNaN(size)).toBe(false);
  });

  it('grows approximately linearly with payload size', () => {
    // A profile with 100x more localStorage data should be meaningfully larger.
    // Use a large base payload to make the ratio comparison reliable even with fixed overhead.
    const base = makeProfile({ localStorage: { k: 'v'.repeat(1000) } });
    const hundredX = makeProfile({
      localStorage: Object.fromEntries(
        Array.from({ length: 100 }, (_, i) => [`k${i}`, 'v'.repeat(1000)]),
      ),
    });
    // Should be at least 50x larger (allowing for fixed overhead at large scale)
    expect(estimateSizeBytes(hundredX)).toBeGreaterThan(estimateSizeBytes(base) * 50);
  });

  // NOTE: Missing seam — quota-warning path.
  // saveProfile does not expose a quota-warning seam (no callback, no thrown
  // QuotaWarning error, no observable side-effect when the profile is large).
  // A test for quota-warning behaviour would need an exported hook or a
  // size-threshold constant to be added to the public API of profileRepository.
  // Documented here rather than adding an unsatisfiable test.
});

// ---------------------------------------------------------------------------
// Snapshots: saveSnapshot / getSnapshot / listSnapshots
// ---------------------------------------------------------------------------

describe('profileRepository.saveSnapshot / getSnapshot', () => {
  it('round-trips a snapshot', async () => {
    const snap = makeSnapshot({ reason: 'pre-switch' });
    await saveSnapshot(snap);

    const out = await getSnapshot(snap.id);
    expect(out).toBeDefined();
    expect(out!.id).toBe(snap.id);
    expect(out!.origin).toBe(snap.origin);
    expect(out!.reason).toBe(snap.reason);
  });

  it('round-trips all snapshot fields', async () => {
    const snap = makeSnapshot({
      origin: 'https://app.example.com',
      domainScope: ['https://app.example.com'],
      cookies: [
        {
          name: 'pre_switch_cookie',
          value: 'pre-value',
          domain: 'app.example.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'strict',
        },
      ],
      localStorage: { before: 'state' },
      sessionStorage: { tab: 'data' },
      reason: 'pre-switch',
    });

    await saveSnapshot(snap);
    const out = await getSnapshot(snap.id);

    expect(out!.cookies).toEqual(snap.cookies);
    expect(out!.localStorage).toEqual(snap.localStorage);
    expect(out!.sessionStorage).toEqual(snap.sessionStorage);
    expect(out!.domainScope).toEqual(snap.domainScope);
  });

  it('returns undefined for a snapshot id that was never saved', async () => {
    expect(await getSnapshot('not-a-real-snap')).toBeUndefined();
  });

  it('can save and retrieve multiple snapshots', async () => {
    const s1 = makeSnapshot({ reason: 'pre-switch' });
    const s2 = makeSnapshot({ reason: 'pre-clear' });

    await saveSnapshot(s1);
    await saveSnapshot(s2);

    expect((await getSnapshot(s1.id))!.reason).toBe('pre-switch');
    expect((await getSnapshot(s2.id))!.reason).toBe('pre-clear');
  });

  // Encrypted at rest for snapshots
  it('persisted snapshot bytes do NOT contain plaintext cookie values', async () => {
    const secretVal = 'snapshot-secret-cookie-value-abc';
    const snap = makeSnapshot({
      cookies: [
        {
          name: 'snap_session',
          value: secretVal,
          domain: 'example.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
        },
      ],
    });

    await saveSnapshot(snap);

    const rawBlob = await getBlob(STORE_SNAPSHOTS, snap.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, secretVal)).toBe(false);
  });
});

describe('profileRepository.listSnapshots', () => {
  it('returns an empty array when no snapshots have been saved', async () => {
    expect(await listSnapshots()).toEqual([]);
  });

  it('returns all saved snapshots', async () => {
    const s1 = makeSnapshot();
    const s2 = makeSnapshot();

    await saveSnapshot(s1);
    await saveSnapshot(s2);

    const list = await listSnapshots();
    const ids = list.map((s) => s.id).sort();
    expect(ids).toEqual([s1.id, s2.id].sort());
  });

  it('returned items are Snapshot objects (not raw buffers)', async () => {
    const snap = makeSnapshot();
    await saveSnapshot(snap);

    const list = await listSnapshots();
    expect(list.length).toBeGreaterThan(0);
    for (const s of list) {
      expect(s).toHaveProperty('id');
      expect(s).toHaveProperty('origin');
      expect(s).toHaveProperty('cookies');
      expect(s).toHaveProperty('reason');
    }
  });
});

// ---------------------------------------------------------------------------
// IndexedDB key presence (structural check)
// ---------------------------------------------------------------------------

describe('profileRepository: IndexedDB key presence', () => {
  it('profile is stored in IndexedDB under its id as the key', async () => {
    const profile = makeProfile();
    await saveProfile(profile);

    const keys = await listKeys(STORE_PROFILES);
    expect(keys).toContain(profile.id);
  });

  it('snapshot is stored in IndexedDB under its id as the key', async () => {
    const snap = makeSnapshot();
    await saveSnapshot(snap);

    const keys = await listKeys(STORE_SNAPSHOTS);
    expect(keys).toContain(snap.id);
  });

  it('deleted profile key is absent from IndexedDB', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    await deleteProfile(profile.id);

    const keys = await listKeys(STORE_PROFILES);
    expect(keys).not.toContain(profile.id);
  });
});
