/**
 * Contract tests for automation-export snippet generators.
 *
 * References:
 *   PRD §9.4 (Puppeteer/Selenium/cURL P1 exports)
 *   CONTRACTS.md §5 (authoritative: API call substrings, cURL join format,
 *                    Python vs JS selenium difference)
 *
 * Fail against NotImplementedError stubs; pass only when correct.
 * Never assert NotImplementedError.
 *
 * MUTATION CLASSES KILLED:
 *   - puppeteer: wrong API call name (browser.setCookie, page.addCookie, etc.)
 *   - puppeteer: cookies/values missing from output
 *   - puppeteer: domain missing from output
 *   - puppeteer: each cookie not getting its own setCookie call
 *   - selenium python: wrong API (addCookie instead of add_cookie)
 *   - selenium python: True/False rendered as true/false (JS style)
 *   - selenium js: wrong API (add_cookie instead of addCookie)
 *   - selenium js: true/false rendered as True/False (Python style)
 *   - selenium: both dialects produce identical output
 *   - curl: cookies joined without separator or with wrong separator (;  vs '; ')
 *   - curl: URL is hardcoded / does not use profile.origin
 *   - curl: -b flag missing or cookies unquoted
 *   - curl: trailing separator after single cookie
 *   - all: zero-cookie case throws instead of returning gracefully
 */

import { describe, it, expect } from 'vitest';
import { exportPuppeteerSnippet } from '@/services/export/puppeteerExport';
import { exportSeleniumSnippet } from '@/services/export/seleniumExport';
import { exportCurlSnippet } from '@/services/export/curlExport';
import { makeCookie, makeProfile } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a profile with explicit cookie list and no localStorage noise. */
function profileWith(...cookies: Parameters<typeof makeCookie>[0][]) {
  return makeProfile({
    cookies: cookies.map((c) => makeCookie(c)),
    localStorage: {},
  });
}

// ---------------------------------------------------------------------------
// exportPuppeteerSnippet (CONTRACTS.md §5)
// ---------------------------------------------------------------------------

describe('exportPuppeteerSnippet: output is a string', () => {
  it('returns a string', () => {
    const snippet = exportPuppeteerSnippet(makeProfile());
    expect(typeof snippet).toBe('string');
    expect(snippet.length).toBeGreaterThan(0);
  });
});

describe('exportPuppeteerSnippet: contains every cookie name and value', () => {
  it('includes the cookie name in the snippet', () => {
    const profile = profileWith({ name: 'auth_token', value: 'tok-abc' });
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).toContain('auth_token');
  });

  it('includes the cookie value in the snippet', () => {
    const profile = profileWith({ name: 'auth_token', value: 'tok-abc' });
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).toContain('tok-abc');
  });

  it('includes all cookie names when there are multiple cookies', () => {
    const profile = profileWith(
      { name: 'session', value: 's1' },
      { name: 'csrf', value: 'c1' },
      { name: 'user_id', value: 'u999' },
    );
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).toContain('session');
    expect(snippet).toContain('csrf');
    expect(snippet).toContain('user_id');
  });

  it('includes all cookie values when there are multiple cookies', () => {
    const profile = profileWith({ name: 'session', value: 's1' }, { name: 'csrf', value: 'c1' });
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).toContain('s1');
    expect(snippet).toContain('c1');
  });
});

describe('exportPuppeteerSnippet: uses the correct Puppeteer API call', () => {
  it('contains the page.setCookie( API call substring (CONTRACTS.md §5)', () => {
    const profile = profileWith({ name: 'sess', value: 'xyz' });
    const snippet = exportPuppeteerSnippet(profile);
    // CONTRACTS.md §5: correct API call substring
    expect(snippet).toContain('page.setCookie(');
  });

  it('does not use a wrong API like browser.setCookie or page.addCookie', () => {
    // Kills mutant: wrong API name
    const profile = profileWith({ name: 'sess', value: 'xyz' });
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).not.toContain('browser.setCookie');
    expect(snippet).not.toContain('page.addCookie');
    expect(snippet).not.toContain('page.setcookie');
  });

  it('each cookie in a multi-cookie profile gets its own setCookie call', () => {
    // Kills mutant: all cookies merged into one call
    const profile = profileWith(
      { name: 'a', value: '1' },
      { name: 'b', value: '2' },
      { name: 'c', value: '3' },
    );
    const snippet = exportPuppeteerSnippet(profile);
    const count = (snippet.match(/setCookie\(/g) ?? []).length;
    expect(count).toBe(3);
  });
});

