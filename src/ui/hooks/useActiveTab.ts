/**
 * Resolves the active tab + its origin so views can scope operations
 * (cookie listing, capture, switch) to the current site, and keeps it fresh as
 * the user switches/navigates tabs (the side panel persists across tab changes).
 *
 * Permission note: with `tabs` deliberately not requested (PRD §9.6 minimal
 * permissions), `chrome.tabs.query` only exposes `url` for the tab the user has
 * invoked the extension on (activeTab, e.g. by opening the panel) or for granted
 * origins. For other tabs `origin` resolves to null and the UI shows
 * "no active site" until the user grants access — an accepted trade-off for the
 * trust/permission posture, not a bug.
 */

import { useEffect } from 'react';
import { useStore } from '@/state/store';

export function useActiveTab() {
  const setActive = useStore((s) => s.setActive);
  const activeOrigin = useStore((s) => s.activeOrigin);
  const activeTabId = useStore((s) => s.activeTabId);

  useEffect(() => {
    let cancelled = false;

    const resolve = () => {
      chrome.tabs
        ?.query({ active: true, currentWindow: true })
        .then((tabs) => {
          if (cancelled) return;
          const tab = tabs[0];
          const origin = tab?.url ? safeOrigin(tab.url) : null;
          setActive(origin, tab?.id ?? null);
        })
        .catch(() => setActive(null, null));
    };

    resolve();

    // Keep the panel in sync with the visible tab.
    const onActivated = () => resolve();
    const onUpdated = (_id: number, info: chrome.tabs.TabChangeInfo) => {
      if (info.status === 'complete' || info.url) resolve();
    };
    chrome.tabs?.onActivated.addListener(onActivated);
    chrome.tabs?.onUpdated.addListener(onUpdated);

    return () => {
      cancelled = true;
      chrome.tabs?.onActivated.removeListener(onActivated);
      chrome.tabs?.onUpdated.removeListener(onUpdated);
    };
  }, [setActive]);

  return { activeOrigin, activeTabId };
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
