/**
 * Encryption key lifecycle.
 *
 * MVP: a locally generated AES-GCM key protected by extension storage
 * (PRD §13.5). P1: passphrase-derived key via PBKDF2 (see passphrase.ts).
 *
 * Persistence strategy: the CryptoKey is stored in IndexedDB (database
 * 'sessionist-keys', object store 'keys') using the structured-clone
 * algorithm, which fully supports non-extractable CryptoKey objects.
 * chrome.storage.local uses JSON serialisation in production and would
 * silently destroy the CryptoKey — IndexedDB is the correct backend here.
 */

const PASSPHRASE_FLAG_KEY = '__sessionist_passphrase_set__';

// ---------------------------------------------------------------------------
// Tiny dedicated IDB helper (self-contained — does NOT import src/lib/db.ts).
// ---------------------------------------------------------------------------

const IDB_DB_NAME = 'sessionist-keys';
const IDB_STORE_NAME = 'keys';
const IDB_KEY_RECORD = 'data-key';

function openKeysDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetKey(): Promise<CryptoKey | undefined> {
  const db = await openKeysDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, 'readonly');
    const req = tx.objectStore(IDB_STORE_NAME).get(IDB_KEY_RECORD);
    req.onsuccess = () => {
      db.close();
      resolve(req.result as CryptoKey | undefined);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function idbPutKey(key: CryptoKey): Promise<void> {
  const db = await openKeysDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
    const req = tx.objectStore(IDB_STORE_NAME).put(key, IDB_KEY_RECORD);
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

// ---------------------------------------------------------------------------
// Key cache + inflight mutex
// ---------------------------------------------------------------------------

/** In-memory cache; cleared by _resetCacheForTesting(). */
let cachedKey: CryptoKey | null = null;

/**
 * In-flight promise — prevents concurrent first calls from generating two
 * different keys (only one generation races forward; the rest await it).
 */
let inflight: Promise<CryptoKey> | null = null;

/** Return the active data key, generating + persisting one on first use. */
export async function getOrCreateDataKey(): Promise<CryptoKey> {
  // Fast path: already in cache.
  if (cachedKey !== null) return cachedKey;

  // Serialise concurrent first calls: if one is already in-flight, join it.
  if (inflight !== null) return inflight;

  inflight = (async () => {
    // Try to load from IndexedDB first.
    const stored = await idbGetKey();
    if (stored instanceof CryptoKey) {
      cachedKey = stored;
      return cachedKey;
    }

    // Generate a new non-extractable AES-GCM 256-bit key.
    const key = await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      /* extractable */ false,
      ['encrypt', 'decrypt'],
    );

    // Persist via IndexedDB structured-clone (supports non-extractable CryptoKey).
    await idbPutKey(key);

    cachedKey = key;
    return key;
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}

/** True once a passphrase lock is configured (P1). */
export async function isPassphraseSet(): Promise<boolean> {
  const stored = await chrome.storage.local.get(PASSPHRASE_FLAG_KEY);
  return stored[PASSPHRASE_FLAG_KEY] === true;
}

/** Whether the vault is currently unlocked in this worker session. */
export function isUnlocked(): boolean {
  return cachedKey !== null;
}

/**
 * Test seam: clear any in-memory key cache so the next getOrCreateDataKey()
 * reloads from storage. Lets tests prove the key is actually persisted (not just
 * memoized).
 */
export function _resetCacheForTesting(): void {
  cachedKey = null;
  inflight = null;
}