describe('exportPuppeteerSnippet: edge cases', () => {
  it('handles a profile with no cookies without throwing', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(() => exportPuppeteerSnippet(profile)).not.toThrow();
  });

  it('produces a string even for zero cookies', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    const snippet = exportPuppeteerSnippet(profile);
    expect(typeof snippet).toBe('string');
  });

  it('includes cookie domain in the snippet (Puppeteer setCookie takes a full cookie object)', () => {
    // Kills mutant: domain omitted from setCookie call
    const profile = profileWith({ name: 'c', value: 'v', domain: 'api.example.com' });
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).toContain('api.example.com');
  });

  it('does not include the same cookie name more than once', () => {
    // Kills mutant: each cookie emitted twice
    const profile = profileWith({ name: 'unique_cookie', value: 'unique_value' });
    const snippet = exportPuppeteerSnippet(profile);
    const nameCount = (snippet.match(/unique_cookie/g) ?? []).length;
    expect(nameCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// exportSeleniumSnippet — Python dialect (CONTRACTS.md §5)
// ---------------------------------------------------------------------------

describe('exportSeleniumSnippet(python): output is a string', () => {
  it('returns a string for python lang', () => {
    const snippet = exportSeleniumSnippet(makeProfile(), 'python');
    expect(typeof snippet).toBe('string');
    expect(snippet.length).toBeGreaterThan(0);
  });
});

describe('exportSeleniumSnippet(python): contains every cookie name and value', () => {
  it('includes the cookie name', () => {
    const profile = profileWith({ name: 'access_token', value: 'at-123' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('access_token');
  });

  it('includes the cookie value', () => {
    const profile = profileWith({ name: 'access_token', value: 'at-123' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('at-123');
  });

  it('includes all names and values for multiple cookies', () => {
    const profile = profileWith({ name: 'a', value: 'alpha' }, { name: 'b', value: 'beta' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('a');
    expect(snippet).toContain('alpha');
    expect(snippet).toContain('b');
    expect(snippet).toContain('beta');
  });
});

describe('exportSeleniumSnippet(python): uses the correct Selenium API call', () => {
  it('contains driver.add_cookie( (CONTRACTS.md §5)', () => {
    const profile = profileWith({ name: 's', value: 'v' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    // CONTRACTS.md §5: python dialect uses driver.add_cookie(
    expect(snippet).toContain('driver.add_cookie(');
  });

  it('does not use the JS-style addCookie API', () => {
    // Kills mutant: python uses addCookie (JS style) instead of add_cookie
    const profile = profileWith({ name: 's', value: 'v' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).not.toContain('addCookie(');
  });

  it('each cookie gets its own add_cookie call', () => {
    // Kills mutant: all cookies batched into one call
    const profile = profileWith({ name: 'a', value: '1' }, { name: 'b', value: '2' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    const count = (snippet.match(/add_cookie\(/g) ?? []).length;
    expect(count).toBe(2);
  });
});

describe('exportSeleniumSnippet(python): Python boolean syntax (True/False not true/false)', () => {
  it('uses Python True (capital T) for httpOnly=true', () => {
    // Kills mutant: Python snippet uses JavaScript-style "true" (lowercase)
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: true, secure: false });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('True');
    expect(snippet).not.toContain(': true');
  });

  it('uses Python False (capital F) for httpOnly=false', () => {
    // Kills mutant: JavaScript-style "false" (lowercase)
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: false, secure: true });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('False');
    expect(snippet).not.toContain(': false');
  });

  it('uses Python True for secure=true', () => {
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: false, secure: true });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('True');
  });

  it('uses Python False for secure=false', () => {
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: true, secure: false });
    const snippet = exportSeleniumSnippet(profile, 'python');
    expect(snippet).toContain('False');
  });
});

describe('exportSeleniumSnippet(python): edge cases', () => {
  it('handles zero cookies without throwing', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(() => exportSeleniumSnippet(profile, 'python')).not.toThrow();
  });

  it('produces a string for zero cookies', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(typeof exportSeleniumSnippet(profile, 'python')).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// exportSeleniumSnippet — JS dialect (CONTRACTS.md §5)
// ---------------------------------------------------------------------------

describe('exportSeleniumSnippet(js): output is a string', () => {
  it('returns a string for js lang', () => {
    const snippet = exportSeleniumSnippet(makeProfile(), 'js');
    expect(typeof snippet).toBe('string');
    expect(snippet.length).toBeGreaterThan(0);
  });
});

describe('exportSeleniumSnippet(js): contains every cookie name and value', () => {
  it('includes the cookie name', () => {
    const profile = profileWith({ name: 'refresh_token', value: 'rt-999' });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).toContain('refresh_token');
  });

  it('includes the cookie value', () => {
    const profile = profileWith({ name: 'refresh_token', value: 'rt-999' });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).toContain('rt-999');
  });
});

describe('exportSeleniumSnippet(js): uses the correct JS Selenium API call', () => {
  it('contains driver.addCookie( (CONTRACTS.md §5 — Python vs JS differ)', () => {
    const profile = profileWith({ name: 's', value: 'v' });
    const snippet = exportSeleniumSnippet(profile, 'js');
    // CONTRACTS.md §5: "selenium python vs js differ appropriately"
    // JS WebDriverJS uses driver.addCookie, Python uses driver.add_cookie
    expect(snippet).toContain('driver.addCookie(');
  });

  it('does not use the Python-style add_cookie API', () => {
    // Kills mutant: JS dialect uses add_cookie (Python style)
    const profile = profileWith({ name: 's', value: 'v' });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).not.toContain('add_cookie(');
  });

  it('each cookie gets its own addCookie call', () => {
    // Kills mutant: all cookies batched
    const profile = profileWith({ name: 'a', value: '1' }, { name: 'b', value: '2' });
    const snippet = exportSeleniumSnippet(profile, 'js');
    const count = (snippet.match(/addCookie\(/g) ?? []).length;
    expect(count).toBe(2);
  });
});

describe('exportSeleniumSnippet(js): JS boolean syntax (true/false not True/False)', () => {
  it('uses JS true (lowercase) for httpOnly=true', () => {
    // Kills mutant: JS snippet uses Python-style "True" (uppercase)
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: true, secure: false });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).toContain('true');
    expect(snippet).not.toContain('True');
  });

  it('uses JS false (lowercase) for httpOnly=false', () => {
    // Kills mutant: Python-style "False" (uppercase)
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: false, secure: true });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).toContain('false');
    expect(snippet).not.toContain('False');
  });

  it('uses JS true for secure=true', () => {
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: false, secure: true });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).toContain('true');
    expect(snippet).not.toContain('True');
  });

  it('uses JS false for secure=false', () => {
    const profile = profileWith({ name: 'c', value: 'v', httpOnly: true, secure: false });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).toContain('false');
    expect(snippet).not.toContain('False');
  });
});

