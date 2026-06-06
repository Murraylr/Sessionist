/**
 * Tests for offline Ed25519 license verification (PRD §13.8 / CONTRACTS.md §7).
 *
 * These tests encode the contract: they fail now (verifyLicenseKey throws
 * NotImplementedError) and must pass only when correctly implemented.
 * We NEVER assert NotImplementedError — we assert the business contract.
 *
 * Key-format assumption (CONTRACTS.md §7):
 *   base64url(UTF-8 JSON payload) + "." + base64url(Ed25519 signature over the payload bytes)
 *
 * Public key format assumption:
 *   setLicensePublicKey receives a base64-standard (not base64url) string of the
 *   raw 32-byte Ed25519 public key. This is the minimal, unambiguous format that
 *   avoids SPKI OID complexity and is what the worker can cheaply export.
 *   If the verifier implements SPKI import instead, the test helper exportPublicKey()
 *   must be updated to match — document the change in the final report.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  verifyLicenseKey,
  setLicensePublicKey,
  getLicensePublicKey,
} from '@/services/licensing/licenseVerifier';

// ---------------------------------------------------------------------------
// Crypto helpers — shared with worker tests (kept here to avoid cross-test
// directory imports; worker test file has its own copy).
// ---------------------------------------------------------------------------

/** base64url-encode an ArrayBuffer or Uint8Array. */
function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  // Use Buffer (available in Node 22 test env) for correct base64url encoding.
  return Buffer.from(bytes).toString('base64url');
}

/** Decode a base64url string to a Uint8Array. */
function fromBase64Url(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64url'));
}

/** base64-standard encode (for setLicensePublicKey which expects standard base64). */
function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes).toString('base64');
}

interface KeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  /** Raw 32-byte public key, base64-standard encoded (for setLicensePublicKey). */
  publicKeyBase64: string;
  /** PKCS8 private key, base64-standard encoded (for mintLicenseKey). */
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

/**
 * Mint a license key in the CONTRACTS §7 format directly via WebCrypto.
 * This is the reference implementation used by tests — independent of the
 * worker's mintLicenseKey stub so that verifier tests are self-contained.
 */
