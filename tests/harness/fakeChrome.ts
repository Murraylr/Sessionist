/**
 * Realistic in-memory fake of the subset of the `chrome.*` extension API that
 * Sessionist uses. Installed on globalThis by tests/setup.ts and reset between
 * tests. The goal is behaviour close enough to real Chrome that a service which
 * passes here will work in the browser:
 *
 *  - chrome.storage.local — real get/set/remove/clear semantics
 *  - chrome.cookies        — a cookie store with domain/url/path matching
 *  - chrome.permissions    — per-origin grants; request() is configurable
 *  - chrome.tabs           — tabs with per-tab page web storage; query/reload/...
 *  - chrome.scripting      — executeScript actually runs the injected func
 *                            against the target tab's web storage
 *  - chrome.runtime        — id, messaging (sendMessage/onMessage), onInstalled
 *  - chrome.sidePanel      — setPanelBehavior/open/setOptions recorders
 *
 * Tests drive it via the exported `control` helper (seed cookies/tabs/grants,
 * set whether permission requests are granted, trigger lifecycle events, etc.).
 */

import { vi } from 'vitest';

// --------------------------------------------------------------------------
// Types (loosely structural; mirror chrome.* shapes we depend on)
// --------------------------------------------------------------------------

export interface FakeCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: 'no_restriction' | 'lax' | 'strict' | 'unspecified';
  expirationDate?: number;
  hostOnly: boolean;
  session: boolean;
  storeId: string;
  partitionKey?: { topLevelSite?: string } | string;
}

export interface FakeTab {
  id: number;
  url: string;
  active: boolean;
  windowId: number;
  /** Per-tab page web storage (origin-scoped in reality). */
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
}

interface Listener<A extends unknown[]> {
  addListener: (cb: (...a: A) => unknown) => void;
  removeListener: (cb: (...a: A) => unknown) => void;
  hasListener: (cb: (...a: A) => unknown) => boolean;
  _emit: (...a: A) => unknown[];
  _clear: () => void;
}

function makeEvent<A extends unknown[]>(): Listener<A> {
  const cbs = new Set<(...a: A) => unknown>();
  return {
    addListener: (cb) => void cbs.add(cb),
    removeListener: (cb) => void cbs.delete(cb),
    hasListener: (cb) => cbs.has(cb),
    _emit: (...a: A) => [...cbs].map((cb) => cb(...a)),
    _clear: () => cbs.clear(),
  };
}

const ALL_EVENTS: Array<{ _clear: () => void }> = [];
function trackedEvent<A extends unknown[]>(): Listener<A> {
  const e = makeEvent<A>();
  ALL_EVENTS.push(e);
  return e;
}

// --------------------------------------------------------------------------
// Mutable state (reset() clears it)
// --------------------------------------------------------------------------

interface State {
  storage: Record<string, unknown>;
  cookies: FakeCookie[];
  grantedOrigins: Set<string>;
  installPermissions: Set<string>;
  /** Result request() resolves to; can be a fn for per-call decisions. */
  grantDecision: boolean | ((origins: string[]) => boolean);
  tabs: FakeTab[];
  nextTabId: number;
  panelBehavior: unknown;
  panelOpens: unknown[];
  lastError: { message: string } | undefined;
  /** Fault injection: make specific chrome APIs throw to test failure paths. */
  failures: {
    cookieSet?: boolean;
    cookieRemove?: boolean;
    cookieGetAll?: boolean;
    executeScript?: boolean;
    permissionRequest?: boolean;
    storageSet?: boolean;
  };
}

const state: State = freshState();

function freshState(): State {
  return {
    storage: {},
    cookies: [],
    grantedOrigins: new Set(),
    installPermissions: new Set(['cookies', 'storage', 'sidePanel', 'scripting', 'activeTab']),
    grantDecision: true,
    tabs: [],
    nextTabId: 1,
    panelBehavior: undefined,
    panelOpens: [],
    lastError: undefined,
    failures: {},
  };
}

// --------------------------------------------------------------------------
// Events
// --------------------------------------------------------------------------

