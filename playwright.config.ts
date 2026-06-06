/**
 * Playwright E2E configuration for Sessionist MV3 extension.
 *
 * IMPORTANT — MV3 extensions and headless mode:
 *   Chrome's classic headless mode (--headless=old) does not support loading
 *   unpacked extensions. The new headless mode ('new' / headless: true in recent
 *   Playwright) uses the same rendering pipeline as headed and does support
 *   extensions, but as of Playwright 1.49 the safest approach is to use
 *   channel: 'chrome' with headed: false and the "new" headless mode flag, OR
 *   to run headed in CI with a virtual display (xvfb). The launchOptions below
 *   use headless: false so that the extension loads reliably in all environments;
 *   set HEADLESS=true to attempt new-headless if your CI supports it.
 *
 * Prerequisites:
 *   1. `npm run build`  — produces .output/chrome-mv3/
 *   2. `npm run test:e2e` — starts the demo server and runs specs
 *
 * The extension is loaded as an unpacked extension via a persistent browser
 * context (chrome.launchPersistentContext) so that chrome.* APIs are available.
 * Regular browser.newContext() / browser.newPage() calls do not have extension
 * APIs; all extension interaction must go through the persistent context exposed
 * by the extensionFixture (e2e/fixtures/extension.ts).
 */

import path from 'path';
import { defineConfig, devices } from '@playwright/test';

const EXTENSION_PATH = path.resolve('.output/chrome-mv3');
const DEMO_APP_PORT = 4321;
const USE_HEADLESS = process.env['HEADLESS'] === 'true';

export default defineConfig({
  testDir: 'e2e',

  /* Maximum time (ms) a single test can run before it is considered failed. */
  timeout: 60_000,

  /* Maximum time (ms) for the entire test run. */
  globalTimeout: 300_000,

  /* Retry on CI to reduce flake signal from extension load timing. */
  retries: process.env['CI'] ? 1 : 0,

  /* Parallel workers — extension tests share a persistent context per worker;
   * running workers in parallel is safe because each worker gets its own profile
   * directory and extension instance. */
  workers: process.env['CI'] ? 2 : undefined,

  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],

  /* Shared settings for every test project. */
  use: {
    /* Screenshot on failure. */
    screenshot: 'only-on-failure',
    /* Video recording for debugging; attach to report on failure. */
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium-extension',
      use: {
        ...devices['Desktop Chrome'],
        /**
         * Extensions require a persistent context. The extensionFixture handles
         * creating the context; the project-level browserName / channel tells
         * Playwright which binary to find.
         *
         * headless: false  — required for MV3 extension loading with the old
         *   headless pipeline. Set HEADLESS=true to pass --headless=new instead,
         *   which works on Chrome 112+ but may not be available in all CI images.
         */
        headless: USE_HEADLESS,
        channel: 'chromium', // use the bundled Playwright Chromium binary
        /**
         * These launchOptions are passed through to launchPersistentContext
         * inside the extensionFixture. They are also set here for documentation;
         * the fixture overrides them as needed.
         */
        launchOptions: {
          args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            // Required when running as root in some CI containers:
            '--no-sandbox',
            // Suppress "Chrome is being controlled by automated software" banner:
            '--disable-infobars',
            // Allow persistent context to pick up the extension immediately:
            '--disable-features=ExtensionDisabling',
          ],
          headless: USE_HEADLESS,
          // Pass --headless=new if the caller wants new-headless mode:
          ...(USE_HEADLESS ? { args: ['--headless=new'] } : {}),
        },
      },
    },
  ],

  /**
   * Demo-app web server: starts the minimal static auth server used by the
   * §13.6 correctness-matrix specs and the §13.7 storageState round-trip test.
   * The server is started once before all tests and torn down after.
   */
  webServer: {
    command: `node e2e/demo-app/server.cjs`,
    port: DEMO_APP_PORT,
    reuseExistingServer: !process.env['CI'],
    timeout: 15_000,
    env: {
      DEMO_PORT: String(DEMO_APP_PORT),
    },
  },
});
