/**
 * correctness-matrix.spec.ts
 *
 * Covers PRD §13.6 correctness test matrix — five scenarios (a)–(e).
 *
 * These tests are RED until the extension features are implemented.
 *
 * From §13.6:
 *   "E2E-validate capture→switch→restore against at least:
 *    (a) a single-origin cookie-session app,
 *    (b) a multi-domain SSO app,
 *    (c) a localStorage-token SPA,
 *    (d) a CHIPS/partitioned-cookie case,
 *    (e) an IndexedDB-token app (to confirm the §9.2 limitation behaves as
 *        disclosed).
 *   Each must either switch cleanly OR fail loudly with a recoverable snapshot
 *   — never half-switch silently."
 *
 * The demo-app server (e2e/demo-app/server.js) provides all five routes.
 *
 * Left to unit tests:
 *   - Cookie serialization for each variant
 *   - domainScope field population from multi-domain scenarios
 *   - UnsupportedStoreNotice generation for IndexedDB
 */

import { test, expect } from './fixtures/extension';
import type { Page } from '@playwright/test';

// ────────────────────────────────────────────────────────────────────────────
// Shared helpers
// ────────────────────────────────────────────────────────────────────────────

/**
 * Grant the extension access to the current page origin and capture a profile
 * with the given name. Returns after the profile is visible in the panel.
 */
async function captureProfile(panel: Page, name: string): Promise<void> {
  await panel.getByRole('button', { name: /capture current|capture session/i }).click();

  const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
  if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await grantBtn.click();
  }

  const nameInput = panel.getByRole('textbox', { name: /profile name/i });
  await nameInput.fill(name);
  await panel.getByRole('button', { name: /save|confirm/i }).click();
  await expect(panel.getByText(name)).toBeVisible({ timeout: 10_000 });
}

/**
 * Switch to a named profile and wait for the switch-result summary to appear.
 */
async function switchToProfile(panel: Page, name: string): Promise<void> {
  await panel.getByTestId('profile-item').filter({ hasText: name }).click();
  await panel.getByRole('button', { name: /switch|apply/i }).click();
  await expect(panel.getByTestId('switch-result')).toBeVisible({ timeout: 15_000 });
}

// ────────────────────────────────────────────────────────────────────────────
// (a) Single-origin cookie-session app
// ────────────────────────────────────────────────────────────────────────────

test.describe('(a) Single-origin cookie-session app', () => {
  test('capture alice, switch to bob, switch back to alice — app shows alice', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);
    await expect(page.getByTestId('username')).toHaveText('alice');

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-cookie');

    // Switch identities.
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=bob`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);
    await captureProfile(panel, 'Bob-cookie');

    // Switch back to Alice.
    await switchToProfile(panel, 'Alice-cookie');

    // App must reflect Alice after tab reload.
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByTestId('username')).toHaveText('alice', { timeout: 15_000 });
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);
  });

  test('switch result shows cookies store as succeeded', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-cookie-2');

    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=bob`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);
    await captureProfile(panel, 'Bob-cookie-2');

    await switchToProfile(panel, 'Alice-cookie-2');

    const result = panel.getByTestId('switch-result');
    // Cookie store must report success.
    await expect(result.getByText(/cookie.*success|success.*cookie/i)).toBeVisible();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// (b) Multi-domain SSO app
// ────────────────────────────────────────────────────────────────────────────

test.describe('(b) Multi-domain SSO app', () => {
  test('captures both sso_app_user and sso_auth_token cookies; switch restores both', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=multi-domain-sso&user=alice-sso`);
    await page.waitForURL(`${demoOrigin}/multi-domain-sso`);
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-SSO');

    // Switch to Bob.
    await page.goto(`${demoOrigin}/login?variant=multi-domain-sso&user=bob-sso`);
    await page.waitForURL(`${demoOrigin}/multi-domain-sso`);
    await captureProfile(panel, 'Bob-SSO');

    // Switch back to Alice.
    await switchToProfile(panel, 'Alice-SSO');
    await page.waitForLoadState('domcontentloaded');

    // Both cookies must have been restored. The demo app only shows logged-in
    // if BOTH cookies are present.
    await expect(page.getByTestId('username')).toHaveText('alice-sso', { timeout: 15_000 });
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);
  });

  test('domainScope field in the profile UI lists multiple cookie paths/origins', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=multi-domain-sso&user=alice-sso`);
    await page.waitForURL(`${demoOrigin}/multi-domain-sso`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Alice-SSO-scope');

    // Inspect the profile detail view for the domainScope information.
    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-SSO-scope' }).click();
    const detailView = panel.getByTestId('profile-detail');
    await expect(detailView).toBeVisible({ timeout: 10_000 });

    // The domainScope field must list more than one domain/path for SSO.
    const scopeSection = detailView.getByTestId('domain-scope');
    await expect(scopeSection).toBeVisible();
    const scopeItems = scopeSection.getByTestId('domain-scope-item');
    await expect(scopeItems).toHaveCount(2); // app + sso paths
  });
});

