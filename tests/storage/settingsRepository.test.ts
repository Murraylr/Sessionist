/**
 * Tests for src/services/storage/settingsRepository.ts (CONTRACTS §11).
 *
 * settingsRepository is ALREADY IMPLEMENTED → all tests here must be GREEN now.
 *
 * Contract (CONTRACTS.md §11):
 *  - getSettings() merges stored values over DEFAULT_SETTINGS.
 *  - telemetryOptIn defaults false.
 *  - onboardingComplete defaults false.
 *  - freeProfileLimit defaults 3.
 *  - theme defaults 'system'.
 *  - grantedOrigins defaults [].
 *  - patchSettings merges + persists.
 *  - Partial stored values merge over defaults (missing stored keys fall back to defaults).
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

  it('has grantedOrigins: []', () => {
    expect(DEFAULT_SETTINGS.grantedOrigins).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// getSettings — defaults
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
});

// ---------------------------------------------------------------------------
// patchSettings
// ---------------------------------------------------------------------------

describe('settingsRepository.patchSettings', () => {
  it('merges a single field update and returns the merged result', async () => {
    const next = await patchSettings({ telemetryOptIn: true });
    expect(next.telemetryOptIn).toBe(true);
    // Other fields should retain their defaults
    expect(next.onboardingComplete).toBe(false);
    expect(next.freeProfileLimit).toBe(3);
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

  it('can update theme to dark', async () => {
    await patchSettings({ theme: 'dark' });
    expect((await getSettings()).theme).toBe('dark');
  });

  it('can update theme to light', async () => {
    await patchSettings({ theme: 'light' });
    expect((await getSettings()).theme).toBe('light');
  });

  it('can update freeProfileLimit', async () => {
    await patchSettings({ freeProfileLimit: 5 });
    expect((await getSettings()).freeProfileLimit).toBe(5);
  });

  it('can set grantedOrigins to a non-empty array', async () => {
    await patchSettings({ grantedOrigins: ['https://example.com/*'] });
    expect((await getSettings()).grantedOrigins).toEqual(['https://example.com/*']);
  });

  it('sequential patches accumulate (each patch does not reset unmentioned fields)', async () => {
    await patchSettings({ telemetryOptIn: true });
    await patchSettings({ onboardingComplete: true });

    const settings = await getSettings();
    expect(settings.telemetryOptIn).toBe(true);
    expect(settings.onboardingComplete).toBe(true);
  });

  it('returns the full merged AppSettings object (not just the patched fields)', async () => {
    const result = await patchSettings({ telemetryOptIn: true });
    expect(result).toHaveProperty('telemetryOptIn');
    expect(result).toHaveProperty('onboardingComplete');
    expect(result).toHaveProperty('theme');
    expect(result).toHaveProperty('freeProfileLimit');
    expect(result).toHaveProperty('grantedOrigins');
  });
});

// ---------------------------------------------------------------------------
// Partial stored values merge over defaults (CONTRACTS §11)
// ---------------------------------------------------------------------------

describe('settingsRepository.getSettings: partial stored values merge over defaults', () => {
  it('missing stored keys fall back to defaults', async () => {
    // Seed storage with only one field to simulate an older stored settings
    // blob that does not yet contain all keys (e.g. after a settings schema update).
    control.seedStorage({ settings: { telemetryOptIn: true } });

    const settings = await getSettings();

    // The stored field should be present
    expect(settings.telemetryOptIn).toBe(true);
    // Unset fields must fall back to defaults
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

  it('a stored freeProfileLimit of 0 is NOT overridden by the default 3', async () => {
    // Edge case: 0 is falsy but it is a valid stored value.
    control.seedStorage({ settings: { freeProfileLimit: 0 } });
    const settings = await getSettings();
    // Implementation uses spread merge so 0 overrides default 3.
    // (If the implementation uses || instead of ??, this test will catch the bug.)
    expect(settings.freeProfileLimit).toBe(0);
  });

  it('a stored telemetryOptIn of false is explicitly false (not missing)', async () => {
    control.seedStorage({ settings: { telemetryOptIn: false } });
    const settings = await getSettings();
    expect(settings.telemetryOptIn).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Isolation between tests
// ---------------------------------------------------------------------------

describe('settingsRepository: test isolation', () => {
  it('does not retain state from a previous test (chrome.storage reset)', async () => {
    // If any earlier test in this file patched settings, the reset in
    // setup.ts beforeEach must have cleared it.
    const settings = await getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });
});
