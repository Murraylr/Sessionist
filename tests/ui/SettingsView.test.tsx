/**
 * Tests for SettingsView (src/ui/views/SettingsView.tsx).
 *
 * Covers: loads entitlement + settings on mount, theme select sends settings/patch,
 * telemetry checkbox, Activate sends entitlement/activate, Show-welcome-again resets
 * onboarding, disabled states.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsView } from '@/ui/views/SettingsView';
import { useStore } from '@/state/store';
import { makeEntitlement, makeSettings, mockSendMessage, resetStore } from './helpers';

beforeEach(() => {
  resetStore();
});

// ---------------------------------------------------------------------------
// Mount: loads entitlement and settings
// ---------------------------------------------------------------------------

describe('SettingsView: loads entitlement and settings on mount', () => {
  it('sends entitlement/get on mount', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => {
      expect(
        spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'entitlement/get'),
      ).toBe(true);
    });
  });

  it('sends settings/get on mount', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => {
      expect(spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'settings/get')).toBe(
        true,
      );
    });
  });

  it('shows the current tier from the entitlement', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement({ tier: 'pro' }),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByText(/tier: pro/i)).toBeInTheDocument());
  });

  it('shows "free" tier for free entitlement', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement({ tier: 'free' }),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByText(/tier: free/i)).toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// Theme select
// ---------------------------------------------------------------------------

describe('SettingsView: theme select sends settings/patch', () => {
  it('shows the current theme in the select', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ theme: 'dark' }),
    });
    render(<SettingsView />);
    await waitFor(() => {
      const sel = screen.getByRole('combobox', { name: /theme/i });
      expect(sel).toHaveValue('dark');
    });
  });

  it('sends settings/patch when theme changed', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ theme: 'system' }),
      'settings/patch': () => makeSettings({ theme: 'light' }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('combobox', { name: /theme/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /theme/i }), 'light');
    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'settings/patch');
      expect(call).toBeTruthy();
      expect((call![0] as { patch: { theme: string } }).patch.theme).toBe('light');
    });
  });
});

// ---------------------------------------------------------------------------
// Telemetry checkbox
// ---------------------------------------------------------------------------

describe('SettingsView: telemetry checkbox persists', () => {
  it('checkbox is unchecked by default', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ telemetryOptIn: false }),
    });
    render(<SettingsView />);
    await waitFor(() => {
      const checkbox = screen.getByRole('checkbox');
      expect(checkbox).not.toBeChecked();
    });
  });

  it('sends settings/patch with telemetryOptIn:true when checked', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ telemetryOptIn: false }),
      'settings/patch': () => makeSettings({ telemetryOptIn: true }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('checkbox'));
    await user.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'settings/patch');
      expect(call).toBeTruthy();
      expect((call![0] as { patch: { telemetryOptIn: boolean } }).patch.telemetryOptIn).toBe(true);
    });
  });

  it('shows the checkbox as checked when telemetryOptIn is true', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ telemetryOptIn: true }),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeChecked());
  });
});

// ---------------------------------------------------------------------------
// Activate license
// ---------------------------------------------------------------------------

describe('SettingsView: Activate sends entitlement/activate', () => {
  it('Activate button is disabled when license key input is empty', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activate' })).toBeDisabled());
  });

  it('Activate button is enabled when a license key is typed', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByLabelText(/License key/i));
    await user.type(screen.getByLabelText(/License key/i), 'test-key');
    expect(screen.getByRole('button', { name: 'Activate' })).not.toBeDisabled();
  });

  it('sends entitlement/activate with the typed key', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
      'entitlement/activate': () => makeEntitlement({ tier: 'pro' }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByLabelText(/License key/i));
    await user.type(screen.getByLabelText(/License key/i), 'my-pro-key');
    await user.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'entitlement/activate',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { licenseKey: string }).licenseKey).toBe('my-pro-key');
    });
  });

  it('updates the entitlement in the store after activation', async () => {
    const pro = makeEntitlement({ tier: 'pro' });
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
      'entitlement/activate': () => pro,
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByLabelText(/License key/i));
    await user.type(screen.getByLabelText(/License key/i), 'key');
    await user.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(useStore.getState().entitlement?.tier).toBe('pro'));
  });
});

// ---------------------------------------------------------------------------
// Show welcome again
// ---------------------------------------------------------------------------

describe('SettingsView: "Show welcome again" resets onboarding and navigates', () => {
  it('sends settings/patch with onboardingComplete:false', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ onboardingComplete: true }),
      'settings/patch': () => makeSettings({ onboardingComplete: false }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('button', { name: /Show welcome again/i }));
    await user.click(screen.getByRole('button', { name: /Show welcome again/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'settings/patch');
      expect(call).toBeTruthy();
      expect(
        (call![0] as { patch: { onboardingComplete: boolean } }).patch.onboardingComplete,
      ).toBe(false);
    });
  });

  it('navigates to onboarding view', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
      'settings/patch': () => makeSettings({ onboardingComplete: false }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('button', { name: /Show welcome again/i }));
    await user.click(screen.getByRole('button', { name: /Show welcome again/i }));
    await waitFor(() => expect(useStore.getState().view).toBe('onboarding'));
  });
});
