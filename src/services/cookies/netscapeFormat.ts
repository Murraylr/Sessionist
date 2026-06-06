/**
 * Netscape cookies.txt import/export (P1, PRD §9.1 / §17 fast-follow).
 * Pull into MVP only if needed for first-launch import parity.
 */

import type { CookieRecord } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export function importNetscape(_text: string): CookieRecord[] {
  throw new NotImplementedError('cookies/netscape.importNetscape');
}

export function exportNetscape(_cookies: CookieRecord[]): string {
  throw new NotImplementedError('cookies/netscape.exportNetscape');
}
