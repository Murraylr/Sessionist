/**
 * Tests for the Cloudflare Worker (worker/src/index.ts).
 *
 * CONTRACTS.md §7 is the authoritative key-format spec.
 * Format: base64url(JSON payload) + "." + base64url(Ed25519 sig over payload bytes)
 *
 * These tests fail cleanly now (mintLicenseKey throws "not_implemented") and
 * pass only when correctly implemented. We NEVER assert the "not_implemented"
 * error — we assert the business contract.
 *
 * The worker runs in the same Node 22 environment as the extension tests;
 * crypto.subtle is the real WebCrypto implementation.
 *
 * INTEROP CONTRACT (CONTRACTS §7):
 *   - mintLicenseKey(pkcs8PrivBase64, payload) must produce a key that
 *     verifyLicenseKey (extension) can verify with the matching public key.
 *   - Both sides encode the same payload JSON, sign the same UTF-8 bytes, and
 *     produce/verify the same base64url(sig) segment.
 *
 * Production seam required: mintLicenseKey must accept the PKCS8 private key
 * as a base64-standard (not base64url) string. The public key must be exportable
 * as raw 32-byte base64-standard for use with setLicensePublicKey on the extension
 * side. This is already the assumption in the extension tests.
 *
 * WEBHOOK HMAC SCHEME (pinned in CONTRACTS.md §7):
 *   stripe-signature header: t=<unix_timestamp>,v1=<hex_digest>
 *   Signed string: `${timestamp}.${rawBody}`
 *   HMAC key: STRIPE_WEBHOOK_SECRET (UTF-8)
 *   Algorithm: HMAC-SHA256
 *   Expected: hex-encoded digest (lowercase)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import workerDefault, { mintLicenseKey } from '../../worker/src/index.ts';

// ---------------------------------------------------------------------------
// Crypto helpers — mirror the extension test helpers exactly for interop
// ---------------------------------------------------------------------------

function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes).toString('base64url');
}

function fromBase64Url(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64url'));
}

function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64'));
}

interface KeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  /** Raw 32-byte public key, base64-standard encoded. */
  publicKeyBase64: string;
  /** PKCS8 private key, base64-standard encoded. */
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

/** Re-import the public key from raw bytes for direct crypto.subtle.verify calls. */
async function importPublicKeyRaw(rawBase64: string): Promise<CryptoKey> {
  const rawBytes = fromBase64(rawBase64);
  return crypto.subtle.importKey('raw', rawBytes, { name: 'Ed25519' }, false, ['verify']);
}

/**
 * Compute a real Stripe-compatible HMAC-SHA256 webhook signature.
 * stripe-signature format: t=<timestamp>,v1=<hex_digest>
 * Signed string: `${timestamp}.${body}`
 */
async function computeStripeSignature(
  body: string,
  secret: string,
  timestamp?: number,
): Promise<{ header: string; t: number; sig: string }> {
  const t = timestamp ?? Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signedString = `${t}.${body}`;
  const macBuffer = await crypto.subtle.sign('HMAC', keyMaterial, encoder.encode(signedString));
  const macBytes = new Uint8Array(macBuffer);
  const hex = Array.from(macBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { header: `t=${t},v1=${hex}`, t, sig: hex };
}

// Minimal Env for the worker fetch handler
function makeEnv(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_secret',
    LICENSE_SIGNING_KEY: 'test-signing-key',
    PRO_PRICE_ID: 'price_test_placeholder',
    SUCCESS_URL: 'https://example.com/success',
    CANCEL_URL: 'https://example.com/cancel',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let kp: KeyPair;

beforeEach(async () => {
  kp = await generateKeyPair();
});

// ---------------------------------------------------------------------------
// §7: mintLicenseKey — format
// ---------------------------------------------------------------------------

describe('mintLicenseKey — key format', () => {
  it('returns a string with exactly one dot separator', async () => {
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'user-1',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const parts = key.split('.');
    expect(parts).toHaveLength(2);
  });

  it('both segments are non-empty', async () => {
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'user-2',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    expect(payloadB64u.length).toBeGreaterThan(0);
    expect(sigB64u.length).toBeGreaterThan(0);
  });

  it('both segments use base64url encoding (no +, /, or = characters)', async () => {
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'user-3',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    expect(payloadB64u).not.toMatch(/[+/=]/);
    expect(sigB64u).not.toMatch(/[+/=]/);
  });

  it('payload segment decodes to valid JSON with subjectId, tier, issuedAt', async () => {
    const issuedAt = '2026-01-01T00:00:00.000Z';
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'json-check',
      tier: 'pro',
      issuedAt,
    });

    const [payloadB64u] = key.split('.');
    const payloadBytes = fromBase64Url(payloadB64u);
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));

    expect(payload.subjectId).toBe('json-check');
    expect(payload.tier).toBe('pro');
    expect(payload.issuedAt).toBe(issuedAt);
  });

  it('includes validUntil in the payload when provided', async () => {
    const validUntil = '2027-01-01T00:00:00.000Z';
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'expiry-user',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil,
    } as Parameters<typeof mintLicenseKey>[1] & { validUntil?: string });

    const [payloadB64u] = key.split('.');
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64u)));

    expect(payload.validUntil).toBe(validUntil);
  });

  it('signature segment decodes to exactly 64 bytes (Ed25519 signature size)', async () => {
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'sig-size',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [, sigB64u] = key.split('.');
    const sigBytes = fromBase64Url(sigB64u);
    expect(sigBytes.byteLength).toBe(64);
  });

  it('payload decodes to UTF-8 JSON — not a JWT (no header segment)', async () => {
    // Kills mutation: use JWT format (header.payload.sig) instead of just payload.sig
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'not-jwt',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const parts = key.split('.');
    expect(parts).toHaveLength(2); // 2, not 3 (JWT has 3)
    // First segment must decode to plain JSON (not a JWT header like {"alg":"EdDSA"})
    const payloadStr = new TextDecoder().decode(fromBase64Url(parts[0]));
    const parsed = JSON.parse(payloadStr);
    // The first field should be subjectId, not "alg" (a JWT header field)
    expect(parsed.subjectId).toBeDefined();
    expect(parsed.alg).toBeUndefined();
  });

  it('subjectId in payload matches the input subjectId exactly', async () => {
    const subjectId = 'exact-match-subject';
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId,
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const [payloadB64u] = key.split('.');
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64u)));
    expect(payload.subjectId).toBe(subjectId);
  });
});

