/**
 * Puppeteer export (P1 / Pro — PRD §9.4).
 * Emits a page.setCookie(...) / browser-context setup snippet.
 */

import type { Profile } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export function exportPuppeteerSnippet(_profile: Profile): string {
  throw new NotImplementedError('export/puppeteer.exportPuppeteerSnippet');
}
