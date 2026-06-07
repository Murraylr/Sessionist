# Sessionist — Product Requirements Document
### Session & Cookie Profile Manager for QA Engineers and Web Developers

| | |
|---|---|
| **Status** | v1.5 — Playwright/IndexedDB nuance, Pro packaging, one-time launch seeding, source-available wording, and Team emphasis refined over v1.4 |
| **Owner** | Murray le Roux (solo founder / builder) |
| **Last updated** | 2026-06-05 |
| **Name** | **Sessionist** (pending final trademark + Chrome Web Store search-collision check before public listing) |
| **Distribution** | Chrome Web Store first (Chromium: Chrome, Edge, Brave, Arc), Firefox Add-ons fast-follow; organic search first — **no paid ads, outbound, or ongoing founder-led marketing** |
| **One-line pitch** | Save, switch, and export browser session identities — the missing power-tool for testing as different users. |

---

## 1. Executive summary

Sessionist is a Manifest V3 browser extension for developers and QA engineers who need to test web apps as different users without repeatedly logging in, deleting cookies, or rebuilding authentication state in test automation.

The product lets users capture a browser session identity for the active site as a named **profile**, including cookies, `localStorage`, and `sessionStorage` where technically supported. Users can switch between profiles, restore profiles, snapshot the current state before changes, and export a saved profile into automation-ready formats — with **Playwright `storageState` export included in MVP** because it is the clearest professional value hook. MVP Playwright export is positioned honestly: it works for apps whose reusable auth state is represented by cookies and/or `localStorage`; IndexedDB-backed auth is gated by the pre-build spike.

The market opening is not simply that one incumbent disappeared. The better read is: the Manifest V2 transition and the disruption around legacy cookie editors created search demand, user confusion, and trust gaps. Older cookie tools, clones, MV3 migrations, and tab-session managers exist, but there is still room for a trustworthy, developer/QA-native product that goes beyond raw cookie editing into **session identity management** and **test automation export**.

**The strategic bet:** the cookie-editing job is a commodity users expect for free; it is the acquisition channel. Monetizable value lives one layer up, in session-profile scale, Playwright-centric workflows, local power tools, security conveniences, and eventually team sharing if demand is proven. Sessionist gives the commodity away to win ranking and reviews, then charges for workflows that save paid professionals real time.

---

## 2. Strategic context & the core bet

### 2.1 Why this, why now

- **The MV2 transition created disruption and search intent.** Manifest V2 was disabled for normal Chrome users by Chrome 138, with the enterprise policy removed in Chrome 139. This disrupted legacy extension categories and sent users looking for replacements.
- **The EditThisCookie story is now a trust-and-continuity story, not a blank-space story.** The original legacy extension was disrupted by the MV2 transition, but newer V3 listings and lookalikes exist. Sessionist should not claim the field is empty. It should win by being the credible, transparent, developer-focused alternative.
- **The successor field is still shallow on workflow quality.** Many tools solve raw cookie editing only. Few are designed around testing as named identities, exporting browser auth into Playwright, and sharing test-account state safely.
- **The window is real but closing.** This is a 2026 opportunity, not an evergreen monopoly. Speed to a credible, trustworthy v1 matters more than feature completeness.

### 2.2 The income logic

Revenue = `installs × activation × paid conversion × price × retention`.

Under the no-paid-ads / no-outbound / no-ongoing-marketing constraint, each term is constrained. The product deliberately optimizes the few levers still available.

| Lever | Constraint | Design response |
|---|---|---|
| **Installs** | Organic search first; one-time launch seeding allowed | Free tier must fully win the cookie-editing job → strong reviews → Web Store ranking → compounding organic installs. Store listing targets orphan/replacement and dev workflow queries; a one-time GitHub/Show HN/dev.to launch artifact seeds initial awareness without becoming an ongoing marketing job. |
| **Activation** | Users must reach value quickly | First-run guides the user to capture the current site as a profile and export to Playwright if relevant. |
| **Conversion** | Extension free→paid is realistically low | Target professional developers and QA engineers with high time-value and expensable budgets. Free wall sits just past a casual user’s natural session count. |
| **Price** | Little pricing power in commodity cookie editing | Charge for session-profile scale, project/environment organization, bulk tools, advanced exports, passphrase lock, larger local vault handling, and team workflows — never for core cookie editing. |
| **Retention / LTV** | Solo founder cannot run heavy churn ops | Individual Pro is one-time to reduce churn ops. Recurring revenue is concentrated in Team seats, but only after product demand is proven. |

**The near-term business is Pro for local developer/QA power users.** Team is the long-term upside, not the first business thesis. A small number of QA teams can outweigh thousands of one-time consumer purchases, but shared vaults only matter if Sessionist first earns organic installs, repeat professional usage, and Pro conversion.

**Goal honesty (decide this, do not hedge it).** The revenue model in §11.3 caps the realistic outcome at roughly $30–60k/year even in the bull case, and the binding constraint producing that ceiling is distribution, not the product. Two coherent goals exist, and they imply different designs:

- **(A) "Most income."** Then the strict no-marketing constraint must be relaxed to allow **one-time community seeding**: a public GitHub repo, a high-quality Show HN / dev.to launch post about "stop hand-coding login in your E2E tests," and perhaps one Product Hunt-style launch. This is not an ongoing content engine; it is a launch artifact that developers can circulate themselves.
- **(B) "A trustworthy tool I'd use, small passive income, and a credibility/portfolio asset."** A perfectly good goal — but then optimize for build enjoyment, a clean source-available artifact, and low ongoing ops, and stop treating Team MRR as the point.

