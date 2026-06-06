/**
 * Netscape cookies.txt import/export (P1, PRD §9.1 / §17 fast-follow).
 * Pull into MVP only if needed for first-launch import parity.
 *
 * Format: tab-separated columns per cookie line
 *   domain  includeSubdomains  path  secure  expires  name  value
 *
 * HttpOnly cookies are prefixed with "#HttpOnly_" on the line.
 * Comment lines (starting with "#" but not "#HttpOnly_") are ignored.
 */

import type { CookieRecord } from '@/types/models';

const HEADER = '# Netscape HTTP Cookie File';
const HTTPONLY_PREFIX = '#HttpOnly_';

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function exportNetscape(cookies: CookieRecord[]): string {
  const lines: string[] = [HEADER];
  for (const c of cookies) {
    const includeSubdomains = c.domain.startsWith('.') ? 'TRUE' : 'FALSE';
    const secure = c.secure ? 'TRUE' : 'FALSE';
    const expires = c.expirationDate != null ? String(Math.floor(c.expirationDate)) : '0';
    const dataLine = [c.domain, includeSubdomains, c.path, secure, expires, c.name, c.value].join(
      '\t',
    );
    if (c.httpOnly) {
      lines.push(HTTPONLY_PREFIX + dataLine);
    } else {
      lines.push(dataLine);
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export function importNetscape(text: string): CookieRecord[] {
  if (!text) return [];
  const lines = text.split('\n');
  const results: CookieRecord[] = [];

  for (let rawLine of lines) {
    // Trim trailing whitespace (but not leading — #HttpOnly_ prefix must be preserved)
    rawLine = rawLine.trimEnd();
    if (!rawLine) continue; // skip blank lines

    let httpOnly = false;
    let dataLine = rawLine;

    if (rawLine.startsWith(HTTPONLY_PREFIX)) {
      httpOnly = true;
      dataLine = rawLine.slice(HTTPONLY_PREFIX.length);
    } else if (rawLine.startsWith('#')) {
      continue; // regular comment line — skip
    }

    const cols = dataLine.split('\t');
    if (cols.length < 7) continue; // malformed — skip

    const [domainRaw, includeSubdomains, path, secureStr, expiresStr, name, value] = cols as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];

    // Handle domain: if includeSubdomains=TRUE and domain lacks a leading dot, add one
    let domain = domainRaw;
    if (includeSubdomains === 'TRUE' && !domain.startsWith('.')) {
      domain = '.' + domain;
    }

    const secure = secureStr === 'TRUE';
    const expires = parseInt(expiresStr, 10);

    const record: CookieRecord = {
      name,
      value: value ?? '',
      domain,
      path,
      secure,
      httpOnly,
      sameSite: 'unspecified',
    };

    // expires=0 means session cookie
    if (expires !== 0 && !isNaN(expires)) {
      record.expirationDate = expires;
    }

    results.push(record);
  }

  return results;
}
