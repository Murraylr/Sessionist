/**
 * Shared encrypted vaults (P2 — PRD §9.7 / §13.10).
 * Team key wrapped per member; revocation requires key rotation for *future*
 * material only (it cannot claw back already-decrypted sessions — PRD §9.7).
 */

import type { Profile, Role, Vault } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export async function listVaults(): Promise<Vault[]> {
  throw new NotImplementedError('team/vault.listVaults');
}

export async function createVault(_name: string): Promise<Vault> {
  throw new NotImplementedError('team/vault.createVault');
}

export async function inviteMember(_vaultId: string, _email: string, _role: Role): Promise<void> {
  throw new NotImplementedError('team/vault.inviteMember');
}

export async function publishProfile(_vaultId: string, _profile: Profile): Promise<void> {
  throw new NotImplementedError('team/vault.publishProfile');
}

/** Rotate the team key (e.g. after revoking a member). */
export async function rotateKey(_vaultId: string): Promise<void> {
  throw new NotImplementedError('team/vault.rotateKey');
}
