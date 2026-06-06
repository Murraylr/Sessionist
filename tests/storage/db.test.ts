/**
 * Tests for src/services/storage/db.ts (§13.4, CONTRACTS §11).
 *
 * Contract:
 *  - openDb() creates the object stores (profiles, snapshots, projects).
 *  - putBlob / getBlob round-trip an ArrayBuffer.
 *  - deleteBlob removes the entry.
 *  - listKeys lists all keys in a store.
 *  - Missing key → getBlob returns undefined.
 *
 * The global `indexedDB` is a fresh fake-indexeddb instance per test
 * (installed by tests/setup.ts beforeEach).
 *
 * MUTATION CLASSES KILLED:
 *  - Wrong DB_NAME or DB_VERSION constants → checked on returned IDBDatabase.
 *  - Missing store creation (any of the 3 stores) → objectStoreNames.contains check.
 *  - getBlob returns null instead of undefined → strict === undefined check.
 *  - deleteBlob throws on missing key → resolves.toBeUndefined() check.
 *  - putBlob overwrites wrong key → overwrite then read confirms 'new' not 'old'.
 *  - Cross-store isolation broken → same key in two stores returns two different values.
 *  - listKeys returns IDBValidKey[] not string[] → type check on each element.
 *  - listKeys includes deleted keys → after delete, key not in listKeys.
 *  - Binary/empty/large buffer round-trips → byte-for-byte comparison.
 *  - Concurrent puts to same store → all values stored correctly.
 */

import { describe, it, expect } from 'vitest';
import {
  openDb,
  getBlob,
  putBlob,
  deleteBlob,
  listKeys,
  DB_NAME,
  DB_VERSION,
  STORE_PROFILES,
  STORE_SNAPSHOTS,
  STORE_PROJECTS,
} from '@/services/storage/db';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBuffer(content: string): ArrayBuffer {
  return new TextEncoder().encode(content).buffer;
}

function bufferToString(buf: ArrayBuffer): string {
  return new TextDecoder().decode(buf);
}

function makeBinaryBuffer(bytes: number[]): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

// ---------------------------------------------------------------------------
// openDb — DB name, version, and store creation
// MUTATION-KILL: wrong DB_NAME constant; wrong DB_VERSION; missing store creation.
// ---------------------------------------------------------------------------

describe('db.openDb', () => {
  it('returns an IDBDatabase with the correct name', async () => {
    const db = await openDb();
    expect(db.name).toBe(DB_NAME);
    db.close();
  });

  it('returns an IDBDatabase with the correct version', async () => {
    const db = await openDb();
    expect(db.version).toBe(DB_VERSION);
    db.close();
  });

  it('DB_NAME is the string "sessionist"', () => {
    expect(DB_NAME).toBe('sessionist');
  });

  it('DB_VERSION is the number 1', () => {
    expect(DB_VERSION).toBe(1);
  });

  it('creates the profiles object store', async () => {
    const db = await openDb();
    expect(db.objectStoreNames.contains(STORE_PROFILES)).toBe(true);
    db.close();
  });

  it('creates the snapshots object store', async () => {
    const db = await openDb();
    expect(db.objectStoreNames.contains(STORE_SNAPSHOTS)).toBe(true);
    db.close();
  });

  it('creates the projects object store', async () => {
    const db = await openDb();
    expect(db.objectStoreNames.contains(STORE_PROJECTS)).toBe(true);
    db.close();
  });

  it('STORE_PROFILES is the string "profiles"', () => {
    expect(STORE_PROFILES).toBe('profiles');
  });

  it('STORE_SNAPSHOTS is the string "snapshots"', () => {
    expect(STORE_SNAPSHOTS).toBe('snapshots');
  });

  it('STORE_PROJECTS is the string "projects"', () => {
    expect(STORE_PROJECTS).toBe('projects');
  });

  it('can be called multiple times (idempotent — returns an open db each time)', async () => {
    const db1 = await openDb();
    const db2 = await openDb();
    expect(db1.name).toBe(DB_NAME);
    expect(db2.name).toBe(DB_NAME);
    db1.close();
    db2.close();
  });

  it('second openDb still has all 3 stores (no migration wipes them)', async () => {
    const db1 = await openDb();
    db1.close();
    const db2 = await openDb();
    expect(db2.objectStoreNames.contains(STORE_PROFILES)).toBe(true);
    expect(db2.objectStoreNames.contains(STORE_SNAPSHOTS)).toBe(true);
    expect(db2.objectStoreNames.contains(STORE_PROJECTS)).toBe(true);
    db2.close();
  });
});

