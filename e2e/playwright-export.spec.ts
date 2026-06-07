/**
 * playwright-export.spec.ts
 *
 * Covers PRD §9.3 (Playwright export — MVP) and §13.7 (Playwright export
 * implementation), specifically the §13.7 acceptance criterion:
 *
 *   "E2E tests should verify that generated state authenticates against a
 *    controlled demo app."
 *
 * And §9.3 acceptance:
 *
 *   "A generated Playwright storageState file can be used by a Playwright test
 *    fixture to authenticate against the same app without manually re-running
 *    the login flow, assuming that app's auth state is represented by supported
 *    exported stores."
 *
 * CAPSTONE TEST: playwright-export.spec.ts is the §13.7 storageState round-
 * trip test. It:
 *   1. Logs into the demo app and captures a profile.
 *   2. Exports the profile as storageState JSON via the extension UI.
 *   3. Writes the JSON to a temp file.
 *   4. Opens a brand-new Playwright context using storageState: <path>.
 *   5. Navigates to the demo app and asserts it shows "logged in" WITHOUT any
 *      login interaction — the storageState alone provides authentication.
 *
 * These tests are RED until the extension features are implemented.
 *
 * Selector notes (must match ExportView.tsx):
 *   - Navigate to the Export tab via the nav button "Export".
 *   - Select profile via the <select> with label "Profile".
 *   - Trigger export via button "Playwright storageState".
 *   - Output appears in <textarea aria-label="Export output">.
 *   - data-testid="export-view" and data-testid="storage-state-json" must be
 *     added to ExportView.tsx for the testid-based assertions.
 *   - Copy button: "Copy". Download button: "Download".
 *
 * Left to unit tests:
 *   - playwrightExport.ts field mapping / validation
 *   - Cookie-to-Playwright-cookie-shape conversion
 *   - localStorage origins array construction
 */

import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { test, expect, DEMO_ORIGIN } from './fixtures/extension';
import { chromium } from '@playwright/test';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Capture a profile from the cookie-session demo app (already logged in).
 * Navigates to the Profiles view and captures.
 */
async function captureProfile(panel: import('@playwright/test').Page, name: string): Promise<void> {
  // Navigate to the Profiles tab.
  await panel.getByRole('button', { name: /^profiles$/i }).click();

  await panel.getByRole('button', { name: /capture current|capture session/i }).click();

  const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
  if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await grantBtn.click();
  }

  await panel.getByRole('textbox', { name: /profile name/i }).fill(name);
  await panel.getByRole('button', { name: /save/i }).click();
  await expect(panel.getByText(name)).toBeVisible({ timeout: 10_000 });
}

/**
 * Navigate to the Export view, select a profile by name, click "Playwright storageState",
 * and return the JSON text from the export output textarea.
 */
async function exportProfileAsStorageState(
  panel: import('@playwright/test').Page,
  profileName: string,
): Promise<string> {
  // Navigate to the Export tab.
  await panel.getByRole('button', { name: /^export$/i }).click();

  // The ExportView shows a profile selector dropdown.
  const profileSelect = panel.getByLabel(/profile/i);
  await expect(profileSelect).toBeVisible({ timeout: 10_000 });
  await profileSelect.selectOption({ label: profileName });

  // Click the Playwright export button (free tier — no Pro badge on this one).
  await panel.getByRole('button', { name: /playwright storageState/i }).click();

  // Output appears in the export textarea.
  const outputArea = panel
    .getByRole('textbox', { name: /export output/i })
    .or(panel.getByTestId('storage-state-json'));
  await expect(outputArea).toBeVisible({ timeout: 10_000 });

  // Wait for the output to be non-empty (the export call is async).
  await expect(outputArea).not.toHaveValue('', { timeout: 10_000 });

  const text = await outputArea.inputValue().catch(() => outputArea.textContent());
  if (!text) throw new Error('storageState export output is empty');
  return (text ?? '').trim();
}

/** Write JSON to a temp file and return the path. */
async function writeTempJson(json: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sessionist-e2e-'));
  const filePath = path.join(dir, 'storageState.json');
  await fs.writeFile(filePath, json, 'utf8');
  return filePath;
}

// ---------------------------------------------------------------------------
// Export UI tests (§9.3)
// ---------------------------------------------------------------------------

