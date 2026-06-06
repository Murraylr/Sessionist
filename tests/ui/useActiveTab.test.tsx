/**
 * Tests for useActiveTab hook (src/ui/hooks/useActiveTab.ts).
 *
 * The hook queries chrome.tabs and keeps the store in sync when the user
 * activates or navigates a tab. The fakeChrome from the harness provides the
 * events; we use control.addTab / control.triggerTabActivated to drive them.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useActiveTab } from '@/ui/hooks/useActiveTab';
import { useStore } from '@/state/store';
import { control } from '../harness/fakeChrome';
import { resetStore } from './helpers';

beforeEach(() => {
  resetStore();
  // control.reset() was already called by setup.ts beforeEach, but we also
  // reset the store separately.
});

describe('useActiveTab: resolves active origin from chrome.tabs.query', () => {
  it('sets activeOrigin to the origin of the active tab', async () => {
    control.addTab({ url: 'https://example.com/dashboard', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://example.com'));
  });

  it('sets activeTabId to the tab id', async () => {
    const tab = control.addTab({ url: 'https://foo.com/', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeTabId).toBe(tab.id));
  });

  it('sets activeOrigin to null when no active tab has a url', async () => {
    // No tabs seeded — query returns empty array.
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBeNull());
  });

  it('parses origin correctly (strips path)', async () => {
    control.addTab({ url: 'https://app.example.com:8080/some/path?q=1', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://app.example.com:8080'));
  });
});

describe('useActiveTab: updates on tab-activated event', () => {
  it('re-resolves when onActivated fires', async () => {
    const tab1 = control.addTab({ url: 'https://first.com/', active: true, id: 10 });
    const tab2 = control.addTab({ url: 'https://second.com/', active: false, id: 11 });

    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://first.com'));

    // Make tab2 active and fire the event.
    tab1.active = false;
    tab2.active = true;

    act(() => {
      control.triggerTabActivated(tab2.id);
    });

    await waitFor(() => expect(result.current.activeOrigin).toBe('https://second.com'));
  });
});

describe('useActiveTab: updates on tab-updated event (status/url change)', () => {
  it('re-resolves when onUpdated fires with status=complete', async () => {
    const tab = control.addTab({ url: 'https://before.com/', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://before.com'));

    // Simulate navigation completion.
    tab.url = 'https://after.com/';
    act(() => {
      chrome.tabs.onUpdated._emit(tab.id, { status: 'complete' }, tab as never);
    });

    await waitFor(() => expect(result.current.activeOrigin).toBe('https://after.com'));
  });

  it('ignores updates that have neither status nor url', async () => {
    const querySpy = vi.spyOn(chrome.tabs, 'query');
    control.addTab({ url: 'https://stable.com/', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://stable.com'));

    const callsBefore = querySpy.mock.calls.length;
    act(() => {
      chrome.tabs.onUpdated._emit(1, {}, {} as never);
    });
    // No additional query should fire (the hook only re-resolves for status/url).
    expect(querySpy.mock.calls.length).toBe(callsBefore);
  });
});

describe('useActiveTab: cleanup on unmount', () => {
  it('removes listeners on unmount', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    const { unmount, result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBeTruthy());

    // Spy on removeListener; call count should increase on unmount.
    const onActivatedRemove = vi.spyOn(chrome.tabs.onActivated, 'removeListener');
    unmount();
    expect(onActivatedRemove).toHaveBeenCalledTimes(1);
  });
});

describe('useActiveTab: also updates the store', () => {
  it('reflects activeOrigin in the Zustand store', async () => {
    control.addTab({ url: 'https://store-check.com/', active: true });
    renderHook(() => useActiveTab());
    await waitFor(() => expect(useStore.getState().activeOrigin).toBe('https://store-check.com'));
  });
});
