/**
 * cookie-editor.spec.ts
 *
 * Covers PRD §9.1 (Cookie editor — free forever).
 *
 * These tests are RED until the extension features are implemented.
 *
 * PRD acceptance criteria tested here:
 *   - §9.1: View cookies for the active tab's domain
 *   - §9.1: Search / filter cookie list by name
 *   - §9.1: Add a new cookie
 *   - §9.1: Edit an existing cookie (name, value, path, expiry, flags)
 *   - §9.1: Delete a single cookie
 *   - §9.1: "Delete all for this site" with inline confirm (bulk delete)
 *   - §9.1: Protect/lock specific cookies from deletion inside Sessionist operations
 *   - §9.1: JSON export — exported JSON round-trips without data loss
 *   - §9.1: JSON import — cookies from pasted JSON appear in the editor
 *   - §9.1: Exported JSON round-trips (import → export → same set)
 *
 * Left to unit tests:
 *   - cookieService field-mapping correctness
 *   - JSON schema compatibility with common predecessor formats
 *   - Netscape cookies.txt format (P1)
 */

import { test, expect } from './fixtures/extension';

// ---------------------------------------------------------------------------
// View / add / edit / delete / search / lock
// ---------------------------------------------------------------------------

test.describe('Cookie editor — view / add / edit / delete / search / lock (§9.1)', () => {
  test('cookie list is visible after granting site access', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    // Set a cookie via server login so there is something to display.
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);

    // Grant access.
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // The cookie-editor view / cookie list must be visible.
    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList).toBeVisible({ timeout: 10_000 });

    // The 'sess_user' cookie set by the server must appear.
    const cookieRow = cookieList.getByText('sess_user');
    await expect(cookieRow).toBeVisible();
  });

  test('search / filter cookie list narrows results to matching names', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Add a second cookie called "another_cookie" so we have two to filter.
    const addBtn = panel.getByRole('button', { name: /^add$/i });
    await addBtn.click();
    const nameField = panel
      .getByRole('textbox', { name: /^name$/i })
      .or(panel.getByPlaceholder(/cookie name/i));
    const valueField = panel
      .getByRole('textbox', { name: /^value$/i })
      .or(panel.getByPlaceholder(/cookie value/i));
    await nameField.fill('another_cookie');
    await valueField.fill('another_value');
    await panel
      .getByRole('button', { name: /save|add|confirm/i })
      .last()
      .click();

    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByText('sess_user')).toBeVisible({ timeout: 10_000 });
    await expect(cookieList.getByText('another_cookie')).toBeVisible();

    // Type in the search box — "another" should hide sess_user.
    const searchBox = panel
      .getByRole('textbox', { name: /search|filter/i })
      .or(panel.locator('[placeholder*="Search"]'));
    await searchBox.fill('another');

    await expect(cookieList.getByText('another_cookie')).toBeVisible({ timeout: 5_000 });
    await expect(cookieList.getByText('sess_user')).not.toBeVisible();

    // Clearing the search shows all cookies again.
    await searchBox.clear();
    await expect(cookieList.getByText('sess_user')).toBeVisible({ timeout: 5_000 });
    await expect(cookieList.getByText('another_cookie')).toBeVisible();
  });

  test('add a new cookie — appears in the list', async ({ context, openSidePanel, demoOrigin }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Click "Add" button.
    const addBtn = panel.getByRole('button', { name: /^add$/i });
    await addBtn.click();

    // Fill in the cookie form.
    const nameField = panel
      .getByRole('textbox', { name: /^name$/i })
      .or(panel.getByPlaceholder(/cookie name/i));
    const valueField = panel
      .getByRole('textbox', { name: /^value$/i })
      .or(panel.getByPlaceholder(/cookie value/i));

    await nameField.fill('test_cookie');
    await valueField.fill('test_value_123');

    const saveBtn = panel.getByRole('button', { name: /save|add|confirm/i }).last();
    await saveBtn.click();

    // New cookie must appear in the list.
    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByText('test_cookie')).toBeVisible({ timeout: 10_000 });
    await expect(cookieList.getByText('test_value_123')).toBeVisible();
  });

  test('edit an existing cookie value', async ({ context, openSidePanel, demoOrigin }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Click edit on the sess_user cookie.
    const cookieList = panel.getByTestId('cookie-list');
    const sessRow = cookieList.getByTestId('cookie-row').filter({ hasText: 'sess_user' });
    await sessRow.getByRole('button', { name: /edit/i }).click();

    // Change the value.
    const valueField = panel
      .getByRole('textbox', { name: /^value$/i })
      .or(panel.getByPlaceholder(/cookie value/i));
    await valueField.clear();
    await valueField.fill('edited_value');

    await panel
      .getByRole('button', { name: /save|update|confirm/i })
      .last()
      .click();

    // Updated value must be visible in the list.
    await expect(cookieList.getByText('edited_value')).toBeVisible({ timeout: 10_000 });
  });

  test('delete a single cookie — removed from the list', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    const cookieList = panel.getByTestId('cookie-list');
    const sessRow = cookieList.getByTestId('cookie-row').filter({ hasText: 'sess_user' });
    await sessRow.getByRole('button', { name: /delete|remove/i }).click();

    // Confirmation if the UI asks for it.
    const confirmBtn = panel.getByRole('button', { name: /confirm|yes|delete/i });
    if (await confirmBtn.isVisible({ timeout: 2_000 }).catch(() => false)) await confirmBtn.click();

    // Cookie row must be gone.
    await expect(cookieList.getByText('sess_user')).not.toBeVisible({ timeout: 10_000 });
  });

  test('"Delete all" shows inline confirmation before deleting (§9.1)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Verify a cookie exists.
    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByText('sess_user')).toBeVisible({ timeout: 10_000 });

    // Click "Delete all for this site" — an inline confirmation must appear.
    const deleteAllBtn = panel.getByRole('button', { name: /delete all/i });
    await deleteAllBtn.click();

    // The confirmation prompt must be visible (the UI shows "Delete all cookies for this site?").
    const confirmationStep = panel
      .getByText(/delete all cookies for this site/i)
      .or(panel.getByRole('button', { name: /yes.*delete|yes, delete all/i }));
    await expect(confirmationStep).toBeVisible({ timeout: 5_000 });

    // Cookies must NOT yet be deleted at this point (no premature action).
    await expect(cookieList.getByText('sess_user')).toBeVisible();

    // Cancel — cookie must still be there.
    const cancelBtn = panel.getByRole('button', { name: /cancel/i });
    await cancelBtn.click();
    await expect(cookieList.getByText('sess_user')).toBeVisible({ timeout: 5_000 });
  });

  test('"Delete all" confirmed removes all cookies for the site', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByText('sess_user')).toBeVisible({ timeout: 10_000 });

    // Initiate delete-all and confirm.
    await panel.getByRole('button', { name: /delete all/i }).click();

    // The UI renders the confirmation inline: "Yes, delete all"
    const confirmBtn = panel.getByRole('button', { name: /yes.*delete|yes, delete all/i });
    await confirmBtn.click();

    // All cookies must be gone.
    await expect(cookieList.getByTestId('cookie-row')).toHaveCount(0, { timeout: 10_000 });
  });

  test('lock a cookie — locked cookie is disabled for deletion (§9.1)', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    // PRD §9.1: "Protect/lock specific cookies from deletion inside Sessionist operations."
    // UI: CookieEditorView renders Delete button with disabled={c.locked} and text "Locked".
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    const cookieList = panel.getByTestId('cookie-list');
    const sessRow = cookieList.getByTestId('cookie-row').filter({ hasText: 'sess_user' });
    await expect(sessRow).toBeVisible({ timeout: 10_000 });

    // Open the cookie for editing by clicking the row (the row itself is a button
    // with aria-label "Edit cookie <name>").
    await sessRow.getByRole('button', { name: /edit cookie sess_user/i }).click();

    // Look for a lock toggle (checkbox or button) in the edit form.
    const lockControl = panel
      .getByRole('checkbox', { name: /lock/i })
      .or(panel.getByRole('button', { name: /^lock$/i }));
    await expect(lockControl).toBeVisible({ timeout: 5_000 });

    // Enable the lock.
    const lockCheckbox = panel.getByRole('checkbox', { name: /lock/i });
    if (await lockCheckbox.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await lockCheckbox.check();
    } else {
      await panel.getByRole('button', { name: /^lock$/i }).click();
    }

    // Save.
    await panel.getByRole('button', { name: /save/i }).last().click();

    // The delete button for a locked cookie must show "Locked" text and be disabled.
    const deleteOrLockedBtn = sessRow.getByRole('button', { name: /locked|delete/i });
    await expect(deleteOrLockedBtn).toBeVisible({ timeout: 10_000 });
    await expect(deleteOrLockedBtn).toBeDisabled();
    await expect(deleteOrLockedBtn).toHaveText(/locked/i);
  });
});

