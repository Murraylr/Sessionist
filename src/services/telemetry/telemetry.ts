/**
 * Opt-in, event-level telemetry (PRD §15).
 *
 * Off by default. MUST NEVER transmit cookie/storage/profile values, keys,
 * test-account identifiers, or raw URLs. `track` only ever receives an event
 * name from the allowed union below — there is deliberately no payload param.
 *
 * `track` is implemented as safe plumbing (not a throwing stub) so success-moment
 * call sites can exist without breaking flows: it no-ops unless the user opted
 * in, and never throws. The actual network send remains a TODO.
 */

import { getSettings, patchSettings } from '@/services/storage/settingsRepository';
import { logger } from '@/lib/logger';

/** The only events allowed (PRD §15). */
export type TelemetryEvent =
  | 'install'
  | 'profile_saved'
  | 'profile_switch_success'
  | 'profile_switch_failure'
  | 'playwright_export_used'
  | 'paywall_view'
  | 'upgrade'
  | 'review_prompt_shown'
  | 'team_invite_sent' // P2
  | 'team_invite_accepted'; // P2

/** Record an event if (and only if) the user has opted in. Never throws. */
export async function track(event: TelemetryEvent): Promise<void> {
  try {
    const settings = await getSettings();
    if (!settings.telemetryOptIn) return;
    // TODO: POST { event } only (no values) to WXT_TELEMETRY_ENDPOINT.
    logger.debug('telemetry', 'event', { type: event });
  } catch {
    // Telemetry must never disrupt a user flow.
  }
}

/** Fire-and-forget helper for call sites that should not await. */
export function trackAsync(event: TelemetryEvent): void {
  void track(event);
}

export async function setOptIn(optIn: boolean): Promise<void> {
  await patchSettings({ telemetryOptIn: optIn });
}
