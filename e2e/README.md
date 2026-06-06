# Sessionist E2E Test Suite

End-to-end tests for the Sessionist MV3 browser extension using
[Playwright](https://playwright.dev).

> **Status: RED until features land.**
> All specs compile and enumerate correctly, but they will fail against the
> current skeleton (every service stub throws `NotImplementedError`). This is
> intentional — these tests document the required behaviour so that CI goes
> green automatically as each feature is implemented.

---

## Running the tests

### Prerequisites

1. Build the extension (required — tests load the built artifact):

   ```bash
   npm run build
   ```

   This produces `.output/chrome-mv3/` which the Playwright config loads.

2. Install Playwright browsers (first time only):

   ```bash
   npx playwright install chromium
   ```

### Run all E2E specs

```bash
npm run test:e2e
```

This command:
- Starts the demo-app server (`e2e/demo-app/server.cjs`) on port 4321.
- Launches a persistent Chromium context with the extension loaded.
- Runs all specs in the `e2e/` directory.

### Run a single spec file

```bash
npx playwright test e2e/cookie-editor.spec.ts
```

### List all tests without running them (compile check)

```bash
npx playwright test --list
```

### Headed mode (see the browser)

```bash
npx playwright test --headed
```

### Debug mode (step through)

```bash
npx playwright test --debug e2e/playwright-export.spec.ts
```

### New headless mode (Chrome 112+, CI with virtual display)

Set the environment variable before running:

```bash
HEADLESS=true npm run test:e2e
```

Note: MV3 extensions require headed mode or Chrome's new headless pipeline
(`--headless=new`). Classic headless (`--headless=old`) does not load unpacked
extensions. In CI, use a virtual display (xvfb) or set `HEADLESS=true` to
attempt new-headless mode.

---

## What each spec covers

| File | PRD sections | Description |
|---|---|---|
| `onboarding.spec.ts` | §9.5, §10 flow 1 | First-run shows onboarding UI; import + export CTAs visible; replacement import (EditThisCookie JSON → cookie list). |
| `permission.spec.ts` | §9.6, §10 flow 2 | Per-origin grant prompt; site-access list; revoke; graceful decline; no `<all_urls>` at install. |
| `capture-switch.spec.ts` | §9.2, §10 flow 3 | Capture A, capture B, switch to A; app reflects A; pre-switch snapshot created; per-store result shown; ≤ 2 clicks. |
| `correctness-matrix.spec.ts` | §13.6 (a)–(e) | Five auth-variant scenarios: cookie-session, multi-domain SSO, localStorage SPA, CHIPS/partitioned cookie, IndexedDB (disclosed not-captured). Each either switches cleanly or fails loudly with a snapshot. |
| `playwright-export.spec.ts` | §9.3, §13.7 | Export storageState JSON; field validation; copy button; **capstone §13.7 round-trip**: use exported storageState in a fresh Playwright context to authenticate the demo app without re-login. |
| `cookie-editor.spec.ts` | §9.1 | View, add, edit, delete, delete-all, JSON import, JSON export, round-trip. |

---

## What the demo-app provides

`e2e/demo-app/server.js` is a zero-dependency Node HTTP server that serves five
auth variants matching the §13.6 correctness matrix:

| Route | Auth method | Spec scenario |
|---|---|---|
| `/cookie-session` | `sess_user` cookie | (a) single-origin |
| `/multi-domain-sso` | `sso_app_user` + `sso_auth_token` cookies | (b) multi-domain SSO |
| `/localstorage-spa` | `localStorage.sessionist_ls_token` (fake JWT) | (c) localStorage SPA |
| `/chips-cookie` | `chips_user` cookie with `Partitioned` flag | (d) CHIPS |
| `/indexeddb-token` | IndexedDB `sessionist-demo/auth` store | (e) IndexedDB (not captured) |
| `/status` | JSON: current server-readable auth state | Assertion helper |
| `POST /login?variant=<v>&user=<u>` | — | Login for cookie-based variants |
| `POST /logout?variant=<v>` | — | Logout for cookie-based variants |

---

## E2E vs unit/integration split

### Covered by these E2E specs

- Full UX flows from the extension side panel to the demo app and back.
- Per-origin permission grant/revoke lifecycle.
- Profile capture → switch → snapshot round-trip (observable from the app).
- The five §13.6 correctness scenarios as observable browser behaviour.
- storageState JSON shape (cookies + origins/localStorage fields).
- The §13.7 capstone: using exported storageState to authenticate a fresh context.

### Left to unit / integration tests (`tests/`)

- `cookieService` field mapping (name, value, domain, path, expiry, flags).
- JSON compatibility with specific predecessor formats (EditThisCookie,
  Cookie-Editor, etc.).
- `profileService.capture()` internals: cookie API calls, localStorage injection.
- `profileService.switch()` transaction sequence: clear → apply → reload.
- Pre-switch snapshot creation logic.
- `playwrightExport.ts` field validation against Playwright's expected shape.
- `permissionService` grant/revoke persistence.
- `entitlementService` Pro gating logic.
- Crypto / AES-GCM encrypt-decrypt round-trips.
- Telemetry event shapes (no cookie/storage values).
- Netscape cookies.txt import/export (P1).
- sessionStorage helper snippet generation (P1).
- Multi-tab coordination warnings (P1).

---

## Fixture

`e2e/fixtures/extension.ts` exports a `test` function extended with:

| Fixture | Type | Description |
|---|---|---|
| `context` | `BrowserContext` | Persistent context with extension loaded (one per worker). |
| `extensionId` | `string` | Chrome extension ID derived from the service worker URL. |
| `sidepanelUrl` | `string` | `chrome-extension://<id>/sidepanel.html` |
| `openSidePanel(page?)` | `(Page?) => Promise<Page>` | Navigate to the side panel and return the page. |
| `demoOrigin` | `string` | `http://localhost:4321` (or `DEMO_PORT` env). |

Import in specs with:

```ts
import { test, expect } from './fixtures/extension';
```
