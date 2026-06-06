/**
 * MV3 service worker entry point (PRD §13.3).
 *
 * - Opens the side panel on toolbar click.
 * - Routes typed UI messages through the central router, wrapping each reply in
 *   a BgEnvelope.
 * Treated as ephemeral: no durable state lives here (PRD §13.3).
 */

import { defineBackground } from 'wxt/sandbox';
import type { BgRequest, BgEnvelope } from '@/types/messages';
import { handleRequest } from '@/background/router';
import { logger } from '@/lib/logger';
import { isSafeMessageError } from '@/lib/result';
import { trackAsync } from '@/services/telemetry/telemetry';

export default defineBackground(() => {
  logger.info('background', 'service worker started');

  // Toolbar click opens the side panel (PRD §9.1 Side Panel UI). Persistent
  // config, re-set on install to be safe.
  chrome.runtime.onInstalled.addListener((details) => {
    chrome.sidePanel
      ?.setPanelBehavior?.({ openPanelOnActionClick: true })
      .catch((e) => logger.warn('background', 'setPanelBehavior failed', { reason: String(e) }));
    if (details.reason === 'install') trackAsync('install'); // opt-in checked inside
  });

  // Type-safe request router. Only handles messages that look like a BgRequest
  // (a `type` string) from this extension, leaving other senders/listeners
  // untouched. Returning true keeps the channel open for the async response.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (typeof (message as { type?: unknown })?.type !== 'string') return false;

    const req = message as BgRequest;
    handleRequest(req)
      .then((value) => sendResponse({ ok: true, value } satisfies BgEnvelope<unknown>))
      .catch((error: unknown) => {
        // Log only structural metadata — never the free-form message, which
        // could embed cookie/storage values (PRD §14.3 / §15).
        logger.error('background', `handler failed for ${req.type}`, {
          name: error instanceof Error ? error.name : 'Error',
        });
        sendResponse({ ok: false, error: sanitizeError(error) } satisfies BgEnvelope<never>);
      });
    return true;
  });
});

/**
 * Reduce an error to a string for the UI. Only known-safe error types have their
 * message forwarded; everything else is generic so a secret value that a service
 * accidentally put in an Error message cannot reach the UI (PRD §14.3 / §15).
 */
function sanitizeError(error: unknown): string {
  if (isSafeMessageError(error)) {
    return `${error.name}: ${(error.message.split('\n')[0] ?? '').slice(0, 200)}`;
  }
  if (error instanceof Error) return `${error.name}: an unexpected error occurred`;
  return 'An unexpected error occurred';
}
