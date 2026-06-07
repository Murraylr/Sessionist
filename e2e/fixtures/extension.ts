/**
 * Playwright fixture: extensionFixture
 *
 * Launches a persistent browser context with the Sessionist MV3 extension
 * loaded and exposes:
 *   - `extensionId`  — the chrome-extension:// ID assigned at runtime
 *   - `sidepanelUrl` — chrome-extension://<id>/sidepanel.html
 *   - `context`      — the persistent BrowserContext (use for cookie/storage ops)
 *   - `openSidePanel(page?)` — navigate an existing page (or open a new one) to
 *                              the side panel URL and return it
 *   - `demoOrigin`   — base URL of the local demo app (from DEMO_PORT env)
 *
 * Usage:
 *   import { test } from '../fixtures/extension';
 *   test('my spec', async ({ extensionId, context, openSidePanel }) => { ... });
 *
 * Why persistent context?
 *   Regular browser.newContext() does not load extensions. Only
 *   chromium.launchPersistentContext() with --load-extension gives access to
 *   chrome.* APIs and the extension's service worker.
 *
 * Extension ID discovery:
 *   After the context launches, we navigate to chrome://extensions/ and read the
 *   extension ID from the DOM. An alternative (used here) is to open
 *   chrome://extensions/ via the extensions management API or look for the
 *   service-worker registration — both require the extension to have already
 *   loaded. We use the background page / service worker URL approach:
 *   context.serviceWorkers() becomes non-empty once the MV3 service worker
 *   starts; we derive the ID from its URL.
 */

import path from 'path';
import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';

const EXTENSION_PATH = path.resolve('.output/chrome-mv3');
const DEMO_PORT = process.env['DEMO_PORT'] ?? '4321';
export const DEMO_ORIGIN = `http://localhost:${DEMO_PORT}`;

export type ExtensionFixtures = {
  /** Chrome extension ID (e.g. "abcdefghijklmnopqrstuvwxyzabcdef") */
  extensionId: string;
  /** Full chrome-extension://…/sidepanel.html URL */
  sidepanelUrl: string;
  /** The persistent BrowserContext that has the extension loaded */
  context: BrowserContext;
  /**
   * Open the Sessionist side panel in a new (or given) page.
   * Returns the page pointed at sidepanel.html.
   */
  openSidePanel: (page?: Page) => Promise<Page>;
  /** Base URL of the local demo app */
  demoOrigin: string;
};

/**
 * Derive the extension ID from a service-worker URL.
 * SW URL format: chrome-extension://<id>/background.js (or similar)
 */
function idFromSwUrl(url: string): string {
  const match = /^chrome-extension:\/\/([a-z]{32})\//.exec(url);
  if (!match || !match[1]) throw new Error(`Cannot parse extension ID from SW URL: ${url}`);
  return match[1];
}

export const test = base.extend<ExtensionFixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    /**
     * Each test worker gets its own temporary user-data-dir so that extension
     * state does not bleed between tests. Playwright will clean up the dir.
     */
    const userDataDir = ''; // empty string → Playwright creates a temp dir
    const ctx = await chromium.launchPersistentContext(userDataDir, {
      headless: process.env['HEADLESS'] === 'true',
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        '--no-sandbox',
        '--disable-infobars',
        '--disable-features=ExtensionDisabling',
      ],
      // Allow Playwright to detect the MV3 service worker:
      ignoreHTTPSErrors: true,
    });

    await use(ctx);
    await ctx.close();
  },

  extensionId: async ({ context }, use) => {
    /**
     * Wait for the extension service worker to register. MV3 extensions use
     * service workers instead of background pages.
     *
     * Playwright exposes context.serviceWorkers() and the 'serviceworker' event.
     * We wait up to 10 s for at least one SW that looks like the extension.
     */
    let sw = context.serviceWorkers().find((s) => s.url().startsWith('chrome-extension://'));

    if (!sw) {
      sw = await Promise.race([
        new Promise<import('@playwright/test').Worker>((resolve) => {
          context.on('serviceworker', (worker) => {
            if (worker.url().startsWith('chrome-extension://')) resolve(worker);
          });
        }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error('Extension service worker did not start within 10s')),
            10_000,
          ),
        ),
      ]);
    }

    const id = idFromSwUrl(sw.url());
    await use(id);
  },

  sidepanelUrl: async ({ extensionId }, use) => {
    await use(`chrome-extension://${extensionId}/sidepanel.html`);
  },

  openSidePanel: async ({ context, sidepanelUrl }, use) => {
    const helper = async (page?: Page): Promise<Page> => {
      const target = page ?? (await context.newPage());
      await target.goto(sidepanelUrl, { waitUntil: 'domcontentloaded' });
      return target;
    };
    await use(helper);
  },

  demoOrigin: async ({}, use) => {
    await use(DEMO_ORIGIN);
  },
});

export { expect } from '@playwright/test';
