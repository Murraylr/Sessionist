/**
 * Tests for SiteAccessView (src/ui/views/SiteAccessView.tsx).
 *
 * Covers: list granted origins, Grant sends permissions/request then refreshes,
 * Revoke sends permissions/revoke.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SiteAccessView } from '@/ui/views/SiteAccessView';
import { useStore } from '@/state/store';
import { mockSendMessage, resetStore } from './helpers';

function setOrigin(origin: string | null = 'https://example.com') {
  useStore.setState({ activeOrigin: origin });
}

beforeEach(() => {
  resetStore();
  setOrigin();
});

// ---------------------------------------------------------------------------
// List granted origins
// ---------------------------------------------------------------------------

describe('SiteAccessView: lists granted origins', () => {
  it('renders each granted origin', async () => {
    mockSendMessage({
      'permissions/list': () => ['https://example.com', 'https://foo.com'],
    });
    render(<SiteAccessView />);
    await waitFor(() => expect(screen.getByText('https://example.com')).toBeInTheDocument());
    expect(screen.getByText('https://foo.com')).toBeInTheDocument();
  });

  it('shows empty state when no origins granted', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => expect(screen.getByText(/No sites granted yet/i)).toBeInTheDocument());
  });

  it('sends permissions/list on mount', async () => {
    const spy = mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => {
      expect(
        spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'permissions/list'),
      ).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// Grant
// ---------------------------------------------------------------------------

describe('SiteAccessView: Grant sends permissions/request', () => {
  it('shows the "Grant this site" button when activeOrigin is set', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Grant this site/i })).toBeInTheDocument(),
    );
  });

  it('does NOT show Grant button when activeOrigin is null', async () => {
    setOrigin(null);
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText(/No sites granted yet/i));
    expect(screen.queryByRole('button', { name: /Grant this site/i })).not.toBeInTheDocument();
  });

  it('sends permissions/request with the active origin', async () => {
    const spy = mockSendMessage({
      'permissions/list': () => [],
      'permissions/request': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByRole('button', { name: /Grant this site/i }));
    await user.click(screen.getByRole('button', { name: /Grant this site/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'permissions/request',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { origin: string }).origin).toBe('https://example.com');
    });
  });

  it('refreshes the origins list after granting', async () => {
    const spy = mockSendMessage({
      'permissions/list': () => [],
      'permissions/request': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByRole('button', { name: /Grant this site/i }));
    const listCallsBefore = spy.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === 'permissions/list',
    ).length;
    await user.click(screen.getByRole('button', { name: /Grant this site/i }));
    await waitFor(() => {
      const listCallsAfter = spy.mock.calls.filter(
        (c) => (c[0] as { type: string }).type === 'permissions/list',
      ).length;
      expect(listCallsAfter).toBeGreaterThan(listCallsBefore);
    });
  });
});

// ---------------------------------------------------------------------------
// Revoke
// ---------------------------------------------------------------------------

describe('SiteAccessView: Revoke sends permissions/revoke', () => {
  it('sends permissions/revoke with the origin', async () => {
    const spy = mockSendMessage({
      'permissions/list': () => ['https://revoke-me.com'],
      'permissions/revoke': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText('https://revoke-me.com'));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'permissions/revoke',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { origin: string }).origin).toBe('https://revoke-me.com');
    });
  });

  it('refreshes the list after revoking', async () => {
    const spy = mockSendMessage({
      'permissions/list': () => ['https://revoke-me.com'],
      'permissions/revoke': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText('https://revoke-me.com'));
    const before = spy.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === 'permissions/list',
    ).length;
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() => {
      const after = spy.mock.calls.filter(
        (c) => (c[0] as { type: string }).type === 'permissions/list',
      ).length;
      expect(after).toBeGreaterThan(before);
    });
  });
});

// ---------------------------------------------------------------------------
// Privacy copy
// ---------------------------------------------------------------------------

describe('SiteAccessView: privacy copy', () => {
  it('shows per-origin access explanation', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() =>
      expect(screen.getByText(/only touches sites you explicitly grant/i)).toBeInTheDocument(),
    );
  });
});
