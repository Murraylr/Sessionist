/**
 * Wording rules (PRD §19) — verify global copy constraints hold across all views.
 *
 * Rules enforced:
 *   1. No view contains the word "atomic" (banned jargon).
 *   2. No view contains the string "EditThisCookie is dead" (banned copy).
 *   3. "unlimited" only appears when followed within ~40 chars by
 *      "storage", "quota", or "local" (no bare unlimited claim).
 *
 * UpgradeView has 'Unlimited profiles (subject to local storage)' — this MUST
 * pass rule 3.  A mutation back to 'Unlimited session profiles' MUST FAIL.
 *
 * Mutation-hardened against:
 *   MW1: any view re-introducing "atomic" (e.g. "atomic updates")
 *   MW2: any view containing literal "EditThisCookie is dead"
 *   MW3: UpgradeView feature copy changing to unqualified "Unlimited session profiles"
 *   MW4: any other view adding a bare "unlimited X" claim without a storage qualifier
 */

import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { OnboardingView } from '@/ui/views/OnboardingView';
import { CookieEditorView } from '@/ui/views/CookieEditorView';
import { ProfilesView } from '@/ui/views/ProfilesView';
import { ExportView } from '@/ui/views/ExportView';
import { SiteAccessView } from '@/ui/views/SiteAccessView';
import { SettingsView } from '@/ui/views/SettingsView';
import { TeamView } from '@/ui/views/TeamView';
import { UpgradeView } from '@/ui/views/UpgradeView';
import { useStore } from '@/state/store';
import { mockSendMessage, resetStore, makeSettings, makeProfile, makeEntitlement } from './helpers';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Render a component and wait for it to settle, then return its textContent. */
async function getTextContent(ui: React.ReactElement): Promise<string> {
  const { container } = render(ui);
  // Let async effects settle.
  await new Promise((r) => setTimeout(r, 50));
  return container.textContent ?? '';
}

/**
 * Test that "unlimited" is not used without a nearby storage qualifier.
 * "nearby" = within 40 chars forward of the match.
 */
function assertNoUnqualifiedUnlimited(text: string, viewName: string) {
  const lower = text.toLowerCase();
  let idx = lower.indexOf('unlimited');
  while (idx !== -1) {
    const window40 = lower.slice(idx, idx + 40);
    const hasQualifier = /storage|quota|local/.test(window40);
    expect(
      hasQualifier,
      `${viewName}: found "unlimited" without storage/quota/local qualifier near: "${text.slice(idx, idx + 50)}"`,
    ).toBe(true);
    idx = lower.indexOf('unlimited', idx + 1);
  }
}

