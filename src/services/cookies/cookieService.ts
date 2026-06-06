/**
 * Cookie editor — free forever (PRD §9.1). The acquisition engine; never
 * paywalled (PRD §8 principle 1).
 *
 * Thin layer over chrome.cookies for a granted origin and its related domains.
 */

import type { CookieRecord } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

/** List cookies for the active origin and related domains. */
export async function listCookies(_origin: string): Promise<CookieRecord[]> {
  throw new NotImplementedError('cookies/cookieService.listCookies');
}

/** Create or update a cookie (name, value, domain, path, expiry, flags). */
export async function setCookie(_cookie: CookieRecord): Promise<void> {
  throw new NotImplementedError('cookies/cookieService.setCookie');
}

/**
 * Delete a single cookie unless it is locked (PRD §9.1 protect/lock). The target
 * includes partitionKey/storeId so CHIPS-partitioned cookies are addressable.
 */
export async function deleteCookie(
  _cookie: Pick<CookieRecord, 'name' | 'domain' | 'path' | 'partitionKey' | 'storeId'>,
): Promise<void> {
  throw new NotImplementedError('cookies/cookieService.deleteCookie');
}

/** Delete all cookies for a site, skipping locked cookies. Returns count. */
export async function deleteAllForSite(_origin: string): Promise<number> {
  throw new NotImplementedError('cookies/cookieService.deleteAllForSite');
}

/**
 * Protect a cookie from Sessionist delete operations (PRD §9.1). Persists the
 * lock to chrome.storage.local under `lockedCookies` as {name,domain,path}.
 */
export async function lockCookie(
  _cookie: Pick<CookieRecord, 'name' | 'domain' | 'path'>,
): Promise<void> {
  throw new NotImplementedError('cookies/cookieService.lockCookie');
}

/** Remove a cookie's protection. */
export async function unlockCookie(
  _cookie: Pick<CookieRecord, 'name' | 'domain' | 'path'>,
): Promise<void> {
  throw new NotImplementedError('cookies/cookieService.unlockCookie');
}
