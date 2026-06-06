/**
 * Playwright storageState export — MVP differentiator (PRD §9.3 / §13.7).
 *
 * Client-side JSON generation only. Output maps cookies + localStorage origins
 * to Playwright's storageState shape. sessionStorage is NOT part of standard
 * storageState — offered as a separate P1 helper snippet (PRD §9.3).
 */

import type { Profile, CookieRecord } from '@/types/models';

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

/**
 * Map a CookieRecord sameSite value to the Playwright sameSite string.
 * CONTRACTS.md §4: lax→'Lax', strict→'Strict', no_restriction→'None',
 * unspecified→'Lax' (Playwright has no "unspecified").
 */
function mapSameSite(sameSite: CookieRecord['sameSite']): 'Strict' | 'Lax' | 'None' {
  switch (sameSite) {
    case 'strict':
      return 'Strict';
    case 'no_restriction':
      return 'None';
    case 'lax':
      return 'Lax';
    case 'unspecified':
    default:
      return 'Lax';
  }
}

/**
 * Map a CookieRecord expirationDate to Playwright expires.
 * CONTRACTS.md §4: expirationDate if set (including 0), else -1.
 */
function mapExpires(expirationDate: number | undefined): number {
  // Use strict undefined check so expirationDate:0 (Unix epoch) is preserved.
  return expirationDate !== undefined ? expirationDate : -1;
}

/** Build a storageState object from a saved profile. */
export function toStorageState(profile: Profile): PlaywrightStorageState {
  const cookies = profile.cookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path,
    expires: mapExpires(c.expirationDate),
    httpOnly: c.httpOnly,
    secure: c.secure,
    sameSite: mapSameSite(c.sameSite),
  }));

  const origins: PlaywrightStorageState['origins'] = [];

  // CONTRACTS.md §4: group localStorage under profile.origin; omit if empty.
  // sessionStorage and IndexedDB are NOT included.
  const lsEntries = Object.entries(profile.localStorage);
  if (lsEntries.length > 0) {
    origins.push({
      origin: profile.origin,
      localStorage: lsEntries.map(([name, value]) => ({ name, value })),
    });
  }

  return { cookies, origins };
}

/** Serialize storageState to a downloadable JSON string. */
export function exportStorageStateJson(profile: Profile): string {
  return JSON.stringify(toStorageState(profile));
}

/** Validate cookie fields against Playwright's expected shape (PRD §13.7). */
export function validateForPlaywright(cookies: CookieRecord[]): string[] {
  const warnings: string[] = [];

  for (const cookie of cookies) {
    // Warn for missing/empty domain.
    if (!cookie.domain) {
      warnings.push(
        `Cookie "${cookie.name || '(unnamed)'}" has a missing or empty domain.`,
      );
    }

    // Warn for missing/empty name.
    if (!cookie.name) {
      warnings.push(
        `A cookie with domain "${cookie.domain || '(unknown)'}" has a missing or empty name.`,
      );
    }

    // Warn for missing/empty path (Playwright requires a non-empty path).
    if (!cookie.path) {
      warnings.push(
        `Cookie "${cookie.name || '(unnamed)'}" has a missing or empty path.`,
      );
    }
  }

  return warnings;
}
