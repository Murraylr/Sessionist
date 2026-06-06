/**
 * Tests for CookieEditorView (src/ui/views/CookieEditorView.tsx).
 *
 * Covers: list, search, add, edit, delete (locked/unlocked), import, export,
 * delete-all inline confirm (NOT window.confirm), empty state.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CookieEditorView } from '@/ui/views/CookieEditorView';
import { useStore } from '@/state/store';
import { makeCookie, mockSendMessage, resetStore } from './helpers';

// Seed a known active origin into the store before each test.
function setOrigin(origin = 'https://example.com') {
  useStore.setState({ activeOrigin: origin, activeTabId: 1 });
}

beforeEach(() => {
  resetStore();
  setOrigin();
});

// ---------------------------------------------------------------------------
// List and display
// ---------------------------------------------------------------------------

describe('CookieEditorView: lists cookies from cookies/list', () => {
  it('renders cookies returned by the background', async () => {
    const c = makeCookie({ name: 'my-session', domain: 'example.com' });
    mockSendMessage({ 'cookies/list': () => [c] });
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('my-session')).toBeInTheDocument());
  });

  it('sends cookies/list with the active origin', async () => {
    const spy = mockSendMessage({ 'cookies/list': () => [] });
    render(<CookieEditorView />);
    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'cookies/list');
      expect(call).toBeTruthy();
      expect((call![0] as { origin: string }).origin).toBe('https://example.com');
    });
  });

  it('shows empty state text when no cookies returned', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies for this site yet/i));
  });

  it('empty state does not contain the word "Stub"', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.queryByText(/stub/i)).not.toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// Search / filter
// ---------------------------------------------------------------------------

describe('CookieEditorView: search filters cookies', () => {
  it('filters the list by cookie name (case-insensitive)', async () => {
    const c1 = makeCookie({ name: 'session-token' });
    const c2 = makeCookie({ name: 'csrf' });
    mockSendMessage({ 'cookies/list': () => [c1, c2] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('session-token')).toBeInTheDocument());

    const searchInput = screen.getByRole('textbox', { name: /Search cookies/i });
    await user.type(searchInput, 'TOKEN');
    expect(screen.getByText('session-token')).toBeInTheDocument();
    expect(screen.queryByText('csrf')).not.toBeInTheDocument();
  });

  it('shows all cookies when search is cleared', async () => {
    const c1 = makeCookie({ name: 'alpha' });
    const c2 = makeCookie({ name: 'beta' });
    mockSendMessage({ 'cookies/list': () => [c1, c2] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('alpha')).toBeInTheDocument());

    const searchInput = screen.getByRole('textbox', { name: /Search cookies/i });
    await user.type(searchInput, 'alpha');
    expect(screen.queryByText('beta')).not.toBeInTheDocument();
    await user.clear(searchInput);
    await waitFor(() => expect(screen.getByText('beta')).toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// Add cookie
// ---------------------------------------------------------------------------

describe('CookieEditorView: Add opens form', () => {
  it('shows the cookie form when Add is clicked', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('Save sends cookies/set then refetches', async () => {
    const spy = mockSendMessage({
      'cookies/list': () => [],
      'cookies/set': () => undefined,
    });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    await user.click(screen.getByRole('button', { name: 'Add' }));

    // Fill in the name field (required for Save to be enabled).
    const nameInput = screen.getByLabelText('Name');
    await user.type(nameInput, 'new-cookie');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const setCall = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'cookies/set');
      expect(setCall).toBeTruthy();
      expect((setCall![0] as { cookie: { name: string } }).cookie.name).toBe('new-cookie');
    });

    // Should refetch (second call to cookies/list).
    await waitFor(() => {
      const listCalls = spy.mock.calls.filter(
        (c) => (c[0] as { type: string }).type === 'cookies/list',
      );
      expect(listCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('Save button is disabled when Name field is empty', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// Edit cookie (row click)
// ---------------------------------------------------------------------------

describe('CookieEditorView: clicking a row opens the edit form', () => {
  it('opens cookie form with the cookie data pre-filled', async () => {
    const c = makeCookie({ name: 'edit-me', value: 'original' });
    mockSendMessage({ 'cookies/list': () => [c] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('edit-me')).toBeInTheDocument());

    // The edit button is the cookie name button (aria-label).
    await user.click(screen.getByRole('button', { name: /Edit cookie edit-me/i }));
    const valueInput = screen.getByLabelText('Value');
    expect(valueInput).toHaveValue('original');
  });
});

// ---------------------------------------------------------------------------
// Delete cookie
// ---------------------------------------------------------------------------

describe('CookieEditorView: Delete sends cookies/delete', () => {
  it('sends cookies/delete with the correct cookie', async () => {
    const c = makeCookie({ name: 'to-delete' });
    const spy = mockSendMessage({
      'cookies/list': () => [c],
      'cookies/delete': () => undefined,
    });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('to-delete')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Delete cookie to-delete/i }));

    await waitFor(() => {
      const del = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'cookies/delete');
      expect(del).toBeTruthy();
      expect((del![0] as { cookie: { name: string } }).cookie.name).toBe('to-delete');
    });
  });

  it('Delete button is disabled when cookie is locked', async () => {
    const c = makeCookie({ name: 'locked-one', locked: true });
    mockSendMessage({ 'cookies/list': () => [c] });
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('locked-one')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Delete cookie locked-one/i })).toBeDisabled();
  });

  it('Delete button shows "Locked" text for locked cookies', async () => {
    const c = makeCookie({ name: 'locked-one', locked: true });
    mockSendMessage({ 'cookies/list': () => [c] });
    render(<CookieEditorView />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Delete cookie locked-one/i })).toHaveTextContent(
        'Locked',
      ),
    );
  });

  it('Delete button has a descriptive aria-label', async () => {
    const c = makeCookie({ name: 'aria-test' });
    mockSendMessage({ 'cookies/list': () => [c] });
    render(<CookieEditorView />);
    await waitFor(() => expect(screen.getByText('aria-test')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Delete cookie aria-test/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

describe('CookieEditorView: Import textarea sends cookies/import', () => {
  it('shows the import textarea when Import is clicked', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByRole('textbox', { name: /Cookie import JSON/i })).toBeInTheDocument();
  });

  it('sends cookies/import with the pasted JSON', async () => {
    const spy = mockSendMessage({
      'cookies/list': () => [],
      'cookies/import': () => [],
    });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    await user.click(screen.getByRole('button', { name: 'Import' }));

    const textarea = screen.getByRole('textbox', { name: /Cookie import JSON/i });
    // Use fireEvent.change because user.type interprets JSON's { as a key descriptor.
    fireEvent.change(textarea, { target: { value: '[{"name":"c","value":"v"}]' } });

    // Click the Import button inside the form (the one next to Cancel).
    const importBtns = screen.getAllByRole('button', { name: 'Import' });
    // The inner Import button is the primary-variant one in the import form.
    const innerImport =
      importBtns.find((b) => b.className.includes('primary')) ?? importBtns[importBtns.length - 1];
    await user.click(innerImport);

    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'cookies/import');
      expect(call).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

describe('CookieEditorView: Export sends cookies/export', () => {
  it('sends cookies/export with the active origin', async () => {
    const spy = mockSendMessage({
      'cookies/list': () => [],
      'cookies/export': () => '[]',
    });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByText(/No cookies/i));
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => {
      const call = spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'cookies/export');
      expect(call).toBeTruthy();
      expect((call![0] as { origin: string }).origin).toBe('https://example.com');
    });
  });
});

// ---------------------------------------------------------------------------
// Delete-all inline confirm (NOT window.confirm)
// ---------------------------------------------------------------------------

describe('CookieEditorView: delete-all uses inline confirm', () => {
  it('does not call window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    mockSendMessage({ 'cookies/list': () => [] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByRole('button', { name: /Delete all for this site/i }));
    await user.click(screen.getByRole('button', { name: /Delete all for this site/i }));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('shows an inline confirmation UI after clicking delete-all', async () => {
    mockSendMessage({ 'cookies/list': () => [] });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByRole('button', { name: /Delete all for this site/i }));
    await user.click(screen.getByRole('button', { name: /Delete all for this site/i }));
    expect(screen.getByText(/Delete all cookies for this site/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Yes, delete all/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('sends cookies/deleteAll when confirmed', async () => {
    const spy = mockSendMessage({
      'cookies/list': () => [],
      'cookies/deleteAll': () => 0,
    });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByRole('button', { name: /Delete all for this site/i }));
    await user.click(screen.getByRole('button', { name: /Delete all for this site/i }));
    await user.click(screen.getByRole('button', { name: /Yes, delete all/i }));

    await waitFor(() => {
      const call = spy.mock.calls.find(
        (c) => (c[0] as { type: string }).type === 'cookies/deleteAll',
      );
      expect(call).toBeTruthy();
      expect((call![0] as { origin: string }).origin).toBe('https://example.com');
    });
  });

  it('cancels the confirmation without sending deleteAll', async () => {
    const spy = mockSendMessage({
      'cookies/list': () => [],
      'cookies/deleteAll': () => 0,
    });
    const user = userEvent.setup();
    render(<CookieEditorView />);
    await waitFor(() => screen.getByRole('button', { name: /Delete all for this site/i }));
    await user.click(screen.getByRole('button', { name: /Delete all for this site/i }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(
      spy.mock.calls.find((c) => (c[0] as { type: string }).type === 'cookies/deleteAll'),
    ).toBeFalsy();
  });

  it('delete-all button is disabled when no active origin', async () => {
    useStore.setState({ activeOrigin: null });
    mockSendMessage({ 'cookies/list': () => [] });
    render(<CookieEditorView />);
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /Delete all for this site/i });
      expect(btn).toBeDisabled();
    });
  });
});
