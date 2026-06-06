/**
 * Offline license verification (PRD §13.8 / decision #3).
 *
 * The Cloudflare Worker mints an Ed25519-signed license key after Stripe
 * checkout. The extension verifies it locally with a public key baked into the
 * build (WXT_LICENSE_PUBLIC_KEY). No license DB for MVP.
 *
 * Honest framing (PRD §13.8): the gate is removable since the core is
 * source-available. Ed25519 makes keys unforgeable, not the client untamperable.
 * Do not build anti-piracy machinery around this.
 */

import type { Entitlement } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

/** Verify an Ed25519-signed license key and decode its entitlement payload. */
export async function verifyLicenseKey(_licenseKey: string): Promise<Entitlement | null> {
  // TODO: crypto.subtle.verify with the baked-in public key.
  throw new NotImplementedError('licensing/verifier.verifyLicenseKey');
}
