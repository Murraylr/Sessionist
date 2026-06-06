/**
 * cURL export (P1 / Pro — PRD §9.4).
 * Emits a -b "k=v; ..." cookie header string.
 * CONTRACTS.md §5: joined as "name=value; name2=value2"; URL from profile.origin.
 */

import type { Profile } from '@/types/models';

export function exportCurlSnippet(profile: Profile): string {
  const cookieStr = profile.cookies
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  return `curl -b "${cookieStr}" "${profile.origin}"`;
}
