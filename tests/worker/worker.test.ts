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

// Minimal Env for the worker fetch handler
function makeEnv(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_WEBHOOK_SECRET: 'whsec_placeholder',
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

  it('signature is over the UTF-8 payload bytes (not the base64url string)', async () => {
    // This test documents and enforces that the sig covers payload bytes, not
    // the base64url-encoded representation.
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

    // Either the implementation uses bytes (rightOk=true, wrongOk=false)
    // or it fails entirely (both false — caught by the previous test).
    // Crucially, if wrongOk is true, the implementation is signing the wrong thing.
    if (rightOk) {
      expect(wrongOk).toBe(false);
    }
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
});

// ---------------------------------------------------------------------------
// §7 INTEROP: extension round-trip (mint in worker, verify in extension)
// ---------------------------------------------------------------------------

describe('INTEROP: worker mints, extension verifies', () => {
  it('verifyLicenseKey accepts a key minted by mintLicenseKey', async () => {
    // Import the verifier here to test the interop contract end-to-end.
    const { verifyLicenseKey, setLicensePublicKey } = await import(
      '../../src/services/licensing/licenseVerifier.ts'
    );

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
    const { verifyLicenseKey, setLicensePublicKey } = await import(
      '../../src/services/licensing/licenseVerifier.ts'
    );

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
    const { verifyLicenseKey, setLicensePublicKey } = await import(
      '../../src/services/licensing/licenseVerifier.ts'
    );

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
    const { verifyLicenseKey, setLicensePublicKey } = await import(
      '../../src/services/licensing/licenseVerifier.ts'
    );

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
      return new Response(
        JSON.stringify({ id: 'cs_test_abc', url: fakeStripeUrl }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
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

      // This will fail with 501 until implemented (clean assertion failure).
      expect(res.status).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// Worker fetch handler: POST /webhook
// ---------------------------------------------------------------------------

describe('Worker fetch handler — POST /webhook', () => {
  it('verifies Stripe signature and mints a key on checkout.session.completed', async () => {
    // The webhook handler must: verify the stripe-signature header, read
    // checkout.session.completed event, mint a key, and return it.
    // We stub the Stripe signature verification by providing a fake event body.
    // The specific verification implementation is opaque to this test — what
    // matters is the response shape when verification "succeeds".
    //
    // Because Stripe signature verification requires the raw body + timestamp,
    // a minimal compliant test stubs the entire validation so that the handler
    // is exercised. The exact stub mechanism depends on the implementation.
    // For now, we test the response contract.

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

    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=1234567890,v1=fake-sig',
      },
      body: stripeEvent,
    });

    const res = await workerDefault.fetch(req, makeEnv({
      LICENSE_SIGNING_KEY: kp.privateKeyBase64,
    }) as never);

    // The contract: on success, return 200 with a minted license key or at
    // minimum acknowledge receipt. On stub, 501 is returned — this fails cleanly.
    expect(res.status).toBe(200);
  });

  it('returns non-2xx when stripe-signature is missing', async () => {
    const req = new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'checkout.session.completed' }),
    });

    const res = await workerDefault.fetch(req, makeEnv() as never);

    // Missing signature → 400 or 401. The stub returns 501 (not_implemented);
    // a correct implementation must return a 4xx for invalid/missing signatures.
    // This test fails cleanly on the stub (501 is not 4xx) and passes only
    // when the handler correctly validates the stripe-signature header.
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500); // not 5xx — must be a 4xx client error
  });

  it('returns 404 for unknown routes', async () => {
    const req = new Request('https://worker.example.com/unknown-route', { method: 'GET' });
    const res = await workerDefault.fetch(req, makeEnv() as never);

    expect(res.status).toBe(404);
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
});
