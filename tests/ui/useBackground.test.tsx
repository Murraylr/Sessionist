/**
 * Tests for useBackground hook (src/ui/hooks/useBackground.ts).
 *
 * Mutation-hardened against:
 *   M1: ok check inverted
 *   M2: setError(null) removed from success path
 *   M3: inFlight counter not decremented
 *   M4: inFlight===0 guard removed (loading drops prematurely)
 *   M5: useCallback deps wrong (call not stable)
 *   M6: catch block removed
 *   M7: wrong fallback string in res?.error ?? 'Unknown error'
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBackground } from '@/ui/hooks/useBackground';
import { resetStore } from './helpers';

beforeEach(() => {
  resetStore();
});

describe('useBackground: ok envelope → value', () => {
  it('returns the unwrapped value on ok:true', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: true, value: 'hello' });
    const { result } = renderHook(() => useBackground());
    let val: unknown;
    await act(async () => {
      val = await result.current.call({ type: 'settings/get' } as never);
    });
    expect(val).toBe('hello');
  });

  // M2: if setError(null) is removed, error stays after success.
  it('clears the error state on a successful call', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage')
      .mockResolvedValueOnce({ ok: false, error: 'boom' })
      .mockResolvedValueOnce({ ok: true, value: 42 });
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toBe('boom');
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toBeNull();
  });

  // M1: if ok check is inverted, success would set error.
  it('error is null after a successful call', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: true, value: 'fine' });
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toBeNull();
  });

  it('returns an object value correctly', async () => {
    const obj = { id: 'x', tier: 'pro' };
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: true, value: obj });
    const { result } = renderHook(() => useBackground());
    let val: unknown;
    await act(async () => {
      val = await result.current.call({ type: 'entitlement/get' } as never);
    });
    expect(val).toEqual(obj);
  });
});

describe('useBackground: error envelope → null + error state', () => {
  it('returns null when ok:false', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: false, error: 'bad call' });
    const { result } = renderHook(() => useBackground());
    let val: unknown;
    await act(async () => {
      val = await result.current.call({ type: 'settings/get' } as never);
    });
    expect(val).toBeNull();
  });

  it('sets error string when ok:false', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: false, error: 'bad call' });
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toBe('bad call');
  });

  // M7: wrong fallback string produces wrong message.
  it('handles a missing error field gracefully with "Unknown error"', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: false });
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toBe('Unknown error');
  });

  it('returns null when sendMessage resolves undefined (no background listener)', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue(undefined);
    const { result } = renderHook(() => useBackground());
    let val: unknown;
    await act(async () => {
      val = await result.current.call({ type: 'settings/get' } as never);
    });
    expect(val).toBeNull();
  });

  // Exact error string is surfaced.
  it('surfaces the exact error string from the envelope', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({
      ok: false,
      error: 'quota exceeded',
    });
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toBe('quota exceeded');
  });
});

describe('useBackground: loading flag', () => {
  it('is true during an in-flight call and false after', async () => {
    let resolveMsg!: (v: unknown) => void;
    vi.spyOn(chrome.runtime, 'sendMessage').mockReturnValue(
      new Promise((r) => {
        resolveMsg = r;
      }),
    );
    const { result } = renderHook(() => useBackground());
    let callPromise: Promise<unknown>;
    act(() => {
      callPromise = result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      resolveMsg({ ok: true, value: 'x' });
      await callPromise!;
    });
    expect(result.current.loading).toBe(false);
  });

  it('is false before any call is made', () => {
    const { result } = renderHook(() => useBackground());
    expect(result.current.loading).toBe(false);
  });

  // Loading must drop back to false on error response too.
  it('is false after a failed call', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: false, error: 'err' });
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.loading).toBe(false);
  });

  // Loading must drop back to false even when sendMessage throws.
  it('is false after a thrown error', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('network'));
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.loading).toBe(false);
  });
});

describe('useBackground: concurrent calls — loading counter', () => {
  it('does not turn loading off until the last call resolves', async () => {
    const resolvers: Array<(v: unknown) => void> = [];
    vi.spyOn(chrome.runtime, 'sendMessage').mockImplementation(
      () => new Promise((r) => resolvers.push(r)),
    );
    const { result } = renderHook(() => useBackground());

    let p1: Promise<unknown>, p2: Promise<unknown>;
    act(() => {
      p1 = result.current.call({ type: 'settings/get' } as never);
      p2 = result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.loading).toBe(true);

    // Resolve first — loading should still be true (second is in flight).
    await act(async () => {
      resolvers[0]!({ ok: true, value: 1 });
      await p1!;
    });
    expect(result.current.loading).toBe(true);

    // Resolve second — now loading drops.
    await act(async () => {
      resolvers[1]!({ ok: true, value: 2 });
      await p2!;
    });
    expect(result.current.loading).toBe(false);
  });

  // Three concurrent calls: loading stays until all done.
  it('stays loading through three concurrent calls until all resolve', async () => {
    const resolvers: Array<(v: unknown) => void> = [];
    vi.spyOn(chrome.runtime, 'sendMessage').mockImplementation(
      () => new Promise((r) => resolvers.push(r)),
    );
    const { result } = renderHook(() => useBackground());

    let p1: Promise<unknown>, p2: Promise<unknown>, p3: Promise<unknown>;
    act(() => {
      p1 = result.current.call({ type: 'settings/get' } as never);
      p2 = result.current.call({ type: 'settings/get' } as never);
      p3 = result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolvers[0]!({ ok: true, value: 1 });
      await p1!;
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolvers[1]!({ ok: true, value: 2 });
      await p2!;
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolvers[2]!({ ok: true, value: 3 });
      await p3!;
    });
    expect(result.current.loading).toBe(false);
  });
});

describe('useBackground: call referential stability', () => {
  // M5: if useCallback deps are wrong, call gets a new ref on each render.
  it('call is the same function reference across renders', () => {
    const { result, rerender } = renderHook(() => useBackground());
    const first = result.current.call;
    rerender();
    expect(result.current.call).toBe(first);
  });

  it('call stays stable across multiple rerenders', () => {
    const { result, rerender } = renderHook(() => useBackground());
    const first = result.current.call;
    rerender();
    rerender();
    rerender();
    expect(result.current.call).toBe(first);
  });
});

describe('useBackground: thrown error', () => {
  // M6: if catch block is removed, crash instead of setting error.
  it('sets error when sendMessage throws', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('network failure'));
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toContain('network failure');
  });

  it('returns null when sendMessage throws', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('timeout'));
    const { result } = renderHook(() => useBackground());
    let val: unknown;
    await act(async () => {
      val = await result.current.call({ type: 'settings/get' } as never);
    });
    expect(val).toBeNull();
  });
});
