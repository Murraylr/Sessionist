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
    const profile = profileWith({ name: 'c', value: 'v', domain: 'api.example.com' });
    const snippet = exportPuppeteerSnippet(profile);
    expect(snippet).toContain('api.example.com');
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
    const profile = profileWith({ name: 's', value: 'v' });
    const snippet = exportSeleniumSnippet(profile, 'python');
    // Python Selenium uses add_cookie, not addCookie
    expect(snippet).not.toContain('addCookie(');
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
    const profile = profileWith({ name: 's', value: 'v' });
    const snippet = exportSeleniumSnippet(profile, 'js');
    expect(snippet).not.toContain('add_cookie(');
  });
});

describe('exportSeleniumSnippet: python and js outputs differ from each other', () => {
  it('python and js snippets are distinct strings', () => {
    const profile = profileWith({ name: 'c', value: 'v' });
    const python = exportSeleniumSnippet(profile, 'python');
    const js = exportSeleniumSnippet(profile, 'js');
    // The two dialects must produce different output — they are not the same API
    expect(python).not.toBe(js);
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
    const profile = profileWith({ name: 'a', value: 'alpha' }, { name: 'b', value: 'beta' });
    const snippet = exportCurlSnippet(profile);
    // CONTRACTS.md §5: cURL joins cookies as "name=value; name2=value2"
    expect(snippet).toContain('a=alpha; b=beta');
  });

  it('formats each cookie as name=value', () => {
    const profile = profileWith({ name: 'myKey', value: 'myVal' });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('myKey=myVal');
  });

  it('wraps the cookie string in quotes in the -b argument', () => {
    const profile = profileWith({ name: 'k', value: 'v' });
    const snippet = exportCurlSnippet(profile);
    // The -b "k=v" value must be quoted so it works in a shell
    expect(snippet).toMatch(/-b\s+"[^"]+"/);
  });

  it('three cookies are joined by exactly "; " between each pair', () => {
    const profile = profileWith(
      { name: 'x', value: '1' },
      { name: 'y', value: '2' },
      { name: 'z', value: '3' },
    );
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('x=1; y=2; z=3');
  });
});

describe('exportCurlSnippet: edge cases', () => {
  it('handles a single cookie without trailing separator', () => {
    const profile = profileWith({ name: 'only', value: 'one' });
    const snippet = exportCurlSnippet(profile);
    // Should not have a trailing "; " after the single cookie
    expect(snippet).not.toMatch(/only=one;\s*"/);
  });

  it('handles zero cookies without throwing', () => {
    const profile = makeProfile({ cookies: [], localStorage: {} });
    expect(() => exportCurlSnippet(profile)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// exportCurlSnippet: request URL uses profile.origin (REAL BUG GUARD)
// ---------------------------------------------------------------------------

describe('exportCurlSnippet: request URL comes from profile.origin', () => {
  it('includes profile.origin in the snippet URL (not a hardcoded fallback)', () => {
    // This test pins that the implementation uses profile.origin as the URL target.
    // A hardcoded "example.com" would fail this assertion.
    const profile = makeProfile({
      origin: 'https://api.staging.io',
      cookies: [makeCookie({ name: 'sess', value: 'tok' })],
      localStorage: {},
    });
    const snippet = exportCurlSnippet(profile);
    expect(snippet).toContain('https://api.staging.io');
  });

  it('two profiles with different origins produce snippets with different URLs', () => {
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
    // Each snippet must target its own origin
    expect(snippet1).toContain('https://app.production.com');
    expect(snippet2).toContain('https://dev.internal.io');
    // And must NOT contain the other's origin
    expect(snippet1).not.toContain('https://dev.internal.io');
    expect(snippet2).not.toContain('https://app.production.com');
  });
});
