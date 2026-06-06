/**
 * MV3 service worker entry point (PRD §13.3).
 *
 * - Opens the side panel on toolbar click.
 * - Routes typed UI messages through the central router (logic lives in the
 *   testable backgroundMessageListener).
 * Treated as ephemeral: no durable state lives here (PRD §13.3).
 */

import { defineBackground } from 'wxt/sandbox';
import { backgroundMessageListener } from '@/background/messageHandler';
import { logger } from '@/lib/logger';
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

  chrome.runtime.onMessage.addListener(backgroundMessageListener);
});