Pick one explicitly before the build. The rest of this document assumes (A) with one-time launch seeding allowed, unless decided otherwise.

---

## 3. Problem statement

Developers and QA engineers constantly need to act as **multiple identities** against the same application: admin vs. standard user, read-only vs. editor, customer A vs. customer B, or the same role across dev/staging/prod.

Today they do this by:

- Manually editing or deleting cookies and re-logging in.
- Juggling incognito windows and separate Chrome profiles.
- Rebuilding login flows in Playwright or other test tools when the browser already has a valid authenticated state.
- Sharing test-account credentials over Slack, docs, or password managers and each re-logging in independently.
- Losing a useful session while trying to switch accounts or clear state.

Existing extensions usually address only one slice: raw cookie editing, tab/window restoration, or multi-account browsing. No strong, privacy-respecting, MV3-native product is clearly positioned around the developer/QA workflow of **capture → switch → snapshot → export → eventually share**.

---

## 4. Target users & personas

**Primary — “QA Quinn” (QA / test automation engineer).** Maintains a stable of test accounts across roles and environments. Needs reliable profile switching, automation export, and eventually team sharing. Strong willingness to pay if the product saves repetitive login/setup time.

**Primary — “Dev Dana” (full-stack / frontend developer).** Debugs auth, multi-tenant, and permission bugs. Needs to reproduce “what the user sees” quickly and turn the current browser auth state into a local repro or Playwright fixture. Most likely to buy Individual Pro.

**Secondary — “Orphan Oscar” (former EditThisCookie / Cookie-Editor user).** Arrives via search looking for a cookie editor or replacement. May only ever use the free tier, but can drive reviews, ranking, and trust if the free experience is genuinely good.

**Explicit non-target:** growth hackers, multi-accounting operators, ban-evasion users, scraping farms, ad-fraud users, and anti-detect browser buyers. Sessionist will not market or build fingerprint spoofing, proxy-per-profile, bot evasion, anti-detect, or marketplace-account abuse features.

---

## 5. Goals & non-goals

### 5.1 Goals

1. Win a meaningful slice of “cookie editor,” “EditThisCookie alternative,” and “export cookies to Playwright” search intent with a free tier good enough to earn a 4.6★+ rating.
2. Convert professional users to paid via session-profile scale, automation export, bulk tools, passphrase lock, and eventually team sharing.
3. Make Playwright auth reuse a first-class MVP workflow, not a later add-on.
4. Be the most trustworthy tool in the category: local-first, ad-free, minimal permissions, clear privacy policy, no remote code, and optional zero-knowledge sync later.
5. Treat Team as a later upside path, only after install, repeat usage, and Pro-conversion demand are validated.

### 5.2 Non-goals

- No anti-detect browser, fingerprint spoofing, proxy-per-profile, or ban-evasion positioning.
- No mobile. Chrome on Android does not support normal extensions, so mobile is out of scope.
- No general-purpose tab/session-window manager. Sessionist manages identities, not browsing workspaces.
- No ongoing founder-run content marketing, paid ads, or outbound. One-time launch seeding is allowed: public repo, Show HN/dev.to-style launch post, Product Hunt-style launch, and narrowly relevant community announcement.
- No claim that session switching can restore every possible browser/app state. MVP supports explicit stores only and must communicate limitations honestly.

---

## 6. Success metrics

**North Star:** weekly session-profile switches per active user.

This measures the core value moment: users trust Sessionist enough to swap identities repeatedly.

### Supporting metrics & targets

| Metric | 90-day target | 12-month target |
|---|---:|---:|
| Organic installs, cumulative | 5,000 | 50,000+ |
| Activation: saved ≥1 profile in first session | ≥35% | ≥45% |
| Playwright export usage among activated dev/QA users | ≥10% | ≥20% |
| Web Store rating | ≥4.6★ | ≥4.6★ |
| Free → Individual Pro conversion among activated users | ≥1% | 1.5–2% |
| Team accounts with ≥2 seats | First 1–3 | 25–75 |
| Median Team seats per account | — | 4–6 |
| Monthly recurring revenue from Team | — | $1.5k–$6k |

### Kill / pivot signals

- If cumulative installs stall below ~1,000 at 90 days **with** a 4.5★+ rating and a correctly optimized listing, the search-demand assumption is likely wrong.
- If activation is below 25%, onboarding or product clarity is failing.
- If Playwright export usage is low among developer/QA users, the automation-export positioning may be weaker than assumed.
- If Pro conversion is below 0.5% after activation and pricing/packaging tests, Team should not be built yet.

### Pre-build validation gate

Before committing to the full MVP, complete a lightweight validation pass:

1. Chrome Web Store search audit for `cookie editor`, `EditThisCookie`, `session manager`, `profile switcher`, `export cookies`, and `Playwright cookies`.
2. Trademark and Chrome Web Store search-collision check for “Sessionist.”
3. Keyword-volume and intent check for replacement and automation-export queries.
4. Current competitor feature matrix based on live listings, not historical assumptions.
5. Optional landing page or GitHub repo page to test whether “cookie editor + Playwright storageState export” gets developer interest.

---

## 7. Competitive landscape & differentiation

