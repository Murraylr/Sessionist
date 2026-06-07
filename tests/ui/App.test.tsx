/**
 * Tests for the App shell (src/ui/App.tsx).
 *
 * Covers: settings/get on mount, onboarding routing, nav rendering,
 * theme application via useTheme, and ErrorBoundary catch+recovery.
 *
 * Mutation-hardened: every branch and condition in App.tsx has at least one
 * killing test.
 */

import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/ui/App';
import { useStore } from '@/state/store';
import { control } from '../harness/fakeChrome';
import { resetStore, makeSettings, mockSendMessage, stubMatchMedia } from './helpers';

beforeAll(() => stubMatchMedia());

beforeEach(() => {
  resetStore();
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

  // Mutation killer: inverted condition would route when onboardingComplete IS true.
  it('does NOT route to onboarding when onboardingComplete is true', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: true }),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(useStore.getState().view).not.toBe('onboarding');
  });
});

describe('App: stays on default view when onboardingComplete is true', () => {
  it('does NOT show OnboardingView when already onboarded', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: true }),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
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

  // Mutation killer: if setSettings were deleted or called with wrong arg, store stays null.
  it('settings in store is not null after settings/get succeeds', async () => {
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).not.toBeNull());
  });

  // Mutation killer: all settings fields propagated, not just theme.
  it('stores telemetryOptIn from received settings', async () => {
    const s = makeSettings({ telemetryOptIn: true });
    mockSendMessage({ 'settings/get': () => s, 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings?.telemetryOptIn).toBe(true));
  });

  // Mutation killer: if null-guard `if (!s) return` is removed, a null settings
  // would still need to not crash.
  it('does not crash if settings/get returns null envelope', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({ ok: false, error: 'no settings' });
    expect(() => render(<App surface="sidepanel" />)).not.toThrow();
    await waitFor(() => expect(useStore.getState().settings).toBeNull());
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

  // Mutation killer: aria-current must be "page" not just any value.
  it('aria-current value is "page" not just any truthy attribute', async () => {
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Cookies' })).toHaveAttribute('aria-current', 'page');
  });

  // Mutation killer: exactly ONE button has aria-current=page (not all of them).
  it('only the active nav button has aria-current=page', async () => {
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const nav = screen.getByRole('navigation', { name: /Sections/i });
    const currentBtns = Array.from(nav.querySelectorAll('button[aria-current="page"]'));
    expect(currentBtns).toHaveLength(1);
    expect(currentBtns[0]!.textContent?.trim()).toBe('Cookies');
  });

  // Mutation killer: non-active buttons must NOT have aria-current attribute.
  it('non-active nav buttons do not have aria-current', async () => {
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    const nav = screen.getByRole('navigation', { name: /Sections/i });
    for (const label of ['Profiles', 'Export', 'Sites', 'Team', 'Settings']) {
      // Scope to nav to avoid collisions with identically-named content-area buttons.
      const navBtn = Array.from(nav.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === label,
      );
      expect(navBtn).toBeTruthy();
      expect(navBtn).not.toHaveAttribute('aria-current');
    }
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

  // Mutation killer: each nav item routes to its specific view, not a generic fallback.
  it.each([
    ['Cookies', 'cookies'],
    ['Profiles', 'profiles'],
    ['Sites', 'siteAccess'],
    ['Team', 'team'],
  ] as const)('clicking %s nav button sets view=%s in the store', async (label, expectedView) => {
    const user = userEvent.setup();
    mockSendMessage({
      'settings/get': () => makeSettings(),
      'cookies/list': () => [],
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'permissions/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    await user.click(screen.getByRole('button', { name: label }));
    expect(useStore.getState().view).toBe(expectedView);
  });

  it('clicking Settings routes to settings view', async () => {
    const user = userEvent.setup();
    mockSendMessage({
      'settings/get': () => makeSettings(),
      'cookies/list': () => [],
      'entitlement/get': () => ({ subjectId: 'local', tier: 'free' }),
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(useStore.getState().view).toBe('settings');
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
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
    control.reset();
    resetStore();
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => screen.getByText('no active site'));
  });

  // Mutation killer: brand must be present (not removed or renamed).
  it('shows the brand name "Sessionist" in the header', async () => {
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    expect(screen.getByText('Sessionist')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Theme application
// ---------------------------------------------------------------------------

describe('App: applies theme from settings', () => {
  it('adds dark class to documentElement when theme is dark', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ theme: 'dark' }),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings?.theme).toBe('dark'));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
  });

  it('removes dark class when theme is light', async () => {
    document.documentElement.classList.add('dark');
    mockSendMessage({
      'settings/get': () => makeSettings({ theme: 'light' }),
      'cookies/list': () => [],
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings?.theme).toBe('light'));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(false));
  });
});

// ---------------------------------------------------------------------------
// CurrentView rendering
// ---------------------------------------------------------------------------

describe('App: CurrentView renders correct component per view', () => {
  it('renders CookieEditorView heading when view=cookies', async () => {
    mockSendMessage({ 'settings/get': () => makeSettings(), 'cookies/list': () => [] });
    render(<App surface="sidepanel" />);
    await waitFor(() => expect(useStore.getState().settings).toBeTruthy());
    expect(screen.getByRole('heading', { name: 'Cookies' })).toBeInTheDocument();
  });

  // Mutation killer: 'onboarding' case must map to OnboardingView, not null/wrong view.
  it('renders OnboardingView with both CTAs when view=onboarding', async () => {
    mockSendMessage({
      'settings/get': () => makeSettings({ onboardingComplete: false }),
    });
    render(<App surface="sidepanel" />);
    await waitFor(() => screen.getByText(/Welcome to Sessionist/i));
    expect(screen.getByRole('button', { name: /Import cookies/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Capture this session/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// ErrorBoundary
// ---------------------------------------------------------------------------

describe('App: ErrorBoundary catches a thrown child', () => {
  // §14.3: ErrorBoundary renders error.name (e.g. "Error"), never error.message
  // (which could embed a cookie value). The fallback shows "Something went wrong."
  // plus the error name in parentheses.
  it('renders fallback when a child throws', async () => {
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
    // §14.3: renders error.name ("Error"), NOT error.message ("kaboom").
    expect(screen.getByText(/Error/i)).toBeInTheDocument();
    expect(screen.queryByText(/kaboom/i)).not.toBeInTheDocument();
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

  // §14.3 mutation killer: error.message must NOT appear in the DOM — only error.name.
  // A mutation that changes `error.name` to `error.message` would paint a cookie/token
  // value to the screen. This test uses a cookie-like value to make the leak obvious.
  it('does NOT show error.message — only error.name — in the fallback (§14.3)', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ErrorBoundary } = await import('@/ui/components/ErrorBoundary');
    function Bomb() {
      throw new Error('cookie=eyJsecret123');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    // The secret must not be in the DOM.
    expect(screen.queryByText(/eyJsecret123/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/cookie=eyJ/i)).not.toBeInTheDocument();
    // The error name ("Error") must be present.
    expect(screen.getByText(/\bError\b/)).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  // Mutation killer: children must render normally before any error.
  it('renders children normally when no error is thrown', async () => {
    const { ErrorBoundary } = await import('@/ui/components/ErrorBoundary');
    render(
      <ErrorBoundary>
        <span>safe child</span>
      </ErrorBoundary>,
    );
    expect(screen.getByText('safe child')).toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument();
  });

  // Mutation killer: Try again must setState({ error: null }), not a no-op.
  it('"Try again" resets error state so children can re-render without error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ErrorBoundary } = await import('@/ui/components/ErrorBoundary');
    let fail = true;
    function ToggleBomb() {
      if (fail) throw new Error('err');
      return <p>all good</p>;
    }
    const { rerender } = render(
      <ErrorBoundary>
        <ToggleBomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    fail = false;
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    rerender(
      <ErrorBoundary>
        <ToggleBomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText('all good')).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});
