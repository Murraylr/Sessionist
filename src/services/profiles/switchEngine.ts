/**
 * Transaction-like profile switching (PRD §9.2 / §13.6 / decision #7).
 *
 * NOT a true atomic browser transaction. The sequence is:
 *   1. Confirm target profile (caller/UI).
 *   2. Snapshot current supported state.
 *   3. Clear supported current state for the active site / domain scope.
 *   4. Apply selected profile.
 *   5. Reload the active tab.
 *   6. Report success/failure per store — never half-switch silently.
 *
 * Implementation contract for whoever fills these in:
 *  - Host permission for the active origin must be confirmed (permissionService)
 *    before any executeScript injection, or injection throws opaquely.
 *  - Steps 4 and 5 must be strictly awaited and ordered: apply web storage, then
 *    reload. A reload firing before the injected apply resolves drops the applied
 *    state; reloading before clear/apply lets the live page re-persist stale state.
 *  - Web storage is active-origin only (see captureService); cookies cover the
 *    domainScope. Report non-active origins as not-captured/applied.
 */

import type { SwitchResult } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

/** Full clear-then-apply switch. Always produces a recoverable snapshot. */
export async function switchToProfile(_profileId: string, _tabId: number): Promise<SwitchResult> {
  throw new NotImplementedError('profiles/switchEngine.switchToProfile');
}

/** Additive apply: restore a profile without clearing current state (§9.2). */
export async function restoreAdditive(_profileId: string, _tabId: number): Promise<SwitchResult> {
  throw new NotImplementedError('profiles/switchEngine.restoreAdditive');
}

/** Warn if other same-origin tabs are open and could race the switch (§13.6). */
export async function findConflictingTabs(
  _origin: string,
  _activeTabId: number,
): Promise<number[]> {
  throw new NotImplementedError('profiles/switchEngine.findConflictingTabs');
}