| Competitor | What it is | Weakness / opening |
|---|---|---|
| **EditThisCookie legacy + V3 successors/lookalikes** | Known cookie-editor brand disrupted by MV2 transition, with newer listings and lookalikes now present | Search and trust confusion remain. Sessionist should not claim no successor exists; it should win on transparency, MV3-native UX, and developer workflow. |
| **Cookie-Editor (Moustachauve)** | Open-source, clean cookie editor | Strong free competitor for raw cookie editing. Sessionist must be a superset through profiles, snapshots, and Playwright export. |
| **Ad-laden / clone cookie editors** | Various cookie tools with unclear trust posture | Ads, dark patterns, alarming permissions, and weak privacy posture create room for a trust-first alternative. |
| **Session Buddy / Tab Session Manager** | Tab/window session savers | Save tabs/windows, not authenticated identities. Different job. |
| **Session-profile switchers (e.g., SwitchSession, SessionHub)** | Extensions that save named session profiles (cookies + localStorage) and switch between them, often free-N-then-Pro, explicitly pitched at dev/QA | **This is the Pro tier, already shipping.** Profile switching is *not* a differentiator on its own; it is contested. The wedge must be Playwright export + trust + (later) team, not switching as such. |
| **SessionBox / GoLogin / Sendwin / AdsPower** | Multi-account / container tools; most also ship one-click team session sharing without password sharing | **This is the Team feature, already shipping** — in an anti-detect/multi-accounting frame. The capability is not novel; the defensible angle is the developer/QA framing and trust posture, not the existence of shared sessions. Avoid anti-detect positioning. |
| **Chrome profiles / incognito** | Native browser options | Useful but heavyweight; no named test identity profiles, automation export, bulk cookie edit, or team workflow. |
| **Playwright built-in auth tooling** | Developer can manually save auth state from tests | Powerful but requires writing setup flows. Sessionist bridges the browser session a developer already has into Playwright faster. |

**What the competitive read means.** The two layers Sessionist plans to *monetize* — profile switching (Pro) and team session sharing (Team) — already ship in the market. Switching as a capability is commoditized by tools like SwitchSession; team session sharing is commoditized (in an anti-detect frame) by GoLogin/SessionBox. The one job none of these tools serve is bridging a developer's live browser auth into their test suite. That is the uncontested ground, and it should be the sharp point of the spear.

### Defensible wedge, in priority order

1. **Playwright auth bridge.** One-click `storageState` export from the session you already have in the browser. Dev-native, high willingness-to-pay, owns search intent (`export cookies playwright`, `playwright storageState extension`) that the anti-detect/multi-account incumbents structurally ignore. **This is the differentiator; lead with it.**
2. **Trust.** Local-first, ad-free, minimal permissions, no remote code, clear privacy posture, source-available core (see §12.4 — not OSI-permissive).
3. **Transaction-like switching with safety snapshots.** Table stakes against SwitchSession et al.; win on reliability + recoverable snapshots + honest limitations, not on the existence of switching.
4. **Developer/QA session identities, not just cookies.** Capture, label, restore explicit browser stores as named test identities, organized by project/environment.
5. **Team-shared encrypted vaults.** Long-term paid moat *in the dev/QA framing specifically* — the capability exists elsewhere, so the moat is workflow fit + trust, not novelty. Only after demand is proven.

---

## 8. Product principles

1. **The free editor is sacred.** Never degrade or paywall core cookie editing; it is the acquisition and review engine.
2. **Local-first, prove it.** Default to zero network egress. Sync is opt-in and zero-knowledge when built.
3. **Minimum viable permissions with explicit UX.** Every permission costs install conversion and review scrutiny. Request host access only when a user acts on a site, and explain why.
4. **A value moment in under 30 seconds.** Install → grant access for current site → capture profile or import cookies → switch or export.
5. **Safety before cleverness.** Snapshot before destructive changes. Make recovery obvious.
6. **Do not overpromise session completeness.** Clearly distinguish supported stores from unsupported app/browser state.
7. **Do not build the multi-accounting product.** Resist features that pull toward anti-detect, evasion, or abuse markets.

---

## 9. Functional requirements

Priority definitions:

- **P0** = MVP / launch-blocking.
- **P1** = fast-follow, likely to drive paid conversion.
- **P2** = team revenue engine.

### 9.1 Cookie editor — free forever (P0)

- View, search, filter, add, edit, and delete cookies for the active tab’s domain and related domains.
- Edit supported fields: name, value, domain, path, expiry, `Secure`, `HttpOnly`, `SameSite`, and partition key where available through browser APIs.
- Bulk select/delete and “delete all for this site.”
- Protect/lock specific cookies from deletion inside Sessionist operations.
- Import/export cookies as JSON compatible with common cookie-editor formats.
- Netscape `cookies.txt` import/export is P1 unless needed for first-launch parity.
- Side Panel UI for the main editor.
- Compact popup is P1 unless it becomes necessary for review/usefulness.

**Acceptance:** a user can replace a daily cookie-editing workflow with no paid prompt blocking core cookie editing; exported JSON round-trips without data loss for supported fields.

### 9.2 Session profiles (P0 free-limited, P1 unlocked)

- Capture current session state for the active site as a named **profile**.
- MVP capture scope:
  - Cookies for the active site / granted origin.
  - `localStorage` for the active origin via injected script.
  - `sessionStorage` for the active tab/origin via injected script, with clear limitations.
- **IndexedDB capture — decision gated on the validation spike, not deferred by default.** Many modern SPAs store auth tokens in IndexedDB. If switching ignores it, the switch silently half-works and reviews suffer — the exact quality failure the SEO thesis cannot afford. The pre-build spike (§17) must check *where auth actually lives* in 3–5 representative target apps. If they rely on cookies/localStorage, IndexedDB stays P1. If any rely on IndexedDB, either pull IndexedDB capture into MVP for those cases, or narrow the launch positioning explicitly to cookie/localStorage-auth apps. Do not promise general switching and quietly omit the store that breaks it.
- One-click **switch** should behave as a transaction-like operation, not a true atomic browser transaction:
  1. Confirm the target profile.
  2. Create a pre-switch snapshot of the currently supported state.
  3. Clear supported current state for the active site/origin.
  4. Apply the selected profile.
  5. Reload the active tab.
  6. Surface success/failure per store.
