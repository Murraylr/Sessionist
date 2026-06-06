/**
 * cookie-editor.spec.ts
 *
 * Covers PRD §9.1 (Cookie editor — free forever).
 *
 * These tests are RED until the extension features are implemented.
 *
 * PRD acceptance criteria tested here:
 *   - §9.1: View cookies for the active tab's domain
 *   - §9.1: Add a new cookie
 *   - §9.1: Edit an existing cookie (name, value, path, expiry, flags)
 *   - §9.1: Delete a single cookie
 *   - §9.1: "Delete all for this site" (bulk delete)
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

test.describe('Cookie editor — view / add / edit / delete (§9.1)', () => {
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

  test('add a new cookie — appears in the list', async ({ context, openSidePanel, demoOrigin }) => {
    const page = await context.newPage();
    await page.goto(`${demoOrigin}/cookie-session`);

    const panel = await openSidePanel(page);
    const grantBtn = panel.getByRole('button', { name: /grant|allow/i });
    if (await grantBtn.isVisible({ timeout: 3_000 }).catch(() => false)) await grantBtn.click();

    // Click "Add cookie" button.
    const addBtn = panel.getByRole('button', { name: /add cookie/i });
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

  test('"Delete all" removes every cookie for the site', async ({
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

    const deleteAllBtn = panel.getByRole('button', { name: /delete all/i });
    await deleteAllBtn.click();

    const confirmBtn = panel.getByRole('button', { name: /confirm|yes|delete/i });
    if (await confirmBtn.isVisible({ timeout: 2_000 }).catch(() => false)) await confirmBtn.click();

    // The cookie list should be empty (or show an empty-state message).
    const cookieList = panel.getByTestId('cookie-list');
    await expect(cookieList.getByTestId('cookie-row')).toHaveCount(0, { timeout: 10_000 });
  });
});

test.describe('Cookie editor — JSON import / export (§9.1)', () => {
  test('export cookies as JSON — downloaded/displayed JSON contains the cookie', async ({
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

    // Click Export JSON.
    const exportBtn = panel.getByRole('button', { name: /export.*json|json.*export/i });
    await exportBtn.click();

    // JSON is shown in a textarea / pre or downloaded.
    // We check the displayed output path (download path is environment-dependent).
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

    const importBtn = panel.getByRole('button', { name: /import.*json|json.*import/i });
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

    const jsonInput = panel
      .getByRole('textbox', { name: /paste|json/i })
      .or(panel.getByTestId('cookie-import-textarea'));
    await jsonInput.fill(cookieJson);

    const confirmBtn = panel.getByRole('button', { name: /import|confirm/i }).last();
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
    await panel.getByRole('button', { name: /import.*json|json.*import/i }).click();
    const jsonInput = panel
      .getByRole('textbox', { name: /paste|json/i })
      .or(panel.getByTestId('cookie-import-textarea'));
    await jsonInput.fill(JSON.stringify(originalCookies));
    await panel
      .getByRole('button', { name: /import|confirm/i })
      .last()
      .click();
    await expect(panel.getByTestId('cookie-list').getByText('rt_cookie')).toBeVisible({
      timeout: 10_000,
    });

    // Export.
    await panel.getByRole('button', { name: /export.*json|json.*export/i }).click();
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
