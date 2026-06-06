/**
 * Pre-switch safety snapshots (PRD §8 principle 5 / §9.2).
 * A switch must always leave a recoverable snapshot, even on partial failure.
 */

import type { Snapshot, SwitchResult } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

/**
 * Snapshot current supported state for an origin/domain scope. `domainScope`
 * lets a multi-domain pre-switch snapshot capture cookies across every origin
 * the profile spans (so recovery is complete), not just the active origin.
 */
export async function takeSnapshot(
  _origin: string,
  _tabId: number,
  _reason: string,
  _domainScope?: string[],
): Promise<Snapshot> {
  throw new NotImplementedError('profiles/snapshot.takeSnapshot');
}

/**
 * Re-apply a snapshot (the recovery path, PRD §8 principle 5). Reports per-store
 * results just like a switch so the UI can show exactly what was restored.
 */
export async function restoreSnapshotAsSwitch(
  _snapshotId: string,
  _tabId: number,
): Promise<SwitchResult> {
  throw new NotImplementedError('profiles/snapshot.restoreSnapshotAsSwitch');
}
