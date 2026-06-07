/**
 * Zero-knowledge cloud sync (P2 — PRD §9.7 / §13.10).
 * The server stores ciphertext only. To make "server never sees plaintext" a
 * type guarantee, the network boundary accepts/returns EncryptedBlobs — plaintext
 * Profiles are encrypted strictly before this layer and decrypted strictly after.
 */

import type { EncryptedBlob } from '@/services/crypto/encryption';

/** Base URL for the team sync backend. */
const SYNC_BASE_URL = 'https://sync.sessionist.app';

// ---------------------------------------------------------------------------
// Serialisation helpers (base64 ↔ binary)
// ---------------------------------------------------------------------------

function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function fromBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function fromBase64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Serialise an EncryptedBlob to a JSON-safe object (ArrayBuffer/Uint8Array → base64). */
function blobToJsonSafe(blob: EncryptedBlob): {
  v: 1;
  alg: 'AES-GCM';
  keyId: string;
  ciphertext: string;
  iv: string;
} {
  return {
    v: blob.v,
    alg: blob.alg,
    keyId: blob.keyId,
    ciphertext: toBase64(blob.ciphertext),
    iv: toBase64(blob.iv),
  };
}

/** Deserialise a server-side JSON blob (base64 strings → ArrayBuffer / Uint8Array). */
function blobFromJsonSafe(raw: {
  v: 1;
  alg: 'AES-GCM';
  keyId: string;
  ciphertext: string;
  iv: string;
}): EncryptedBlob {
  return {
    v: raw.v,
    alg: raw.alg,
    keyId: raw.keyId,
    ciphertext: fromBase64ToArrayBuffer(raw.ciphertext),
    iv: fromBase64ToUint8Array(raw.iv),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Upload already-encrypted profile blobs. Cannot receive plaintext by design. */
export async function pushEncryptedProfiles(blobs: EncryptedBlob[]): Promise<void> {
  const safeBlobs = blobs.map(blobToJsonSafe);
  const response = await fetch(`${SYNC_BASE_URL}/profiles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blobs: safeBlobs }),
  });
  if (!response.ok) {
    throw new Error(`Sync push failed: ${response.status}`);
  }
}

/** Download ciphertext blobs; decryption happens in the caller, locally. */
export async function pullEncryptedProfiles(): Promise<EncryptedBlob[]> {
  const response = await fetch(`${SYNC_BASE_URL}/profiles`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Sync pull failed: ${response.status}`);
  }
  const data = (await response.json()) as {
    blobs: Array<{ v: 1; alg: 'AES-GCM'; keyId: string; ciphertext: string; iv: string }>;
  };
  return (data.blobs ?? []).map(blobFromJsonSafe);
}
