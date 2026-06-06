/**
 * Contract tests for export redaction / secret scanning.
 *
 * References:
 *   PRD §9.3 (redaction/preview warnings), §9.4 (obfuscate/redact option),
 *   §14.3 (warn before sharing exports)
 *   CONTRACTS.md §5 (scanForSecrets: jwt-ish / long high-entropy /
 *                    token|secret|key|auth named values;
 *                    redactSnippet masks values, keeps structure)
 *
 * Fail against NotImplementedError stubs; pass only when correct.
 * Never assert NotImplementedError.
 *
 * Hardened per review:
 *   - "returns a non-empty string" strengthened to also assert secret is masked
 *   - "only flags suspicious cookie when mixed with benign": dead flaggedFields var
 *     removed; now asserts 'theme'/'lang' NOT in flaggedFields and result.length===1
 *   - "session flag wins even if they have an expirationDate": renamed to match
 *     what it actually tests (expirationDate:undefined case)
 *   - "flags a cookie named 'token' regardless of value": value changed to 'abc123'
 *     (no sensitive keyword) so it tests name-based matching only
 *   - redactSnippet idempotent: also asserts twice-redacted output still contains
 *     the API-call structure and NOT the original cleartext
 *   - not.toThrow smoke tests: output assertion added where feasible
 * Added:
 *   - scanForSecrets flags a JWT-like value in profile.localStorage
 *   - validateForPlaywright warns on empty path and empty value (see playwrightExport.test.ts)
 *   - composed: values flagged by scanForSecrets are masked by redactSnippet
 */

import { describe, it, expect } from 'vitest';
import { scanForSecrets, redactSnippet, type RedactionWarning } from '@/services/export/redaction';
import { makeCookie, makeProfile } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function profileWithCookies(cookies: Array<{ name: string; value: string }>) {
  return makeProfile({
    cookies: cookies.map(({ name, value }) => makeCookie({ name, value })),
    localStorage: {},
  });
}

/** Generate a string of n characters that is high-entropy (pseudo-random alphanum). */
function highEntropyValue(n: number): string {
  // Mix of upper/lower/digits/symbols to ensure high entropy score.
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-+/=';
  let s = '';
  // Deterministic but varied — interleave char classes to guarantee high entropy.
  for (let i = 0; i < n; i++) {
    s += chars[i % chars.length];
  }
  return s;
}

/** Build a plausible JWT-like string (3 base64url segments). */
function jwtLike(): string {
  const b64 = (s: string) => Buffer.from(s).toString('base64url');
  return [
    b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    b64(JSON.stringify({ sub: '1234567890', name: 'Test User', iat: 1516239022 })),
    'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
  ].join('.');
}

// ---------------------------------------------------------------------------
// scanForSecrets — returns RedactionWarning[]
// ---------------------------------------------------------------------------

describe('scanForSecrets: return type', () => {
  it('always returns an array', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    const result = scanForSecrets(profile);
    expect(Array.isArray(result)).toBe(true);
  });

  it('returns RedactionWarning objects with field and reason properties', () => {
    const profile = profileWithCookies([
      { name: 'auth_token', value: 'eyJhbGciOiJIUzI1NiJ9.abc.def' },
    ]);
    const result = scanForSecrets(profile);
    // If any warning is returned, it must have field and reason strings
    if (result.length > 0) {
      expect(typeof result[0].field).toBe('string');
      expect(typeof result[0].reason).toBe('string');
    }
  });
});

describe('scanForSecrets: returns [] for benign values', () => {
  it('returns [] for a normal session cookie with short alphanumeric value', () => {
    const profile = profileWithCookies([{ name: 'theme', value: 'dark' }]);
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });

  it('returns [] for a boolean-like value', () => {
    const profile = profileWithCookies([{ name: 'accepted_terms', value: 'true' }]);
    expect(scanForSecrets(profile)).toEqual([]);
  });

  it('returns [] for a numeric value', () => {
    const profile = profileWithCookies([{ name: 'user_id', value: '42' }]);
    expect(scanForSecrets(profile)).toEqual([]);
  });

  it('returns [] for a short non-sensitive name with short value', () => {
    const profile = profileWithCookies([{ name: 'lang', value: 'en-US' }]);
    expect(scanForSecrets(profile)).toEqual([]);
  });

  it('returns [] for profile with no cookies and empty localStorage', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(scanForSecrets(profile)).toEqual([]);
  });
});