// ---------------------------------------------------------------------------
// putBlob / getBlob round-trip
// MUTATION-KILL: stores value not ArrayBuffer; returns wrong key's value; no await.
// ---------------------------------------------------------------------------

describe('db.putBlob / getBlob', () => {
  it('round-trips a text ArrayBuffer in STORE_PROFILES', async () => {
    const buf = makeBuffer('encrypted-profile-payload');
    await putBlob(STORE_PROFILES, 'profile-1', buf);
    const out = await getBlob(STORE_PROFILES, 'profile-1');

    expect(out).toBeDefined();
    expect(bufferToString(out!)).toBe('encrypted-profile-payload');
  });

  it('round-trips a text ArrayBuffer in STORE_SNAPSHOTS', async () => {
    const buf = makeBuffer('snapshot-data');
    await putBlob(STORE_SNAPSHOTS, 'snap-1', buf);
    const out = await getBlob(STORE_SNAPSHOTS, 'snap-1');

    expect(out).toBeDefined();
    expect(bufferToString(out!)).toBe('snapshot-data');
  });

  it('round-trips a text ArrayBuffer in STORE_PROJECTS', async () => {
    const buf = makeBuffer('project-data');
    await putBlob(STORE_PROJECTS, 'proj-1', buf);
    const out = await getBlob(STORE_PROJECTS, 'proj-1');

    expect(out).toBeDefined();
    expect(bufferToString(out!)).toBe('project-data');
  });

  it('round-trips an empty ArrayBuffer (0 bytes)', async () => {
    const buf = new ArrayBuffer(0);
    await putBlob(STORE_PROFILES, 'empty-key', buf);
    const out = await getBlob(STORE_PROFILES, 'empty-key');

    expect(out).toBeDefined();
    expect(out!.byteLength).toBe(0);
  });

  it('round-trips binary data (not just ASCII text)', async () => {
    const bytes = new Uint8Array([0x00, 0xff, 0x80, 0x42, 0x01, 0xde, 0xad, 0xbe, 0xef]);
    await putBlob(STORE_PROFILES, 'binary-key', bytes.buffer);
    const out = await getBlob(STORE_PROFILES, 'binary-key');

    expect(out).toBeDefined();
    expect(new Uint8Array(out!)).toEqual(bytes);
  });

  it('round-trips all-zeros binary data', async () => {
    const bytes = new Uint8Array(16).fill(0);
    await putBlob(STORE_PROFILES, 'zeros-key', bytes.buffer);
    const out = await getBlob(STORE_PROFILES, 'zeros-key');
    expect(new Uint8Array(out!)).toEqual(bytes);
  });

  it('round-trips all-0xFF binary data', async () => {
    const bytes = new Uint8Array(16).fill(0xff);
    await putBlob(STORE_PROFILES, 'ff-key', bytes.buffer);
    const out = await getBlob(STORE_PROFILES, 'ff-key');
    expect(new Uint8Array(out!)).toEqual(bytes);
  });

  it('overwrites an existing blob for the same key', async () => {
    await putBlob(STORE_PROFILES, 'overwrite-me', makeBuffer('old'));
    await putBlob(STORE_PROFILES, 'overwrite-me', makeBuffer('new'));

    const out = await getBlob(STORE_PROFILES, 'overwrite-me');
    expect(bufferToString(out!)).toBe('new');
  });

  it('overwrite preserves exact byte content (not just string length)', async () => {
    const old = makeBinaryBuffer([0x01, 0x02, 0x03]);
    const updated = makeBinaryBuffer([0xaa, 0xbb]);
    await putBlob(STORE_PROFILES, 'byte-overwrite', old);
    await putBlob(STORE_PROFILES, 'byte-overwrite', updated);

    const out = await getBlob(STORE_PROFILES, 'byte-overwrite');
    expect(new Uint8Array(out!)).toEqual(new Uint8Array(updated));
  });

  it('stores blobs in different stores independently (same key, different stores)', async () => {
    await putBlob(STORE_PROFILES, 'shared-key', makeBuffer('profile-data'));
    await putBlob(STORE_SNAPSHOTS, 'shared-key', makeBuffer('snapshot-data'));

    const profileOut = await getBlob(STORE_PROFILES, 'shared-key');
    const snapOut = await getBlob(STORE_SNAPSHOTS, 'shared-key');

    expect(bufferToString(profileOut!)).toBe('profile-data');
    expect(bufferToString(snapOut!)).toBe('snapshot-data');
  });

  it('large buffer (50 KB of random bytes) round-trips exactly', async () => {
    const largeBuf = new Uint8Array(50_000);
    globalThis.crypto.getRandomValues(largeBuf);

    await putBlob(STORE_PROFILES, 'large-key', largeBuf.buffer);
    const out = await getBlob(STORE_PROFILES, 'large-key');

    expect(out).toBeDefined();
    expect(out!.byteLength).toBe(50_000);
    expect(new Uint8Array(out!)).toEqual(largeBuf);
  });

  it('multiple distinct keys in the same store all readable independently', async () => {
    await putBlob(STORE_PROFILES, 'key-a', makeBuffer('alpha'));
    await putBlob(STORE_PROFILES, 'key-b', makeBuffer('beta'));
    await putBlob(STORE_PROFILES, 'key-c', makeBuffer('gamma'));

    expect(bufferToString((await getBlob(STORE_PROFILES, 'key-a'))!)).toBe('alpha');
    expect(bufferToString((await getBlob(STORE_PROFILES, 'key-b'))!)).toBe('beta');
    expect(bufferToString((await getBlob(STORE_PROFILES, 'key-c'))!)).toBe('gamma');
  });
});

