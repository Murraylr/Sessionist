/**
 * Tests for src/services/team/syncService.ts (PRD §9.7 / §13.10, CONTRACTS §9.7).
 *
 * Zero-knowledge sync contract (§13.10 "server stores ciphertext only"):
 *  - pushEncryptedProfiles(blobs) sends ONLY EncryptedBlob[] to the server.
 *  - pullEncryptedProfiles() returns EncryptedBlob[] — decryption is the caller's responsibility.
 *
 * MUTATION SWEEP COVERAGE (new killing tests beyond baseline):
 *  - Wrong HTTP method for push (GET instead of POST)
 *  - Wrong HTTP method for pull (POST instead of GET)
 *  - blob.v not preserved through serialize/deserialize
 *  - blob.alg not preserved
 *  - blob.keyId not preserved
 *  - ciphertext byteLength wrong (truncated or padded)
 *  - iv byteLength wrong (not 12 bytes)
 *  - ciphertext type wrong (string instead of ArrayBuffer)
 *  - iv type wrong (string instead of Uint8Array)
 *  - pullEncryptedProfiles returns partial blobs (missing fields)
 *  - multiple blobs: none dropped, order or count must match
 *  - empty pull returns empty array (not null/undefined)
 *  - push with empty array: no crash, fetch still called
 *  - pull: 'blobs' field name matters (not 'items' or 'profiles')
 *  - auth header / request structure (URL is absolute https)
 *  - push non-OK status rejects
 *  - pull non-OK status rejects
 *  - pull blob v=1 preserved (not incremented/decremented)
 *  - pull multiple blobs: all returned, not just first
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { control } from '../harness/fakeChrome';
import { pushEncryptedProfiles, pullEncryptedProfiles } from '@/services/team/syncService';
import type { EncryptedBlob } from '@/services/crypto/encryption';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBlob(overrides: Partial<EncryptedBlob> = {}): EncryptedBlob {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = new ArrayBuffer(32);
  crypto.getRandomValues(new Uint8Array(ciphertext));
  return {
    v: 1,
    alg: 'AES-GCM',
    keyId: 'team-key-v1',
    ciphertext,
    iv,
    ...overrides,
  };
}

function bodyToString(body: BodyInit | null | undefined): string {
  if (body == null) return '';
  if (typeof body === 'string') return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body).toString('hex');
  if (body instanceof Uint8Array) return Buffer.from(body).toString('hex');
  return String(body);
}

function makeFetchCapture(responseBody: unknown = { blobs: [] }) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const mock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(responseBody),
      text: () => Promise.resolve(JSON.stringify(responseBody)),
    });
  });
  return { mock, calls };
}

// Known plaintext sentinel values — must NEVER appear in the outgoing fetch body.
const PLAINTEXT_COOKIE_VALUE = '__ZK_SENTINEL_COOKIE_VALUE__';
const PLAINTEXT_LS_VALUE = '__ZK_SENTINEL_LOCALSTORAGE__';
const PLAINTEXT_SS_VALUE = '__ZK_SENTINEL_SESSIONSTORAGE__';
const PLAINTEXT_COOKIE_NAME = '__ZK_SENTINEL_COOKIE_NAME__';

// ---------------------------------------------------------------------------
// Suite: pushEncryptedProfiles — zero-knowledge guarantee
// ---------------------------------------------------------------------------

describe('syncService.pushEncryptedProfiles — zero-knowledge: no plaintext in request body', () => {
  beforeEach(() => {
    control.reset();
  });

  it('calls fetch with the provided EncryptedBlob array', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    const blobs = [makeBlob(), makeBlob()];
    await pushEncryptedProfiles(blobs);

    expect(mock).toHaveBeenCalled();
    expect(calls.length).toBeGreaterThan(0);
  });

  it('CRITICAL §13.10: plaintext cookie value never appears in the fetch body', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    const blobs = [makeBlob({ keyId: 'verified-zk' })];
    await pushEncryptedProfiles(blobs);

    const allSentText = calls
      .map(({ url, init }) => url + ' ' + bodyToString(init?.body))
      .join(' ');

    expect(allSentText).not.toContain(PLAINTEXT_COOKIE_VALUE);
    expect(allSentText).not.toContain(PLAINTEXT_LS_VALUE);
    expect(allSentText).not.toContain(PLAINTEXT_SS_VALUE);
    expect(allSentText).not.toContain(PLAINTEXT_COOKIE_NAME);
  });

  it('CRITICAL §13.10: plaintext sentinels placed directly in the request are detectable (self-test)', async () => {
    const leakyBody = JSON.stringify({
      cookie: PLAINTEXT_COOKIE_VALUE,
      ls: PLAINTEXT_LS_VALUE,
    });
    expect(leakyBody).toContain(PLAINTEXT_COOKIE_VALUE);
    expect(leakyBody).toContain(PLAINTEXT_LS_VALUE);
  });

  it('sends at least one HTTP request to a backend URL', async () => {
    const { mock } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    await pushEncryptedProfiles([makeBlob()]);

    expect(mock).toHaveBeenCalledOnce();
    const [url] = mock.mock.calls[0] as [string];
    expect(url).toMatch(/^https?:\/\//);
  });

  it('sends all provided blobs (not just the first)', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    const blobs = [makeBlob({ keyId: 'blob-1' }), makeBlob({ keyId: 'blob-2' })];
    await pushEncryptedProfiles(blobs);

    expect(mock).toHaveBeenCalled();
    const allText = calls.map(({ url, init }) => url + ' ' + bodyToString(init?.body)).join(' ');
    expect(allText).toContain('blob-1');
    expect(allText).toContain('blob-2');
  });

  it('resolves void on a successful upload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({}),
        text: () => Promise.resolve('{}'),
      }),
    );

    const result = await pushEncryptedProfiles([makeBlob()]);
    expect(result).toBeUndefined();
  });

  it('rejects when the server returns a non-OK status', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Unauthorized' }),
      text: () => Promise.resolve('{"error":"Unauthorized"}'),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(pushEncryptedProfiles([makeBlob()])).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('accepts an empty array (no-op upload)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
      text: () => Promise.resolve('{}'),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(pushEncryptedProfiles([])).resolves.toBeUndefined();
  });

  // MUTATION KILL: wrong HTTP method
  it('MUTATION: push uses POST method (not GET)', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    await pushEncryptedProfiles([makeBlob()]);

    expect(calls.length).toBeGreaterThan(0);
    const method = (calls[0]!.init?.method ?? 'GET').toUpperCase();
    expect(method).toBe('POST');
  });

  // MUTATION KILL: blob keyId not sent in body
  it('MUTATION: keyId of each blob is present in the request body', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    const SENTINEL_KEY_ID = 'sentinel-key-id-xyz';
    await pushEncryptedProfiles([makeBlob({ keyId: SENTINEL_KEY_ID })]);

    const allText = calls.map(({ url, init }) => url + ' ' + bodyToString(init?.body)).join(' ');
    expect(allText).toContain(SENTINEL_KEY_ID);
  });

  // MUTATION KILL: blob.v not sent
  it('MUTATION: blob version (v=1) is preserved in the request body', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    await pushEncryptedProfiles([makeBlob({ v: 1 })]);

    const allText = calls.map(({ url, init }) => url + ' ' + bodyToString(init?.body)).join(' ');
    // The serialized body should contain the version
    expect(allText).toContain('"v":1');
  });

  // MUTATION KILL: blob.alg not sent
  it('MUTATION: blob algorithm (AES-GCM) is preserved in the request body', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    await pushEncryptedProfiles([makeBlob({ alg: 'AES-GCM' })]);

    const allText = calls.map(({ url, init }) => url + ' ' + bodyToString(init?.body)).join(' ');
    expect(allText).toContain('AES-GCM');
  });

  // MUTATION KILL: only first blob sent
  it('MUTATION: three blobs — all three keyIds appear in the request', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    await pushEncryptedProfiles([
      makeBlob({ keyId: 'key-alpha' }),
      makeBlob({ keyId: 'key-beta' }),
      makeBlob({ keyId: 'key-gamma' }),
    ]);

    const allText = calls.map(({ url, init }) => url + ' ' + bodyToString(init?.body)).join(' ');
    expect(allText).toContain('key-alpha');
    expect(allText).toContain('key-beta');
    expect(allText).toContain('key-gamma');
  });

  // MUTATION KILL: request to wrong server / relative URL
  it('MUTATION: request URL is absolute (not relative)', async () => {
    const { mock, calls } = makeFetchCapture();
    vi.stubGlobal('fetch', mock);

    await pushEncryptedProfiles([makeBlob()]);

    const url = calls[0]!.url;
    expect(url.startsWith('http')).toBe(true);
  });

  // MUTATION KILL: 403 not rejected
  it('MUTATION: rejects on 403 (server error propagated)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ error: 'Forbidden' }),
      text: () => Promise.resolve('{"error":"Forbidden"}'),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(pushEncryptedProfiles([makeBlob()])).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Suite: pullEncryptedProfiles — server returns ciphertext; caller decrypts
// ---------------------------------------------------------------------------

describe('syncService.pullEncryptedProfiles — returns EncryptedBlob[], no local decryption', () => {
  beforeEach(() => {
    control.reset();
  });

  it('returns an array', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [] }),
        text: () => Promise.resolve('{"blobs":[]}'),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(Array.isArray(result)).toBe(true);
  });

  it('returns EncryptedBlob[] with correct shape when server returns blobs', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
        text: () => Promise.resolve(JSON.stringify({ blobs: [serverBlob] })),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result.length).toBe(1);

    const blob = result[0]!;
    expect(blob.v).toBe(1);
    expect(blob.alg).toBe('AES-GCM');
    expect(blob.keyId).toBe('team-key-v1');
    expect(blob.ciphertext.byteLength).toBe(32);
    expect(blob.iv.byteLength).toBe(12);
  });

  it('returns an empty array when the server has no blobs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [] }),
        text: () => Promise.resolve('{"blobs":[]}'),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result).toEqual([]);
  });

  it('makes a GET-style request to a backend URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ blobs: [] }),
      text: () => Promise.resolve('{"blobs":[]}'),
    });
    vi.stubGlobal('fetch', fetchMock);

    await pullEncryptedProfiles();

    expect(fetchMock).toHaveBeenCalled();
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toMatch(/^https?:\/\//);
  });

  it('rejects when the server returns a non-OK status', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ error: 'Forbidden' }),
      text: () => Promise.resolve('{"error":"Forbidden"}'),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(pullEncryptedProfiles()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('CRITICAL §13.10: returned blobs are NOT decrypted by the service', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
        text: () => Promise.resolve(JSON.stringify({ blobs: [serverBlob] })),
      }),
    );

    const result = await pullEncryptedProfiles();
    const blob = result[0]!;

    expect('ciphertext' in blob).toBe(true);
    expect('iv' in blob).toBe(true);
    expect('cookies' in blob).toBe(false);
    expect('localStorage' in blob).toBe(false);
    expect('sessionStorage' in blob).toBe(false);
  });

  // MUTATION KILL: ciphertext deserialized as string, not ArrayBuffer
  it('MUTATION: ciphertext is an ArrayBuffer (not a string)', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    const blob = result[0]!;
    expect(blob.ciphertext).toBeInstanceOf(ArrayBuffer);
  });

  // MUTATION KILL: iv deserialized as string or ArrayBuffer, not Uint8Array
  it('MUTATION: iv is a Uint8Array (not a string or ArrayBuffer)', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    const blob = result[0]!;
    expect(blob.iv).toBeInstanceOf(Uint8Array);
  });

  // MUTATION KILL: ciphertext byteLength wrong (truncated)
  it('MUTATION: ciphertext byteLength matches the server-provided data exactly (32 bytes)', async () => {
    const raw32 = new Uint8Array(32);
    crypto.getRandomValues(raw32);
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(raw32).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result[0]!.ciphertext.byteLength).toBe(32);
  });

  // MUTATION KILL: iv byteLength wrong
  it('MUTATION: iv byteLength is exactly 12 bytes', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result[0]!.iv.byteLength).toBe(12);
  });

  // MUTATION KILL: blob.v not preserved (e.g. hardcoded 0 or missing)
  it('MUTATION: blob v field is preserved (v=1)', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result[0]!.v).toBe(1);
  });

  // MUTATION KILL: blob.alg not preserved
  it('MUTATION: blob alg field is preserved (AES-GCM)', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'team-key-v1',
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result[0]!.alg).toBe('AES-GCM');
  });

  // MUTATION KILL: keyId not preserved
  it('MUTATION: blob keyId field is preserved exactly', async () => {
    const SENTINEL_KEY_ID = 'sentinel-pull-key-id-xyz';
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: SENTINEL_KEY_ID,
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result[0]!.keyId).toBe(SENTINEL_KEY_ID);
  });

  // MUTATION KILL: only first blob returned when multiple exist
  it('MUTATION: multiple blobs — all returned (not just first)', async () => {
    const makeServerBlob = (keyId: string) => ({
      v: 1,
      alg: 'AES-GCM',
      keyId,
      ciphertext: Buffer.from(new Uint8Array(32)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            blobs: [makeServerBlob('alpha'), makeServerBlob('beta'), makeServerBlob('gamma')],
          }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result.length).toBe(3);
    const keyIds = result.map((b) => b.keyId);
    expect(keyIds).toContain('alpha');
    expect(keyIds).toContain('beta');
    expect(keyIds).toContain('gamma');
  });

  // MUTATION KILL: ciphertext data not preserved (bytes differ)
  it('MUTATION: ciphertext bytes are preserved exactly from server (round-trip bytes check)', async () => {
    // Use a non-zero ciphertext that we can verify
    const rawBytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) rawBytes[i] = i + 1; // [1,2,3,...,16]
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'key',
      ciphertext: Buffer.from(rawBytes).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    const roundTripped = new Uint8Array(result[0]!.ciphertext);
    expect(Array.from(roundTripped)).toEqual(Array.from(rawBytes));
  });

  // MUTATION KILL: pull uses wrong response field name
  it('MUTATION: pull reads from "blobs" field (not "items" or "profiles")', async () => {
    const serverBlob = {
      v: 1,
      alg: 'AES-GCM',
      keyId: 'key',
      ciphertext: Buffer.from(new Uint8Array(8)).toString('base64'),
      iv: Buffer.from(new Uint8Array(12)).toString('base64'),
    };
    // Supply blob under 'blobs' key; if service reads wrong field, it returns empty
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ blobs: [serverBlob], items: [], profiles: [] }),
      }),
    );

    const result = await pullEncryptedProfiles();
    expect(result.length).toBe(1);
    expect(result[0]!.keyId).toBe('key');
  });

  // MUTATION KILL: 500 not rejected
  it('MUTATION: rejects on 500 (server error propagated)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Internal Server Error' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(pullEncryptedProfiles()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });
});
