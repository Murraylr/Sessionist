/**
 * At-rest encryption for profile blobs (PRD §9.8 / §13.5).
 * WebCrypto AES-GCM only — no third-party crypto, no remote code (PRD §14.2).
 */

export interface EncryptedBlob {
  /** Format version, so the on-disk shape can evolve. */
  v: 1;
  /** Algorithm tag (only AES-GCM today). */
  alg: 'AES-GCM';
  /** Which key encrypted this — needed for the MVP-key -> passphrase-key
   *  migration and future rotation (PRD §13.5). */
  keyId: string;
  /** AES-GCM ciphertext. */
  ciphertext: ArrayBuffer;
  /** 96-bit IV, unique per encryption. */
  iv: Uint8Array;
}

const enc = new TextEncoder();

/**
 * Encrypt a JSON-serializable value. `aad` (Additional Authenticated Data, e.g.
 * the record id) binds the blob to its record so it cannot be swapped between
 * records undetected.
 */
export async function encryptJson(
  key: CryptoKey,
  keyId: string,
  value: unknown,
  aad?: string,
): Promise<EncryptedBlob> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = enc.encode(JSON.stringify(value));
  const params: AesGcmParams = { name: 'AES-GCM', iv };
  if (aad !== undefined) {
    params.additionalData = enc.encode(aad);
  }
  const ciphertext = await globalThis.crypto.subtle.encrypt(params, key, plaintext);
  return { v: 1, alg: 'AES-GCM', keyId, ciphertext, iv };
}

export async function decryptJson<T>(
  key: CryptoKey,
  blob: EncryptedBlob,
  aad?: string,
): Promise<T> {
  // Defensive guard: fail closed with a clear error rather than passing
  // corrupted data to crypto.subtle.decrypt.
  const ctTag = Object.prototype.toString.call(blob.ciphertext);
  const isBuffer = ctTag === '[object ArrayBuffer]' || ArrayBuffer.isView(blob.ciphertext);
  if (!isBuffer) {
    throw new Error(
      `decryptJson: blob.ciphertext must be an ArrayBuffer or ArrayBufferView, got ${ctTag}`,
    );
  }
  if (!(blob.iv instanceof Uint8Array) || blob.iv.byteLength !== 12) {
    throw new Error(
      `decryptJson: blob.iv must be a 12-byte Uint8Array (AES-GCM 96-bit IV), got byteLength=${(blob.iv as Uint8Array | undefined)?.byteLength ?? 'n/a'}`,
    );
  }

  // `as BufferSource`: TS 5.7's lib.dom types Uint8Array as Uint8Array<ArrayBufferLike>
  // (ArrayBufferLike includes SharedArrayBuffer), which it rejects for BufferSource.
  // The IV is always ArrayBuffer-backed at runtime.
  const params: AesGcmParams = { name: 'AES-GCM', iv: blob.iv as BufferSource };
  if (aad !== undefined) {
    params.additionalData = enc.encode(aad);
  }
  const plaintext = await globalThis.crypto.subtle.decrypt(params, key, blob.ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}
