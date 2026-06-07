/**
 * Entitlement state — gates Pro/Team features (PRD §11).
 * The cached entitlement lives in chrome.storage.local; the source of truth is
 * the locally verified license key.
 *
 * SECURITY DESIGN (CONTRACTS §8):
 * getEntitlement() re-verifies the persisted signed licenseKey string on every
 * read. This means a hand-edited cached tier object in chrome.storage cannot
 * grant pro: without a valid signed key that passes Ed25519 signature
 * verification, getEntitlement always returns the free default.
 */

import type { Entitlement } from '@/types/models';
import { verifyLicenseKey } from '@/services/licensing/licenseVerifier';

// Storage keys
const LICENSE_KEY_STORAGE_KEY = 'licenseKey';

// Default free entitlement
const FREE: Entitlement = { subjectId: 'local', tier: 'free' };

// Worker URL for checkout (configured at build time via WXT_CHECKOUT_WORKER_URL)
const buildEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
const CHECKOUT_WORKER_URL = buildEnv?.WXT_CHECKOUT_WORKER_URL ?? 'https://checkout.sessionist.example';

/**
 * Current entitlement, defaulting to free.
 *
 * Re-verifies the persisted signed license key on every read (CONTRACTS §8).
 * A tampered cached entitlement object in storage cannot grant pro because
 * the tier is derived exclusively from verifyLicenseKey(), never from the
 * stored entitlement object directly.
 */
export async function getEntitlement(): Promise<Entitlement> {
  try {
    const raw = await chrome.storage.local.get(LICENSE_KEY_STORAGE_KEY);
    const storedKey = raw[LICENSE_KEY_STORAGE_KEY];

    // Must be a non-empty string to be considered
    if (typeof storedKey !== 'string' || storedKey.length === 0) {
      return FREE;
    }

    // Re-verify the signed key string — this is the critical anti-tamper step.
    // Even if someone edits chrome.storage to set entitlement.tier='pro',
    // we only grant pro when this call returns a non-null Entitlement.
    const verified = await verifyLicenseKey(storedKey);
    if (!verified) {
      return FREE;
    }

    return verified;
  } catch {
    return FREE;
  }
}

/**
 * Verify + persist a license key, returning the resulting entitlement.
 * An invalid key rejects (throws) and does NOT persist pro.
 */
export async function activateLicense(licenseKey: string): Promise<Entitlement> {
  // Verify first — never persist unless verification passes
  const verified = await verifyLicenseKey(licenseKey);

  if (!verified) {
    throw new Error('Invalid license key');
  }

  // Persist the raw signed key string (not just the entitlement object).
  // getEntitlement() will re-verify this key on every read.
  await chrome.storage.local.set({ [LICENSE_KEY_STORAGE_KEY]: licenseKey });

  return verified;
}

/**
 * Begin Stripe-hosted checkout via the Cloudflare Worker.
 * POSTs to the worker /checkout endpoint and returns the { checkoutUrl }.
 */
export async function startCheckout(): Promise<{ checkoutUrl: string }> {
  const url = `${CHECKOUT_WORKER_URL}/checkout`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Checkout request failed: ${response.status}`);
  }

  const data = (await response.json()) as { checkoutUrl: string };
  return { checkoutUrl: data.checkoutUrl };
}

/** Pure predicate: which tiers unlock paid features. */
export function isPaidTier(tier: Entitlement['tier']): boolean {
  return tier === 'pro' || tier === 'team';
}

/** Convenience gate used by UI/services. */
export async function hasPro(): Promise<boolean> {
  const e = await getEntitlement().catch(() => FREE);
  return isPaidTier(e.tier);
}
