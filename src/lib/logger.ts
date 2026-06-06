/**
 * Minimal namespaced logger. Never logs cookie/storage/profile values
 * (PRD §14.3 / §15).
 *
 * Defense in depth: `meta` is scrubbed against an allowlist of known-safe,
 * structural keys before it ever reaches the console, and string values are
 * truncated. Callers should still pass only structural metadata, but a stray
 * secret won't leak even if they don't.
 */

const PREFIX = '[sessionist]';

/** Keys safe to log — counts, kinds, statuses, ids. Never values/keys/urls. */
const SAFE_KEYS = new Set([
  'type',
  'name',
  'scope',
  'store',
  'status',
  'count',
  'sizeBytes',
  'reason',
  'durationMs',
  'tabId',
  'ok',
]);

const MAX_STR = 120;

function scrub(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (!SAFE_KEYS.has(k)) {
      out[k] = '[redacted]';
      continue;
    }
    out[k] = typeof v === 'string' && v.length > MAX_STR ? `${v.slice(0, MAX_STR)}…` : v;
  }
  return out;
}

export const logger = {
  debug: (scope: string, msg: string, meta?: Record<string, unknown>) =>
    console.debug(`${PREFIX} ${scope}:`, msg, scrub(meta)),
  info: (scope: string, msg: string, meta?: Record<string, unknown>) =>
    console.info(`${PREFIX} ${scope}:`, msg, scrub(meta)),
  warn: (scope: string, msg: string, meta?: Record<string, unknown>) =>
    console.warn(`${PREFIX} ${scope}:`, msg, scrub(meta)),
  error: (scope: string, msg: string, meta?: Record<string, unknown>) =>
    console.error(`${PREFIX} ${scope}:`, msg, scrub(meta)),
};