test.describe('Playwright storageState export — UI (§9.3)', () => {
  test('Export view is reachable via the nav and shows a profile selector', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-export-ui');

    // Navigate to Export tab.
    await panel.getByRole('button', { name: /^export$/i }).click();

    // The Export view heading must be visible.
    await expect(panel.getByRole('heading', { name: /export/i })).toBeVisible({ timeout: 10_000 });

    // The profile selector must be present.
    await expect(panel.getByLabel(/profile/i)).toBeVisible();
  });

  test('storageState JSON contains a "cookies" array', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-json');

    const jsonText = await exportProfileAsStorageState(panel, 'Alice-json');
    const parsed = JSON.parse(jsonText);

    // Playwright storageState shape: { cookies: [...], origins: [...] }
    expect(Array.isArray(parsed.cookies)).toBe(true);
    expect(Array.isArray(parsed.origins)).toBe(true);
  });

  test('exported cookie includes required Playwright fields (name, value, domain, path)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-fields');

    const jsonText = await exportProfileAsStorageState(panel, 'Alice-fields');
    const parsed = JSON.parse(jsonText);
    const cookies: Array<Record<string, unknown>> = parsed?.cookies ?? [];

    expect(cookies.length).toBeGreaterThan(0);

    const sessionCookie = cookies.find((c) => c['name'] === 'sess_user');
    expect(sessionCookie).toBeDefined();

    // Playwright's required cookie fields:
    expect(typeof sessionCookie!['name']).toBe('string');
    expect(typeof sessionCookie!['value']).toBe('string');
    expect(typeof sessionCookie!['domain']).toBe('string');
    expect(typeof sessionCookie!['path']).toBe('string');
    expect(typeof sessionCookie!['secure']).toBe('boolean');
    expect(typeof sessionCookie!['httpOnly']).toBe('boolean');
  });

  test('localStorage-token profile exports origins with localStorage entries', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/localstorage-spa`);
    await page.getByRole('button', { name: /log in as carol/i }).click();
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Carol-LS-export');

    const jsonText = await exportProfileAsStorageState(panel, 'Carol-LS-export');
    const parsed = JSON.parse(jsonText);

    // Origins array must contain an entry for localhost with localStorage.
    const origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }> =
      parsed?.origins ?? [];
    const localOrigin = origins.find((o) => o.origin.includes('localhost'));
    expect(localOrigin).toBeDefined();
    expect(Array.isArray(localOrigin?.localStorage)).toBe(true);
    const lsToken = localOrigin?.localStorage.find((e) => e.name === 'sessionist_ls_token');
    expect(lsToken).toBeDefined();
  });

  test('copy-to-clipboard button is present in export view', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-copy');

    await exportProfileAsStorageState(panel, 'Alice-copy');

    // The "Copy" button must be present and enabled (output is non-empty).
    const copyBtn = panel.getByRole('button', { name: /^copy$/i });
    await expect(copyBtn).toBeVisible({ timeout: 10_000 });
    await expect(copyBtn).toBeEnabled();
  });

  test('download button is present in export view', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-download');

    await exportProfileAsStorageState(panel, 'Alice-download');

    // The "Download" button must be present.
    const downloadBtn = panel.getByRole('button', { name: /^download$/i });
    await expect(downloadBtn).toBeVisible({ timeout: 10_000 });
    await expect(downloadBtn).toBeEnabled();
  });

  test('redaction / secrets warning is shown in the export view', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // PRD §9.3: "Include basic redaction/preview warnings so users do not
    // accidentally share secrets."
    // ExportView.tsx: "⚠ Exports contain real session secrets. Don't paste them where others can read them."
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-warning');

    await panel.getByRole('button', { name: /^export$/i }).click();

    // The secrets warning must be visible.
    const warning = panel.getByText(/session secret|real session|don.*t paste/i);
    await expect(warning).toBeVisible({ timeout: 10_000 });
  });

  test('export view empty state when no profiles exist', async ({ openSidePanel }) => {
    // ExportView.tsx renders an empty state when profiles.length === 0.
    const panel = await openSidePanel();

    // Navigate straight to Export without capturing any profiles.
    await panel.getByRole('button', { name: /^export$/i }).click();

    // Must show guidance copy, not a broken UI.
    const emptyState = panel.getByText(/capture a profile first/i);
    await expect(emptyState).toBeVisible({ timeout: 10_000 });
  });

  test('IndexedDB-auth profile export shows disclaimer that it cannot authenticate fresh context', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // §9.3 positioning: "MVP export works for apps whose reusable auth state is
    // represented by cookies and/or localStorage." IndexedDB is excluded and
    // must be disclosed in the export UI.
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/indexeddb-token`);
    await page.getByRole('button', { name: /log in as eve/i }).click();
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Eve-IDB-export');

    // Navigate to the Export view and export.
    const jsonText = await exportProfileAsStorageState(panel, 'Eve-IDB-export');
    const parsed = JSON.parse(jsonText);

    // The export view / output must communicate the IndexedDB limitation.
    // Either: the output JSON itself carries a metadata field, OR
    // a visible disclaimer is rendered in the export view.
    const disclaimer = panel.getByText(/IndexedDB.*not (captured|exported|included)/i);
    if (await disclaimer.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await expect(disclaimer).toBeVisible();
    } else {
      // Alternative: the exported JSON metadata describes the limitation.
      // This keeps the test passing if the implementation chooses inline metadata.
      const jsonStr = JSON.stringify(parsed).toLowerCase();
      expect(jsonStr).toMatch(/indexeddb|not captured|not exported/);
    }
  });
});

// ---------------------------------------------------------------------------
// §13.7 CAPSTONE: storageState round-trip — authenticate a fresh context
// ---------------------------------------------------------------------------

