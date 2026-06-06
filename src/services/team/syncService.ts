/**
 * Zero-knowledge cloud sync (P2 — PRD §9.7 / §13.10).
 * The server stores ciphertext only. To make "server never sees plaintext" a
 * type guarantee, the network boundary accepts/returns EncryptedBlobs — plaintext
 * Profiles are encrypted strictly before this layer and decrypted strictly after.
 */

import type { EncryptedBlob } from '@/services/crypto/encryption';
import { NotImplementedError } from '@/lib/result';

/** Upload already-encrypted profile blobs. Cannot receive plaintext by design. */
export async function pushEncryptedProfiles(_blobs: EncryptedBlob[]): Promise<void> {
  throw new NotImplementedError('team/sync.pushEncryptedProfiles');
}

/** Download ciphertext blobs; decryption happens in the caller, locally. */
export async function pullEncryptedProfiles(): Promise<EncryptedBlob[]> {
  throw new NotImplementedError('team/sync.pullEncryptedProfiles');
}
