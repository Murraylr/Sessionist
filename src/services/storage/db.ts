/**
 * Extension-local IndexedDB wrapper (PRD §13.4).
 *
 * Larger encrypted profile/snapshot blobs live here; small metadata lives in
 * chrome.storage.local (see settingsRepository). This is Sessionist's own DB —
 * distinct from capturing a *target site's* IndexedDB (post-MVP, PRD §13.4).
 */

export const DB_NAME = 'sessionist';
export const DB_VERSION = 1;

export const STORE_PROFILES = 'profiles';
export const STORE_SNAPSHOTS = 'snapshots';
export const STORE_PROJECTS = 'projects';

/** Open (and lazily migrate) the IndexedDB database. */
export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROFILES)) {
        db.createObjectStore(STORE_PROFILES);
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS);
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS);
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    // A concurrent open holding an older version would block an upgrade
    // indefinitely in real Chrome; fail fast instead of hanging.
    req.onblocked = () => reject(new Error('IndexedDB open blocked by another connection'));
  });
}

/** Read a single encrypted blob by key. Returns undefined if not found. */
export async function getBlob(store: string, key: string): Promise<ArrayBuffer | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => {
      db.close();
      const result = req.result;
      // IDB returns undefined for missing keys; ensure we never return null.
      resolve(result === undefined || result === null ? undefined : (result as ArrayBuffer));
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

/** Write a single encrypted blob. */
export async function putBlob(store: string, key: string, blob: ArrayBuffer): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).put(blob, key);
    req.onsuccess = () => {
      db.close();
      resolve();
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

/** Delete a blob by key. No-op if the key does not exist. */
export async function deleteBlob(store: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).delete(key);
    req.onsuccess = () => {
      db.close();
      resolve();
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

/** List all keys in a store as strings. */
export async function listKeys(store: string): Promise<string[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAllKeys();
    req.onsuccess = () => {
      db.close();
      // IDB keys are IDBValidKey; we cast each to string (all our keys are strings).
      const keys = (req.result as IDBValidKey[]).map((k) => String(k));
      resolve(keys);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}
