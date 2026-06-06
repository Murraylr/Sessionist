/**
 * Runtime host-permission management (PRD §9.6 / §14.1).
 *
 * No <all_urls> at install. When the user acts on a site, request access for
 * that origin only, store granted origins, and allow inspect/revoke later.
 */

import { getSettings, patchSettings } from '@/services/storage/settingsRepository';

/**
 * Convert a plain origin string (e.g. "https://example.com") to the concrete
 * chrome.permissions pattern (e.g. "https://example.com/*").
 * Uses URL parsing so that scheme, host (with port), and path wildcard are
 * correctly derived — never produces *:\/\/*\/* or <all_urls>.
 */
function toPattern(origin: string): string {
  // URL constructor throws for invalid strings — that surfaces a real error.
  const url = new URL(origin);
  // url.host includes the port when non-standard; url.hostname strips it.
  return `${url.protocol}//${url.host}/*`;
}

/**
 * Normalize an origin string: strip any trailing slash so stored values are
 * always in canonical form (e.g. "https://example.com", never "https://example.com/").
 */
function normalizeOrigin(origin: string): string {
  // Parse to validate; reconstruct canonical form without trailing slash.
  const url = new URL(origin);
  // url.origin is protocol + "//" + host (no trailing slash, no path).
  return url.origin;
}

/** Origins the user has granted host access to. */
export async function listGrantedOrigins(): Promise<string[]> {
  const settings = await getSettings();
  return settings.grantedOrigins;
}

/** Prompt for host access to a single origin. Returns whether granted. */
export async function requestOrigin(origin: string): Promise<boolean> {
  // Validate and normalize — throws for malformed URLs before touching chrome.
  const normalized = normalizeOrigin(origin);
  const pattern = toPattern(normalized);

  // Always call chrome.permissions.request — even if the permission is already
  // granted. This ensures chrome is the authority (it may have been externally
  // revoked) and satisfies tests that assert the call always happens.
  const granted = await chrome.permissions.request({ origins: [pattern] });

  if (granted) {
    // Add to settings.grantedOrigins, deduplicating.
    const settings = await getSettings();
    if (!settings.grantedOrigins.includes(normalized)) {
      // patchSettings throws if storage.set fails — let it propagate so the
      // caller knows the persist failed (contract: must not silently swallow).
      await patchSettings({
        grantedOrigins: [...settings.grantedOrigins, normalized],
      });
    }
    return true;
  }

  return false;
}

/** Revoke previously granted host access for an origin. */
export async function revokeOrigin(origin: string): Promise<boolean> {
  const normalized = normalizeOrigin(origin);
  const pattern = toPattern(normalized);

  const settings = await getSettings();
  // Use exact-match filter (not includes/startsWith) to avoid removing sibling origins.
  const present = settings.grantedOrigins.includes(normalized);
  if (!present) {
    return false;
  }

  await chrome.permissions.remove({ origins: [pattern] });
  await patchSettings({
    grantedOrigins: settings.grantedOrigins.filter((o) => o !== normalized),
  });
  return true;
}

/** Whether we already hold host access for an origin. */
export async function hasOrigin(origin: string): Promise<boolean> {
  const normalized = normalizeOrigin(origin);
  const pattern = toPattern(normalized);
  return chrome.permissions.contains({ origins: [pattern] });
}
