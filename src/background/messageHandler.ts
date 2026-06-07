/**
 * Background message-handling logic, extracted from the entrypoint so it is unit
 * testable without the WXT `defineBackground` wrapper.
 *
 * - Validates the sender (same extension) and message shape before routing.
 * - Wraps every reply in a BgEnvelope.
 * - Sanitizes errors so secret values can't leak to the UI (PRD §14.3 / §15).
 */

import type { BgRequest, BgEnvelope } from '@/types/messages';
import { handleRequest } from '@/background/router';
import { logger } from '@/lib/logger';
import { isSafeMessageError } from '@/lib/result';

/**
 * The chrome.runtime.onMessage listener. Returns true to keep the channel open
 * for the async response, or false to ignore a message that isn't ours.
 */
export function backgroundMessageListener(
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: BgEnvelope<unknown>) => void,
): boolean {
  if (sender.id !== chrome.runtime.id) return false;
  if (typeof (message as { type?: unknown })?.type !== 'string') return false;

  const req = message as BgRequest;
  handleRequest(req)
    .then((value) => sendResponse({ ok: true, value }))
    .catch((error: unknown) => {
      logger.error('background', `handler failed for ${req.type}`, {
        name: error instanceof Error ? error.name : 'Error',
      });
      sendResponse({ ok: false, error: sanitizeError(error) });
    });
  return true;
}

/**
 * Reduce an error to a string for the UI. Only known-safe error types have their
 * message forwarded; everything else is generic so a secret value a service
 * accidentally put in an Error message cannot reach the UI (PRD §14.3 / §15).
 */
export function sanitizeError(error: unknown): string {
  if (isSafeMessageError(error)) {
    return `${error.name}: ${(error.message.split('\n')[0] ?? '').slice(0, 200)}`;
  }
  if (error instanceof Error) return `${error.name}: an unexpected error occurred`;
  return 'An unexpected error occurred';
}
