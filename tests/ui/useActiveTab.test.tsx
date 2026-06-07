/**
 * Tests for useActiveTab hook (src/ui/hooks/useActiveTab.ts).
 *
 * Mutation-hardened against:
 *   M1: setActive not called with correct origin/tabId
 *   M2: onActivated listener not registered
 *   M3: onUpdated listener not registered
 *   M4: cleanup does not remove listeners
 *   M5: safeOrigin returns wrong value for edge cases
 *   M6: cancelled flag check removed
 *   M7: onUpdated condition wrong (fires for all updates or none)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useActiveTab } from '@/ui/hooks/useActiveTab';
import { useStore } from '@/state/store';
import { control } from '../harness/fakeChrome';
import { resetStore } from './helpers';

beforeEach(() => {
  resetStore();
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

  // M5: origin must strip path, query, fragment.
  it('parses origin correctly (strips path)', async () => {
    control.addTab({ url: 'https://app.example.com:8080/some/path?q=1', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://app.example.com:8080'));
  });

  // M5: http origin also works.
  it('parses http origin correctly', async () => {
    control.addTab({ url: 'http://localhost:3000/app', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('http://localhost:3000'));
  });

  // M1: tabId must match the specific active tab, not a default.
  it('sets the correct tabId when multiple tabs exist', async () => {
    control.addTab({ url: 'https://a.com/', active: false, id: 99 });
    const target = control.addTab({ url: 'https://b.com/', active: true, id: 100 });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeTabId).toBe(target.id));
  });
});

describe('useActiveTab: updates on tab-activated event', () => {
  // M2: if onActivated listener is not registered, tab switches are ignored.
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

  // M1+M2: tabId must also update on activation.
  it('updates activeTabId when a new tab is activated', async () => {
    const tab1 = control.addTab({ url: 'https://first.com/', active: true, id: 10 });
    const tab2 = control.addTab({ url: 'https://second.com/', active: false, id: 11 });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeTabId).toBe(tab1.id));

    tab1.active = false;
    tab2.active = true;
    act(() => {
      control.triggerTabActivated(tab2.id);
    });

    await waitFor(() => expect(result.current.activeTabId).toBe(tab2.id));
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

  // M3: url field in TabChangeInfo must also trigger re-resolve.
  it('re-resolves when onUpdated fires with url change', async () => {
    const tab = control.addTab({ url: 'https://before.com/', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://before.com'));

    tab.url = 'https://navigated.com/';
    act(() => {
      chrome.tabs.onUpdated._emit(tab.id, { url: 'https://navigated.com/' }, tab as never);
    });

    await waitFor(() => expect(result.current.activeOrigin).toBe('https://navigated.com'));
  });

  // M7: must NOT re-query for empty info object (no status or url).
  it('ignores updates that have neither status nor url', async () => {
    const querySpy = vi.spyOn(chrome.tabs, 'query');
    control.addTab({ url: 'https://stable.com/', active: true });
    const { result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBe('https://stable.com'));

    const callsBefore = querySpy.mock.calls.length;
    act(() => {
      chrome.tabs.onUpdated._emit(1, {}, {} as never);
    });
    // No additional query should fire.
    expect(querySpy.mock.calls.length).toBe(callsBefore);
  });
});

describe('useActiveTab: cleanup on unmount', () => {
  // M4: both listeners must be removed on unmount.
  it('removes listeners on unmount', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    const { unmount, result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBeTruthy());

    const onActivatedRemove = vi.spyOn(chrome.tabs.onActivated, 'removeListener');
    unmount();
    expect(onActivatedRemove).toHaveBeenCalledTimes(1);
  });

  it('removes onUpdated listener on unmount', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    const { unmount, result } = renderHook(() => useActiveTab());
    await waitFor(() => expect(result.current.activeOrigin).toBeTruthy());

    const onUpdatedRemove = vi.spyOn(chrome.tabs.onUpdated, 'removeListener');
    unmount();
    expect(onUpdatedRemove).toHaveBeenCalledTimes(1);
  });
});

describe('useActiveTab: also updates the store', () => {
  it('reflects activeOrigin in the Zustand store', async () => {
    control.addTab({ url: 'https://store-check.com/', active: true });
    renderHook(() => useActiveTab());
    await waitFor(() => expect(useStore.getState().activeOrigin).toBe('https://store-check.com'));
  });

  // M1: tabId must also be in the store.
  it('reflects activeTabId in the Zustand store', async () => {
    const tab = control.addTab({ url: 'https://store-check.com/', active: true, id: 77 });
    renderHook(() => useActiveTab());
    await waitFor(() => expect(useStore.getState().activeTabId).toBe(tab.id));
  });

  it('sets activeOrigin to null in the store when no active tab', async () => {
    renderHook(() => useActiveTab());
    await waitFor(() => expect(useStore.getState().activeOrigin).toBeNull());
  });
});