async function mintKey(kp: KeyPair, payload: LicensePayload): Promise<string> {
  const payloadJson = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(payloadJson);
  const payloadB64u = toBase64Url(payloadBytes);

  const sig = await crypto.subtle.sign('Ed25519', kp.privateKey, payloadBytes);
  const sigB64u = toBase64Url(sig);

  return `${payloadB64u}.${sigB64u}`;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let kp: KeyPair;

beforeEach(async () => {
  // Generate a fresh keypair and inject the public key for every test.
  kp = await generateKeyPair();
  setLicensePublicKey(kp.publicKeyBase64);
});

// ---------------------------------------------------------------------------
// §7 key-format seam: setLicensePublicKey / getLicensePublicKey
// ---------------------------------------------------------------------------

describe('setLicensePublicKey / getLicensePublicKey (seam)', () => {
  it('stores and retrieves the exact string passed in', () => {
    setLicensePublicKey('test-key-abc');
    expect(getLicensePublicKey()).toBe('test-key-abc');
  });

  it('overwrites the previous value', () => {
    setLicensePublicKey('first');
    setLicensePublicKey('second');
    expect(getLicensePublicKey()).toBe('second');
  });
});

// ---------------------------------------------------------------------------
// §7 happy-path: round-trip interop
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — happy path', () => {
  it('returns the entitlement for a valid key with no expiry', async () => {
    const payload: LicensePayload = {
      subjectId: 'user-42',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe('user-42');
    expect(result!.tier).toBe('pro');
    // validUntil absent in payload → absent in entitlement
    expect(result!.validUntil).toBeUndefined();
  });

  it('returns the entitlement for a valid key with a future validUntil', async () => {
    const validUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const payload: LicensePayload = {
      subjectId: 'user-99',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil,
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe('user-99');
    expect(result!.tier).toBe('pro');
    expect(result!.validUntil).toBe(validUntil);
  });

  it('strips non-entitlement payload fields (issuedAt) from the returned object', async () => {
    const payload: LicensePayload = {
      subjectId: 'user-strip',
      tier: 'pro',
      issuedAt: '2026-06-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).not.toBeNull();
    // issuedAt is a signing payload field, not an Entitlement field
    expect((result as Record<string, unknown>).issuedAt).toBeUndefined();
  });

  it('key format is exactly two dot-separated base64url segments', async () => {
    const payload: LicensePayload = {
      subjectId: 'fmt-check',
      tier: 'pro',
      issuedAt: new Date().toISOString(),
    };
    const key = await mintKey(kp, payload);

    const parts = key.split('.');
    expect(parts).toHaveLength(2);

    // Both parts must be valid base64url (no +, /, or = padding)
    for (const part of parts) {
      expect(part).not.toMatch(/[+/=]/);
      expect(part.length).toBeGreaterThan(0);
    }

    // The first part decodes to valid JSON
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    expect(decoded.subjectId).toBe('fmt-check');
  });
});

// ---------------------------------------------------------------------------
// §7 expiry handling
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — expiry', () => {
  it('returns null when validUntil is in the past', async () => {
    const validUntil = new Date(Date.now() - 1000).toISOString(); // 1 second ago
    const payload: LicensePayload = {
      subjectId: 'expired-user',
      tier: 'pro',
      issuedAt: '2024-01-01T00:00:00.000Z',
      validUntil,
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).toBeNull();
  });

  it('accepts validUntil exactly at the current second boundary (not expired)', async () => {
    // 10 seconds in the future — clearly not expired
    const validUntil = new Date(Date.now() + 10_000).toISOString();
    const payload: LicensePayload = {
      subjectId: 'near-expiry',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil,
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).not.toBeNull();
    expect(result!.tier).toBe('pro');
  });

  it('returns null when validUntil is well in the past (year 2020)', async () => {
    const payload: LicensePayload = {
      subjectId: 'old-user',
      tier: 'pro',
      issuedAt: '2019-01-01T00:00:00.000Z',
      validUntil: '2020-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// §7 tamper detection
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — tamper detection', () => {
  it('returns null when a byte in the payload is flipped', async () => {
    const payload: LicensePayload = {
      subjectId: 'tamper-payload',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u, sigB64u] = key.split('.');

    // Flip a byte in the payload
    const payloadBytes = fromBase64Url(payloadB64u);
    payloadBytes[0] ^= 0x01;
    const tamperedKey = `${toBase64Url(payloadBytes)}.${sigB64u}`;

    const result = await verifyLicenseKey(tamperedKey);

    expect(result).toBeNull();
  });

  it('returns null when a byte in the signature is flipped', async () => {
    const payload: LicensePayload = {
      subjectId: 'tamper-sig',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u, sigB64u] = key.split('.');

    // Flip a byte in the signature
    const sigBytes = fromBase64Url(sigB64u);
    sigBytes[10] ^= 0xff;
    const tamperedKey = `${payloadB64u}.${toBase64Url(sigBytes)}`;

    const result = await verifyLicenseKey(tamperedKey);

    expect(result).toBeNull();
  });

  it('returns null when the signature is replaced with zeros', async () => {
    const payload: LicensePayload = {
      subjectId: 'tamper-zeros',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u] = key.split('.');

    const zeroSig = toBase64Url(new Uint8Array(64));
    const tamperedKey = `${payloadB64u}.${zeroSig}`;

    const result = await verifyLicenseKey(tamperedKey);

    expect(result).toBeNull();
  });

  it('returns null when the key is signed by a different private key', async () => {
    // kp2's private key is injected but kp's public key is in the verifier
    const kp2 = await generateKeyPair();
    const payload: LicensePayload = {
      subjectId: 'wrong-signer',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    // Mint with kp2 (different private key) — verifier has kp's public key
    const key = await mintKey(kp2, payload);

    const result = await verifyLicenseKey(key);

    expect(result).toBeNull();
  });

  it('returns null when the payload is replaced but the signature is from the original', async () => {
    const origPayload: LicensePayload = {
      subjectId: 'original',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const orig = await mintKey(kp, origPayload);
    const [, origSig] = orig.split('.');

    // Craft a new payload (higher tier claim) but keep original signature
    const fakePayload: LicensePayload = {
      subjectId: 'original',
      tier: 'pro', // same tier, but payload bytes differ due to different issuedAt
      issuedAt: '2025-01-01T00:00:00.000Z',
    };
    const fakePayloadBytes = new TextEncoder().encode(JSON.stringify(fakePayload));
    const tamperedKey = `${toBase64Url(fakePayloadBytes)}.${origSig}`;

    const result = await verifyLicenseKey(tamperedKey);

    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// §7 malformed input
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — malformed input', () => {
  it('returns null for a key with no dot separator', async () => {
    const result = await verifyLicenseKey('nodotinthisstring');
    expect(result).toBeNull();
  });

  it('returns null for a key with two dots (three segments)', async () => {
    const result = await verifyLicenseKey('aaa.bbb.ccc');
    expect(result).toBeNull();
  });

  it('returns null for an empty string', async () => {
    const result = await verifyLicenseKey('');
    expect(result).toBeNull();
  });

  it('returns null for a key with bad base64 in the payload segment', async () => {
    const result = await verifyLicenseKey('!!!invalid!!!.validenough');
    expect(result).toBeNull();
  });

  it('returns null for a key with bad base64 in the signature segment', async () => {
    // Valid-looking payload, bad signature
    const validPayload = toBase64Url(
      new TextEncoder().encode(
        JSON.stringify({ subjectId: 'x', tier: 'pro', issuedAt: '2026-01-01T00:00:00.000Z' }),
      ),
    );
    const result = await verifyLicenseKey(`${validPayload}.!!!bad sig!!!`);
    expect(result).toBeNull();
  });

  it('returns null for a payload that is valid base64 but not valid JSON', async () => {
    const badPayload = toBase64Url(new TextEncoder().encode('not-json'));
    const fakeSig = toBase64Url(new Uint8Array(64));
    const result = await verifyLicenseKey(`${badPayload}.${fakeSig}`);
    expect(result).toBeNull();
  });

  it('returns null for a payload that decodes to a JSON non-object (array)', async () => {
    const arrPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(['a', 'b'])));
    const fakeSig = toBase64Url(new Uint8Array(64));
    const result = await verifyLicenseKey(`${arrPayload}.${fakeSig}`);
    expect(result).toBeNull();
  });

  it('returns null when no public key has been set (empty key)', async () => {
    setLicensePublicKey(''); // clear the key
    const payload: LicensePayload = {
      subjectId: 'no-pub',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);

    const result = await verifyLicenseKey(key);

    expect(result).toBeNull();
  });

  it('returns null for a signature that is too short (not 64 bytes)', async () => {
    const payload: LicensePayload = {
      subjectId: 'short-sig',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u] = key.split('.');
    // Only 32 bytes instead of 64
    const shortSig = toBase64Url(new Uint8Array(32));
    const result = await verifyLicenseKey(`${payloadB64u}.${shortSig}`);
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// STRENGTHENED: signature is over the UTF-8 payload bytes — unconditional assertion
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — signature encoding contract', () => {
  it('signature is over the UTF-8 payload bytes (not the base64url string) — unconditional', async () => {
    // Mint a valid key
    const payload: LicensePayload = {
      subjectId: 'bytes-contract',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u, sigB64u] = key.split('.');

    const payloadBytes = fromBase64Url(payloadB64u);
    const sigBytes = fromBase64Url(sigB64u);

    // Import the public key for direct verification
    const rawPubBytes = new Uint8Array(Buffer.from(kp.publicKeyBase64, 'base64'));
    const pubKey = await crypto.subtle.importKey('raw', rawPubBytes, { name: 'Ed25519' }, false, [
      'verify',
    ]);

    // Verify: the sig covers the RAW payload bytes
    const rightOk = await crypto.subtle.verify('Ed25519', pubKey, sigBytes, payloadBytes);

    // Verify: the sig does NOT cover the base64url-encoded string bytes
    const payloadB64uBytes = new TextEncoder().encode(payloadB64u);
    const wrongOk = await crypto.subtle.verify('Ed25519', pubKey, sigBytes, payloadB64uBytes);

    // Both must be unconditionally asserted — no conditional guard
    expect(rightOk).toBe(true);
    expect(wrongOk).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// ADDED: public-key rotation — key minted under A fails after setLicensePublicKey(B)
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — public-key rotation', () => {
  it('a key minted under keypair A fails verification after setLicensePublicKey(B.public)', async () => {
    // Mint a valid key under kp (keypair A, already set in beforeEach)
    const key = await mintKey(kp, {
      subjectId: 'rotation-test',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    // Verify it currently works with kp's public key
    const before = await verifyLicenseKey(key);
    expect(before).not.toBeNull();
    expect(before!.subjectId).toBe('rotation-test');

    // Rotate to a new keypair B
    const kpB = await generateKeyPair();
    setLicensePublicKey(kpB.publicKeyBase64);

    // The old key (signed by kp's private key) must now fail verification
    const after = await verifyLicenseKey(key);
    expect(after).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// ADDED: malformed stored license key (non-string / garbage) → returns null
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — malformed stored key types', () => {
  it('returns null for a completely garbage string (not base64url format)', async () => {
    const result = await verifyLicenseKey('not-a-valid-key-at-all');
    expect(result).toBeNull();
  });

  it('returns null for a string that is only a dot (empty segments)', async () => {
    const result = await verifyLicenseKey('.');
    expect(result).toBeNull();
  });

  it('returns null for a very short string with a dot', async () => {
    const result = await verifyLicenseKey('a.b');
    expect(result).toBeNull();
  });
});
