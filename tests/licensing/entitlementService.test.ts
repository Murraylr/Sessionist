/**
 * Tests for the entitlement service (PRD §11 / CONTRACTS.md §8).
 *
 * These tests encode the contract so they fail cleanly now (the service throws
 * NotImplementedError) and pass only when correctly implemented.
 * We NEVER assert NotImplementedError.
 *
 * Dependency: verifyLicenseKey is a real dependency here; the tests rely on the
 * shared in-memory key injected via setLicensePublicKey so that activateLicense
 * can perform a real signature check. This is intentional — entitlement activation
 * is the interop point described in CONTRACTS §8.
 *
 * chrome.storage.local is provided by the fakeChrome harness (tests/setup.ts).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  getEntitlement,
  activateLicense,
  startCheckout,
  hasPro,
  isPaidTier,
} from '@/services/licensing/entitlementService';
import { setLicensePublicKey } from '@/services/licensing/licenseVerifier';
import { control } from '../harness/fakeChrome';

// ---------------------------------------------------------------------------
// Shared crypto helpers (same assumptions as licenseVerifier.test.ts)
// ---------------------------------------------------------------------------

function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes).toString('base64url');
}

function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes).toString('base64');
}

interface KeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyBase64: string;
  privateKeyBase64: string;
}

async function generateKeyPair(): Promise<KeyPair> {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const rawPub = await crypto.subtle.exportKey('raw', kp.publicKey);
  const pkcs8Priv = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  return {
    privateKey: kp.privateKey,
    publicKey: kp.publicKey,
    publicKeyBase64: toBase64(rawPub),
    privateKeyBase64: toBase64(pkcs8Priv),
  };
}

interface LicensePayload {
  subjectId: string;
  tier: 'pro';
  issuedAt: string;
  validUntil?: string;
}

async function mintKey(kp: KeyPair, payload: LicensePayload): Promise<string> {
  const payloadJson = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(payloadJson);
  const payloadB64u = toBase64Url(payloadBytes);
  const sig = await crypto.subtle.sign('Ed25519', kp.privateKey, payloadBytes);
  return `${payloadB64u}.${toBase64Url(sig)}`;
}

// ---------------------------------------------------------------------------
// Setup — fresh keypair + public key injection per test
// ---------------------------------------------------------------------------

let kp: KeyPair;

beforeEach(async () => {
  // control.reset() is called by tests/setup.ts beforeEach, which clears
  // chrome.storage.local — so each test starts with no persisted entitlement.
  kp = await generateKeyPair();
  setLicensePublicKey(kp.publicKeyBase64);
});

// ---------------------------------------------------------------------------
// CONTRACTS §8: getEntitlement
// ---------------------------------------------------------------------------

describe('getEntitlement', () => {
  it('returns the free default when no license has been activated', async () => {
    const ent = await getEntitlement();

    expect(ent.subjectId).toBe('local');
    expect(ent.tier).toBe('free');
  });

  it('returns an object (never null/undefined)', async () => {
    const ent = await getEntitlement();
    expect(ent).not.toBeNull();
    expect(ent).not.toBeUndefined();
    expect(typeof ent).toBe('object');
  });

  it('never throws — always returns an entitlement object even if storage is empty', async () => {
    await expect(getEntitlement()).resolves.toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// CONTRACTS §8: activateLicense — valid key
// ---------------------------------------------------------------------------

describe('activateLicense — valid key', () => {
  it('verifies, persists, and returns pro entitlement', async () => {
    const key = await mintKey(kp, {
      subjectId: 'buyer-1',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const ent = await activateLicense(key);

    expect(ent.tier).toBe('pro');
    expect(ent.subjectId).toBe('buyer-1');
  });

  it('getEntitlement reflects pro after activateLicense succeeds', async () => {
    const key = await mintKey(kp, {
      subjectId: 'buyer-2',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    await activateLicense(key);
    const ent = await getEntitlement();

    expect(ent.tier).toBe('pro');
    expect(ent.subjectId).toBe('buyer-2');
  });

  it('preserves validUntil from the license payload', async () => {
    const validUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const key = await mintKey(kp, {
      subjectId: 'buyer-3',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil,
    });

    const ent = await activateLicense(key);

    expect(ent.validUntil).toBe(validUntil);
  });

  it('re-activating with a new valid key updates the stored entitlement', async () => {
    const key1 = await mintKey(kp, {
      subjectId: 'original-buyer',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key1);

    const kp2 = await generateKeyPair();
    setLicensePublicKey(kp2.publicKeyBase64);
    const key2 = await mintKey(kp2, {
      subjectId: 'new-buyer',
      tier: 'pro',
      issuedAt: '2026-06-01T00:00:00.000Z',
    });
    await activateLicense(key2);

    const ent = await getEntitlement();
    expect(ent.subjectId).toBe('new-buyer');
    expect(ent.tier).toBe('pro');
  });

  it('returns pro (not null, not free) for a valid key — positive path', async () => {
    // Kills mutation: always return FREE / return null
    const key = await mintKey(kp, {
      subjectId: 'always-pro',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const ent = await activateLicense(key);
    expect(ent).not.toBeNull();
    expect(ent.tier).toBe('pro');
    expect(ent.subjectId).toBe('always-pro');
  });

  it('persists the signed licenseKey string to storage (not just entitlement object)', async () => {
    // Kills mutation: only persist {tier:'pro'} without the key — re-verify would fail
    const key = await mintKey(kp, {
      subjectId: 'key-persist',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    const storage = control.getStorage();
    const storedKey = storage['licenseKey'];
    expect(typeof storedKey).toBe('string');
    expect(storedKey).toBe(key);
  });

  it('getEntitlement re-reads from storage (not memory) after activation', async () => {
    const key = await mintKey(kp, {
      subjectId: 'storage-read',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    // Call getEntitlement multiple times — each call re-reads from storage
    const ent1 = await getEntitlement();
    const ent2 = await getEntitlement();
    expect(ent1.tier).toBe('pro');
    expect(ent2.tier).toBe('pro');
    expect(ent1.subjectId).toBe('storage-read');
    expect(ent2.subjectId).toBe('storage-read');
  });
});

// ---------------------------------------------------------------------------
// CONTRACTS §8: activateLicense — invalid key must NOT persist pro
// ---------------------------------------------------------------------------

describe('activateLicense — invalid key', () => {
  it('does not persist pro for a tampered key (rejects or returns free)', async () => {
    const key = await mintKey(kp, {
      subjectId: 'tamper',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    // Flip a byte in the payload
    const [payloadB64u, sigB64u] = key.split('.');
    const bytes = Buffer.from(payloadB64u, 'base64url');
    bytes[0] ^= 0x01;
    const badKey = `${bytes.toString('base64url')}.${sigB64u}`;

    // The service must either reject (throw) or return free — either is compliant.
    let result: Awaited<ReturnType<typeof activateLicense>> | null = null;
    try {
      result = await activateLicense(badKey);
    } catch {
      // Threw — that's fine, just check nothing was persisted.
    }

    // If it returned something, it must be free.
    if (result !== null) {
      expect(result.tier).not.toBe('pro');
    }

    // Regardless, getEntitlement must remain free.
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not persist pro for a key signed by a different private key', async () => {
    const kp2 = await generateKeyPair();
    const badKey = await mintKey(kp2, {
      subjectId: 'wrong-signer',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    // kp's public key is in the verifier; kp2 signed the key → invalid

    try {
      await activateLicense(badKey);
    } catch {
      // expected
    }

    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not persist pro for an expired key', async () => {
    const expiredKey = await mintKey(kp, {
      subjectId: 'expired',
      tier: 'pro',
      issuedAt: '2020-01-01T00:00:00.000Z',
      validUntil: '2021-01-01T00:00:00.000Z',
    });

    try {
      await activateLicense(expiredKey);
    } catch {
      // expected
    }

    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not persist pro for a completely malformed key string', async () => {
    try {
      await activateLicense('not-a-valid-key-at-all');
    } catch {
      // expected
    }

    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not persist pro for an empty string key', async () => {
    try {
      await activateLicense('');
    } catch {
      // expected
    }

    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not write licenseKey to storage for an invalid key', async () => {
    // Kills mutation: persist key unconditionally (skip verify-then-persist logic)
    const badKey = 'completely.invalid';
    try {
      await activateLicense(badKey);
    } catch {
      // ok
    }

    const storage = control.getStorage();
    // Either no licenseKey stored, or it's not the invalid bad key
    if ('licenseKey' in storage) {
      expect(storage['licenseKey']).not.toBe(badKey);
    }
    // And getEntitlement must still return free
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not persist pro for a key with sig flipped on the last byte', async () => {
    const key = await mintKey(kp, {
      subjectId: 'flip-last',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const [payloadB64u, sigB64u] = key.split('.');
    const sigBytes = Buffer.from(sigB64u, 'base64url');
    sigBytes[63] ^= 0x01;
    const badKey = `${payloadB64u}.${sigBytes.toString('base64url')}`;

    try {
      await activateLicense(badKey);
    } catch {
      // ok
    }

    expect((await getEntitlement()).tier).toBe('free');
  });
});

// ---------------------------------------------------------------------------
// CONTRACTS §8: tampered cached entitlement must NOT grant pro
// ---------------------------------------------------------------------------

describe('tampered cached entitlement', () => {
  it('does not grant pro when chrome.storage holds a pro entitlement with no backing key', async () => {
    // Directly inject a pro entitlement object into storage, bypassing activateLicense.
    // This simulates an attacker editing the extension's storage. The service
    // must re-verify on read and fall back to free.
    control.seedStorage({
      entitlement: { subjectId: 'hacker', tier: 'pro' },
    });

    const ent = await getEntitlement();

    // If the service re-verifies (no backing key in storage) it must return free.
    expect(ent.tier).toBe('free');
  });

  it('does not grant pro when the stored license key is absent but tier is pro', async () => {
    control.seedStorage({
      entitlement: { subjectId: 'no-key-user', tier: 'pro', validUntil: undefined },
      licenseKey: null,
    });

    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('grants pro when both the entitlement and valid backing key are stored', async () => {
    const key = await mintKey(kp, {
      subjectId: 'legit',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    const ent = await getEntitlement();
    expect(ent.tier).toBe('pro');
    expect(ent.subjectId).toBe('legit');
  });

  it('does not grant pro when licenseKey in storage is an empty string', async () => {
    control.seedStorage({ licenseKey: '' });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not grant pro when stored licenseKey was signed by a now-rotated public key', async () => {
    // Activate with kp, then rotate to kp2 — the stored key is now invalid
    const key = await mintKey(kp, {
      subjectId: 'pre-rotation',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    // Rotate public key — old key is now invalid
    const kp2 = await generateKeyPair();
    setLicensePublicKey(kp2.publicKeyBase64);

    // Re-read — must return free since the stored key no longer verifies
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not grant pro when the stored licenseKey is an expired key seeded directly', async () => {
    // Seed an already-expired key directly (bypassing activateLicense which would reject it)
    const expiredKey = await mintKey(kp, {
      subjectId: 'was-valid',
      tier: 'pro',
      issuedAt: '2020-01-01T00:00:00.000Z',
      validUntil: '2021-01-01T00:00:00.000Z',
    });
    control.seedStorage({ licenseKey: expiredKey });

    // getEntitlement must re-verify on read and return free
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });
});

// ---------------------------------------------------------------------------
// CONTRACTS §8: hasPro
// ---------------------------------------------------------------------------

describe('hasPro', () => {
  it('returns false by default (free tier)', async () => {
    expect(await hasPro()).toBe(false);
  });

  it('returns true after activating a valid pro license', async () => {
    const key = await mintKey(kp, {
      subjectId: 'pro-check',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    expect(await hasPro()).toBe(true);
  });

  it('returns false when the cached entitlement is tampered to pro but has no key', async () => {
    control.seedStorage({
      entitlement: { subjectId: 'tamper', tier: 'pro' },
    });
    expect(await hasPro()).toBe(false);
  });

  it('returns false after the licenseKey in storage has been cleared', async () => {
    const key = await mintKey(kp, {
      subjectId: 'clear-test',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);
    expect(await hasPro()).toBe(true);

    await chrome.storage.local.clear();
    expect(await hasPro()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// STRENGTHENED: isPaidTier pure predicate — direct test, not tautological
// ---------------------------------------------------------------------------

describe('isPaidTier — pure predicate (CONTRACTS §8: pro|team → true)', () => {
  it('isPaidTier("pro") === true', () => {
    expect(isPaidTier('pro')).toBe(true);
  });

  it('isPaidTier("team") === true', () => {
    expect(isPaidTier('team')).toBe(true);
  });

  it('isPaidTier("free") === false', () => {
    expect(isPaidTier('free')).toBe(false);
  });

  it('isPaidTier is synchronous (not a Promise)', () => {
    // Kills mutation: make isPaidTier always return true
    const result = isPaidTier('free');
    expect(result).toBe(false);
    expect(result).not.toBeInstanceOf(Promise);
  });

  it('isPaidTier("pro") and isPaidTier("team") are BOTH true — not just one', () => {
    // Kills mutation: only pro→true, team→false (or vice versa)
    expect(isPaidTier('pro')).toBe(true);
    expect(isPaidTier('team')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// ADDED GAP: malformed stored licenseKey (non-string / garbage) → free, no throw
// ---------------------------------------------------------------------------

describe('getEntitlement — malformed stored licenseKey', () => {
  it('returns free when stored licenseKey is a number (not a string)', async () => {
    control.seedStorage({ licenseKey: 12345 });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('returns free when stored licenseKey is an object', async () => {
    control.seedStorage({ licenseKey: { bad: 'data' } });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('returns free when stored licenseKey is null', async () => {
    control.seedStorage({ licenseKey: null });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('returns free when stored licenseKey is a garbage string', async () => {
    control.seedStorage({ licenseKey: '!!!garbage!!!' });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('does not throw for any malformed stored key — always returns free gracefully', async () => {
    control.seedStorage({ licenseKey: undefined });
    await expect(getEntitlement()).resolves.toMatchObject({ tier: 'free' });
  });

  it('returns free when stored licenseKey is a boolean true', async () => {
    control.seedStorage({ licenseKey: true });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });

  it('returns free when stored licenseKey is an array', async () => {
    control.seedStorage({ licenseKey: ['key1', 'key2'] });
    const ent = await getEntitlement();
    expect(ent.tier).toBe('free');
  });
});

// ---------------------------------------------------------------------------
// ADDED GAP: startCheckout — asserts POST goes to worker /checkout URL
// ---------------------------------------------------------------------------

describe('startCheckout', () => {
  it('returns an object with a checkoutUrl string', async () => {
    const originalFetch = globalThis.fetch;
    const fakeCheckoutUrl = 'https://checkout.stripe.com/pay/cs_test_abc123';
    let capturedUrl: string | undefined;
    globalThis.fetch = async (url: RequestInfo | URL, _init?: RequestInit) => {
      capturedUrl =
        typeof url === 'string' ? url : url instanceof URL ? url.href : (url as Request).url;
      return new Response(JSON.stringify({ checkoutUrl: fakeCheckoutUrl }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    try {
      const result = await startCheckout();

      expect(result).toHaveProperty('checkoutUrl');
      expect(typeof result.checkoutUrl).toBe('string');
      expect(result.checkoutUrl.length).toBeGreaterThan(0);
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(capturedUrl).toBeDefined();
    expect(capturedUrl).toMatch(/\/checkout/);
  });

  it('POSTs to the worker /checkout URL (inspect fetch stub url arg)', async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl: string | undefined;
    let capturedMethod: string | undefined;
    globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl =
        typeof url === 'string' ? url : url instanceof URL ? url.href : (url as Request).url;
      capturedMethod = init?.method ?? 'GET';
      return new Response(JSON.stringify({ checkoutUrl: 'https://checkout.stripe.com/x' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    try {
      await startCheckout();
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(capturedMethod).toBe('POST');
    expect(capturedUrl).toMatch(/\/checkout/);
  });

  it('propagates a worker error (non-200) as a thrown error or rejects', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      return new Response(JSON.stringify({ error: 'stripe_error' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    };

    try {
      await expect(startCheckout()).rejects.toThrow();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns the checkoutUrl value exactly as received from worker', async () => {
    const originalFetch = globalThis.fetch;
    const expectedUrl = 'https://checkout.stripe.com/pay/cs_live_exact_match';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ checkoutUrl: expectedUrl }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const result = await startCheckout();
      expect(result.checkoutUrl).toBe(expectedUrl);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rejects for a 400 error (kills "accept all responses" mutation)', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'bad_request' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });

    try {
      await expect(startCheckout()).rejects.toThrow();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// ADVERSARIAL: getEntitlement return value shape
// ---------------------------------------------------------------------------

describe('getEntitlement — return value shape', () => {
  it('the returned entitlement does not expose the raw licenseKey string', async () => {
    const key = await mintKey(kp, {
      subjectId: 'shape-test',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    const ent = await getEntitlement();
    const entAsRecord = ent as Record<string, unknown>;
    expect(entAsRecord['licenseKey']).toBeUndefined();
    expect(entAsRecord['key']).toBeUndefined();
    expect(entAsRecord['rawKey']).toBeUndefined();
  });

  it('the returned entitlement has exactly the Entitlement shape (string subjectId, valid tier)', async () => {
    const key = await mintKey(kp, {
      subjectId: 'shape-exact',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    await activateLicense(key);

    const ent = await getEntitlement();
    expect(typeof ent.subjectId).toBe('string');
    expect(['free', 'pro', 'team']).toContain(ent.tier);
  });
});
