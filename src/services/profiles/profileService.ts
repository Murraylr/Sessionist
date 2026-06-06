/**
 * Profile CRUD + organization + free-tier gating (PRD §9.2).
 *
 * Free cap is a *usage-milestone* upsell, not a hard block at save #4
 * (PRD §9.2 / decision #12). Switching among saved profiles is never throttled.
 */

import type { Profile } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export async function listProfiles(): Promise<Profile[]> {
  throw new NotImplementedError('profiles/profileService.listProfiles');
}

export async function saveCapturedProfile(_profile: Profile): Promise<Profile> {
  throw new NotImplementedError('profiles/profileService.saveCapturedProfile');
}

export async function deleteProfile(_id: string): Promise<void> {
  throw new NotImplementedError('profiles/profileService.deleteProfile');
}

export async function updateProfileMeta(
  _id: string,
  _meta: Partial<Pick<Profile, 'name' | 'projectId' | 'environment' | 'tags'>>,
): Promise<Profile> {
  throw new NotImplementedError('profiles/profileService.updateProfileMeta');
}

/** Whether saving another profile should trigger the upsell (not block it). */
export async function shouldPromptUpsell(): Promise<boolean> {
  throw new NotImplementedError('profiles/profileService.shouldPromptUpsell');
}