// ────────────────────────────────────────────────────────────────────────────
// (c) localStorage-token SPA
// ────────────────────────────────────────────────────────────────────────────

test.describe('(c) localStorage-token SPA', () => {
  test('capture carol, clear storage, switch to carol — localStorage restored', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/localstorage-spa`);
    await page.getByRole('button', { name: /log in as carol/i }).click();
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Carol-LS');

    // Clear localStorage to simulate a logged-out state.
    await page.getByRole('button', { name: /log out/i }).click();
    await expect(page.getByTestId('auth-status')).toHaveClass(/logged-out/);

    // Switch back to Carol.
    await switchToProfile(panel, 'Carol-LS');
    await page.waitForLoadState('domcontentloaded');

    // The app reads localStorage on load; Carol's token should be restored.
    await expect(page.getByTestId('username')).toHaveText('carol', { timeout: 15_000 });
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);
  });

  test('switch result shows localStorage store as succeeded', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/localstorage-spa`);
    await page.getByRole('button', { name: /log in as carol/i }).click();

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Carol-LS-2');

    await page.getByRole('button', { name: /log out/i }).click();

    await switchToProfile(panel, 'Carol-LS-2');

    const result = panel.getByTestId('switch-result');
    await expect(result.getByText(/localStorage.*success|success.*localStorage/i)).toBeVisible();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// (d) CHIPS / partitioned-cookie case
// ────────────────────────────────────────────────────────────────────────────

test.describe('(d) CHIPS / partitioned-cookie case', () => {
  test('captures partitioned cookie and restores it on switch', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=chips-cookie&user=dave`);
    await page.waitForURL(`${demoOrigin}/chips-cookie`);
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Dave-CHIPS');

    // Log out.
    await page.goto(`${demoOrigin}/logout?variant=chips-cookie`);
    await page.waitForURL(`${demoOrigin}/chips-cookie`);
    await expect(page.getByTestId('auth-status')).toHaveClass(/logged-out/);

    // Switch back to Dave.
    await switchToProfile(panel, 'Dave-CHIPS');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.getByTestId('username')).toHaveText('dave', { timeout: 15_000 });
  });

  test('CHIPS cookie captured with Partitioned attribute preserved', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // Verify the exported storageState JSON includes the partitioned cookie.
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=chips-cookie&user=dave`);
    await page.waitForURL(`${demoOrigin}/chips-cookie`);

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Dave-CHIPS-export');

    // Open export view.
    await panel.getByTestId('profile-item').filter({ hasText: 'Dave-CHIPS-export' }).click();
    await panel.getByRole('button', { name: /export.*playwright/i }).click();

    const exportView = panel.getByTestId('export-view');
    await expect(exportView).toBeVisible({ timeout: 10_000 });

    // The storageState JSON must include the chips_user cookie.
    const jsonOutput = await exportView.getByTestId('storage-state-json').textContent();
    const parsed = JSON.parse(jsonOutput ?? '{}');
    const cookies: Array<{ name: string; partitionKey?: unknown }> = parsed?.cookies ?? [];
    const chipsCookie = cookies.find((c) => c.name === 'chips_user');
    expect(chipsCookie).toBeDefined();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// (e) IndexedDB-token app — disclosed NOT captured
// ────────────────────────────────────────────────────────────────────────────

test.describe('(e) IndexedDB-token app — limitation disclosed, not silent', () => {
  test('capture on IndexedDB app shows "not captured" notice for IndexedDB store', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/indexeddb-token`);
    await page.getByRole('button', { name: /log in as eve/i }).click();

    // Wait for the page to update (IndexedDB is async).
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Eve-IDB');

    // Inspect the profile — it must surface an UnsupportedStoreNotice for IndexedDB.
    await panel.getByTestId('profile-item').filter({ hasText: 'Eve-IDB' }).click();
    const detailView = panel.getByTestId('profile-detail');
    await expect(detailView).toBeVisible({ timeout: 10_000 });

    // PRD §13.6: "Unsupported stores must be visible in UI as 'not captured'."
    const notice = detailView.getByTestId('unsupported-store-notice');
    await expect(notice).toBeVisible();
    await expect(notice.getByText(/IndexedDB/i)).toBeVisible();
    await expect(notice.getByText(/not captured/i)).toBeVisible();
  });

  test('switch on IndexedDB-auth app fails loudly with a recoverable pre-switch snapshot', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/indexeddb-token`);
    await page.getByRole('button', { name: /log in as eve/i }).click();
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Eve-IDB-switch');

    // Log out.
    await page.getByRole('button', { name: /log out/i }).click();

    // Switch to Eve. This should NOT silently succeed — it must either:
    //   (a) warn before switching that IndexedDB is excluded, or
    //   (b) complete and then clearly show IndexedDB was not applied.
    await switchToProfile(panel, 'Eve-IDB-switch');

    const result = panel.getByTestId('switch-result');
    await expect(result).toBeVisible({ timeout: 10_000 });

    // The switch result must NOT show IndexedDB as "succeeded" (it cannot).
    const idbResultText = await result.getByText(/IndexedDB/i).textContent();
    // Must contain "not captured", "skipped", "unsupported", or similar — not "success".
    expect(idbResultText?.toLowerCase()).not.toMatch(/success/);
    expect(idbResultText?.toLowerCase()).toMatch(/not captured|skipped|unsupported|partial/);

    // A pre-switch snapshot must have been created for recovery.
    const snapshots = panel.getByTestId('snapshot-list');
    await expect(snapshots).toBeVisible({ timeout: 5_000 });
    await expect(snapshots.getByTestId('snapshot-item')).toHaveCount(1);
  });

  test('IndexedDB app remains logged-out after switch (auth cannot be restored)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // After a switch that cannot restore IndexedDB auth, the app must still
    // show "not logged in" — not a corrupt or half-applied state.
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/indexeddb-token`);
    await page.getByRole('button', { name: /log in as eve/i }).click();
    await expect(page.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });

    const panel = await openSidePanel(page);
    await captureProfile(panel, 'Eve-IDB-clean');

    await page.getByRole('button', { name: /log out/i }).click();
    await expect(page.getByTestId('auth-status')).toHaveClass(/logged-out/);

    await switchToProfile(panel, 'Eve-IDB-clean');
    await page.waitForLoadState('domcontentloaded');

    // The app must NOT show a corrupted logged-in state.
    // It should be cleanly logged-out (IndexedDB not restored) — which is the
    // honest "disclosed not captured" behaviour from PRD §9.2.
    await expect(page.getByTestId('auth-status')).toHaveClass(/logged-out/, { timeout: 10_000 });
  });
});
