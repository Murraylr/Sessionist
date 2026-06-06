/**
 * Tests for useTheme hook (src/ui/hooks/useTheme.ts).
 *
 * The hook toggles the 'dark' class on document.documentElement based on the
 * theme setting. 'system' defers to window.matchMedia.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTheme } from '@/ui/hooks/useTheme';

// jsdom doesn't implement matchMedia. Provide a writable stub that individual
// tests can override via vi.spyOn.

function makeMatchMedia(matches: boolean) {
  let changeListeners: Array<(e: { matches: boolean }) => void> = [];
  // Use a plain object so we can mutate `matches` when _trigger is called.
  const mql: {
    matches: boolean;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
    _trigger: (m: boolean) => void;
  } = {
    matches,
    addEventListener: vi.fn((_type: string, cb: (e: { matches: boolean }) => void) => {
      changeListeners.push(cb);
    }),
    removeEventListener: vi.fn((_type: string, cb: (e: { matches: boolean }) => void) => {
      changeListeners = changeListeners.filter((l) => l !== cb);
    }),
    _trigger: (newMatches: boolean) => {
      mql.matches = newMatches;
      changeListeners.forEach((cb) => cb({ matches: newMatches }));
    },
  };
  return mql;
}

// Default (non-matching) MQL stub used for dark/light tests.
const defaultMql = makeMatchMedia(false);

let currentMql: ReturnType<typeof makeMatchMedia>;

beforeEach(() => {
  // Install a default stub so the hook doesn't throw even when theme is
  // 'dark' or 'light' (the hook always calls matchMedia unconditionally).
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockReturnValue(defaultMql),
  });
  // Ensure document.documentElement starts without 'dark'.
  document.documentElement.classList.remove('dark');
});

afterEach(() => {
  document.documentElement.classList.remove('dark');
});

describe('useTheme: dark theme', () => {
  it("adds 'dark' class to documentElement when theme is 'dark'", () => {
    renderHook(() => useTheme('dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});

describe('useTheme: light theme', () => {
  it("removes 'dark' class when theme is 'light'", () => {
    document.documentElement.classList.add('dark');
    renderHook(() => useTheme('light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('useTheme: system theme — matchMedia dark', () => {
  it("adds 'dark' when system prefers dark", () => {
    currentMql = makeMatchMedia(true);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('system'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it("removes 'dark' when system prefers light", () => {
    document.documentElement.classList.add('dark');
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('system'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('useTheme: system theme — follows matchMedia changes', () => {
  it("toggles 'dark' when the system preference changes", () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('system'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    act(() => {
      currentMql._trigger(true);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    act(() => {
      currentMql._trigger(false);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('useTheme: cleanup', () => {
  it('removes the matchMedia listener on unmount', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    const { unmount } = renderHook(() => useTheme('system'));
    unmount();
    expect(currentMql.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('does not add a listener when theme is dark (not system)', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('dark'));
    expect(currentMql.addEventListener).not.toHaveBeenCalled();
  });
});

describe('useTheme: undefined theme', () => {
  it('does not throw and does not mutate classList when theme is undefined', () => {
    document.documentElement.classList.remove('dark');
    expect(() => renderHook(() => useTheme(undefined))).not.toThrow();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
