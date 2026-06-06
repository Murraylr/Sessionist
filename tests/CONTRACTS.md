# Test contracts (single source of truth)

These are the cross-cutting behavioural contracts the tests encode. They are
derived from the PRD and resolve ambiguities so that independently-written test
groups (and the eventual implementation) agree. When a test needs a decision not
covered here, prefer the PRD; if still ambiguous, pick the simplest behaviour
that satisfies the PRD acceptance criteria and document it in the test.

The golden rule: **a test must fail against the current stub (NotImplementedError
or a clean assertion) and pass only against a correct implementation. A test must
fail if the implementation is wrong or an edge case is unhandled.** Never assert
that a function throws NotImplementedError (that would invert the suite).

---

## 1. Cookie JSON import/export (§9.1, §9.5)

`exportCookies(cookies)` → a JSON string of an array; each element is the
serialized `CookieRecord` (camelCase, exactly the supported fields:
`name, value, domain, path, secure, httpOnly, sameSite, expirationDate?,
hostOnly?, session?, storeId?, partitionKey?`). `JSON.parse(exportCookies(x))`
must deep-equal the input's supported fields (round-trip, no data loss).

`importCookies(json)` accepts:
- **Sessionist format** (the above).
- **EditThisCookie format**: array of objects with `name, value, domain, path,
  secure, httpOnly, expirationDate, sameSite` where `sameSite` is
  `no_restriction|lax|strict|unspecified` and there is an `id` field to ignore.
- **Cookie-Editor format**: same camelCase fields; `sameSite` may be
  `"no_restriction"|"lax"|"strict"`.
`detectFormat(json)` returns `'sessionist'|'editthiscookie'|'cookie-editor'|'unknown'`.
Malformed JSON or a non-array payload → `importCookies` throws (a normal Error),
`detectFormat` returns `'unknown'`.
Imported records are normalized to `CookieRecord` (defaults: `path:'/'`,
`secure:false`, `httpOnly:false`, `sameSite:'unspecified'`).

## 2. Cookie service (§9.1)

- `listCookies(origin)` returns cookies for the origin's registrable domain and
  related subdomains (via `chrome.cookies.getAll({ domain })`), each mapped to a
  `CookieRecord`. `locked` defaults to absent/false.
- `setCookie(cookie)` calls `chrome.cookies.set` with a correctly-constructed
  `url` (scheme from `secure`, host from `domain`, `path`), passing all supported
  fields including `partitionKey`/`storeId` when present.
- `deleteCookie({name,domain,path,partitionKey,storeId})` removes exactly that
  cookie. A cookie that is locked (tracked by the lock set) must NOT be deleted
  by `deleteCookie`/`deleteAllForSite`; attempting to delete a locked cookie is a
  no-op (or rejects) and the cookie remains.
- `deleteAllForSite(origin)` deletes all non-locked cookies for the origin and
  returns the count deleted.
- CHIPS/partitioned: two cookies with identical name/domain/path but different
  `partitionKey` are distinct; deleting one leaves the other.
- **Lock set**: locked cookies are stored in `chrome.storage.local` under the key
  `lockedCookies` as `{ name, domain, path }[]`. `listCookies` sets `locked:true`
  on matching records; `deleteCookie`/`deleteAllForSite` skip locked cookies.

## 3. Profile capture + switch (§9.2, §13.6)

`captureProfile({name, tabId, extraOrigins?})` returns a `Profile` with:
- `cookies`: all cookies across `domainScope`.
- `localStorage`/`sessionStorage`: captured from the active tab via executeScript.
- `domainScope`: at least the active origin; includes `extraOrigins`.
- `unsupportedStores`: includes an `indexedDB` notice (capture is gated, §9.2).
- `sizeBytes`: serialized size; `createdAt`/`updatedAt` ISO strings; `id` unique.

`switchToProfile(profileId, tabId)` performs the transaction-like sequence and
returns a `SwitchResult`:
1. Takes a pre-switch `Snapshot` of current supported state FIRST and persists it
   (a snapshot must exist even if a later step fails).
