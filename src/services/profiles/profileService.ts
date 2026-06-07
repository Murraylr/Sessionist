/**
 * Profile CRUD + organization + free-tier gating (PRD §9.2).
 *
 * Free cap is a *usage-milestone* upsell, not a hard block at save #4
 * (PRD §9.2 / decision #12). Switching among saved profiles is never throttled.
 */

import type { Profile } from '@/types/models';
import {
  listProfiles as repoListProfiles,
  getProfile as repoGetProfile,
  saveProfile as repoSaveProfile,
  deleteProfile as repoDeleteProfile,
  estimateSizeBytes,
} from '@/services/storage/profileRepository';
import { getSettings } from '@/services/storage/settingsRepository';
import { UserFacingError } from '@/lib/result';

export async function listProfiles(): Promise<Profile[]> {
  return repoListProfiles();
}

export async function saveCapturedProfile(profile: Profile): Promise<Profile> {
  const sizeBytes = estimateSizeBytes(profile);
  const profileWithSize: Profile = { ...profile, sizeBytes };
  await repoSaveProfile(profileWithSize);
  return profileWithSize;
}

export async function deleteProfile(id: string): Promise<void> {
  await repoDeleteProfile(id);
}

export async function updateProfileMeta(
  id: string,
  meta: Partial<Pick<Profile, 'name' | 'projectId' | 'environment' | 'tags'>>,
): Promise<Profile> {
  const existing = await repoGetProfile(id);
  if (existing === undefined) {
    // UserFacingError so the router forwards a useful message to the UI
    // (sanitizeError only passes UserFacingError/NotImplementedError messages).
    throw new UserFacingError(`Profile not found: ${id}`);
  }
  const updated: Profile = {
    ...existing,
    ...meta,
    updatedAt: new Date().toISOString(),
  };
  await repoSaveProfile(updated);
  return updated;
}

/** Whether saving another profile should trigger the upsell (not block it). */
export async function shouldPromptUpsell(): Promise<boolean> {
  const [profiles, settings] = await Promise.all([repoListProfiles(), getSettings()]);
  return profiles.length >= settings.freeProfileLimit;
}
