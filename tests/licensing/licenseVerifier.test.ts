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

  it('verifyLicenseKey never throws — always returns null or Entitlement', async () => {
    // Even completely garbage input must not throw
    const inputs = ['', '.', 'a.b', 'nodot', '!!!.bad', 'a.b.c'];
    for (const input of inputs) {
      await expect(verifyLicenseKey(input)).resolves.toBeNull();
    }
  });

  it('preserves subjectId round-trip exactly (no truncation or mutation)', async () => {
    const subjectId = 'exact-subject-id-preservation-test';
    const key = await mintKey(kp, {
      subjectId,
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe(subjectId);
  });

  it('preserves validUntil round-trip exactly', async () => {
    const validUntil = '2027-12-31T23:59:59.999Z';
    const key = await mintKey(kp, {
      subjectId: 'sub',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil,
    });
    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(result!.validUntil).toBe(validUntil);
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

  it('absent validUntil means no expiry — result is not null', async () => {
    // A key with no validUntil must never expire due to the expiry check.
    // This test is explicit: if the implementation treats absent as expired (0/epoch), it fails.
    const key = await mintKey(kp, {
      subjectId: 'no-expiry',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(result!.tier).toBe('pro');
    expect(result!.validUntil).toBeUndefined();
  });

  it('returns null for a validUntil exactly at epoch (1970-01-01) — clearly expired', async () => {
    // Kills mutation: treat null/0 timestamp as "no expiry"
    const payloadJson = JSON.stringify({
      subjectId: 'epoch',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
      validUntil: '1970-01-01T00:00:00.000Z',
    });
    const payloadBytes = new TextEncoder().encode(payloadJson);
    const sig = await crypto.subtle.sign('Ed25519', kp.privateKey, payloadBytes);
    const key = `${toBase64Url(payloadBytes)}.${toBase64Url(sig)}`;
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

  it('returns null when a byte in the signature is flipped — last byte', async () => {
    // Ensures the check covers the end of the signature, not just the middle
    const payload: LicensePayload = {
      subjectId: 'tamper-sig-last',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u, sigB64u] = key.split('.');
    const sigBytes = fromBase64Url(sigB64u);
    sigBytes[63] ^= 0x01; // last byte
    const result = await verifyLicenseKey(`${payloadB64u}.${toBase64Url(sigBytes)}`);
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

  it('returns null when a subjectId is replaced with a different user (sig mismatch)', async () => {
    // Attacker takes a valid key, replaces subjectId in payload — must fail
    const key = await mintKey(kp, {
      subjectId: 'alice',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const [, sigB64u] = key.split('.');

    const fakePayloadBytes = new TextEncoder().encode(
      JSON.stringify({ subjectId: 'bob', tier: 'pro', issuedAt: '2026-01-01T00:00:00.000Z' }),
    );
    const result = await verifyLicenseKey(`${toBase64Url(fakePayloadBytes)}.${sigB64u}`);
    expect(result).toBeNull();
  });

  it('returns null when sig is taken from a DIFFERENT valid key for the same subjectId', async () => {
    // Two valid keys for the same user — sigs are NOT interchangeable between payloads
    const key1 = await mintKey(kp, {
      subjectId: 'sameuser',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const key2 = await mintKey(kp, {
      subjectId: 'sameuser',
      tier: 'pro',
      issuedAt: '2026-02-01T00:00:00.000Z',
    });
    const [payload1] = key1.split('.');
    const [, sig2] = key2.split('.');
    // Mix payload from key1 with sig from key2 — different issuedAt, different payloadBytes
    const result = await verifyLicenseKey(`${payload1}.${sig2}`);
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

  it('returns null for a signature that is 63 bytes (one byte short)', async () => {
    const payload: LicensePayload = {
      subjectId: 'sig-63',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u] = key.split('.');
    const shortSig = toBase64Url(new Uint8Array(63));
    const result = await verifyLicenseKey(`${payloadB64u}.${shortSig}`);
    expect(result).toBeNull();
  });

  it('returns null for a signature that is 65 bytes (one byte over)', async () => {
    const payload: LicensePayload = {
      subjectId: 'sig-65',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u, sigB64u] = key.split('.');
    // Extend the valid sig by one byte — wrong length
    const origSig = fromBase64Url(sigB64u);
    const extendedSig = new Uint8Array(65);
    extendedSig.set(origSig);
    const result = await verifyLicenseKey(`${payloadB64u}.${toBase64Url(extendedSig)}`);
    expect(result).toBeNull();
  });

  it('returns null for a key that is only whitespace', async () => {
    const result = await verifyLicenseKey('   ');
    expect(result).toBeNull();
  });

  it('returns null for a key with a dot but empty left segment', async () => {
    const result = await verifyLicenseKey('.validbase64url');
    expect(result).toBeNull();
  });

  it('returns null for a key with a dot but empty right segment', async () => {
    const validPayload = toBase64Url(
      new TextEncoder().encode(
        JSON.stringify({ subjectId: 'x', tier: 'pro', issuedAt: '2026-01-01T00:00:00.000Z' }),
      ),
    );
    const result = await verifyLicenseKey(`${validPayload}.`);
    expect(result).toBeNull();
  });

  it('returns null for a JSON null payload', async () => {
    const nullPayload = toBase64Url(new TextEncoder().encode('null'));
    const fakeSig = toBase64Url(new Uint8Array(64));
    const result = await verifyLicenseKey(`${nullPayload}.${fakeSig}`);
    expect(result).toBeNull();
  });

  it('returns null for a JSON number payload', async () => {
    const numPayload = toBase64Url(new TextEncoder().encode('42'));
    const fakeSig = toBase64Url(new Uint8Array(64));
    const result = await verifyLicenseKey(`${numPayload}.${fakeSig}`);
    expect(result).toBeNull();
  });

  it('returns null for a public key that is not 32 bytes', async () => {
    // A 16-byte random "public key" — cannot be a valid Ed25519 raw key
    setLicensePublicKey(Buffer.from(new Uint8Array(16)).toString('base64'));
    const key = await mintKey(kp, {
      subjectId: 'bad-pubkey',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const result = await verifyLicenseKey(key);
    expect(result).toBeNull();
  });

  it('returns null for a key with standard base64 (=padding) in sig segment — not base64url', async () => {
    // Standard base64 padding = chars are invalid in base64url
    const payload: LicensePayload = {
      subjectId: 'std-b64',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const key = await mintKey(kp, payload);
    const [payloadB64u, sigB64u] = key.split('.');
    // Convert sig to standard base64 (may add = padding)
    const sigStdB64 = Buffer.from(sigB64u, 'base64url').toString('base64');
    if (sigStdB64.includes('=')) {
      // Only run if padding was actually added
      const result = await verifyLicenseKey(`${payloadB64u}.${sigStdB64}`);
      expect(result).toBeNull();
    } else {
      // Padding not added for this sig — test is moot, pass vacuously
      expect(true).toBe(true);
    }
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

  it('a sig over the base64url string is rejected by verifyLicenseKey (kills wrong-encoding mutation)', async () => {
    // Construct a key where the sig is over the base64url-encoded payload STRING, not bytes
    const payloadObj: LicensePayload = {
      subjectId: 'b64url-sig',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    };
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
    const payloadB64u = toBase64Url(payloadBytes);
    // Sign over the BASE64URL STRING (wrong) instead of payload bytes
    const payloadB64uBytes = new TextEncoder().encode(payloadB64u);
    const wrongSig = await crypto.subtle.sign('Ed25519', kp.privateKey, payloadB64uBytes);
    const wrongKey = `${payloadB64u}.${toBase64Url(wrongSig)}`;

    // The verifier must reject this key because the sig is over the wrong data
    const result = await verifyLicenseKey(wrongKey);
    expect(result).toBeNull();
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

  it('after rotation, a key minted under B succeeds with B.public', async () => {
    // Rotate to B
    const kpB = await generateKeyPair();
    setLicensePublicKey(kpB.publicKeyBase64);

    const key = await mintKey(kpB, {
      subjectId: 'post-rotation',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(result!.subjectId).toBe('post-rotation');
  });

  it('the key import is not cached across setLicensePublicKey calls (no stale CryptoKey cache)', async () => {
    // Mint and verify with kp
    const key1 = await mintKey(kp, {
      subjectId: 'cache-test-1',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(await verifyLicenseKey(key1)).not.toBeNull();

    // Rotate — kp2 replaces kp
    const kp2 = await generateKeyPair();
    setLicensePublicKey(kp2.publicKeyBase64);

    // If the implementation cached the CryptoKey from kp, key1 would still verify — wrong
    expect(await verifyLicenseKey(key1)).toBeNull();

    // And a key minted under kp2 must now verify
    const key2 = await mintKey(kp2, {
      subjectId: 'cache-test-2',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(await verifyLicenseKey(key2)).not.toBeNull();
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

// ---------------------------------------------------------------------------
// ADVERSARIAL: payload field requirements — kills "accept any JSON object" mutation
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — payload field requirements', () => {
  it('returns null when payload JSON has no tier field (sig is valid but payload malformed)', async () => {
    // Build a key where the JSON has no `tier` at all — the sig is valid
    // but the payload is structurally wrong
    const payloadObj = { subjectId: 'notier', issuedAt: '2026-01-01T00:00:00.000Z' };
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
    const sig = await crypto.subtle.sign('Ed25519', kp.privateKey, payloadBytes);
    const key = `${toBase64Url(payloadBytes)}.${toBase64Url(sig)}`;

    // With valid sig but missing tier — behavior is implementation-defined,
    // but should not grant pro (tier would be undefined/null/free).
    // This test kills: "accept any valid-sig JSON and return pro blindly".
    const result = await verifyLicenseKey(key);
    if (result !== null) {
      // If it returns something, it must NOT have tier === 'pro'
      expect(result.tier).not.toBe('pro');
    }
    // result === null is also acceptable
  });

  it('the returned entitlement has a string subjectId (not undefined)', async () => {
    const key = await mintKey(kp, {
      subjectId: 'defined-subject',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const result = await verifyLicenseKey(key);
    expect(result).not.toBeNull();
    expect(typeof result!.subjectId).toBe('string');
  });

  it('two different subjectIds produce different entitlements (not aliased)', async () => {
    const key1 = await mintKey(kp, {
      subjectId: 'alice',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });
    const key2 = await mintKey(kp, {
      subjectId: 'bob',
      tier: 'pro',
      issuedAt: '2026-01-01T00:00:00.000Z',
    });

    const res1 = await verifyLicenseKey(key1);
    const res2 = await verifyLicenseKey(key2);

    expect(res1).not.toBeNull();
    expect(res2).not.toBeNull();
    expect(res1!.subjectId).toBe('alice');
    expect(res2!.subjectId).toBe('bob');
  });
});

// ---------------------------------------------------------------------------
// ADVERSARIAL: concurrency — parallel verifications don't interfere
// ---------------------------------------------------------------------------

describe('verifyLicenseKey — concurrency', () => {
  it('parallel verifications of different keys return correct independent results', async () => {
    const keys = await Promise.all([
      mintKey(kp, { subjectId: 'c1', tier: 'pro', issuedAt: '2026-01-01T00:00:00.000Z' }),
      mintKey(kp, { subjectId: 'c2', tier: 'pro', issuedAt: '2026-01-01T00:00:00.000Z' }),
      mintKey(kp, { subjectId: 'c3', tier: 'pro', issuedAt: '2026-01-01T00:00:00.000Z' }),
    ]);

    const [r1, r2, r3] = await Promise.all(keys.map((k) => verifyLicenseKey(k)));

    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(r3).not.toBeNull();
    expect(r1!.subjectId).toBe('c1');
    expect(r2!.subjectId).toBe('c2');
    expect(r3!.subjectId).toBe('c3');
  });
});
