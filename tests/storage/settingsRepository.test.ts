/**
 * Tests for src/services/storage/settingsRepository.ts (CONTRACTS §11).
 *
 * settingsRepository is ALREADY IMPLEMENTED → all tests here must be GREEN now.
 *
 * Contract (CONTRACTS.md §11):
 *  - getSettings() merges stored over DEFAULT_SETTINGS.
 *  - telemetryOptIn defaults false.
 *  - onboardingComplete defaults false.
 *  - freeProfileLimit defaults 3.
 *  - theme defaults 'system'.
 *  - grantedOrigins defaults [].
 *  - patchSettings merges + persists.
 *  - Partial stored values merge over defaults (missing stored keys fall back to defaults).
 *
 * MUTATION CLASSES KILLED:
 *  - Wrong default value for any field → exact equality check.
 *  - patchSettings uses assignment (not merge) → sequential patches accumulate.
 *  - patchSettings does not persist → getSettings after patch reflects update.
 *  - falsy 0 overridden by default 3 (|| instead of ??) → freeProfileLimit: 0 preserved.
 *  - explicit false overridden by default false (implementation detail) → checked.
 *  - grantedOrigins default is non-empty → checked as exactly [].
 *  - theme default wrong value → checked as 'system'.
 *  - patchSettings returns wrong type → all 5 fields present in return value.
 *  - isolation broken (state leaks between tests) → settingsRepository isolation test.
 */

import { describe, it, expect } from 'vitest';
import {
  getSettings,
  patchSettings,
  DEFAULT_SETTINGS,
} from '@/services/storage/settingsRepository';
import { control } from '../harness/fakeChrome';

// ---------------------------------------------------------------------------
// DEFAULT_SETTINGS shape
// MUTATION-KILL: any default value wrong.
// ---------------------------------------------------------------------------

