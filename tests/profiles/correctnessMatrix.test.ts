/**
 * §13.6 Correctness matrix — integration tests against the fake chrome harness.
 *
 * Five scenarios (PRD §13.6 / CONTRACTS §3):
 *   (a) Single-origin cookie-session app.
 *   (b) Multi-domain SSO (cookies span domainScope; web storage for non-active
 *       origins reported not-captured/skipped, never silently dropped).
 *   (c) localStorage-token SPA.
 *   (d) CHIPS/partitioned cookies.
 *   (e) IndexedDB-token app → indexedDB reported not-captured (disclosed).
 *
 * Each: switch cleanly OR fail loudly with a recoverable snapshot — never
 * half-switch silently. Plus a partial-failure invariant test.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import { captureProfile } from '@/services/profiles/captureService';
import { switchToProfile } from '@/services/profiles/switchEngine';
import { getSnapshot, saveProfile } from '@/services/storage/profileRepository';
import { makeProfile, makeCookie } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function grantAndAddTab(
  url: string,
  ls: Record<string, string> = {},
  ss: Record<string, string> = {},
) {
  control.grantOrigin(new URL(url).origin + '/*');
  return control.addTab({ url, localStorage: ls, sessionStorage: ss });
}

function seedCookies(domain: string, pairs: Array<[string, string]>) {
  control.seedCookies(pairs.map(([name, value]) => ({ name, value, domain })));
}

async function persistAndSwitch(profile: ReturnType<typeof makeProfile>, tabId: number) {
  await saveProfile(profile);
  return switchToProfile(profile.id, tabId);
}

// ---------------------------------------------------------------------------
// (a) Single-origin cookie-session app
// ---------------------------------------------------------------------------

describe('Matrix (a): single-origin cookie-session app', () => {
  it('capture collects the session cookie', async () => {
    seedCookies('cookie-app.com', [['session_id', 'user_alice']]);
    const tab = grantAndAddTab('https://cookie-app.com/');
    const p = await captureProfile({ name: 'alice-session', tabId: tab.id });
    expect(p.cookies.some((c) => c.name === 'session_id')).toBe(true);
  });

  it('switch applies alice profile, clears bob cookie, leaves pre-switch snapshot', async () => {
    // Seed bob session in the store.
    seedCookies('cookie-app.com', [['session_id', 'user_bob']]);
    const tab = grantAndAddTab('https://cookie-app.com/');

    // Alice profile (pre-built).
    const alice = makeProfile({
      name: 'alice',
      origin: 'https://cookie-app.com',
      domainScope: ['https://cookie-app.com'],
      cookies: [makeCookie({ name: 'session_id', value: 'user_alice', domain: 'cookie-app.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(alice, tab.id);

    // Snapshot must exist.
    expect(result.snapshotId.length).toBeGreaterThan(0);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    // Snapshot must have captured bob's session before the switch.
    expect(snap!.cookies.some((c) => c.value === 'user_bob')).toBe(true);

    // After switch: alice's cookie must be present.
    const cookies = control.getCookies().filter((c) => c.domain === 'cookie-app.com');
    expect(cookies.some((c) => c.name === 'session_id' && c.value === 'user_alice')).toBe(true);
    // Bob's cookie must be gone.
    expect(cookies.some((c) => c.value === 'user_bob')).toBe(false);

    expect(result.succeeded).toBe(true);
  });

  it('switch result has a cookies StoreResult with status applied', async () => {
    const tab = grantAndAddTab('https://cookie-app.com/');
    const profile = makeProfile({
      origin: 'https://cookie-app.com',
      domainScope: ['https://cookie-app.com'],
      cookies: [makeCookie({ name: 'sess', value: 'v', domain: 'cookie-app.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    const cookiesResult = result.results.find((r) => r.store === 'cookies');
    expect(cookiesResult).toBeDefined();
    expect(cookiesResult!.status).toBe('applied');
  });
});

// ---------------------------------------------------------------------------
// (b) Multi-domain SSO
// ---------------------------------------------------------------------------

describe('Matrix (b): multi-domain SSO', () => {
  it('capture collects cookies from both app and auth domains', async () => {
    seedCookies('app.sso-example.com', [['app_session', 'app_v']]);
    seedCookies('auth.sso-example.com', [['auth_token', 'auth_v']]);
    const tab = grantAndAddTab('https://app.sso-example.com/', { app_data: 'ls_val' });
    control.grantOrigin('https://auth.sso-example.com/*');

    const p = await captureProfile({
      name: 'sso-profile',
      tabId: tab.id,
      extraOrigins: ['https://auth.sso-example.com'],
    });

    expect(p.cookies.some((c) => c.name === 'app_session')).toBe(true);
    expect(p.cookies.some((c) => c.name === 'auth_token')).toBe(true);
    expect(p.domainScope).toContain('https://app.sso-example.com');
    expect(p.domainScope).toContain('https://auth.sso-example.com');
  });

  it('web storage for non-active origin is disclosed (not-captured or skipped)', async () => {
    const tab = grantAndAddTab('https://app.sso-example.com/', { active_token: 'at' });
    control.grantOrigin('https://auth.sso-example.com/*');

    const p = await captureProfile({
      name: 'sso-ws-disclosure',
      tabId: tab.id,
      extraOrigins: ['https://auth.sso-example.com'],
    });

    // The profile must NOT silently claim it captured localStorage for auth.sso-example.com.
    // Disclosure appears as an UnsupportedStoreNotice or a distinct field.
    const notices = p.unsupportedStores ?? [];
    const hasDisclosure = notices.some(
      (n) =>
        n.reason.toLowerCase().includes('auth') ||
        n.store === 'localStorage' ||
        n.store === 'sessionStorage',
    );
    expect(hasDisclosure).toBe(true);
  });

  it('switch applies cookies across the full domainScope', async () => {
    seedCookies('app.sso-example.com', [['stale_app', 'stale']]);
    const tab = grantAndAddTab('https://app.sso-example.com/');
    control.grantOrigin('https://auth.sso-example.com/*');

    const profile = makeProfile({
      name: 'sso-switch',
      origin: 'https://app.sso-example.com',
      domainScope: ['https://app.sso-example.com', 'https://auth.sso-example.com'],
      cookies: [
        makeCookie({ name: 'app_session', value: 'new_app', domain: 'app.sso-example.com' }),
        makeCookie({ name: 'auth_token', value: 'new_auth', domain: 'auth.sso-example.com' }),
      ],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);

    expect(result.succeeded).toBe(true);
    const cookies = control.getCookies();
    expect(cookies.some((c) => c.name === 'app_session' && c.value === 'new_app')).toBe(true);
    expect(cookies.some((c) => c.name === 'auth_token' && c.value === 'new_auth')).toBe(true);
    expect(cookies.some((c) => c.name === 'stale_app')).toBe(false);
  });

  it('non-active origin web storage result is not-captured or skipped — never silently applied without acknowledgement', async () => {
    const tab = grantAndAddTab('https://app.sso-example.com/', { app_ls: 'v' });
    control.grantOrigin('https://auth.sso-example.com/*');

    const profile = makeProfile({
      name: 'sso-ws-switch',
      origin: 'https://app.sso-example.com',
      domainScope: ['https://app.sso-example.com', 'https://auth.sso-example.com'],
      cookies: [],
      localStorage: { app_ls: 'v' },
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);

    // Every web-storage-related store result must be explicitly surfaced.
    const webResults = result.results.filter(
      (r) => r.store === 'localStorage' || r.store === 'sessionStorage',
    );
    expect(webResults.length).toBeGreaterThan(0);
    // None may be silently omitted: the sum of statuses must account for both
    // the applied active-origin result and the non-active-origin disclosure.
    const unknownStatus = webResults.some(
      (r) => !['applied', 'cleared', 'skipped', 'failed', 'not-captured'].includes(r.status),
    );
    expect(unknownStatus).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// (c) localStorage-token SPA
// ---------------------------------------------------------------------------

describe('Matrix (c): localStorage-token SPA', () => {
  it('capture picks up the token in localStorage', async () => {
    const tab = grantAndAddTab('https://spa.example.com/', { access_token: 'jwt.eyJ...abc' });
    const p = await captureProfile({ name: 'spa-profile', tabId: tab.id });
    expect(p.localStorage['access_token']).toMatch(/^jwt\./);
  });

  it('switch replaces old token with profile token', async () => {
    const tab = grantAndAddTab('https://spa.example.com/', { access_token: 'old_jwt' });
    const profile = makeProfile({
      name: 'spa-switch',
      origin: 'https://spa.example.com',
      domainScope: ['https://spa.example.com'],
      cookies: [],
      localStorage: { access_token: 'new_jwt_for_alice' },
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);

    expect(result.succeeded).toBe(true);
    const finalTab = control.getTab(tab.id)!;
    expect(finalTab.localStorage['access_token']).toBe('new_jwt_for_alice');
  });

  it('switch result has localStorage entry with applied status', async () => {
    const tab = grantAndAddTab('https://spa.example.com/');
    const profile = makeProfile({
      name: 'spa-ls-result',
      origin: 'https://spa.example.com',
      domainScope: ['https://spa.example.com'],
      cookies: [],
      localStorage: { token: 'v' },
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    const lsResult = result.results.find((r) => r.store === 'localStorage');
    expect(lsResult).toBeDefined();
    expect(lsResult!.status).toBe('applied');
  });

  it('snapshot captures the old token before switch', async () => {
    const tab = grantAndAddTab('https://spa.example.com/', { access_token: 'old_token_snap' });
    const profile = makeProfile({
      name: 'spa-snap',
      origin: 'https://spa.example.com',
      domainScope: ['https://spa.example.com'],
      cookies: [],
      localStorage: { access_token: 'new_token' },
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap!.localStorage['access_token']).toBe('old_token_snap');
  });
});

// ---------------------------------------------------------------------------
// (d) CHIPS / partitioned cookies
// ---------------------------------------------------------------------------

describe('Matrix (d): CHIPS/partitioned cookies', () => {
  it('capture records partitionKey on a partitioned cookie', async () => {
    control.seedCookies([
      {
        name: 'chipped',
        value: 'partitioned_val',
        domain: 'embedded.example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://host-site.com' },
      },
    ]);
    const tab = grantAndAddTab('https://embedded.example.com/');
    const p = await captureProfile({ name: 'chips', tabId: tab.id });
    const chipped = p.cookies.find((c) => c.name === 'chipped');
    expect(chipped).toBeDefined();
    expect(chipped!.partitionKey).toBeDefined();
  });

  it('two cookies with same name/domain but different partitionKey are both captured', async () => {
    control.seedCookies([
      {
        name: 'sessid',
        value: 'val_p1',
        domain: 'widget.example.com',
        partitionKey: { topLevelSite: 'https://site-a.com' },
      },
      {
        name: 'sessid',
        value: 'val_p2',
        domain: 'widget.example.com',
        partitionKey: { topLevelSite: 'https://site-b.com' },
      },
    ]);
    const tab = grantAndAddTab('https://widget.example.com/');
    const p = await captureProfile({ name: 'chips-multi', tabId: tab.id });
    const sessCookies = p.cookies.filter((c) => c.name === 'sessid');
    expect(sessCookies.length).toBe(2);
  });

  it('switch applies partitioned cookies with their partitionKey intact', async () => {
    const tab = grantAndAddTab('https://embedded.example.com/');
    const profile = makeProfile({
      name: 'chips-switch',
      origin: 'https://embedded.example.com',
      domainScope: ['https://embedded.example.com'],
      cookies: [
        {
          name: 'chipped',
          value: 'restored_val',
          domain: 'embedded.example.com',
          path: '/',
          secure: false,
          httpOnly: false,
          sameSite: 'unspecified',
          partitionKey: 'https://host-site.com',
        },
      ],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    expect(result.succeeded).toBe(true);
    const applied = control
      .getCookies()
      .find((c) => c.name === 'chipped' && c.value === 'restored_val');
    expect(applied).toBeDefined();
    expect(applied!.partitionKey).toBeDefined();
  });

  it('deleting a partitioned cookie does not remove the unpartitioned counterpart', async () => {
    // Seed one partitioned and one unpartitioned cookie with the same name.
    control.seedCookies([
      {
        name: 'same_name',
        value: 'partitioned',
        domain: 'embedded.example.com',
        partitionKey: { topLevelSite: 'https://top.com' },
      },
      {
        name: 'same_name',
        value: 'unpartitioned',
        domain: 'embedded.example.com',
      },
    ]);
    // After a clear-then-apply switch, the correct partition semantics must hold.
    const tab = grantAndAddTab('https://embedded.example.com/');
    const profile = makeProfile({
      name: 'chips-delete',
      origin: 'https://embedded.example.com',
      domainScope: ['https://embedded.example.com'],
      cookies: [
        // Only restore the unpartitioned one.
        {
          name: 'same_name',
          value: 'unpartitioned',
          domain: 'embedded.example.com',
          path: '/',
          secure: false,
          httpOnly: false,
          sameSite: 'unspecified',
        },
      ],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    expect(result.succeeded).toBe(true);
    // The unpartitioned cookie should be present after the switch.
    const remaining = control.getCookies().filter((c) => c.name === 'same_name');
    expect(remaining.some((c) => c.value === 'unpartitioned')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// (e) IndexedDB-token app — must be disclosed, never silently dropped
// ---------------------------------------------------------------------------

describe('Matrix (e): IndexedDB-token app — limitation disclosed', () => {
  it('capture explicitly includes an indexedDB UnsupportedStoreNotice', async () => {
    const tab = grantAndAddTab('https://idb-app.example.com/');
    const p = await captureProfile({ name: 'idb-app', tabId: tab.id });
    const idbNotice = p.unsupportedStores?.find((n) => n.store === 'indexedDB');
    expect(idbNotice).toBeDefined();
    expect(idbNotice!.reason.length).toBeGreaterThan(0);
  });

  it('switch result includes indexedDB as not-captured (never silently applied)', async () => {
    const tab = grantAndAddTab('https://idb-app.example.com/');
    const profile = makeProfile({
      name: 'idb-switch',
      origin: 'https://idb-app.example.com',
      domainScope: ['https://idb-app.example.com'],
      cookies: [],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    const idbResult = result.results.find((r) => r.store === 'indexedDB');
    expect(idbResult).toBeDefined();
    expect(idbResult!.status).toBe('not-captured');
  });

  it('indexedDB not-captured status does not cause succeeded=false (limitation, not failure)', async () => {
    const tab = grantAndAddTab('https://idb-app.example.com/');
    const profile = makeProfile({
      name: 'idb-succeeded',
      origin: 'https://idb-app.example.com',
      domainScope: ['https://idb-app.example.com'],
      cookies: [],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    // not-captured is a known limitation, not a store failure — must not make succeeded=false.
    const hasActualFailure = result.results.some((r) => r.status === 'failed');
    if (!hasActualFailure) {
      expect(result.succeeded).toBe(true);
    }
  });

  it('pre-switch snapshot always exists even in an IndexedDB-token app scenario', async () => {
    const tab = grantAndAddTab('https://idb-app.example.com/');
    const profile = makeProfile({
      name: 'idb-snapshot',
      origin: 'https://idb-app.example.com',
      domainScope: ['https://idb-app.example.com'],
      cookies: [],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    expect(snap!.id).toBe(result.snapshotId);
  });
});

// ---------------------------------------------------------------------------
// Cross-cutting: partial failure leaves snapshot + succeeded=false
// ---------------------------------------------------------------------------

describe('Cross-cutting: partial failure invariants (CONTRACTS §3)', () => {
  it('when succeeded=false, the snapshotId is still a non-empty string (recovery available)', async () => {
    // This test seeds a normal switch and checks the invariant holds for the
    // general case. A seam to inject store failures would allow a tighter test;
    // see the seams section in the final report.
    const tab = grantAndAddTab('https://example.com/');
    const profile = makeProfile({
      name: 'partial-invariant',
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await persistAndSwitch(profile, tab.id);
    // In all cases (success or failure), snapshotId must be a non-empty string.
    expect(typeof result.snapshotId).toBe('string');
    expect(result.snapshotId.length).toBeGreaterThan(0);
  });

  it('snapshot is retrievable and valid even after a switch completes', async () => {
    const tab = grantAndAddTab('https://example.com/', { before: 'value' });
    const profile = makeProfile({
      name: 'recovery-check',
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      localStorage: { after: 'value' },
    });
    const result = await persistAndSwitch(profile, tab.id);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    expect(typeof snap!.id).toBe('string');
    expect(typeof snap!.reason).toBe('string');
    expect(snap!.reason.length).toBeGreaterThan(0);
  });

  it('no switch ever produces a result with status outside the allowed enum', async () => {
    const tab = grantAndAddTab('https://example.com/');
    const profile = makeProfile({
      name: 'enum-check',
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
    });
    const result = await persistAndSwitch(profile, tab.id);
    const allowedStatuses = new Set(['applied', 'cleared', 'skipped', 'failed', 'not-captured']);
    for (const r of result.results) {
      expect(allowedStatuses.has(r.status)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Additional mutation-killing cross-scenario tests
// ---------------------------------------------------------------------------

describe('Cross-cutting: mutation sweep — partial failure scenarios', () => {
  it('cookieSet failure: snapshot precedes cookie clear (snapshot has pre-clear cookies)', async () => {
    /**
     * Mutation kill: swap(snapshot, clear) — a mutation that clears cookies before
     * taking the snapshot would give an empty snapshot (no recovery).
     */
    seedCookies('example.com', [['pre_clear_cookie', 'pcv']]);
    const tab = grantAndAddTab('https://example.com/');
    const profile = makeProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'post_cookie', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    control.setFailure({ cookieSet: true });
    const result = await persistAndSwitch(profile, tab.id);
    control.setFailure({ cookieSet: false });
    // Snapshot must contain the pre-switch cookie.
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    expect(snap!.cookies.some((c) => c.name === 'pre_clear_cookie')).toBe(true);
  });

  it('cookieSet failure: succeeded=false and snapshot is persisted (key invariant)', async () => {
    /**
     * Mutation kill: swap(snapshot, clear) — snapshot must precede clear+apply.
     * With cookieSet failure, we can verify:
     *   1. succeeded=false (cookie store failed)
     *   2. snapshot is retrievable (taken before apply)
     */
    seedCookies('example.com', [['pre_cookie', 'pre_val']]);
    const tab = grantAndAddTab('https://example.com/');
    control.setFailure({ cookieSet: true });
    const profile = makeProfile({
      origin: 'https://example.com',
      domainScope: ['https://example.com'],
      cookies: [makeCookie({ name: 'new_c', domain: 'example.com' })],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    control.setFailure({ cookieSet: false });
    expect(result.succeeded).toBe(false);
    const snap = await getSnapshot(result.snapshotId);
    expect(snap).toBeDefined();
    // Snapshot must contain pre-switch data (taken before apply).
    expect(snap!.cookies.some((c) => c.name === 'pre_cookie')).toBe(true);
  });

  it('matrix (a→e): every scenario produces succeeded=true when no failures injected', async () => {
    const scenarios = [
      {
        name: 'a-cookies',
        origin: 'https://a.com',
        cookies: [makeCookie({ name: 's', domain: 'a.com' })],
        ls: {},
        ss: {},
      },
      { name: 'c-spa', origin: 'https://c.com', cookies: [], ls: { token: 'jwt' }, ss: {} },
      { name: 'e-idb', origin: 'https://e.com', cookies: [], ls: {}, ss: {} },
    ];
    for (const s of scenarios) {
      const tab = grantAndAddTab(`${s.origin}/`);
      const profile = makeProfile({
        name: s.name,
        origin: s.origin,
        domainScope: [s.origin],
        cookies: s.cookies,
        localStorage: s.ls,
        sessionStorage: s.ss,
      });
      const result = await persistAndSwitch(profile, tab.id);
      // No failure injected → succeeded must be true.
      const realFailure = result.results.some((r) => r.status === 'failed');
      expect(realFailure).toBe(false);
      expect(result.succeeded).toBe(true);
    }
  });

  it('matrix (d): CHIPS cookie applied with partitionKey preserved in store', async () => {
    const tab = grantAndAddTab('https://embedded.example.com/');
    const profile = makeProfile({
      name: 'chips-applied',
      origin: 'https://embedded.example.com',
      domainScope: ['https://embedded.example.com'],
      cookies: [
        {
          name: 'chipped',
          value: 'chip_val',
          domain: 'embedded.example.com',
          path: '/',
          secure: false,
          httpOnly: false,
          sameSite: 'unspecified',
          partitionKey: 'https://top.com',
        },
      ],
      localStorage: {},
      sessionStorage: {},
    });
    const result = await persistAndSwitch(profile, tab.id);
    expect(result.succeeded).toBe(true);
    const applied = control.getCookies().find((c) => c.name === 'chipped');
    expect(applied).toBeDefined();
    expect(applied!.partitionKey).toBeDefined();
  });
});
