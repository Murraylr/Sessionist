/**
 * Error-state surfacing (PRD §9.8 "Error states must be explicit"; §13.4 "Show
 * quota/storage errors clearly"). Every content view renders an `{error && …}`
 * branch; these tests assert a failed request is actually PAINTED, so a mutation
 * that deletes the branch (a silent failure) fails the suite.
 *
 * Each test fails the view's load/action so the shared useBackground error is
 * not cleared by a sibling success.
 */

import { describe, it, beforeEach, beforeAll, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUI, resetStore, mockSendMessage, makeProfile, stubMatchMedia } from './helpers';
import { useStore } from '@/state/store';
import { ProfilesView } from '@/ui/views/ProfilesView';
import { CookieEditorView } from '@/ui/views/CookieEditorView';
import { SiteAccessView } from '@/ui/views/SiteAccessView';
import { SettingsView } from '@/ui/views/SettingsView';
import { ExportView } from '@/ui/views/ExportView';

const BOOM = 'BOOM_ERR_SENTINEL_42';
const fail = () => {
  throw new Error(BOOM);
};

beforeAll(() => stubMatchMedia());
beforeEach(() => resetStore());

describe('views surface request errors explicitly (§9.8 / §13.4)', () => {
  it('ProfilesView paints an error when loading profiles fails', async () => {
    // Fail BOTH mount calls so a sibling success cannot clear the error.
    mockSendMessage({ 'profiles/list': fail, 'snapshots/list': fail });
    renderUI(<ProfilesView />);
    expect(await screen.findByText(new RegExp(BOOM))).toBeInTheDocument();
  });

  it('ProfilesView surfaces a storage/quota error from a failed capture (§13.4)', async () => {
    useStore.setState({ activeTabId: 1 });
    mockSendMessage({
      'profiles/list': () => [],
      'snapshots/list': () => [],
      'profiles/capture': () => {
        throw new Error('Profile is too large to save');
      },
      'profiles/shouldPromptUpsell': () => false,
    });
    renderUI(<ProfilesView />);
    await userEvent.click(screen.getByRole('button', { name: /capture current/i }));
    await userEvent.type(screen.getByLabelText(/profile name/i), 'big');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(await screen.findByText(/too large to save/i)).toBeInTheDocument();
  });

  it('CookieEditorView paints an error when listing cookies fails', async () => {
    useStore.setState({ activeOrigin: 'https://example.com', activeTabId: 1 });
    mockSendMessage({ 'cookies/list': fail });
    renderUI(<CookieEditorView />);
    expect(await screen.findByText(new RegExp(BOOM))).toBeInTheDocument();
  });

  it('SiteAccessView paints an error when listing granted origins fails', async () => {
    mockSendMessage({ 'permissions/list': fail });
    renderUI(<SiteAccessView />);
    expect(await screen.findByText(new RegExp(BOOM))).toBeInTheDocument();
  });

  it('SettingsView paints an error when loading settings/entitlement fails', async () => {
    mockSendMessage({ 'entitlement/get': fail, 'settings/get': fail });
    renderUI(<SettingsView />);
    expect(await screen.findByText(new RegExp(BOOM))).toBeInTheDocument();
  });

  it('ExportView paints an error when an export fails', async () => {
    mockSendMessage({
      'profiles/list': () => [makeProfile()],
      'entitlement/get': () => ({ subjectId: 'local', tier: 'free' }),
      'export/playwright': fail,
    });
    renderUI(<ExportView />);
    await userEvent.click(await screen.findByRole('button', { name: /playwright storagestate/i }));
    expect(await screen.findByText(new RegExp(BOOM))).toBeInTheDocument();
  });
});