2. Clears current supported state for the scope.
3. Applies the profile's stores.
4. Reloads the tab (`chrome.tabs.reload`) — after apply, awaited.
5. `results: StoreResult[]` has one entry per store with `status`
   (`applied`/`cleared`/`failed`/`not-captured`); `succeeded` is true iff no
   store `failed`. `snapshotId` references the persisted snapshot.
- Web storage for non-active origins in a multi-domain `domainScope` is reported
  `not-captured`/`skipped`, never silently dropped. Cookies cover the full scope.
- IndexedDB always appears as `not-captured` (disclosed limitation).
- `restoreAdditive(profileId, tabId)` applies WITHOUT clearing first.
- If a store apply throws mid-switch, that store's `StoreResult.status` is
  `failed`, `succeeded` is false, and the pre-switch snapshot is still persisted
  (recoverable). Tests force this with `control.setFailure({...})`.
- `restoreSnapshotAsSwitch(id, ...)` for a non-existent snapshot id throws a
  `UserFacingError`.

## 4. Playwright storageState export (§9.3, §13.7)

`toStorageState(profile)` → `{ cookies: [...], origins: [...] }`:
- Each cookie maps to Playwright shape: `name, value, domain, path, expires,
  httpOnly, secure, sameSite`.
  - `expires`: `expirationDate` if set, else `-1` (session).
  - `sameSite`: `lax→'Lax'`, `strict→'Strict'`, `no_restriction→'None'`,
    `unspecified→'Lax'` (Playwright has no "unspecified").
- `origins`: grouped by origin; each `{ origin, localStorage: [{name,value}] }`
  from `profile.localStorage` (keyed under `profile.origin`). Empty localStorage
  → that origin is omitted.
- `sessionStorage` and IndexedDB are NOT included (not part of standard
  storageState). `exportStorageStateJson` returns `JSON.stringify(toStorageState)`.
- `validateForPlaywright(cookies)` returns human-readable warnings (e.g. a cookie
  missing `domain`); empty array means clean.

## 5. Automation export snippets (§9.4)

`exportPuppeteerSnippet`, `exportSeleniumSnippet(profile,'python'|'js')`,
`exportCurlSnippet` return strings that:
- contain every cookie name/value,
- are syntactically the documented API call (`page.setCookie(`,
  `driver.add_cookie(`, `curl ... -b "k=v; ..."`),
- cURL joins cookies as `name=value; name2=value2`.
`scanForSecrets(profile)` returns a warning per value that looks like a secret
(jwt-ish, long high-entropy, or keys named token/secret/key/auth). `redactSnippet`
masks values leaving structure.

## 6. Encryption + keys (§13.5)

`encryptJson(key, keyId, value, aad?)` → `EncryptedBlob {v:1, alg:'AES-GCM',
keyId, ciphertext, iv}`. `decryptJson(key, blob, aad?)` returns the original
value. Properties:
- round-trips arbitrary JSON-serializable values,
- a fresh random 96-bit IV per call (two encryptions of the same value differ),
- decrypt with the wrong key rejects,
- decrypt with a different `aad` than used to encrypt rejects (AAD binding).
`keyManager.getOrCreateDataKey()` returns a non-extractable AES-GCM `CryptoKey`,
generating + persisting on first call and returning the same key thereafter.
`passphrase.deriveKeyFromPassphrase(pass, salt)` is deterministic for the same
inputs (PBKDF2, 600k iters); `unlockWithPassphrase` succeeds for the right
passphrase and fails for the wrong one.

## 7. Licensing — Worker mints, extension verifies (§13.8) — CROSS-GROUP

This contract MUST be identical in the worker tests and the extension licensing
tests, since interop is the whole point.

License key format: `base64url(JSON payload) + "." + base64url(ed25519 signature
over the UTF-8 payload bytes)`.
Payload: `{ subjectId: string, tier: 'pro', issuedAt: string (ISO),
validUntil?: string (ISO) }`.
- `worker mintLicenseKey(pkcs8PrivateKeyBase64, payload)` produces that string.
- `verifyLicenseKey(key)` (extension) verifies the Ed25519 signature with the
  baked public key and returns the `Entitlement` (`{subjectId, tier:'pro',
  validUntil?}`) or `null` if the signature is invalid/tampered or `validUntil`
  is in the past.
