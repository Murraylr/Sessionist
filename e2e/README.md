# Sessionist E2E Test Suite

End-to-end tests for the Sessionist MV3 browser extension using
[Playwright](https://playwright.dev).

> **Status: RED until features land.**
> All specs compile and enumerate correctly (72 tests across 8 files), but they
> will fail against the current skeleton (every service stub throws
> `NotImplementedError`). This is intentional — these tests document the
> required behaviour so that CI goes green automatically as each feature is
> implemented.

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

## Full coverage map

**Total: 72 tests in 8 spec files.** All are RED until features land.

### `onboarding.spec.ts` — PRD §9.5 / §10 flow 1

| Test | PRD ref | Status |
|---|---|---|
| Side panel shows onboarding view on first run | §9.5 | RED |
| Onboarding shows "Import cookies" CTA for replacement users | §9.5 | RED |
| Onboarding shows "Capture this session" CTA for dev/QA users | §9.5 | RED |
| No sign-up prompt blocks onboarding flow | §9.5 | RED |
| "Import cookies" navigates to cookie editor (§10 flow 1) | §10 flow 1 | RED |
| Pasting EditThisCookie JSON shows imported cookie | §10 flow 1 | RED |
| Empty-state copy "Coming from EditThisCookie…" is visible | §9.5 | RED |
| "Capture this session" navigates to profiles view | §9.5 | RED |
| First-run onboarding does not require signup | §9.5 | RED |

### `permission.spec.ts` — PRD §9.6 / §10 flow 2

| Test | PRD ref | Status |
|---|---|---|
| Manifest has no `<all_urls>` install-time host_permissions | §14.1 | RED |
| Capture on ungranted site shows permission prompt | §9.6 / §10 flow 2 | RED |
| Granted origin appears in Site Access settings list | §9.6 | RED |
| User can revoke a previously granted origin | §9.6 | RED |
| Declining permission shows graceful explanation, not error | §9.6 | RED |
| Extension remains usable for already-granted sites after decline | §9.6 edge case | RED |

### `capture-switch.spec.ts` — PRD §9.2 / §10 flow 3

| Test | PRD ref | Status |
|---|---|---|
| Full A→B→A cycle reflects identity A in app | §9.2 / §10 flow 3 | RED |
| Pre-switch snapshot is created before switch executes | §9.2 step 2 | RED |
| Per-store switch results are shown after switch completes | §9.2 step 6 | RED |
| Switch never half-applies silently — result shown for every store | §13.6 invariant | RED |
| Recovery snapshot can be restored to undo a switch | §8 principle 5 / §9.2 | RED |

### `cookie-editor.spec.ts` — PRD §9.1

| Test | PRD ref | Status |
|---|---|---|
| Cookie list visible after granting site access | §9.1 | RED |
| Search/filter cookie list narrows to matching names | §9.1 | RED |
| Add a new cookie — appears in the list | §9.1 | RED |
| Edit an existing cookie value | §9.1 | RED |
| Delete a single cookie — removed from list | §9.1 | RED |
| "Delete all" shows inline confirm before deleting | §9.1 | RED |
| "Delete all" confirmed removes all cookies | §9.1 | RED |
| Lock a cookie — disabled for deletion | §9.1 | RED |
| Export cookies as JSON — JSON contains the cookie | §9.1 | RED |
| Import JSON — cookies appear in editor list | §9.1 | RED |
| JSON round-trip: import then export produces same name/value | §9.1 acceptance | RED |

### `correctness-matrix.spec.ts` — PRD §13.6 (a)–(e)

| Test | PRD ref | Status |
|---|---|---|
| (a) Alice→Bob→Alice: cookie-session app shows alice | §13.6(a) | RED |
| (a) Switch result shows cookies store as succeeded | §13.6(a) | RED |
| (b) Captures sso_app_user + sso_auth_token; switch restores both | §13.6(b) | RED |
| (b) domainScope lists multiple cookie paths for SSO | §13.6(b) | RED |
| (c) Carol localStorage: capture, clear, switch → restored | §13.6(c) | RED |
| (c) Switch result shows localStorage store as succeeded | §13.6(c) | RED |
| (d) CHIPS partitioned cookie captured and restored on switch | §13.6(d) | RED |
| (d) CHIPS cookie captured with Partitioned attribute preserved | §13.6(d) | RED |
| (e) IndexedDB capture shows "not captured" notice | §13.6(e) | RED |
| (e) IndexedDB switch fails loudly with recoverable snapshot | §13.6(e) | RED |
| (e) IndexedDB app stays cleanly logged-out after switch | §13.6(e) | RED |

### `playwright-export.spec.ts` — PRD §9.3 / §13.7

| Test | PRD ref | Status |
|---|---|---|
| Export view reachable via nav; shows profile selector | §9.3 | RED |
| storageState JSON contains "cookies" array | §9.3 / §13.7 | RED |
| Exported cookie has required Playwright fields | §9.3 / §13.7 | RED |
| localStorage profile exports origins with localStorage entries | §9.3 / §13.7 | RED |
| Copy-to-clipboard button present in export view | §9.3 | RED |
| Download button present in export view | §9.3 | RED |
| Redaction/secrets warning shown in export view | §9.3 | RED |
| Export view empty state when no profiles exist | §9.3 | RED |
| IndexedDB profile export shows disclaimer | §9.3 / §9.2 | RED |
| **§13.7 CAPSTONE**: exported storageState authenticates fresh context (cookie) | §13.7 | RED |
| **§13.7 CAPSTONE**: exported storageState authenticates fresh context (localStorage) | §13.7 | RED |
| **§13.7 CAPSTONE**: exported storageState authenticates fresh context (SSO) | §13.7 | RED |
| storageState JSON is valid Playwright storageState shape | §13.7 | RED |

### `settings.spec.ts` — PRD §9.8

| Test | PRD ref | Status |
|---|---|---|
| Settings view reachable via nav | §9.8 | RED |
| Telemetry opt-in is OFF by default | §9.8 / §15 | RED |
| Telemetry can be opted-in and toggled back off | §9.8 / §15 | RED |
| Theme selector has light/dark/system options | §9.8 | RED |
| Dark theme applies `dark` class to root element | §9.8 | RED |
| Light theme removes `dark` class | §9.8 | RED |
| "Show welcome again" navigates back to onboarding | §9.5 / §9.8 | RED |
| Current plan tier shown (free for fresh install) | §11 | RED |
| License key input and Activate button present | §13.8 | RED |

### `paywall.spec.ts` — PRD §10 flows 5 & 6

| Test | PRD ref | Status |
|---|---|---|
| Saving 4th profile navigates to upgrade view (§10 flow 5) | §10 flow 5 / §9.2 | RED |
| Upgrade view lists Pro features | §11.1 | RED |
| Upgrade view has "Upgrade to Pro" button | §10 flow 5 | RED |
| Pro-gated Puppeteer export redirects free users to upgrade | §9.4 / §11 | RED |
| Pro-gated Selenium export redirects free users to upgrade | §9.4 / §11 | RED |
| Pro-gated cURL export redirects free users to upgrade | §9.4 / §11 | RED |
| Playwright storageState export (free) does NOT redirect to upgrade | §11.1 | RED |
| Upgrade view shows correct price ($29 one-time) | §11.1 | RED |
| §10 flow 6: Team — skipped placeholder (P2) | §9.7 / §10 flow 6 | SKIPPED (P2) |

---

## PRD flows → spec coverage map

| PRD flow / section | Spec file | Coverage |
|---|---|---|
| §10 flow 1: Replacement import | `onboarding.spec.ts` | Full |
| §10 flow 2: Site permission grant + decline + revoke | `permission.spec.ts` | Full |
| §10 flow 3: Capture A→B→switch back | `capture-switch.spec.ts` | Full |
| §10 flow 4: Export to Playwright storageState | `playwright-export.spec.ts` | Full |
| §10 flow 5: Hit the wall → paywall → upgrade | `paywall.spec.ts` | Full |
| §10 flow 6: Share to team (P2) | `paywall.spec.ts` | Skipped placeholder |
| §9.1: Cookie editor (view/search/add/edit/delete/lock/import/export) | `cookie-editor.spec.ts` | Full |
| §9.2: Capture + transaction switch + pre-switch snapshot + per-store result + recovery | `capture-switch.spec.ts` | Full |
| §9.3: Playwright export UI + download + copy + redaction warning | `playwright-export.spec.ts` | Full |
| §9.6: Permission edge — decline keeps extension usable | `permission.spec.ts` | Full |
| §9.8: Dark mode / theme toggle | `settings.spec.ts` | Full |
| §9.8: Telemetry opt-in off by default | `settings.spec.ts` | Full |
| §9.5 / Settings: "Show welcome again" | `settings.spec.ts` | Full |
| §13.6(a): Single-origin cookie-session | `correctness-matrix.spec.ts` | Full |
| §13.6(b): Multi-domain SSO | `correctness-matrix.spec.ts` | Full |
| §13.6(c): localStorage SPA | `correctness-matrix.spec.ts` | Full |
| §13.6(d): CHIPS partitioned cookie | `correctness-matrix.spec.ts` | Full |
| §13.6(e): IndexedDB — disclosed not captured | `correctness-matrix.spec.ts` | Full |
| §13.7 capstone: storageState round-trip (cookie) | `playwright-export.spec.ts` | Full |
| §13.7 capstone: storageState round-trip (localStorage) | `playwright-export.spec.ts` | Full |

---

## PRD flows judged not directly E2E-testable

| Flow / requirement | Why not E2E | Where covered |
|---|---|---|
| §9.4: Puppeteer/Selenium/cURL export **output correctness** | Output format verification (exact code snippet syntax) is fragile as E2E and depends on runtime content that only exists once the feature is built. The E2E tests confirm these buttons redirect free users to the upgrade view (gating is correct). | Unit tests in `tests/export/` |
| §13.5: AES-GCM encrypt/decrypt at rest | Crypto operations on internal profile blobs are not observable from the UI without special test hooks. | Unit tests in `tests/storage/` |
| §9.7: Team sync / zero-knowledge vault | P2 — backend not yet built. Placeholder skipped test exists in `paywall.spec.ts`. | `paywall.spec.ts` (skipped) |
| §15: Telemetry event shapes (no session values) | Requires intercepting outbound network calls with specific payload inspection. Telemetry opt-in default is verified; payload correctness is a unit test concern. | Unit tests in `tests/telemetry/` |
| §13.8: Ed25519 license key verification | The client-side license check uses a public key baked into the build. PRD §13.8 notes this is intentionally not anti-tamper — the E2E gate is that activating a valid key upgrades the tier (covered via Settings spec); crypto verification is a unit concern. | Unit tests in `tests/licensing/` |
| Multi-tab coordination warning (P1) | Requires coordinating multiple real browser tabs with timing assumptions; P1 feature, add when implemented. | Unit tests |

---

## What the demo-app provides

`e2e/demo-app/server.cjs` is a zero-dependency Node HTTP server that serves
auth variants matching the §13.6 correctness matrix:

| Route | Auth method | Spec scenario |
|---|---|---|
| `GET /` | Landing page with links | Navigation |
| `GET /cookie-session` | `sess_user` cookie | (a) single-origin |
| `GET /multi-domain-sso` | `sso_app_user` + `sso_auth_token` cookies | (b) multi-domain SSO |
| `GET /localstorage-spa` | `localStorage.sessionist_ls_token` (fake JWT) | (c) localStorage SPA |
| `GET /chips-cookie` | `chips_user` cookie with `Partitioned` flag | (d) CHIPS |
| `GET /indexeddb-token` | IndexedDB `sessionist-demo/auth` store | (e) IndexedDB (not captured) |
| `GET /sso` | `sso_auth_token` cookie at path `/sso` | (b) SSO second domain |
| `GET /status` | JSON: current server-readable auth state | Assertion helper |
| `GET /login?variant=<v>&user=<u>` | Convenience redirect (GET mirrors POST) | All cookie variants |
| `GET /logout?variant=<v>` | Convenience redirect (GET mirrors POST) | All cookie variants |
| `POST /login?variant=<v>&user=<u>` | Sets appropriate auth cookie for variant | All cookie variants |
| `POST /logout?variant=<v>` | Clears auth for variant | All cookie variants |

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

---

## E2E vs unit/integration split

### Covered by these E2E specs

- Full UX flows from the extension side panel to the demo app and back.
- Per-origin permission grant/revoke lifecycle.
- Profile capture → switch → snapshot round-trip (observable from the app).
- The five §13.6 correctness scenarios as observable browser behaviour.
- storageState JSON shape (cookies + origins/localStorage fields).
- The §13.7 capstone: using exported storageState to authenticate a fresh context (cookie, localStorage, and SSO variants).
- Paywall/upsell milestone: save 4th profile → upgrade view.
- Pro-gated export targets redirect free users correctly.
- Theme toggle, dark mode applied, telemetry default off, "show welcome again".

### Left to unit / integration tests (`tests/`)

- `cookieService` field mapping (name, value, domain, path, expiry, flags).
- JSON compatibility with specific predecessor formats (EditThisCookie, Cookie-Editor, etc.).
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
- Puppeteer/Selenium/cURL export output format correctness (exact code syntax).