- Restore a profile without clearing current state: additive apply.
- Organize profiles by project, environment, tags, and domain/origin.
- Free limit: up to **3 saved profiles** total — but note this directly tensions the North Star (weekly switches = habit). A QA engineer's natural set (admin/user/readonly × dev/staging/prod) exceeds 3 immediately, so the wall can land *before* the switching habit forms, reading as "crippled" rather than "worth paying for." Calibrate deliberately: prefer gating the upsell on a **usage milestone** (e.g., Nth successful switch, or attempting profile 4 *after* the habit is established) over a hard block at save #4, and treat the exact number as an A/B tunable once install volume allows. Switching itself among saved profiles is never throttled.
- Pro: unlimited profiles subject to local storage/quota constraints.

**Known limitations to communicate in product:**

- Session switching cannot guarantee full application identity reset for state held in IndexedDB, Cache Storage, service workers, memory-only auth, browser profile data, third-party iframes, or multiple open tabs.
- **Captured sessions are point-in-time.** For apps using short-lived access tokens with single-use refresh-token rotation, or device/IP-bound sessions, a captured profile may expire within minutes or fail to validate from another machine. Frame this honestly as "re-capture when expired" — which is the normal Playwright `storageState` workflow anyway (see §9.3), not a defect.
- `sessionStorage` is tab-specific and may not behave like persistent auth state.
- Multi-tab sessions can race against switch operations; MVP operates on the active tab and granted origin first.
- Some auth flows may require page reload, hard refresh, or manual logout depending on the app.

**Acceptance:** switching between two logged-in identities on a representative test app takes ≤2 clicks after setup, applies supported stores correctly, reloads the active tab, and always leaves a recoverable pre-switch snapshot.

### 9.3 Playwright export — MVP (P0)

- Export any saved profile as a Playwright `storageState` JSON file where supported profile data maps cleanly to Playwright’s model.
- MVP export scope:
  - Cookies.
  - `localStorage` origins.
  - IndexedDB only if the pre-build auth-storage survey pulls target-site IndexedDB capture into MVP.
- Positioning must be precise: MVP export works for apps whose reusable auth state is represented by cookies and/or `localStorage`. It is not universal Playwright auth export unless IndexedDB capture is included.
- Playwright’s own auth reuse model can cover cookies, local storage, and IndexedDB-based authentication when captured through Playwright APIs. Sessionist must not imply parity with Playwright’s full browser-context capture unless it captures the same stores.
- Playwright does not normally persist browser `sessionStorage` as part of the standard `storageState` convenience flow. Sessionist may provide a separate helper snippet for `sessionStorage` as P1 if users need it.
- Provide copy-to-clipboard and download-as-file.
- Include basic redaction/preview warnings so users do not accidentally share secrets.

**Acceptance:** a generated Playwright `storageState` file can be used by a Playwright test fixture to authenticate against the same app without manually re-running the login flow, assuming that app’s auth state is represented by supported exported stores.

### 9.4 Additional automation export — Pro / fast-follow (P1)

- Puppeteer: `page.setCookie(...)` or equivalent browser-context setup.
- Selenium: `driver.add_cookie(...)` for Python and JS.
- cURL: `-b "k=v; ..."` cookie header output.
- Playwright code snippet in addition to raw `storageState` JSON.
- Obfuscate/redact option for sharing snippets safely.

**Acceptance:** exported snippets run with minimal editing for common test setups.

### 9.5 Search-intent onboarding (P0)

- Empty-state copy addresses replacement users without overclaiming: “Coming from EditThisCookie or another cookie editor? Import your cookies here.”
- First-run offers import from common cookie-editor JSON formats.
- First-run also offers “Export current login to Playwright” for developer/QA users.
- No signup required.

**Acceptance:** an exported JSON file from common predecessor tools imports cleanly, and a developer can reach either “edit cookies” or “export to Playwright” in under 30 seconds after granting site access.

### 9.6 Permission UX (P0)

- Do not request `<all_urls>` at install.
- Install-time permissions should be limited to the minimum required extension APIs, such as `cookies`, `storage`, `sidePanel`, `scripting`, `activeTab`, and optional host permissions where appropriate.
- When a user acts on a site, show an explicit permission step:
  - “Allow Sessionist to manage cookies and supported session storage for `example.com`?”
  - Explain that access is used only for that site unless they grant more.
- Store granted origins and show them in a “Site access” settings screen.
- Provide revoke/remove access affordances.
- If a user declines permission, show a graceful explanation and keep the extension usable for already-granted sites/imported files.

**Acceptance:** a first-time user understands why site access is needed before granting it, and can inspect/revoke granted origins later.

### 9.7 Team sync & shared vaults (P2 — Team, revenue engine)

- Account creation via Google OAuth and email magic link.
- Zero-knowledge encrypted cloud sync of profiles across a user’s own devices.
- Shared vaults where members publish/consume shared session profiles, encrypted under a team key.
- Roles: owner, admin, member/read-use.
- Per-vault access controls.
- In-product invite flow: “Share this profile with your team → invite teammates by email.”
- Seat-based billing.
- Audit log for shared profile create/update/use events, without storing plaintext session contents.

**Important security limitation:** zero-knowledge sync prevents Sessionist’s server/founder from reading session data. It does **not** prevent an authorized teammate from using, copying, or exporting a decrypted profile on their own device. Revocation prevents future access to newly rotated/shared material; it cannot claw back session data already decrypted, exported, or copied.

