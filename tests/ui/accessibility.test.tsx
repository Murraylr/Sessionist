/**
 * Accessibility spot-checks across components.
 *
 * Covers: nav has aria-current on active view; delete buttons have aria-label;
 * form inputs have accessible labels.
 */

import React from 'react';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from '@/ui/App';
import { CookieEditorView } from '@/ui/views/CookieEditorView';
import { ProfilesView } from '@/ui/views/ProfilesView';
import { SiteAccessView } from '@/ui/views/SiteAccessView';
import { SettingsView } from '@/ui/views/SettingsView';
import { useStore } from '@/state/store';
import { control } from '../harness/fakeChrome';
import {
  makeCookie,
  makeProfile,
  makeSettings,
  makeEntitlement,
  mockSendMessage,
  resetStore,
  stubMatchMedia,
} from './helpers';

// App uses useTheme which calls window.matchMedia — jsdom doesn't provide it.
beforeAll(() => stubMatchMedia());

beforeEach(() => {
  resetStore();
});

// ---------------------------------------------------------------------------
// Nav aria-current
// ---------------------------------------------------------------------------

describe('Accessibility: nav has aria-current="page" on active view button', () => {
  it('cookies button has aria-current when view=cookies', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Cookies' })).toHaveAttribute('aria-current', 'page');
  });

  it('non-active buttons do NOT have aria-current', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    // Profiles, Export, etc. should not have aria-current.
    expect(screen.getByRole('button', { name: 'Profiles' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'Settings' })).not.toHaveAttribute('aria-current');
  });
});

// ---------------------------------------------------------------------------
// Delete buttons aria-label
// ---------------------------------------------------------------------------

describe('Accessibility: cookie delete buttons have aria-label', () => {
  it('each cookie delete button has a descriptive aria-label', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    const c1 = makeCookie({ name: 'session' });
    const c2 = makeCookie({ name: 'csrf' });
    mockSendMessage({ 'cookies/list': () => [c1, c2] });
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText('session'));
    expect(screen.getByRole('button', { name: /Delete cookie session/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete cookie csrf/i })).toBeInTheDocument();
  });
});

describe('Accessibility: profile delete buttons have aria-label', () => {
  it('each profile delete button has a descriptive aria-label', async () => {
    useStore.setState({ activeTabId: 1 });
    const p = makeProfile({ name: 'admin session' });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('admin session'));
    expect(
      screen.getByRole('button', { name: /Delete profile admin session/i }),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Inputs have labels
// ---------------------------------------------------------------------------

describe('Accessibility: form inputs have accessible labels', () => {
  it('cookie search has a label', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    mockSendMessage({ 'cookies/list': () => [] });
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByLabelText(/Search cookies/i)).toBeInTheDocument());
  });

  it('settings license key input has a label', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByLabelText(/License key/i)).toBeInTheDocument());
  });

  it('settings theme select has a label', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByLabelText(/Theme/i)).toBeInTheDocument());
  });

  it('cookie import textarea has an aria-label', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    mockSendMessage({ 'cookies/list': () => [] });
    const { getByRole } = render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    // Click Import to show the textarea.
    const importBtn = screen.getByRole('button', { name: 'Import' });
    importBtn.click();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Cookie import JSON/i })).toBeInTheDocument(),
    );
  });
});

// ---------------------------------------------------------------------------
// Export view aria-label on output textarea
// ---------------------------------------------------------------------------

describe('Accessibility: export output textarea has aria-label', () => {
  it('export output area has an accessible name', async () => {
    const { makeProfile: mp } = await import('./helpers');
    const { ExportView } = await import('@/ui/views/ExportView');
    const p = mp({ name: 'P' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Export output/i })).toBeInTheDocument(),
    );
  });
});

// ---------------------------------------------------------------------------
// Nav has aria-label
// ---------------------------------------------------------------------------

describe('Accessibility: nav landmark has aria-label', () => {
  it('nav element is labelled "Sections"', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.getByRole('navigation', { name: /Sections/i })).toBeInTheDocument();
  });
});
