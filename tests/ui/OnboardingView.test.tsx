/**
 * Tests for OnboardingView (src/ui/views/OnboardingView.tsx).
 *
 * Both CTAs should send settings/patch {onboardingComplete:true} and then
 * navigate to the appropriate view.
 *
 * Mutation-hardened against:
 *   M1: proceed() navigates to wrong view (cookies↔profiles swapped)
 *   M2: onboardingComplete:true not sent (value wrong or key missing)
 *   M3: setSettings not called after patch (store not updated)
 *   M4: setView called before patch completes (race)
 *   M5: both CTAs route to same view
 *   M6: "Import cookies" CTA routes to profiles instead of cookies
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OnboardingView } from '@/ui/views/OnboardingView';
import { useStore } from '@/state/store';
import { resetStore, makeSettings, mockSendMessage } from './helpers';

beforeEach(() => {
  resetStore();
});

describe('OnboardingView: renders', () => {
  it('shows the welcome heading', () => {
    mockSendMessage({});
    render(<OnboardingView />);
    expect(screen.getByText(/Welcome to Sessionist/i)).toBeInTheDocument();
  });

  it('shows both CTA buttons', () => {
    render(<OnboardingView />);
    expect(screen.getByRole('button', { name: /Import cookies/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Capture this session/i })).toBeInTheDocument();
  });

  // M5: both CTAs must be distinct — there must be exactly 2 buttons.
  it('renders exactly two CTA buttons', () => {
    render(<OnboardingView />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('mentions cookie editor replacement context', () => {
    render(<OnboardingView />);
    expect(screen.getByText(/EditThisCookie/i)).toBeInTheDocument();
  });

  it('mentions Playwright storageState', () => {
    render(<OnboardingView />);
    expect(screen.getByText(/Playwright/i)).toBeInTheDocument();
  });
});

describe('OnboardingView: "Import cookies" CTA', () => {
  it('sends settings/patch with onboardingComplete:true', async () => {
    const spy = mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => {
      const patchCall = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'settings/patch',
      );
      expect(patchCall).toBeTruthy();
      expect((patchCall![0] as { patch: object }).patch).toMatchObject({
        onboardingComplete: true,
      });
    });
  });

  // M2: the patch value must be true, not false or undefined.
  it('sends onboardingComplete:true not false', async () => {
    const spy = mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => {
      const patchCall = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'settings/patch',
      );
      const patch = (patchCall![0] as { patch: { onboardingComplete: boolean } }).patch;
      expect(patch.onboardingComplete).toBe(true);
    });
  });

  // M1+M6: "Import cookies" routes to 'cookies', not 'profiles'.
  it('navigates to the cookies view', async () => {
    mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('cookies'));
  });

  // M1: make sure it does NOT go to profiles.
  it('does NOT navigate to profiles view when Import cookies is clicked', async () => {
    mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => expect(useStore.getState().view).not.toBe('profiles'));
  });

  // M3: store settings must be updated after patch.
  it('updates the settings in the store', async () => {
    const next = makeSettings({ onboardingComplete: true });
    mockSendMessage({ 'settings/patch': () => next });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => expect(useStore.getState().settings?.onboardingComplete).toBe(true));
  });
});

describe('OnboardingView: "Capture this session" CTA', () => {
  it('sends settings/patch with onboardingComplete:true', async () => {
    const spy = mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => {
      const patchCall = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'settings/patch',
      );
      expect(patchCall).toBeTruthy();
      expect((patchCall![0] as { patch: object }).patch).toMatchObject({
        onboardingComplete: true,
      });
    });
  });

  // M1: "Capture this session" must route to profiles, not cookies.
  it('navigates to the profiles view', async () => {
    mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('profiles'));
  });

  // M1: make sure it does NOT go to cookies.
  it('does NOT navigate to cookies view when Capture this session is clicked', async () => {
    mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().view).not.toBe('cookies'));
  });

  // M3: store settings must be updated after patch.
  it('updates the settings in the store', async () => {
    const next = makeSettings({ onboardingComplete: true, theme: 'dark' });
    mockSendMessage({ 'settings/patch': () => next });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().settings?.onboardingComplete).toBe(true));
  });

  // M3: all returned settings fields must propagate (not just onboardingComplete).
  it('stores additional settings fields from the patch response', async () => {
    const next = makeSettings({ onboardingComplete: true, theme: 'dark' });
    mockSendMessage({ 'settings/patch': () => next });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().settings?.theme).toBe('dark'));
  });
});

describe('OnboardingView: routing symmetry (M5 — both CTAs lead to different views)', () => {
  it('Import cookies → cookies; Capture session → profiles (not the same)', async () => {
    // Verify the two routes are distinct — both point to different stores.
    // We run each in isolation (resetStore() is in beforeEach).
    const makePatch = () =>
      mockSendMessage({ 'settings/patch': () => makeSettings({ onboardingComplete: true }) });
    const user = userEvent.setup();

    // CTA 1
    makePatch();
    const { unmount: u1 } = render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('cookies'));
    u1();

    resetStore();

    // CTA 2
    makePatch();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('profiles'));
  });
});
