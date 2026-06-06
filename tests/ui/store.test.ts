/**
 * Tests for the Zustand UI store (src/state/store.ts).
 * Validates every action updates only the expected slice of state.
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
});

describe('store: setProfiles', () => {
  it('replaces the profiles list', () => {
    const p = makeProfile();
    useStore.getState().setProfiles([p]);
    expect(useStore.getState().profiles).toEqual([p]);
  });
});

describe('store: setSnapshots', () => {
  it('replaces the snapshots list', () => {
    const s = makeSnapshot();
    useStore.getState().setSnapshots([s]);
    expect(useStore.getState().snapshots).toEqual([s]);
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
});

describe('store: setGrantedOrigins', () => {
  it('replaces the granted origins list', () => {
    useStore.getState().setGrantedOrigins(['https://example.com', 'https://other.com']);
    expect(useStore.getState().grantedOrigins).toEqual([
      'https://example.com',
      'https://other.com',
    ]);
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
});
