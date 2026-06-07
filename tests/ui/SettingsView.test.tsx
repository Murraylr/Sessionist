/**
 * Tests for SettingsView (src/ui/views/SettingsView.tsx).
 *
 * Covers: loads entitlement + settings on mount, theme select sends settings/patch,
 * telemetry checkbox, Activate sends entitlement/activate, Show-welcome-again resets
 * onboarding, disabled states.
 *
 * Mutation-hardened against:
 *   M1: entitlement/get not called on mount
 *   M2: settings/get not called on mount
 *   M3: theme patch sends wrong field or wrong value
 *   M4: telemetry patch sends wrong boolean
 *   M5: Activate sends wrong licenseKey (or wrong field name)
 *   M6: Activate button not disabled when key empty
 *   M7: setEntitlement not called after activate
 *   M8: Show-welcome-again sends onboardingComplete:true instead of false
 *   M9: Show-welcome-again doesn't navigate to 'onboarding'
 *   M10: setSettings not called after patch response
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

  // M1: if entitlement/get is not called, tier stays at default 'free' display.
  it('updates the store entitlement after entitlement/get resolves', async () => {
    const e = makeEntitlement({ tier: 'pro' });
    mockSendMessage({
      'entitlement/get': () => e,
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(useStore.getState().entitlement?.tier).toBe('pro'));
  });

  // M2: settings must be stored in the Zustand store.
  it('updates the store settings after settings/get resolves', async () => {
    const s = makeSettings({ theme: 'dark', telemetryOptIn: true });
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => s,
    });
    render(<SettingsView />);
    await waitFor(() => expect(useStore.getState().settings?.theme).toBe('dark'));
  });

  // M10: all fields must be stored, not just theme.
  it('stores telemetryOptIn field from settings/get', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ telemetryOptIn: true }),
    });
    render(<SettingsView />);
    await waitFor(() => expect(useStore.getState().settings?.telemetryOptIn).toBe(true));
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

  // M3: wrong field name in patch (e.g. 'Theme' or 'darkMode') must fail.
  it('patch contains the "theme" key (exact field name)', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ theme: 'system' }),
      'settings/patch': () => makeSettings({ theme: 'dark' }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('combobox', { name: /theme/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /theme/i }), 'dark');
    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'settings/patch');
      expect(call).toBeTruthy();
      const patch = (call![0] as { patch: Record<string, unknown> }).patch;
      expect('theme' in patch).toBe(true);
      expect(patch.theme).toBe('dark');
    });
  });

  // M10: store settings must update after theme patch.
  it('updates the store settings after theme patch resolves', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ theme: 'system' }),
      'settings/patch': () => makeSettings({ theme: 'light' }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('combobox', { name: /theme/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /theme/i }), 'light');
    await waitFor(() => expect(useStore.getState().settings?.theme).toBe('light'));
  });

  it('shows "system" option in the theme select', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ theme: 'system' }),
    });
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('combobox', { name: /theme/i }));
    expect(screen.getByRole('option', { name: 'System' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Light' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dark' })).toBeInTheDocument();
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

  // M4: wrong boolean — if patch sends false when it should send true.
  it('patch sends telemetryOptIn:true (not false) when checking the box', async () => {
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
      const patch = (call![0] as { patch: { telemetryOptIn: boolean } }).patch;
      expect(patch.telemetryOptIn).toBe(true);
      expect(patch.telemetryOptIn).not.toBe(false);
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

  // M10: store settings updated after checkbox patch.
  it('updates the store settings after telemetry patch resolves', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings({ telemetryOptIn: false }),
      'settings/patch': () => makeSettings({ telemetryOptIn: true }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('checkbox'));
    await user.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(useStore.getState().settings?.telemetryOptIn).toBe(true));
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

  // M6: if guard removed, button would be enabled when key is empty.
  it('Activate button is disabled with empty string (not just null)', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => screen.getByLabelText(/License key/i));
    // Input starts empty — button must be disabled.
    expect(screen.getByRole('button', { name: 'Activate' })).toBeDisabled();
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

  // M5: field must be 'licenseKey' not 'key' or 'license'.
  it('patch field is named "licenseKey" (exact field name)', async () => {
    const spy = mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
      'entitlement/activate': () => makeEntitlement({ tier: 'pro' }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByLabelText(/License key/i));
    await user.type(screen.getByLabelText(/License key/i), 'ABCD-1234');
    await user.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'entitlement/activate',
      );
      expect(call).toBeTruthy();
      const msg = call![0] as Record<string, unknown>;
      expect(msg.licenseKey).toBe('ABCD-1234');
      // Must NOT use wrong field names.
      expect(msg.key).toBeUndefined();
      expect(msg.license).toBeUndefined();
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

  // M7: store must update; if setEntitlement removed, tier stays 'free'.
  it('store entitlement tier becomes pro after successful activation', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement({ tier: 'free' }),
      'settings/get': () => makeSettings(),
      'entitlement/activate': () => makeEntitlement({ tier: 'pro' }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByLabelText(/License key/i));
    await user.type(screen.getByLabelText(/License key/i), 'VALID-KEY');
    await user.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(useStore.getState().entitlement?.tier).toBe('pro'));
    // And the displayed tier must reflect it.
    await waitFor(() => expect(screen.getByText(/tier: pro/i)).toBeInTheDocument());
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

  // M8: must send false not true.
  it('patch sends onboardingComplete:false (not true)', async () => {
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
      const patch = (call![0] as { patch: { onboardingComplete: boolean } }).patch;
      expect(patch.onboardingComplete).toBe(false);
      expect(patch.onboardingComplete).not.toBe(true);
    });
  });

  // M9: must navigate to onboarding, not somewhere else.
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

  // M9: must NOT navigate to cookies or profiles.
  it('does NOT navigate to cookies or profiles view', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
      'settings/patch': () => makeSettings({ onboardingComplete: false }),
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('button', { name: /Show welcome again/i }));
    await user.click(screen.getByRole('button', { name: /Show welcome again/i }));
    await waitFor(() => expect(useStore.getState().view).not.toBe('cookies'));
    expect(useStore.getState().view).not.toBe('profiles');
  });
});

// ---------------------------------------------------------------------------
// Passphrase lock (P1 — disabled)
// ---------------------------------------------------------------------------

describe('SettingsView: passphrase lock is disabled (P1)', () => {
  it('shows the Set passphrase button as disabled', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => screen.getByRole('button', { name: /Set passphrase/i }));
    expect(screen.getByRole('button', { name: /Set passphrase/i })).toBeDisabled();
  });

  it('shows the "coming soon" note', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    render(<SettingsView />);
    await waitFor(() => expect(screen.getByText(/coming soon/i)).toBeInTheDocument());
  });
});
