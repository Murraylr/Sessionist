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

// ---------------------------------------------------------------------------
// openDb
// ---------------------------------------------------------------------------

describe('db.openDb', () => {
  it('returns an IDBDatabase instance', async () => {
    const db = await openDb();
    expect(db).toBeDefined();
    // IDBDatabase has `name` and `version`
    expect(db.name).toBe(DB_NAME);
    expect(db.version).toBe(DB_VERSION);
    db.close();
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

  it('can be called multiple times (returns an open db each time)', async () => {
    const db1 = await openDb();
    const db2 = await openDb();
    expect(db1.name).toBe(DB_NAME);
    expect(db2.name).toBe(DB_NAME);
    db1.close();
    db2.close();
  });
});

// ---------------------------------------------------------------------------
// putBlob / getBlob round-trip
// ---------------------------------------------------------------------------

describe('db.putBlob / getBlob', () => {
  it('round-trips an ArrayBuffer for a profile key', async () => {
    const buf = makeBuffer('encrypted-profile-payload');
    await putBlob(STORE_PROFILES, 'profile-1', buf);
    const out = await getBlob(STORE_PROFILES, 'profile-1');

    expect(out).toBeDefined();
    expect(bufferToString(out!)).toBe('encrypted-profile-payload');
  });

  it('round-trips an ArrayBuffer for a snapshot key', async () => {
    const buf = makeBuffer('snapshot-data');
    await putBlob(STORE_SNAPSHOTS, 'snap-1', buf);
    const out = await getBlob(STORE_SNAPSHOTS, 'snap-1');

    expect(out).toBeDefined();
    expect(bufferToString(out!)).toBe('snapshot-data');
  });

  it('round-trips an empty ArrayBuffer (zero bytes)', async () => {
    const buf = new ArrayBuffer(0);
    await putBlob(STORE_PROFILES, 'empty-key', buf);
    const out = await getBlob(STORE_PROFILES, 'empty-key');

    expect(out).toBeDefined();
    expect(out!.byteLength).toBe(0);
  });

  it('round-trips binary data (not just text)', async () => {
    const bytes = new Uint8Array([0x00, 0xff, 0x80, 0x42, 0x01]);
    await putBlob(STORE_PROFILES, 'binary-key', bytes.buffer);
    const out = await getBlob(STORE_PROFILES, 'binary-key');

    expect(out).toBeDefined();
    expect(new Uint8Array(out!)).toEqual(bytes);
  });

  it('overwrites an existing blob for the same key', async () => {
    await putBlob(STORE_PROFILES, 'overwrite-me', makeBuffer('old'));
    await putBlob(STORE_PROFILES, 'overwrite-me', makeBuffer('new'));

    const out = await getBlob(STORE_PROFILES, 'overwrite-me');
    expect(bufferToString(out!)).toBe('new');
  });

  it('stores blobs in different stores independently (same key, different stores)', async () => {
    const profileBuf = makeBuffer('profile-data');
    const snapshotBuf = makeBuffer('snapshot-data');

    await putBlob(STORE_PROFILES, 'shared-key', profileBuf);
    await putBlob(STORE_SNAPSHOTS, 'shared-key', snapshotBuf);

    const profileOut = await getBlob(STORE_PROFILES, 'shared-key');
    const snapOut = await getBlob(STORE_SNAPSHOTS, 'shared-key');

    expect(bufferToString(profileOut!)).toBe('profile-data');
    expect(bufferToString(snapOut!)).toBe('snapshot-data');
  });

  it('stores a large blob (simulates an encrypted profile)', async () => {
    const largeBuf = new Uint8Array(50_000);
    globalThis.crypto.getRandomValues(largeBuf);

    await putBlob(STORE_PROFILES, 'large-key', largeBuf.buffer);
    const out = await getBlob(STORE_PROFILES, 'large-key');

    expect(out).toBeDefined();
    expect(out!.byteLength).toBe(50_000);
    expect(new Uint8Array(out!)).toEqual(largeBuf);
  });
});

// ---------------------------------------------------------------------------
// getBlob: missing key
// ---------------------------------------------------------------------------

describe('db.getBlob: missing key', () => {
  it('returns undefined for a key that was never written', async () => {
    const out = await getBlob(STORE_PROFILES, 'nonexistent');
    expect(out).toBeUndefined();
  });

  it('returns undefined for a key in an empty store', async () => {
    const out = await getBlob(STORE_SNAPSHOTS, 'also-missing');
    expect(out).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// deleteBlob
// ---------------------------------------------------------------------------

describe('db.deleteBlob', () => {
  it('removes a previously written blob', async () => {
    await putBlob(STORE_PROFILES, 'to-delete', makeBuffer('bye'));
    await deleteBlob(STORE_PROFILES, 'to-delete');

    const out = await getBlob(STORE_PROFILES, 'to-delete');
    expect(out).toBeUndefined();
  });

  it('is a no-op for a key that does not exist (does not throw)', async () => {
    await expect(deleteBlob(STORE_PROFILES, 'not-there')).resolves.toBeUndefined();
  });

  it('only deletes the specified key (sibling keys are untouched)', async () => {
    await putBlob(STORE_PROFILES, 'keep-me', makeBuffer('keep'));
    await putBlob(STORE_PROFILES, 'delete-me', makeBuffer('gone'));

    await deleteBlob(STORE_PROFILES, 'delete-me');

    expect(await getBlob(STORE_PROFILES, 'delete-me')).toBeUndefined();
    expect(await getBlob(STORE_PROFILES, 'keep-me')).toBeDefined();
  });

  it('deletes from the correct store (blob in other store survives)', async () => {
    await putBlob(STORE_PROFILES, 'cross-store', makeBuffer('profile'));
    await putBlob(STORE_SNAPSHOTS, 'cross-store', makeBuffer('snapshot'));

    await deleteBlob(STORE_PROFILES, 'cross-store');

    expect(await getBlob(STORE_PROFILES, 'cross-store')).toBeUndefined();
    expect(await getBlob(STORE_SNAPSHOTS, 'cross-store')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// listKeys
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
    expect(keys.sort()).toEqual(['a', 'b', 'c']);
  });

  it('does not include deleted keys', async () => {
    await putBlob(STORE_PROFILES, 'x', makeBuffer('x'));
    await putBlob(STORE_PROFILES, 'y', makeBuffer('y'));
    await deleteBlob(STORE_PROFILES, 'x');

    const keys = await listKeys(STORE_PROFILES);
    expect(keys).toContain('y');
    expect(keys).not.toContain('x');
  });

  it('lists keys per store independently', async () => {
    await putBlob(STORE_PROFILES, 'prof-key', makeBuffer('p'));
    await putBlob(STORE_SNAPSHOTS, 'snap-key', makeBuffer('s'));

    const profileKeys = await listKeys(STORE_PROFILES);
    const snapshotKeys = await listKeys(STORE_SNAPSHOTS);

    expect(profileKeys).toContain('prof-key');
    expect(profileKeys).not.toContain('snap-key');

    expect(snapshotKeys).toContain('snap-key');
    expect(snapshotKeys).not.toContain('prof-key');
  });

  it('returns a string[] (keys are strings)', async () => {
    await putBlob(STORE_PROFILES, 'str-key-1', makeBuffer('data'));

    const keys = await listKeys(STORE_PROFILES);
    expect(Array.isArray(keys)).toBe(true);
    for (const k of keys) {
      expect(typeof k).toBe('string');
    }
  });

  it('count matches number of distinct put blobs', async () => {
    for (let i = 0; i < 5; i++) {
      await putBlob(STORE_SNAPSHOTS, `snap-count-${i}`, makeBuffer(`data${i}`));
    }
    const keys = await listKeys(STORE_SNAPSHOTS);
    // Filter to only the keys we just wrote (other tests in the same file
    // get fresh IndexedDB per test, but just in case)
    const ours = keys.filter((k) => k.startsWith('snap-count-'));
    expect(ours).toHaveLength(5);
  });
});