// ---------------------------------------------------------------------------
// getBlob: missing key
// MUTATION-KILL: returns null instead of undefined; throws on missing key.
// ---------------------------------------------------------------------------

describe('db.getBlob: missing key', () => {
  it('returns undefined (not null) for a key that was never written', async () => {
    const out = await getBlob(STORE_PROFILES, 'nonexistent');
    // Must be undefined, not null — callers use `== null` or `!= null` but we
    // enforce undefined to match the contract exactly.
    expect(out).toBeUndefined();
  });

  it('returns undefined in an empty store', async () => {
    expect(await getBlob(STORE_SNAPSHOTS, 'also-missing')).toBeUndefined();
  });

  it('returns undefined after the key has been deleted', async () => {
    await putBlob(STORE_PROFILES, 'gone', makeBuffer('bye'));
    await deleteBlob(STORE_PROFILES, 'gone');
    expect(await getBlob(STORE_PROFILES, 'gone')).toBeUndefined();
  });

  it('does not confuse store names (profiles key absent → profiles returns undefined)', async () => {
    await putBlob(STORE_SNAPSHOTS, 'only-in-snapshots', makeBuffer('x'));
    // The key exists in snapshots but NOT in profiles
    expect(await getBlob(STORE_PROFILES, 'only-in-snapshots')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// deleteBlob
// MUTATION-KILL: deleteBlob throws on missing key; deletes wrong key; deletes
//               from wrong store.
// ---------------------------------------------------------------------------

describe('db.deleteBlob', () => {
  it('removes a previously written blob (getBlob returns undefined after delete)', async () => {
    await putBlob(STORE_PROFILES, 'to-delete', makeBuffer('bye'));
    await deleteBlob(STORE_PROFILES, 'to-delete');
    expect(await getBlob(STORE_PROFILES, 'to-delete')).toBeUndefined();
  });

  it('is a no-op for a key that does not exist (does not throw)', async () => {
    await expect(deleteBlob(STORE_PROFILES, 'not-there')).resolves.toBeUndefined();
  });

  it('no-op delete is safe to call multiple times', async () => {
    await expect(deleteBlob(STORE_PROFILES, 'phantom')).resolves.toBeUndefined();
    await expect(deleteBlob(STORE_PROFILES, 'phantom')).resolves.toBeUndefined();
  });

  it('only deletes the specified key (sibling keys untouched)', async () => {
    await putBlob(STORE_PROFILES, 'keep-me', makeBuffer('keep'));
    await putBlob(STORE_PROFILES, 'delete-me', makeBuffer('gone'));

    await deleteBlob(STORE_PROFILES, 'delete-me');

    expect(await getBlob(STORE_PROFILES, 'delete-me')).toBeUndefined();
    expect(bufferToString((await getBlob(STORE_PROFILES, 'keep-me'))!)).toBe('keep');
  });

  it('deletes from the correct store (blob in another store survives)', async () => {
    await putBlob(STORE_PROFILES, 'cross-store', makeBuffer('profile'));
    await putBlob(STORE_SNAPSHOTS, 'cross-store', makeBuffer('snapshot'));

    await deleteBlob(STORE_PROFILES, 'cross-store');

    expect(await getBlob(STORE_PROFILES, 'cross-store')).toBeUndefined();
    expect(bufferToString((await getBlob(STORE_SNAPSHOTS, 'cross-store'))!)).toBe('snapshot');
  });

  it('delete then re-put works (key can be reused after deletion)', async () => {
    await putBlob(STORE_PROFILES, 'reusable-key', makeBuffer('first'));
    await deleteBlob(STORE_PROFILES, 'reusable-key');
    await putBlob(STORE_PROFILES, 'reusable-key', makeBuffer('second'));
    expect(bufferToString((await getBlob(STORE_PROFILES, 'reusable-key'))!)).toBe('second');
  });
});

// ---------------------------------------------------------------------------
// listKeys
// MUTATION-KILL: listKeys returns IDBValidKey[] (numbers OK) instead of string[];
//               listKeys includes deleted keys; lists from wrong store.
// ---------------------------------------------------------------------------

describe('db.listKeys', () => {
  it('returns an empty array when the store is empty', async () => {
    const keys = await listKeys(STORE_PROFILES);
    expect(keys).toEqual([]);
  });

  it('returns all written keys', async () => {
    await putBlob(STORE_PROFILES, 'a', makeBuffer('1'));
    await putBlob(STORE_PROFILES, 'b', makeBuffer('2'));
    await putBlob(STORE_PROFILES, 'c', makeBuffer('3'));

    const keys = await listKeys(STORE_PROFILES);
    expect([...keys].sort()).toEqual(['a', 'b', 'c']);
  });

  it('returns only string keys (each element is typeof "string")', async () => {
    await putBlob(STORE_PROFILES, 'str-key-1', makeBuffer('data'));
    const keys = await listKeys(STORE_PROFILES);
    expect(Array.isArray(keys)).toBe(true);
    for (const k of keys) {
      expect(typeof k).toBe('string');
    }
  });

  it('does not include deleted keys', async () => {
    await putBlob(STORE_PROFILES, 'x', makeBuffer('x'));
    await putBlob(STORE_PROFILES, 'y', makeBuffer('y'));
    await deleteBlob(STORE_PROFILES, 'x');

    const keys = await listKeys(STORE_PROFILES);
    expect(keys).toContain('y');
    expect(keys).not.toContain('x');
  });

  it('lists keys per store independently (no cross-store contamination)', async () => {
    await putBlob(STORE_PROFILES, 'prof-key', makeBuffer('p'));
    await putBlob(STORE_SNAPSHOTS, 'snap-key', makeBuffer('s'));

    const profileKeys = await listKeys(STORE_PROFILES);
    const snapshotKeys = await listKeys(STORE_SNAPSHOTS);

    expect(profileKeys).toContain('prof-key');
    expect(profileKeys).not.toContain('snap-key');

    expect(snapshotKeys).toContain('snap-key');
    expect(snapshotKeys).not.toContain('prof-key');
  });

  it('count matches number of distinct put blobs', async () => {
    for (let i = 0; i < 5; i++) {
      await putBlob(STORE_SNAPSHOTS, `snap-count-${i}`, makeBuffer(`data${i}`));
    }
    const keys = await listKeys(STORE_SNAPSHOTS);
    const ours = keys.filter((k) => k.startsWith('snap-count-'));
    expect(ours).toHaveLength(5);
  });

  it('overwriting a key does not add a duplicate to listKeys', async () => {
    await putBlob(STORE_PROFILES, 'no-dupe', makeBuffer('v1'));
    await putBlob(STORE_PROFILES, 'no-dupe', makeBuffer('v2'));

    const keys = (await listKeys(STORE_PROFILES)).filter((k) => k === 'no-dupe');
    expect(keys).toHaveLength(1);
  });

  it('returns an Array (not an ArrayLike or iterator)', async () => {
    const keys = await listKeys(STORE_PROFILES);
    expect(Array.isArray(keys)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Concurrent puts — correctness under concurrency
// MUTATION-KILL: concurrent puts race causing one to be lost.
// ---------------------------------------------------------------------------

describe('db.concurrent puts', () => {
  it('concurrent puts to the same store complete without loss', async () => {
    await Promise.all([
      putBlob(STORE_PROFILES, 'concurrent-a', makeBuffer('alpha')),
      putBlob(STORE_PROFILES, 'concurrent-b', makeBuffer('beta')),
      putBlob(STORE_PROFILES, 'concurrent-c', makeBuffer('gamma')),
    ]);

    expect(bufferToString((await getBlob(STORE_PROFILES, 'concurrent-a'))!)).toBe('alpha');
    expect(bufferToString((await getBlob(STORE_PROFILES, 'concurrent-b'))!)).toBe('beta');
    expect(bufferToString((await getBlob(STORE_PROFILES, 'concurrent-c'))!)).toBe('gamma');
  });
});
