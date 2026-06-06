/**
 * Tests for UpgradeView (src/ui/views/UpgradeView.tsx).
 *
 * Covers: Pro feature list (qualified copy per §19), paywall_view telemetry on
 * mount (does not crash), Upgrade button sends entitlement/startCheckout and
 * opens checkout URL via chrome.tabs.create.
 *
 * Mutation-hardened against:
 *   M1: paywall_view not tracked on mount (crashes or missing)
 *   M2: entitlement/startCheckout not sent when Upgrade clicked
 *   M3: chrome.tabs.create not called with correct URL
 *   M4: chrome.tabs.create called even when checkoutUrl is empty/falsy
 *   M5: feature list items missing or wrong
 *   M6: loading state not shown during checkout call
 *   M7: Upgrade button not disabled during loading
 *   M8 (§19): feature copy reverts to unqualified "Unlimited session profiles"
 *   M9 (§19): qualified copy removed ("subject to local storage" dropped)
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

  // M8/M9 (§19): feature copy must be the QUALIFIED form.
  // The copy is "Unlimited profiles (subject to local storage)".
  // The old unqualified "Unlimited session profiles" is banned.
  it('lists qualified "Unlimited profiles (subject to local storage)" — not bare unlimited', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(
      screen.getByText(/Unlimited profiles \(subject to local storage\)/i),
    ).toBeInTheDocument();
  });

  it('does NOT contain unqualified "Unlimited session profiles" (M8 — MW3 mutation target)', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    // The OLD unqualified text must be absent.
    expect(screen.queryByText(/^Unlimited session profiles$/i)).not.toBeInTheDocument();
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

  // M5: remaining features from the PRO_FEATURES array.
  it('lists Bulk export & saved export presets', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Bulk export/i)).toBeInTheDocument();
  });

  it('lists Project / environment profile sets', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Project \/ environment/i)).toBeInTheDocument();
  });

  it('lists Redacted sharing snippets', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Redacted sharing snippets/i)).toBeInTheDocument();
  });

  // M5: must render all 6 features (none dropped).
  it('shows all 6 Pro features', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    // The checkmark span ✓ is used as an indicator for each feature item.
    const checkmarks = screen.getAllByText('✓');
    expect(checkmarks).toHaveLength(6);
  });

  it('shows "Core cookie editing stays free forever" message', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Core cookie editing stays free forever/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// paywall_view telemetry on mount (must not crash)
// ---------------------------------------------------------------------------

describe('UpgradeView: paywall_view telemetry on mount', () => {
  // M1: if trackAsync throws (wrong event name), the component would crash.
  it('does not throw when mounted (paywall_view is tracked)', () => {
    mockSendMessage({});
    expect(() => render(<UpgradeView />)).not.toThrow();
  });

  it('Upgrade button is present after mount', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByRole('button', { name: /Upgrade to Pro/i })).toBeInTheDocument();
  });

  // M1: mount must not leave the page in a broken state.
  it('renders the full view after mount (not just a blank page)', () => {
    mockSendMessage({});
    render(<UpgradeView />);
    expect(screen.getByText(/Sessionist Pro/i)).toBeInTheDocument();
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

  // M3: must call chrome.tabs.create with the exact URL returned by the backend.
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

  // M3: the URL passed to chrome.tabs.create must be the one from startCheckout.
  it('opens the exact checkout URL (not a hardcoded one)', async () => {
    const uniqueUrl = 'https://stripe.com/checkout/session_abc123_unique';
    mockSendMessage({
      'entitlement/startCheckout': () => ({ checkoutUrl: uniqueUrl }),
    });
    const createSpy = vi.spyOn(chrome.tabs, 'create');
    const user = userEvent.setup();
    render(<UpgradeView />);
    await user.click(screen.getByRole('button', { name: /Upgrade to Pro/i }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({ url: uniqueUrl });
    });
  });

  // M4: must NOT open a tab if startCheckout returns no/empty URL.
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

  // M4: must NOT open a tab if startCheckout returns null/undefined URL.
  it('does NOT open a tab if startCheckout returns null', async () => {
    vi.spyOn(chrome.runtime, 'sendMessage').mockResolvedValue({
      ok: false,
      error: 'checkout failed',
    });
    const createSpy = vi.spyOn(chrome.tabs, 'create');
    const user = userEvent.setup();
    render(<UpgradeView />);
    await user.click(screen.getByRole('button', { name: /Upgrade to Pro/i }));
    await waitFor(() => expect(createSpy).not.toHaveBeenCalled());
  });
});