**Acceptance:** server stores only ciphertext; a teammate can use a shared session profile after local decryption; revocation and key rotation prevent future decryption of newly shared or rotated material.

### 9.8 Cross-cutting (P0 unless noted)

- Light/dark theme is P1 unless launch UX requires it.
- Local encryption at rest for profile blobs via WebCrypto AES-GCM.
- Optional passphrase lock is P1.
- Telemetry is opt-in, event-level only, and must never transmit cookie values, storage values, session contents, or profile blobs.
- Error states must be explicit: show which store failed to capture/apply/export.

---

## 10. Key UX flows

1. **Replacement import:** install → open side panel → “Import from cookie editor” → select JSON → cookies appear → edit as before. Value in under 30 seconds, no signup.
2. **Site permission:** user clicks “Capture session” or “Edit this site” → Sessionist requests access for the current origin → user grants → operation continues.
3. **Capture & switch:** on a logged-in app, save session as “admin” → log in as another user → save as “customer” → switch back to “admin” → Sessionist snapshots current state, applies supported stores, and reloads.
4. **Export to Playwright:** select profile → “Export → Playwright storageState” → download `storageState.json` → use in test fixture.
5. **Hit the wall:** attempt to save a 4th profile → inline upsell for unlimited profiles, advanced exports, passphrase lock, and bulk tools → one-time purchase → instant unlock.
6. **Share to team:** after validation only → “Share profile” → invite teammates → teammates install → join vault → use shared identity.

---

## 11. Monetization & pricing

### 11.1 Tiers

| Tier | Price | Includes | Rationale |
|---|---|---|---|
| **Free** | $0 | Full cookie editor, JSON import/export, up to 3 session profiles, pre-switch snapshots, Playwright `storageState` export for saved profiles | Acquisition + trust + dev/QA activation. Playwright export in free/MVP helps prove the wedge and win reviews. |
| **Pro** | **$29 one-time** (lifetime for this major version) | Unlimited profiles, project/environment profile sets, saved export presets, bulk export, Puppeteer/Selenium/cURL exports, redacted sharing snippets, passphrase lock, larger local vault handling, stronger project organization | One-time utility pricing improves conversion and avoids churn ops. Monetizes Dev Dana after the free Playwright wedge proves value. |
| **Team** | **$7 / seat / month billed annually**; monthly $9/seat | Everything in Pro + encrypted cloud sync, shared vaults, roles, audit log, invite flow | Recurring revenue engine after demand is proven. Monetizes QA Quinn’s team. |

### 11.2 Pricing notes

- Core cookie editing remains free forever.
- Playwright `storageState` export is included in MVP/free because it is the clearest differentiator and validation signal. Free export is limited by the free profile cap; Pro monetizes scale, organization, bulk export, saved presets, advanced framework exports, and security/power-user workflows.
- Pro monetizes scale, convenience, advanced exports, local security, and power-user workflows.
- Team monetizes collaboration and sync, not basic local utility.
- Payment uses Stripe-hosted Checkout for Pro and Stripe Billing for Team.

### 11.3 Directional revenue model

Assumptions are ranges, not forecasts.

| Scenario | 12-mo installs | Activation | Pro conversion | Pro one-time revenue, cumulative | Team accounts × seats | Team MRR |
|---|---:|---:|---:|---:|---:|---:|
| **Bear** | 8,000 | 30% | 0.7% | ~$490 | 1 × 3 | ~$60 |
| **Base** | 50,000 | 40% | 1.5% | ~$8,700 | 20 × 4 | ~$560 |
| **Bull** | 120,000 | 45% | 2% | ~$31,000 | 75 × 5 | ~$2,600 |

The realistic path to meaningful income is maximizing activated organic installs first, converting a small percentage of professionals to Pro second, and building Team only if the product proves repeated professional use and collaboration demand. Team is upside, not the near-term dependency.

---

## 12. Go-to-market = the product

Because there is no paid, outbound, or ongoing founder marketing, GTM is **store-listing SEO + product loops + one-time launch seeding**.

### 12.1 Store positioning

- **Store title:** “Sessionist — Cookie Editor, Session Manager & Playwright Export for Devs/QA.”
- **Target queries:** `editthiscookie alternative`, `editthiscookie replacement manifest v3`, `cookie editor`, `cookie editor chrome`, `export cookies playwright`, `playwright storageState extension`, `save browser session extension`, `switch login session chrome`.
- **Description:** front-load the trust story, cookie editor parity, and Playwright export.
- **Screenshots:** show cookie editor, saved profiles, switch flow with pre-switch snapshot, and Playwright export.

### 12.2 Review flywheel

- Prompt for a review only after a success moment, such as:
  - 5th successful profile switch.
  - Successful Playwright export.
  - Successful import and edit session.
- Never prompt on install.
- Never block functionality with review prompts.

### 12.3 Product loops

- **Import loop:** replacement users import from old cookie tools.
- **Activation loop:** profile switching creates repeated usage.
- **Developer loop:** Playwright export creates word-of-mouth among devs and QA engineers.
- **Team loop:** shared vault invitations create seat expansion after P2, if collaboration demand is proven.

### 12.4 Source-available core (not OSI-permissive)

Publish the cookie editor and local session capture/switch client as **source-available** under a license that grants inspection but **denies competing redistribution** — e.g., Business Source License (BSL), Functional Source License (FSL), or PolyForm Noncommercial/Shield. Keep Pro entitlement, advanced paid logic, and the Team sync server closed-source.

