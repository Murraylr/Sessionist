/**
 * settings.spec.ts
 *
 * Covers PRD §9.8 (Cross-cutting UX) and specific acceptance criteria:
 *   - Theme toggle: dark mode applied to the panel UI.
 *   - Telemetry opt-in is OFF by default.
 *   - "Show welcome again" resets onboarding and navigates to the welcome view.
 *
 * These tests are RED until the extension features are implemented.
 *
 * PRD acceptance criteria tested here:
 *   - §9.8: Light/dark theme toggle (P1, but must not regress when built).
 *   - §9.8: Telemetry is opt-in and off by default; never session contents.
 *   - §9.5: "Show welcome again" CTA exists in settings and works.
 *
 * Left to unit tests:
 *   - useTheme hook logic (CSS class application).
 *   - telemetry service: no cookie/storage values in payloads.
 *   - settings/patch round-trips.
 */

import { test, expect } from './fixtures/extension';

test.describe('Settings — theme, telemetry, onboarding (§9.8)', () => {
  test('Settings view is reachable via the nav', async ({ openSidePanel }) => {
    const panel = await openSidePanel();

    // Navigate to Settings via the nav bar ("Settings" tab).
    const settingsTab = panel.getByRole('button', { name: /settings/i });
    await settingsTab.click();

    // The settings panel heading should be visible.
    const heading = panel.getByRole('heading', { name: /settings/i });
    await expect(heading).toBeVisible({ timeout: 10_000 });
  });

  test('telemetry opt-in is OFF by default', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    // The telemetry checkbox must exist and be unchecked on a fresh install.
    const telemetryCheckbox = panel.getByRole('checkbox', {
      name: /share anonymous usage|telemetry/i,
    });
    await expect(telemetryCheckbox).toBeVisible({ timeout: 10_000 });
    await expect(telemetryCheckbox).not.toBeChecked();
  });

  test('telemetry can be opted-in and toggled back off', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    const telemetryCheckbox = panel.getByRole('checkbox', {
      name: /share anonymous usage|telemetry/i,
    });
    await expect(telemetryCheckbox).not.toBeChecked({ timeout: 10_000 });

    // Opt in.
    await telemetryCheckbox.check();
    await expect(telemetryCheckbox).toBeChecked();

    // Opt back out.
    await telemetryCheckbox.uncheck();
    await expect(telemetryCheckbox).not.toBeChecked();
  });

  test('theme selector is present with light / dark / system options', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    const themeSelect = panel.getByLabel(/theme/i);
    await expect(themeSelect).toBeVisible({ timeout: 10_000 });

    // All three modes must be available.
    await expect(themeSelect.getByRole('option', { name: /system/i })).toBeAttached();
    await expect(themeSelect.getByRole('option', { name: /light/i })).toBeAttached();
    await expect(themeSelect.getByRole('option', { name: /dark/i })).toBeAttached();
  });

  test('selecting dark theme applies dark class to the root element', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    const themeSelect = panel.getByLabel(/theme/i);
    await expect(themeSelect).toBeVisible({ timeout: 10_000 });

    // Switch to Dark.
    await themeSelect.selectOption('dark');

    // The panel root should gain the "dark" class (Tailwind dark mode).
    // We check the <html> element or the root <div> of the panel, whichever
    // the implementation uses to apply the dark class.
    const html = panel.locator('html');
    await expect(html).toHaveClass(/dark/, { timeout: 5_000 });
  });

  test('selecting light theme removes dark class', async ({ openSidePanel }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    const themeSelect = panel.getByLabel(/theme/i);
    await expect(themeSelect).toBeVisible({ timeout: 10_000 });

    // Start from dark.
    await themeSelect.selectOption('dark');
    await expect(panel.locator('html')).toHaveClass(/dark/, { timeout: 5_000 });

    // Switch to light — dark class must be removed.
    await themeSelect.selectOption('light');
    await expect(panel.locator('html')).not.toHaveClass(/dark/, { timeout: 5_000 });
  });

  test('"Show welcome again" button navigates back to onboarding view', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();

    // First, navigate past onboarding so we can come back.
    // Try clicking a nav tab if onboarding is the initial view.
    const cookiesTab = panel.getByRole('button', { name: /^cookies$/i });
    if (await cookiesTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await cookiesTab.click();
    }

    // Navigate to Settings.
    await panel.getByRole('button', { name: /settings/i }).click();

    const showAgainBtn = panel.getByRole('button', { name: /show welcome again/i });
    await expect(showAgainBtn).toBeVisible({ timeout: 10_000 });

    await showAgainBtn.click();

    // Should navigate back to the onboarding view.
    const onboarding = panel.getByTestId('onboarding-view');
    await expect(onboarding).toBeVisible({ timeout: 10_000 });
  });

  test('current plan tier is shown in settings (free for fresh install)', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    // The plan section must show the current tier.
    const planSection = panel.getByText(/current tier/i);
    await expect(planSection).toBeVisible({ timeout: 10_000 });

    // Fresh install must default to "free".
    await expect(panel.getByText(/free/i)).toBeVisible();
  });

  test('license key input and Activate button are present in settings', async ({
    openSidePanel,
  }) => {
    const panel = await openSidePanel();
    await panel.getByRole('button', { name: /settings/i }).click();

    const licenseInput = panel.getByLabel(/license key/i);
    await expect(licenseInput).toBeVisible({ timeout: 10_000 });

    const activateBtn = panel.getByRole('button', { name: /activate/i });
    await expect(activateBtn).toBeVisible();
    // Should be disabled when the input is empty.
    await expect(activateBtn).toBeDisabled();
  });
});
