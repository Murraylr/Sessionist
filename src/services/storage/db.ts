/**
 * Extension-local IndexedDB wrapper (PRD §13.4).
 *
 * Larger encrypted profile/snapshot blobs live here; small metadata lives in
 * chrome.storage.local (see settingsRepository). This is Sessionist's own DB —
 * distinct from capturing a *target site's* IndexedDB (post-MVP, PRD §13.4).
 */

import { NotImplementedError } from '@/lib/result';

export const DB_NAME = 'sessionist';
export const DB_VERSION = 1;

export const STORE_PROFILES = 'profiles';
export const STORE_SNAPSHOTS = 'snapshots';
export const STORE_PROJECTS = 'projects';

/** Open (and lazily migrate) the IndexedDB database. */
export async function openDb(): Promise<IDBDatabase> {
  // TODO: implement open + onupgradeneeded creating the object stores above.
  throw new NotImplementedError('storage/db.openDb');
}

/** Read a single encrypted blob by key. */
export async function getBlob(_store: string, _key: string): Promise<ArrayBuffer | undefined> {
  throw new NotImplementedError('storage/db.getBlob');
}

/** Write a single encrypted blob. */
export async function putBlob(_store: string, _key: string, _blob: ArrayBuffer): Promise<void> {
  throw new NotImplementedError('storage/db.putBlob');
}

/** Delete a blob by key. */
export async function deleteBlob(_store: string, _key: string): Promise<void> {
  throw new NotImplementedError('storage/db.deleteBlob');
}

/** List all keys in a store. */
export async function listKeys(_store: string): Promise<string[]> {
  throw new NotImplementedError('storage/db.listKeys');
}
