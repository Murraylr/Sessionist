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

    it('uses http:// scheme for http origins → request pattern is http://host/*', async () => {
      control.setGrantDecision(true);
      await requestOrigin('http://example.com');

      expect(chrome.permissions.request).toHaveBeenCalledOnce();
      const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
      const origins: string[] = (arg as { origins: string[] }).origins;
      expect(origins[0]).toBe('http://example.com/*');
    });

    it('preserves explicit port in the request pattern', async () => {
      control.setGrantDecision(true);
      await requestOrigin('https://example.com:8080');

      expect(chrome.permissions.request).toHaveBeenCalledOnce();
      const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
      const origins: string[] = (arg as { origins: string[] }).origins;
      expect(origins[0]).toBe('https://example.com:8080/*');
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
      // The stored value must be the exact origin string passed to requestOrigin.
      expect(settings.grantedOrigins).toContain('https://example.com');
      // No stored value should end with /* (that would be the chrome pattern, not the origin).
      for (const o of settings.grantedOrigins) {
        expect(o).not.toBe('*://*/*');
        expect(o).not.toBe('<all_urls>');
        expect(o.endsWith('/*')).toBe(false);
      }
    });

    it('persists http:// origin as http://host (not the pattern) to settings.grantedOrigins', async () => {
      await requestOrigin('http://example.com');
      const settings = await getSettings();
      expect(settings.grantedOrigins).toContain('http://example.com');
      for (const o of settings.grantedOrigins) {
        expect(o.endsWith('/*')).toBe(false);
      }
    });

    it('persists origin even when settings already has other origins', async () => {
      // Pre-seed a different origin in settings.
      await (
        await import('@/services/storage/settingsRepository')
      ).patchSettings({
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

    it('chrome.permissions.request IS called even on denial (impl must not skip the call)', async () => {
      await requestOrigin('https://example.com');
      // A buggy implementation that never calls chrome.permissions.request must fail.
      expect(chrome.permissions.request).toHaveBeenCalledOnce();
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

    it('denial for a new origin leaves previously-granted origins intact', async () => {
      // Pre-seed a previously granted origin in settings.
      const { patchSettings } = await import('@/services/storage/settingsRepository');
      await patchSettings({ grantedOrigins: ['https://previously-granted.com'] });
      control.grantOrigin(patternFor('https://previously-granted.com'));

      // Deny a new origin.
      control.setGrantDecision(false);
      await requestOrigin('https://new-denied.com');

      const settings = await getSettings();
      // The previously granted origin must still be there.
      expect(settings.grantedOrigins).toContain('https://previously-granted.com');
      // The denied origin must not appear.
      expect(settings.grantedOrigins).not.toContain('https://new-denied.com');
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
      await (
        await import('@/services/storage/settingsRepository')
      ).patchSettings({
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

  describe('failure path: chrome.permissions.request throws', () => {
    it('rejects or returns false and does NOT persist the origin when permissionRequest fails', async () => {
      control.setFailure({ permissionRequest: true });

      let result: boolean | undefined;
      try {
        result = await requestOrigin('https://example.com');
      } catch {
        // rejection is acceptable for a failure path
        result = undefined;
      }

      // If it returned a value rather than rejecting, it must be false (not true).
      if (result !== undefined) {
        expect(result).toBe(false);
      }

      // The origin must NOT have been persisted to settings.
      const settings = await getSettings();
      expect(settings.grantedOrigins).not.toContain('https://example.com');
    });
  });

  describe('failure path: storageSet throws during grant', () => {
    it('surfaces an error (does not silently swallow) when storage.set fails after a chrome grant', async () => {
      control.setGrantDecision(true);
      control.setFailure({ storageSet: true });

      // The expected behavior: when storage.set fails after chrome grants the permission,
      // the implementation should surface the error (throw/reject). It must not silently
      // return true and pretend the origin was persisted.
      await expect(requestOrigin('https://example.com')).rejects.toThrow();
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
  it('returns exactly true for a previously granted origin', async () => {
    // Set up: grant via both chrome and settings.
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    const result = await revokeOrigin('https://example.com');
    // Must be the exact boolean true, not truthy.
    expect(result).toBe(true);
  });

  it('returns exactly false (or a defined value) for a non-granted origin', async () => {
    const result = await revokeOrigin('https://never-granted.com');
    // The return value must be defined; it must NOT be undefined.
    expect(result).toBeDefined();
    // For a non-granted origin the contract specifies false.
    expect(result).toBe(false);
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

    // chrome.permissions.contains MUST be called — an impl that never calls it must fail.
    expect(chrome.permissions.contains).toHaveBeenCalledOnce();
    const [arg] = (chrome.permissions.contains as ReturnType<typeof vi.fn>).mock.calls[0];
    const origins: string[] = (arg as { origins?: string[] }).origins ?? [];
    expect(origins).not.toContain('*://*/*');
    expect(origins).not.toContain('<all_urls>');
  });

  it('returns false for a different origin even when another is granted', async () => {
    control.grantOrigin(patternFor('https://example.com'));
    const result = await hasOrigin('https://other.com');
    expect(result).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // Killing test: hasOrigin must preserve explicit port in the contains pattern.
  // A mutant using url.hostname instead of url.host strips the port, causing
  // hasOrigin('https://example.com:8080') to check the wrong pattern and return
  // false even when the port-specific permission exists.
  // ---------------------------------------------------------------------------
  it('returns true for a port-specific origin when that port pattern is granted', async () => {
    control.grantOrigin(patternFor('https://example.com:8080'));
    const result = await hasOrigin('https://example.com:8080');
    expect(result).toBe(true);
  });

  it('uses the exact port in the contains call for a port-specific origin', async () => {
    await hasOrigin('https://example.com:8080');
    expect(chrome.permissions.contains).toHaveBeenCalledOnce();
    const [arg] = (chrome.permissions.contains as ReturnType<typeof vi.fn>).mock.calls[0];
    const origins: string[] = (arg as { origins: string[] }).origins;
    // Must include the port — a mutant that strips the port (uses hostname) would use
    // 'https://example.com/*' here and this assertion would fail.
    expect(origins).toContain('https://example.com:8080/*');
    expect(origins).not.toContain('https://example.com/*');
  });

  it('port-specific and port-less origins are independent in chrome.permissions.contains args', async () => {
    // Grant only the standard (port-less) origin.
    control.grantOrigin('https://example.com/*');

    // hasOrigin for the port-specific origin must be false because 'https://example.com:8080/*'
    // is NOT in the granted set. A port-stripping mutant that uses url.hostname (dropping :8080)
    // would call contains({ origins: ['https://example.com/*'] }) — which IS granted — and
    // incorrectly return true.
    const result = await hasOrigin('https://example.com:8080');
    expect(result).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// revokeOrigin — exact-match filter (not prefix/substring match)
// ---------------------------------------------------------------------------

describe('revokeOrigin: exact-match removal (kills includes/startsWith mutants)', () => {
  // A mutant using .filter(o => !o.includes(origin)) would also remove
  // 'https://example.com.evil.com' when revoking 'https://example.com'.
  it('does NOT remove an origin that merely contains the revoked origin as a substring', async () => {
    // Seed two origins where one is a substring of the other.
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({
      grantedOrigins: ['https://example.com', 'https://example.com.evil.com'],
    });
    control.grantOrigin(patternFor('https://example.com'));
    control.grantOrigin(patternFor('https://example.com.evil.com'));

    // Revoke the shorter origin only.
    await revokeOrigin('https://example.com');

    const settings = await getSettings();
    // The sibling that contains 'https://example.com' as a substring must remain.
    expect(settings.grantedOrigins).not.toContain('https://example.com');
    expect(settings.grantedOrigins).toContain('https://example.com.evil.com');
  });

  it('does NOT remove an origin that starts with the revoked origin', async () => {
    // Seed two origins where one starts with the other.
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({
      grantedOrigins: ['https://example.com', 'https://example.com.extra.org'],
    });
    control.grantOrigin(patternFor('https://example.com'));
    control.grantOrigin(patternFor('https://example.com.extra.org'));

    await revokeOrigin('https://example.com');

    const settings = await getSettings();
    expect(settings.grantedOrigins).not.toContain('https://example.com');
    // startsWith mutant would incorrectly remove this sibling.
    expect(settings.grantedOrigins).toContain('https://example.com.extra.org');
  });
});

// ---------------------------------------------------------------------------
// requestOrigin: chrome.permissions.request must always be called
// (kills shortcut-on-already-granted mutant)
// ---------------------------------------------------------------------------

describe('requestOrigin: chrome.permissions.request always called', () => {
  // A mutant may short-circuit by checking settings first and returning true
  // without calling chrome.permissions.request when the origin is already in
  // settings. This would be wrong because: (a) the chrome permission could have
  // been revoked externally, (b) the contract says we delegate to chrome.
  it('calls chrome.permissions.request even when the origin is already in settings.grantedOrigins', async () => {
    // Pre-seed origin in settings but NOT in chrome grantedOrigins.
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });
    // chrome grantedOrigins is empty — permission was externally revoked.

    control.setGrantDecision(true);
    await requestOrigin('https://example.com');

    // A shortcut mutant that returns true from settings without calling chrome must fail here.
    expect(chrome.permissions.request).toHaveBeenCalledOnce();
  });

  it('calls chrome.permissions.request even when origin is already in chrome grantedOrigins', async () => {
    // Pre-grant at chrome level and in settings (both in sync).
    control.grantOrigin(patternFor('https://example.com'));
    const { patchSettings } = await import('@/services/storage/settingsRepository');
    await patchSettings({ grantedOrigins: ['https://example.com'] });

    control.setGrantDecision(true);
    await requestOrigin('https://example.com');

    // The implementation must still call chrome.permissions.request (it's a no-op to chrome
    // when already granted, but the call must happen — skipping it is a contract violation).
    expect(chrome.permissions.request).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// requestOrigin: trailing-slash normalization
// ---------------------------------------------------------------------------

describe('requestOrigin: trailing-slash normalization', () => {
  // A mutant that stores the raw `origin` argument without normalizing would
  // store 'https://example.com/' instead of 'https://example.com', breaking
  // subsequent lookups that use the non-slash form.
  it('stores the normalized origin (no trailing slash) when origin has a trailing slash', async () => {
    control.setGrantDecision(true);
    // Pass origin with trailing slash.
    await requestOrigin('https://example.com/');

    const settings = await getSettings();
    // Must NOT contain the trailing-slash form.
    expect(settings.grantedOrigins).not.toContain('https://example.com/');
    // Must contain the canonical form without trailing slash.
    expect(settings.grantedOrigins).toContain('https://example.com');
  });

  it('builds the chrome pattern correctly for an origin with a trailing slash', async () => {
    control.setGrantDecision(true);
    await requestOrigin('https://example.com/');

    expect(chrome.permissions.request).toHaveBeenCalledOnce();
    const [arg] = (chrome.permissions.request as ReturnType<typeof vi.fn>).mock.calls[0];
    const origins: string[] = (arg as { origins: string[] }).origins;
    // Pattern must be 'https://example.com/*' not 'https://example.com//*' or similar.
    expect(origins[0]).toBe('https://example.com/*');
  });

  it('round-trips: hasOrigin returns true after granting with trailing-slash origin', async () => {
    control.setGrantDecision(true);
    await requestOrigin('https://example.com/');

    // hasOrigin with the canonical form (no slash) must return true.
    const result = await hasOrigin('https://example.com');
    expect(result).toBe(true);
  });
});