const onMessage =
  trackedEvent<[unknown, chrome.runtime.MessageSender, (response?: unknown) => void]>();
const onInstalled = trackedEvent<[{ reason: string }]>();
const onActivated = trackedEvent<[{ tabId: number; windowId: number }]>();
const onUpdated = trackedEvent<[number, { status?: string; url?: string }, FakeTab]>();
const permOnAdded = trackedEvent<[{ origins?: string[] }]>();
const permOnRemoved = trackedEvent<[{ origins?: string[] }]>();

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

/** Chrome getAll domain filter: cookie matches a domain or its subdomains. */
function domainMatches(cookieDomain: string, filterDomain: string): boolean {
  const c = cookieDomain.replace(/^\./, '').toLowerCase();
  const f = filterDomain.replace(/^\./, '').toLowerCase();
  return c === f || c.endsWith('.' + f) || f.endsWith('.' + c);
}

function urlMatchesCookie(url: string, cookie: FakeCookie): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  const cd = cookie.domain.replace(/^\./, '').toLowerCase();
  const domainOk = cookie.hostOnly ? host === cd : host === cd || host.endsWith('.' + cd);
  const pathOk = u.pathname.startsWith(cookie.path);
  const secureOk = cookie.secure ? u.protocol === 'https:' : true;
  return domainOk && pathOk && secureOk;
}

/**
 * Real Chrome always represents a cookie partition key as an object
 * (`{ topLevelSite }`), while Sessionist's CookieRecord model carries it as the
 * bare `topLevelSite` string. A faithful fake must treat `'x'` and
 * `{ topLevelSite: 'x' }` as the SAME partition, otherwise a remove() built from
 * the string model can never match an object-stored cookie (and vice-versa).
 */
function partitionTopLevelSite(p: FakeCookie['partitionKey']): string | null {
  if (p == null) return null;
  return typeof p === 'string' ? p : (p.topLevelSite ?? null);
}

function partitionEq(a: FakeCookie['partitionKey'], b: FakeCookie['partitionKey']): boolean {
  return partitionTopLevelSite(a) === partitionTopLevelSite(b);
}

// --------------------------------------------------------------------------
// chrome.storage.local
// --------------------------------------------------------------------------

const storageLocal = {
  get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
    if (keys == null) return { ...state.storage };
    if (typeof keys === 'string') {
      return keys in state.storage ? { [keys]: state.storage[keys] } : {};
    }
    if (Array.isArray(keys)) {
      const out: Record<string, unknown> = {};
      for (const k of keys) if (k in state.storage) out[k] = state.storage[k];
      return out;
    }
    // object of defaults
    const out: Record<string, unknown> = {};
    for (const [k, def] of Object.entries(keys)) {
      out[k] = k in state.storage ? state.storage[k] : def;
    }
    return out;
  }),
  set: vi.fn(async (items: Record<string, unknown>) => {
    if (state.failures.storageSet) throw new Error('fake: storage.local.set failed');
    Object.assign(state.storage, structuredClone(items));
  }),
  remove: vi.fn(async (keys: string | string[]) => {
    for (const k of Array.isArray(keys) ? keys : [keys]) delete state.storage[k];
  }),
  clear: vi.fn(async () => {
    state.storage = {};
  }),
};

// --------------------------------------------------------------------------
// chrome.cookies
// --------------------------------------------------------------------------

