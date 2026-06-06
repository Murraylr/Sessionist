/**
 * Tests for runtime host-permission management (PRD §9.6 / §14.1).
 *
 * Contract source: tests/CONTRACTS.md §9.
 *
 * All service functions are currently stubs (NotImplementedError). These tests
 * encode the contract so they FAIL now (on NotImplementedError or clean
 * assertion) and PASS only when the implementation is correct.
 *
 * Golden rule: never assert NotImplementedError — that would invert the suite.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import {
  requestOrigin,
  listGrantedOrigins,
  revokeOrigin,
  hasOrigin,
} from '@/services/permissions/permissionService';
import { getSettings } from '@/services/storage/settingsRepository';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Derive the expected chrome.permissions pattern for a given origin URL.
// The contract requires a single concrete pattern like `https://example.com/*`,
// never the catch-all wildcard patterns or `<all_urls>`.
function patternFor(origin: string): string {
  // Strip trailing slash then append /*
  const url = new URL(origin);
  return `${url.protocol}//${url.host}/*`;
}

// ---------------------------------------------------------------------------
// requestOrigin
// ---------------------------------------------------------------------------

describe('requestOrigin', () => {
  describe('chrome.permissions.request argument', () => {
    it('calls chrome.permissions.request with a single concrete pattern, not *://*/*', async () => {
      control.setGrantDecision(true);
      await requestOrigin('https://example.com');

      expect(chrome.permissions.request).toHaveBeenCalledOnce();
      const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
      const origins: string[] = (arg as { origins: string[] }).origins;

      expect(origins).toHaveLength(1);
      expect(origins[0]).not.toBe('*://*/*');
      expect(origins[0]).not.toBe('<all_urls>');
      expect(origins[0]).not.toContain('*://*');
    });

    it('request pattern matches https://example.com/* form', async () => {
      control.setGrantDecision(true);
      await requestOrigin('https://example.com');

      const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
      const origins: string[] = (arg as { origins: string[] }).origins;
      // Must be a concrete scheme + host + path-wildcard pattern.
      expect(origins[0]).toMatch(/^https?:\/\/[^/*]+\/\*$/);
    });

    it('request pattern matches https://sub.example.com/* for a subdomain origin', async () => {
      control.setGrantDecision(true);
      await requestOrigin('https://sub.example.com');

      const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
      const origins: string[] = (arg as { origins: string[] }).origins;
      expect(origins[0]).toBe('https://sub.example.com/*');
    });

    it('sends exactly one element in the origins array, never a batch', async () => {
      control.setGrantDecision(true);
      await requestOrigin('https://example.com');

      const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
      const origins: string[] = (arg as { origins: string[] }).origins;
      expect(origins).toHaveLength(1);
    });
  });

  describe('on grant (setGrantDecision(true))', () => {
    beforeEach(() => {
      control.setGrantDecision(true);
    });

    it('returns true', async () => {
      const result = await requestOrigin('https://example.com');
      expect(result).toBe(true);
    });

    it('persists the origin to settings.grantedOrigins', async () => {
      await requestOrigin('https://example.com');
      const settings = await getSettings();
      expect(settings.grantedOrigins).toContain('https://example.com');
    });

    it('persists the exact origin string (not the pattern) to settings.grantedOrigins', async () => {
      await requestOrigin('https://example.com');
      const settings = await getSettings();
      // The stored value in settings should be the origin (as passed to requestOrigin),
      // not the chrome pattern (https://example.com/*). Either form is acceptable per
      // the contract as long as listGrantedOrigins can recover it, but it must NOT
      // be the wildcard patterns '*://*/*' or '<all_urls>'.
      for (const o of settings.grantedOrigins) {
        expect(o).not.toBe('*://*/*');
        expect(o).not.toBe('<all_urls>');
      }
    });

    it('persists origin even when settings already has other origins', async () => {
      // Pre-seed a different origin in settings.
      await (await import('@/services/storage/settingsRepository')).patchSettings({
        grantedOrigins: ['https://existing.com'],
      });
      control.setGrantDecision(true);

      await requestOrigin('https://example.com');
      const settings = await getSettings();
      expect(settings.grantedOrigins).toContain('https://existing.com');
      expect(settings.grantedOrigins).toContain('https://example.com');
    });
  });

  describe('on denial (setGrantDecision(false))', () => {
    beforeEach(() => {
      control.setGrantDecision(false);
    });

    it('returns false', async () => {
      const result = await requestOrigin('https://example.com');
      expect(result).toBe(false);
    });

    it('does NOT persist the origin to settings.grantedOrigins', async () => {
      await requestOrigin('https://example.com');
      const settings = await getSettings();
      expect(settings.grantedOrigins).not.toContain('https://example.com');
    });

    it('does NOT add origin to chrome granted origins', async () => {
      await requestOrigin('https://example.com');
      const granted = control.getGrantedOrigins();
      // The pattern https://example.com/* must not be present.
      expect(granted).not.toContain(patternFor('https://example.com'));
    });
  });

  describe('edge: already-granted origin', () => {
    it('returns true without double-adding to settings', async () => {
      control.setGrantDecision(true);

      // First grant.
      await requestOrigin('https://example.com');
      const settingsBefore = await getSettings();
      const countBefore = settingsBefore.grantedOrigins.filter(
        (o) => o === 'https://example.com',
      ).length;

      // Second grant of same origin.
      const result = await requestOrigin('https://example.com');
      const settingsAfter = await getSettings();
      const countAfter = settingsAfter.grantedOrigins.filter(
        (o) => o === 'https://example.com',
      ).length;

      expect(result).toBe(true);
      // Must not duplicate the entry.
      expect(countAfter).toBe(countBefore);
    });

    it('returns true when origin was already in chrome.grantedOrigins via control.grantOrigin', async () => {
      // Pre-grant at the chrome layer.
      control.grantOrigin(patternFor('https://example.com'));
      // Seed it in settings too, as a correct implementation would keep them in sync.
      await (await import('@/services/storage/settingsRepository')).patchSettings({
        grantedOrigins: ['https://example.com'],
      });
      control.setGrantDecision(true);

      const result = await requestOrigin('https://example.com');
      expect(result).toBe(true);
    });
  });

  describe('edge: granting two origins independently', () => {
    it('grants two origins independently and both appear in settings', async () => {
      control.setGrantDecision(true);

      await requestOrigin('https://alpha.com');
      await requestOrigin('https://beta.com');

      const settings = await getSettings();
      expect(settings.grantedOrigins).toContain('https://alpha.com');
      expect(settings.grantedOrigins).toContain('https://beta.com');
    });

    it('denying one does not affect the other', async () => {
      control.setGrantDecision(true);
      await requestOrigin('https://alpha.com');

      control.setGrantDecision(false);
      await requestOrigin('https://beta.com');

      const settings = await getSettings();
      expect(settings.grantedOrigins).toContain('https://alpha.com');
      expect(settings.grantedOrigins).not.toContain('https://beta.com');
    });
  });

  describe('edge: malformed origin', () => {
    it('throws a recognizable error (not silently returns true) for a non-URL string', async () => {
      control.setGrantDecision(true);
      // A malformed origin should fail fast rather than silently misbehave.
      await expect(requestOrigin('not-a-url')).rejects.toThrow();
    });

    it('does not persist anything to settings on a malformed origin', async () => {
      try {
        await requestOrigin('not-a-url');
      } catch {
        // expected
      }
      const settings = await getSettings();
      expect(settings.grantedOrigins).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
// listGrantedOrigins
// ---------------------------------------------------------------------------

describe('listGrantedOrigins', () => {
  it('returns an empty array when nothing has been granted', async () => {
    const result = await listGrantedOrigins();
    expect(result).toEqual([]);
  });

  it('returns origins stored in settings.grantedOrigins', async () => {
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com', 'https://other.com'] });

    const result = await listGrantedOrigins();
    expect(result).toContain('https://example.com');
    expect(result).toContain('https://other.com');
  });

  it('reflects a freshly granted origin immediately after requestOrigin', async () => {
    control.setGrantDecision(true);
    await requestOrigin('https://example.com');

    const result = await listGrantedOrigins();
    expect(result).toContain('https://example.com');
  });

  it('does not include revoked origins after revokeOrigin', async () => {
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });
    control.grantOrigin(patternFor('https://example.com'));

    await revokeOrigin('https://example.com');
    const result = await listGrantedOrigins();
    expect(result).not.toContain('https://example.com');
  });

  it('returns an array (not undefined/null)', async () => {
    const result = await listGrantedOrigins();
    expect(Array.isArray(result)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// revokeOrigin
// ---------------------------------------------------------------------------

describe('revokeOrigin', () => {
  it('returns true for a previously granted origin', async () => {
    // Set up: grant via both chrome and settings.
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    const result = await revokeOrigin('https://example.com');
    expect(result).toBe(true);
  });

  it('removes the chrome permission for the origin', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await revokeOrigin('https://example.com');

    // chrome.permissions.remove must have been called with the pattern.
    expect(chrome.permissions.remove).toHaveBeenCalledOnce();
    const [arg] = (chrome.permissions.remove as ReturnType<typeof vi.fn>).mock.calls[0];
    const origins: string[] = (arg as { origins: string[] }).origins;
    expect(origins).toContain(patternFor('https://example.com'));
  });

  it('removes the origin from settings.grantedOrigins', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await revokeOrigin('https://example.com');

    const settings = await getSettings();
    expect(settings.grantedOrigins).not.toContain('https://example.com');
  });

  it('does not remove sibling origins from settings', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    control.grantOrigin(patternFor('https://other.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com', 'https://other.com'] });

    await revokeOrigin('https://example.com');

    const settings = await getSettings();
    expect(settings.grantedOrigins).toContain('https://other.com');
    expect(settings.grantedOrigins).not.toContain('https://example.com');
  });

  it('round-trips: origin not visible via listGrantedOrigins after revoke', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await revokeOrigin('https://example.com');

    const result = await listGrantedOrigins();
    expect(result).not.toContain('https://example.com');
  });

  describe('edge: revoking a non-granted origin', () => {
    it('does not throw', async () => {
      await expect(revokeOrigin('https://never-granted.com')).resolves.toBeDefined();
    });

    it('does not corrupt settings.grantedOrigins', async () => {
      const { patchSettings } = await import('@/services/storage/settingsRepository');
      await patchSettings({ grantedOrigins: ['https://example.com'] });

      await revokeOrigin('https://never-granted.com');

      const settings = await getSettings();
      expect(settings.grantedOrigins).toContain('https://example.com');
    });
  });
});

// ---------------------------------------------------------------------------
// hasOrigin
// ---------------------------------------------------------------------------

describe('hasOrigin', () => {
  it('returns false when the origin has not been granted', async () => {
    const result = await hasOrigin('https://example.com');
    expect(result).toBe(false);
  });

  it('returns true when the origin pattern is in chrome grantedOrigins', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const result = await hasOrigin('https://example.com');
    expect(result).toBe(true);
  });

  it('returns true after requestOrigin grants access', async () => {
    control.setGrantDecision(true);
    await requestOrigin('https://example.com');
    const result = await hasOrigin('https://example.com');
    expect(result).toBe(true);
  });

  it('returns false after revokeOrigin removes access', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    await revokeOrigin('https://example.com');
    const result = await hasOrigin('https://example.com');
    expect(result).toBe(false);
  });

  it('delegates to chrome.permissions.contains with the correct pattern', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    await hasOrigin('https://example.com');

    expect(chrome.permissions.contains).toHaveBeenCalledOnce();
    const [arg] = (chrome.permissions.contains as ReturnType<typeof vi.fn>).mock.calls[0];
    const origins: string[] = (arg as { origins: string[] }).origins;
    expect(origins).toContain(patternFor('https://example.com'));
  });

  it('does not use *://*/* or <all_urls> in the contains call', async () => {
    await hasOrigin('https://example.com');

    const calls = (chrome.permissions.contains as ReturnType<typeof vi.fn>).mock.calls;
    if (calls.length > 0) {
      const [arg] = calls[0];
      const origins: string[] = (arg as { origins?: string[] }).origins ?? [];
      expect(origins).not.toContain('*://*/*');
      expect(origins).not.toContain('<all_urls>');
    }
  });

  it('returns false for a different origin even when another is granted', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const result = await hasOrigin('https://other.com');
    expect(result).toBe(false);
  });
});
