/**
 * Cookie JSON import/export (PRD §9.1 / §9.5).
 * Must round-trip without data loss for supported fields, and import cleanly
 * from common cookie-editor formats (EditThisCookie, Cookie-Editor).
 */

import type { CookieRecord } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export type CookieJsonFormat = 'sessionist' | 'editthiscookie' | 'cookie-editor';

/** Detect which known cookie-editor format a JSON string is in. */
export function detectFormat(_json: string): CookieJsonFormat | 'unknown' {
  throw new NotImplementedError('cookies/importExport.detectFormat');
}

/** Parse external cookie JSON into CookieRecords. */
export function importCookies(_json: string): CookieRecord[] {
  throw new NotImplementedError('cookies/importExport.importCookies');
}

/** Serialize cookies to Sessionist JSON (round-trips supported fields). */
export function exportCookies(_cookies: CookieRecord[]): string {
  throw new NotImplementedError('cookies/importExport.exportCookies');
}
