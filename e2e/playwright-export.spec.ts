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

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

/** Extract the storageState JSON text from the export view. */
async function getStorageStateJson(panel: import('@playwright/test').Page): Promise<string> {
  const exportView = panel.getByTestId('export-view');
  await expect(exportView).toBeVisible({ timeout: 10_000 });

  // The JSON may be shown in a <pre>/<textarea> with data-testid="storage-state-json".
  const jsonEl = exportView.getByTestId('storage-state-json');
  await expect(jsonEl).toBeVisible();
  const text = await jsonEl.textContent();
  if (!text) throw new Error('storageState JSON element is empty');
  return text.trim();
}

/** Write JSON to a temp file and return the path. */
async function writeTempJson(json: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sessionist-e2e-'));
  const filePath = path.join(dir, 'storageState.json');
  await fs.writeFile(filePath, json, 'utf8');
  return filePath;
}

// ────────────────────────────────────────────────────────────────────────────
// Export UI tests
// ────────────────────────────────────────────────────────────────────────────

test.describe('Playwright storageState export — UI (§9.3)', () => {
  test('Export view is reachable from a saved profile', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);

    // Capture profile.
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice-export');
    await panel.getByRole('button', { name: /save|confirm/i }).click();
    await expect(panel.getByText('Alice-export')).toBeVisible({ timeout: 10_000 });

    // Open export for the profile.
    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-export' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const exportView = panel.getByTestId('export-view');
    await expect(exportView).toBeVisible({ timeout: 10_000 });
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice-json');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-json' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const jsonText = await getStorageStateJson(panel);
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice-fields');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-fields' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const jsonText = await getStorageStateJson(panel);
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Carol-LS-export');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Carol-LS-export' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const jsonText = await getStorageStateJson(panel);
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice-copy');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-copy' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const copyBtn = panel.getByRole('button', { name: /copy/i });
    await expect(copyBtn).toBeVisible({ timeout: 10_000 });
  });
});

// ────────────────────────────────────────────────────────────────────────────
// §13.7 CAPSTONE: storageState round-trip — authenticate a fresh context
// ────────────────────────────────────────────────────────────────────────────

test.describe('§13.7 storageState round-trip (capstone)', () => {
  test('exported storageState authenticates demo app in a fresh Playwright context', async ({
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice-roundtrip');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    /**
     * Step 2 — Export storageState JSON from the extension UI.
     */
    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-roundtrip' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const jsonText = await getStorageStateJson(panel);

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

  test('storageState round-trip works for localStorage-SPA (carol)', async ({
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Carol-roundtrip');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Carol-roundtrip' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const jsonText = await getStorageStateJson(panel);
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

  test('IndexedDB-auth profile export shows clear disclaimer that it cannot authenticate fresh context', async ({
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
    await panel.getByRole('button', { name: /capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Eve-IDB-roundtrip');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Eve-IDB-roundtrip' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    // The export view must show a disclaimer about IndexedDB.
    const exportView = panel.getByTestId('export-view');
    await expect(exportView).toBeVisible({ timeout: 10_000 });

    const disclaimer = exportView.getByText(/IndexedDB.*not (captured|exported|included)/i);
    await expect(disclaimer).toBeVisible();
  });
});
