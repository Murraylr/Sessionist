/**
 * Search-intent onboarding (PRD §9.5 / §10 flow 1).
 * Addresses replacement users (import) and dev/QA users (Playwright export)
 * without overclaiming. No signup. Value in under 30 seconds.
 */

import React from 'react';
import { Panel, Button } from '@/ui/components/primitives';
import { useStore } from '@/state/store';
import { useBackground } from '@/ui/hooks/useBackground';

export function OnboardingView() {
  const setView = useStore((s) => s.setView);
  const setSettings = useStore((s) => s.setSettings);
  const { call } = useBackground();

  // Mark onboarding done so first-run routing doesn't return here, then go.
  const proceed = async (view: 'cookies' | 'profiles') => {
    const next = await call({ type: 'settings/patch', patch: { onboardingComplete: true } });
    if (next) setSettings(next);
    setView(view);
  };

  return (
    <Panel title="Welcome to Sessionist">
      <div className="space-y-4 text-sm">
        <div className="p-3 rounded border border-gray-200 dark:border-gray-700">
          <p className="font-medium">Coming from EditThisCookie or another cookie editor?</p>
          <p className="text-gray-500 mt-1">Import your cookies and pick up where you left off.</p>
          <Button className="mt-2" onClick={() => proceed('cookies')}>
            Import cookies
          </Button>
        </div>

        <div className="p-3 rounded border border-gray-200 dark:border-gray-700">
          <p className="font-medium">Testing as different users?</p>
          <p className="text-gray-500 mt-1">
            Capture your current login and export it to Playwright <code>storageState</code>.
          </p>
          <Button variant="primary" className="mt-2" onClick={() => proceed('profiles')}>
            Capture this session
          </Button>
        </div>
      </div>
    </Panel>
  );
}
