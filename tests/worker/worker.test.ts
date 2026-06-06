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