**Why not MIT/Apache:** the category has a demonstrated cloning-with-malware problem, and §16 lists clones as a real risk. A permissive license on your *acquisition engine* hands a clone farm the right to rebrand your code, bolt on ads, and compete for your exact search terms. Source-available preserves every benefit you actually want from openness while removing the one thing that helps a competitor.

Rationale (all preserved under source-available):

- Builds trust in a sensitive category — anyone can read the code and verify local-first claims.
- Helps rank on Google for replacement queries (public repo, indexable).
- Invites issues/scrutiny from technical users.
- Differentiates from clone/adware competitors — *without arming them*.

The earlier "MIT vs Apache-2.0" question is the wrong question; the real choice is **source-available vs OSI-permissive**, and the recommendation is source-available.

---

## 13. Technical architecture

### 13.1 Extension client

- Manifest V3.
- TypeScript strict.
- Framework: WXT, using Vite under the hood.
- UI: React + Tailwind in Side Panel first.
- Popup is P1 unless needed for Web Store UX.
- State: Zustand or lightweight equivalent, hydrated from durable extension storage.
- Messaging: type-safe service worker ↔ content script ↔ UI messaging via WXT messaging or `@webext-core/messaging`.

### 13.2 Browser APIs

Use:

- `chrome.cookies`
- `chrome.storage`
- `chrome.tabs`
- `chrome.scripting`
- `chrome.sidePanel`
- `chrome.runtime`
- `chrome.permissions` / optional host permissions

Avoid for MVP:

- `chrome.declarativeNetRequest`, unless header manipulation becomes necessary.
- Broad `<all_urls>` install-time host permissions.
- Remote code.
- Obfuscated code.

### 13.3 MV3 service worker constraints

- Treat the MV3 service worker as ephemeral.
- Persist all durable state outside worker memory.
- Make operations resumable or safely retryable where possible.
- Never rely on long-lived in-memory state for profile switching or license state.

### 13.4 Storage architecture

MVP must not assume `chrome.storage.local` is enough for unlimited profiles.

- Store small metadata in `chrome.storage.local`.
- Store larger encrypted profile blobs in extension IndexedDB if profile size grows beyond safe `chrome.storage.local` usage.
- Track serialized profile size.
- Warn users before saving very large profiles.
- Show quota/storage errors clearly.
- Consider `unlimitedStorage` only when justified by real usage; if requested, explain the permission clearly.
- IndexedDB capture from target websites is separate from using extension IndexedDB as Sessionist’s own local database. Target-site IndexedDB capture remains post-MVP.

### 13.5 Local encryption

- Profile blobs encrypted at rest with WebCrypto AES-GCM.
- MVP can use a locally generated key protected by extension storage for basic at-rest protection.
- P1 passphrase lock derives a key using PBKDF2 via native WebCrypto.
- Argon2-wasm is optional later if stronger KDF requirements justify the dependency and review complexity.

### 13.6 Session capture/switch implementation

- Cookies captured through the cookies API for granted origins.
- `localStorage` and `sessionStorage` captured via injected content script on the active tab/origin.
- Switching uses a transaction-like sequence with pre-switch snapshot and per-store apply results.
- Multi-tab/session-wide coordination is not MVP; warn if other same-origin tabs are open, or offer to reload them as P1.
- **Multi-domain auth scope.** Real auth often spans several domains (`auth.example.com` + `app.example.com` + `api.example.com`) and partitioned cookies (CHIPS). Define and surface the exact origin/domain scope a profile covers; capturing only the active origin will leave SSO sessions half-applied. The `domainScope` field on `Profile` (§13.11) exists for this — make it real, not decorative.
- **Correctness test matrix (build early, it is the quality bet).** E2E-validate capture→switch→restore against at least: (a) a single-origin cookie-session app, (b) a multi-domain SSO app, (c) a localStorage-token SPA, (d) a CHIPS/partitioned-cookie case, and (e) an IndexedDB-token app (to confirm the §9.2 limitation behaves as disclosed). Each must either switch cleanly or fail loudly with a recoverable snapshot — never half-switch silently.
- Unsupported stores must be visible in UI as “not captured.”

### 13.7 Playwright export implementation

- Client-side JSON/code generation only.
- MVP output: `storageState.json` with cookies and origins/localStorage.
- Validate cookie fields against Playwright’s expected shape.
- P1: helper snippets for sessionStorage if users need it, clearly separate from native Playwright `storageState`.
- E2E tests should verify that generated state authenticates against a controlled demo app.

### 13.8 Payments & licensing

- Stripe-hosted Checkout for Pro.
- A Cloudflare Worker creates Checkout sessions and receives `checkout.session.completed` webhooks.
- Worker mints an Ed25519-signed license key.
- Extension verifies the license locally using a public key baked into the build.
- No license database required for MVP.
- **Honest framing:** because the core client is source-available, the local license check is removable by a determined user, and one key can be shared. For a $29 one-time utility aimed at honest professionals, fighting this is negative ROI — Pro is effectively an honesty model, and that is an accepted trade, not a bug. The Ed25519 signature makes keys unforgeable; it does not make the client-side gate untamperable. Do not design anti-piracy machinery around it.
- Team billing uses Stripe Billing via backend at P2.

### 13.9 Backend — Team only

Build only after validation gates are met.

- ASP.NET Core on .NET 10 LTS.
- Minimal APIs.
- PostgreSQL via EF Core/Npgsql.
- Redis optional.
- Google OAuth + email magic link.
- Short-lived JWT access + refresh.
- Stripe Billing via `Stripe.net`.
- Hosting: Fly.io for solo phase unless Azure becomes strategically necessary.

### 13.10 Zero-knowledge sync design — P2