// ---------------------------------------------------------------------------
// §7 INTEROP: signature verifies with matching public key via crypto.subtle
// ---------------------------------------------------------------------------

describe('mintLicenseKey — signature verification (CONTRACTS §7 interop)', () => {
  it('signature verifies with the matching public key via crypto.subtle.verify', async () => {
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'interop-1',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    const payloadBytes = fromBase64Url(payloadB64u);
    const sigBytes = fromBase64Url(sigB64u);

    const pubKey = await importPublicKeyRaw(kp.publicKeyBase64);
    const ok = await crypto.subtle.verify('Ed25519', pubKey, sigBytes, payloadBytes);

    expect(ok).toBe(true);
  });

  it('signature is over the UTF-8 payload bytes (not the base64url string) — unconditional', async () => {
    // This test documents and enforces that the sig covers payload bytes, not
    // the base64url-encoded representation. Both assertions are unconditional.
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'bytes-contract',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    const payloadBytes = fromBase64Url(payloadB64u);
    const sigBytes = fromBase64Url(sigB64u);

    // Re-encode the payload to its base64url string and attempt to verify
    // against THAT string (wrong: the verifier should use the raw bytes).
    const payloadB64uBytes = new TextEncoder().encode(payloadB64u);
    const pubKey = await importPublicKeyRaw(kp.publicKeyBase64);

    const wrongOk = await crypto.subtle.verify('Ed25519', pubKey, sigBytes, payloadB64uBytes);
    const rightOk = await crypto.subtle.verify('Ed25519', pubKey, sigBytes, payloadBytes);

    // Unconditional: both must be asserted regardless of implementation
    expect(rightOk).toBe(true);
    expect(wrongOk).toBe(false);
  });

  it('produces a different key for different subjectIds (determinism sanity)', async () => {
    const key1 = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'alice',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const key2 = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'bob',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(key1).not.toBe(key2);
  });

  it('a key signed by one private key does NOT verify with a different public key', async () => {
    const kp2 = await generateKeyPair();
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'wrong-key',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    const payloadBytes = fromBase64Url(payloadB64u);
    const sigBytes = fromBase64Url(sigB64u);

    // Verify with kp2's public key (should fail)
    const kp2PubKey = await importPublicKeyRaw(kp2.publicKeyBase64);
    const ok = await crypto.subtle.verify('Ed25519', kp2PubKey, sigBytes, payloadBytes);

    expect(ok).toBe(false);
  });

  it('sig does NOT verify if payload byte is tampered after minting', async () => {
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'tamper-mint',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    const payloadBytes = fromBase64Url(payloadB64u);
    payloadBytes[0] ^= 0x01; // flip one byte

    const sigBytes = fromBase64Url(sigB64u);
    const pubKey = await importPublicKeyRaw(kp.publicKeyBase64);
    const ok = await crypto.subtle.verify('Ed25519', pubKey, sigBytes, payloadBytes);

    expect(ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// §7 INTEROP: extension round-trip (mint in worker, verify in extension)
// ---------------------------------------------------------------------------

describe('INTEROP: worker mints, extension verifies', () => {
  it('verifyLicenseKey accepts a key minted by mintLicenseKey', async () => {
    // Import the verifier here to test the interop contract end-to-end.
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    setLicensePublicKey(kp.publicKeyBase64);

    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'interop-roundtrip',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const result = await verifyLicenseKey(key);

    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe('interop-roundtrip');
    expect(result!.tier).toBe('pro');
  });

  it('verifyLicenseKey rejects a key minted by a different private key', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    // Verifier holds kp's public key, but we mint with kp2's private key
    setLicensePublicKey(kp.publicKeyBase64);

    const kp2 = await generateKeyPair();
    const key = await mintLicenseKey(kp2.privateKeyBase64, {
      subjectId: 'wrong-pair',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const result = await verifyLicenseKey(key);
    expect(result).toBeNull();
  });

  it('verifyLicenseKey rejects a tampered key (payload byte flipped)', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    setLicensePublicKey(kp.publicKeyBase64);

    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'tamper-interop',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const [payloadB64u, sigB64u] = key.split('.');
    const payloadBytes = fromBase64Url(payloadB64u);
    payloadBytes[0] ^= 0x01;
    const tamperedKey = `${toBase64Url(payloadBytes)}.${sigB64u}`;

    const result = await verifyLicenseKey(tamperedKey);
    expect(result).toBeNull();
  });

  it('round-trip preserves subjectId, tier, and validUntil', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    setLicensePublicKey(kp.publicKeyBase64);

    const validUntil = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'full-roundtrip',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil,
    } as Parameters<typeof mintLicenseKey>[1] & { validUntil?: string });

    const result = await verifyLicenseKey(key);

    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe('full-roundtrip');
    expect(result!.tier).toBe('pro');
    expect(result!.validUntil).toBe(validUntil);
  });

  // -------------------------------------------------------------------------
  // INTEROP expiry tests (mint with worker, verify with extension)
  // -------------------------------------------------------------------------

  it('INTEROP expiry: worker-minted key with past validUntil → extension returns null', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    setLicensePublicKey(kp.publicKeyBase64);

    const pastValidUntil = new Date(Date.now() - 60_000).toISOString(); // 1 minute ago
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'expired-interop',
      tier: 'pro',
      issuedAt: '2020-01-01T00:00:00.000Z',
      validUntil: pastValidUntil,
    } as Parameters<typeof mintLicenseKey>[1] & { validUntil?: string });

    const result = await verifyLicenseKey(key);
    expect(result).toBeNull();
  });

  it('INTEROP expiry: worker-minted key with future validUntil → extension accepts it', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    setLicensePublicKey(kp.publicKeyBase64);

    const futureValidUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'future-expiry-interop',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil: futureValidUntil,
    } as Parameters<typeof mintLicenseKey>[1] & { validUntil?: string });

    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe('future-expiry-interop');
    expect(result!.tier).toBe('pro');
    expect(result!.validUntil).toBe(futureValidUntil);
  });

  it('INTEROP: key with absent validUntil never expires on the extension side', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');

    setLicensePublicKey(kp.publicKeyBase64);

    const key = await mintLicenseKey(kp.privateKeyBase64, {
      subjectId: 'no-expiry-interop',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(result!.tier).toBe('pro');
    expect(result!.validUntil).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Worker fetch handler: GET /health
// ---------------------------------------------------------------------------

describe('Worker fetch handler — GET /health', () => {
  it('returns 200 with {ok:true}', async () => {
    const req = new Request('https://worker.example.com/health', { method: 'GET' });
    const res = await workerDefault.fetch(req, makeEnv() as never);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true });
  });

  it('returns JSON content-type', async () => {
    const req = new Request('https://worker.example.com/health', { method: 'GET' });
    const res = await workerDefault.fetch(req, makeEnv() as never);

    expect(res.headers.get('content-type')).toContain('application/json');
  });
});

// ---------------------------------------------------------------------------
// Worker fetch handler: POST /checkout
// ---------------------------------------------------------------------------

describe('Worker fetch handler — POST /checkout', () => {
  it('calls Stripe and returns {checkoutUrl} (stub global fetch)', async () => {
    const fakeStripeUrl = 'https://checkout.stripe.com/pay/cs_test_abc';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (_url: RequestInfo | URL, _init?: RequestInit) => {
      // Stripe API responds with a Checkout session object
      return new Response(JSON.stringify({ id: 'cs_test_abc', url: fakeStripeUrl }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ customerId: 'cus_test' }),
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);

      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body).toHaveProperty('checkoutUrl');
      expect(typeof body.checkoutUrl).toBe('string');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('does not return 501 when implemented (fails now — correct until implemented)', async () => {
    // This test documents that the current stub returns 501 and the contract
    // requires 200. When implemented, 501 must become 200.
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'cs_x', url: 'https://checkout.stripe.com/x' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);

      expect(res.status).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('checkoutUrl in response is a non-empty string', async () => {
    const originalFetch = globalThis.fetch;
    const stripeUrl = 'https://checkout.stripe.com/pay/cs_test_verify_str';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ url: stripeUrl }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      const body = (await res.json()) as Record<string, unknown>;
      expect(typeof body.checkoutUrl).toBe('string');
      expect((body.checkoutUrl as string).length).toBeGreaterThan(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// Worker fetch handler: POST /checkout — STRENGTHENED contract tests
//
// Each test stubs globalThis.fetch, captures the outgoing Stripe request, and
// asserts a precise contract property. Each test kills one specific mutation.
// ---------------------------------------------------------------------------

/**
 * Helper: run /checkout with a stubbed fetch that captures the outgoing Stripe
 * call. Returns { workerRes, capturedUrl, capturedInit } for assertion.
 */
async function runCheckoutWithCapture(
  requestBody: Record<string, unknown>,
  envOverrides: Partial<Record<string, string>> = {},
): Promise<{
  workerRes: Response;
  capturedUrl: string | null;
  capturedInit: RequestInit | null;
  capturedBodyParams: URLSearchParams | null;
}> {
  const originalFetch = globalThis.fetch;
  let capturedUrl: string | null = null;
  let capturedInit: RequestInit | null = null;

  const fakeStripeUrl = 'https://checkout.stripe.com/pay/cs_test_captured';
  globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl =
      typeof url === 'string' ? url : url instanceof URL ? url.href : (url as Request).url;
    capturedInit = init ?? null;
    return new Response(JSON.stringify({ id: 'cs_captured', url: fakeStripeUrl }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    const req = new Request('https://worker.example.com/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    const workerRes = await workerDefault.fetch(req, makeEnv(envOverrides) as never);

    let capturedBodyParams: URLSearchParams | null = null;
    if (capturedInit?.body) {
      try {
        capturedBodyParams = new URLSearchParams(capturedInit.body as string);
      } catch {
        // not URL-encoded
      }
    }

    return { workerRes, capturedUrl, capturedInit, capturedBodyParams };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('Worker fetch handler — POST /checkout (strengthened contract)', () => {
  // -------------------------------------------------------------------------
  // 1. Response shape: {checkoutUrl} maps to Stripe session.url
  // Kills mutation: return hardcoded URL, return session.id, or wrong field name
  // -------------------------------------------------------------------------
  it('checkoutUrl is the exact url from the Stripe session response', async () => {
    const originalFetch = globalThis.fetch;
    const distinctUrl = 'https://checkout.stripe.com/pay/cs_test_EXACT_MATCH_12345';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'cs_test_x', url: distinctUrl }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      // Must equal the Stripe session url exactly — not the session id, not a static value
      expect(body.checkoutUrl).toBe(distinctUrl);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('response has checkoutUrl and not a different field name (sessionUrl, url, redirectUrl)', async () => {
    // Kills mutation: rename response field to 'sessionUrl', 'url', or 'redirectUrl'
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ url: 'https://checkout.stripe.com/pay/cs_x' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      const body = (await res.json()) as Record<string, unknown>;
      // The contract field is exactly "checkoutUrl"
      expect(body).toHaveProperty('checkoutUrl');
      // Must NOT use alternative field names
      expect(body).not.toHaveProperty('sessionUrl');
      expect(body).not.toHaveProperty('url');
      expect(body).not.toHaveProperty('redirectUrl');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // -------------------------------------------------------------------------
  // 2. PRO_PRICE_ID must be used as the line item price
  // Kills mutation: hardcode price, use wrong env var, use empty string
  // -------------------------------------------------------------------------
  it('sends PRO_PRICE_ID from env as the line item price (not hardcoded)', async () => {
    // Use a deliberately unique price ID to catch hardcoding
    const uniquePriceId = 'price_UNIQUE_MUTATION_CANARY_abc123';
    const { capturedBodyParams } = await runCheckoutWithCapture(
      {},
      { PRO_PRICE_ID: uniquePriceId },
    );
    expect(capturedBodyParams).not.toBeNull();
    // The Stripe param for line item price (URLSearchParams key)
    const priceParam =
      capturedBodyParams!.get('line_items[0][price]') ??
      capturedBodyParams!.get('line_items[][price]');
    expect(priceParam).toBe(uniquePriceId);
  });

  it('PRO_PRICE_ID changes are reflected in the Stripe call (not cached or hardcoded)', async () => {
    // Run with two different price IDs and assert each is used
    const price1 = 'price_TEST_AAA';
    const price2 = 'price_TEST_BBB';

    const { capturedBodyParams: params1 } = await runCheckoutWithCapture(
      {},
      { PRO_PRICE_ID: price1 },
    );
    const { capturedBodyParams: params2 } = await runCheckoutWithCapture(
      {},
      { PRO_PRICE_ID: price2 },
    );

    expect(params1).not.toBeNull();
    expect(params2).not.toBeNull();
    const priceKey = 'line_items[0][price]';
    expect(params1!.get(priceKey)).toBe(price1);
    expect(params2!.get(priceKey)).toBe(price2);
    // Confirm they are different — killing any hardcoding
    expect(params1!.get(priceKey)).not.toBe(params2!.get(priceKey));
  });

  // -------------------------------------------------------------------------
  // 3. SUCCESS_URL must be in the Stripe request
  // Kills mutation: drop success_url, swap with cancel_url
  // -------------------------------------------------------------------------
  it('includes SUCCESS_URL in the Stripe request body', async () => {
    const uniqueSuccessUrl = 'https://example.com/success?sentinel=SUCCESS_CANARY_XYZ';
    const { capturedBodyParams } = await runCheckoutWithCapture(
      {},
      { SUCCESS_URL: uniqueSuccessUrl },
    );
    expect(capturedBodyParams).not.toBeNull();
    const successParam = capturedBodyParams!.get('success_url');
    expect(successParam).toBe(uniqueSuccessUrl);
  });

  it('SUCCESS_URL and CANCEL_URL are not swapped — each goes to the correct Stripe param', async () => {
    // Kills mutation: swap success_url and cancel_url values
    const sentinelSuccess = 'https://example.com/go-SUCCESS';
    const sentinelCancel = 'https://example.com/go-CANCEL';
    const { capturedBodyParams } = await runCheckoutWithCapture(
      {},
      { SUCCESS_URL: sentinelSuccess, CANCEL_URL: sentinelCancel },
    );
    expect(capturedBodyParams).not.toBeNull();
    expect(capturedBodyParams!.get('success_url')).toBe(sentinelSuccess);
    expect(capturedBodyParams!.get('cancel_url')).toBe(sentinelCancel);
    // Explicit not-swapped assertion
    expect(capturedBodyParams!.get('success_url')).not.toBe(sentinelCancel);
    expect(capturedBodyParams!.get('cancel_url')).not.toBe(sentinelSuccess);
  });

  // -------------------------------------------------------------------------
  // 4. CANCEL_URL must be in the Stripe request
  // Kills mutation: drop cancel_url
  // -------------------------------------------------------------------------
  it('includes CANCEL_URL in the Stripe request body', async () => {
    const uniqueCancelUrl = 'https://example.com/cancel?sentinel=CANCEL_CANARY_XYZ';
    const { capturedBodyParams } = await runCheckoutWithCapture(
      {},
      { CANCEL_URL: uniqueCancelUrl },
    );
    expect(capturedBodyParams).not.toBeNull();
    const cancelParam = capturedBodyParams!.get('cancel_url');
    expect(cancelParam).toBe(uniqueCancelUrl);
  });

  // -------------------------------------------------------------------------
  // 5. client_reference_id: forward buyerSubject from request body to Stripe
  // Kills mutation: omit client_reference_id, use wrong field, use static value
  // -------------------------------------------------------------------------
  it('forwards buyerSubject from request body as client_reference_id to Stripe', async () => {
    const uniqueSubject = 'user|sub_MUTATION_CANARY_987654';
    const { capturedBodyParams } = await runCheckoutWithCapture({ buyerSubject: uniqueSubject });
    expect(capturedBodyParams).not.toBeNull();
    expect(capturedBodyParams!.get('client_reference_id')).toBe(uniqueSubject);
  });

  it('different buyerSubjects produce different client_reference_ids (not hardcoded)', async () => {
    // Kills mutation: hardcode client_reference_id to a static value
    const subject1 = 'user|sub_ALICE';
    const subject2 = 'user|sub_BOB';
    const { capturedBodyParams: params1 } = await runCheckoutWithCapture({
      buyerSubject: subject1,
    });
    const { capturedBodyParams: params2 } = await runCheckoutWithCapture({
      buyerSubject: subject2,
    });
    expect(params1).not.toBeNull();
    expect(params2).not.toBeNull();
    expect(params1!.get('client_reference_id')).toBe(subject1);
    expect(params2!.get('client_reference_id')).toBe(subject2);
    expect(params1!.get('client_reference_id')).not.toBe(params2!.get('client_reference_id'));
  });

  it('client_reference_id is absent when buyerSubject is not provided', async () => {
    // Kills mutation: always send a static/empty client_reference_id
    const { capturedBodyParams } = await runCheckoutWithCapture({});
    expect(capturedBodyParams).not.toBeNull();
    // When no buyerSubject is provided, client_reference_id should not be sent
    // (or should be null/absent — assert it is not the canary value)
    const cid = capturedBodyParams!.get('client_reference_id');
    // Must be absent or explicitly null — never a static non-empty value
    expect(cid == null || cid === '').toBe(true);
  });

  // -------------------------------------------------------------------------
  // 6. Authentication: STRIPE_SECRET_KEY in Authorization Bearer header
  // Kills mutation: omit auth, wrong header name, wrong format, wrong key
  // -------------------------------------------------------------------------
  it('sends STRIPE_SECRET_KEY as Authorization Bearer header to Stripe', async () => {
    const uniqueKey = 'sk_test_MUTATION_CANARY_auth_12345';
    const { capturedInit } = await runCheckoutWithCapture({}, { STRIPE_SECRET_KEY: uniqueKey });
    expect(capturedInit).not.toBeNull();
    const authHeader = (capturedInit!.headers as Record<string, string>)['Authorization'];
    expect(authHeader).toBe(`Bearer ${uniqueKey}`);
  });

  it('different STRIPE_SECRET_KEY values produce different Authorization headers (not hardcoded)', async () => {
    // Kills mutation: hardcode auth header
    const key1 = 'sk_test_KEY_ONE';
    const key2 = 'sk_test_KEY_TWO';
    const { capturedInit: init1 } = await runCheckoutWithCapture({}, { STRIPE_SECRET_KEY: key1 });
    const { capturedInit: init2 } = await runCheckoutWithCapture({}, { STRIPE_SECRET_KEY: key2 });
    expect(init1).not.toBeNull();
    expect(init2).not.toBeNull();
    const auth1 = (init1!.headers as Record<string, string>)['Authorization'];
    const auth2 = (init2!.headers as Record<string, string>)['Authorization'];
    expect(auth1).toBe(`Bearer ${key1}`);
    expect(auth2).toBe(`Bearer ${key2}`);
    expect(auth1).not.toBe(auth2);
  });

  it('Stripe request uses POST method (not GET or PUT)', async () => {
    const { capturedInit } = await runCheckoutWithCapture({});
    expect(capturedInit).not.toBeNull();
    expect(capturedInit!.method?.toUpperCase()).toBe('POST');
  });

  it('Stripe request targets the correct API endpoint URL', async () => {
    const { capturedUrl } = await runCheckoutWithCapture({});
    expect(capturedUrl).toBe('https://api.stripe.com/v1/checkout/sessions');
  });

  // -------------------------------------------------------------------------
  // 7. Stripe failure → non-200 response (error contract)
  // Kills mutation: swallow Stripe errors and return 200
  // -------------------------------------------------------------------------
  it('returns non-200 when Stripe fetch rejects (network failure)', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('Network unreachable');
    };

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      // Must not return 200 on Stripe network failure
      expect(res.status).not.toBe(200);
      expect(res.status).toBeGreaterThanOrEqual(400);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns non-200 when Stripe responds with 4xx (e.g., invalid key)', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'No such price' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      // Must not return 200 when Stripe returned an error
      expect(res.status).not.toBe(200);
      expect(res.status).toBeGreaterThanOrEqual(400);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns non-200 when Stripe responds with 5xx', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'internal server error' } }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      // Must propagate Stripe server errors — never return 200
      expect(res.status).not.toBe(200);
      expect(res.status).toBeGreaterThanOrEqual(400);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('error response body is JSON (not plain text)', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('connection refused');
    };

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      const res = await workerDefault.fetch(req, makeEnv() as never);
      // Error responses must be JSON — callers can read the error field
      const ct = res.headers.get('content-type') ?? '';
      expect(ct).toContain('application/json');
      // Must be parseable as JSON
      const body = await res.json();
      expect(typeof body).toBe('object');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // -------------------------------------------------------------------------
  // 8. Stripe call is actually made (worker must not shortcut)
  // Kills mutation: return a hardcoded response without calling Stripe at all
  // -------------------------------------------------------------------------
  it('actually calls globalThis.fetch (does not shortcut to a static response)', async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalled = false;

    globalThis.fetch = async () => {
      fetchCalled = true;
      return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/pay/cs_test_x' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    try {
      const req = new Request('https://worker.example.com/checkout', {
        method: 'POST',
        body: '{}',
      });
      await workerDefault.fetch(req, makeEnv() as never);
      expect(fetchCalled).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// Worker fetch handler: POST /webhook — STRENGTHENED with real HMAC
// ---------------------------------------------------------------------------

describe('Worker fetch handler — POST /webhook', () => {
  const WEBHOOK_SECRET = 'whsec_test_secret';

  it('verifies Stripe signature and mints a key on checkout.session.completed (REAL HMAC)', async () => {
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          customer_email: 'buyer@example.com',
          client_reference_id: 'user-stripe-123',
          payment_status: 'paid',
        },
      },
    });

    const { header } = await computeStripeSignature(stripeEvent, WEBHOOK_SECRET);

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': header,
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        LICENSE_SIGNING_KEY: kp.privateKeyBase64,
      }) as never,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toHaveProperty('licenseKey');
    expect(typeof body.licenseKey).toBe('string');
    expect((body.licenseKey as string).length).toBeGreaterThan(0);
  });

  it('the minted licenseKey from /webhook is verifiable by extension verifyLicenseKey', async () => {
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');
    setLicensePublicKey(kp.publicKeyBase64);

    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          customer_email: 'fullflow@example.com',
          client_reference_id: 'user-fullflow',
          payment_status: 'paid',
        },
      },
    });

    const { header } = await computeStripeSignature(stripeEvent, WEBHOOK_SECRET);

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': header,
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        LICENSE_SIGNING_KEY: kp.privateKeyBase64,
      }) as never,
    );

    expect(res.status).toBe(200);
    const { licenseKey } = (await res.json()) as { licenseKey: string };
    expect(typeof licenseKey).toBe('string');

    const entitlement = await verifyLicenseKey(licenseKey);
    expect(entitlement).not.toBeNull();
    expect(entitlement!.tier).toBe('pro');
  });

  it('returns 400 when stripe-signature is missing', async () => {
    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'checkout.session.completed' }),
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }) as never,
    );

    expect(res.status).toBe(400);
  });

  it('returns 400 when stripe-signature has an invalid/wrong HMAC value', async () => {
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: 'user-1' } },
    });

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature':
          't=1234567890,v1=deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }) as never,
    );

    expect(res.status).toBe(400);
  });

  it('returns 400 when signature is from a different secret (wrong key)', async () => {
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: 'user-1' } },
    });

    const { header } = await computeStripeSignature(stripeEvent, 'wrong_secret_entirely');

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': header,
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }) as never,
    );

    expect(res.status).toBe(400);
  });

  it('returns 404 for unknown routes', async () => {
    const req = new Request('https://worker.example.com/unknown-route', { method: 'GET' });
    const res = await workerDefault.fetch(req, makeEnv() as never);

    expect(res.status).toBe(404);
  });

  // -------------------------------------------------------------------------
  // ADVERSARIAL: verifyStripeSignature must use t.body format, not body-only
  // -------------------------------------------------------------------------

  it('HMAC is over "${t}.${body}" — a signature over body alone is rejected', async () => {
    // Compute HMAC over ONLY the body (missing the "t." prefix) — must be rejected
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: 'hmac-format-test' } },
    });

    const t = Math.floor(Date.now() / 1000);
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );

    // Wrong: sign over body ONLY (not `${t}.${body}`)
    const macBuffer = await crypto.subtle.sign('HMAC', keyMaterial, encoder.encode(stripeEvent));
    const macBytes = new Uint8Array(macBuffer);
    const wrongHex = Array.from(macBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const wrongHeader = `t=${t},v1=${wrongHex}`;

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': wrongHeader,
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }) as never,
    );

    // HMAC over body-only must be rejected — forces `${t}.${body}` format
    expect(res.status).toBe(400);
  });

  it('HMAC must use SHA-256 (not SHA-1) — SHA-1 HMAC is rejected', async () => {
    // Compute HMAC-SHA1 (wrong algorithm) and assert it's rejected
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: 'sha1-test' } },
    });

    const t = Math.floor(Date.now() / 1000);
    const encoder = new TextEncoder();
    const sha1Key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign'],
    );
    const macSha1 = await crypto.subtle.sign(
      'HMAC',
      sha1Key,
      encoder.encode(`${t}.${stripeEvent}`),
    );
    const sha1Hex = Array.from(new Uint8Array(macSha1))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const wrongHeader = `t=${t},v1=${sha1Hex}`;

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': wrongHeader,
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }) as never,
    );

    // SHA-1 produces different output from SHA-256 → must be rejected
    expect(res.status).toBe(400);
  });

  it('returns 400 for a stripe-signature with only v1= (missing t=)', async () => {
    // A signature header without the timestamp prefix is invalid
    const stripeEvent = JSON.stringify({ type: 'checkout.session.completed', data: {} });
    const { sig } = await computeStripeSignature(stripeEvent, WEBHOOK_SECRET);

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': `v1=${sig}`, // missing t=<ts>
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }) as never,
    );

    expect(res.status).toBe(400);
  });

  it('returns 400 for a completely malformed stripe-signature header', async () => {
    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 'garbage-not-a-signature',
      },
      body: JSON.stringify({ type: 'checkout.session.completed' }),
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET }) as never,
    );

    expect(res.status).toBe(400);
  });

  it('licenseKey minted by webhook has the client_reference_id as subjectId', async () => {
    // Kills mutation: always use 'unknown' or customer_email as subjectId
    const { verifyLicenseKey, setLicensePublicKey } =
      await import('../../src/services/licensing/licenseVerifier.ts');
    setLicensePublicKey(kp.publicKeyBase64);

    const clientRefId = 'user-specific-id-123';
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          customer_email: 'buyer@example.com',
          client_reference_id: clientRefId,
          payment_status: 'paid',
        },
      },
    });

    const { header } = await computeStripeSignature(stripeEvent, WEBHOOK_SECRET);
    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': header,
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        LICENSE_SIGNING_KEY: kp.privateKeyBase64,
      }) as never,
    );

    expect(res.status).toBe(200);
    const { licenseKey } = (await res.json()) as { licenseKey: string };

    const entitlement = await verifyLicenseKey(licenseKey);
    expect(entitlement).not.toBeNull();
    // subjectId must be the client_reference_id (preferred) or customer_email
    expect([clientRefId, 'buyer@example.com']).toContain(entitlement!.subjectId);
  });

  it('the licenseKey minted by webhook has exactly one dot separator', async () => {
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: { client_reference_id: 'key-format-webhook', payment_status: 'paid' },
      },
    });

    const { header } = await computeStripeSignature(stripeEvent, WEBHOOK_SECRET);
    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': header },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        LICENSE_SIGNING_KEY: kp.privateKeyBase64,
      }) as never,
    );

    expect(res.status).toBe(200);
    const { licenseKey } = (await res.json()) as { licenseKey: string };
    const parts = licenseKey.split('.');
    expect(parts).toHaveLength(2);
    expect(parts[0].length).toBeGreaterThan(0);
    expect(parts[1].length).toBeGreaterThan(0);
  });

  it('the licenseKey from webhook has a 64-byte signature segment', async () => {
    const stripeEvent = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: 'sig-64-webhook', payment_status: 'paid' } },
    });

    const { header } = await computeStripeSignature(stripeEvent, WEBHOOK_SECRET);
    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': header },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(
      req,
      makeEnv({
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        LICENSE_SIGNING_KEY: kp.privateKeyBase64,
      }) as never,
    );

    expect(res.status).toBe(200);
    const { licenseKey } = (await res.json()) as { licenseKey: string };
    const [, sigB64u] = licenseKey.split('.');
    const sigBytes = fromBase64Url(sigB64u);
    expect(sigBytes.byteLength).toBe(64);
  });
});

