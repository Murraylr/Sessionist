/**
 * Manifest / permission-posture contract (PRD §9.6 / §13.2 / §14, CONTRACTS §12).
 *
 * The trust positioning is the product's core competitive weapon, so the built
 * manifest must stay minimal. These tests assert that posture on the REAL
 * generated manifest (building it once if needed), so a regression in
 * wxt.config.ts or an entrypoint that re-introduces broad access fails CI.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Vitest runs from the project root.
const root = process.cwd();
const manifestPath = resolve(root, '.output/chrome-mv3/manifest.json');

const ALLOWED_PERMISSIONS = new Set(['cookies', 'storage', 'sidePanel', 'scripting', 'activeTab']);

let manifest: Record<string, unknown>;
let raw: string;

beforeAll(() => {
  if (!existsSync(manifestPath)) {
    execSync('npx wxt build', { cwd: root, stdio: 'ignore' });
  }
  raw = readFileSync(manifestPath, 'utf8');
  manifest = JSON.parse(raw);
}, 180_000);

describe('manifest permission posture (PRD §9.6/§13.2/§14)', () => {
  it('is Manifest V3', () => {
    expect(manifest.manifest_version).toBe(3);
  });

  it('declares NO install-time host_permissions', () => {
    expect(manifest.host_permissions).toBeUndefined();
  });

  it('contains no <all_urls> anywhere in the manifest', () => {
    expect(raw).not.toContain('<all_urls>');
  });

  it('declares NO static content_scripts (web storage is injected on demand)', () => {
    const cs = manifest.content_scripts as unknown[] | undefined;
    expect(cs === undefined || cs.length === 0).toBe(true);
  });

  it('does not set action.default_popup (side-panel-first)', () => {
    const action = (manifest.action ?? {}) as Record<string, unknown>;
    expect(action.default_popup).toBeUndefined();
  });

  it('requests only the minimal allowed permissions', () => {
    const perms = (manifest.permissions ?? []) as string[];
    for (const p of perms) expect(ALLOWED_PERMISSIONS.has(p)).toBe(true);
    // The essentials must be present.
    expect(perms).toContain('cookies');
    expect(perms).toContain('storage');
    expect(perms).toContain('sidePanel');
    expect(perms).toContain('scripting');
  });

  it('uses optional_host_permissions for runtime host access', () => {
    expect(manifest.optional_host_permissions).toBeDefined();
  });

  it('registers the side panel', () => {
    const sp = manifest.side_panel as Record<string, unknown> | undefined;
    expect(sp?.default_path).toBe('sidepanel.html');
  });
});
