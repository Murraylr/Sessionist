# Sessionist test suite

This is a **spec-by-test** suite. The app is currently a skeleton whose service
functions throw `NotImplementedError`. Each test encodes the *contract* a feature
must satisfy, derived from the PRD and pinned in [`CONTRACTS.md`](CONTRACTS.md).

The invariant the suite is built on:

> A test fails against the stub (cleanly — `NotImplementedError` or an
> assertion, never an import/setup error), passes only against a correct
> implementation, and fails again if the implementation is wrong or an edge case
> is unhandled.

So today most tests are **red by design**. They turn green as each feature is
implemented. When the whole suite is green, every PRD contract is satisfied.

## Layers

| Layer | Where | Runner | Status now |
|---|---|---|---|
| Unit + integration (extension + worker) | `tests/**` | Vitest (`npm test`) | ~370 green / ~738 red-by-design |
| Backend contract tests (Team P2) | `backend/Sessionist.Api.Tests/**` | `dotnet test` | 2 green / 38 red-by-design |
| End-to-end | `e2e/**` | Playwright (`npm run test:e2e`) | red until features + a browser |

## Running

```bash
npm test                 # vitest unit + integration (jsdom)
npm run test:coverage    # + V8 coverage report
npm run test:watch
dotnet test backend/Sessionist.Api.Tests/Sessionist.Api.Tests.csproj
npm run build && npm run test:e2e   # Playwright (needs the built extension + a browser)
```

## How it works

- **`harness/fakeChrome.ts`** — a realistic in-memory `chrome.*` fake
  (cookies with domain/url/partition matching, storage, permissions, tabs,
  `scripting.executeScript` that actually runs the injected function against a
  tab's web storage, runtime messaging, sidePanel). It supports fault injection
  (`control.setFailure({...})`) to test failure paths. Installed as the global
  `chrome` and reset before every test.
- **`harness/factories.ts`** — `makeCookie`/`makeProfile`/`makeSnapshot`/…
- **`setup.ts`** — installs the fake chrome, a fresh `fake-indexeddb` per test,
  and jest-dom matchers; resets all shared state in `beforeEach`.
- WebCrypto (`crypto.subtle`, Ed25519, AES-GCM, PBKDF2, HMAC) is the real Node
  implementation, so crypto and the worker↔extension license interop are tested
  against real cryptography.

## Coverage by PRD section

| PRD | Area | Tests |
|---|---|---|
| §9.1 | Cookie editor (CRUD, lock, CHIPS, JSON/Netscape import-export) | `tests/cookies` |
| §9.2 / §13.6 | Capture, transaction-like switch, snapshots, the 5-scenario correctness matrix | `tests/profiles` |
| §9.3 / §9.4 / §13.7 | Playwright storageState + Puppeteer/Selenium/cURL + redaction | `tests/export` |
| §13.5 / §13.4 | AES-GCM (IV/AAD), keys, PBKDF2, IndexedDB, encrypt-at-rest, settings | `tests/crypto`, `tests/storage` |
| §9.6 / §14.1 | Per-origin permission UX (request/list/revoke, never wildcard) | `tests/permissions` |
| §13.8 / §11 | Ed25519 mint↔verify interop, tamper/expiry, entitlements, Stripe webhook HMAC | `tests/licensing`, `tests/worker` |
| §15 / §13.1 / §13.3 | Telemetry opt-in, router dispatch, sender validation, error sanitization | `tests/telemetry`, `tests/background` |
| §9.5 / §10 / §9.8 / §11 | All views, hooks, store, onboarding, theme, gating | `tests/ui` |
| §9.7 / §13.10 | Team auth, zero-knowledge sync, vaults/roles/revocation | `tests/team`, backend |
| §9.6 / §13.2 / §14 | Manifest permission posture | `tests/manifest` |

## Trust basis

Every red group was independently verified by implementing the feature in a
throwaway git worktree and proving the tests go green; the already-green groups
were mutation-tested (representative bugs introduced and confirmed caught).
Weak/tautological tests found in that process were strengthened, and the genuine
gaps were filled. See `CONTRACTS.md` for the exact behavioural contracts.
