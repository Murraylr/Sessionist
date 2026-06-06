/**
 * Sanity checks for the test harness itself + a sample green/red split.
 * These prove the fake chrome API, IndexedDB, and module resolution all work
 * before the real suites build on them.
 */

import { describe, it, expect } from 'vitest';
import { control } from './harness/fakeChrome';
import {
  getSettings,
  patchSettings,
  DEFAULT_SETTINGS,
} from '@/services/storage/settingsRepository';
import { listCookies } from '@/services/cookies/cookieService';
import { readPageStorage } from '@/services/capture/pageScript';
import { NotImplementedError } from '@/lib/result';

describe('harness: chrome.storage', () => {
  it('round-trips and applies defaults (settingsRepository is implemented → green)', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    const next = await patchSettings({ telemetryOptIn: true });
    expect(next.telemetryOptIn).toBe(true);
    expect((await getSettings()).telemetryOptIn).toBe(true);
  });

  it('isolates state between tests', async () => {
    // telemetryOptIn from the previous test must not leak here.
    expect((await getSettings()).telemetryOptIn).toBe(false);
  });
});

describe('harness: chrome.cookies', () => {
  it('matches by domain and url', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: '.example.com' },
      { name: 'c', domain: 'other.com' },
    ]);
    const all = await chrome.cookies.getAll({ domain: 'example.com' });
    expect(all.map((c) => c.name).sort()).toEqual(['a', 'b']);
  });
});

describe('harness: chrome.scripting executes the injected fn against tab storage', () => {
  it('reads the target tab web storage', async () => {
    const tab = control.addTab({
      url: 'https://example.com/app',
      localStorage: { token: 'xyz' },
      sessionStorage: { tmp: '1' },
    });
    control.grantOrigin('https://example.com/*');
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPageStorage,
    });
    expect(result).toEqual({ localStorage: { token: 'xyz' }, sessionStorage: { tmp: '1' } });
  });
});

describe('red-but-clean: unimplemented service reaches real code', () => {
  it('listCookies throws NotImplementedError (not an infra error)', async () => {
    control.grantOrigin('https://example.com/*');
    await expect(listCookies('https://example.com')).rejects.toBeInstanceOf(NotImplementedError);
  });
});
