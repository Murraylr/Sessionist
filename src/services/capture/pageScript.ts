/**
 * Page-context functions injected via chrome.scripting.executeScript (PRD §13.6).
 *
 * These run in the target page's main world, not in a persistent content script,
 * so Sessionist needs host access only for the specific tab/origin the user is
 * acting on (granted at runtime) — never broad install-time host permissions.
 *
 * Keep these self-contained: executeScript serializes the function body, so they
 * must not reference module-scope imports or closures.
 */

import type { WebStorageSnapshot } from '@/types/messages';

/** Read localStorage + sessionStorage from the page. Injected target. */
export function readPageStorage(): WebStorageSnapshot {
  const dump = (s: Storage): Record<string, string> => {
    const out: Record<string, string> = {};
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k !== null) out[k] = s.getItem(k) ?? '';
    }
    return out;
  };
  return { localStorage: dump(window.localStorage), sessionStorage: dump(window.sessionStorage) };
}

/** Overwrite page web storage with the provided snapshot. Injected target. */
export function writePageStorage(snapshot: WebStorageSnapshot): void {
  for (const [k, v] of Object.entries(snapshot.localStorage)) window.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(snapshot.sessionStorage)) window.sessionStorage.setItem(k, v);
}

/** Clear page web storage. Injected target. */
export function clearPageStorage(): void {
  window.localStorage.clear();
  window.sessionStorage.clear();
}
