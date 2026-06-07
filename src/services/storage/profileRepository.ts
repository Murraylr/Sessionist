/**
 * Persistence for profiles & snapshots.
 *
 * Profiles are encrypted at rest (PRD §9.8 / §13.5) before hitting IndexedDB.
 * Size is tracked so we can warn before saving very large profiles (§13.4).
 */

import type { Profile, Snapshot } from '@/types/models';
import { UserFacingError } from '@/lib/result';
import { encryptJson, decryptJson } from '@/services/crypto/encryption';
import type { EncryptedBlob } from '@/services/crypto/encryption';
import { getOrCreateDataKey } from '@/services/crypto/keyManager';
import {
  getBlob,
  putBlob,
  deleteBlob,
  listKeys,
  STORE_PROFILES,
  STORE_SNAPSHOTS,
} from '@/services/storage/db';

/** Storage quota thresholds (PRD §13.4). Soft warn, then a hard cap. */
export const PROFILE_WARN_BYTES = 1_000_000; // ~1 MB — surface a warning
export const PROFILE_MAX_BYTES = 5_000_000; // ~5 MB — refuse to save

export type QuotaStatus = 'ok' | 'warn' | 'over';

// ---------------------------------------------------------------------------
// EncryptedBlob ↔ ArrayBuffer serialization
//
// EncryptedBlob has:
//   v: 1 (number)
//   alg: 'AES-GCM' (string)
//   keyId: string
//   ciphertext: ArrayBuffer
//   iv: Uint8Array (12 bytes)
//
// We serialize as JSON where ArrayBuffer/Uint8Array fields are base64-encoded.
// The outer JSON is then UTF-8 encoded to an ArrayBuffer for IDB storage.
// ---------------------------------------------------------------------------

interface SerializedEncryptedBlob {
  v: 1;
  alg: 'AES-GCM';
  keyId: string;
  /** base64-encoded ciphertext */
  ciphertext: string;
  /** base64-encoded iv (12 bytes) */
  iv: string;
}

function base64Encode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Decode(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function serializeBlob(blob: EncryptedBlob): ArrayBuffer {
  const serialized: SerializedEncryptedBlob = {
    v: blob.v,
    alg: blob.alg,
    keyId: blob.keyId,
    ciphertext: base64Encode(blob.ciphertext),
    iv: base64Encode(blob.iv),
  };
  return new TextEncoder().encode(JSON.stringify(serialized)).buffer;
}

function deserializeBlob(buf: ArrayBuffer): EncryptedBlob {
  const json = new TextDecoder().decode(buf);
  const parsed: SerializedEncryptedBlob = JSON.parse(json);
  const ivBuf = base64Decode(parsed.iv);
  return {
    v: parsed.v,
    alg: parsed.alg,
    keyId: parsed.keyId,
    ciphertext: base64Decode(parsed.ciphertext),
    iv: new Uint8Array(ivBuf),
  };
}

// ---------------------------------------------------------------------------
// Key ID helper — stable per session
// ---------------------------------------------------------------------------

const KEY_ID = 'data-key-v1';

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export async function listProfiles(): Promise<Profile[]> {
  const keys = await listKeys(STORE_PROFILES);
  const profiles: Profile[] = [];
  for (const key of keys) {
    const profile = await getProfile(key);
    if (profile !== undefined) {
      profiles.push(profile);
    }
  }
  return profiles;
}

export async function getProfile(id: string): Promise<Profile | undefined> {
  const raw = await getBlob(STORE_PROFILES, id);
  if (raw === undefined) return undefined;

  try {
    const blob = deserializeBlob(raw);
    const key = await getOrCreateDataKey();
    const decrypted = await decryptJson<Profile>(key, blob, id);
    return decrypted;
  } catch {
    // Corrupt or unrecognized blob — return undefined rather than throwing.
    return undefined;
  }
}

export async function saveProfile(profile: Profile): Promise<void> {
  // Quota gate (PRD §13.4 / CONTRACTS §11): refuse to persist an OVER-cap
  // profile with a clear, user-facing error. A 'warn'-level profile is saved
  // normally — the soft cap only surfaces a UI warning (callers read
  // quotaStatus()), it never blocks the save. Only 'over' refuses.
  if (quotaStatus(profile) === 'over') {
    throw new UserFacingError('Profile is too large to save');
  }

  const key = await getOrCreateDataKey();
  const sizeBytes = estimateSizeBytes(profile);
  const profileWithSize: Profile = { ...profile, sizeBytes };
  const blob = await encryptJson(key, KEY_ID, profileWithSize, profile.id);
  const serialized = serializeBlob(blob);
  await putBlob(STORE_PROFILES, profile.id, serialized);
}

export async function deleteProfile(id: string): Promise<void> {
  await deleteBlob(STORE_PROFILES, id);
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

export async function listSnapshots(): Promise<Snapshot[]> {
  const keys = await listKeys(STORE_SNAPSHOTS);
  const snapshots: Snapshot[] = [];
  for (const key of keys) {
    const snap = await getSnapshot(key);
    if (snap !== undefined) {
      snapshots.push(snap);
    }
  }
  return snapshots;
}

export async function saveSnapshot(snapshot: Snapshot): Promise<void> {
  const key = await getOrCreateDataKey();
  const blob = await encryptJson(key, KEY_ID, snapshot, snapshot.id);
  const serialized = serializeBlob(blob);
  await putBlob(STORE_SNAPSHOTS, snapshot.id, serialized);
}

export async function getSnapshot(id: string): Promise<Snapshot | undefined> {
  const raw = await getBlob(STORE_SNAPSHOTS, id);
  if (raw === undefined) return undefined;

  try {
    const blob = deserializeBlob(raw);
    const key = await getOrCreateDataKey();
    const decrypted = await decryptJson<Snapshot>(key, blob, id);
    return decrypted;
  } catch {
    // Corrupt or unrecognized blob — return undefined rather than throwing.
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Size estimation + quota
// ---------------------------------------------------------------------------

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
