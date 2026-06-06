/**
 * Tests for the App shell (src/ui/App.tsx).
 *
 * Covers: settings/get on mount, onboarding routing, nav rendering,
 * theme application via useTheme, and ErrorBoundary catch+recovery.
 */

import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/ui/App';
import { useStore } from '@/state/store';
import { control } from '../harness/fakeChrome';
import { resetStore, makeSettings, mockSendMessage, stubMatchMedia } from './helpers';

// App uses useTheme which calls window.matchMedia — jsdom doesn't provide it.
beforeAll(() => stubMatchMedia());

beforeEach(() => {
  resetStore();
  // Always provide a default active tab so the header shows something.
  control.addTab({ url: 'https://example.com/', active: true });
});

// ---------------------------------------------------------------------------
// Onboarding routing
// ---------------------------------------------------------------------------

describe('App: routes to onboarding when onboardingComplete is false', () => {
  it('shows OnboardingView when settings.onboardingComplete is false', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: false }),
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(screen.getByText(/Welcome to Sessionist/i)).toBeInTheDocument());
  });

  it('sets view to onboarding in the store', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: false }),
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().view).toBe('onboarding'));
  });
});

describe('App: stays on default view when onboardingComplete is true', () => {
  it('does NOT show OnboardingView when already onboarded', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: true }),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
    // Wait for settings to load.
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.queryByText(/Welcome to Sessionist/i)).not.toBeInTheDocument();
  });

  it('view stays at cookies (the initial store value)', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: true }),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(useStore.getState().view).toBe('cookies');
  });
});

// ---------------------------------------------------------------------------
// settings/get call on mount
// ---------------------------------------------------------------------------

describe('App: sends settings/get on mount', () => {
  it('calls chrome.runtime.sendMessage with {type:"settings/get"}', async () => {
    const spy = mockSendMessage({
      'settings/get': () => makeSettings(),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { type: string }).type);
      expect(calls).toContain('settings/get');
    });
  });

  it('stores the received settings in the Zustand store', async () => {
    const s = makeSettings({ theme: 'dark', telemetryOptIn: true });
    mockSendMessage({ 'settings/get': () => s, 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings?.theme).toBe('dark'));
  });
});

// ---------------------------------------------------------------------------
// Nav rendering
// ---------------------------------------------------------------------------

describe('App: renders nav', () => {
  beforeEach(() => {
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
  });

  it('renders all navigation buttons', async () => {
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const nav = screen.getByRole('navigation', { name: /Sections/i });
    for (const label of ['Cookies', 'Profiles', 'Export', 'Sites', 'Team', 'Settings']) {
      // Scope to nav to avoid collisions with view-level buttons.
      expect(nav.querySelector(`button[aria-current="page"], button`) && nav).toBeTruthy();
      const navBtns = Array.from(nav.querySelectorAll('button')).map((b) => b.textContent?.trim());
      expect(navBtns).toContain(label);
    }
  });

  it('nav has aria-label="Sections"', async () => {
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.getByRole('navigation', { name: /Sections/i })).toBeInTheDocument();
  });

  it('active nav button has aria-current=page', async () => {
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const cookiesBtn = screen.getByRole('button', { name: 'Cookies' });
    expect(cookiesBtn).toHaveAttribute('aria-current', 'page');
  });

  it('clicking a nav button changes the view', async () => {
    const user = userEvent.setup();
    mockSendMessage({
      'settings/get': () => makeSettings(),
      'cookies/list': () => [],
      'profiles/list': () => [],
      'snapshots/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Profiles' }));
    expect(screen.getByRole('button', { name: 'Profiles' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('button', { name: 'Cookies' })).not.toHaveAttribute('aria-current');
  });
});

// ---------------------------------------------------------------------------
// Active site in header
// ---------------------------------------------------------------------------

describe('App: header shows active origin', () => {
  it('shows the active origin in the header', async () => {
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => screen.getByText('https://example.com'));
  });

  it('shows "no active site" when there is no active tab', async () => {
    // Reset tabs so there are none.
    control.reset();
    resetStore();
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => screen.getByText('no active site'));
  });
});

// ---------------------------------------------------------------------------
// ErrorBoundary
// ---------------------------------------------------------------------------

describe('App: ErrorBoundary catches a thrown child', () => {
  it('renders fallback when a child throws', async () => {
    // Suppress React's console error during expected throw.
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    function Bomb() {
      throw new Error('kaboom');
    }

    const { ErrorBoundary } = await import('@/ui/components/ErrorBoundary');
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/kaboom/i)).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('renders the "Try again" recovery button', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    function Bomb() {
      throw new Error('boom');
    }

    const { ErrorBoundary } = await import('@/ui/components/ErrorBoundary');
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('clears the error when "Try again" is clicked', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    let shouldThrow = true;
    function MaybeBomb() {
      if (shouldThrow) throw new Error('transient');
      return <span>recovered</span>;
    }

    const { ErrorBoundary } = await import('@/ui/components/ErrorBoundary');
    const { rerender } = render(
      <ErrorBoundary>
        <MaybeBomb />
      </ErrorBoundary>,
    );

    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();

    // Next render the child will succeed.
    shouldThrow = false;
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Try again/i }));

    rerender(
      <ErrorBoundary>
        <MaybeBomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText('recovered')).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});