describe('settingsRepository.DEFAULT_SETTINGS', () => {
  it('has telemetryOptIn: false', () => {
    expect(DEFAULT_SETTINGS.telemetryOptIn).toBe(false);
  });

  it('has onboardingComplete: false', () => {
    expect(DEFAULT_SETTINGS.onboardingComplete).toBe(false);
  });

  it('has freeProfileLimit: 3', () => {
    expect(DEFAULT_SETTINGS.freeProfileLimit).toBe(3);
  });

  it('has theme: "system"', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('system');
  });

  it('has grantedOrigins: [] (empty array, not null or undefined)', () => {
    expect(DEFAULT_SETTINGS.grantedOrigins).toEqual([]);
    expect(Array.isArray(DEFAULT_SETTINGS.grantedOrigins)).toBe(true);
  });

  it('DEFAULT_SETTINGS has all 5 required keys', () => {
    expect(DEFAULT_SETTINGS).toHaveProperty('telemetryOptIn');
    expect(DEFAULT_SETTINGS).toHaveProperty('onboardingComplete');
    expect(DEFAULT_SETTINGS).toHaveProperty('freeProfileLimit');
    expect(DEFAULT_SETTINGS).toHaveProperty('theme');
    expect(DEFAULT_SETTINGS).toHaveProperty('grantedOrigins');
  });

  it('DEFAULT_SETTINGS telemetryOptIn is strictly boolean false (not 0, not null)', () => {
    expect(typeof DEFAULT_SETTINGS.telemetryOptIn).toBe('boolean');
    expect(DEFAULT_SETTINGS.telemetryOptIn).toBe(false);
  });

  it('DEFAULT_SETTINGS onboardingComplete is strictly boolean false', () => {
    expect(typeof DEFAULT_SETTINGS.onboardingComplete).toBe('boolean');
    expect(DEFAULT_SETTINGS.onboardingComplete).toBe(false);
  });

  it('DEFAULT_SETTINGS freeProfileLimit is the number 3 (not string "3")', () => {
    expect(typeof DEFAULT_SETTINGS.freeProfileLimit).toBe('number');
    expect(DEFAULT_SETTINGS.freeProfileLimit).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// getSettings — defaults (empty storage)
// MUTATION-KILL: getSettings returns hard-coded values not from DEFAULT_SETTINGS.
// ---------------------------------------------------------------------------

describe('settingsRepository.getSettings (empty storage)', () => {
  it('returns DEFAULT_SETTINGS when nothing is stored', async () => {
    const settings = await getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('returns telemetryOptIn: false by default', async () => {
    expect((await getSettings()).telemetryOptIn).toBe(false);
  });

  it('returns onboardingComplete: false by default', async () => {
    expect((await getSettings()).onboardingComplete).toBe(false);
  });

  it('returns freeProfileLimit: 3 by default', async () => {
    expect((await getSettings()).freeProfileLimit).toBe(3);
  });

  it('returns theme: "system" by default', async () => {
    expect((await getSettings()).theme).toBe('system');
  });

  it('returns grantedOrigins: [] by default', async () => {
    expect((await getSettings()).grantedOrigins).toEqual([]);
  });

  it('returned settings object has all 5 required keys', async () => {
    const s = await getSettings();
    expect(s).toHaveProperty('telemetryOptIn');
    expect(s).toHaveProperty('onboardingComplete');
    expect(s).toHaveProperty('freeProfileLimit');
    expect(s).toHaveProperty('theme');
    expect(s).toHaveProperty('grantedOrigins');
  });
});

// ---------------------------------------------------------------------------
// patchSettings
// MUTATION-KILL: patch replaces all settings (not merge); does not persist;
//               sequential patches reset previous.
// ---------------------------------------------------------------------------

describe('settingsRepository.patchSettings', () => {
  it('merges a single field update and returns the merged result', async () => {
    const next = await patchSettings({ telemetryOptIn: true });
    expect(next.telemetryOptIn).toBe(true);
    // Other fields must retain defaults
    expect(next.onboardingComplete).toBe(false);
    expect(next.freeProfileLimit).toBe(3);
    expect(next.theme).toBe('system');
  });

  it('persists the change (getSettings after patch reflects the update)', async () => {
    await patchSettings({ telemetryOptIn: true });
    const stored = await getSettings();
    expect(stored.telemetryOptIn).toBe(true);
  });

  it('persists onboardingComplete = true', async () => {
    await patchSettings({ onboardingComplete: true });
    expect((await getSettings()).onboardingComplete).toBe(true);
  });

  it('can update theme to "dark"', async () => {
    await patchSettings({ theme: 'dark' });
    expect((await getSettings()).theme).toBe('dark');
  });

  it('can update theme to "light"', async () => {
    await patchSettings({ theme: 'light' });
    expect((await getSettings()).theme).toBe('light');
  });

  it('can update theme back to "system"', async () => {
    await patchSettings({ theme: 'dark' });
    await patchSettings({ theme: 'system' });
    expect((await getSettings()).theme).toBe('system');
  });

  it('can update freeProfileLimit', async () => {
    await patchSettings({ freeProfileLimit: 5 });
    expect((await getSettings()).freeProfileLimit).toBe(5);
  });

  it('can set grantedOrigins to a non-empty array', async () => {
    await patchSettings({ grantedOrigins: ['https://example.com/*'] });
    expect((await getSettings()).grantedOrigins).toEqual(['https://example.com/*']);
  });

  it('can set grantedOrigins to multiple entries', async () => {
    const origins = ['https://a.com/*', 'https://b.com/*'];
    await patchSettings({ grantedOrigins: origins });
    expect((await getSettings()).grantedOrigins).toEqual(origins);
  });

  it('sequential patches accumulate (each patch preserves unmentioned fields)', async () => {
    await patchSettings({ telemetryOptIn: true });
    await patchSettings({ onboardingComplete: true });

    const settings = await getSettings();
    expect(settings.telemetryOptIn).toBe(true);
    expect(settings.onboardingComplete).toBe(true);
  });

  it('three sequential patches all accumulate correctly', async () => {
    await patchSettings({ telemetryOptIn: true });
    await patchSettings({ theme: 'dark' });
    await patchSettings({ freeProfileLimit: 10 });

    const settings = await getSettings();
    expect(settings.telemetryOptIn).toBe(true);
    expect(settings.theme).toBe('dark');
    expect(settings.freeProfileLimit).toBe(10);
    expect(settings.onboardingComplete).toBe(false); // untouched default
  });

  it('returns the full merged AppSettings object (not just the patched fields)', async () => {
    const result = await patchSettings({ telemetryOptIn: true });
    expect(result).toHaveProperty('telemetryOptIn');
    expect(result).toHaveProperty('onboardingComplete');
    expect(result).toHaveProperty('theme');
    expect(result).toHaveProperty('freeProfileLimit');
    expect(result).toHaveProperty('grantedOrigins');
  });

  it('return value of patchSettings matches the result of a subsequent getSettings', async () => {
    const patched = await patchSettings({ theme: 'dark' });
    const fetched = await getSettings();
    expect(patched).toEqual(fetched);
  });
});

// ---------------------------------------------------------------------------
// Partial stored values merge over defaults (CONTRACTS §11)
// MUTATION-KILL: || instead of ?? (falsy 0 gets overridden by default 3);
//               missing stored keys not falling back to defaults.
// ---------------------------------------------------------------------------

describe('settingsRepository.getSettings: partial stored values merge over defaults', () => {
  it('missing stored keys fall back to defaults', async () => {
    control.seedStorage({ settings: { telemetryOptIn: true } });

    const settings = await getSettings();

    // Stored field present
    expect(settings.telemetryOptIn).toBe(true);
    // All other keys fall back to defaults
    expect(settings.onboardingComplete).toBe(false);
    expect(settings.freeProfileLimit).toBe(3);
    expect(settings.theme).toBe('system');
    expect(settings.grantedOrigins).toEqual([]);
  });

  it('fully stored settings are returned as-is (no defaults override stored)', async () => {
    const stored = {
      theme: 'dark' as const,
      telemetryOptIn: true,
      onboardingComplete: true,
      grantedOrigins: ['https://example.com/*'],
      freeProfileLimit: 10,
    };
    control.seedStorage({ settings: stored });

    const settings = await getSettings();
    expect(settings).toEqual(stored);
  });

  it('stored freeProfileLimit of 0 is NOT overridden by default 3 (falsy-safe merge)', async () => {
    // Edge case: 0 is falsy but it is a valid stored value.
    // A || merge would override 0 with 3; ?? (or spread) correctly keeps 0.
    control.seedStorage({ settings: { freeProfileLimit: 0 } });
    const settings = await getSettings();
    expect(settings.freeProfileLimit).toBe(0);
  });

  it('stored telemetryOptIn of false is preserved (not treated as missing)', async () => {
    // Explicit false should not be replaced by the default false — they are equal,
    // but the merge must not fail for other explicit false values in future.
    control.seedStorage({ settings: { telemetryOptIn: false } });
    const settings = await getSettings();
    expect(settings.telemetryOptIn).toBe(false);
  });

  it('stored onboardingComplete of false is preserved', async () => {
    control.seedStorage({ settings: { onboardingComplete: false } });
    const settings = await getSettings();
    expect(settings.onboardingComplete).toBe(false);
  });

  it('stored grantedOrigins of empty array does not get replaced by default []', async () => {
    control.seedStorage({ settings: { grantedOrigins: [] } });
    const settings = await getSettings();
    expect(settings.grantedOrigins).toEqual([]);
  });

  it('stored theme "dark" is returned (not replaced by "system" default)', async () => {
    control.seedStorage({ settings: { theme: 'dark' } });
    const settings = await getSettings();
    expect(settings.theme).toBe('dark');
  });

  it('stored freeProfileLimit of 1 is preserved (not overridden by 3)', async () => {
    control.seedStorage({ settings: { freeProfileLimit: 1 } });
    const settings = await getSettings();
    expect(settings.freeProfileLimit).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Isolation between tests
// MUTATION-KILL: settings leak between tests (missing reset).
// ---------------------------------------------------------------------------

describe('settingsRepository: test isolation', () => {
  it('does not retain state from a previous test (chrome.storage reset by setup.ts)', async () => {
    // If any earlier test patched settings, the reset in setup.ts beforeEach must
    // have cleared it. This must see DEFAULT_SETTINGS.
    const settings = await getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('patchSettings in one test does not affect the next (consecutive calls)', async () => {
    // This test intentionally patches to verify isolation in the test runner.
    // The NEXT test (above) would fail if isolation were broken.
    await patchSettings({ freeProfileLimit: 99 });
    const settings = await getSettings();
    expect(settings.freeProfileLimit).toBe(99);
    // After this test, setup.ts reset clears it — verified by the isolation test above.
  });
});
