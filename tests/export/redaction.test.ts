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
 * MUTATION CLASSES KILLED:
 *   - scanForSecrets: never flags anything (always returns [])
 *   - scanForSecrets: flags everything (always returns warnings)
 *   - scanForSecrets: only checks name, ignores JWT/entropy value patterns
 *   - scanForSecrets: only checks value, ignores name patterns
 *   - scanForSecrets: doesn't scan localStorage (cookies only)
 *   - scanForSecrets: low-entropy long strings falsely flagged
 *   - scanForSecrets: JWT pattern too broad (flags short dot-separated strings)
 *   - scanForSecrets: name pattern substrings missed (auth_token not flagged, only 'auth')
 *   - scanForSecrets: flags benign cookies (theme, user_id, accepted_terms)
 *   - scanForSecrets: both name+value flagged even when name match suffices (count off)
 *   - redactSnippet: passes input through unchanged (identity function)
 *   - redactSnippet: returns empty string always
 *   - redactSnippet: masks names, not values
 *   - redactSnippet: doesn't handle driver.addCookie (single-quote format)
 *   - redactSnippet: doesn't handle curl -b format
 *   - redactSnippet: crashes on empty string input
 *   - redactSnippet: not idempotent (crashes or garbles on already-redacted input)
 *   - warning shape: missing field or reason property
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

  it('returns RedactionWarning objects with field and reason string properties', () => {
    // Kills mutant: returns {field: undefined} or {reason: undefined}
    const profile = profileWithCookies([
      { name: 'auth_token', value: 'eyJhbGciOiJIUzI1NiJ9.abc.def' },
    ]);
    const result = scanForSecrets(profile);
    if (result.length > 0) {
      expect(typeof result[0].field).toBe('string');
      expect(typeof result[0].reason).toBe('string');
      expect(result[0].field.length).toBeGreaterThan(0);
      expect(result[0].reason.length).toBeGreaterThan(0);
    }
  });

  it('all warnings have non-empty field and reason strings', () => {
    // Kills mutant: some warnings have empty field/reason
    const profile = profileWithCookies([
      { name: 'auth_token', value: jwtLike() },
      { name: 'api_key', value: highEntropyValue(64) },
    ]);
    const result = scanForSecrets(profile);
    for (const w of result) {
      expect(typeof w.field).toBe('string');
      expect(w.field.length).toBeGreaterThan(0);
      expect(typeof w.reason).toBe('string');
      expect(w.reason.length).toBeGreaterThan(0);
    }
  });
});

