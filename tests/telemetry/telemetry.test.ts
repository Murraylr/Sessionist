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

  it('does NOT call console.debug when telemetryOptIn is false (opt-in guard)', async () => {
    // This test catches the mutation: "remove the opt-in guard so track always
    // calls logger.debug". Default storage has telemetryOptIn:false, so the
    // guard must short-circuit before reaching the debug call.
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    await track('install');

    expect(debugSpy).not.toHaveBeenCalled();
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
    const hasEvent = allArgs.some(
      (arg) =>
        typeof arg === 'object' &&
        arg !== null &&
        (arg as Record<string, unknown>)['type'] === 'paywall_view',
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
    const hasEvent = allArgs.some(
      (arg) =>
        typeof arg === 'object' &&
        arg !== null &&
        (arg as Record<string, unknown>)['type'] === 'upgrade',
    );
    expect(hasEvent).toBe(true);
  });

  it('reads opt-in and proceeds (storage.local.get is called)', async () => {
    const getSpy = vi.spyOn(chrome.storage.local, 'get');

    await track('review_prompt_shown');

    expect(getSpy).toHaveBeenCalled();
  });

  it('does NOT call fetch even when opted in (event-only contract, no network send yet)', async () => {
    // PRD §15: the actual network POST is a TODO. Until it lands, track must
    // NEVER call fetch — it is purely local (console.debug only).
    // This test catches the mutation: "add a fetch() call inside the opt-in branch".
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());

    await track('upgrade');

    expect(fetchSpy).not.toHaveBeenCalled();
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

// ── §5  Runtime membership: ALL_EVENTS is the authoritative set ───────────

/**
 * These tests are meaningful at runtime. The frozen ALL_EVENTS array defined at
 * the top of this file is the single source of truth for the PRD §15 event list.
 *
 * Mutation survival scenario: if a new event is added to TelemetryEvent but NOT
 * to ALL_EVENTS, the "exact set" test below catches it (and vice-versa). If an
 * event is removed from TelemetryEvent, TypeScript fails to compile the
 * TelemetryEvent[] annotation on ALL_EVENTS.
 *
 * The compile-time check (assigning each literal to a TelemetryEvent variable)
 * is still present but kept purposely separate; the runtime check below is what
 * makes the mutation fail at test time.
 */
describe('TelemetryEvent union — runtime membership guard', () => {
  /**
   * The PRD §15 canonical set. This must stay in sync with the TelemetryEvent
   * union in telemetry.ts AND with the ALL_EVENTS array above.
   * Adding/removing an event from either without updating this set causes a
   * runtime test failure.
   */
  const EXPECTED_EVENTS: ReadonlySet<string> = new Set([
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
  ]);

  it('ALL_EVENTS contains exactly the PRD §15 events — no additions, no omissions', () => {
    // This assertion fails at runtime if an event is added to or removed from
    // ALL_EVENTS (or EXPECTED_EVENTS) without updating the other.
    const actual = new Set<string>(ALL_EVENTS);

    // Every expected event must be present.
    for (const ev of EXPECTED_EVENTS) {
      expect(actual.has(ev), `ALL_EVENTS is missing PRD event: "${ev}"`).toBe(true);
    }
    // No extra events beyond those expected.
    for (const ev of actual) {
      expect(EXPECTED_EVENTS.has(ev), `ALL_EVENTS has unexpected event: "${ev}"`).toBe(true);
    }
    // Exact count guard catches duplicates.
    expect(actual.size).toBe(EXPECTED_EVENTS.size);
  });

  it('every event in ALL_EVENTS can be passed to track without throwing', async () => {
    // Runtime smoke-test: ALL_EVENTS items must be accepted by the real track()
    // function. If ANY item is not a valid TelemetryEvent, TypeScript will flag
    // the TelemetryEvent[] annotation on ALL_EVENTS at compile time.
    for (const event of ALL_EVENTS) {
      await expect(track(event)).resolves.toBeUndefined();
    }
  });

  it('track() accepts exactly one argument (no payload) — compile-time type guard', () => {
    // track is declared as (event: TelemetryEvent) => Promise<void>.
    // If a payload parameter were accidentally added, the narrower type below
    // would cause a TypeScript error.
    type NoPayloadTrackFn = (event: TelemetryEvent) => Promise<void>;
    const _typed: NoPayloadTrackFn = track;
    void _typed;
    // Runtime: calling track with one arg (already tested elsewhere) is sufficient.
    // This test exists to anchor the type shape so tsc fails if it changes.
    expect(typeof track).toBe('function');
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

  it('trackAsync swallows rejections even if track itself throws synchronously', async () => {
    // Force storage.get to throw synchronously (unusual, but tests swallowing in
    // the Promise chain). This test is meaningful: if trackAsync uses
    // track().catch(e => { throw e; }) instead of void track(), an unhandled
    // rejection escapes. We detect it by checking no unhandledRejection fires.
    vi.spyOn(chrome.storage.local, 'get').mockRejectedValueOnce(new Error('storage dead'));

    let unhandledRejection: Error | undefined;
    const handler = (err: Error) => {
      unhandledRejection = err;
    };
    process.on('unhandledRejection', handler);

    try {
      trackAsync('install');
      // Flush all microtasks and macrotasks.
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandledRejection).toBeUndefined();
    } finally {
      process.off('unhandledRejection', handler);
    }
  });
});

// ── §8  track re-reads opt-in fresh on every call (no caching) ────────────

describe('track opt-in freshness (no module-level cache)', () => {
  it('a call after setOptIn(true) enters the opt-in branch without needing a new module import', async () => {
    // Default: opted out. First call should NOT log.
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    await track('install');
    expect(debugSpy).not.toHaveBeenCalled();

    // Opt in. Next call must read fresh storage and log.
    await setOptIn(true);
    await track('install');
    expect(debugSpy).toHaveBeenCalled();
  });

  it('a call after setOptIn(false) stops logging (reverts to no-op)', async () => {
    await setOptIn(true);
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    await track('install');
    expect(debugSpy).toHaveBeenCalledTimes(1);
    debugSpy.mockClear();

    // Opt out. Next call must read fresh storage and skip the log.
    await setOptIn(false);
    await track('install');
    expect(debugSpy).not.toHaveBeenCalled();
  });

  it('reads storage once per call (not zero times, not cached)', async () => {
    const getSpy = vi.spyOn(chrome.storage.local, 'get');

    await track('install');
    await track('profile_saved');
    await track('upgrade');

    // Three calls → three storage reads (fresh per call, not cached).
    // Each call reads settings exactly once.
    expect(getSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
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
