/**
 * Entitlement state — gates Pro/Team features (PRD §11).
 * The cached entitlement lives in chrome.storage.local; the source of truth is
 * the locally verified license key.
 */

import type { Entitlement } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

const FREE: Entitlement = { subjectId: 'local', tier: 'free' };

/** Current entitlement, defaulting to free. */
export async function getEntitlement(): Promise<Entitlement> {
  // TODO: read cached entitlement; fall back to FREE.
  throw new NotImplementedError('licensing/entitlement.getEntitlement');
}

/** Verify + persist a license key, returning the resulting entitlement. */
export async function activateLicense(_licenseKey: string): Promise<Entitlement> {
  throw new NotImplementedError('licensing/entitlement.activateLicense');
}

/** Begin Stripe-hosted checkout via the Cloudflare Worker. */
export async function startCheckout(): Promise<{ checkoutUrl: string }> {
  throw new NotImplementedError('licensing/entitlement.startCheckout');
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
