/**
 * Background-side web-storage capture/apply/clear.
 *
 * Uses chrome.scripting.executeScript to run pageScript functions in the target
 * tab's page context for one operation, then return. No persistent content
 * script, so host access is scoped per-tab/origin at runtime (PRD §9.6 / §13.6).
 */

import type { WebStorageSnapshot } from '@/types/messages';
import { UserFacingError } from '@/lib/result';
import { readPageStorage, writePageStorage, clearPageStorage } from './pageScript';

export async function captureWebStorage(tabId: number): Promise<WebStorageSnapshot> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: readPageStorage,
  });
  if (!results.length || results[0].result == null) {
    throw new UserFacingError('Could not read page storage for this tab');
  }
  return results[0].result as WebStorageSnapshot;
}

export async function applyWebStorage(
  tabId: number,
  snapshot: WebStorageSnapshot,
): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: writePageStorage,
    args: [snapshot],
  });
}

export async function clearWebStorage(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: clearPageStorage,
  });
}
