/**
 * Sessionist E2E demo-app server
 *
 * A minimal Node.js HTTP server (no dependencies beyond Node core) that
 * simulates the §13.6 correctness-matrix auth scenarios:
 *
 *   GET /                   — landing page (links to each auth variant)
 *   GET /cookie-session     — (a) single-origin cookie-session app
 *   GET /multi-domain-sso   — (b) multi-domain SSO simulation (sets cookies on
 *                              two different paths to simulate cross-origin scope)
 *   GET /localstorage-spa   — (c) localStorage-token SPA
 *   GET /chips-cookie       — (d) CHIPS / partitioned-cookie app
 *   GET /indexeddb-token    — (e) IndexedDB-token app (auth NOT captured)
 *   GET /status             — JSON: { loggedIn, user, method } based on request
 *                              cookies/headers — used by Playwright assertions
 *
 * Auth flow per variant:
 *   POST /login?variant=<v>&user=<name>  — "logs in" by setting the appropriate
 *                                          auth artifact for that variant
 *   POST /logout?variant=<v>             — clears auth for that variant
 *
 * Design constraints:
 *   - Zero npm dependencies: pure Node http + fs.
 *   - Self-contained HTML served as inline strings.
 *   - No build step required.
 *   - CORS permissive (localhost only) for Playwright storageState testing.
 */

// @ts-check
'use strict';

const http = require('http');
const url = require('url');

const PORT = parseInt(process.env.DEMO_PORT || '4321', 10);

// ---------------------------------------------------------------------------
// HTML templates
// ---------------------------------------------------------------------------

