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
import { NotImplementedError } from '@/lib/result';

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
export async function verifyLicenseKey(_licenseKey: string): Promise<Entitlement | null> {
  // TODO: split on '.', base64url-decode payload + signature, crypto.subtle.verify
  // with the imported Ed25519 public key (publicKeyBase64); return the entitlement
  // (or null on bad signature / expired validUntil).
  void publicKeyBase64;
  throw new NotImplementedError('licensing/verifier.verifyLicenseKey');
}
