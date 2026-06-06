/**
 * Shared render helpers and mock factories for UI tests.
 *
 * Every test that renders a React component must start from a clean Zustand
 * store so store mutations don't bleed between tests. We reset via the store's
 * setState (internal Zustand API) rather than touching production code.
 */

import React from 'react';
import { render, type RenderResult } from '@testing-library/react';
import { vi } from 'vitest';
import { useStore } from '@/state/store';

// ---------------------------------------------------------------------------
// jsdom matchMedia stub — install once per module (idempotent)
// ---------------------------------------------------------------------------

/**
 * jsdom does not implement window.matchMedia. Call this in beforeAll() in any
 * test file that renders components that use useTheme (or App, which uses it).
 * It is idempotent: calling it twice is safe.
 */
export function stubMatchMedia(defaultMatches = false) {
  if (
    !(window as Window & typeof globalThis & { _matchMediaStubbed?: boolean })._matchMediaStubbed
  ) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: defaultMatches,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    (window as Window & typeof globalThis & { _matchMediaStubbed?: boolean })._matchMediaStubbed =
      true;
  }
}
import type { BgRequest, BgEnvelope, BgResponseMap } from '@/types/messages';
import type { AppSettings } from '@/services/storage/settingsRepository';
import {
  makeProfile,
  makeSnapshot,
  makeEntitlement,
  makeCookie,
  makeStoreResult,
} from '../harness/factories';

export { makeProfile, makeSnapshot, makeEntitlement, makeCookie, makeStoreResult };

// ---------------------------------------------------------------------------
// Store reset — avoids cross-test state leakage
// ---------------------------------------------------------------------------

/** Reset the Zustand store to its initial state before each test. */
export function resetStore() {
  useStore.setState({
    view: 'cookies',
    activeOrigin: null,
    activeTabId: null,
    cookies: [],
    profiles: [],
    snapshots: [],
    entitlement: null,
    grantedOrigins: [],
    settings: null,
    loading: false,
    error: null,
  });
}

// ---------------------------------------------------------------------------
// Default settings factory
// ---------------------------------------------------------------------------

export function makeSettings(over: Partial<AppSettings> = {}): AppSettings {
  return {
    theme: 'system',
    telemetryOptIn: false,
    onboardingComplete: true,
    grantedOrigins: [],
    freeProfileLimit: 3,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// sendMessage mock helpers
// ---------------------------------------------------------------------------

type HandlerMap = {
  [K in BgRequest['type']]?: (msg: Extract<BgRequest, { type: K }>) => BgResponseMap[K];
};

/**
 * Install a vi.spyOn mock for chrome.runtime.sendMessage that dispatches by
 * message type. Unknown types resolve to {ok:false,error:'unhandled'}.
 */
export function mockSendMessage(handlers: HandlerMap) {
  return vi.spyOn(chrome.runtime, 'sendMessage').mockImplementation(async (msg: unknown) => {
    const m = msg as BgRequest;
    const h = handlers[m.type as BgRequest['type']] as ((msg: BgRequest) => unknown) | undefined;
    if (!h) return { ok: false, error: `unhandled: ${m.type}` } as BgEnvelope<never>;
    try {
      const value = await h(m as never);
      return { ok: true, value } as BgEnvelope<typeof value>;
    } catch (e) {
      return { ok: false, error: String(e) } as BgEnvelope<never>;
    }
  });
}

/** Shorthand: return a fixed value for one message type. */
export function okFor<T extends BgRequest['type']>(
  _type: T,
  value: BgResponseMap[T],
): BgEnvelope<BgResponseMap[T]> {
  return { ok: true, value };
}

// ---------------------------------------------------------------------------
// Render wrapper
// ---------------------------------------------------------------------------

/** Render a component inside a plain React tree (no Router needed). */
export function renderUI(ui: React.ReactElement): RenderResult {
  return render(ui);
}