const cookies = {
  getAll: vi.fn(async (details: chrome.cookies.GetAllDetails = {}) => {
    if (state.failures.cookieGetAll) throw new Error('fake: cookies.getAll failed');
    return state.cookies.filter((c) => {
      if (details.name != null && c.name !== details.name) return false;
      if (details.domain != null && !domainMatches(c.domain, details.domain)) return false;
      if (details.path != null && c.path !== details.path) return false;
      if (details.secure != null && c.secure !== details.secure) return false;
      if (details.session != null && c.session !== details.session) return false;
      if (details.storeId != null && c.storeId !== details.storeId) return false;
      if (details.url != null && !urlMatchesCookie(details.url, c)) return false;
      return true;
    });
  }),
  get: vi.fn(async (details: { url: string; name: string; storeId?: string }) => {
    return (
      state.cookies.find((c) => c.name === details.name && urlMatchesCookie(details.url, c)) ?? null
    );
  }),
  set: vi.fn(async (details: chrome.cookies.SetDetails) => {
    if (state.failures.cookieSet) throw new Error('fake: cookies.set failed');
    const url = new URL(details.url);
    const hostOnly = details.domain == null;
    const cookie: FakeCookie = {
      name: details.name ?? '',
      value: details.value ?? '',
      domain: (details.domain ?? url.hostname).toLowerCase(),
      path: details.path ?? '/',
      secure: details.secure ?? false,
      httpOnly: details.httpOnly ?? false,
      sameSite: (details.sameSite as FakeCookie['sameSite']) ?? 'unspecified',
      expirationDate: details.expirationDate,
      hostOnly,
      session: details.expirationDate == null,
      storeId: details.storeId ?? '0',
      partitionKey: details.partitionKey as FakeCookie['partitionKey'],
    };
    // Replace cookie with same identity (name+domain+path+partition+store).
    const idx = state.cookies.findIndex(
      (c) =>
        c.name === cookie.name &&
        c.domain === cookie.domain &&
        c.path === cookie.path &&
        c.storeId === cookie.storeId &&
        partitionEq(c.partitionKey, cookie.partitionKey),
    );
    if (idx >= 0) state.cookies[idx] = cookie;
    else state.cookies.push(cookie);
    return cookie;
  }),
  remove: vi.fn(
    async (details: { url: string; name: string; storeId?: string; partitionKey?: unknown }) => {
      if (state.failures.cookieRemove) throw new Error('fake: cookies.remove failed');
      const before = state.cookies.length;
      state.cookies = state.cookies.filter(
        (c) =>
          !(
            c.name === details.name &&
            urlMatchesCookie(details.url, c) &&
            (details.storeId == null || c.storeId === details.storeId) &&
            // Real Chrome: remove() WITHOUT a partitionKey only matches
            // unpartitioned cookies; WITH one it matches that partition.
            (details.partitionKey === undefined
              ? c.partitionKey == null
              : partitionEq(c.partitionKey, details.partitionKey as FakeCookie['partitionKey']))
          ),
      );
      return before === state.cookies.length ? null : { url: details.url, name: details.name };
    },
  ),
};

// --------------------------------------------------------------------------
// chrome.permissions
// --------------------------------------------------------------------------

const permissions = {
  getAll: vi.fn(async () => ({
    permissions: [...state.installPermissions],
    origins: [...state.grantedOrigins],
  })),
  contains: vi.fn(async (perms: { origins?: string[]; permissions?: string[] }) => {
    const originsOk = (perms.origins ?? []).every((o) => state.grantedOrigins.has(o));
    const permsOk = (perms.permissions ?? []).every((p) => state.installPermissions.has(p));
    return originsOk && permsOk;
  }),
  request: vi.fn(async (perms: { origins?: string[]; permissions?: string[] }) => {
    if (state.failures.permissionRequest) throw new Error('fake: permissions.request failed');
    const origins = perms.origins ?? [];
    const grant =
      typeof state.grantDecision === 'function'
        ? state.grantDecision(origins)
        : state.grantDecision;
    if (grant) {
      origins.forEach((o) => state.grantedOrigins.add(o));
      if (origins.length) permOnAdded._emit({ origins });
    }
    return grant;
  }),
  remove: vi.fn(async (perms: { origins?: string[] }) => {
    const origins = perms.origins ?? [];
    origins.forEach((o) => state.grantedOrigins.delete(o));
    if (origins.length) permOnRemoved._emit({ origins });
    return true;
  }),
  onAdded: permOnAdded,
  onRemoved: permOnRemoved,
};

// --------------------------------------------------------------------------
// chrome.tabs
// --------------------------------------------------------------------------

