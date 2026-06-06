/**
 * Accessibility spot-checks across components.
 *
 * Covers: nav has aria-current on active view; delete buttons have aria-label;
 * form inputs have accessible labels.
 *
 * Mutation-hardened against:
 *   M1: aria-current removed from active nav button
 *   M2: aria-current set on all buttons (not just active)
 *   M3: aria-current value wrong (e.g. "true" instead of "page")
 *   M4: cookie delete button aria-label missing or generic
 *   M5: profile delete button aria-label missing or generic
 *   M6: cookie search input has no label
 *   M7: license key input has no label
 *   M8: theme select has no label
 *   M9: export textarea has no aria-label
 *   M10: nav element has no aria-label/role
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

  // M3: value must be "page" not "true" or "" or "active".
  it('aria-current value is exactly "page" (not just truthy)', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const cookiesBtn = screen.getByRole('button', { name: 'Cookies' });
    expect(cookiesBtn.getAttribute('aria-current')).toBe('page');
  });

  // M2: non-active buttons must NOT have aria-current.
  it('non-active buttons do NOT have aria-current', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    // Scope queries to the nav element to avoid collisions with content-area buttons.
    const nav = screen.getByRole('navigation', { name: /Sections/i });
    const within = (el: HTMLElement, role: string, name: string) =>
      el.querySelector(`[role="${role}"][aria-label*="${name}"], button`) &&
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === name);
    for (const label of ['Profiles', 'Sites', 'Team', 'Settings']) {
      const btn = Array.from(nav.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === label,
      );
      expect(btn).toBeTruthy();
      expect(btn).not.toHaveAttribute('aria-current');
    }
    // For "Export" specifically — find only the nav button (not content button).
    const exportNavBtn = Array.from(nav.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Export',
    );
    expect(exportNavBtn).toBeTruthy();
    expect(exportNavBtn).not.toHaveAttribute('aria-current');
  });

  // M1+M2: exactly ONE button has aria-current=page.
  it('exactly one nav button has aria-current="page"', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const nav = screen.getByRole('navigation', { name: /Sections/i });
    const currentBtns = Array.from(nav.querySelectorAll('button[aria-current="page"]'));
    expect(currentBtns).toHaveLength(1);
    expect(currentBtns[0]!.textContent?.trim()).toBe('Cookies');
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

  // M4: generic "Delete" label not allowed — must include the cookie name.
  it('delete button aria-label includes the cookie name (not just "Delete")', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    const cookie = makeCookie({ name: 'my_auth_token' });
    mockSendMessage({ 'cookies/list': () => [cookie] });
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText('my_auth_token'));
    // The generic "Delete" alone must not be accessible (would be too vague).
    const deleteByName = screen.getByRole('button', { name: /Delete cookie my_auth_token/i });
    expect(deleteByName).toBeInTheDocument();
  });

  // M4: each cookie gets its own specific label — not all sharing one generic label.
  it('different cookies have different aria-labels', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    const c1 = makeCookie({ name: 'alpha' });
    const c2 = makeCookie({ name: 'beta' });
    mockSendMessage({ 'cookies/list': () => [c1, c2] });
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText('alpha'));
    const alphaBtn = screen.getByRole('button', { name: /Delete cookie alpha/i });
    const betaBtn = screen.getByRole('button', { name: /Delete cookie beta/i });
    expect(alphaBtn).not.toBe(betaBtn);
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

  // M5: generic "Delete" not allowed — must include the profile name.
  it('delete button aria-label includes the profile name', async () => {
    useStore.setState({ activeTabId: 1 });
    const p = makeProfile({ name: 'qa_robot_user' });
    mockSendMessage({ 'profiles/list': () => [p], 'snapshots/list': () => [] });
    render(<ProfilesView />);
    await waitFor(() => screen.getByText('qa_robot_user'));
    expect(screen.getByRole('button', { name: /qa_robot_user/i })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Delete profile qa_robot_user/i }),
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
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    // Click Import to show the textarea.
    const importBtn = screen.getByRole('button', { name: 'Import' });
    importBtn.click();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Cookie import JSON/i })).toBeInTheDocument(),
    );
  });

  // M6: search input must be findable by label text (not just placeholder).
  it('cookie search input is findable via getByLabelText (not just by placeholder)', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    mockSendMessage({ 'cookies/list': () => [] });
    render(<CookieEditorView />);
    await waitFor(() => {
      // getByLabelText specifically checks for a proper accessible label.
      expect(screen.getByLabelText(/Search cookies/i)).toBeInTheDocument();
    });
  });

  // M7: license key input must be findable via label (for screen-reader users).
  it('license key input is findable via getByLabelText', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => {
      const input = screen.getByLabelText(/License key/i);
      expect(input.tagName).toBe('INPUT');
    });
  });
});

// ---------------------------------------------------------------------------
// Export view aria-label on output textarea
// ---------------------------------------------------------------------------

describe('Accessibility: export output textarea has aria-label', () => {
  // M9: textarea must have an accessible name for screen readers.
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

  // M9: label value must be "Export output" not just any aria-label.
  it('export textarea aria-label is "Export output"', async () => {
    const { makeProfile: mp } = await import('./helpers');
    const { ExportView } = await import('@/ui/views/ExportView');
    const p = mp({ name: 'P' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() => {
      const textarea = screen.getByRole('textbox', { name: /Export output/i });
      expect(textarea.getAttribute('aria-label')).toMatch(/Export output/i);
    });
  });
});

// ---------------------------------------------------------------------------
// Nav has aria-label
// ---------------------------------------------------------------------------

describe('Accessibility: nav landmark has aria-label', () => {
  // M10: nav must have an accessible role AND label.
  it('nav element is labelled "Sections"', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.getByRole('navigation', { name: /Sections/i })).toBeInTheDocument();
  });

  it('nav has role="navigation" (is a landmark)', async () => {
    control.addTab({ url: 'https://example.com/', active: true });
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const nav = screen.getByRole('navigation');
    expect(nav).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Revoke button in SiteAccessView
// ---------------------------------------------------------------------------

describe('Accessibility: site access Revoke button is accessible', () => {
  it('Revoke button is accessible by role and name', async () => {
    useStore.setState({ activeOrigin: 'https://example.com' });
    mockSendMessage({
      'permissions/list': () => ['https://example.com'],
    });
    render(<SiteAccessView />);
    await waitFor(() => screen.getByText('https://example.com'));
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeInTheDocument();
  });
});
