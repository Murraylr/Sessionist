/**
 * Settings (PRD §9.8 cross-cutting): theme (P1), telemetry opt-in (off by
 * default), passphrase lock (P1), entitlement status, and license activation.
 */

import React, { useEffect, useState } from 'react';
import { Panel, Button } from '@/ui/components/primitives';
import { useBackground } from '@/ui/hooks/useBackground';
import { useStore } from '@/state/store';
import type { AppSettings } from '@/services/storage/settingsRepository';

export function SettingsView() {
  const { call, loading, error } = useBackground();
  const entitlement = useStore((s) => s.entitlement);
  const setEntitlement = useStore((s) => s.setEntitlement);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const setView = useStore((s) => s.setView);
  const [licenseKey, setLicenseKey] = useState('');

  useEffect(() => {
    call({ type: 'entitlement/get' }).then((e) => e && setEntitlement(e));
    call({ type: 'settings/get' }).then((s) => s && setSettings(s));
  }, [call, setEntitlement, setSettings]);

  const patch = async (p: Partial<AppSettings>) => {
    const next = await call({ type: 'settings/patch', patch: p });
    if (next) setSettings(next);
  };

  return (
    <Panel title="Settings">
      <div className="space-y-5 text-sm">
        <div>
          <p className="font-medium">Plan</p>
          <p className="text-gray-500">Current tier: {entitlement?.tier ?? 'free'}</p>
          <div className="flex gap-2 mt-2">
            <label className="sr-only" htmlFor="license-key">
              License key
            </label>
            <input
              id="license-key"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value)}
              placeholder="Paste Pro license key…"
              className="flex-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
            />
            <Button
              variant="primary"
              disabled={loading || !licenseKey}
              onClick={async () => {
                const e = await call({ type: 'entitlement/activate', licenseKey });
                if (e) setEntitlement(e);
              }}
            >
              Activate
            </Button>
          </div>
        </div>

        <div>
          <label className="font-medium block" htmlFor="theme-select">
            Theme
          </label>
          <select
            id="theme-select"
            value={settings?.theme ?? 'system'}
            onChange={(e) => patch({ theme: e.target.value as AppSettings['theme'] })}
            className="mt-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings?.telemetryOptIn ?? false}
            onChange={(e) => patch({ telemetryOptIn: e.target.checked })}
          />
          <span>
            Share anonymous usage events{' '}
            <span className="text-gray-500">(off by default; never session contents)</span>
          </span>
        </label>

        <div>
          <p className="font-medium">Onboarding</p>
          <Button
            className="mt-1"
            onClick={async () => {
              await patch({ onboardingComplete: false });
              setView('onboarding');
            }}
          >
            Show welcome again
          </Button>
        </div>

        <div>
          <p className="font-medium">Passphrase lock</p>
          <p className="text-gray-500">
            Encrypt your vault behind a passphrase. (P1 — coming soon.)
          </p>
          <Button className="mt-1" disabled>
            Set passphrase
          </Button>
        </div>

        {error && <p className="text-red-600">{error}</p>}
      </div>
    </Panel>
  );
}
