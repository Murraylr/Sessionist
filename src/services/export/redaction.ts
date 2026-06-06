/**
 * Redaction / preview warnings for exports (PRD §9.3 / §9.4 / §14.3).
 * Exports contain secrets — warn before clipboard/file, offer obfuscation.
 */

import type { Profile } from '@/types/models';

export interface RedactionWarning {
  field: string;
  reason: string;
}

// ---------------------------------------------------------------------------
// Secret detection helpers
// ---------------------------------------------------------------------------

/**
 * Compute Shannon entropy (bits per character) for a string.
 * Low entropy means repetitive/predictable content.
 */
function shannonEntropy(s: string): number {
  if (s.length === 0) return 0;
  const freq = new Map<string, number>();
  for (const ch of s) {
    freq.set(ch, (freq.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of freq.values()) {
    const p = count / s.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Return true if the value looks like a JWT (3 base64url segments separated by dots).
 * Each segment must be at least 4 characters long (avoids 'a.b.c').
 */
function isJwtLike(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  // Each segment must be non-trivially long base64url-ish content.
  return parts.every((p) => p.length >= 4 && /^[A-Za-z0-9_+/=-]+$/.test(p));
}

/**
 * Return true if the value is long (>= 40 chars) and high-entropy (>= 3.5 bits/char).
 * CONTRACTS.md §5: "long high-entropy" detection.
 */
function isHighEntropyLong(value: string): boolean {
  if (value.length < 40) return false;
  return shannonEntropy(value) >= 3.5;
}

/**
 * Return true if the name contains a sensitive keyword substring.
 * CONTRACTS.md §5: token|secret|key|auth named values.
 */
function hasSensitiveName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes('token') ||
    lower.includes('secret') ||
    lower.includes('key') ||
    lower.includes('auth')
  );
}

/** Flag values that look like secrets so the UI can warn before sharing. */
export function scanForSecrets(profile: Profile): RedactionWarning[] {
  const warnings: RedactionWarning[] = [];

  // Scan cookies.
  for (const cookie of profile.cookies) {
    const { name, value } = cookie;
    let flagged = false;

    // Name-based detection (by name alone, regardless of value).
    if (hasSensitiveName(name)) {
      warnings.push({
        field: `cookie:${name}`,
        reason: `Cookie name "${name}" matches a sensitive pattern (token/secret/key/auth).`,
      });
      flagged = true;
    }

    // Value-based detection (JWT or high-entropy) — only if not already flagged.
    if (!flagged) {
      if (isJwtLike(value)) {
        warnings.push({
          field: `cookie:${name}`,
          reason: `Cookie "${name}" value looks like a JWT (three base64url segments).`,
        });
      } else if (isHighEntropyLong(value)) {
        warnings.push({
          field: `cookie:${name}`,
          reason: `Cookie "${name}" value is long and high-entropy — possible secret.`,
        });
      }
    }
  }

  // Scan localStorage.
  for (const [key, value] of Object.entries(profile.localStorage)) {
    let flagged = false;

    if (hasSensitiveName(key)) {
      warnings.push({
        field: `localStorage:${key}`,
        reason: `localStorage key "${key}" matches a sensitive pattern (token/secret/key/auth).`,
      });
      flagged = true;
    }

    if (!flagged) {
      if (isJwtLike(value)) {
        warnings.push({
          field: `localStorage:${key}`,
          reason: `localStorage key "${key}" value looks like a JWT.`,
        });
      } else if (isHighEntropyLong(value)) {
        warnings.push({
          field: `localStorage:${key}`,
          reason: `localStorage key "${key}" value is long and high-entropy — possible secret.`,
        });
      }
    }
  }

  return warnings;
}

// ---------------------------------------------------------------------------
// Redaction helpers
// ---------------------------------------------------------------------------

const MASK = '[REDACTED]';

/**
 * Mask sensitive values in a snippet for safe sharing (Pro, PRD §9.4).
 *
 * Handles:
 *   - page.setCookie({ ..., value: "..." })   (double quotes)
 *   - driver.addCookie({ ..., value: '...' }) (single quotes)
 *   - driver.add_cookie({ ..., "value": "..." })
 *   - curl -b "name=value; name2=value2"
 *
 * Rules: names are preserved, values are masked.
 */
export function redactSnippet(snippet: string): string {
  if (snippet === '') return '';

  let result = snippet;

  // Mask "value": "..." and "value": '...' (JSON-style dict entries, double or single quotes for value).
  // Covers driver.add_cookie({"name": "...", "value": "..."}) style.
  result = result.replace(/"value"\s*:\s*"([^"]*)"/g, `"value": "${MASK}"`);
  result = result.replace(/"value"\s*:\s*'([^']*)'/g, `"value": '${MASK}'`);

  // Mask value: "..." and value: '...' (JS object literal style).
  // Covers page.setCookie({ name: "...", value: "..." }) and
  //         driver.addCookie({name: '...', value: '...'}).
  result = result.replace(/\bvalue\s*:\s*"([^"]*)"/g, `value: "${MASK}"`);
  result = result.replace(/\bvalue\s*:\s*'([^']*)'/g, `value: '${MASK}'`);

  // Mask curl -b "name=value; name2=value2" — replace each =<value> in the cookie string.
  // The cookie string is everything inside the outer quotes after -b.
  result = result.replace(/(-b\s+")([^"]*)(")/g, (_match, prefix, cookieStr, suffix) => {
    const maskedCookies = cookieStr
      .split('; ')
      .map((pair: string) => {
        const eqIdx = pair.indexOf('=');
        if (eqIdx === -1) return pair;
        const name = pair.slice(0, eqIdx);
        return `${name}=${MASK}`;
      })
      .join('; ');
    return `${prefix}${maskedCookies}${suffix}`;
  });

  return result;
}
