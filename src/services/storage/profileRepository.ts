/**
 * Persistence for profiles & snapshots.
 *
 * Profiles are encrypted at rest (PRD §9.8 / §13.5) before hitting IndexedDB.
 * Size is tracked so we can warn before saving very large profiles (§13.4).
 */

import type { Profile, Snapshot } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export async function listProfiles(): Promise<Profile[]> {
  throw new NotImplementedError('storage/profileRepo.listProfiles');
}

export async function getProfile(_id: string): Promise<Profile | undefined> {
  throw new NotImplementedError('storage/profileRepo.getProfile');
}

export async function saveProfile(_profile: Profile): Promise<void> {
  // TODO: encrypt blob, track sizeBytes, warn on quota (PRD §13.4).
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

/** Best-effort serialized-size estimate for quota warnings. */
export function estimateSizeBytes(_profile: Profile): number {
  throw new NotImplementedError('storage/profileRepo.estimateSizeBytes');
}