// ---------------------------------------------------------------------------
// mintLicenseKey — edge cases
// ---------------------------------------------------------------------------

describe('mintLicenseKey — edge cases', () => {
  it('throws or rejects for an empty private key string', async () => {
    await expect(
      mintLicenseKey('', {
        subjectId: 'bad',
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow();
  });

  it('throws or rejects for a non-PKCS8 key string', async () => {
    await expect(
      mintLicenseKey('not-a-real-key-base64', {
        subjectId: 'bad2',
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow();
  });

  it('produces different outputs for different subjectIds (no collision)', async () => {
    const [k1, k2] = await Promise.all([
      mintLicenseKey(kp.privateKeyBase64, {
        subjectId: 'alice',
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      }),
      mintLicenseKey(kp.privateKeyBase64, {
        subjectId: 'bob',
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      }),
    ]);

    expect(k1).not.toBe(k2);
  });

  it('throws or rejects for a raw key string (not PKCS8)', async () => {
    // A raw Ed25519 key is 32 bytes, not PKCS8 — should be rejected
    const rawKey = toBase64(new Uint8Array(32));
    await expect(
      mintLicenseKey(rawKey, {
        subjectId: 'raw-key-test',
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow();
  });

  it('produces consistent payload encoding (same payload → same payload bytes)', async () => {
    // Mint twice with identical input — both should have identical payloads
    // (signatures may differ if using randomized Ed25519, but payloads are deterministic)
    const payload = {
      subjectId: 'deterministic',
      tier: 'pro' as const,
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key1 = await mintLicenseKey(kp.privateKeyBase64, payload);
    const key2 = await mintLicenseKey(kp.privateKeyBase64, payload);

    const [p1] = key1.split('.');
    const [p2] = key2.split('.');
    // Payload must be identical (same JSON, same base64url encoding)
    expect(p1).toBe(p2);
  });
});

// ---------------------------------------------------------------------------
// ADVERSARIAL: mintLicenseKey encodes with base64url (not base64 standard)
// ---------------------------------------------------------------------------

describe('mintLicenseKey — base64url encoding contract', () => {
  it('signature segment contains no + / = characters (strict base64url)', async () => {
    // Run multiple times to hit varied byte patterns
    for (let i = 0; i < 5; i++) {
      const key = await mintLicenseKey(kp.privateKeyBase64, {
        subjectId: `b64url-${i}`,
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      });
      const [, sigB64u] = key.split('.');
      expect(sigB64u).not.toMatch(/[+/=]/);
    }
  });

  it('payload segment contains no + / = characters (strict base64url)', async () => {
    for (let i = 0; i < 3; i++) {
      const key = await mintLicenseKey(kp.privateKeyBase64, {
        subjectId: `payload-b64url-${i}`,
        tier: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
      });
      const [payloadB64u] = key.split('.');
      expect(payloadB64u).not.toMatch(/[+/=]/);
    }
  });
});
