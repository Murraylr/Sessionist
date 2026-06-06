/**
 * Tests for src/services/storage/profileRepository.ts (§13.4, §13.5, CONTRACTS §11).
 *
 * Contract (CONTRACTS.md §11):
 *  - saveProfile then getProfile round-trips a Profile.
 *  - The PERSISTED bytes contain NO plaintext cookie/localStorage values
 *    (encrypted at rest — inspected via the db layer).
 *  - sizeBytes tracked; estimateSizeBytes increases with payload.
 *  - listProfiles / deleteProfile.
 *  - Snapshots: saveSnapshot / getSnapshot / listSnapshots encrypt-at-rest.
 *
 * MUTATION CLASSES KILLED:
 *  - No encryption (plaintext stored) → bufferContainsString rejects plaintext.
 *  - Encryption but cookie value in clear → cookie value in plaintext rejected.
 *  - Encryption but localStorage value in clear → localStorage value rejected.
 *  - Profile name leaks (whole blob plaintext) → name not in raw bytes.
 *  - sizeBytes never updated → sizeBytes > 0 checked on getProfile.
 *  - estimateSizeBytes always 0 → checked > 0 for any profile.
 *  - estimateSizeBytes not monotonic → larger payload → larger estimate.
 *  - listProfiles returns raw blobs not Profiles → property checks.
 *  - deleteProfile throws on missing id → no-op test.
 *  - deleteProfile deletes sibling profile → sibling still present.
 *  - getProfile returns stale after update → overwrite + read test.
 *  - Snapshot plaintext stored → raw bytes checked for secret values.
 *  - getSnapshot returns undefined for missing → strict undefined check.
 *  - listSnapshots returns wrong type → property checks.
 *  - Profile id is stored as IndexedDB key → listKeys check.
 *  - Corrupt/garbage blob returns undefined → not throws.
 *
 * MISSING SEAM (documented, not tested):
 *  - quota-warning hook: saveProfile has no observable side-effect at quota
 *    boundary (no throw, no callback, no exported threshold constant).
 *    A hook would need to be added to profileRepository's public API.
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
import { getBlob, putBlob, listKeys, STORE_PROFILES, STORE_SNAPSHOTS } from '@/services/storage/db';
import { makeProfile, makeSnapshot } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns true if the raw ArrayBuffer contains the UTF-8 bytes of needle as a substring. */
function bufferContainsString(buf: ArrayBuffer, needle: string): boolean {
  const text = new TextDecoder().decode(new Uint8Array(buf));
  return text.includes(needle);
}

// Reset keyManager cache before each test so storage is the source of truth.
beforeEach(() => {
  _resetCacheForTesting();
});

// ---------------------------------------------------------------------------
// listProfiles — empty state
// ---------------------------------------------------------------------------

