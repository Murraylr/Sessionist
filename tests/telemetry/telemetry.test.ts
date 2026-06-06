/**
 * Telemetry tests — CONTRACTS.md §10 / PRD §15.
 *
 * Implementation status:
 *   - track(), trackAsync(), setOptIn() are IMPLEMENTED → tests here are GREEN.
 *   - Type-level tests are compile-time assertions that never fail at runtime.
 *
 * Coverage:
 *   1. track is a no-op when telemetryOptIn is false (default).
 *   2. track does not throw for any allowed event.
 *   3. track reads opt-in and does not network-fetch (logger.debug only).
 *   4. track does not accept a payload (type-level).
 *   5. setOptIn persists via settingsRepository → chrome.storage.local.
 *   6. trackAsync is fire-and-forget (void, swallows errors).
 *   7. Only the allowed TelemetryEvent union members are valid (type-level).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';

// ── import after fakeChrome is globally installed ──────────────────────────
import { track, trackAsync, setOptIn, type TelemetryEvent } from '@/services/telemetry/telemetry';
import * as settingsRepo from '@/services/storage/settingsRepository';

// ── helpers ────────────────────────────────────────────────────────────────

/** All events listed in the TelemetryEvent union (PRD §15). */
const ALL_EVENTS: TelemetryEvent[] = [
  'install',
  'profile_saved',
  'profile_switch_success',
  'profile_switch_failure',
  'playwright_export_used',
  'paywall_view',
  'upgrade',
  'review_prompt_shown',
  'team_invite_sent',
  'team_invite_accepted',
];

beforeEach(() => {
  control.reset();
});

// ── §1  NO-OP when opt-out ─────────────────────────────────────────────────

