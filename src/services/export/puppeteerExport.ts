/**
 * Puppeteer export (P1 / Pro — PRD §9.4).
 * Emits a page.setCookie(...) / browser-context setup snippet.
 * CONTRACTS.md §5: API call must contain "page.setCookie("; every cookie name/value present.
 */

import type { Profile } from '@/types/models';

export function exportPuppeteerSnippet(profile: Profile): string {
  const lines: string[] = [];

  for (const cookie of profile.cookies) {
    const obj: Record<string, unknown> = {
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
    };
    lines.push(`await page.setCookie(${JSON.stringify(obj)});`);
  }

  return lines.join('\n');
}
