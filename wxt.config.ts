import { defineConfig } from 'wxt';

// WXT configuration. See https://wxt.dev
// Manifest V3, minimal install-time permissions. Host access is requested at
// runtime when the user acts on a site (see PRD §9.6 / §14.1).
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Canonical WXT layout: everything under src/. WXT then maps `@` -> src,
  // matching the tsconfig `@/*` paths mapping used by tsc.
  srcDir: 'src',
  imports: false, // explicit imports only — keep the skeleton legible.
  manifest: {
    name: 'Sessionist — Cookie Editor, Session Manager & Playwright Export',
    description:
      'Save, switch, and export browser session identities. Cookie editor, session profiles, and Playwright storageState export for developers and QA.',
    // Minimum viable install-time permissions (PRD §9.6 / §13.2). `tabs` is
    // intentionally omitted — it would expose every tab's URL/title; `activeTab`
    // + per-origin host grants cover the active-tab model. Multi-tab coordination
    // (which would need `tabs`) is P1/cut from MVP (PRD §17).
    permissions: ['cookies', 'storage', 'sidePanel', 'scripting', 'activeTab'],
    // No <all_urls> at install. Host access is requested at runtime via
    // chrome.permissions.request (optional_host_permissions).
    optional_host_permissions: ['*://*/*'],
    action: {
      default_title: 'Sessionist',
    },
    // Open the side panel when the toolbar icon is clicked (wired in background).
    side_panel: {
      default_path: 'sidepanel.html',
    },
  },
  hooks: {
    // WXT binds the popup entrypoint to action.default_popup, which would make
    // the toolbar icon open the popup. PRD §13.1 is side-panel-first, so strip
    // default_popup — the icon then opens the side panel (openPanelOnActionClick
    // is set in the background). The popup remains a buildable P1 surface.
    'build:manifestGenerated': (_wxt, manifest) => {
      if (manifest.action) delete manifest.action.default_popup;
    },
  },
  vite: () => ({
    css: {
      postcss: './postcss.config.js',
    },
  }),
});
