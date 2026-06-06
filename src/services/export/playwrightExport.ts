/**
 * Playwright storageState export — MVP differentiator (PRD §9.3 / §13.7).
 *
 * Client-side JSON generation only. Output maps cookies + localStorage origins
 * to Playwright's storageState shape. sessionStorage is NOT part of standard
 * storageState — offered as a separate P1 helper snippet (PRD §9.3).
 */

import type { Profile, CookieRecord } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

/** Playwright storageState shape (subset we emit). */
export interface PlaywrightStorageState {
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'Strict' | 'Lax' | 'None';
  }>;
  origins: Array<{
    origin: string;
    localStorage: Array<{ name: string; value: string }>;
  }>;
}

/** Build a storageState object from a saved profile. */
export function toStorageState(_profile: Profile): PlaywrightStorageState {
  throw new NotImplementedError('export/playwright.toStorageState');
}

/** Serialize storageState to a downloadable JSON string. */
export function exportStorageStateJson(_profile: Profile): string {
  throw new NotImplementedError('export/playwright.exportStorageStateJson');
}

/** Validate cookie fields against Playwright's expected shape (PRD §13.7). */
export function validateForPlaywright(_cookies: CookieRecord[]): string[] {
  // Returns a list of human-readable warnings (empty => clean).
  throw new NotImplementedError('export/playwright.validateForPlaywright');
}