describe('exportSeleniumSnippet(js): edge cases', () => {
  it('handles zero cookies without throwing', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(() => exportSeleniumSnippet(profile, 'js')).not.toThrow();
  });

  it('produces a string for zero cookies', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(typeof exportSeleniumSnippet(profile, 'js')).toBe('string');
  });
});

describe('exportSeleniumSnippet: python and js outputs differ from each other', () => {
  it('python and js snippets are distinct strings', () => {
    // Kills mutant: same output regardless of lang parameter
    const profile = profileWith({ name: 'c', value: 'v' });
    const python = exportSeleniumSnippet(profile, 'python');
    const js = exportSeleniumSnippet(profile, 'js');
    expect(python).not.toBe(js);
  });

  it('python snippet contains add_cookie and js snippet does not', () => {
    // Kills mutant: both use same API method name
    const profile = profileWith({ name: 'c', value: 'v' });
    const python = exportSeleniumSnippet(profile, 'python');
    const js = exportSeleniumSnippet(profile, 'js');
    expect(python).toContain('add_cookie');
    expect(js).not.toContain('add_cookie');
  });

  it('js snippet contains addCookie and python snippet does not', () => {
    // Kills mutant: both use same API method name
    const profile = profileWith({ name: 'c', value: 'v' });
    const python = exportSeleniumSnippet(profile, 'python');
    const js = exportSeleniumSnippet(profile, 'js');
    expect(js).toContain('addCookie');
    expect(python).not.toContain('addCookie');
  });
});

// ---------------------------------------------------------------------------
// exportCurlSnippet (CONTRACTS.md §5)
// ---------------------------------------------------------------------------

describe('exportCurlSnippet: output is a string', () => {
  it('returns a string', () => {
    const snippet = exportCurlSnippet(makeProfile());
    expect(typeof snippet).toBe('string');
    expect(snippet.length).toBeGreaterThan(0);
  });
});

