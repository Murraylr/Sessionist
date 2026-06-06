/**
 * Persistence for profiles & snapshots.
 *
 * Profiles are encrypted at rest (PRD §9.8 / §13.5) before hitting IndexedDB.
 * Size is tracked so we can warn before saving very large profiles (§13.4).
 */

import type { Profile, Snapshot } from '@/types/models';
import { NotImplementedError, UserFacingError } from '@/lib/result';

/** Storage quota thresholds (PRD §13.4). Soft warn, then a hard cap. */
export const PROFILE_WARN_BYTES = 1_000_000; // ~1 MB — surface a warning
export const PROFILE_MAX_BYTES = 5_000_000; // ~5 MB — refuse to save

export type QuotaStatus = 'ok' | 'warn' | 'over';

export async function listProfiles(): Promise<Profile[]> {
  throw new NotImplementedError('storage/profileRepo.listProfiles');
}

export async function getProfile(_id: string): Promise<Profile | undefined> {
  throw new NotImplementedError('storage/profileRepo.getProfile');
}

export async function saveProfile(profile: Profile): Promise<void> {
  // Quota gate is real (PRD §13.4): refuse to persist an over-cap profile with a
  // clear, user-facing error rather than failing opaquely deeper in storage.
  if (quotaStatus(profile) === 'over') {
    throw new UserFacingError('Profile is too large to save');
  }
  // TODO: encrypt blob, persist, track sizeBytes.
  throw new NotImplementedError('storage/profileRepo.saveProfile');
}

export async function deleteProfile(_id: string): Promise<void> {
  throw new NotImplementedError('storage/profileRepo.deleteProfile');
}

export async function listSnapshots(): Promise<Snapshot[]> {
  throw new NotImplementedError('storage/profileRepo.listSnapshots');
}

export async function saveSnapshot(_snapshot: Snapshot): Promise<void> {
  throw new NotImplementedError('storage/profileRepo.saveSnapshot');
}

export async function getSnapshot(_id: string): Promise<Snapshot | undefined> {
  throw new NotImplementedError('storage/profileRepo.getSnapshot');
}

/** Best-effort serialized-size estimate for quota warnings (real, pure). */
export function estimateSizeBytes(profile: Profile): number {
  return new TextEncoder().encode(JSON.stringify(profile)).length;
}

/** Quota status for a profile: ok / warn (>1MB) / over (>5MB) — PRD §13.4. */
export function quotaStatus(profile: Profile): QuotaStatus {
  const bytes = estimateSizeBytes(profile);
  if (bytes > PROFILE_MAX_BYTES) return 'over';
  if (bytes > PROFILE_WARN_BYTES) return 'warn';
  return 'ok';
}
