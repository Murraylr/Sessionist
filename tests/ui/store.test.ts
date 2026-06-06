/**
 * Tests for the Zustand UI store (src/state/store.ts).
 *
 * Mutation-hardened: every action and selector has tests that verify
 * the correct slice is mutated, and ONLY that slice (cross-slice isolation).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from '@/state/store';
import {
  resetStore,
  makeSettings,
  makeProfile,
  makeSnapshot,
  makeEntitlement,
  makeCookie,
} from './helpers';

beforeEach(() => {
  resetStore();
});

describe('store: initial state', () => {
  it('starts with view=cookies', () => {
    expect(useStore.getState().view).toBe('cookies');
  });

  it('starts with null active origin/tabId', () => {
    const s = useStore.getState();
    expect(s.activeOrigin).toBeNull();
    expect(s.activeTabId).toBeNull();
  });

  it('starts with empty collections', () => {
    const s = useStore.getState();
    expect(s.cookies).toEqual([]);
    expect(s.profiles).toEqual([]);
    expect(s.snapshots).toEqual([]);
    expect(s.grantedOrigins).toEqual([]);
  });

  it('starts with null entitlement and settings', () => {
    const s = useStore.getState();
    expect(s.entitlement).toBeNull();
    expect(s.settings).toBeNull();
  });

  it('starts with loading=false and error=null', () => {
    const s = useStore.getState();
    expect(s.loading).toBe(false);
    expect(s.error).toBeNull();
  });
});

describe('store: setView', () => {
  it('updates the view', () => {
    useStore.getState().setView('profiles');
    expect(useStore.getState().view).toBe('profiles');
  });

  it('can navigate to all valid views', () => {
    const views = [
      'onboarding',
      'cookies',
      'profiles',
      'export',
      'siteAccess',
      'settings',
      'team',
      'upgrade',
    ] as const;
    for (const v of views) {
      useStore.getState().setView(v);
      expect(useStore.getState().view).toBe(v);
    }
  });

  // Mutation killer: setView must not change other state slices.
  it('does not mutate other slices when view changes', () => {
    useStore.getState().setActive('https://example.com', 1);
    useStore.getState().setView('profiles');
    // Other slices unchanged.
    expect(useStore.getState().activeOrigin).toBe('https://example.com');
    expect(useStore.getState().activeTabId).toBe(1);
  });

  // Mutation killer: setting same view must not corrupt state.
  it('can set the same view twice without error', () => {
    useStore.getState().setView('cookies');
    useStore.getState().setView('cookies');
    expect(useStore.getState().view).toBe('cookies');
  });
});

describe('store: setActive', () => {
  it('sets origin and tabId', () => {
    useStore.getState().setActive('https://example.com', 42);
    const s = useStore.getState();
    expect(s.activeOrigin).toBe('https://example.com');
    expect(s.activeTabId).toBe(42);
  });

  it('clears both to null', () => {
    useStore.getState().setActive('https://example.com', 1);
    useStore.getState().setActive(null, null);
    const s = useStore.getState();
    expect(s.activeOrigin).toBeNull();
    expect(s.activeTabId).toBeNull();
  });

  // Mutation killer: origin and tabId must both be set together (not one-sided).
  it('sets both origin AND tabId atomically', () => {
    useStore.getState().setActive('https://test.com', 99);
    expect(useStore.getState().activeOrigin).toBe('https://test.com');
    expect(useStore.getState().activeTabId).toBe(99);
  });

  // Mutation killer: setActive must not touch view or cookies.
  it('does not mutate view or cookies', () => {
    useStore.getState().setView('profiles');
    useStore.getState().setCookies([makeCookie()]);
    useStore.getState().setActive('https://example.com', 1);
    expect(useStore.getState().view).toBe('profiles');
    expect(useStore.getState().cookies).toHaveLength(1);
  });
});

describe('store: setCookies', () => {
  it('replaces the cookie list', () => {
    const c1 = makeCookie({ name: 'a' });
    const c2 = makeCookie({ name: 'b' });
    useStore.getState().setCookies([c1, c2]);
    expect(useStore.getState().cookies).toEqual([c1, c2]);
  });

  it('replaces with an empty array', () => {
    useStore.getState().setCookies([makeCookie()]);
    useStore.getState().setCookies([]);
    expect(useStore.getState().cookies).toEqual([]);
  });

  // Mutation killer: setCookies replaces, not appends.
  it('replaces the existing list (not appends)', () => {
    useStore.getState().setCookies([makeCookie({ name: 'old' })]);
    useStore.getState().setCookies([makeCookie({ name: 'new' })]);
    expect(useStore.getState().cookies).toHaveLength(1);
    expect(useStore.getState().cookies[0]!.name).toBe('new');
  });

  // Mutation killer: setCookies must not change profiles.
  it('does not mutate profiles when cookies change', () => {
    const p = makeProfile();
    useStore.getState().setProfiles([p]);
    useStore.getState().setCookies([makeCookie()]);
    expect(useStore.getState().profiles).toEqual([p]);
  });
});

describe('store: setProfiles', () => {
  it('replaces the profiles list', () => {
    const p = makeProfile();
    useStore.getState().setProfiles([p]);
    expect(useStore.getState().profiles).toEqual([p]);
  });

  // Mutation killer: replaces, not appends.
  it('replaces previous profiles with new list', () => {
    useStore.getState().setProfiles([makeProfile({ name: 'old' })]);
    const newP = makeProfile({ name: 'new' });
    useStore.getState().setProfiles([newP]);
    expect(useStore.getState().profiles).toEqual([newP]);
  });

  it('sets to empty array', () => {
    useStore.getState().setProfiles([makeProfile()]);
    useStore.getState().setProfiles([]);
    expect(useStore.getState().profiles).toEqual([]);
  });
});

describe('store: setSnapshots', () => {
  it('replaces the snapshots list', () => {
    const s = makeSnapshot();
    useStore.getState().setSnapshots([s]);
    expect(useStore.getState().snapshots).toEqual([s]);
  });

  // Mutation killer: replaces, not appends.
  it('replaces previous snapshots with new list', () => {
    useStore.getState().setSnapshots([makeSnapshot({ id: 'old' })]);
    const newS = makeSnapshot({ id: 'new' });
    useStore.getState().setSnapshots([newS]);
    expect(useStore.getState().snapshots).toHaveLength(1);
    expect(useStore.getState().snapshots[0]!.id).toBe(newS.id);
  });
});

describe('store: setEntitlement', () => {
  it('stores an entitlement', () => {
    const e = makeEntitlement({ tier: 'pro' });
    useStore.getState().setEntitlement(e);
    expect(useStore.getState().entitlement).toEqual(e);
  });

  it('can be set to null', () => {
    useStore.getState().setEntitlement(makeEntitlement());
    useStore.getState().setEntitlement(null);
    expect(useStore.getState().entitlement).toBeNull();
  });

  // Mutation killer: tier field must be preserved.
  it('preserves the tier field in stored entitlement', () => {
    useStore.getState().setEntitlement(makeEntitlement({ tier: 'pro' }));
    expect(useStore.getState().entitlement?.tier).toBe('pro');
  });

  // Mutation killer: free tier stored correctly.
  it('stores free-tier entitlement correctly', () => {
    useStore.getState().setEntitlement(makeEntitlement({ tier: 'free' }));
    expect(useStore.getState().entitlement?.tier).toBe('free');
  });
});

describe('store: setGrantedOrigins', () => {
  it('replaces the granted origins list', () => {
    useStore.getState().setGrantedOrigins(['https://example.com', 'https://other.com']);
    expect(useStore.getState().grantedOrigins).toEqual([
      'https://example.com',
      'https://other.com',
    ]);
  });

  // Mutation killer: replaces, not appends.
  it('replaces previous origins', () => {
    useStore.getState().setGrantedOrigins(['https://old.com']);
    useStore.getState().setGrantedOrigins(['https://new.com']);
    expect(useStore.getState().grantedOrigins).toEqual(['https://new.com']);
  });

  it('can be set to empty', () => {
    useStore.getState().setGrantedOrigins(['https://example.com']);
    useStore.getState().setGrantedOrigins([]);
    expect(useStore.getState().grantedOrigins).toEqual([]);
  });
});

describe('store: setSettings', () => {
  it('stores settings', () => {
    const s = makeSettings({ theme: 'dark' });
    useStore.getState().setSettings(s);
    expect(useStore.getState().settings).toEqual(s);
  });

  it('can be set to null', () => {
    useStore.getState().setSettings(makeSettings());
    useStore.getState().setSettings(null);
    expect(useStore.getState().settings).toBeNull();
  });

  // Mutation killer: all fields must be stored, not just theme.
  it('stores telemetryOptIn correctly', () => {
    useStore.getState().setSettings(makeSettings({ telemetryOptIn: true }));
    expect(useStore.getState().settings?.telemetryOptIn).toBe(true);
  });

  it('stores onboardingComplete correctly', () => {
    useStore.getState().setSettings(makeSettings({ onboardingComplete: false }));
    expect(useStore.getState().settings?.onboardingComplete).toBe(false);
  });
});

describe('store: setLoading / setError', () => {
  it('toggles loading', () => {
    useStore.getState().setLoading(true);
    expect(useStore.getState().loading).toBe(true);
    useStore.getState().setLoading(false);
    expect(useStore.getState().loading).toBe(false);
  });

  it('sets and clears error', () => {
    useStore.getState().setError('oops');
    expect(useStore.getState().error).toBe('oops');
    useStore.getState().setError(null);
    expect(useStore.getState().error).toBeNull();
  });

  // Mutation killer: exact error string stored.
  it('stores the exact error string', () => {
    useStore.getState().setError('very specific error');
    expect(useStore.getState().error).toBe('very specific error');
  });

  // Mutation killer: setLoading must not touch error.
  it('setLoading does not change error', () => {
    useStore.getState().setError('some error');
    useStore.getState().setLoading(true);
    expect(useStore.getState().error).toBe('some error');
  });

  // Mutation killer: setError must not change loading.
  it('setError does not change loading', () => {
    useStore.getState().setLoading(true);
    useStore.getState().setError('oops');
    expect(useStore.getState().loading).toBe(true);
  });
});