function publicTab(t: FakeTab): chrome.tabs.Tab {
  // Real Chrome omits url unless `tabs`/host permission is held; tests seed url
  // directly, so we expose it. Strip the internal storage fields.
  const { localStorage, sessionStorage, ...rest } = t;
  void localStorage;
  void sessionStorage;
  return rest as unknown as chrome.tabs.Tab;
}

const tabs = {
  query: vi.fn(async (info: chrome.tabs.QueryInfo = {}) => {
    return state.tabs
      .filter((t) => {
        if (info.active != null && t.active !== info.active) return false;
        if (info.url != null) {
          const pats = Array.isArray(info.url) ? info.url : [info.url];
          if (!pats.some((p) => matchPattern(p, t.url))) return false;
        }
        return true;
      })
      .map(publicTab);
  }),
  get: vi.fn(async (tabId: number) => {
    const t = state.tabs.find((x) => x.id === tabId);
    if (!t) throw new Error(`No tab with id: ${tabId}`);
    return publicTab(t);
  }),
  reload: vi.fn(async (_tabId?: number) => {}),
  create: vi.fn(async (props: { url?: string; active?: boolean }) => {
    const t: FakeTab = {
      id: state.nextTabId++,
      url: props.url ?? 'about:blank',
      active: props.active ?? true,
      windowId: 1,
      localStorage: {},
      sessionStorage: {},
    };
    state.tabs.push(t);
    return publicTab(t);
  }),
  sendMessage: vi.fn(async (_tabId: number, _msg: unknown) => undefined),
  onActivated,
  onUpdated,
};

function matchPattern(pattern: string, url: string): boolean {
  if (pattern === '<all_urls>' || pattern === '*://*/*') return true;
  // very small glob: scheme://host/path with * wildcards
  const re = new RegExp(
    '^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$',
  );
  return re.test(url);
}

// --------------------------------------------------------------------------
// chrome.scripting — actually executes the injected func against the tab page
// --------------------------------------------------------------------------

const scripting = {
  executeScript: vi.fn(
    async <Args extends unknown[], R>(injection: {
      target: { tabId: number };
      func: (...a: Args) => R;
      args?: Args;
    }) => {
      if (state.failures.executeScript) throw new Error('fake: executeScript failed');
      const tab = state.tabs.find((t) => t.id === injection.target.tabId);
      if (!tab) throw new Error(`Cannot access tab ${injection.target.tabId}`);
      // Permission gate, like the real API: need host access for the origin.
      const origin = (() => {
        try {
          return new URL(tab.url).origin + '/*';
        } catch {
          return '';
        }
      })();
      const hasHost =
        state.grantedOrigins.has(origin) ||
        [...state.grantedOrigins].some((o) => o === '*://*/*' || o === '<all_urls>');
      if (!hasHost && !state.installPermissions.has('activeTab')) {
        throw new Error('Cannot access contents of the page. Missing host permission.');
      }
      // Load the tab's page storage into jsdom window storage, run, save back.
      loadPageStorage(tab);
      try {
        const result = injection.func(...((injection.args ?? []) as Args));
        return [{ result, frameId: 0 }];
      } finally {
        savePageStorage(tab);
      }
    },
  ),
};

function loadPageStorage(tab: FakeTab) {
  window.localStorage.clear();
  window.sessionStorage.clear();
  for (const [k, v] of Object.entries(tab.localStorage)) window.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(tab.sessionStorage)) window.sessionStorage.setItem(k, v);
}

function savePageStorage(tab: FakeTab) {
  tab.localStorage = {};
  tab.sessionStorage = {};
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i)!;
    tab.localStorage[k] = window.localStorage.getItem(k)!;
  }
  for (let i = 0; i < window.sessionStorage.length; i++) {
    const k = window.sessionStorage.key(i)!;
    tab.sessionStorage[k] = window.sessionStorage.getItem(k)!;
  }
}

// --------------------------------------------------------------------------
// chrome.runtime — messaging + lifecycle
// --------------------------------------------------------------------------

const RUNTIME_ID = 'sessionist-test-id';