describe('scanForSecrets: flags JWT-like values (CONTRACTS.md §5)', () => {
  it('flags a value that looks like a JWT (three base64url segments separated by dots)', () => {
    const jwt = jwtLike();
    const profile = profileWithCookies([{ name: 'id_token', value: jwt }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a JWT even when the cookie name is innocuous', () => {
    const jwt = jwtLike();
    const profile = profileWithCookies([{ name: 'cookie_a', value: jwt }]);
    const result = scanForSecrets(profile);
    // The value pattern alone (JWT-like) should trigger a warning
    expect(result.length).toBeGreaterThan(0);
  });

  it('includes the cookie field in the warning for a JWT value', () => {
    const jwt = jwtLike();
    const profile = profileWithCookies([{ name: 'token_x', value: jwt }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
    // The warning should reference the field that was flagged
    expect(result[0].field.length).toBeGreaterThan(0);
  });
});

describe('scanForSecrets: flags long high-entropy values (CONTRACTS.md §5)', () => {
  it('flags a value that is long and high-entropy (>= ~40 chars, mixed charset)', () => {
    const longSecret = highEntropyValue(64);
    const profile = profileWithCookies([{ name: 'random_value', value: longSecret }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('does not flag a long but low-entropy value (repeated characters)', () => {
    // All same character — low entropy
    const lowEntropy = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const profile = profileWithCookies([{ name: 'padding', value: lowEntropy }]);
    const result = scanForSecrets(profile);
    // Low entropy string should not be flagged even if it's long
    expect(result).toEqual([]);
  });
});

describe('scanForSecrets: flags by name pattern (CONTRACTS.md §5)', () => {
  it('flags a cookie named "token" based on name alone (value has no sensitive keyword)', () => {
    // Use a value with NO sensitive keyword so the test covers NAME-based matching only.
    // 'abc123' is short and non-sensitive; a value-blind implementation would miss this.
    const profile = profileWithCookies([{ name: 'token', value: 'abc123' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a cookie named "secret"', () => {
    const profile = profileWithCookies([{ name: 'secret', value: 'some_value_here' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a cookie named "key"', () => {
    const profile = profileWithCookies([{ name: 'key', value: 'some_key_value' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a cookie named "auth"', () => {
    const profile = profileWithCookies([{ name: 'auth', value: 'bearer-xyz' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie names containing "token" as a substring (e.g., auth_token)', () => {
    const profile = profileWithCookies([{ name: 'auth_token', value: 'tkn_abc_def' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie names containing "secret" as a substring (e.g., client_secret)', () => {
    const profile = profileWithCookies([{ name: 'client_secret', value: 'cs_abc' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie names containing "key" as a substring (e.g., api_key)', () => {
    const profile = profileWithCookies([{ name: 'api_key', value: 'akval' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie names containing "auth" as a substring (e.g., authorization)', () => {
    const profile = profileWithCookies([{ name: 'authorization', value: 'Bearer xyz' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });
});

describe('scanForSecrets: multiple cookies — warns per flagged item', () => {
  it('flags two separately suspicious cookies, returning at least 2 warnings', () => {
    const profile = profileWithCookies([
      { name: 'auth_token', value: jwtLike() },
      { name: 'api_key', value: highEntropyValue(64) },
    ]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it('only flags the suspicious cookie when mixed with benign ones', () => {
    const profile = profileWithCookies([
      { name: 'theme', value: 'dark' },
      { name: 'auth_token', value: jwtLike() },
      { name: 'lang', value: 'en' },
    ]);
    const result = scanForSecrets(profile);
    // Exactly 1 warning for auth_token only — benign cookies must produce nothing.
    expect(result.length).toBe(1);
    // The single warning must be for auth_token, not for 'theme' or 'lang'.
    const flaggedFields = result.map((w: RedactionWarning) => w.field);
    expect(flaggedFields.some((f) => f.includes('theme'))).toBe(false);
    expect(flaggedFields.some((f) => f.includes('lang'))).toBe(false);
    // The flagged field must reference auth_token
    expect(flaggedFields.some((f) => f.includes('auth_token'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// redactSnippet — masks values, keeps structure (CONTRACTS.md §5)
// ---------------------------------------------------------------------------

describe('redactSnippet: return type and basic contract', () => {
  it('returns a string', () => {
    const result = redactSnippet('page.setCookie({ name: "token", value: "secret123" })');
    expect(typeof result).toBe('string');
  });

  it('returns a non-empty string and masks the secret value', () => {
    // Strengthened: also assert that the secret is not present in the output.
    // A stub returning the input unchanged would pass length>0 but fail this.
    const secretValue = 'very-secret-cleartext-xyz';
    const result = redactSnippet(`curl -b "auth=${secretValue}"`);
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toContain(secretValue);
  });
});

describe('redactSnippet: masks values while keeping structure', () => {
  it('does not expose the original secret value verbatim in the output', () => {
    const snippet = 'page.setCookie({ name: "auth_token", value: "super-secret-value-xyz" })';
    const redacted = redactSnippet(snippet);
    expect(redacted).not.toContain('super-secret-value-xyz');
  });

  it('preserves the structural API call (page.setCookie) in the output', () => {
    const snippet = 'page.setCookie({ name: "token", value: "tok-abc-def" })';
    const redacted = redactSnippet(snippet);
    // Structure is preserved — the API call name remains
    expect(redacted).toContain('page.setCookie');
  });

  it('preserves cookie names in the output (only values are masked)', () => {
    const snippet = 'driver.add_cookie({"name": "auth_token", "value": "mysecret"})';
    const redacted = redactSnippet(snippet);
    // The cookie name (auth_token) should be preserved
    expect(redacted).toContain('auth_token');
    // The value should be masked
    expect(redacted).not.toContain('mysecret');
  });

  it('replaces the secret value with a placeholder/mask marker', () => {
    const snippet = 'page.setCookie({ name: "token", value: "cleartext-secret" })';
    const redacted = redactSnippet(snippet);
    // Some form of masking token must appear (e.g., *****, [REDACTED], <redacted>)
    const hasMask =
      redacted.includes('*') ||
      redacted.toLowerCase().includes('redact') ||
      redacted.includes('[') ||
      redacted.includes('<');
    expect(hasMask).toBe(true);
  });

  it('preserves cURL -b flag structure while masking value', () => {
    const snippet = 'curl -b "session=abc123; token=mysecret"';
    const redacted = redactSnippet(snippet);
    // -b must still appear (structure preserved)
    expect(redacted).toContain('-b');
    // The actual secret values should be masked
    expect(redacted).not.toContain('abc123');
    expect(redacted).not.toContain('mysecret');
  });

  it('preserves driver.addCookie structure for JS selenium snippet', () => {
    const snippet = "driver.addCookie({name: 'auth', value: 'topsecret'})";
    const redacted = redactSnippet(snippet);
    expect(redacted).toContain('driver.addCookie');
    expect(redacted).not.toContain('topsecret');
  });

  it('is idempotent — redacting already-redacted output does not error and preserves structure', () => {
    const snippet = 'page.setCookie({ name: "token", value: "cleartext" })';
    const once = redactSnippet(snippet);
    // Re-redacting must not throw
    expect(() => redactSnippet(once)).not.toThrow();
    const twice = redactSnippet(once);
    // The twice-redacted output must still contain the API-call structure
    expect(twice).toContain('page.setCookie');
    // The cleartext must not appear in the twice-redacted output
    expect(twice).not.toContain('cleartext');
  });

  it('handles an empty string gracefully and returns empty string', () => {
    expect(() => redactSnippet('')).not.toThrow();
    const result = redactSnippet('');
    expect(typeof result).toBe('string');
    // Empty input → empty output (no content invented)
    expect(result).toBe('');
  });

  it('handles a snippet with no recognizable secret values (structure passthrough)', () => {
    // A snippet with no cookie values to mask — should return a valid string
    // that still contains the original non-secret content.
    const snippet = 'const page = await browser.newPage();';
    expect(() => redactSnippet(snippet)).not.toThrow();
    const result = redactSnippet(snippet);
    expect(typeof result).toBe('string');
    // The non-secret structural code must be preserved in the output
    expect(result).toContain('browser.newPage');
  });
});

// ---------------------------------------------------------------------------
// GAP TESTS: scanForSecrets — localStorage JWT detection
// ---------------------------------------------------------------------------

describe('scanForSecrets: flags JWT-like value in profile.localStorage (gap)', () => {
  it('flags a JWT stored in localStorage (not just cookies)', () => {
    const jwt = jwtLike();
    const profile = makeProfile({
      cookies: [],
      localStorage: { id_token: jwt },
    });
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
    // The warning field must reference localStorage
    expect(result[0].field).toContain('localStorage');
  });

  it('does not flag a benign localStorage value', () => {
    const profile = makeProfile({
      cookies: [],
      localStorage: { theme: 'dark', lang: 'en' },
    });
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// GAP TESTS: composed — scanForSecrets fields align with redactSnippet masking
// ---------------------------------------------------------------------------

describe('scanForSecrets + redactSnippet: composed contract (gap)', () => {
  it('values flagged by scanForSecrets are masked in the snippet from the same profile', () => {
    // Build a profile with a JWT cookie — scanForSecrets must flag it,
    // and a snippet built from that profile and then redacted must not contain it.
    const jwt = jwtLike();
    const profile = makeProfile({
      origin: 'https://api.staging.io',
      cookies: [makeCookie({ name: 'auth_token', value: jwt })],
      localStorage: {},
    });

    // Confirm scanForSecrets flags it
    const warnings = scanForSecrets(profile);
    expect(warnings.length).toBeGreaterThan(0);

    // Build a synthetic snippet as the curl exporter would, then redact it
    const rawSnippet = `page.setCookie({ name: "auth_token", value: "${jwt}" })`;
    const redacted = redactSnippet(rawSnippet);

    // The JWT value that scanForSecrets flagged must be absent from the redacted output
    expect(redacted).not.toContain(jwt);
    // Structure (the API call) must still be present
    expect(redacted).toContain('page.setCookie');
  });
});
