/**
 * Cookie JSON import/export (PRD §9.1 / §9.5).
 * Must round-trip without data loss for supported fields, and import cleanly
 * from common cookie-editor formats (EditThisCookie, Cookie-Editor).
 */

import type { CookieRecord, SameSite } from '@/types/models';

export type CookieJsonFormat = 'sessionist' | 'editthiscookie' | 'cookie-editor';

// ---------------------------------------------------------------------------
// Supported field list (locked field is excluded from export)
// ---------------------------------------------------------------------------

const SUPPORTED_FIELDS = [
  'name',
  'value',
  'domain',
  'path',
  'secure',
  'httpOnly',
  'sameSite',
  'expirationDate',
  'hostOnly',
  'session',
  'storeId',
  'partitionKey',
] as const;

// ---------------------------------------------------------------------------
// Format detection heuristics
// ---------------------------------------------------------------------------

/**
 * Detect which known cookie-editor format a JSON string is in.
 *
 * Detection logic:
 * - Parse fails or non-array → 'unknown'
 * - Empty array → 'sessionist' (ambiguous, but safe default)
 * - Any item has a numeric `id` field → 'editthiscookie'
 * - Any item has `storeId` or `session: true` → 'sessionist'
 * - Otherwise → 'cookie-editor'
 */
export function detectFormat(_json: string): CookieJsonFormat | 'unknown' {
  let parsed: unknown;
  try {
    parsed = JSON.parse(_json);
  } catch {
    return 'unknown';
  }
  if (!Array.isArray(parsed)) return 'unknown';
  if (parsed.length === 0) return 'sessionist';

  for (const item of parsed) {
    if (item == null || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    // EditThisCookie signature: numeric `id` field
    if (typeof obj['id'] === 'number') return 'editthiscookie';
  }

  // Check for Sessionist-specific fields
  for (const item of parsed) {
    if (item == null || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if ('storeId' in obj) return 'sessionist';
    if (obj['session'] === true) return 'sessionist';
  }

  return 'cookie-editor';
}

// ---------------------------------------------------------------------------
// Normalization helper
// ---------------------------------------------------------------------------

type RawCookieObj = Record<string, unknown>;

function normalizeSameSite(value: unknown): SameSite {
  if (value === 'no_restriction') return 'no_restriction';
  if (value === 'lax') return 'lax';
  if (value === 'strict') return 'strict';
  return 'unspecified';
}

function normalizeRecord(obj: RawCookieObj): CookieRecord {
  const record: CookieRecord = {
    name: typeof obj['name'] === 'string' ? obj['name'] : '',
    value: typeof obj['value'] === 'string' ? obj['value'] : '',
    domain: typeof obj['domain'] === 'string' ? obj['domain'] : '',
    path: typeof obj['path'] === 'string' ? obj['path'] : '/',
    secure: typeof obj['secure'] === 'boolean' ? obj['secure'] : false,
    httpOnly: typeof obj['httpOnly'] === 'boolean' ? obj['httpOnly'] : false,
    sameSite: normalizeSameSite(obj['sameSite']),
  };
  if (typeof obj['expirationDate'] === 'number') {
    record.expirationDate = obj['expirationDate'];
  }
  if (typeof obj['hostOnly'] === 'boolean') {
    record.hostOnly = obj['hostOnly'];
  }
  if (typeof obj['session'] === 'boolean') {
    record.session = obj['session'];
  }
  if (typeof obj['storeId'] === 'string') {
    record.storeId = obj['storeId'];
  }
  if (obj['partitionKey'] != null) {
    record.partitionKey = obj['partitionKey'] as string;
  }
  return record;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Parse external cookie JSON into CookieRecords. */
export function importCookies(_json: string): CookieRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(_json);
  } catch (e) {
    throw new Error(`Failed to parse cookie JSON: ${(e as Error).message}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Cookie JSON must be an array');
  }
  return parsed.map((item) => normalizeRecord(item as RawCookieObj));
}

/** Serialize cookies to Sessionist JSON (round-trips supported fields). */
export function exportCookies(_cookies: CookieRecord[]): string {
  const serialized = _cookies.map((c) => {
    const obj: Partial<Record<(typeof SUPPORTED_FIELDS)[number], unknown>> = {};
    for (const field of SUPPORTED_FIELDS) {
      const val = c[field as keyof CookieRecord];
      if (val !== undefined) {
        (obj as Record<string, unknown>)[field] = val;
      }
    }
    return obj;
  });
  return JSON.stringify(serialized);
}
