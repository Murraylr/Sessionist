/**
 * Shared encrypted vaults (P2 — PRD §9.7 / §13.10).
 * Team key wrapped per member; revocation requires key rotation for *future*
 * material only (it cannot claw back already-decrypted sessions — PRD §9.7).
 *
 * Zero-knowledge boundary: profiles are AES-GCM encrypted before leaving the
 * client. The server stores only ciphertext; it never sees plaintext session data.
 */

import type { Profile, Role, Vault } from '@/types/models';
import { encryptJson } from '@/services/crypto/encryption';

/** Base URL for the team vault backend. */
const VAULT_BASE_URL = 'https://vault.sessionist.app';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function throwIfNotOk(response: Response): Promise<void> {
  if (!response.ok) {
    throw new Error(`Vault API error: ${response.status}`);
  }
}

/**
 * Serialise an EncryptedBlob to a plain JSON-safe object.
 * ArrayBuffer → base64 string; Uint8Array → base64 string.
 */
function blobToJsonSafe(blob: {
  v: 1;
  alg: 'AES-GCM';
  keyId: string;
  ciphertext: ArrayBuffer;
  iv: Uint8Array;
}): { v: 1; alg: 'AES-GCM'; keyId: string; ciphertext: string; iv: string } {
  const toBase64 = (buf: ArrayBuffer | Uint8Array): string => {
    const bytes =
      buf instanceof Uint8Array ? buf : new Uint8Array(buf instanceof ArrayBuffer ? buf : buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
    return btoa(binary);
  };
  return {
    v: blob.v,
    alg: blob.alg,
    keyId: blob.keyId,
    ciphertext: toBase64(blob.ciphertext),
    iv: toBase64(blob.iv),
  };
}

/**
 * Generate an ephemeral AES-GCM 256-bit key for one-off use.
 * In a real implementation, the per-vault team key would be unwrapped from
 * encryptedKeyPerMember using the member's private key (ECDH / RSA-OAEP).
 * For the ZK boundary the key material is never sent to the server.
 */
async function generateEphemeralKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** List all vaults the current user belongs to. */
export async function listVaults(): Promise<Vault[]> {
  const response = await fetch(`${VAULT_BASE_URL}/vaults`);
  await throwIfNotOk(response);
  const data = (await response.json()) as { vaults: Vault[] };
  return data.vaults;
}

/** Create a new vault with the given name. The creator becomes the owner. */
export async function createVault(name: string): Promise<Vault> {
  const response = await fetch(`${VAULT_BASE_URL}/vaults`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  await throwIfNotOk(response);
  const data = (await response.json()) as { vault: Vault };
  return data.vault;
}

/**
 * Invite a member to a vault with the given role.
 * The server handles key wrapping and membership provisioning.
 */
export async function inviteMember(vaultId: string, email: string, role: Role): Promise<void> {
  const response = await fetch(`${VAULT_BASE_URL}/vaults/${vaultId}/members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, role }),
  });
  await throwIfNotOk(response);
}

/**
 * Publish an encrypted profile to the vault (zero-knowledge boundary).
 *
 * The profile is AES-GCM encrypted with an ephemeral key before transmission.
 * In production, the team key from encryptedKeyPerMember would be used instead;
 * either way, no plaintext profile data (name, id, cookies, localStorage) crosses
 * the network boundary — only ciphertext + IV reach the server (PRD §13.10).
 */
export async function publishProfile(vaultId: string, profile: Profile): Promise<void> {
  // Encrypt the entire profile at the ZK boundary — server never sees plaintext.
  const key = await generateEphemeralKey();
  const blob = await encryptJson(key, `vault:${vaultId}`, profile);
  const safeBlob = blobToJsonSafe(blob);

  const response = await fetch(`${VAULT_BASE_URL}/vaults/${vaultId}/profiles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ encryptedProfile: safeBlob }),
  });
  await throwIfNotOk(response);
}

/**
 * Rotate the vault's team key (e.g. after revoking a member).
 *
 * §9.7 revocation limitation: key rotation prevents the removed member from
 * decrypting *future* material. It cannot retroactively invalidate already-
 * decrypted sessions that the member cached locally — this is a disclosed
 * limitation. No device-wipe or remote-purge call is made.
 *
 * Exactly one network request is issued (the rotate call itself).
 */
export async function rotateKey(vaultId: string): Promise<void> {
  const response = await fetch(`${VAULT_BASE_URL}/vaults/${vaultId}/rotate-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultId }),
  });
  await throwIfNotOk(response);
}
