/**
 * Tests for ProfilesView (src/ui/views/ProfilesView.tsx).
 *
 * Mutation-hardened against:
 *   M1: capture form uses window.prompt instead of inline form
 *   M2: Save disabled when name is non-empty (wrong condition)
 *   M3: profiles/capture sent with wrong name or tabId
 *   M4: shouldPromptUpsell not checked, or route to upgrade when false
 *   M5: Switch sends profiles/restore instead of profiles/switch
 *   M6: Restore sends profiles/switch instead of profiles/restore
 *   M7: Delete sends wrong profileId
 *   M8: SwitchResult panel shows wrong styling for succeeded/failed
 *   M9: snapshot list hidden when snapshots exist
 *   M10: snapshots/restore sends wrong snapshotId
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfilesView } from '@/ui/views/ProfilesView';
import { useStore } from '@/state/store';
import { makeProfile, makeSnapshot, makeStoreResult, mockSendMessage, resetStore } from './helpers';

function setTabId(id = 5) {
  useStore.setState({ activeTabId: id });
}

beforeEach(() => {
  resetStore();
  setTabId();
});

// ---------------------------------------------------------------------------
// Render + list
// ---------------------------------------------------------------------------

describe('ProfilesView: renders profiles list', () => {
  it('shows profile names from profiles/list', async () => {
    const p = makeProfile({ name: 'admin / staging' });
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
    });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('admin / staging')).toBeInTheDocument());
  });

  it('shows empty state when no profiles', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText(/No saved profiles/i)).toBeInTheDocument());
  });

  // Mutation killer: profiles list renders multiple profiles.
  it('renders all profiles returned', async () => {
    const p1 = makeProfile({ name: 'Profile A' });
    const p2 = makeProfile({ name: 'Profile B' });
    mockSendMessage({ 'profiles/list': () => [p1, p2], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('Profile A')).toBeInTheDocument());
    expect(screen.getByText('Profile B')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Capture — inline form (NOT window.prompt)
// ---------------------------------------------------------------------------

describe('ProfilesView: Capture toggles inline form', () => {
  // M1: must NOT call window.prompt.
  it('does NOT call window.prompt when Capture is clicked', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByRole('button', { name: /Capture current/i }));
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    expect(promptSpy).not.toHaveBeenCalled();
  });

  it('shows an inline name input after clicking Capture', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByRole('button', { name: /Capture current/i }));
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    expect(screen.getByLabelText(/Profile name/i)).toBeInTheDocument();
  });

  // M2: Save is disabled when name is empty (whitespace-only).
  it('Save is disabled when name is empty', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();
  });

  // M2: Save is disabled when name is whitespace only.
  it('Save is disabled when name is whitespace only', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), '   ');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  // M2: Save is enabled after typing a non-whitespace name.
  it('Save is enabled when a non-empty name is typed', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), 'test');
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
  });

  // Cancel closes the capture form.
  it('Cancel button hides the capture form', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    expect(screen.getByLabelText(/Profile name/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText(/Profile name/i)).not.toBeInTheDocument();
  });
});

describe('ProfilesView: Save sends profiles/capture', () => {
  // M3: must send profiles/capture with the trimmed name and correct tabId.
  it('sends profiles/capture with the name and tabId', async () => {
    const saved = makeProfile({ name: 'my profile' });
    const spy = mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'profiles/capture': () => saved,
      'profiles/shouldPromptUpsell': () => false,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), 'my profile');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'profiles/capture',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { name: string }).name).toBe('my profile');
      expect((call![0] as { tabId: number }).tabId).toBe(5);
    });
  });

  // M3: different tabId in store must be sent correctly.
  it('sends the correct tabId from the store', async () => {
    useStore.setState({ activeTabId: 42 });
    const saved = makeProfile({ name: 'p' });
    const spy = mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'profiles/capture': () => saved,
      'profiles/shouldPromptUpsell': () => false,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), 'p');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'profiles/capture',
      );
      expect((call![0] as { tabId: number }).tabId).toBe(42);
    });
  });

  it('checks shouldPromptUpsell after saving', async () => {
    const saved = makeProfile({ name: 'p' });
    const spy = mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'profiles/capture': () => saved,
      'profiles/shouldPromptUpsell': () => false,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), 'p');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(
        spy.mock.calls.some(
          (c) => (c[0] as { type: string }).type === 'profiles/shouldPromptUpsell',
        ),
      ).toBe(true);
    });
  });

  // M4: routes to upgrade when shouldPromptUpsell returns true.
  it('routes to upgrade when shouldPromptUpsell returns true', async () => {
    const saved = makeProfile({ name: 'p4' });
    mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'profiles/capture': () => saved,
      'profiles/shouldPromptUpsell': () => true,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), 'p4');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(useStore.getState().view).toBe('upgrade'));
  });

  // M4: does NOT route when shouldPromptUpsell returns false.
  it('does NOT route to upgrade when shouldPromptUpsell returns false', async () => {
    const saved = makeProfile({ name: 'p2' });
    mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'profiles/capture': () => saved,
      'profiles/shouldPromptUpsell': () => false,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    await user.type(screen.getByLabelText(/Profile name/i), 'p2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(useStore.getState().view).not.toBe('upgrade');
    });
  });
});

// ---------------------------------------------------------------------------
// Switch
// ---------------------------------------------------------------------------

describe('ProfilesView: Switch sends profiles/switch', () => {
  it('sends profiles/switch with profileId and tabId', async () => {
    const p = makeProfile({ id: 'prof-1', name: 'user A' });
    const switchResult = {
      profileId: 'prof-1',
      snapshotId: 'snap-1',
      results: [makeStoreResult({ store: 'cookies', status: 'applied' })],
      succeeded: true,
    };
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('user A')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'profiles/switch',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { profileId: string }).profileId).toBe('prof-1');
      expect((call![0] as { tabId: number }).tabId).toBe(5);
    });
  });

  // M5: Switch must use profiles/switch, NOT profiles/restore.
  it('Switch does not call profiles/restore', async () => {
    const p = makeProfile({ name: 'user A' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => ({
        profileId: p.id,
        snapshotId: 's',
        results: [],
        succeeded: true,
      }),
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('user A'));
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() =>
      spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'profiles/switch'),
    );
    expect(spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'profiles/restore')).toBe(
      false,
    );
  });

  it('renders the SwitchResult panel after switching', async () => {
    const p = makeProfile({ name: 'user A' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 'snap-1',
      results: [makeStoreResult({ store: 'cookies', status: 'applied' })],
      succeeded: true,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('user A'));
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText(/Switch applied/i)).toBeInTheDocument());
  });

  it('shows pre-switch snapshot note in result panel', async () => {
    const p = makeProfile({ name: 'B' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 'snap-x',
      results: [makeStoreResult()],
      succeeded: true,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('B'));
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText(/snapshot was saved/i)).toBeInTheDocument());
  });

  // M8: succeeded=false shows "with issues" text.
  it('shows "with issues" text when switch does not fully succeed', async () => {
    const p = makeProfile({ name: 'C' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 's',
      results: [makeStoreResult({ store: 'cookies', status: 'failed' })],
      succeeded: false,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('C'));
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText(/with issues/i)).toBeInTheDocument());
  });

  // M8: succeeded=true shows "Switch applied" (NOT "with issues").
  it('shows "Switch applied" and NOT "with issues" when succeeded=true', async () => {
    const p = makeProfile({ name: 'D' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 's',
      results: [makeStoreResult({ store: 'cookies', status: 'applied' })],
      succeeded: true,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('D'));
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText(/Switch applied/i)).toBeInTheDocument());
    expect(screen.queryByText(/with issues/i)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

describe('ProfilesView: Restore sends profiles/restore', () => {
  // M6: Restore must use profiles/restore, NOT profiles/switch.
  it('sends profiles/restore with profileId and tabId', async () => {
    const p = makeProfile({ id: 'prof-2', name: 'user B' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/restore': () => ({
        profileId: 'prof-2',
        snapshotId: 's',
        results: [],
        succeeded: true,
      }),
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('user B'));
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'profiles/restore',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { profileId: string }).profileId).toBe('prof-2');
    });
  });

  it('Restore does not call profiles/switch', async () => {
    const p = makeProfile({ name: 'user B' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/restore': () => ({
        profileId: p.id,
        snapshotId: 's',
        results: [],
        succeeded: true,
      }),
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('user B'));
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() =>
      spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'profiles/restore'),
    );
    expect(spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'profiles/switch')).toBe(
      false,
    );
  });
});

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

describe('ProfilesView: Delete sends profiles/delete', () => {
  // M7: must send profiles/delete with the correct profileId.
  it('sends profiles/delete with the profileId', async () => {
    const p = makeProfile({ id: 'del-1', name: 'to delete' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/delete': () => undefined,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('to delete'));
    await user.click(screen.getByRole('button', { name: /Delete profile to delete/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'profiles/delete',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { profileId: string }).profileId).toBe('del-1');
    });
  });

  // M7: different profile deletes the right one.
  it('sends the exact profileId of the deleted profile', async () => {
    const p1 = makeProfile({ id: 'keep', name: 'Keep Me' });
    const p2 = makeProfile({ id: 'nuke', name: 'Delete Me' });
    const spy = mockSendMessage({
      'profiles/list': () => [p1, p2],
      'snapshots/list': () => [],
      'profiles/delete': () => undefined,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('Delete Me'));
    await user.click(screen.getByRole('button', { name: /Delete profile Delete Me/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'profiles/delete',
      );
      expect((call![0] as { profileId: string }).profileId).toBe('nuke');
    });
  });

  it('delete button has aria-label with profile name', async () => {
    const p = makeProfile({ name: 'aria profile' });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('aria profile'));
    expect(
      screen.getByRole('button', { name: /Delete profile aria profile/i }),
    ).toBeInTheDocument();
  });

  // Mutation killer: refetch after delete.
  it('refetches profiles/list after deleting', async () => {
    const p = makeProfile({ id: 'del-x', name: 'to delete' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/delete': () => undefined,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('to delete'));
    const before = spy.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === 'profiles/list',
    ).length;
    await user.click(screen.getByRole('button', { name: /Delete profile to delete/i }));
    await waitFor(() => {
      const after = spy.mock.calls.filter(
        (c) => (c[0] as { type: string }).type === 'profiles/list',
      ).length;
      expect(after).toBeGreaterThan(before);
    });
  });
});

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

describe('ProfilesView: snapshots list renders and Restore sends snapshots/restore', () => {
  // M9: snapshot list must appear when snapshots exist.
  it('renders the recovery snapshots section when snapshots exist', async () => {
    const snap = makeSnapshot({
      id: 'snap-1',
      origin: 'https://example.com',
      reason: 'pre-switch',
    });
    mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [snap],
    });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText(/Recovery snapshots/i)).toBeInTheDocument());
  });

  // M9: snapshot list is hidden when no snapshots.
  it('does not render Recovery snapshots when there are none', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => screen.getByText(/No saved profiles/i));
    expect(screen.queryByText(/Recovery snapshots/i)).not.toBeInTheDocument();
  });

  // M10: must send snapshots/restore with the correct snapshotId.
  it('sends snapshots/restore with snapshotId when Restore clicked', async () => {
    const snap = makeSnapshot({ id: 'snap-42' });
    const spy = mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [snap],
      'snapshots/restore': () => ({
        profileId: '',
        snapshotId: 'snap-42',
        results: [],
        succeeded: true,
      }),
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText(/Recovery snapshots/i));
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'snapshots/restore',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { snapshotId: string }).snapshotId).toBe('snap-42');
    });
  });

  // M10: different snapshot IDs are correctly differentiated.
  it('sends the correct snapshotId for the clicked snapshot', async () => {
    const snap = makeSnapshot({ id: 'the-right-id' });
    const spy = mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [snap],
      'snapshots/restore': () => ({
        profileId: '',
        snapshotId: 'the-right-id',
        results: [],
        succeeded: true,
      }),
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText(/Recovery snapshots/i));
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'snapshots/restore',
      );
      expect((call![0] as { snapshotId: string }).snapshotId).toBe('the-right-id');
    });
  });

  // Mutation killer: snapshot restore also sends correct tabId.
  it('sends the correct tabId when restoring a snapshot', async () => {
    useStore.setState({ activeTabId: 77 });
    const snap = makeSnapshot({ id: 'snap-77' });
    const spy = mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [snap],
      'snapshots/restore': () => ({
        profileId: '',
        snapshotId: 'snap-77',
        results: [],
        succeeded: true,
      }),
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => screen.getByText(/Recovery snapshots/i));
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'snapshots/restore',
      );
      expect((call![0] as { tabId: number }).tabId).toBe(77);
    });
  });
});

// ---------------------------------------------------------------------------
// unsupportedStores indicator on profile rows (task 6)
// A profile with unsupportedStores must render a visible indicator
// naming the store (e.g. "indexedDB") and "not captured".
// ---------------------------------------------------------------------------

describe('ProfilesView: unsupportedStores renders indicator on profile row', () => {
  // MU1: unsupportedStores present → indicator appears.
  it('shows "not captured" indicator for a profile with unsupportedStores', async () => {
    const p = makeProfile({
      name: 'partial-profile',
      unsupportedStores: [{ store: 'indexedDB', reason: 'not accessible from extension' }],
    });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('partial-profile')).toBeInTheDocument());
    // "not captured" must appear in the row.
    expect(screen.getByText(/not captured/i)).toBeInTheDocument();
    // The store name must appear.
    expect(screen.getByText(/indexedDB/i)).toBeInTheDocument();
  });

  // MU2: unsupportedStores absent → no indicator.
  it('does NOT show "not captured" indicator when unsupportedStores is empty', async () => {
    const p = makeProfile({ name: 'full-profile', unsupportedStores: [] });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('full-profile')).toBeInTheDocument());
    expect(screen.queryByText(/not captured/i)).not.toBeInTheDocument();
  });

  // MU3: unsupportedStores undefined → no indicator.
  it('does NOT show "not captured" indicator when unsupportedStores is undefined', async () => {
    const p = makeProfile({ name: 'legacy-profile' });
    delete (p as Partial<typeof p>).unsupportedStores;
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('legacy-profile')).toBeInTheDocument());
    expect(screen.queryByText(/not captured/i)).not.toBeInTheDocument();
  });

  // MU4: cacheStorage also shows as indicator.
  it('shows the store name for cacheStorage unsupported store', async () => {
    const p = makeProfile({
      name: 'cache-profile',
      unsupportedStores: [{ store: 'cacheStorage', reason: 'unreadable' }],
    });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('cache-profile')).toBeInTheDocument());
    expect(screen.getByText(/cacheStorage/i)).toBeInTheDocument();
  });

  // MU5: multiple unsupported stores — all listed.
  it('lists all unsupported store names when there are multiple', async () => {
    const p = makeProfile({
      name: 'multi-gap',
      unsupportedStores: [
        { store: 'indexedDB', reason: 'blocked' },
        { store: 'cacheStorage', reason: 'opaque' },
      ],
    });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('multi-gap')).toBeInTheDocument());
    expect(screen.getByText(/indexedDB/i)).toBeInTheDocument();
    expect(screen.getByText(/cacheStorage/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Per-store SwitchResult rows (task 7)
// After a switch, BOTH rows (failed + not-captured) must render with store
// name + status — not just the summary banner.
// ---------------------------------------------------------------------------

describe('ProfilesView: SwitchResultPanel renders per-store rows', () => {
  // MR1: both store rows must appear after switch with mixed results.
  it('renders a row for each store result after a switch', async () => {
    const p = makeProfile({ name: 'multi-store' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 'snap-1',
      results: [
        makeStoreResult({ store: 'cookies', status: 'failed' }),
        makeStoreResult({ store: 'indexedDB', status: 'not-captured' }),
      ],
      succeeded: false,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('multi-store')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    // Both store names must appear.
    await waitFor(() => expect(screen.getByText('cookies')).toBeInTheDocument());
    expect(screen.getByText('indexedDB')).toBeInTheDocument();
  });

  // MR2: status values must be rendered per row, not just the banner.
  it('renders status text for each store row', async () => {
    const p = makeProfile({ name: 'status-check' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 'snap-2',
      results: [
        makeStoreResult({ store: 'cookies', status: 'failed' }),
        makeStoreResult({ store: 'indexedDB', status: 'not-captured' }),
      ],
      succeeded: false,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('status-check')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText('failed')).toBeInTheDocument());
    expect(screen.getByText('not-captured')).toBeInTheDocument();
  });

  // MR3: a single-store result renders its row.
  it('renders the single store row when only one result is returned', async () => {
    const p = makeProfile({ name: 'single-store' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 'snap-3',
      results: [makeStoreResult({ store: 'cookies', status: 'applied' })],
      succeeded: true,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('single-store')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText('cookies')).toBeInTheDocument());
    expect(screen.getByText('applied')).toBeInTheDocument();
  });

  // MR4: all three expected stores render when switch has 3 results.
  it('renders all three store rows when switch returns 3 results', async () => {
    const p = makeProfile({ name: 'three-stores' });
    const switchResult = {
      profileId: p.id,
      snapshotId: 'snap-4',
      results: [
        makeStoreResult({ store: 'cookies', status: 'applied' }),
        makeStoreResult({ store: 'localStorage', status: 'applied' }),
        makeStoreResult({ store: 'sessionStorage', status: 'skipped' }),
      ],
      succeeded: true,
    };
    mockSendMessage({
      'profiles/list': () => [p],
      'snapshots/list': () => [],
      'profiles/switch': () => switchResult,
    });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await waitFor(() => expect(screen.getByText('three-stores')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText('cookies')).toBeInTheDocument());
    expect(screen.getByText('localStorage')).toBeInTheDocument();
    expect(screen.getByText('sessionStorage')).toBeInTheDocument();
  });
});