- Client encrypts each profile/vault blob before upload.
- Server stores ciphertext only.
- Server never receives plaintext session data, master keys, or team keys.
- Team key wrapped per member using public-key encryption.
- Revocation requires key rotation for future shared material.
- Audit logs track events and object IDs, not plaintext session contents.

### 13.11 Data model

```ts
type Profile = {
  id: string;
  name: string;
  projectId?: string;
  environment?: 'dev' | 'staging' | 'prod' | 'other';
  tags: string[];
  origin: string;
  domainScope: string[];
  cookies: CookieRecord[];
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  unsupportedStores?: UnsupportedStoreNotice[];
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
};

type Project = {
  id: string;
  name: string;
};

type Vault = {
  id: string;
  name: string;
  ownerId: string;
  members: Membership[];
  encryptedKeyPerMember: Record<string, string>;
};

type Membership = {
  userId: string;
  vaultId: string;
  role: 'owner' | 'admin' | 'member';
};

type Entitlement = {
  subjectId: string;
  tier: 'free' | 'pro' | 'team';
  seats?: number;
  validUntil?: string;
};
```

---

## 14. Privacy, security & permissions

This section is a competitive weapon, not boilerplate.

### 14.1 Permission minimization

- Do not request broad host access at install.
- Use runtime host permission requests when the user acts on a site.
- Explain permissions in plain English.
- Show granted site access in settings.
- Allow users to revoke site access.

### 14.2 Web Store review posture

- Accurate privacy policy before submission.
- Disclose exactly what data is processed locally.
- State that cookie/session data is never sold, brokered, or used for advertising.
- State that cloud sync, when built, is opt-in and end-to-end encrypted.
- No remote code.
- No obfuscation.
- No misleading permission claims.

### 14.3 Sensitive data handling

- No cookie values, localStorage values, sessionStorage values, or profile blobs in telemetry.
- No automatic sync.
- No account required for Free or Pro local usage.
- Clipboard/export actions must warn users that exported files contain secrets.

### 14.4 Abuse posture

Sessionist will not add:

- Fingerprint spoofing.
- Proxy-per-profile.
- Anti-detect profiles.
- Marketplace/account ban evasion features.
- Automation designed to bypass platform rules.

---

## 15. Telemetry & analytics

Telemetry is opt-in only.

Allowed events:

- Install.
- First profile saved.
- Profile switch success/failure, without session contents.
- Playwright export used, without exported values.
- Paywall view.
- Upgrade.
- Review prompt shown.
- Team invite sent/accepted after P2.

Not allowed:

- Cookie names or values.
- Storage keys or values.
- Domains unless explicitly normalized/anonymized and necessary.
- Profile contents.
- Test-account identifiers.
- Raw URLs containing paths/query strings.

Analytics options:

- Self-hosted PostHog.
- Plausible.
- Minimal first-party event collector.

Default for MVP: telemetry off until the user opts in.

---

## 16. Risks & mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| **Competitive field is not empty** | High | Reframe from “dead incumbent” to “trust disruption + workflow gap.” Validate live listings before build. |
| **Organic demand is weaker than assumed** | High | Add pre-build keyword/store audit and 90-day kill signal. Do not build Team until demand is proven. |
| **Session switching overpromises completeness** | High | Use “transaction-like,” not “atomic.” Communicate supported/unsupported stores clearly. Always snapshot before switch. |
| **Storage quota breaks unlimited profiles** | High | Add profile-size tracking, extension IndexedDB storage, quota warnings, and an `unlimitedStorage` decision gate. |
| **Web Store review delays over cookies/storage permissions** | High | Minimal permissions, runtime host requests, accurate privacy policy, no remote code, no anti-detect positioning. |
| **Runtime permission prompts hurt activation** | Medium | Design permission UX as part of onboarding. Explain site-specific access clearly. |
| **Playwright export fails for apps using unsupported state** | Medium | Clearly say MVP export covers cookies/localStorage. Add unsupported-state notices and P1 sessionStorage helper snippets. |
| **Low free→paid conversion** | High | Keep Pro value tied to scale and power workflows. Use Playwright export as activation and proof, not the only paid feature. |
| **Team E2EE over-scopes solo founder** | Medium | Build no backend until validation gates are passed. Document revocation limitations honestly. |
| **Checkout trust gap suppresses payment** | Medium | Use Stripe-hosted Checkout and signed offline-verifiable license keys. |
| **Copycat clones listing/name** | Medium | Verified publisher, **source-available (not permissive) core** so clones can't legally redistribute, privacy positioning, trademark/name clearance. |
| **Priced layers already exist in market** | High | Profile switching (SwitchSession) and team session sharing (GoLogin/SessionBox) already ship. Lead with the uncontested Playwright auth-bridge wedge (§7); compete on reliability + trust + dev/QA workflow fit, not on the existence of switching or sharing. |
| **Goal tension: “most income” vs. “no marketing”** | Structural | Accept a bounded ceiling. Concentrate upside in organic ranking, Pro conversion, and later product-led Team invites. |

---

## 17. Roadmap & MVP cut line

### Pre-build validation — 2–5 days

Complete before full implementation:

- Chrome Web Store competitor/search audit.
- Keyword intent check.
- Trademark and search-collision check for “Sessionist.”
- Confirm import formats from common cookie-editor tools.
- **Auth-storage survey (feeds the §9.2 IndexedDB gate):** for 3–5 representative target apps, determine where auth actually lives — cookies, localStorage, IndexedDB, or memory/short-lived tokens. This decides whether IndexedDB capture must enter MVP or whether the launch positioning narrows to cookie/localStorage-auth apps.
- Build a tiny demo/export proof if needed: browser cookies/localStorage → Playwright `storageState` → authenticated test.

