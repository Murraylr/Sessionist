/**
 * Background-side web-storage capture/apply/clear.
 *
 * Uses chrome.scripting.executeScript to run pageScript functions in the target
 * tab's page context for one operation, then return. No persistent content
 * script, so host access is scoped per-tab/origin at runtime (PRD §9.6 / §13.6).
 */

import type { WebStorageSnapshot } from '@/types/messages';
import { readPageStorage, writePageStorage, clearPageStorage } from './pageScript';
import { NotImplementedError } from '@/lib/result';

export async function captureWebStorage(_tabId: number): Promise<WebStorageSnapshot> {
  // TODO: const [{ result }] = await chrome.scripting.executeScript({
  //   target: { tabId: _tabId }, func: readPageStorage }); return result;
  void readPageStorage;
  throw new NotImplementedError('capture/webStorage.captureWebStorage');
}

export async function applyWebStorage(
  _tabId: number,
  _snapshot: WebStorageSnapshot,
): Promise<void> {
  // TODO: executeScript({ target: { tabId }, func: writePageStorage, args: [snapshot] }).
  void writePageStorage;
  throw new NotImplementedError('capture/webStorage.applyWebStorage');
}

export async function clearWebStorage(_tabId: number): Promise<void> {
  // TODO: executeScript({ target: { tabId }, func: clearPageStorage }).
  void clearPageStorage;
  throw new NotImplementedError('capture/webStorage.clearWebStorage');
}