function setUpDefaultStore() {
  useStore.setState({
    activeOrigin: 'https://example.com',
    activeTabId: 1,
    view: 'cookies',
    cookies: [],
    profiles: [],
    snapshots: [],
    entitlement: null,
    grantedOrigins: [],
    settings: makeSettings(),
    loading: false,
    error: null,
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  resetStore();
  setUpDefaultStore();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

// ---------------------------------------------------------------------------
// Rule 1: No view contains /\batomic\b/i
// ---------------------------------------------------------------------------

describe('Wording §19: no view contains "atomic"', () => {
  it('OnboardingView does not contain "atomic"', async () => {
    mockSendMessage({ 'settings/patch': () => makeSettings() });
    const text = await getTextContent(<OnboardingView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('CookieEditorView does not contain "atomic"', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const text = await getTextContent(<CookieEditorView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('ProfilesView does not contain "atomic"', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const text = await getTextContent(<ProfilesView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('ExportView does not contain "atomic"', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'entitlement/get': () => makeEntitlement() });
    const text = await getTextContent(<ExportView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('SiteAccessView does not contain "atomic"', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    const text = await getTextContent(<SiteAccessView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('SettingsView does not contain "atomic"', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    const text = await getTextContent(<SettingsView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('TeamView does not contain "atomic"', async () => {
    const text = await getTextContent(<TeamView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });

  it('UpgradeView does not contain "atomic"', async () => {
    mockSendMessage({});
    const text = await getTextContent(<UpgradeView />);
    expect(text).not.toMatch(/\batomic\b/i);
  });
});

// ---------------------------------------------------------------------------
// Rule 2: No view contains literal "EditThisCookie is dead"
// ---------------------------------------------------------------------------

describe('Wording §19: no view contains "EditThisCookie is dead"', () => {
  it('OnboardingView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({ 'settings/patch': () => makeSettings() });
    const text = await getTextContent(<OnboardingView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('CookieEditorView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const text = await getTextContent(<CookieEditorView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('ProfilesView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const text = await getTextContent(<ProfilesView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('ExportView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'entitlement/get': () => makeEntitlement() });
    const text = await getTextContent(<ExportView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('SiteAccessView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    const text = await getTextContent(<SiteAccessView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('SettingsView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    const text = await getTextContent(<SettingsView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('TeamView does not contain "EditThisCookie is dead"', async () => {
    const text = await getTextContent(<TeamView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });

  it('UpgradeView does not contain "EditThisCookie is dead"', async () => {
    mockSendMessage({});
    const text = await getTextContent(<UpgradeView />);
    expect(text).not.toContain('EditThisCookie is dead');
  });
});

// ---------------------------------------------------------------------------
// Rule 3: "unlimited" only appears with storage/quota/local qualifier (≤40 chars ahead)
// MW3 key test: UpgradeView says the qualified copy and does NOT say unqualified
// ---------------------------------------------------------------------------

describe('Wording §19: "unlimited" only with storage qualifier', () => {
  it('UpgradeView: "Unlimited profiles (subject to local storage)" is present (qualified copy passes)', async () => {
    mockSendMessage({});
    render(<UpgradeView />);
    // This specific text must be in the document.
    expect(
      screen.getByText(/Unlimited profiles \(subject to local storage\)/i),
    ).toBeInTheDocument();
  });

  it('UpgradeView: unqualified "Unlimited session profiles" is absent (MW3 — mutation target)', async () => {
    mockSendMessage({});
    render(<UpgradeView />);
    // The OLD unqualified copy must NOT be in the document.
    expect(screen.queryByText(/^Unlimited session profiles$/i)).not.toBeInTheDocument();
  });

  it('UpgradeView: all "unlimited" occurrences have a storage/quota/local qualifier within 40 chars', async () => {
    mockSendMessage({});
    const { container } = render(<UpgradeView />);
    await new Promise((r) => setTimeout(r, 50));
    assertNoUnqualifiedUnlimited(container.textContent ?? '', 'UpgradeView');
  });

  it('CookieEditorView: no unqualified "unlimited" claim', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const text = await getTextContent(<CookieEditorView />);
    assertNoUnqualifiedUnlimited(text, 'CookieEditorView');
  });

  it('ProfilesView: no unqualified "unlimited" claim', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'snapshots/list': () => [] });
    const text = await getTextContent(<ProfilesView />);
    assertNoUnqualifiedUnlimited(text, 'ProfilesView');
  });

  it('ExportView: no unqualified "unlimited" claim', async () => {
    mockSendMessage({ 'profiles/list': () => [], 'entitlement/get': () => makeEntitlement() });
    const text = await getTextContent(<ExportView />);
    assertNoUnqualifiedUnlimited(text, 'ExportView');
  });

  it('OnboardingView: no unqualified "unlimited" claim', async () => {
    mockSendMessage({ 'settings/patch': () => makeSettings() });
    const text = await getTextContent(<OnboardingView />);
    assertNoUnqualifiedUnlimited(text, 'OnboardingView');
  });

  it('SiteAccessView: no unqualified "unlimited" claim', async () => {
    mockSendMessage({ 'permissions/list': () => [] });
    const text = await getTextContent(<SiteAccessView />);
    assertNoUnqualifiedUnlimited(text, 'SiteAccessView');
  });

  it('SettingsView: no unqualified "unlimited" claim', async () => {
    mockSendMessage({
      'entitlement/get': () => makeEntitlement(),
      'settings/get': () => makeSettings(),
    });
    const text = await getTextContent(<SettingsView />);
    assertNoUnqualifiedUnlimited(text, 'SettingsView');
  });

  it('TeamView: no unqualified "unlimited" claim', async () => {
    const text = await getTextContent(<TeamView />);
    assertNoUnqualifiedUnlimited(text, 'TeamView');
  });
});
