/**
 * Router integration tests for permission message types (CONTRACTS.md §9 / §13).
 *
 * Verifies that handleRequest dispatches permissions/list, permissions/request,
 * and permissions/revoke to the permission service and returns the service's
 * return value through the router.
 *
 * The service functions are currently stubs, so every test here will fail until
 * permissionService is implemented. That is intentional — tests MUST fail now
 * and pass only against a correct implementation.
 */

import { describe, it, expect } from 'vitest';
import { control } from '../harness/fakeChrome';
import { handleRequest } from '@/background/router';
import { getSettings, patchSettings } from '@/services/storage/settingsRepository';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function patternFor(origin: string): string {
  const url = new URL(origin);
  return `${url.protocol}//${url.host}/*`;
}

// ---------------------------------------------------------------------------
// permissions/list
// ---------------------------------------------------------------------------

describe('router: permissions/list', () => {
  it('returns an array (empty when nothing granted)', async () => {
    const result = await handleRequest({ type: 'permissions/list' });
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(0);
  });

  it('returns all stored grantedOrigins', async () => {
    await patchSettings({ grantedOrigins: ['https://alpha.com', 'https://beta.com'] });

    const result = await handleRequest({ type: 'permissions/list' });
    expect(result).toContain('https://alpha.com');
    expect(result).toContain('https://beta.com');
  });
});

// ---------------------------------------------------------------------------
// permissions/request
// ---------------------------------------------------------------------------

describe('router: permissions/request', () => {
  it('returns true when chrome grants the request', async () => {
    control.setGrantDecision(true);
    const result = await handleRequest({
      type: 'permissions/request',
      origin: 'https://example.com',
    });
    expect(result).toBe(true);
  });

  it('returns false when chrome denies the request', async () => {
    control.setGrantDecision(false);
    const result = await handleRequest({
      type: 'permissions/request',
      origin: 'https://example.com',
    });
    expect(result).toBe(false);
  });

  it('persists the origin to settings after a grant via the router', async () => {
    control.setGrantDecision(true);
    await handleRequest({ type: 'permissions/request', origin: 'https://example.com' });

    const settings = await getSettings();
    expect(settings.grantedOrigins).toContain('https://example.com');
  });

  it('does not persist on denial via the router', async () => {
    control.setGrantDecision(false);
    await handleRequest({ type: 'permissions/request', origin: 'https://example.com' });

    const settings = await getSettings();
    expect(settings.grantedOrigins).not.toContain('https://example.com');
  });

  it('calls chrome.permissions.request with a concrete pattern, not *://*/*', async () => {
    control.setGrantDecision(true);
    await handleRequest({ type: 'permissions/request', origin: 'https://example.com' });

    expect(chrome.permissions.request).toHaveBeenCalledOnce();
    const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
    const origins: string[] = (arg as { origins: string[] }).origins;
    expect(origins[0]).not.toBe('*://*/*');
    expect(origins[0]).not.toBe('<all_urls>');
    expect(origins[0]).toMatch(/^https?:\/\/[^/*]+\/\*$/);
  });
});

// ---------------------------------------------------------------------------
// permissions/revoke
// ---------------------------------------------------------------------------

describe('router: permissions/revoke', () => {
  it('returns true after revoking a previously granted origin', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    const result = await handleRequest({
      type: 'permissions/revoke',
      origin: 'https://example.com',
    });
    expect(result).toBe(true);
  });

  it('removes the origin from settings after revoke via router', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await handleRequest({ type: 'permissions/revoke', origin: 'https://example.com' });

    const settings = await getSettings();
    expect(settings.grantedOrigins).not.toContain('https://example.com');
  });

  it('removes the chrome permission after revoke via router', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await handleRequest({ type: 'permissions/revoke', origin: 'https://example.com' });

    expect(chrome.permissions.remove).toHaveBeenCalledOnce();
  });

  it('revoke does not remove sibling origins', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    control.grantOrigin(patternFor('https://other.com'));
    await patchSettings({ grantedOrigins: ['https://example.com', 'https://other.com'] });

    await handleRequest({ type: 'permissions/revoke', origin: 'https://example.com' });

    const settings = await getSettings();
    expect(settings.grantedOrigins).toContain('https://other.com');
  });

  it('permissions/list after revoke no longer includes revoked origin', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await handleRequest({ type: 'permissions/revoke', origin: 'https://example.com' });
    const list = await handleRequest({ type: 'permissions/list' });

    expect(list).not.toContain('https://example.com');
  });
});

// ---------------------------------------------------------------------------
// Full round-trip: request → list → revoke → list
// ---------------------------------------------------------------------------

describe('router: full permission lifecycle round-trip', () => {
  it('request → list → revoke → list', async () => {
    control.setGrantDecision(true);

    // Grant via router.
    const granted = await handleRequest({
      type: 'permissions/request',
      origin: 'https://lifecycle.com',
    });
    expect(granted).toBe(true);

    // Must appear in list.
    const afterGrant = await handleRequest({ type: 'permissions/list' });
    expect(afterGrant).toContain('https://lifecycle.com');

    // Revoke via router.
    await handleRequest({ type: 'permissions/revoke', origin: 'https://lifecycle.com' });

    // Must be gone from list.
    const afterRevoke = await handleRequest({ type: 'permissions/list' });
    expect(afterRevoke).not.toContain('https://lifecycle.com');
  });

  it('two independent origins can be granted and revoked independently', async () => {
    control.setGrantDecision(true);

    await handleRequest({ type: 'permissions/request', origin: 'https://alpha.com' });
    await handleRequest({ type: 'permissions/request', origin: 'https://beta.com' });

    // Both must appear.
    let list = await handleRequest({ type: 'permissions/list' });
    expect(list).toContain('https://alpha.com');
    expect(list).toContain('https://beta.com');

    // Revoke only alpha.
    await handleRequest({ type: 'permissions/revoke', origin: 'https://alpha.com' });

    list = await handleRequest({ type: 'permissions/list' });
    expect(list).not.toContain('https://alpha.com');
    expect(list).toContain('https://beta.com');
  });
});
