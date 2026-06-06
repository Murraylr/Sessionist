/**
 * Selenium export (P1 / Pro — PRD §9.4).
 * Emits driver.add_cookie(...) for Python or driver.addCookie(...) for JS.
 * CONTRACTS.md §5: Python uses True/False booleans; JS uses true/false.
 */

import type { Profile } from '@/types/models';

function pyBool(v: boolean): string {
  return v ? 'True' : 'False';
}

function jsBool(v: boolean): string {
  return v ? 'true' : 'false';
}

export function exportSeleniumSnippet(profile: Profile, lang: 'python' | 'js'): string {
  const lines: string[] = [];

  if (lang === 'python') {
    for (const cookie of profile.cookies) {
      // Python dict literal with Python booleans.
      const dictStr = `{"name": "${cookie.name}", "value": "${cookie.value}", "domain": "${cookie.domain}", "path": "${cookie.path}", "httpOnly": ${pyBool(cookie.httpOnly)}, "secure": ${pyBool(cookie.secure)}}`;
      lines.push(`driver.add_cookie(${dictStr})`);
    }
  } else {
    for (const cookie of profile.cookies) {
      // JS object literal with JS booleans.
      const objStr = `{name: "${cookie.name}", value: "${cookie.value}", domain: "${cookie.domain}", path: "${cookie.path}", httpOnly: ${jsBool(cookie.httpOnly)}, secure: ${jsBool(cookie.secure)}}`;
      lines.push(`driver.addCookie(${objStr});`);
    }
  }

  return lines.join('\n');
}