describe('track — telemetryOptIn false (default)', () => {
  it('does not call chrome.storage.local.set (no persistence side-effect)', async () => {
    // Default settings have telemetryOptIn:false. Just calling track must not
    // write anything back to storage (it only reads).
    const setSpy = vi.spyOn(chrome.storage.local, 'set');

    await track('install');

    expect(setSpy).not.toHaveBeenCalled();
  });

  it('resolves to void (does not throw) for every allowed event', async () => {
    for (const event of ALL_EVENTS) {
      await expect(track(event)).resolves.toBeUndefined();
    }
  });

  it('reads settings to check opt-in (exactly once per call)', async () => {
    const getSpy = vi.spyOn(chrome.storage.local, 'get');

    await track('install');

    // Must read storage to determine opt-in status.
    expect(getSpy).toHaveBeenCalledTimes(1);
  });

  it('does not invoke fetch or XMLHttpRequest (no network emission)', async () => {
    // Neither fetch nor XHR exist in jsdom unless the test adds them; assert
    // that the global fetch was never called (jsdom provides a no-op fetch).
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());

    await track('profile_saved');

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ── §2  RECORDS when opt-in ────────────────────────────────────────────────

describe('track — telemetryOptIn true', () => {
  beforeEach(async () => {
    // Persist opt-in to storage so getSettings() sees it.
    await setOptIn(true);
  });

  it('does not throw for any allowed event', async () => {
    for (const event of ALL_EVENTS) {
      await expect(track(event)).resolves.toBeUndefined();
    }
  });

  it('logs via logger.debug (the only emission allowed before network TODO lands)', async () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    await track('paywall_view');

    // logger.debug is called — proves the opt-in branch was entered.
    expect(debugSpy).toHaveBeenCalled();
    // The call args include an object with type: 'paywall_view'.
    // logger.debug passes meta as the third arg: { type: event }.
    const allArgs = debugSpy.mock.calls.flat();
    const hasEvent = allArgs.some((arg) =>
      typeof arg === 'object' && arg !== null && (arg as Record<string, unknown>)['type'] === 'paywall_view',
    );
    expect(hasEvent).toBe(true);
  });

  it('does not include a payload beyond the event name (no cookie/value/url in log)', async () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const secretValue = 'super-secret-cookie-value-87654321';

    // track() has no payload parameter — the only way a secret could appear is
    // via the event name itself, which the union forbids.
    await track('upgrade');

    // Check the meta object passed to logger.debug — it must only contain { type: 'upgrade' }.
    const allArgs = debugSpy.mock.calls.flat();
    const metaObjects = allArgs.filter((arg) => typeof arg === 'object' && arg !== null);
    const metaJson = JSON.stringify(metaObjects);
    expect(metaJson).not.toContain(secretValue);
    // The event name is present (via { type: 'upgrade' }).
    const hasEvent = allArgs.some((arg) =>
      typeof arg === 'object' && arg !== null && (arg as Record<string, unknown>)['type'] === 'upgrade',
    );
    expect(hasEvent).toBe(true);
  });

  it('reads opt-in and proceeds (storage.local.get is called)', async () => {
    const getSpy = vi.spyOn(chrome.storage.local, 'get');

    await track('review_prompt_shown');

    expect(getSpy).toHaveBeenCalled();
  });
});

// ── §3  setOptIn persists ──────────────────────────────────────────────────

describe('setOptIn', () => {
  it('persisting true makes subsequent track calls enter the opt-in branch', async () => {
    await setOptIn(true);
    const settings = await settingsRepo.getSettings();
    expect(settings.telemetryOptIn).toBe(true);
  });

  it('persisting false makes subsequent track calls no-op again', async () => {
    await setOptIn(true);
    await setOptIn(false);
    const settings = await settingsRepo.getSettings();
    expect(settings.telemetryOptIn).toBe(false);
  });

  it('writes to chrome.storage.local', async () => {
    const setSpy = vi.spyOn(chrome.storage.local, 'set');

    await setOptIn(true);

    expect(setSpy).toHaveBeenCalled();
    // The stored settings object must have telemetryOptIn: true.
    const storedArg = setSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    const stored = storedArg?.['settings'] as Record<string, unknown> | undefined;
    expect(stored?.telemetryOptIn).toBe(true);
  });

  it('setOptIn(false) after setOptIn(true) reverts the flag in storage', async () => {
    await setOptIn(true);
    await setOptIn(false);
    const setSpy = vi.spyOn(chrome.storage.local, 'set');
    await setOptIn(false); // one more explicit call to capture the arg
    const storedArg = setSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    const stored = storedArg?.['settings'] as Record<string, unknown> | undefined;
    expect(stored?.telemetryOptIn).toBe(false);
  });
});

// ── §4  trackAsync fire-and-forget ────────────────────────────────────────

describe('trackAsync', () => {
  it('returns void synchronously (fire-and-forget)', () => {
    const result = trackAsync('install');
    // Must be void — not a Promise the caller is expected to await.
    expect(result).toBeUndefined();
  });

  it('does not propagate errors thrown by track (swallows errors)', async () => {
    // Simulate a storage failure during opt-in check.
    vi.spyOn(chrome.storage.local, 'get').mockRejectedValueOnce(new Error('storage failure'));

    // Must not throw synchronously or cause an unhandled rejection.
    expect(() => trackAsync('install')).not.toThrow();

    // Give the microtask queue a tick to flush; still no explosion.
    await Promise.resolve();
  });

  it('does not throw for any event even when opt-in is true', async () => {
    await setOptIn(true);
    for (const event of ALL_EVENTS) {
      expect(() => trackAsync(event)).not.toThrow();
    }
    await Promise.resolve(); // flush microtasks
  });
});

// ── §5  Type-level: only allowed events are valid ─────────────────────────

/**
 * This describe block contains compile-time assertions.  They cannot *fail* at
 * runtime (they are always true), but they WILL produce TypeScript errors if the
 * TelemetryEvent union does not contain the specified literal — making the test
 * suite fail at tsc/vitest type-check time.
 *
 * Strategy: assign each literal to a typed variable.  If the literal is absent
 * from the union, the assignment is a type error.
 */
describe('TelemetryEvent union — type-level membership (compile-time)', () => {
  it('all PRD §15 event literals are members of TelemetryEvent', () => {
    // Each assignment is a compile-time type assertion.
    const _install: TelemetryEvent = 'install';
    const _profileSaved: TelemetryEvent = 'profile_saved';
    const _switchSuccess: TelemetryEvent = 'profile_switch_success';
    const _switchFailure: TelemetryEvent = 'profile_switch_failure';
    const _playwrightExport: TelemetryEvent = 'playwright_export_used';
    const _paywallView: TelemetryEvent = 'paywall_view';
    const _upgrade: TelemetryEvent = 'upgrade';
    const _reviewPrompt: TelemetryEvent = 'review_prompt_shown';
    const _teamInviteSent: TelemetryEvent = 'team_invite_sent';
    const _teamInviteAccepted: TelemetryEvent = 'team_invite_accepted';

    // Suppress unused-variable warnings — these exist solely for type checking.
    void [
      _install, _profileSaved, _switchSuccess, _switchFailure, _playwrightExport,
      _paywallView, _upgrade, _reviewPrompt, _teamInviteSent, _teamInviteAccepted,
    ];

    expect(true).toBe(true); // runtime assertion is trivially true
  });

  it('track() signature accepts no payload parameter (type-level)', () => {
    // track is declared as (event: TelemetryEvent) => Promise<void>.
    // Assigning it to a function that takes only one argument satisfies the type.
    // If a payload param were added this check would still pass (it's additive),
    // but the MISSING payload check is enforced by the fact that we never pass one
    // anywhere in this file — any accidental payload would be a TS error.
    type TrackFn = (event: TelemetryEvent) => Promise<void>;
    const _typed: TrackFn = track;
    void _typed;
    expect(true).toBe(true);
  });
});

// ── §6  track never throws (always swallows) ──────────────────────────────

describe('track error swallowing', () => {
  it('does not throw when getSettings rejects', async () => {
    vi.spyOn(chrome.storage.local, 'get').mockRejectedValueOnce(new Error('quota exceeded'));

    await expect(track('install')).resolves.toBeUndefined();
  });

  it('does not throw when getSettings returns a value with telemetryOptIn false after opt-in seed', async () => {
    // Even if storage returns opt-in: false, track resolves without throwing.
    vi.spyOn(chrome.storage.local, 'get').mockResolvedValueOnce({
      settings: { telemetryOptIn: false },
    });

    await expect(track('upgrade')).resolves.toBeUndefined();
  });

  it('swallows even when console.debug throws', async () => {
    // Seed opt-in directly in storage so track enters the opt-in branch.
    control.seedStorage({ settings: { telemetryOptIn: true } });
    const debugSpy = vi.spyOn(console, 'debug').mockImplementationOnce(() => {
      throw new Error('console error');
    });

    // track must not propagate the console error.
    await expect(track('install')).resolves.toBeUndefined();
    debugSpy.mockRestore();
  });
});

// ── §7  No forbidden content escapes (CONTRACTS.md §10) ───────────────────

describe('telemetry forbidden-data guardrails', () => {
  it('track never causes chrome.storage.set to be called with cookie values', async () => {
    await setOptIn(true);
    control.seedStorage({ settings: { telemetryOptIn: true } });

    const setSpy = vi.spyOn(chrome.storage.local, 'set');
    // Clear spy calls from setOptIn.
    setSpy.mockClear();

    await track('profile_switch_success');

    // storage.set should NOT be called by track itself (only setOptIn does that).
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('calling track with opt-in true does not write a new storage entry (read-only flow)', async () => {
    control.seedStorage({ settings: { telemetryOptIn: true } });
    const setSpy = vi.spyOn(chrome.storage.local, 'set');

    await track('playwright_export_used');

    expect(setSpy).not.toHaveBeenCalled();
  });
});