const runtime = {
  id: RUNTIME_ID,
  lastError: undefined as { message: string } | undefined,
  sendMessage: vi.fn(async (message: unknown) => {
    // Dispatch to onMessage listeners; resolve with the first response delivered
    // via sendResponse (mirrors chrome's single-response model).
    const sender: chrome.runtime.MessageSender = { id: RUNTIME_ID };
    return new Promise((resolve) => {
      let responded = false;
      const sendResponse = (response?: unknown) => {
        if (!responded) {
          responded = true;
          resolve(response);
        }
      };
      const results = onMessage._emit(message, sender, sendResponse);
      // If no listener kept the channel open (returned true) and none responded
      // synchronously, resolve undefined.
      const keptOpen = results.some((r) => r === true);
      if (!keptOpen && !responded) resolve(undefined);
    });
  }),
  onMessage,
  onInstalled,
};

// --------------------------------------------------------------------------
// chrome.sidePanel
// --------------------------------------------------------------------------

const sidePanel = {
  setPanelBehavior: vi.fn(async (behavior: unknown) => {
    state.panelBehavior = behavior;
  }),
  open: vi.fn(async (opts: unknown) => {
    state.panelOpens.push(opts);
  }),
  setOptions: vi.fn(async () => {}),
};

// --------------------------------------------------------------------------
// Assembled fake + test control surface
// --------------------------------------------------------------------------

export const fakeChrome = {
  runtime,
  storage: { local: storageLocal },
  cookies,
  permissions,
  tabs,
  scripting,
  sidePanel,
};

export const control = {
  reset() {
    Object.assign(state, freshState());
    window.localStorage.clear();
    window.sessionStorage.clear();
    ALL_EVENTS.forEach((e) => e._clear());
    vi.clearAllMocks();
  },
  // --- seeding ---
  seedCookies(cs: Partial<FakeCookie>[]) {
    state.cookies.push(...cs.map(normalizeCookie));
  },
  getCookies: () => state.cookies.map((c) => ({ ...c })),
  seedStorage(obj: Record<string, unknown>) {
    Object.assign(state.storage, structuredClone(obj));
  },
  getStorage: () => structuredClone(state.storage),
  grantOrigin(origin: string) {
    state.grantedOrigins.add(origin);
  },
  getGrantedOrigins: () => [...state.grantedOrigins],
  setGrantDecision(decision: boolean | ((origins: string[]) => boolean)) {
    state.grantDecision = decision;
  },
  /** Fault injection — make specific chrome APIs throw (test failure paths). */
  setFailure(failures: Partial<State['failures']>) {
    Object.assign(state.failures, failures);
  },
  addTab(tab: Partial<FakeTab> & { url: string }): FakeTab {
    const t: FakeTab = {
      id: tab.id ?? state.nextTabId++,
      url: tab.url,
      active: tab.active ?? true,
      windowId: tab.windowId ?? 1,
      localStorage: tab.localStorage ?? {},
      sessionStorage: tab.sessionStorage ?? {},
    };
    state.tabs.push(t);
    return t;
  },
  getTab: (id: number) => state.tabs.find((t) => t.id === id),
  // --- lifecycle triggers ---
  triggerInstalled: (reason = 'install') => onInstalled._emit({ reason }),
  triggerTabActivated: (tabId: number, windowId = 1) => onActivated._emit({ tabId, windowId }),
  getPanelBehavior: () => state.panelBehavior,
  getPanelOpens: () => state.panelOpens,
};

function normalizeCookie(c: Partial<FakeCookie>): FakeCookie {
  return {
    name: c.name ?? 'c',
    value: c.value ?? 'v',
    domain: (c.domain ?? 'example.com').toLowerCase(),
    path: c.path ?? '/',
    secure: c.secure ?? false,
    httpOnly: c.httpOnly ?? false,
    sameSite: c.sameSite ?? 'unspecified',
    expirationDate: c.expirationDate,
    hostOnly: c.hostOnly ?? false,
    session: c.session ?? c.expirationDate == null,
    storeId: c.storeId ?? '0',
    partitionKey: c.partitionKey,
  };
}
