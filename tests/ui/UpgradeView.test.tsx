/**
 * Tests for UpgradeView (src/ui/views/UpgradeView.tsx).
 *
 * Covers: Pro feature list, paywall_view telemetry on mount (does not crash),
 * Upgrade button sends entitlement/startCheckout and opens checkout URL via
 * chrome.tabs.create.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UpgradeView } from '@/ui/views/UpgradeView';
import { mockSendMessage, resetStore } from './helpers';

beforeEach(() => {
  resetStore();
});

// ---------------------------------------------------------------------------
// Pro features list
// ---------------------------------------------------------------------------

describe('UpgradeView: renders Pro features', () => {
  it('shows the Pro pricing heading', () => {
    mockSendMessage({
      'entitlement/startCheckout': () => ({ checkoutUrl: 'https://checkout.test/' }),
    });
    render(<UpgradeView />);
    expect(screen.getByText(/Sessionist Pro/i)).toBeInTheDocument();
  });

  it('lists Unlimited session profiles as a feature', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Unlimited session profiles/i)).toBeInTheDocument();
  });

  it('lists Puppeteer / Selenium / cURL exports', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Puppeteer \/ Selenium \/ cURL exports/i)).toBeInTheDocument();
  });

  it('lists Passphrase lock', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Passphrase lock/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// paywall_view telemetry on mount (must not crash)
// ---------------------------------------------------------------------------

describe('UpgradeView: paywall_view telemetry on mount', () => {
  it('does not throw when mounted (paywall_view is tracked)', () => {
    mockSendMessage({});
    expect(() => render(<UpgradeView />)).not.toThrow();
  });

  it('Upgrade button is present after mount', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByRole('button', { name: /Upgrade to Pro/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Upgrade button — sends entitlement/startCheckout and opens tab
// ---------------------------------------------------------------------------

describe('UpgradeView: Upgrade button', () => {
  it('sends entitlement/startCheckout when clicked', async () => {
    const spy = mockSendMessage({
      'entitlement/startCheckout': () => ({ checkoutUrl: 'https://buy.sessionist.com/checkout' }),
    });
    const user = userEvent.setup();
    render(<UpgradeView />);
    await user.click(screen.getByRole('button', { name: /Upgrade to Pro/i }));
    await waitFor(() => {
      expect(
        spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'entitlement/startCheckout'),
      ).toBe(true);
    });
  });

  it('calls chrome.tabs.create with the checkout URL', async () => {
    const checkoutUrl = 'https://buy.sessionist.com/checkout';
    mockSendMessage({
      'entitlement/startCheckout': () => ({ checkoutUrl }),
    });
    const createSpy = vi.spyOn(chrome.tabs, 'create');
    const user = userEvent.setup();
    render(<UpgradeView />);
    await user.click(screen.getByRole('button', { name: /Upgrade to Pro/i }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({ url: checkoutUrl });
    });
  });

  it('does NOT open a tab if startCheckout returns no URL', async () => {
    // Simulate a failed or empty checkout response.
    mockSendMessage({
      'entitlement/startCheckout': () => ({ checkoutUrl: '' }),
    });
    const createSpy = vi.spyOn(chrome.tabs, 'create');
    const user = userEvent.setup();
    render(<UpgradeView />);
    await user.click(screen.getByRole('button', { name: /Upgrade to Pro/i }));
    // Give time for the async path to run.
    await waitFor(() => expect(createSpy).not.toHaveBeenCalled());
  });
});
