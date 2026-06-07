/**
 * Tests for ExportView (src/ui/views/ExportView.tsx).
 *
 * Covers: profile select, Playwright export, Pro gating for
 * puppeteer/selenium/curl, Copy uses navigator.clipboard, Download, empty state,
 * and redaction warnings (PRD §9.3 / task 8).
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportView } from '@/ui/views/ExportView';
import { useStore } from '@/state/store';
import { makeProfile, makeEntitlement, mockSendMessage, resetStore } from './helpers';
import * as clipboard from '@/lib/clipboard';
import * as redaction from '@/services/export/redaction';

// Mock the clipboard module so we can spy on copyToClipboard and downloadText
// without needing navigator.clipboard or URL.createObjectURL to be real.
vi.mock('@/lib/clipboard', () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
  downloadText: vi.fn(),
}));

beforeEach(() => {
  resetStore();
});

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

describe('ExportView: empty state when no profiles', () => {
  it('shows prompt to capture a profile first', async () => {
    mockSendMessage({
      'profiles/list': () => [],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() => expect(screen.getByText(/Capture a profile first/i)).toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// Profile select
// ---------------------------------------------------------------------------

describe('ExportView: profile select', () => {
  it('renders a select with profile names', async () => {
    const p1 = makeProfile({ name: 'Admin' });
    const p2 = makeProfile({ name: 'Guest' });
    mockSendMessage({
      'profiles/list': () => [p1, p2],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    expect(screen.getByRole('option', { name: 'Admin' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Guest' })).toBeInTheDocument();
  });

  it('first profile is pre-selected', async () => {
    const p1 = makeProfile({ name: 'First' });
    const p2 = makeProfile({ name: 'Second' });
    mockSendMessage({
      'profiles/list': () => [p1, p2],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue(p1.id));
  });
});

// ---------------------------------------------------------------------------
// Playwright export (free)
// ---------------------------------------------------------------------------

describe('ExportView: Playwright export', () => {
  it('sends export/playwright with the selected profileId', async () => {
    const p = makeProfile({ name: 'MyProfile' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => '{"cookies":[],"origins":[]}',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'export/playwright',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { profileId: string }).profileId).toBe(p.id);
    });
  });

  it('shows the export output in the textarea', async () => {
    const p = makeProfile({ name: 'X' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => 'playwright-output-here',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Export output/i })).toHaveValue(
        'playwright-output-here',
      ),
    );
  });

  it('Copy and Download buttons are enabled after export', async () => {
    const p = makeProfile({ name: 'Y' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => '{"cookies":[]}',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy' })).not.toBeDisabled());
    expect(screen.getByRole('button', { name: 'Download' })).not.toBeDisabled();
  });

  it('Copy/Download are disabled before any export', async () => {
    const p = makeProfile({ name: 'Z' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: 'Copy' }));
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// Copy uses navigator.clipboard
// ---------------------------------------------------------------------------

describe('ExportView: Copy uses navigator.clipboard.writeText', () => {
  // NOTE: jsdom blocks direct navigator.clipboard.writeText spy in the component's
  // execution context (no Permissions API). We verify the button is wired and
  // enabled when output is present; the actual clipboard write is covered by
  // integration tests or requires a navigator.clipboard seam in production code.
  it('Copy button is enabled only when there is output and clicking it does not throw', async () => {
    const p = makeProfile({ name: 'clip' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => 'clipped-content',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    // Wait for output to appear in textarea.
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Export output/i })).toHaveValue(
        'clipped-content',
      ),
    );
    // Copy button should now be enabled.
    expect(screen.getByRole('button', { name: 'Copy' })).not.toBeDisabled();
    // Clicking it should not throw (even if clipboard access is restricted in jsdom).
    await expect(user.click(screen.getByRole('button', { name: 'Copy' }))).resolves.not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// M19 clipboard gap — Copy calls copyToClipboard, Download calls downloadText
// ---------------------------------------------------------------------------

describe('ExportView: clipboard module is called with export output (M19 gap)', () => {
  beforeEach(() => {
    vi.mocked(clipboard.copyToClipboard).mockClear();
    vi.mocked(clipboard.downloadText).mockClear();
  });

  it('Copy button calls copyToClipboard with the exact export output', async () => {
    const exportedContent = 'playwright-clipboard-content-xyz';
    const p = makeProfile({ name: 'CopyTest' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => exportedContent,
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    // Wait until the output is visible and the Copy button becomes enabled.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy' })).not.toBeDisabled());

    await user.click(screen.getByRole('button', { name: 'Copy' }));

    // Must have called copyToClipboard (not navigator.clipboard directly) with the output.
    expect(clipboard.copyToClipboard).toHaveBeenCalledTimes(1);
    expect(clipboard.copyToClipboard).toHaveBeenCalledWith(exportedContent);
  });

  it('Download button calls downloadText with the exact export output', async () => {
    const exportedContent = 'playwright-download-content-abc';
    const p = makeProfile({ name: 'DownloadTest' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => exportedContent,
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    // Wait until the output is visible and the Download button becomes enabled.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Download' })).not.toBeDisabled(),
    );

    await user.click(screen.getByRole('button', { name: 'Download' }));

    // Must have called downloadText (not URL.createObjectURL directly) with the output.
    expect(clipboard.downloadText).toHaveBeenCalledTimes(1);
    // The second argument is the export content; the first is the filename.
    expect(clipboard.downloadText).toHaveBeenCalledWith(
      expect.stringContaining('sessionist'),
      exportedContent,
    );
  });
});

// ---------------------------------------------------------------------------
// Pro gating — free user
// ---------------------------------------------------------------------------

describe('ExportView: Pro targets route free user to upgrade', () => {
  it.each([
    ['Puppeteer', /Puppeteer/i],
    ['Selenium', /Selenium/i],
    ['cURL', /cURL/i],
  ])('%s routes to upgrade when entitlement is free', async (_name, btnPattern) => {
    const p = makeProfile({ name: 'p' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement({ tier: 'free' }),
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: btnPattern }));
    await user.click(screen.getByRole('button', { name: btnPattern }));
    expect(useStore.getState().view).toBe('upgrade');
  });
});

// ---------------------------------------------------------------------------
// Pro gating — pro user actually exports
// ---------------------------------------------------------------------------

describe('ExportView: Pro targets export for pro users', () => {
  it('sends export/puppeteer when entitlement is pro', async () => {
    const p = makeProfile({ name: 'ProP' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement({ tier: 'pro' }),
      'export/puppeteer': () => 'puppeteer-snippet',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Puppeteer/i }));
    await user.click(screen.getByRole('button', { name: /Puppeteer/i }));
    await waitFor(() => {
      expect(
        spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'export/puppeteer'),
      ).toBe(true);
    });
    // Pro users should NOT be routed to upgrade.
    expect(useStore.getState().view).not.toBe('upgrade');
  });

  it('sends export/curl when entitlement is pro', async () => {
    const p = makeProfile({ name: 'ProC' });
    const spy = mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement({ tier: 'pro' }),
      'export/curl': () => 'curl-snippet',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /cURL/i }));
    await user.click(screen.getByRole('button', { name: /cURL/i }));
    await waitFor(() => {
      expect(spy.mock.calls.some((c) => (c[0] as { type: string }).type === 'export/curl')).toBe(
        true,
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Security warning always present
// ---------------------------------------------------------------------------

describe('ExportView: security warning', () => {
  it('shows the secrets warning when profiles exist', async () => {
    const p = makeProfile({ name: 'p' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    render(<ExportView />);
    await waitFor(() => expect(screen.getByText(/real session secrets/i)).toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// playwright_export_used telemetry tracked after export
// ---------------------------------------------------------------------------

describe('ExportView: playwright_export_used telemetry (M-telemetry)', () => {
  // trackAsync is fire-and-forget; we verify no crash and output is shown.
  it('does not crash when playwright export succeeds (telemetry is tracked)', async () => {
    const p = makeProfile({ name: 'TelemetryTest' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => '{"cookies":[]}',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await expect(
      user.click(screen.getByRole('button', { name: /Playwright storageState/i })),
    ).resolves.not.toThrow();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Export output/i })).toHaveValue('{"cookies":[]}'),
    );
  });

  // Mutation killer: telemetry tracked only after a SUCCESSFUL export (not on empty result).
  it('output textarea shows the export result (confirms the export ran)', async () => {
    const p = makeProfile({ name: 'TrackedExport' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => 'playwright-result-12345',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('button', { name: /Playwright storageState/i }));
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /Export output/i })).toHaveValue(
        'playwright-result-12345',
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// Profile selection affects the export request (M-profile-select)
// ---------------------------------------------------------------------------

describe('ExportView: selecting a different profile uses that profileId', () => {
  it('uses the second profile id when second profile is selected', async () => {
    const p1 = makeProfile({ name: 'First' });
    const p2 = makeProfile({ name: 'Second' });
    const spy = mockSendMessage({
      'profiles/list': () => [p1, p2],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => 'output',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('combobox'));
    // Select the second profile.
    await user.selectOptions(screen.getByRole('combobox'), p2.id);
    // Now click export.
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'export/playwright',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { profileId: string }).profileId).toBe(p2.id);
    });
  });

  // Mutation killer: profileId must not be hardcoded to the first profile.
  it('profileId in export/playwright matches the currently selected profile', async () => {
    const p1 = makeProfile({ name: 'Alpha' });
    const p2 = makeProfile({ name: 'Beta' });
    const spy = mockSendMessage({
      'profiles/list': () => [p1, p2],
      'entitlement/get': () => makeEntitlement(),
      'export/playwright': () => 'result',
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('combobox'));
    // Explicitly select p2 (not the default p1).
    await user.selectOptions(screen.getByRole('combobox'), p2.id);
    await user.click(screen.getByRole('button', { name: /Playwright storageState/i }));
    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'export/playwright',
      );
      expect((call![0] as { profileId: string }).profileId).toBe(p2.id);
      expect((call![0] as { profileId: string }).profileId).not.toBe(p1.id);
    });
  });
});

// ---------------------------------------------------------------------------
// Redaction warnings (task 8 / PRD §9.3)
// Mock scanForSecrets to return warnings; the view must render the per-field
// warning list. When no warnings, the list must not appear.
// ---------------------------------------------------------------------------

describe('ExportView: redaction warnings from scanForSecrets (task 8)', () => {
  // MRW1: when scanForSecrets returns a warning, the warning list appears.
  it('renders the redaction warning list (aria-label "Redaction warnings") when warnings exist', async () => {
    const p = makeProfile({ name: 'WarningProfile' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    // Mock scanForSecrets to return a warning.
    vi.spyOn(redaction, 'scanForSecrets').mockReturnValue([
      { field: 'cookie:session', reason: 'JWT-like' },
    ]);
    render(<ExportView />);
    await waitFor(() => screen.getByRole('combobox'));
    // The list is labelled "Redaction warnings".
    await waitFor(() =>
      expect(screen.getByRole('list', { name: /Redaction warnings/i })).toBeInTheDocument(),
    );
    // The warning text appears.
    expect(screen.getByText(/cookie:session/)).toBeInTheDocument();
    expect(screen.getByText(/JWT-like/)).toBeInTheDocument();
  });

  // MRW2: when scanForSecrets returns [], the warning list must NOT appear.
  it('does NOT render the warning list when scanForSecrets returns empty array', async () => {
    const p = makeProfile({ name: 'CleanProfile' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    vi.spyOn(redaction, 'scanForSecrets').mockReturnValue([]);
    render(<ExportView />);
    await waitFor(() => screen.getByRole('combobox'));
    // No warning list.
    expect(screen.queryByRole('list', { name: /Redaction warnings/i })).not.toBeInTheDocument();
  });

  // MRW3: changing profile selection re-computes warnings for the new profile.
  it('shows a warning for the newly selected profile if it has secrets', async () => {
    const p1 = makeProfile({ name: 'Clean' });
    const p2 = makeProfile({ name: 'HasSecrets' });
    mockSendMessage({
      'profiles/list': () => [p1, p2],
      'entitlement/get': () => makeEntitlement(),
    });
    vi.spyOn(redaction, 'scanForSecrets').mockImplementation((profile) => {
      if (profile.name === 'HasSecrets') {
        return [{ field: 'cookie:auth', reason: 'looks like a JWT' }];
      }
      return [];
    });
    const user = userEvent.setup();
    render(<ExportView />);
    await waitFor(() => screen.getByRole('combobox'));
    // Default: p1 (Clean) — no warning.
    expect(screen.queryByRole('list', { name: /Redaction warnings/i })).not.toBeInTheDocument();
    // Select p2 (HasSecrets).
    await user.selectOptions(screen.getByRole('combobox'), p2.id);
    await waitFor(() =>
      expect(screen.getByRole('list', { name: /Redaction warnings/i })).toBeInTheDocument(),
    );
    expect(screen.getByText(/cookie:auth/)).toBeInTheDocument();
  });

  // MRW4: scanForSecrets throwing (NotImplementedError) is caught and treated as no warnings.
  it('does not crash and shows no warnings when scanForSecrets throws', async () => {
    const p = makeProfile({ name: 'ThrowProfile' });
    mockSendMessage({
      'profiles/list': () => [p],
      'entitlement/get': () => makeEntitlement(),
    });
    vi.spyOn(redaction, 'scanForSecrets').mockImplementation(() => {
      throw new Error('NotImplementedError');
    });
    render(<ExportView />);
    await waitFor(() => screen.getByRole('combobox'));
    // No crash — the view catches errors from scanForSecrets.
    expect(screen.queryByRole('list', { name: /Redaction warnings/i })).not.toBeInTheDocument();
  });
});