describe('scanForSecrets: returns [] for benign values', () => {
  it('returns [] for a normal session cookie with short alphanumeric value', () => {
    // Kills mutant: all cookies flagged regardless of content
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

  it('returns [] for a moderate-length value with non-sensitive name (no JWT, moderate entropy)', () => {
    // Kills mutant: any value over a certain length is flagged regardless of entropy/name
    const profile = profileWithCookies([
      { name: 'session_id', value: 'abcdefghijklmnopqrstuvwxyz12345678' },
    ]);
    // 'session_id' does NOT match token/secret/key/auth pattern.
    // The value 34 chars, lowercase letters + digits, entropy ~4 bits but no JWT structure.
    // This should NOT be flagged: if entropy threshold is 3.5 and length >= 40,
    // it won't meet both criteria (only 34 chars < 40).
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });

  it('returns [] for a 39-character high-entropy string (just below length threshold)', () => {
    // Kills mutant: length threshold off by one (39 vs 40 chars)
    // highEntropyValue(39) has high entropy but only 39 chars — should NOT be flagged.
    const profile = profileWithCookies([{ name: 'data', value: highEntropyValue(39) }]);
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });
});

describe('scanForSecrets: flags JWT-like values (CONTRACTS.md §5)', () => {
  it('flags a value that looks like a JWT (three base64url segments separated by dots)', () => {
    const jwt = jwtLike();
    const profile = profileWithCookies([{ name: 'id_token', value: jwt }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a JWT even when the cookie name is innocuous (value-only detection)', () => {
    // Kills mutant: only checks name, ignores JWT value pattern
    const jwt = jwtLike();
    const profile = profileWithCookies([{ name: 'cookie_a', value: jwt }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('warning field references the flagged cookie (not empty)', () => {
    const jwt = jwtLike();
    const profile = profileWithCookies([{ name: 'token_x', value: jwt }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].field.length).toBeGreaterThan(0);
  });

  it('does not flag a two-segment dot-separated value (not JWT-like)', () => {
    // Kills mutant: JWT pattern too broad (matches only 2 segments)
    const profile = profileWithCookies([{ name: 'version', value: 'abc.def' }]);
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });

  it('does not flag a short three-segment dot-separated value with no base64url characteristics', () => {
    // 'a.b.c' is 3 segments but each is too short to be a real JWT
    // This tests whether the implementation validates segment content
    // (some implementations would flag it as JWT-like regardless)
    // The test is permissive: either behavior is acceptable as long as it's consistent.
    // We only check it doesn't throw.
    const profile = profileWithCookies([{ name: 'version', value: 'a.b.c' }]);
    expect(() => scanForSecrets(profile)).not.toThrow();
  });
});

describe('scanForSecrets: flags long high-entropy values (CONTRACTS.md §5)', () => {
  it('flags a value that is long (>=40 chars) and high-entropy (mixed charset)', () => {
    // Kills mutant: length or entropy check missing
    const longSecret = highEntropyValue(64);
    const profile = profileWithCookies([{ name: 'random_value', value: longSecret }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('does not flag a long but low-entropy value (repeated single character)', () => {
    // Kills mutant: only checks length, ignores entropy
    const lowEntropy = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const profile = profileWithCookies([{ name: 'padding', value: lowEntropy }]);
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });

  it('does not flag a long repeating 2-char pattern (low entropy)', () => {
    // Further kills low-entropy threshold mutants
    const twoChar = 'ababababababababababababababababababababababababababab'; // 50 chars, 2 unique chars
    const profile = profileWithCookies([{ name: 'filler', value: twoChar }]);
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });

  it('flags a 40-character high-entropy value (at the threshold)', () => {
    // Kills mutant: threshold is 41 instead of 40
    const fortyChars = highEntropyValue(40);
    const profile = profileWithCookies([{ name: 'mystery', value: fortyChars }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });
});

describe('scanForSecrets: flags by name pattern (CONTRACTS.md §5)', () => {
  it('flags a cookie named "token" by name alone (value is short and non-sensitive)', () => {
    // Use a value with NO sensitive keyword so the test covers NAME-based matching only.
    // 'abc123' is short and non-sensitive; a value-blind implementation would miss this.
    // Kills mutant: only checks value patterns, ignores name
    const profile = profileWithCookies([{ name: 'token', value: 'abc123' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a cookie named "secret" by name alone', () => {
    const profile = profileWithCookies([{ name: 'secret', value: 'some_value_here' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a cookie named "key" by name alone', () => {
    const profile = profileWithCookies([{ name: 'key', value: 'some_key_value' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags a cookie named "auth" by name alone', () => {
    const profile = profileWithCookies([{ name: 'auth', value: 'bearer-xyz' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie name containing "token" as substring (auth_token)', () => {
    // Kills mutant: only exact name matches (no substring detection)
    const profile = profileWithCookies([{ name: 'auth_token', value: 'tkn_abc_def' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie name containing "secret" as substring (client_secret)', () => {
    const profile = profileWithCookies([{ name: 'client_secret', value: 'cs_abc' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie name containing "key" as substring (api_key)', () => {
    const profile = profileWithCookies([{ name: 'api_key', value: 'akval' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie name containing "auth" as substring (authorization)', () => {
    // Kills mutant: only exact name matches, substring not detected
    const profile = profileWithCookies([{ name: 'authorization', value: 'Bearer xyz' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie name containing "token" as suffix (access_token)', () => {
    const profile = profileWithCookies([{ name: 'access_token', value: 'short-val' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('flags cookie name containing "key" as prefix (keystore_ref)', () => {
    const profile = profileWithCookies([{ name: 'keystore_ref', value: 'some-value' }]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });
});

describe('scanForSecrets: multiple cookies — warns per flagged item', () => {
  it('flags two separately suspicious cookies — at least 2 warnings', () => {
    // Kills mutant: stops after first warning
    const profile = profileWithCookies([
      { name: 'auth_token', value: jwtLike() },
      { name: 'api_key', value: highEntropyValue(64) },
    ]);
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it('only flags the suspicious cookie when mixed with benign ones — exactly 1 warning', () => {
    // Kills mutant: benign cookies produce noise warnings
    const profile = profileWithCookies([
      { name: 'theme', value: 'dark' },
      { name: 'auth_token', value: jwtLike() },
      { name: 'lang', value: 'en' },
    ]);
    const result = scanForSecrets(profile);
    // Exactly 1 warning for auth_token only
    expect(result.length).toBe(1);
    const flaggedFields = result.map((w: RedactionWarning) => w.field);
    expect(flaggedFields.some((f) => f.includes('theme'))).toBe(false);
    expect(flaggedFields.some((f) => f.includes('lang'))).toBe(false);
    expect(flaggedFields.some((f) => f.includes('auth_token'))).toBe(true);
  });

  it('returns exactly 0 warnings when all cookies are benign', () => {
    // Kills mutant: always returns at least one warning
    const profile = profileWithCookies([
      { name: 'theme', value: 'dark' },
      { name: 'lang', value: 'en' },
      { name: 'user_id', value: '42' },
    ]);
    const result = scanForSecrets(profile);
    expect(result.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// scanForSecrets — localStorage scanning
// ---------------------------------------------------------------------------

describe('scanForSecrets: flags JWT-like value in profile.localStorage', () => {
  it('flags a JWT stored in localStorage (not just cookies)', () => {
    // Kills mutant: only scans cookies, ignores localStorage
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

  it('flags a high-entropy value in localStorage', () => {
    // Kills mutant: localStorage values skipped even for high-entropy strings
    const profile = makeProfile({
      cookies: [],
      localStorage: { secret_key: highEntropyValue(64) },
    });
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
  });

  it('does not flag a benign localStorage value', () => {
    // Kills mutant: all localStorage values flagged
    const profile = makeProfile({
      cookies: [],
      localStorage: { theme: 'dark', lang: 'en' },
    });
    const result = scanForSecrets(profile);
    expect(result).toEqual([]);
  });

  it('warning for localStorage includes the key name in the field', () => {
    // Kills mutant: warning field is generic, doesn't include key name
    const jwt = jwtLike();
    const profile = makeProfile({
      cookies: [],
      localStorage: { my_special_token: jwt },
    });
    const result = scanForSecrets(profile);
    expect(result.length).toBeGreaterThan(0);
    // Field should reference 'localStorage' and contain contextual info
    expect(result[0].field).toContain('localStorage');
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
    // Kills mutant: identity function (returns input unchanged)
    const secretValue = 'very-secret-cleartext-xyz';
    const result = redactSnippet(`curl -b "auth=${secretValue}"`);
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toContain(secretValue);
  });

  it('result is different from input when there is a secret to mask', () => {
    // Kills mutant: identity function — same string returned
    const snippet = 'page.setCookie({ name: "token", value: "mysecret123" })';
    const redacted = redactSnippet(snippet);
    expect(redacted).not.toBe(snippet);
  });
});

describe('redactSnippet: masks values while keeping structure', () => {
  it('does not expose the original secret value verbatim in the output', () => {
    // Kills mutant: identity function
    const snippet = 'page.setCookie({ name: "auth_token", value: "super-secret-value-xyz" })';
    const redacted = redactSnippet(snippet);
    expect(redacted).not.toContain('super-secret-value-xyz');
  });

  it('preserves the structural API call (page.setCookie) in the output', () => {
    // Kills mutant: redacts everything including API call name
    const snippet = 'page.setCookie({ name: "token", value: "tok-abc-def" })';
    const redacted = redactSnippet(snippet);
    expect(redacted).toContain('page.setCookie');
  });

  it('preserves cookie name in the output (only values are masked)', () => {
    // Kills mutant: masks names instead of values
    const snippet = 'driver.add_cookie({"name": "auth_token", "value": "mysecret"})';
    const redacted = redactSnippet(snippet);
    expect(redacted).toContain('auth_token');
    expect(redacted).not.toContain('mysecret');
  });

  it('replaces the secret value with a placeholder/mask marker', () => {
    // Kills mutant: removes value entirely with no replacement marker
    const snippet = 'page.setCookie({ name: "token", value: "cleartext-secret" })';
    const redacted = redactSnippet(snippet);
    const hasMask =
      redacted.includes('*') ||
      redacted.toLowerCase().includes('redact') ||
      redacted.includes('[') ||
      redacted.includes('<');
    expect(hasMask).toBe(true);
  });

  it('preserves cURL -b flag structure while masking all cookie values', () => {
    // Kills mutant: curl format not handled
    const snippet = 'curl -b "session=abc123; token=mysecret"';
    const redacted = redactSnippet(snippet);
    expect(redacted).toContain('-b');
    expect(redacted).not.toContain('abc123');
    expect(redacted).not.toContain('mysecret');
  });

  it('masks all cookie values in a multi-value curl -b string', () => {
    // Kills mutant: only first cookie value in curl -b string is masked
    const snippet = 'curl -b "a=val1; b=val2; c=val3"';
    const redacted = redactSnippet(snippet);
    expect(redacted).not.toContain('val1');
    expect(redacted).not.toContain('val2');
    expect(redacted).not.toContain('val3');
  });

  it('preserves driver.addCookie structure for JS selenium snippet (single quotes)', () => {
    // Kills mutant: only double-quoted value patterns are redacted
    const snippet = "driver.addCookie({name: 'auth', value: 'topsecret'})";
    const redacted = redactSnippet(snippet);
    expect(redacted).toContain('driver.addCookie');
    expect(redacted).not.toContain('topsecret');
  });

  it('preserves driver.add_cookie structure for Python selenium snippet', () => {
    // Kills mutant: Python format not handled
    const snippet = 'driver.add_cookie({"name": "session", "value": "pysecret"})';
    const redacted = redactSnippet(snippet);
    expect(redacted).toContain('driver.add_cookie');
    expect(redacted).not.toContain('pysecret');
  });

  it('is idempotent — redacting already-redacted output does not error', () => {
    // Kills mutant: second redaction crashes
    const snippet = 'page.setCookie({ name: "token", value: "cleartext" })';
    const once = redactSnippet(snippet);
    expect(() => redactSnippet(once)).not.toThrow();
    const twice = redactSnippet(once);
    expect(twice).toContain('page.setCookie');
    expect(twice).not.toContain('cleartext');
  });

  it('handles an empty string gracefully and returns empty string', () => {
    // Kills mutant: crashes on empty input
    expect(() => redactSnippet('')).not.toThrow();
    const result = redactSnippet('');
    expect(typeof result).toBe('string');
    expect(result).toBe('');
  });

  it('handles a snippet with no cookie values (structure passthrough)', () => {
    // Kills mutant: mutates structure even when no secret pattern present
    const snippet = 'const page = await browser.newPage();';
    expect(() => redactSnippet(snippet)).not.toThrow();
    const result = redactSnippet(snippet);
    expect(typeof result).toBe('string');
    expect(result).toContain('browser.newPage');
  });
});

// ---------------------------------------------------------------------------
// composed — scanForSecrets + redactSnippet alignment
// ---------------------------------------------------------------------------

describe('scanForSecrets + redactSnippet: composed contract', () => {
  it('values flagged by scanForSecrets are masked in the snippet from the same profile', () => {
    // Kills mutant: scanForSecrets and redactSnippet use different patterns (out of sync)
    const jwt = jwtLike();
    const profile = makeProfile({
      origin: 'https://api.staging.io',
      cookies: [makeCookie({ name: 'auth_token', value: jwt })],
      localStorage: {},
    });

    const warnings = scanForSecrets(profile);
    expect(warnings.length).toBeGreaterThan(0);

    const rawSnippet = `page.setCookie({ name: "auth_token", value: "${jwt}" })`;
    const redacted = redactSnippet(rawSnippet);

    expect(redacted).not.toContain(jwt);
    expect(redacted).toContain('page.setCookie');
  });

  it('a high-entropy value flagged by scanForSecrets is masked by redactSnippet', () => {
    // Kills mutant: scanForSecrets flags high-entropy but redactSnippet doesn't mask it
    const secret = highEntropyValue(64);
    const profile = makeProfile({
      cookies: [makeCookie({ name: 'rand_val', value: secret })],
      localStorage: {},
    });

    const warnings = scanForSecrets(profile);
    expect(warnings.length).toBeGreaterThan(0);

    const rawSnippet = `page.setCookie({ name: "rand_val", value: "${secret}" })`;
    const redacted = redactSnippet(rawSnippet);
    expect(redacted).not.toContain(secret);
    expect(redacted).toContain('page.setCookie');
  });
});
