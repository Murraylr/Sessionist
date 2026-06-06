/**
 * Tests for useBackground hook (src/ui/hooks/useBackground.ts).
 *
 * The hook wraps chrome.runtime.sendMessage calls in loading/error state and
 * unwraps the BgEnvelope. All chrome interactions are mocked.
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

  it('clears the error state on a successful call', async () => {
    // First call fails, second succeeds — error should be cleared.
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

  it('handles a missing error field gracefully', async () => {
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
    // Start call without awaiting
    let callPromise: Promise<unknown>;
    act(() => {
      callPromise = result.current.call({ type: 'settings/get' } as never);
    });
    // loading should be true now
    expect(result.current.loading).toBe(true);
    // Resolve and await
    await act(async () => {
      resolveMsg({ ok: true, value: 'x' });
      await callPromise!;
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
});

describe('useBackground: call referential stability', () => {
  it('call is the same function reference across renders', () => {
    const { result, rerender } = renderHook(() => useBackground());
    const first = result.current.call;
    rerender();
    expect(result.current.call).toBe(first);
  });
});

describe('useBackground: thrown error', () => {
  it('sets error when sendMessage throws', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockRejectedValue(new Error('network failure'));
    const { result } = renderHook(() => useBackground());
    await act(async () => {
      await result.current.call({ type: 'settings/get' } as never);
    });
    expect(result.current.error).toContain('network failure');
  });
});