const page = (title, body) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${title} — Sessionist Demo App</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 640px; margin: 2rem auto; padding: 0 1rem; }
    code { background: #f4f4f4; padding: 0 4px; border-radius: 3px; }
    .status { background: #e8f5e9; border-left: 4px solid #4caf50; padding: .75rem 1rem; margin: 1rem 0; }
    .status.logged-out { background: #fff3e0; border-color: #ff9800; }
    a { color: #1565c0; }
    nav { margin: 1rem 0; }
    nav a { margin-right: 1rem; }
    button, input[type=submit] { cursor: pointer; padding: .4rem .8rem; }
  </style>
</head>
<body>
  <nav>
    <a href="/">Home</a>
    <a href="/cookie-session">Cookie session</a>
    <a href="/multi-domain-sso">Multi-domain SSO</a>
    <a href="/localstorage-spa">localStorage SPA</a>
    <a href="/chips-cookie">CHIPS cookie</a>
    <a href="/indexeddb-token">IndexedDB token</a>
    <a href="/status">Status JSON</a>
  </nav>
  <h1>${title}</h1>
  ${body}
</body>
</html>`;

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------

/** Parse a Cookie header into a name→value map. */
function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k) out[k.trim()] = rest.join('=').trim();
  }
  return out;
}

/** Build a Set-Cookie header value. */
function setCookie(name, value, opts = {}) {
  let c = `${name}=${value}; Path=${opts.path || '/'}`;
  if (opts.httpOnly) c += '; HttpOnly';
  if (opts.sameSite) c += `; SameSite=${opts.sameSite}`;
  if (opts.partitioned) c += '; Partitioned';
  if (opts.maxAge !== undefined) c += `; Max-Age=${opts.maxAge}`;
  return c;
}

/** Build a Set-Cookie header that clears a cookie. */
function clearCookie(name, path = '/') {
  return `${name}=; Path=${path}; Max-Age=0`;
}

// ---------------------------------------------------------------------------
// Request body helper
// ---------------------------------------------------------------------------

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

function handleRoot(req, res) {
  const body = `
    <p>This demo app simulates five auth variants from PRD §13.6.</p>
    <ul>
      <li><a href="/cookie-session">(a) Single-origin cookie-session app</a></li>
      <li><a href="/multi-domain-sso">(b) Multi-domain SSO simulation</a></li>
      <li><a href="/localstorage-spa">(c) localStorage-token SPA</a></li>
      <li><a href="/chips-cookie">(d) CHIPS / partitioned-cookie app</a></li>
      <li><a href="/indexeddb-token">(e) IndexedDB-token app</a></li>
    </ul>
    <p>Use <code>POST /login?variant=&lt;v&gt;&amp;user=&lt;name&gt;</code> to log in.</p>`;
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('Sessionist Demo App', body));
}

// (a) Single-origin cookie-session
function handleCookieSession(req, res) {
  const cookies = parseCookies(req.headers['cookie']);
  const user = cookies['sess_user'] || null;
  const loggedIn = Boolean(user);

  const body = `
    <div class="status ${loggedIn ? '' : 'logged-out'}" data-testid="auth-status">
      ${loggedIn ? `Logged in as <strong data-testid="username">${user}</strong>` : 'Not logged in'}
    </div>
    <p>Auth method: <code>session cookie (sess_user)</code></p>
    <form method="POST" action="/login?variant=cookie-session">
      <label>User: <input name="user" value="alice" /></label>
      <input type="submit" value="Log in" />
    </form>
    <form method="POST" action="/logout?variant=cookie-session">
      <input type="submit" value="Log out" />
    </form>`;

  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('(a) Cookie-Session App', body));
}

// (b) Multi-domain SSO simulation
// We simulate multi-domain by using two cookie names on different paths.
function handleMultiDomainSSO(req, res) {
  const cookies = parseCookies(req.headers['cookie']);
  const appUser = cookies['sso_app_user'] || null;
  const authToken = cookies['sso_auth_token'] || null;
  const loggedIn = Boolean(appUser && authToken);

  const body = `
    <div class="status ${loggedIn ? '' : 'logged-out'}" data-testid="auth-status">
      ${
        loggedIn
          ? `Logged in as <strong data-testid="username">${appUser}</strong> (auth token present)`
          : 'Not logged in — both app cookie and auth token required'
      }
    </div>
    <p>Auth method: <code>sso_app_user + sso_auth_token cookies</code> (simulates multi-domain scope)</p>
    <form method="POST" action="/login?variant=multi-domain-sso">
      <label>User: <input name="user" value="bob" /></label>
      <input type="submit" value="Log in (sets both cookies)" />
    </form>
    <form method="POST" action="/logout?variant=multi-domain-sso">
      <input type="submit" value="Log out" />
    </form>`;

  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('(b) Multi-Domain SSO App', body));
}

// (c) localStorage SPA
// Auth token is stored in localStorage by the page itself.
function handleLocalStorageSPA(req, res) {
  const body = `
    <div id="auth-status" class="status logged-out" data-testid="auth-status">
      Checking localStorage…
    </div>
    <p>Auth method: <code>localStorage.sessionist_ls_token</code></p>
    <button onclick="login()">Log in as carol</button>
    <button onclick="logout()">Log out</button>
    <script>
      const TOKEN_KEY = 'sessionist_ls_token';
      function render() {
        const token = localStorage.getItem(TOKEN_KEY);
        const el = document.getElementById('auth-status');
        if (token) {
          const data = JSON.parse(atob(token.split('.')[1] || btoa('{"user":"?"}')));
          el.className = 'status';
          el.innerHTML = 'Logged in as <strong data-testid="username">' + (data.user || '?') + '</strong>';
          el.setAttribute('data-testid', 'auth-status');
        } else {
          el.className = 'status logged-out';
          el.textContent = 'Not logged in';
          el.setAttribute('data-testid', 'auth-status');
        }
      }
      function login() {
        // Fake JWT: header.payload.sig
        const payload = btoa(JSON.stringify({ user: 'carol', exp: Date.now() + 3600000 }));
        localStorage.setItem(TOKEN_KEY, 'fake.' + payload + '.sig');
        render();
      }
      function logout() {
        localStorage.removeItem(TOKEN_KEY);
        render();
      }
      render();
    </script>`;

  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('(c) localStorage SPA', body));
}

// (d) CHIPS / partitioned-cookie
function handleCHIPS(req, res) {
  const cookies = parseCookies(req.headers['cookie']);
  const user = cookies['chips_user'] || null;
  const loggedIn = Boolean(user);

  const body = `
    <div class="status ${loggedIn ? '' : 'logged-out'}" data-testid="auth-status">
      ${loggedIn ? `Logged in as <strong data-testid="username">${user}</strong>` : 'Not logged in'}
    </div>
    <p>Auth method: <code>chips_user cookie</code> (Partitioned / CHIPS flag set)</p>
    <p><em>Note: CHIPS cookies are partitioned by top-level site. The Partitioned flag
    is set in Set-Cookie; whether it is honoured depends on browser support and
    the embedding context.</em></p>
    <form method="POST" action="/login?variant=chips-cookie">
      <label>User: <input name="user" value="dave" /></label>
      <input type="submit" value="Log in" />
    </form>
    <form method="POST" action="/logout?variant=chips-cookie">
      <input type="submit" value="Log out" />
    </form>`;

  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('(d) CHIPS / Partitioned-Cookie App', body));
}

// (e) IndexedDB token — auth intentionally NOT captured by Sessionist
function handleIndexedDB(req, res) {
  const body = `
    <div id="auth-status" class="status logged-out" data-testid="auth-status">
      Checking IndexedDB…
    </div>
    <p>Auth method: <code>IndexedDB — "sessionist-demo" / "auth" store</code></p>
    <p><strong>Important:</strong> Sessionist MVP does not capture IndexedDB auth tokens.
    This scenario must show "not captured" in the UI and fail loudly — not silently
    half-switch. See PRD §9.2 and §13.6(e).</p>
    <button onclick="login()">Log in as eve</button>
    <button onclick="logout()">Log out</button>
    <script>
      const DB_NAME = 'sessionist-demo';
      const STORE   = 'auth';

      function openDB() {
        return new Promise((resolve, reject) => {
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = (e) => {
            e.target.result.createObjectStore(STORE, { keyPath: 'key' });
          };
          req.onsuccess  = (e) => resolve(e.target.result);
          req.onerror    = (e) => reject(e.target.error);
        });
      }

      async function render() {
        const db  = await openDB();
        const tx  = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get('token');
        req.onsuccess = (e) => {
          const record = e.target.result;
          const el = document.getElementById('auth-status');
          if (record) {
            el.className = 'status';
            el.innerHTML = 'Logged in as <strong data-testid="username">' + record.user + '</strong>';
          } else {
            el.className = 'status logged-out';
            el.textContent = 'Not logged in';
          }
          el.setAttribute('data-testid', 'auth-status');
        };
      }

      async function login() {
        const db = await openDB();
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ key: 'token', user: 'eve', exp: Date.now() + 3600000 });
        tx.oncomplete = () => render();
      }

      async function logout() {
        const db = await openDB();
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete('token');
        tx.oncomplete = () => render();
      }

      render();
    </script>`;

  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('(e) IndexedDB-Token App', body));
}

// ---------------------------------------------------------------------------
// SSO /sso path: used by multi-domain-sso sso_auth_token cookie (path=/sso)
// This page is a minimal status page so the /sso path returns 200 not 404.
// ---------------------------------------------------------------------------
function handleSSOPath(req, res) {
  const cookies = parseCookies(req.headers['cookie']);
  const authToken = cookies['sso_auth_token'] || null;
  const body = `
    <div data-testid="auth-status" class="status ${authToken ? '' : 'logged-out'}">
      ${authToken ? `SSO auth token present: <code data-testid="token">${authToken}</code>` : 'No SSO auth token'}
    </div>`;
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(page('SSO Auth Domain', body));
}

// JSON status endpoint — returns auth state readable by Playwright assertions
// without having to parse HTML.
function handleStatus(req, res) {
  const cookies = parseCookies(req.headers['cookie']);
  const status = {
    cookieSession: {
      loggedIn: Boolean(cookies['sess_user']),
      user: cookies['sess_user'] || null,
    },
    multiDomainSSO: {
      loggedIn: Boolean(cookies['sso_app_user'] && cookies['sso_auth_token']),
      user: cookies['sso_app_user'] || null,
    },
    chipsCookie: {
      loggedIn: Boolean(cookies['chips_user']),
      user: cookies['chips_user'] || null,
    },
    // localStorage and IndexedDB cannot be read server-side; clients must check
    // the respective page DOM or localStorage directly.
  };
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(status, null, 2));
}

// ---------------------------------------------------------------------------
// Login / logout POST handlers
// ---------------------------------------------------------------------------

async function handleLogin(req, res, query) {
  await readBody(req); // consume body (form data)
  const params = new URLSearchParams(query.search || '');
  const variant = params.get('variant') || 'cookie-session';
  // Extract user from URL params (fallback to form body parsing is omitted for
  // brevity — tests drive login via query string).
  const user = params.get('user') || 'testuser';

  const headers = { Location: `/${variant}` };

  switch (variant) {
    case 'cookie-session':
      headers['Set-Cookie'] = setCookie('sess_user', user, { httpOnly: true, sameSite: 'Lax' });
      break;
    case 'multi-domain-sso':
      headers['Set-Cookie'] = [
        setCookie('sso_app_user', user, { httpOnly: true, sameSite: 'Lax' }),
        setCookie('sso_auth_token', 'tok-' + Math.random().toString(36).slice(2), {
          httpOnly: true,
          sameSite: 'Lax',
          path: '/sso',
        }),
      ];
      break;
    case 'chips-cookie':
      headers['Set-Cookie'] = setCookie('chips_user', user, {
        sameSite: 'None',
        partitioned: true,
        // Secure would normally be required but localhost exempts it:
      });
      break;
    default:
      break;
  }

  res.writeHead(302, headers);
  res.end();
}

async function handleLogout(req, res, query) {
  await readBody(req);
  const params = new URLSearchParams(query.search || '');
  const variant = params.get('variant') || 'cookie-session';

  const headers = { Location: `/${variant}` };

  switch (variant) {
    case 'cookie-session':
      headers['Set-Cookie'] = clearCookie('sess_user');
      break;
    case 'multi-domain-sso':
      headers['Set-Cookie'] = [clearCookie('sso_app_user'), clearCookie('sso_auth_token', '/sso')];
      break;
    case 'chips-cookie':
      headers['Set-Cookie'] = clearCookie('chips_user');
      break;
    default:
      break;
  }

  res.writeHead(302, headers);
  res.end();
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

async function router(req, res) {
  const parsed = url.parse(req.url || '/', true);
  const pathname = parsed.pathname || '/';
  const method = req.method || 'GET';

  // CORS preflight
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === 'GET') {
    switch (pathname) {
      case '/':
        return handleRoot(req, res);
      case '/cookie-session':
        return handleCookieSession(req, res);
      case '/multi-domain-sso':
        return handleMultiDomainSSO(req, res);
      case '/localstorage-spa':
        return handleLocalStorageSPA(req, res);
      case '/chips-cookie':
        return handleCHIPS(req, res);
      case '/indexeddb-token':
        return handleIndexedDB(req, res);
      case '/sso':
        // SSO second-domain path — hosts the sso_auth_token cookie (path=/sso).
        return handleSSOPath(req, res);
      case '/status':
        return handleStatus(req, res);
      case '/login':
        // GET /login?variant=<v>&user=<u> — convenience redirect for Playwright
        // (avoids needing to send a POST; tests can use page.goto).
        return handleLogin(req, res, parsed);
      case '/logout':
        // GET /logout?variant=<v> — convenience redirect (mirrors POST /logout).
        return handleLogout(req, res, parsed);
      default:
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
    }
  }

  if (method === 'POST') {
    switch (pathname) {
      case '/login':
        return handleLogin(req, res, parsed);
      case '/logout':
        return handleLogout(req, res, parsed);
      default:
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
    }
  }

  res.writeHead(405, { 'Content-Type': 'text/plain' });
  res.end('Method not allowed');
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const server = http.createServer((req, res) => {
  router(req, res).catch((err) => {
    console.error('[demo-app] Error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal server error');
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[demo-app] Listening on http://localhost:${PORT}`);
});

// Graceful shutdown
process.on('SIGTERM', () => server.close());
process.on('SIGINT', () => server.close());
