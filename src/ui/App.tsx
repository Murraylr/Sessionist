/**
 * App shell shared by the side panel (primary) and popup (P1).
 * Loads settings on mount, routes first-run users to onboarding, applies the
 * theme, and renders the active view. Each PRD feature has a view entry point.
 */

import React, { useEffect } from 'react';
import { useStore, type View } from '@/state/store';
import { useActiveTab } from '@/ui/hooks/useActiveTab';
import { useTheme } from '@/ui/hooks/useTheme';
import { useBackground } from '@/ui/hooks/useBackground';
import { ErrorBoundary } from '@/ui/components/ErrorBoundary';
import { CookieEditorView } from '@/ui/views/CookieEditorView';
import { ProfilesView } from '@/ui/views/ProfilesView';
import { ExportView } from '@/ui/views/ExportView';
import { OnboardingView } from '@/ui/views/OnboardingView';
import { SiteAccessView } from '@/ui/views/SiteAccessView';
import { SettingsView } from '@/ui/views/SettingsView';
import { TeamView } from '@/ui/views/TeamView';
import { UpgradeView } from '@/ui/views/UpgradeView';

const NAV: Array<{ id: View; label: string }> = [
  { id: 'cookies', label: 'Cookies' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'export', label: 'Export' },
  { id: 'siteAccess', label: 'Sites' },
  { id: 'team', label: 'Team' },
  { id: 'settings', label: 'Settings' },
];

export function App({ surface }: { surface: 'sidepanel' | 'popup' }) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const { activeOrigin } = useActiveTab();
  const { call } = useBackground();

  useTheme(settings?.theme);

  // First-run: load settings, route to onboarding if not completed yet.
  useEffect(() => {
    call({ type: 'settings/get' }).then((s) => {
      if (!s) return;
      setSettings(s);
      if (!s.onboardingComplete) setView('onboarding');
    });
  }, [call, setSettings, setView]);

  return (
    <div className="flex flex-col h-full bg-white text-gray-900 dark:bg-gray-900 dark:text-gray-100">
      <header className="flex items-center justify-between px-4 py-2 border-b border-gray-200 dark:border-gray-700">
        <span className="font-bold">Sessionist</span>
        <span className="text-xs text-gray-500 truncate max-w-[160px]" title={activeOrigin ?? ''}>
          {activeOrigin ?? 'no active site'}
        </span>
      </header>

      <nav
        aria-label="Sections"
        className="flex gap-1 px-2 py-1 border-b border-gray-200 dark:border-gray-700 overflow-x-auto"
      >
        {NAV.map((item) => (
          <button
            key={item.id}
            onClick={() => setView(item.id)}
            aria-current={view === item.id ? 'page' : undefined}
            className={`px-2 py-1 text-sm rounded whitespace-nowrap ${
              view === item.id
                ? 'bg-brand text-brand-fg'
                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className={`flex-1 overflow-y-auto ${surface === 'popup' ? 'text-sm' : ''}`}>
        <ErrorBoundary>
          <CurrentView view={view} />
        </ErrorBoundary>
      </main>
    </div>
  );
}

function CurrentView({ view }: { view: View }) {
  switch (view) {
    case 'onboarding':
      return <OnboardingView />;
    case 'cookies':
      return <CookieEditorView />;
    case 'profiles':
      return <ProfilesView />;
    case 'export':
      return <ExportView />;
    case 'siteAccess':
      return <SiteAccessView />;
    case 'settings':
      return <SettingsView />;
    case 'team':
      return <TeamView />;
    case 'upgrade':
      return <UpgradeView />;
    default:
      return null;
  }
}
