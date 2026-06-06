# Sessionist

> Save, switch, and export browser session identities — the missing power-tool for testing as different users.

A Manifest V3 browser extension for developers and QA engineers. Cookie editor,
session profiles, and Playwright `storageState` export. See
[`sessionist-prd-v1_5.md`](sessionist-prd-v1_5.md) for the full product spec.

> **Status: skeleton.** Every feature has a wired entry point and the project
> builds, but service logic is stubbed (`NotImplementedError`). No behaviour yet.

## Stack

- **Extension:** [WXT](https://wxt.dev) (Vite), TypeScript strict, React + Tailwind, Zustand. MV3, Side Panel first.
- **Checkout/licensing:** Cloudflare Worker (`worker/`) — Stripe Checkout + Ed25519 license minting, verified offline.
- **Team backend (P2):** ASP.NET Core / .NET 10 Minimal API (`backend/`) — zero-knowledge sync, stubbed until validated.

## Getting started

```bash
npm install        # installs deps + runs `wxt prepare`
npm run dev        # Chrome dev build with HMR
npm run dev:firefox
npm run build      # production build -> .output/
npm run compile    # typecheck only (tsc --noEmit)
npm run lint       # eslint
npm run format     # prettier --check (use format:write to fix)
npm test           # vitest unit + integration suite
npm run test:coverage
npm run test:e2e   # Playwright E2E (needs `npm run build` first + a browser)
```

### Tests

The repo ships a **spec-by-test** suite (~1100 vitest + 40 .NET + 43 Playwright
specs) that encodes the PRD contract for every feature. It is **red by design**
on the skeleton — each test goes green only when its feature is implemented
correctly, and fails again if an implementation is wrong or an edge case is
unhandled. When the whole suite is green, the app meets the PRD. See
[`tests/README.md`](tests/README.md) for layout, the fake-`chrome` harness, and
per-PRD-section coverage; [`tests/CONTRACTS.md`](tests/CONTRACTS.md) is the
behavioural source of truth.

CI (`.github/workflows/ci.yml`) runs compile + lint + format + build for the
extension, typecheck for the worker, and `dotnet build` for the backend. Use
`npm ci` (not `npm install`) for reproducible installs.

Load the unpacked extension from `.output/chrome-mv3/` (or use `npm run dev`,
which launches a browser with it installed).

Copy `.env.example` to `.env` and fill in the license public key / worker URL.

## Layout

```
src/
  entrypoints/          WXT entry points
    background.ts         MV3 service worker — message router
    sidepanel/            primary UI (React); opens on toolbar click
    popup/                compact UI (P1)
  types/                models (PRD §13.11) + message protocol + envelope
  lib/                  messaging, error markers, redacting logger
  background/router.ts  single dispatch point for all UI requests
  services/             one folder per capability (see map below)
    capture/pageScript.ts   page-context web-storage fns injected via
                            chrome.scripting.executeScript (no content script)
  state/store.ts        Zustand UI store
  ui/                   App shell, hooks, views, components
worker/               Cloudflare Worker (checkout + license minting)
backend/              .NET 10 Team backend (P2)
```

Web storage (localStorage/sessionStorage) is read/written by injecting a
function into the active, granted tab — there is **no persistent content script**
and **no install-time host permission** (host access is requested per-origin at
runtime). Verify: the built `manifest.json` has no `host_permissions`.

## PRD feature → entry point map

| PRD section | Feature | Entry point |
|---|---|---|
| §9.1 | Cookie editor (free) | [`services/cookies/`](src/services/cookies), [`CookieEditorView`](src/ui/views/CookieEditorView.tsx) |
| §9.2 | Session profiles / switch | [`services/profiles/`](src/services/profiles), [`ProfilesView`](src/ui/views/ProfilesView.tsx) |
| §9.3 | Playwright export (P0) | [`playwrightExport`](src/services/export/playwrightExport.ts), [`ExportView`](src/ui/views/ExportView.tsx) |
| §9.4 | Puppeteer/Selenium/cURL (P1) | [`services/export/`](src/services/export) |
| §9.5 | Search-intent onboarding | [`OnboardingView`](src/ui/views/OnboardingView.tsx) |
| §9.6 | Permission UX | [`permissionService`](src/services/permissions/permissionService.ts), [`SiteAccessView`](src/ui/views/SiteAccessView.tsx) |
| §9.7 | Team sync & vaults (P2) | [`services/team/`](src/services/team), [`TeamView`](src/ui/views/TeamView.tsx), [`backend/`](backend) |
| §9.8 | Encryption / telemetry / theme | [`services/crypto/`](src/services/crypto), [`services/telemetry/`](src/services/telemetry), [`SettingsView`](src/ui/views/SettingsView.tsx) |
| §11 | Tiers / paywall / Pro unlock | [`UpgradeView`](src/ui/views/UpgradeView.tsx), [`entitlementService`](src/services/licensing/entitlementService.ts) |
| §13.4 | Storage architecture | [`services/storage/`](src/services/storage) |
| §13.8 | Payments & licensing | [`services/licensing/`](src/services/licensing), [`worker/`](worker) |
| §13.11 | Data model | [`types/models.ts`](src/types/models.ts) |

## Conventions

- Service functions are stubs that throw `NotImplementedError` — replace as features land. Types are real.
- Never log or transmit cookie/storage/profile values (PRD §14.3 / §15).
- Minimum install-time permissions; host access requested at runtime (PRD §9.6).
- Core is **source-available, not OSI-permissive** (PRD §12.4): `LICENSE` is
  FSL-1.1-Apache-2.0. The exact choice (BSL/FSL/PolyForm) is still open (§18).
- `settingsRepository` is implemented (not a stub) because onboarding routing,
  theming, and the telemetry opt-in depend on it to make the skeleton runnable.