- A key minted by the worker's private key verifies with the matching public key;
  a key signed by a different key, or with a flipped payload byte, returns null.
Key encodings (pinned to match the tests):
- public key passed to `setLicensePublicKey`: **base64 (standard) of the raw
  32-byte Ed25519 public key** (verifier imports it via `crypto.subtle.importKey
  ('raw', ...)`).
- private key passed to `mintLicenseKey`: **base64 (standard) of the PKCS8 DER**
  (`crypto.subtle.exportKey('pkcs8', ...)`).
- signature segment: base64url of the raw 64-byte Ed25519 signature over the
  UTF-8 payload bytes (not over the base64url string).

Tests generate an Ed25519 keypair via WebCrypto, inject the public key into the
verifier via `setLicensePublicKey`, mint with the private key, and assert
round-trip + tamper rejection. `entitlementService` must persist the signed key
string and re-verify it on every `getEntitlement()` read (so a hand-edited cached
tier cannot grant pro).

## 8. Entitlements (§11)

- `getEntitlement()` returns the cached entitlement or `{subjectId:'local',
  tier:'free'}` by default.
- `activateLicense(key)` verifies, persists, and returns the entitlement; an
  invalid key rejects/returns free and does NOT persist pro.
- A tampered cached entitlement in storage must not grant pro unless backed by a
  valid signed key (re-verify on read).
- `hasPro()` is true for `pro`/`team`, false for `free`.

## 9. Permissions (§9.6, §14.1)

- `requestOrigin(origin)` calls `chrome.permissions.request({origins:[pattern]})`
  with a single concrete origin pattern (never `*://*/*`/`<all_urls>`); on grant
  it adds the origin to `settings.grantedOrigins` and returns true; on denial
  returns false and does not persist.
- `listGrantedOrigins()` reflects granted origins; `revokeOrigin` removes the
  permission and the stored origin; `hasOrigin` mirrors `permissions.contains`.

## 10. Telemetry (§15)

- `track(event)` is a no-op (no network, no log) when `telemetryOptIn` is false;
  when true it records exactly the event name and never any value/key/url.
- Only the allowed event union is accepted (type-level).
- `setOptIn` persists the flag.

## 11. Settings/storage (§13.4)

- `getSettings()` merges stored over `DEFAULT_SETTINGS`; `telemetryOptIn` and
  `onboardingComplete` default false; `freeProfileLimit` default 3.
- `profileRepository.saveProfile` encrypts the blob before it reaches storage
  (no plaintext cookie/localStorage values appear in the persisted bytes),
  tracks `sizeBytes`, and round-trips via `getProfile`. Snapshots likewise.
- Storage quota (§13.4): `estimateSizeBytes(profile)` is the UTF-8 byte length of
  the serialized profile. `quotaStatus(profile)` returns `'ok'` (≤1MB), `'warn'`
  (>`PROFILE_WARN_BYTES` 1MB), or `'over'` (>`PROFILE_MAX_BYTES` 5MB). `saveProfile`
  throws a `UserFacingError` when status is `'over'` (refuses to persist), warns
  but saves at `'warn'`.
- `shouldPromptUpsell()` reads `settings.freeProfileLimit` (default 3) and
  returns true once the saved profile count reaches it, false below; switching is
  never gated. Tests patch `freeProfileLimit` to verify it's the tunable used.

## 12. Manifest / permission posture (§9.6, §13.2, §14)

The built manifest must have: no `host_permissions`, no `<all_urls>` anywhere,
no `content_scripts`, no `action.default_popup`, and `permissions` ⊆
`{cookies, storage, sidePanel, scripting, activeTab}`. `optional_host_permissions`
may be `['*://*/*']`.

## 13. Messaging/router (§13.1, §13.3)

- Every `BgRequest['type']` has a handler; the router calls the matching service
  and returns its value.
- `backgroundMessageListener` ignores messages from other senders
  (`sender.id !== chrome.runtime.id`) and non-`{type}` messages (returns false),
  wraps success as `{ok:true,value}` and failure as `{ok:false,error}`.
- `sanitizeError` forwards messages only for `NotImplementedError`/
  `UserFacingError`; any other Error becomes a generic string (no secret leak).
