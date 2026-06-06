/**
 * Selenium export (P1 / Pro — PRD §9.4).
 * Emits driver.add_cookie(...) for Python or JS.
 */

import type { Profile } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export function exportSeleniumSnippet(_profile: Profile, _lang: 'python' | 'js'): string {
  throw new NotImplementedError('export/selenium.exportSeleniumSnippet');
}