describe('profileRepository.listProfiles', () => {
  it('returns an empty array when no profiles have been saved', async () => {
    expect(await listProfiles()).toEqual([]);
  });

  it('returns an Array (not a Set or iterator)', async () => {
    const list = await listProfiles();
    expect(Array.isArray(list)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// saveProfile / getProfile — round-trip
// MUTATION-KILL: fields dropped; fields misidentified; sizeBytes not tracked.
// ---------------------------------------------------------------------------

describe('profileRepository.saveProfile / getProfile', () => {
  it('round-trips a profile (getProfile returns the same shape)', async () => {
    const profile = makeProfile({ name: 'test-profile' });
    await saveProfile(profile);

    const out = await getProfile(profile.id);
    expect(out).toBeDefined();
    expect(out!.id).toBe(profile.id);
    expect(out!.name).toBe(profile.name);
    expect(out!.origin).toBe(profile.origin);
  });

  it('round-trips all standard Profile fields faithfully', async () => {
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

    expect(out!.cookies).toEqual(profile.cookies);
    expect(out!.localStorage).toEqual(profile.localStorage);
    expect(out!.sessionStorage).toEqual(profile.sessionStorage);
    expect(out!.tags).toEqual(profile.tags);
    expect(out!.environment).toBe(profile.environment);
    expect(out!.domainScope).toEqual(profile.domainScope);
    expect(out!.createdAt).toBe(profile.createdAt);
    expect(out!.updatedAt).toBe(profile.updatedAt);
  });

  it('round-trips a profile with empty cookie array', async () => {
    const profile = makeProfile({ cookies: [] });
    await saveProfile(profile);
    const out = await getProfile(profile.id);
    expect(out!.cookies).toEqual([]);
  });

  it('round-trips a profile with empty localStorage', async () => {
    const profile = makeProfile({ localStorage: {} });
    await saveProfile(profile);
    const out = await getProfile(profile.id);
    expect(out!.localStorage).toEqual({});
  });

  it('round-trips a profile with many cookies (50)', async () => {
    const cookies = Array.from({ length: 50 }, (_, i) => ({
      name: `c_${i}`,
      value: `v_${'x'.repeat(80)}`,
      domain: 'example.com',
      path: '/',
      secure: true,
      httpOnly: false,
      sameSite: 'lax' as const,
    }));
    const profile = makeProfile({ cookies });
    await saveProfile(profile);
    const out = await getProfile(profile.id);
    expect(out!.cookies).toEqual(cookies);
  });

  it('returns undefined for a profile id that was never saved', async () => {
    const out = await getProfile('nonexistent-id');
    expect(out).toBeUndefined();
  });

  it('returns strictly undefined (not null) for missing profile', async () => {
    const out = await getProfile('definitely-missing');
    // Strict undefined — callers rely on `=== undefined`
    expect(out === undefined).toBe(true);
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

  it('overwrite: second save with same id returns the updated data', async () => {
    const profile = makeProfile({ name: 'original' });
    await saveProfile(profile);

    const updated = { ...profile, name: 'updated', updatedAt: '2026-06-01T00:00:00.000Z' };
    await saveProfile(updated);

    const out = await getProfile(profile.id);
    expect(out!.name).toBe('updated');
    expect(out!.updatedAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('overwrite does not return stale data (old name gone)', async () => {
    const profile = makeProfile({ name: 'stale' });
    await saveProfile(profile);
    await saveProfile({ ...profile, name: 'fresh' });
    const out = await getProfile(profile.id);
    expect(out!.name).toBe('fresh');
    expect(out!.name).not.toBe('stale');
  });

  it('sizeBytes on the retrieved profile is a positive number', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    const out = await getProfile(profile.id);
    expect(out!.sizeBytes).toBeGreaterThan(0);
  });

  it('sizeBytes is a finite number (not NaN, not Infinity)', async () => {
    await saveProfile(makeProfile());
    const out = await getProfile(makeProfile().id);
    // Use a freshly saved profile to check
    const p = makeProfile();
    await saveProfile(p);
    const retrieved = await getProfile(p.id);
    expect(Number.isFinite(retrieved!.sizeBytes)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Encrypted at rest — the raw IndexedDB bytes must not contain plaintext.
  // MUTATION-KILL: saveProfile stores plain JSON; partial encryption (outer wrapper plaintext).
  // -------------------------------------------------------------------------

  it('[ENCRYPT AT REST] raw bytes do NOT contain the plaintext cookie value', async () => {
    const sensitiveValue = 'super-secret-session-token-xyz-' + Math.random().toString(36);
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

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, sensitiveValue)).toBe(false);
  });

  it('[ENCRYPT AT REST] raw bytes do NOT contain the plaintext localStorage value', async () => {
    const sensitiveToken = 'bearer-eyJhbGciOiJFZERTQSJ9-secret-' + Math.random().toString(36);
    const profile = makeProfile({
      localStorage: { authToken: sensitiveToken, userId: '42' },
    });

    await saveProfile(profile);

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, sensitiveToken)).toBe(false);
  });

  it('[ENCRYPT AT REST] raw bytes do NOT contain the profile name (whole blob is ciphertext)', async () => {
    const uniqueName = 'DO-NOT-STORE-PLAINTEXT-' + Math.random().toString(36);
    const profile = makeProfile({ name: uniqueName });

    await saveProfile(profile);

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, uniqueName)).toBe(false);
  });

  it('[ENCRYPT AT REST] raw bytes do NOT contain the sessionStorage value', async () => {
    const secretSession = 'session-tab-secret-' + Math.random().toString(36);
    const profile = makeProfile({ sessionStorage: { tabKey: secretSession } });

    await saveProfile(profile);

    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, secretSession)).toBe(false);
  });

  it('[ENCRYPT AT REST] raw blob is not parseable as a plain JSON profile', async () => {
    const profile = makeProfile({ name: 'not-plain' });
    await saveProfile(profile);
    const rawBlob = await getBlob(STORE_PROFILES, profile.id);
    const rawText = new TextDecoder().decode(rawBlob!);
    // If the raw text is valid JSON with a 'name' property at the top level,
    // the profile is not encrypted — it would be stored as plaintext.
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // Ciphertext that is not valid JSON → encryption is working
      parsed = null;
    }
    // Either it fails to parse OR it parses but doesn't have a top-level 'name' field
    // that matches. (Encrypted blobs serialize to JSON with v/alg/keyId/iv/ciphertext.)
    if (parsed != null && typeof parsed === 'object') {
      expect((parsed as Record<string, unknown>)['name']).not.toBe('not-plain');
    }
  });

  // -------------------------------------------------------------------------
  // Corrupt/garbage blob handling — should return undefined, not throw.
  // MUTATION-KILL: corrupt blob throws uncaught, crashing listProfiles.
  // -------------------------------------------------------------------------

  it('getProfile returns undefined (not throws) for a garbage-stored blob', async () => {
    // Write garbage bytes directly to the store (simulates corruption / migration error)
    const garbage = new TextEncoder().encode('not-valid-encrypted-data').buffer;
    const fakeId = 'corrupt-profile-id';
    await putBlob(STORE_PROFILES, fakeId, garbage);

    // Must not throw — must return undefined (or handle gracefully)
    const result = await getProfile(fakeId);
    expect(result).toBeUndefined();
  });

  it('listProfiles skips corrupt blobs (does not throw, returns valid profiles)', async () => {
    // Write one valid profile and one garbage blob
    const valid = makeProfile({ name: 'valid-profile' });
    await saveProfile(valid);

    const garbage = new TextEncoder().encode('corrupted!!!').buffer;
    await putBlob(STORE_PROFILES, 'garbage-id', garbage);

    // listProfiles must not throw and must return the valid profile
    const list = await listProfiles();
    const ids = list.map((p) => p.id);
    expect(ids).toContain(valid.id);
    // The corrupt blob should be silently skipped
    expect(ids).not.toContain('garbage-id');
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

  it('returns Profile objects (each has id, name, cookies, localStorage)', async () => {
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

  it('returns profiles as decrypted objects (name is readable, not ciphertext)', async () => {
    const profile = makeProfile({ name: 'readable-name' });
    await saveProfile(profile);
    const list = await listProfiles();
    const found = list.find((p) => p.id === profile.id);
    expect(found!.name).toBe('readable-name');
  });
});

// ---------------------------------------------------------------------------
// deleteProfile
// MUTATION-KILL: delete throws on missing; deletes sibling; does not remove from IDB.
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

    const ids = (await listProfiles()).map((p) => p.id);
    expect(ids).not.toContain(p1.id);
    expect(ids).toContain(p2.id);
  });

  it('removes the raw blob from IndexedDB', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    await deleteProfile(profile.id);
    expect(await getBlob(STORE_PROFILES, profile.id)).toBeUndefined();
  });

  it('is a no-op for an id that does not exist (does not throw)', async () => {
    await expect(deleteProfile('not-a-real-id')).resolves.toBeUndefined();
  });

  it('no-op delete returns undefined (not null or void)', async () => {
    const result = await deleteProfile('phantom-id');
    expect(result).toBeUndefined();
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

  it('deleting same id twice is safe (no-op on second call)', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    await deleteProfile(profile.id);
    await expect(deleteProfile(profile.id)).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// estimateSizeBytes
// MUTATION-KILL: always returns 0; returns NaN; not monotonic with payload.
// ---------------------------------------------------------------------------

describe('profileRepository.estimateSizeBytes', () => {
  it('returns a positive number for any non-trivial profile', () => {
    expect(estimateSizeBytes(makeProfile())).toBeGreaterThan(0);
  });

  it('returns a finite number (not NaN, not Infinity)', () => {
    const size = estimateSizeBytes(makeProfile());
    expect(Number.isFinite(size)).toBe(true);
    expect(Number.isNaN(size)).toBe(false);
  });

  it('returns a number type (not string, not object)', () => {
    expect(typeof estimateSizeBytes(makeProfile())).toBe('number');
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

  it('increases when there are more cookies', () => {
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

  it('grows approximately linearly: 100x more localStorage data → at least 50x larger estimate', () => {
    const base = makeProfile({ localStorage: { k: 'v'.repeat(1000) } });
    const hundredX = makeProfile({
      localStorage: Object.fromEntries(
        Array.from({ length: 100 }, (_, i) => [`k${i}`, 'v'.repeat(1000)]),
      ),
    });
    expect(estimateSizeBytes(hundredX)).toBeGreaterThan(estimateSizeBytes(base) * 50);
  });

  it('a profile with empty localStorage is smaller than one with large localStorage', () => {
    const empty = makeProfile({ localStorage: {} });
    const heavy = makeProfile({ localStorage: { bigKey: 'x'.repeat(10_000) } });
    expect(estimateSizeBytes(heavy)).toBeGreaterThan(estimateSizeBytes(empty));
  });

  // NOTE: quota-warning seam is missing — saveProfile has no exported hook or
  // threshold constant for this boundary. Documented here, not tested.
});

// ---------------------------------------------------------------------------
// Snapshots: saveSnapshot / getSnapshot / listSnapshots
// MUTATION-KILL: snapshot plaintext; getSnapshot missing id returns null not undefined.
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

  it('returns undefined (not null) for a snapshot id that was never saved', async () => {
    const out = await getSnapshot('not-a-real-snap');
    expect(out).toBeUndefined();
    expect(out === undefined).toBe(true);
  });

  it('can save and retrieve multiple snapshots independently', async () => {
    const s1 = makeSnapshot({ reason: 'pre-switch' });
    const s2 = makeSnapshot({ reason: 'pre-clear' });

    await saveSnapshot(s1);
    await saveSnapshot(s2);

    expect((await getSnapshot(s1.id))!.reason).toBe('pre-switch');
    expect((await getSnapshot(s2.id))!.reason).toBe('pre-clear');
  });

  // -------------------------------------------------------------------------
  // Encrypt at rest for snapshots
  // MUTATION-KILL: snapshot plaintext stored; cookie values visible in raw bytes.
  // -------------------------------------------------------------------------

  it('[ENCRYPT AT REST] snapshot raw bytes do NOT contain plaintext cookie values', async () => {
    const secretVal = 'snapshot-secret-cookie-value-' + Math.random().toString(36);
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

  it('[ENCRYPT AT REST] snapshot raw bytes do NOT contain plaintext localStorage value', async () => {
    const secretValue = 'ls-secret-before-switch-' + Math.random().toString(36);
    const snap = makeSnapshot({ localStorage: { authState: secretValue } });

    await saveSnapshot(snap);

    const rawBlob = await getBlob(STORE_SNAPSHOTS, snap.id);
    expect(rawBlob).toBeDefined();
    expect(bufferContainsString(rawBlob!, secretValue)).toBe(false);
  });

  it('getSnapshot returns undefined for corrupt stored blob (not throws)', async () => {
    const garbage = new TextEncoder().encode('not-encrypted-snapshot').buffer;
    const fakeId = 'corrupt-snap-id';
    await putBlob(STORE_SNAPSHOTS, fakeId, garbage);

    const result = await getSnapshot(fakeId);
    expect(result).toBeUndefined();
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

    const ids = (await listSnapshots()).map((s) => s.id).sort();
    expect(ids).toEqual([s1.id, s2.id].sort());
  });

  it('returned items are Snapshot objects (have id, origin, cookies, reason)', async () => {
    await saveSnapshot(makeSnapshot());
    const list = await listSnapshots();
    expect(list.length).toBeGreaterThan(0);
    for (const s of list) {
      expect(s).toHaveProperty('id');
      expect(s).toHaveProperty('origin');
      expect(s).toHaveProperty('cookies');
      expect(s).toHaveProperty('reason');
    }
  });

  it('listSnapshots skips corrupt blobs (returns only valid snapshots)', async () => {
    const valid = makeSnapshot({ reason: 'valid-snap' });
    await saveSnapshot(valid);

    const garbage = new TextEncoder().encode('garbage-snap').buffer;
    await putBlob(STORE_SNAPSHOTS, 'garbage-snap-id', garbage);

    const list = await listSnapshots();
    expect(list.map((s) => s.id)).toContain(valid.id);
    expect(list.map((s) => s.id)).not.toContain('garbage-snap-id');
  });
});

// ---------------------------------------------------------------------------
// IndexedDB key presence (structural checks)
// MUTATION-KILL: profile stored under wrong key; snapshot stored under wrong key;
//               profile key absent after delete.
// ---------------------------------------------------------------------------

describe('profileRepository: IndexedDB key presence', () => {
  it('profile is stored in IndexedDB under profile.id as the key', async () => {
    const profile = makeProfile();
    await saveProfile(profile);
    const keys = await listKeys(STORE_PROFILES);
    expect(keys).toContain(profile.id);
  });

  it('snapshot is stored in IndexedDB under snapshot.id as the key', async () => {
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

  it('profiles and snapshots do not share the same IndexedDB store', async () => {
    const profile = makeProfile();
    const snap = makeSnapshot();
    await saveProfile(profile);
    await saveSnapshot(snap);

    const profKeys = await listKeys(STORE_PROFILES);
    const snapKeys = await listKeys(STORE_SNAPSHOTS);

    expect(profKeys).toContain(profile.id);
    expect(profKeys).not.toContain(snap.id);

    expect(snapKeys).toContain(snap.id);
    expect(snapKeys).not.toContain(profile.id);
  });
});
