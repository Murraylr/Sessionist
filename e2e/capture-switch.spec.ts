/**
 * capture-switch.spec.ts
 *
 * Covers PRD §9.2 (Session profiles) and §10 UX flow 3 (Capture & switch).
 *
 * These tests are RED until the extension features are implemented.
 *
 * PRD acceptance criteria tested here:
 *   - §9.2: Capture identity A, log in as B, capture B, switch back to A
 *   - §9.2: After switch, the demo app reflects identity A (not B)
 *   - §9.2: A pre-switch snapshot was created before switch executed
 *   - §9.2: Per-store result (success/failure) is shown after switch
 *   - §9.2: Switch takes ≤ 2 clicks after setup
 *   - §9.2: Switching between identities never leaves state half-applied silently
 *
 * Left to unit tests:
 *   - profileService.capture() internals (cookie + localStorage collection)
 *   - profileService.switch() transaction sequence
 *   - Pre-switch snapshot creation logic
 *   - Per-store apply result generation
 */

import { test, expect } from './fixtures/extension';

test.describe('Capture & switch — identity A → B → A (§9.2 / §10 flow 3)', () => {
  /**
   * Helper: log in to the cookie-session demo app as the given user by
   * sending a POST to the demo server's /login endpoint.
   */
  async function loginAsCookieUser(
    page: import('@playwright/test').Page,
    demoOrigin: string,
    user: string,
  ) {
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=${encodeURIComponent(user)}`, {
      waitUntil: 'networkidle',
    });
    // The server redirects to /cookie-session after login.
    await page.waitForURL(`${demoOrigin}/cookie-session`);
  }

  test('full capture-A → capture-B → switch-to-A cycle reflects identity A in app', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const demoPage = await context.newPage();

    // ── Step 1: Log in as Alice, open extension, capture profile "Alice" ──
    await loginAsCookieUser(demoPage, demoOrigin, 'alice');
    await expect(demoPage.getByTestId('username')).toHaveText('alice');

    const panel = await openSidePanel(demoPage);

    // Grant site access if needed.
    const grantIfNeeded = async () => {
      const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
      if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await grantBtn.click();
      }
    };

    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    await grantIfNeeded();

    const profileNameInput = panel.getByRole('textbox', { name: /profile name/i });
    await profileNameInput.fill('Alice');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    const aliceEntry = panel.getByText('Alice');
    await expect(aliceEntry).toBeVisible({ timeout: 10_000 });

    // ── Step 2: Log in as Bob, capture profile "Bob" ──
    await loginAsCookieUser(demoPage, demoOrigin, 'bob');
    await expect(demoPage.getByTestId('username')).toHaveText('bob');

    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    await profileNameInput.fill('Bob');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await expect(panel.getByText('Bob')).toBeVisible({ timeout: 10_000 });

    // ── Step 3: Switch back to Alice (≤ 2 clicks after setup) ──
    const aliceProfile = panel.getByTestId('profile-item').filter({ hasText: 'Alice' });
    await aliceProfile.click(); // click 1: select

    const switchBtn = panel.getByRole('button', { name: /switch|apply/i });
    await switchBtn.click(); // click 2: confirm

    // ── Step 4: Assert demo app shows Alice ──
    await demoPage.waitForURL(`${demoOrigin}/cookie-session`);
    await expect(demoPage.getByTestId('username')).toHaveText('alice', { timeout: 15_000 });
    await expect(demoPage.getByTestId('auth-status')).not.toHaveClass(/logged-out/, {
      timeout: 10_000,
    });
  });

  test('a pre-switch snapshot is created before switch executes', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const demoPage = await context.newPage();

    await loginAsCookieUser(demoPage, demoOrigin, 'alice');
    const panel = await openSidePanel(demoPage);

    // Capture Alice.
    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    // Capture Bob.
    await loginAsCookieUser(demoPage, demoOrigin, 'bob');
    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Bob');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    // Switch to Alice.
    await panel.getByTestId('profile-item').filter({ hasText: 'Alice' }).click();
    await panel.getByRole('button', { name: /switch|apply/i }).click();

    // PRD §9.2 step 2: a pre-switch snapshot must be automatically created.
    const snapshotList = panel.getByTestId('snapshot-list');
    await expect(snapshotList).toBeVisible({ timeout: 10_000 });

    // At least one snapshot entry should exist (the auto-snapshot of Bob's state).
    const snapshotItems = snapshotList.getByTestId('snapshot-item');
    await expect(snapshotItems).toHaveCount(1, { timeout: 5_000 });
  });

  test('per-store switch results are shown after switch completes', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const demoPage = await context.newPage();
    await loginAsCookieUser(demoPage, demoOrigin, 'alice');
    const panel = await openSidePanel(demoPage);

    // Quick capture → switch cycle.
    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await loginAsCookieUser(demoPage, demoOrigin, 'bob');
    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Bob');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Alice' }).click();
    await panel.getByRole('button', { name: /switch|apply/i }).click();

    // PRD §9.2 step 6: surface success/failure per store.
    // We expect to see a result summary with at least a "cookies" row.
    const switchResult = panel.getByTestId('switch-result');
    await expect(switchResult).toBeVisible({ timeout: 10_000 });

    const cookieResult = switchResult.getByText(/cookie/i);
    await expect(cookieResult).toBeVisible();
  });

  test('switch never half-applies silently — result is shown for every store', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // This test validates the §13.6 invariant: each store must report success OR
    // failure explicitly. No store may silently succeed or silently fail.
    const demoPage = await context.newPage();

    // Use the localStorage SPA to ensure both cookies AND localStorage are in scope.
    await demoPage.goto(`${demoOrigin}/localstorage-spa`);
    await demoPage.getByRole('button', { name: /log in as carol/i }).click();

    const panel = await openSidePanel(demoPage);

    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    await panel.getByRole('textbox', { name: /profile name/i }).fill('Carol');
    await panel.getByRole('button', { name: /save|confirm/i }).click();

    // Log out, then switch back.
    await demoPage.getByRole('button', { name: /log out/i }).click();

    await panel.getByTestId('profile-item').filter({ hasText: 'Carol' }).click();
    await panel.getByRole('button', { name: /switch|apply/i }).click();

    // Every store present in the profile must have an explicit result entry.
    const switchResult = panel.getByTestId('switch-result');
    await expect(switchResult).toBeVisible({ timeout: 10_000 });

    // localStorage result must be shown (even if it says "not captured").
    const localStorageResult = switchResult.getByText(/localStorage|local storage/i);
    await expect(localStorageResult).toBeVisible();
  });

  test('recovery snapshot can be restored to undo a switch', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // PRD §9.2 step 2 + §8 principle 5: "Safety before cleverness. Snapshot
    // before destructive changes. Make recovery obvious."
    // After a switch, the pre-switch snapshot must be restorable.
    const demoPage = await context.newPage();

    await loginAsCookieUser(demoPage, demoOrigin, 'alice');
    await expect(demoPage.getByTestId('username')).toHaveText('alice');

    const panel = await openSidePanel(demoPage);

    // Grant if needed.
    const grantIfNeeded = async () => {
      const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
      if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await grantBtn.click();
      }
    };

    // Capture Alice.
    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    await grantIfNeeded();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Alice-recover');
    await panel.getByRole('button', { name: /save|confirm/i }).click();
    await expect(panel.getByText('Alice-recover')).toBeVisible({ timeout: 10_000 });

    // Log in as Bob, capture Bob.
    await loginAsCookieUser(demoPage, demoOrigin, 'bob');
    await expect(demoPage.getByTestId('username')).toHaveText('bob');

    await panel.getByRole('button', { name: /capture current|capture session/i }).click();
    await panel.getByRole('textbox', { name: /profile name/i }).fill('Bob-recover');
    await panel.getByRole('button', { name: /save|confirm/i }).click();
    await expect(panel.getByText('Bob-recover')).toBeVisible({ timeout: 10_000 });

    // Switch to Alice (creates a pre-switch snapshot of Bob's state).
    await panel.getByTestId('profile-item').filter({ hasText: 'Alice-recover' }).click();
    await panel.getByRole('button', { name: /switch|apply/i }).click();

    // Confirm the switch happened — app shows Alice.
    await demoPage.waitForURL(`${demoOrigin}/cookie-session`);
    await expect(demoPage.getByTestId('username')).toHaveText('alice', { timeout: 15_000 });

    // A recovery snapshot should be listed.
    const snapshotList = panel.getByTestId('snapshot-list');
    await expect(snapshotList).toBeVisible({ timeout: 10_000 });

    // Restore the pre-switch snapshot (Bob's state).
    const restoreBtn = snapshotList.getByRole('button', { name: /restore/i }).first();
    await expect(restoreBtn).toBeVisible({ timeout: 5_000 });
    await restoreBtn.click();

    // After restoring Bob's snapshot, the app should show Bob again.
    await demoPage.waitForURL(`${demoOrigin}/cookie-session`);
    await expect(demoPage.getByTestId('username')).toHaveText('bob', { timeout: 15_000 });
  });
});
