/**
 * cURL export (P1 / Pro — PRD §9.4).
 * Emits a -b "k=v; ..." cookie header string.
 */

import type { Profile } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export function exportCurlSnippet(_profile: Profile): string {
  throw new NotImplementedError('export/curl.exportCurlSnippet');
}
