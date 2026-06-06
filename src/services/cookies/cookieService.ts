/**
 * Cookie editor — free forever (PRD §9.1). The acquisition engine; never
 * paywalled (PRD §8 principle 1).
 *
 * Thin layer over chrome.cookies for a granted origin and its related domains.
 */

import type { CookieRecord } from '@/types/models';

// ---------------------------------------------------------------------------
// Internal types for the lock set persisted in chrome.storage.local
// ---------------------------------------------------------------------------

interface LockEntry {
  name: string;
  domain: string;
  path: string;
}

const LOCK_KEY = 'lockedCookies';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractDomain(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return origin;
  }
}

async function getLockedCookies(): Promise<LockEntry[]> {
  const result = await chrome.storage.local.get(LOCK_KEY);
  const entries = result[LOCK_KEY];
  if (!Array.isArray(entries)) return [];
  return entries as LockEntry[];
}

function isLocked(entry: LockEntry, locked: LockEntry[]): boolean {
  return locked.some(
    (l) => l.name === entry.name && l.domain === entry.domain && l.path === entry.path,
  );
}

function chromeCookieToCookieRecord(
  c: chrome.cookies.Cookie,
  locked: LockEntry[],
): CookieRecord {
  const record: CookieRecord = {
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path,
    secure: c.secure,
    httpOnly: c.httpOnly,
    sameSite: c.sameSite as CookieRecord['sameSite'],
    hostOnly: c.hostOnly,
    session: c.session,
    storeId: c.storeId,
  };
  if (!c.session && c.expirationDate != null) {
    record.expirationDate = c.expirationDate;
  }
  if ((c as unknown as { partitionKey?: unknown }).partitionKey != null) {
    const pk = (c as unknown as { partitionKey: unknown }).partitionKey;
    if (typeof pk === 'object' && pk !== null && 'topLevelSite' in pk) {
      record.partitionKey = (pk as { topLevelSite: string }).topLevelSite;
    } else {
      record.partitionKey = pk as string;
    }
  }
  // Annotate with lock state
  const lockMatch = isLocked({ name: c.name, domain: c.domain, path: c.path }, locked);
  if (lockMatch) {
    record.locked = true;
  }
  return record;
}

function buildUrl(domain: string, path: string, secure: boolean): string {
  const scheme = secure ? 'https' : 'http';
  const host = domain.replace(/^\./, '');
  return `${scheme}://${host}${path}`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** List cookies for the active origin and related domains. */
export async function listCookies(origin: string): Promise<CookieRecord[]> {
  const domain = extractDomain(origin);
  const [rawCookies, locked] = await Promise.all([
    chrome.cookies.getAll({ domain }),
    getLockedCookies(),
  ]);
  return rawCookies.map((c) => chromeCookieToCookieRecord(c, locked));
}

/** Create or update a cookie (name, value, domain, path, expiry, flags). */
export async function setCookie(cookie: CookieRecord): Promise<void> {
  const url = buildUrl(cookie.domain, cookie.path, cookie.secure);
  const details: chrome.cookies.SetDetails & { partitionKey?: unknown } = {
    url,
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite as chrome.cookies.SameSiteStatus,
  };
  if (cookie.expirationDate != null) {
    details.expirationDate = cookie.expirationDate;
  }
  if (cookie.storeId != null) {
    details.storeId = cookie.storeId;
  }
  if (cookie.partitionKey != null) {
    details.partitionKey = cookie.partitionKey;
  }
  await chrome.cookies.set(details as chrome.cookies.SetDetails);
}

/**
 * Delete a single cookie unless it is locked (PRD §9.1 protect/lock). The target
 * includes partitionKey/storeId so CHIPS-partitioned cookies are addressable.
 */
export async function deleteCookie(
  cookie: Pick<CookieRecord, 'name' | 'domain' | 'path' | 'partitionKey' | 'storeId'>,
): Promise<void> {
  const locked = await getLockedCookies();
  if (isLocked({ name: cookie.name, domain: cookie.domain, path: cookie.path }, locked)) {
    return; // no-op: cookie is locked
  }

  const url = buildUrl(cookie.domain, cookie.path, true);
  const details: { url: string; name: string; storeId?: string; partitionKey?: unknown } = {
    url,
    name: cookie.name,
  };
  if (cookie.storeId != null) {
    details.storeId = cookie.storeId;
  }
  if (cookie.partitionKey != null) {
    details.partitionKey = { topLevelSite: cookie.partitionKey };
  }
  await chrome.cookies.remove(details as Parameters<typeof chrome.cookies.remove>[0]);
}

/** Delete all cookies for a site, skipping locked cookies. Returns count. */
export async function deleteAllForSite(origin: string): Promise<number> {
  const domain = extractDomain(origin);
  const [rawCookies, locked] = await Promise.all([
    chrome.cookies.getAll({ domain }),
    getLockedCookies(),
  ]);

  let count = 0;
  for (const c of rawCookies) {
    if (isLocked({ name: c.name, domain: c.domain, path: c.path }, locked)) {
      continue; // skip locked
    }
    // Build the URL for removal — use https if secure, http otherwise
    const url = buildUrl(c.domain, c.path, c.secure);
    const details: { url: string; name: string; storeId?: string; partitionKey?: unknown } = {
      url,
      name: c.name,
    };
    if (c.storeId) {
      details.storeId = c.storeId;
    }
    const pk = (c as unknown as { partitionKey?: unknown }).partitionKey;
    if (pk != null) {
      details.partitionKey = pk;
    }
    await chrome.cookies.remove(details as Parameters<typeof chrome.cookies.remove>[0]);
    count++;
  }
  return count;
}

/**
 * Protect a cookie from Sessionist delete operations (PRD §9.1). Persists the
 * lock to chrome.storage.local under `lockedCookies` as {name,domain,path}.
 */
export async function lockCookie(
  cookie: Pick<CookieRecord, 'name' | 'domain' | 'path'>,
): Promise<void> {
  const locked = await getLockedCookies();
  const entry: LockEntry = { name: cookie.name, domain: cookie.domain, path: cookie.path };
  if (isLocked(entry, locked)) {
    return; // idempotent — already locked, no write
  }
  locked.push(entry);
  await chrome.storage.local.set({ [LOCK_KEY]: locked });
}

/** Remove a cookie's protection. */
export async function unlockCookie(
  cookie: Pick<CookieRecord, 'name' | 'domain' | 'path'>,
): Promise<void> {
  const locked = await getLockedCookies();
  const filtered = locked.filter(
    (l) => !(l.name === cookie.name && l.domain === cookie.domain && l.path === cookie.path),
  );
  await chrome.storage.local.set({ [LOCK_KEY]: filtered });
}
