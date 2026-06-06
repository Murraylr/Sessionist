/**
 * Paywall / upsell (PRD §10 flow 5 / §11). One-time Pro purchase via
 * Stripe-hosted Checkout. Triggered at usage milestones, not as a hard block.
 */

import React, { useEffect } from 'react';
import { Panel, Button } from '@/ui/components/primitives';
import { useBackground } from '@/ui/hooks/useBackground';
import { trackAsync } from '@/services/telemetry/telemetry';

const PRO_FEATURES = [
  // §19 wording: never claim "unlimited" without a storage/quota qualifier.
  'Unlimited profiles (subject to local storage)',
  'Project / environment profile sets',
  'Bulk export & saved export presets',
  'Puppeteer / Selenium / cURL exports',
  'Redacted sharing snippets',
  'Passphrase lock & larger local vault handling',
];

export function UpgradeView() {
  const { call, loading, error } = useBackground();

  useEffect(() => {
    trackAsync('paywall_view');
  }, []);

  const checkout = async () => {
    const res = await call({ type: 'entitlement/startCheckout' });
    if (res?.checkoutUrl) {
      trackAsync('upgrade');
      chrome.tabs.create({ url: res.checkoutUrl });
    }
  };

  return (
    <Panel title="Sessionist Pro — $29 one-time">
      <p className="text-sm text-gray-500 mb-3">
        Core cookie editing stays free forever. Pro unlocks scale and power workflows.
      </p>
      <ul className="space-y-1 mb-4">
        {PRO_FEATURES.map((f) => (
          <li key={f} className="text-sm flex gap-2">
            <span className="text-brand">✓</span>
            {f}
          </li>
        ))}
      </ul>
      <Button variant="primary" onClick={checkout} disabled={loading}>
        {loading ? 'Opening checkout…' : 'Upgrade to Pro'}
      </Button>
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </Panel>
  );
}