// ---------------------------------------------------------------------------
// JSON import / export
// ---------------------------------------------------------------------------

test.describe('Cookie editor — JSON import / export (§9.1)', () => {
  test('export cookies as JSON — displayed JSON contains the cookie', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/login?variant=cookie-session&user=alice`);
    await page.waitForURL(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Click Export (cookie editor toolbar button is labelled "Export").
    const exportBtn = panel.getByRole('button', { name: /^export$/i });
    await exportBtn.click();

    // JSON is shown in a textarea / pre or downloaded.
    const jsonOutput = panel
      .getByTestId('cookie-export-json')
      .or(panel.getByRole('textbox', { name: /exported json/i }));
    await expect(jsonOutput).toBeVisible({ timeout: 10_000 });

    const jsonText = await jsonOutput.textContent();
    const parsed: Array<{ name: string }> = JSON.parse(jsonText ?? '[]');
    expect(parsed.some((c) => c.name === 'sess_user')).toBe(true);
  });

  test('import JSON — cookies appear in the editor list', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Click Import.
    const importBtn = panel.getByRole('button', { name: /^import$/i });
    await importBtn.click();

    const cookieJson = JSON.stringify([
      {
        name: 'imported_test',
        value: 'imported_value',
        domain: 'localhost',
        path: '/',
        secure: false,
        httpOnly: false,
        expirationDate: Math.floor(Date.now() / 1000) + 3600,
        sameSite: 'Lax',
      },
    ]);

    // The UI shows a textarea with aria-label "Cookie import JSON".
    const jsonInput = panel
      .getByRole('textbox', { name: /cookie import json/i })
      .or(panel.getByTestId('cookie-import-textarea'));
    await jsonInput.fill(cookieJson);

    const confirmBtn = panel.getByRole('button', { name: /^import$/i }).last();
    await confirmBtn.click();

    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByText('imported_test')).toBeVisible({ timeout: 10_000 });
    await expect(cookieList.getByText('imported_value')).toBeVisible();
  });

  test('JSON round-trip: import then export produces the same cookie name/value', async ({
    context,
    openSidePanel,
    demoOrigin,
  }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    const originalCookies = [
      {
        name: 'rt_cookie',
        value: 'round_trip_value',
        domain: 'localhost',
        path: '/',
        secure: false,
        httpOnly: false,
        expirationDate: Math.floor(Date.now() / 1000) + 7200,
        sameSite: 'Lax',
      },
    ];

    // Import.
    await panel.getByRole('button', { name: /^import$/i }).click();
    const jsonInput = panel
      .getByRole('textbox', { name: /cookie import json/i })
      .or(panel.getByTestId('cookie-import-textarea'));
    await jsonInput.fill(JSON.stringify(originalCookies));
    await panel
      .getByRole('button', { name: /^import$/i })
      .last()
      .click();
    await expect(panel.getByTestId('cookie-list').getByText('rt_cookie')).toBeVisible({
      timeout: 10_000,
    });

    // Export.
    await panel.getByRole('button', { name: /^export$/i }).click();
    const jsonOutput = panel
      .getByTestId('cookie-export-json')
      .or(panel.getByRole('textbox', { name: /exported json/i }));
    await expect(jsonOutput).toBeVisible({ timeout: 10_000 });

    const exportedText = await jsonOutput.textContent();
    const exported: Array<{ name: string; value: string }> = JSON.parse(exportedText ?? '[]');

    const match = exported.find((c) => c.name === 'rt_cookie');
    expect(match).toBeDefined();
    expect(match?.value).toBe('round_trip_value');
  });
});