test.describe('§13.7 storageState round-trip (capstone)', () => {
  test('exported storageState authenticates demo app in a fresh Playwright context (cookie variant)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    /**
     * Step 1 — Log in and capture profile "Alice-roundtrip".
     */
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);
    await expect(page.getByTestId('username')).toHaveText('alice');

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-roundtrip');

    /**
     * Step 2 — Export storageState JSON from the extension UI.
     */
    const jsonText = await exportProfileAsStorageState(panel, 'Alice-roundtrip');

    /**
     * Step 3 — Write storageState to a temp file.
     */
    const storageStatePath = await writeTempJson(jsonText);

    /**
     * Step 4 — Open a BRAND-NEW browser context (no extension, no session)
     * using storageState: <path>. This context simulates what a Playwright
     * test fixture would do when consuming the exported file.
     *
     * This is a plain chromium launch — no extension args — because we are
     * testing the storageState file, not the extension.
     */
    const freshBrowser = await chromium.launch({ headless: true });
    const freshContext = await freshBrowser.newContext({
      storageState: storageStatePath,
      baseURL: demoOrigin,
    });
    const freshPage = await freshContext.newPage();

    try {
      /**
       * Step 5 — Navigate to the demo app WITHOUT logging in.
       * The storageState cookies must provide authentication on their own.
       */
      await freshPage.goto(`${demoOrigin}/cookie-session`);

      // §13.7 acceptance: logged in without re-login.
      await expect(freshPage.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
        timeout: 15_000,
      });
      await expect(freshPage.getByTestId('username')).toHaveText('alice', { timeout: 10_000 });
    } finally {
      await freshContext.close();
      await freshBrowser.close();
      // Clean up temp file.
      await fs.unlink(storageStatePath).catch(() => undefined);
    }
  });

  test('exported storageState authenticates demo app in a fresh Playwright context (localStorage variant — carol)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/localstorage-spa`);
    await page.getByRole('button', { name: /log in as carol/i }).click();
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Carol-roundtrip');

    const jsonText = await exportProfileAsStorageState(panel, 'Carol-roundtrip');
    const storageStatePath = await writeTempJson(jsonText);

    const freshBrowser = await chromium.launch({ headless: true });
    const freshContext = await freshBrowser.newContext({
      storageState: storageStatePath,
      baseURL: demoOrigin,
    });
    const freshPage = await freshContext.newPage();

    try {
      await freshPage.goto(`${demoOrigin}/localstorage-spa`);
      // The SPA reads localStorage on load and shows the user.
      await expect(freshPage.getByTestId('username')).toHaveText('carol', { timeout: 15_000 });
      await expect(freshPage.getByTestId('auth-status')).not.toHaveClass(/logged-out/);
    } finally {
      await freshContext.close();
      await freshBrowser.close();
      await fs.unlink(storageStatePath).catch(() => undefined);
    }
  });

  test('exported storageState for multi-domain SSO authenticates fresh context (SSO variant)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // §13.7 — SSO variant: both sso_app_user and sso_auth_token cookies
    // must be present in the storageState so the fresh context is authenticated.
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=multi-domain-sso&user=alice-sso`);
    await page.waitForURL(`${demoOrigin}/multi-domain-sso`);
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-SSO-roundtrip');

    const jsonText = await exportProfileAsStorageState(panel, 'Alice-SSO-roundtrip');
    const storageStatePath = await writeTempJson(jsonText);

    const freshBrowser = await chromium.launch({ headless: true });
    const freshContext = await freshBrowser.newContext({
      storageState: storageStatePath,
      baseURL: demoOrigin,
    });
    const freshPage = await freshContext.newPage();

    try {
      await freshPage.goto(`${demoOrigin}/multi-domain-sso`);
      // Both cookies must be present for the SSO app to show logged in.
      await expect(freshPage.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
        timeout: 15_000,
      });
      await expect(freshPage.getByTestId('username')).toHaveText('alice-sso', { timeout: 10_000 });
    } finally {
      await freshContext.close();
      await freshBrowser.close();
      await fs.unlink(storageStatePath).catch(() => undefined);
    }
  });

  test('storageState exported JSON is valid JSON parseable as Playwright storageState', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // Validates the structural shape without a full round-trip browser launch.
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-shape');

    const jsonText = await exportProfileAsStorageState(panel, 'Alice-shape');

    // Must be valid JSON.
    const parsed = JSON.parse(jsonText);

    // Must conform to Playwright storageState shape.
    expect(typeof parsed).toBe('object');
    expect(Array.isArray(parsed.cookies)).toBe(true);
    expect(Array.isArray(parsed.origins)).toBe(true);

    // Each cookie must have the minimum required Playwright fields.
    for (const cookie of parsed.cookies as Array<Record<string, unknown>>) {
      expect(typeof cookie['name']).toBe('string');
      expect(typeof cookie['value']).toBe('string');
      expect(typeof cookie['domain']).toBe('string');
      expect(typeof cookie['path']).toBe('string');
    }

    // Each origin entry must have at least an origin URL and a localStorage array.
    for (const origin of parsed.origins as Array<Record<string, unknown>>) {
      expect(typeof origin['origin']).toBe('string');
      expect(Array.isArray(origin['localStorage'])).toBe(true);
    }
  });
});
