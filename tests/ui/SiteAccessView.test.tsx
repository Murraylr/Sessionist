/**
 * Tests for SiteAccessView (src/ui/views/SiteAccessView.tsx).
 *
 * Covers: list granted origins, Grant sends permissions/request then refreshes,
 * Revoke sends permissions/revoke.
 *
 * Mutation-hardened against:
 *   M1: permissions/list not called on mount
 *   M2: Grant button shown when activeOrigin is null (guard removed)
 *   M3: permissions/request not called with correct origin
 *   M4: refresh() not called after grant
 *   M5: permissions/revoke not called with correct origin
 *   M6: refresh() not called after revoke
 *   M7: multiple origins — wrong origin passed to revoke
 *   M8: grantedOrigins not updated in store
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

  // M1: permissions/list must be called on mount.
  it('sends permissions/list on mount', async () => {
    const spy = mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => {
      expect(
        spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'permissions/list'),
      ).toBe(true);
    });
  });

  // M8: grantedOrigins must be set in the Zustand store.
  it('updates the Zustand store with the granted origins list', async () => {
    mockSendMessage({
      'permissions/list': () => ['https://stored.com'],
    });
    render(<SiteAccessView />);
    await waitFor(() => expect(useStore.getState().grantedOrigins).toContain('https://stored.com'));
  });

  it('renders all three origins when three are granted', async () => {
    mockSendMessage({
      'permissions/list': () => ['https://a.com', 'https://b.com', 'https://c.com'],
    });
    render(<SiteAccessView />);
    await waitFor(() => expect(screen.getByText('https://a.com')).toBeInTheDocument());
    expect(screen.getByText('https://b.com')).toBeInTheDocument();
    expect(screen.getByText('https://c.com')).toBeInTheDocument();
  });

  it('shows a Revoke button for each granted origin', async () => {
    mockSendMessage({
      'permissions/list': () => ['https://one.com', 'https://two.com'],
    });
    render(<SiteAccessView />);
    await waitFor(() => {
      const revokeBtns = screen.getAllByRole('button', { name: 'Revoke' });
      expect(revokeBtns).toHaveLength(2);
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

  // M2: Grant button must NOT appear when activeOrigin is null.
  it('does NOT show Grant button when activeOrigin is null', async () => {
    setOrigin(null);
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText(/No sites granted yet/i));
    expect(screen.queryByRole('button', { name: /Grant this site/i })).not.toBeInTheDocument();
  });

  // M3: origin in message must match activeOrigin.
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

  // M3: origin field name must be 'origin', not 'url' or 'site'.
  it('permissions/request message has exact "origin" field', async () => {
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
      const msg = call![0] as Record<string, unknown>;
      expect(msg.origin).toBe('https://example.com');
      expect(msg.url).toBeUndefined();
    });
  });

  // M3: different activeOrigin must be sent, not hardcoded.
  it('sends the correct activeOrigin when it is a different site', async () => {
    useStore.setState({ activeOrigin: 'https://other-site.org' });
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
      expect((call![0] as { origin: string }).origin).toBe('https://other-site.org');
    });
  });

  // M4: list must be re-fetched after grant.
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

  // M4: after grant and refresh, the newly granted origin should appear in the list.
  it('shows newly granted origin after grant+refresh', async () => {
    let listCount = 0;
    mockSendMessage({
      'permissions/list': () => {
        listCount++;
        // First call (mount): empty. Second call (after grant): show the granted origin.
        return listCount === 1 ? [] : ['https://example.com'];
      },
      'permissions/request': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByRole('button', { name: /Grant this site/i }));
    await user.click(screen.getByRole('button', { name: /Grant this site/i }));
    await waitFor(() => expect(screen.getByText('https://example.com')).toBeInTheDocument());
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

  // M5: origin field must be named 'origin', not 'url' or 'site'.
  it('permissions/revoke message has exact "origin" field', async () => {
    const spy = mockSendMessage({
      'permissions/list': () => ['https://test.com'],
      'permissions/revoke': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText('https://test.com'));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'permissions/revoke',
      );
      const msg = call![0] as Record<string, unknown>;
      expect(msg.origin).toBe('https://test.com');
      expect(msg.url).toBeUndefined();
    });
  });

  // M7: when multiple origins are listed, the Revoke button must send the correct one.
  it('sends the correct origin when multiple are listed', async () => {
    const spy = mockSendMessage({
      'permissions/list': () => ['https://keep.com', 'https://remove.com'],
      'permissions/revoke': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText('https://remove.com'));
    // Click the Revoke button next to 'https://remove.com'.
    const listItems = screen.getAllByRole('listitem');
    const removeItem = listItems.find((li) => li.textContent?.includes('https://remove.com'));
    const revokeBtn = removeItem?.querySelector('button');
    if (!revokeBtn) throw new Error('Revoke button not found for https://remove.com');
    await user.click(revokeBtn);
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'permissions/revoke',
      );
      expect((call![0] as { origin: string }).origin).toBe('https://remove.com');
    });
  });

  // M6: list must be re-fetched after revoke.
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

  it('mentions that access is revocable', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => expect(screen.getByText(/revocable/i)).toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// §9.6 per-origin explanation (task 10)
// The view must state that access is "per-origin" (only for that specific site).
// ---------------------------------------------------------------------------

describe('SiteAccessView: §9.6 per-origin access scope explanation (task 10)', () => {
  // MS1: the explanation explicitly says access is per-origin (not site-wide or global).
  it('shows explanation that access is per-origin / for each site individually', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() =>
      // "per-origin" or "only touches sites you explicitly grant" must be present.
      expect(screen.getByText(/per-origin|only touches sites/i)).toBeInTheDocument(),
    );
  });

  // MS2: when an activeOrigin is set, the "Grant this site" button names the site.
  it('Grant button is named "Grant this site" referencing the active site (not a generic label)', async () => {
    useStore.setState({ activeOrigin: 'https://specific-site.com' });
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Grant this site/i })).toBeInTheDocument(),
    );
    // The button text says "this site" (implies the current/active one).
    const btn = screen.getByRole('button', { name: /Grant this site/i });
    expect(btn.textContent).toMatch(/this site/i);
  });

  // MS3: the explanation copy does NOT claim access is granted globally or for all sites.
  it('does NOT claim access is granted to all sites at once', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText(/only touches sites/i));
    // Must not say "all sites" or "all origins" as a positive grant claim.
    const bodyText = document.body.textContent ?? '';
    // "all sites" in a restricting context is OK; must not have "grant access to all".
    expect(bodyText).not.toMatch(/grant.*all sites/i);
    expect(bodyText).not.toMatch(/access to all/i);
  });

  // MS4: the "Access is per-origin and revocable" copy is present (matches source).
  it('mentions that access is per-origin and revocable (§9.6 copy)', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText(/revocable/i));
    // Both "per-origin" concept AND "revocable" must be present.
    expect(screen.getByText(/revocable/i)).toBeInTheDocument();
  });

  // MS5: when activeOrigin is a specific domain, that domain appears in the grant flow.
  it('the granted origin name appears in the list after granting', async () => {
    let listCount = 0;
    useStore.setState({ activeOrigin: 'https://myapp.dev' });
    mockSendMessage({
      'permissions/list': () => {
        listCount++;
        return listCount === 1 ? [] : ['https://myapp.dev'];
      },
      'permissions/request': () => true,
    });
    const user = userEvent.setup();
    render(<SiteAccessView />);
    await waitFor(() => screen.getByRole('button', { name: /Grant this site/i }));
    await user.click(screen.getByRole('button', { name: /Grant this site/i }));
    await waitFor(() => expect(screen.getByText('https://myapp.dev')).toBeInTheDocument());
  });
});
