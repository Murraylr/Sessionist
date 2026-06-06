/**
 * Tests for ProfilesView (src/ui/views/ProfilesView.tsx).
 *
 * Covers: capture (inline form, NOT window.prompt), save→upsell routing,
 * switch, restore, delete, snapshot list, snapshot restore.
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
});

// ---------------------------------------------------------------------------
// Capture — inline form (NOT window.prompt)
// ---------------------------------------------------------------------------

describe('ProfilesView: Capture toggles inline form', () => {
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

  it('Save is disabled when name is empty', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const user = userEvent.setup();
    render(<ProfilesView />);
    await user.click(screen.getByRole('button', { name: /Capture current/i }));
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();
  });
});

describe('ProfilesView: Save sends profiles/capture', () => {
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
    // Wait for shouldPromptUpsell call to complete, then confirm we did NOT navigate to upgrade.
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
});

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

describe('ProfilesView: Restore sends profiles/restore', () => {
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
});

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

describe('ProfilesView: Delete sends profiles/delete', () => {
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

  it('delete button has aria-label with profile name', async () => {
    const p = makeProfile({ name: 'aria profile' });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('aria profile'));
    expect(
      screen.getByRole('button', { name: /Delete profile aria profile/i }),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

describe('ProfilesView: snapshots list renders and Restore sends snapshots/restore', () => {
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
});
