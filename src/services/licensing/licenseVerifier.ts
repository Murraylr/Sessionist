/**
 * Offline license verification (PRD §13.8 / decision #3).
 *
 * The Cloudflare Worker mints an Ed25519-signed license key after Stripe
 * checkout. The extension verifies it locally with a public key baked into the
 * build (WXT_LICENSE_PUBLIC_KEY). No license DB for MVP.
 *
 * Key format (see tests/CONTRACTS.md §7):
 *   base64url(JSON payload) + "." + base64url(ed25519 signature over payload bytes)
 *
 * Honest framing (PRD §13.8): the gate is removable since the core is
 * source-available. Ed25519 makes keys unforgeable, not the client untamperable.
 * Do not build anti-piracy machinery around this.
 */

import type { Entitlement } from '@/types/models';

// Public key (base64, raw/SPKI) used to verify license signatures. Defaults to
// the value baked in at build time; `setLicensePublicKey` is the seam used by
// the build and by tests to inject a key.
const buildEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
let publicKeyBase64 = buildEnv?.WXT_LICENSE_PUBLIC_KEY ?? '';

export function setLicensePublicKey(base64: string): void {
  publicKeyBase64 = base64;
}

export function getLicensePublicKey(): string {
  return publicKeyBase64;
}

/** Verify an Ed25519-signed license key and decode its entitlement payload. */
export async function verifyLicenseKey(licenseKey: string): Promise<Entitlement | null> {
  try {
    // 1. Split into exactly two segments
    const parts = licenseKey.split('.');
    if (parts.length !== 2) return null;

    const [payloadB64u, sigB64u] = parts;
    if (!payloadB64u || !sigB64u) return null;

    // 2. Decode payload bytes (base64url)
    let payloadBytes: Uint8Array;
    let sigBytes: Uint8Array;
    try {
      payloadBytes = new Uint8Array(Buffer.from(payloadB64u, 'base64url'));
      sigBytes = new Uint8Array(Buffer.from(sigB64u, 'base64url'));
    } catch {
      return null;
    }

    // 3. Validate base64url strictness: reject standard base64 with +, /, = characters
    if (/[+/=]/.test(sigB64u) || /[+/=]/.test(payloadB64u)) return null;

    // 4. Signature must be exactly 64 bytes for Ed25519
    if (sigBytes.length !== 64) return null;

    // 5. Parse the payload JSON
    let payload: Record<string, unknown>;
    try {
      const json = new TextDecoder().decode(payloadBytes);
      const parsed = JSON.parse(json);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      payload = parsed as Record<string, unknown>;
    } catch {
      return null;
    }

    // 6. Validate tier field — must be 'pro'
    if (payload['tier'] !== 'pro') return null;

    // 7. Import the public key (base64 standard of raw 32-byte Ed25519 key)
    if (!publicKeyBase64) return null;
    let rawPubBytes: Uint8Array;
    try {
      rawPubBytes = new Uint8Array(Buffer.from(publicKeyBase64, 'base64'));
    } catch {
      return null;
    }
    if (rawPubBytes.length !== 32) return null;

    let pubKey: CryptoKey;
    try {
      pubKey = await crypto.subtle.importKey(
        'raw',
        // as BufferSource: TS 5.7 lib.dom rejects Uint8Array<ArrayBufferLike>.
        rawPubBytes as BufferSource,
        { name: 'Ed25519' },
        false,
        ['verify'],
      );
    } catch {
      return null;
    }

    // 8. Verify the Ed25519 signature over the UTF-8 payload bytes (not the base64url string)
    let valid: boolean;
    try {
      valid = await crypto.subtle.verify(
        'Ed25519',
        pubKey,
        sigBytes as BufferSource,
        payloadBytes as BufferSource,
      );
    } catch {
      return null;
    }
    if (!valid) return null;

    // 9. Check expiry — validUntil must be in the future if present
    const validUntil = payload['validUntil'];
    if (validUntil !== undefined) {
      if (typeof validUntil !== 'string') return null;
      const expiry = new Date(validUntil).getTime();
      if (isNaN(expiry) || expiry <= Date.now()) return null;
    }

    // 10. Build and return the Entitlement (strip payload-only fields like issuedAt)
    const subjectId = payload['subjectId'];
    if (typeof subjectId !== 'string') return null;

    const entitlement: Entitlement = {
      subjectId,
      tier: 'pro',
    };
    if (validUntil !== undefined) {
      entitlement.validUntil = validUntil as string;
    }

    return entitlement;
  } catch {
    return null;
  }
}
