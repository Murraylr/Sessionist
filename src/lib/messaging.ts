/**
 * Type-safe wrapper over chrome.runtime messaging for the UI.
 *
 * The background always replies with a `BgEnvelope`; this unwraps it and throws
 * on failure so callers get the bare typed value. (The React layer uses
 * useBackground instead, which keeps the error in state rather than throwing.)
 *
 * Background -> page-context storage does NOT go through here: it is done by
 * injecting a function via chrome.scripting.executeScript (see
 * services/capture/webStorageCapture.ts), avoiding a persistent content script.
 */

import type { BgRequest, BgResponse, BgEnvelope } from '@/types/messages';

export async function sendToBackground<T extends BgRequest>(
  req: T,
): Promise<BgResponse<T['type']>> {
  const env = (await chrome.runtime.sendMessage(req)) as BgEnvelope<BgResponse<T['type']>>;
  if (!env.ok) throw new Error(env.error);
  return env.value;
}
