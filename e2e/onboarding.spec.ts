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
 *   - §9.5: "Import from cookie editor" CTA is visible
 *   - §9.5: "Export current login to Playwright" CTA is visible
 *   - §9.5: No signup is required to proceed
 *   - §10 flow 1: import JSON → cookies appear → edit as before (< 30 s)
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

  test('onboarding shows "Import from cookie editor" CTA', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    const importCta = panel.getByRole('button', { name: /import from cookie editor/i });
    await expect(importCta).toBeVisible({ timeout: 10_000 });
  });

  test('onboarding shows "Export current login to Playwright" CTA', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    const exportCta = panel.getByRole('button', { name: /export.*playwright/i });
    await expect(exportCta).toBeVisible({ timeout: 10_000 });
  });

  test('no sign-up prompt or modal blocks the onboarding flow', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    // There must be no sign-in / create account dialog visible at first run.
    const signupModal = panel.getByRole('dialog', { name: /sign.?up|create account|log in/i });
    await expect(signupModal).not.toBeVisible({ timeout: 5_000 });
  });

  test('replacement import flow — JSON import populates cookie list (§10 flow 1)', async ({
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
    const importCta = panel.getByRole('button', { name: /import from cookie editor/i });
    await importCta.click();

    // A file chooser or text-area should appear for pasting / uploading JSON.
    // We simulate pasting an EditThisCookie-compatible JSON payload.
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

    // Try locating a textarea for JSON paste; file-picker path is also valid.
    const jsonInput = panel.getByRole('textbox', { name: /paste|json/i });
    await jsonInput.fill(cookieJson);

    const confirmBtn = panel.getByRole('button', { name: /import|confirm/i });
    await confirmBtn.click();

    // After import the cookie list should show the imported cookie.
    const cookieRow = panel.getByText('imported_session');
    await expect(cookieRow).toBeVisible({ timeout: 10_000 });
  });

  test('empty-state copy addresses replacement users without overclaiming (§9.5)', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();
    // PRD mandates copy like "Coming from EditThisCookie or another cookie editor?"
    const copy = panel.getByText(/coming from editthiscookie/i);
    await expect(copy).toBeVisible({ timeout: 10_000 });
  });
});