describe('exportCurlSnippet: contains every cookie name and value', () => {
  it('includes the cookie name', () => {
    const profile = profileWith({ name: 'sess_id', value: 'sid-abc' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('sess_id');
  });

  it('includes the cookie value', () => {
    const profile = profileWith({ name: 'sess_id', value: 'sid-abc' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('sid-abc');
  });

  it('includes all cookie names for multiple cookies', () => {
    const profile = profileWith(
      { name: 'token', value: 't1' },
      { name: 'user', value: 'u1' },
      { name: 'pref', value: 'p1' },
    );
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('token');
    expect(snippet).toContain('user');
    expect(snippet).toContain('pref');
  });

  it('includes all cookie values for multiple cookies', () => {
    const profile = profileWith({ name: 'token', value: 't1' }, { name: 'user', value: 'u1' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('t1');
    expect(snippet).toContain('u1');
  });
});

describe('exportCurlSnippet: correct cURL API shape (CONTRACTS.md §5)', () => {
  it('contains curl and the -b flag', () => {
    const profile = profileWith({ name: 'c', value: 'v' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('curl');
    expect(snippet).toContain('-b');
  });

  it('joins cookies with "; " (semicolon-space) in the -b cookie string', () => {
    // CONTRACTS.md §5: cURL joins cookies as "name=value; name2=value2"
    // Kills mutant: joined with ";" (no space), " " (space only), or "&" etc.
    const profile = profileWith({ name: 'a', value: 'alpha' }, { name: 'b', value: 'beta' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('a=alpha; b=beta');
  });

  it('formats each cookie as name=value', () => {
    // Kills mutant: "name: value" colon format or "name==value" double-equals
    const profile = profileWith({ name: 'myKey', value: 'myVal' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('myKey=myVal');
  });

  it('wraps the cookie string in quotes in the -b argument', () => {
    // Kills mutant: -b argument is unquoted (breaks for values with spaces)
    const profile = profileWith({ name: 'k', value: 'v' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toMatch(/-b\s+"[^"]+"/);
  });

  it('three cookies are joined by exactly "; " between each pair', () => {
    // Kills mutant: separator wrong or missing for 3+ cookie case
    const profile = profileWith(
      { name: 'x', value: '1' },
      { name: 'y', value: '2' },
      { name: 'z', value: '3' },
    );
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('x=1; y=2; z=3');
  });

  it('does not use semicolon-without-space between cookies', () => {
    // Kills mutant: joins with ";" instead of "; "
    const profile = profileWith({ name: 'a', value: '1' }, { name: 'b', value: '2' });
    const snippet = exportCurlSnippet(profile);
    // Must not have "a=1;b" (no space after semicolon) inside the cookie string
    expect(snippet).not.toMatch(/a=1;b=2/);
  });
});

describe('exportCurlSnippet: edge cases', () => {
  it('handles a single cookie without trailing separator', () => {
    // Kills mutant: single cookie followed by trailing "; " or ";"
    const profile = profileWith({ name: 'only', value: 'one' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).not.toMatch(/only=one;\s*"/);
  });

  it('handles zero cookies without throwing', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(() => exportCurlSnippet(profile)).not.toThrow();
  });

  it('produces a string for zero cookies', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(typeof exportCurlSnippet(profile)).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// exportCurlSnippet: request URL uses profile.origin (REAL BUG GUARD)
// ---------------------------------------------------------------------------

describe('exportCurlSnippet: request URL comes from profile.origin', () => {
  it('includes profile.origin in the snippet URL (not a hardcoded fallback)', () => {
    // Kills mutant: hardcoded URL like "example.com" or empty
    const profile = makeProfile({
      origin: 'https://api.staging.io',
      cookies: [makeCookie({ name: 'sess', value: 'tok' })],
      localStorage: {},
    });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('https://api.staging.io');
  });

  it('two profiles with different origins produce snippets with different URLs', () => {
    // Kills mutant: hardcoded origin
    const profile1 = makeProfile({
      origin: 'https://app.production.com',
      cookies: [makeCookie({ name: 'auth', value: 'v1' })],
      localStorage: {},
    });
    const profile2 = makeProfile({
      origin: 'https://dev.internal.io',
      cookies: [makeCookie({ name: 'auth', value: 'v1' })],
      localStorage: {},
    });
    const snippet1 = exportCurlSnippet(profile1);
    const snippet2 = exportCurlSnippet(profile2);
    expect(snippet1).toContain('https://app.production.com');
    expect(snippet2).toContain('https://dev.internal.io');
    expect(snippet1).not.toContain('https://dev.internal.io');
    expect(snippet2).not.toContain('https://app.production.com');
  });

  it('does not use a hardcoded example.com URL', () => {
    // Kills mutant: default implementation uses 'https://example.com' hardcoded
    const profile = makeProfile({
      origin: 'https://my-unique-staging-server.net',
      cookies: [makeCookie({ name: 'c', value: 'v' })],
      localStorage: {},
    });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('https://my-unique-staging-server.net');
    expect(snippet).not.toContain('https://example.com');
  });
});
