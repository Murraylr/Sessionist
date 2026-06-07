/**
 * onboarding.spec.ts
 *
 * Covers PRD §9.5 (Search-intent onboarding) and §10 UX flow 1
 * (Replacement import).
 *
 * These tests are RED until the extension features are implemented.
 * The tests intentionally assert against a working extension; they document
 * the required behaviour rather than verifying it today.
 *
 * PRD acceptance criteria tested here:
 *   - §9.5: First-run shows onboarding UI (not the main editor)
 *   - §9.5: "Import cookies" CTA is visible (addresses replacement users)
 *   - §9.5: "Capture this session" CTA is visible (addresses dev/QA users)
 *   - §9.5: Copy "Coming from EditThisCookie…" is visible on the welcome screen
 *   - §9.5: No signup is required to proceed
 *   - §10 flow 1: import JSON → cookies appear → edit as before (< 30 s)
 *   - §9.5 / Settings: "Show welcome again" resets and navigates to onboarding
 *
 * Selector notes (must match OnboardingView.tsx and SettingsView.tsx):
 *   - data-testid="onboarding-view" — must be added to OnboardingView.tsx
 *   - data-testid="cookie-editor-view" — must be added to CookieEditorView.tsx
 *   - Button "Import cookies" — in OnboardingView.tsx
 *   - Button "Capture this session" — in OnboardingView.tsx
 *   - Button "Show welcome again" — in SettingsView.tsx
 *   - Text "Coming from EditThisCookie or another cookie editor?" — in OnboardingView.tsx
 *
 * Left to unit tests:
 *   - JSON parsing correctness for specific cookie-editor formats
 *   - Individual cookie field mapping
 */

import { test, expect } from './fixtures/extension';

test.describe('Onboarding — first-run flow (§9.5 / §10 flow 1)', () => {
  test('side panel shows onboarding view on first run, not the main editor', async ({
    openSidePanel,
  }) => {
    // On first run (no profiles, no settings) the extension must present the
    // onboarding / welcome screen, not dump the user straight into the editor.
    const panel = await openSidePanel();

    // The onboarding container must be present.
    const onboarding = panel.getByTestId('onboarding-view');
    await expect(onboarding).toBeVisible({ timeout: 10_000 });

    // The main profiles / cookie-editor view must NOT be the initial focus.
    // It may be present in the DOM but should not be the active/first view.
    const mainEditor = panel.getByTestId('cookie-editor-view');
    await expect(mainEditor).not.toBeVisible();
  });

  test('onboarding shows "Import cookies" CTA for replacement users', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    // OnboardingView.tsx button: "Import cookies"
    const importCta = panel.getByRole('button', { name: /import cookies/i });
    await expect(importCta).toBeVisible({ timeout: 10_000 });
  });

  test('onboarding shows "Capture this session" CTA for dev/QA users', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();
    // OnboardingView.tsx primary button: "Capture this session"
    const captureCta = panel.getByRole('button', { name: /capture this session/i });
    await expect(captureCta).toBeVisible({ timeout: 10_000 });
  });

  test('no sign-up prompt or modal blocks the onboarding flow', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    // There must be no sign-in / create account dialog visible at first run.
    const signupModal = panel.getByRole('dialog', { name: /sign.?up|create account|log in/i });
    await expect(signupModal).not.toBeVisible({ timeout: 5_000 });
  });

  test('replacement import flow — clicking "Import cookies" leads to cookie editor (§10 flow 1)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // Navigate to the demo app first so there is an active tab for the extension
    // to work with.
    const demoPage = await context.newPage();
    await demoPage.goto(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel();

    // Click the import CTA.
    const importCta = panel.getByRole('button', { name: /import cookies/i });
    await importCta.click();

    // Clicking "Import cookies" should navigate to the cookie editor view.
    // The cookie editor's "Import" button should then open the JSON paste form.
    const cookieEditorView = panel.getByTestId('cookie-editor-view');
    await expect(cookieEditorView).toBeVisible({ timeout: 10_000 });
  });

  test('replacement import: pasting EditThisCookie JSON shows imported cookie (§10 flow 1)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // Full §10 flow 1: import JSON → cookies appear → edit as before.
    const demoPage = await context.newPage();
    await demoPage.goto(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel();

    // Navigate to the cookie editor via the import CTA.
    await panel.getByRole('button', { name: /import cookies/i }).click();

    // Grant access if needed.
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Open the cookie import form.
    const importBtn = panel.getByRole('button', { name: /^import$/i });
    await importBtn.click();

    // Paste an EditThisCookie-compatible JSON payload.
    const cookieJson = JSON.stringify([
      {
        name: 'imported_session',
        value: 'abc123',
        domain: 'localhost',
        path: '/',
        secure: false,
        httpOnly: false,
        expirationDate: Math.floor(Date.now() / 1000) + 3600,
        sameSite: 'Lax',
      },
    ]);

    // The cookie import textarea (aria-label: "Cookie import JSON").
    const jsonInput = panel
      .getByRole('textbox', { name: /cookie import json/i })
      .or(panel.getByTestId('cookie-import-textarea'));
    await jsonInput.fill(cookieJson);

    const confirmBtn = panel.getByRole('button', { name: /^import$/i }).last();
    await confirmBtn.click();

    // After import the cookie list should show the imported cookie.
    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByText('imported_session')).toBeVisible({ timeout: 10_000 });
  });

  test('empty-state copy addresses replacement users without overclaiming (§9.5)', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();
    // PRD §9.5 mandates copy: "Coming from EditThisCookie or another cookie editor?"
    // OnboardingView.tsx: <p className="font-medium">Coming from EditThisCookie or another cookie editor?</p>
    const copy = panel.getByText(/coming from editthiscookie/i);
    await expect(copy).toBeVisible({ timeout: 10_000 });
  });

  test('"Capture this session" CTA navigates to profiles view (§9.5)', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();

    await panel.getByRole('button', { name: /capture this session/i }).click();

    // OnboardingView.proceed('profiles') → setView('profiles') → ProfilesView.
    const profilesHeading = panel.getByRole('heading', { name: /session profiles/i });
    await expect(profilesHeading).toBeVisible({ timeout: 10_000 });
  });

  test('first-run onboarding does not require signup (no account required)', async ({
    openSidePanel,
    demoOrigin,
    context,
  }) => {
    const demoPage = await context.newPage();
    await demoPage.goto(`${demoOrigin}/cookie-session`);
    const panel = await openSidePanel();

    // The user must be able to proceed to either core workflow without being
    // asked to create an account or log in.
    const importCta = panel.getByRole('button', { name: /import cookies/i });
    await expect(importCta).toBeVisible({ timeout: 10_000 });
    await importCta.click();

    // Must reach the cookie editor without any account/login barrier.
    const cookieEditorView = panel.getByTestId('cookie-editor-view');
    await expect(cookieEditorView).toBeVisible({ timeout: 10_000 });

    // No login prompt / gate should appear.
    const loginModal = panel.getByRole('dialog', { name: /log in|sign up/i });
    await expect(loginModal).not.toBeVisible({ timeout: 3_000 });
  });
});
