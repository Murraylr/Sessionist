/**
 * Runtime host-permission management (PRD §9.6 / §14.1).
 *
 * No <all_urls> at install. When the user acts on a site, request access for
 * that origin only, store granted origins, and allow inspect/revoke later.
 */

import { NotImplementedError } from '@/lib/result';

/** Origins the user has granted host access to. */
export async function listGrantedOrigins(): Promise<string[]> {
  throw new NotImplementedError('permissions/permissionService.listGrantedOrigins');
}

/** Prompt for host access to a single origin. Returns whether granted. */
export async function requestOrigin(_origin: string): Promise<boolean> {
  throw new NotImplementedError('permissions/permissionService.requestOrigin');
}

/** Revoke previously granted host access for an origin. */
export async function revokeOrigin(_origin: string): Promise<boolean> {
  throw new NotImplementedError('permissions/permissionService.revokeOrigin');
}

/** Whether we already hold host access for an origin. */
export async function hasOrigin(_origin: string): Promise<boolean> {
  throw new NotImplementedError('permissions/permissionService.hasOrigin');
}