### MVP (P0) — target 6–10 focused weeks

Ship to Chrome Web Store.

Included:

- Free cookie editor for active site/granted origins.
- Side Panel UI.
- JSON cookie import/export.
- 3 saved session profiles.
- Capture cookies + `localStorage` + active-tab `sessionStorage` with limitations shown.
- Transaction-like profile switching.
- Pre-switch snapshots and restore.
- **Playwright `storageState` export.**
- Permission UX and site-access settings.
- Local storage/quota handling baseline.
- Privacy policy.
- Stripe-hosted checkout + signed license key if Pro unlock is included at launch.
- Basic E2E validation against a controlled test app.

Cut from MVP unless needed:

- Popup.
- Netscape `cookies.txt`.
- Puppeteer/Selenium/cURL export.
- IndexedDB capture.
- Passphrase lock.
- Command palette.
- Team sync.
- Multi-tab coordination.

### Fast-follow (P1)

- Unlimited profiles via Pro.
- Puppeteer/Selenium/cURL export.
- Playwright helper snippets.
- Netscape `cookies.txt`.
- Passphrase lock.
- Project/environment grouping polish.
- Bulk tools.
- Popup.
- Command palette.
- Same-origin multi-tab warning/reload.
- Review prompt after success.
- Target-site IndexedDB capture, if the pre-build auth-storage survey does not pull it into MVP.

### Revenue engine (P2)

Build only after demand is proven.

- Accounts.
- Zero-knowledge sync.
- Shared vaults.
- Roles.
- Audit log.
- In-product invite loop.
- Stripe seat billing.
- .NET 10/Postgres backend.

### Validation gate before P2

Proceed to Team backend only if:

- 90-day installs and activation are near target, or clearly trending there.
- Profile switching is used repeatedly by activated users.
- Pro conversion is at least directionally promising.
- Multiple users request sync/team sharing unprompted, or support requests clearly show cross-device/team collaboration pain.

If not, iterate listing, onboarding, export workflow, and Pro packaging before building backend ops.

---

## 18. Decisions log

Locked as of 2026-06-05:

1. **Name — Sessionist, pending clearance.** Brandable and on-theme, but final trademark and Web Store collision checks are required before public listing.
2. **Core licensing — source-available core (revised in v1.4).** Cookie editor and local session capture/switch client published source-available (BSL/FSL/PolyForm) — inspectable but not redistributable for competition. Pro/Team entitlement logic and sync server stay closed-source. (Was "permissive"; changed because permissive arms the clone risk in §16.)
3. **Checkout — Stripe.** Stripe-hosted Checkout + license-key unlock for Pro. Stripe Billing for Team seats at P2.
4. **Pro pricing — $29 one-time.** Optional post-launch price tests only if install volume is high enough to learn anything.
5. **Backend timing — no backend until P2.** MVP and P1 remain local/serverless except for the small Cloudflare Worker used for checkout/license minting.
6. **Playwright export — moved into MVP.** Playwright `storageState` export is now a P0 differentiator and validation signal.
7. **Session switching language — changed from atomic to transaction-like.** The product must communicate supported stores, limitations, and recovery path.
8. **Permission UX — launch-blocking.** Runtime host permission flow and site-access management are part of MVP.
9. **Storage quota strategy — launch-blocking.** Profile size tracking and storage architecture must be decided before promising unlimited local profiles.

10. **Positioning lead — Playwright auth bridge.** The contested layers (switching, team sharing) ship elsewhere; lead public framing with the test-auth bridge.
11. **IndexedDB capture — gated on the auth-storage survey.** Not auto-deferred; the spike decides MVP inclusion vs. narrowed positioning.
12. **Free profile cap — calibrate for habit.** Prefer a usage-milestone upsell over a hard block at save #4; exact number is an A/B tunable.
13. **One-time launch seeding — allowed in v1.5.** No ongoing founder-led marketing, paid ads, or outbound; a public repo and one launch artifact are allowed because the “most income” goal otherwise conflicts with distribution.
14. **Pro packaging — clarified in v1.5.** Free gets the Playwright wedge for up to the free profile limit; Pro monetizes scale, organization, bulk/advanced exports, saved presets, passphrase lock, and larger vault handling.

Still open:

- Final trademark/search-collision clearance for “Sessionist.”
- **Which source-available license** (BSL vs. FSL vs. PolyForm) for the core. (The earlier "MIT vs. Apache-2.0" question is retired — see decision #2.)
- Whether Pro unlock ships on day one or shortly after MVP if the first submission should be kept simpler.
- Whether `unlimitedStorage` is requested initially, later, or avoided through extension IndexedDB and quota management.
- Whether target-site IndexedDB capture belongs in P1, P2, or never.

---

## 19. Appendix: wording rules for public claims

Use:

- “MV3-native.”
- “Local-first.”
- “For developers and QA engineers.”
- “Export browser auth to Playwright.”
- “Transaction-like switching with recoverable snapshots.”
- “Supports cookies, localStorage, and active-tab sessionStorage in MVP.”
- “Source-available core you can inspect.”
- “Point-in-time capture — re-capture when the session expires” (for short-lived/SSO auth).

Avoid:

- “Atomic switching.”
- “Full browser session” without qualification.
- “Replaces every auth/session mechanism.”
- “EditThisCookie is dead and there are no replacements.”
- “Zero-knowledge means teammates cannot copy sessions.”
- “Unlimited profiles” without storage/quota qualification.
- “Free/open-source” phrasing that implies others may redistribute it (the core is source-available, not permissive).
- “Share durable team sessions” for apps using short-lived/SSO auth — say “share and re-capture” instead.

