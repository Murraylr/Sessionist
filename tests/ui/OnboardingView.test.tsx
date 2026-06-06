/**
 * Tests for OnboardingView (src/ui/views/OnboardingView.tsx).
 *
 * Both CTAs should send settings/patch {onboardingComplete:true} and then
 * navigate to the appropriate view.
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

  it('navigates to the cookies view', async () => {
    mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Import cookies/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('cookies'));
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

  it('navigates to the profiles view', async () => {
    mockSendMessage({
      'settings/patch': () => makeSettings({ onboardingComplete: true }),
    });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('profiles'));
  });

  it('updates the settings in the store', async () => {
    const next = makeSettings({ onboardingComplete: true, theme: 'dark' });
    mockSendMessage({ 'settings/patch': () => next });
    const user = userEvent.setup();
    render(<OnboardingView />);
    await user.click(screen.getByRole('button', { name: /Capture this session/i }));
    await waitFor(() => expect(useStore.getState().settings?.onboardingComplete).toBe(true));
  });
});
