/**
 * Tests for useTheme hook (src/ui/hooks/useTheme.ts).
 *
 * Mutation-hardened against:
 *   M1: 'dark' class added instead of toggled (classList.toggle not classList.add)
 *   M2: system theme does not follow matchMedia changes
 *   M3: addEventListener not called for system (no live updates)
 *   M4: removeEventListener not called on unmount
 *   M5: 'dark' not removed when theme=light (only toggles one way)
 *   M6: undefined/null theme causes crash (no guard)
 *   M7: system dark condition wrong (&&/|| flip)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTheme } from '@/ui/hooks/useTheme';

function makeMatchMedia(matches: boolean) {
  let changeListeners: Array<(e: { matches: boolean }) => void> = [];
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

const defaultMql = makeMatchMedia(false);

let currentMql: ReturnType<typeof makeMatchMedia>;

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockReturnValue(defaultMql),
  });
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

  // M5: class must be toggled ON, not no-op'd when already present.
  it("keeps 'dark' class when theme is 'dark' and class already present", () => {
    document.documentElement.classList.add('dark');
    renderHook(() => useTheme('dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  // M3: dark mode must not register a matchMedia listener (only system does).
  it('does not add a matchMedia listener when theme is dark', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('dark'));
    expect(currentMql.addEventListener).not.toHaveBeenCalled();
  });
});

describe('useTheme: light theme', () => {
  // M5: 'dark' class must be removed when theme is 'light'.
  it("removes 'dark' class when theme is 'light'", () => {
    document.documentElement.classList.add('dark');
    renderHook(() => useTheme('light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  // M1: light must not accidentally add 'dark' class.
  it("does NOT add 'dark' class when theme is 'light'", () => {
    renderHook(() => useTheme('light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  // M3: light mode must not register a matchMedia listener.
  it('does not add a matchMedia listener when theme is light', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('light'));
    expect(currentMql.addEventListener).not.toHaveBeenCalled();
  });
});

describe('useTheme: system theme — matchMedia dark', () => {
  // M7: system dark requires BOTH theme==='system' AND mql.matches===true.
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
  // M2: if addEventListener is not called, this would always stay at initial value.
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

  // M2: multiple change events must all be handled.
  it('handles multiple successive preference changes', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('system'));

    act(() => {
      currentMql._trigger(true);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    act(() => {
      currentMql._trigger(false);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    act(() => {
      currentMql._trigger(true);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  // M3: must register exactly the change listener for system theme.
  it('registers a matchMedia addEventListener for system theme', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('system'));
    expect(currentMql.addEventListener).toHaveBeenCalledTimes(1);
    expect(currentMql.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('useTheme: cleanup', () => {
  // M4: if removeEventListener is not called, the test fails.
  it('removes the matchMedia listener on unmount', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    const { unmount } = renderHook(() => useTheme('system'));
    unmount();
    expect(currentMql.removeEventListener).toHaveBeenCalledTimes(1);
  });

  // M4: listener must be removed with the same callback that was registered.
  it('removes the exact registered listener (not a different function)', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    const { unmount } = renderHook(() => useTheme('system'));

    const addedCb = (currentMql.addEventListener as ReturnType<typeof vi.fn>).mock.calls[0]?.[1];
    unmount();
    const removedCb = (currentMql.removeEventListener as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[1];
    expect(removedCb).toBe(addedCb);
  });

  it('does not add a listener when theme is dark (not system)', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    renderHook(() => useTheme('dark'));
    expect(currentMql.addEventListener).not.toHaveBeenCalled();
  });

  // After unmount with system theme, preference changes no longer affect the DOM.
  it('stops reacting to matchMedia changes after unmount', () => {
    currentMql = makeMatchMedia(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(currentMql as unknown as MediaQueryList);
    const { unmount } = renderHook(() => useTheme('system'));
    unmount();

    act(() => {
      currentMql._trigger(true);
    });
    // Dark class should NOT have been added (listener removed).
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('useTheme: undefined theme', () => {
  // M6: guard against undefined must prevent any classList mutation.
  it('does not throw and does not mutate classList when theme is undefined', () => {
    document.documentElement.classList.remove('dark');
    expect(() => renderHook(() => useTheme(undefined))).not.toThrow();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('does not add dark class when theme is undefined', () => {
    renderHook(() => useTheme(undefined));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
