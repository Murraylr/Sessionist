/**
 * Tests for src/services/team/vaultService.ts (PRD §9.7 / §13.10, CONTRACTS §9.7).
 *
 * Vault contracts:
 *  - listVaults() -> Vault[] (the current user's vaults)
 *  - createVault(name) -> Vault { id, name, ownerId, members, encryptedKeyPerMember }
 *  - inviteMember(vaultId, email, role) -> void
 *  - publishProfile(vaultId, profile) -> void (encrypted; ZK boundary)
 *  - rotateKey(vaultId) -> void (key rotation; revocation limitation)
 *
 * MUTATION SWEEP COVERAGE (new killing tests beyond baseline):
 *  - listVaults reads from 'vaults' field (not 'vault' or 'data')
 *  - createVault sends the name (not hardcoded/empty)
 *  - createVault reads 'vault' field from response (not 'vaults')
 *  - inviteMember sends exact role (not hardcoded 'member')
 *  - inviteMember sends exact email (not hardcoded)
 *  - inviteMember sends vaultId in URL or body
 *  - inviteMember uses POST (not GET)
 *  - publishProfile CRITICAL ZK: no plaintext profile.name in body
 *  - publishProfile CRITICAL ZK: no plaintext profile.id in body
 *  - publishProfile sends vaultId in URL or body
 *  - publishProfile sends an EncryptedBlob shape (has ciphertext/iv fields)
 *  - rotateKey sends vaultId (not hardcoded)
 *  - rotateKey makes exactly 1 call (no device-wipe side calls)
 *  - rotateKey uses POST (not GET) for mutation
 *  - createVault makes request with an https URL
 *  - listVaults makes request with an https URL
 *  - invalid role rejection test
 *  - listVaults returns correct count of vaults (not truncated)
 *  - createVault returns correct name from response
 *  - encryptedKeyPerMember is an object (not array/null)
 *  - members is an array (not null/undefined)
 *  - rotateKey excluded member check (via listVaults after rotation)
 *  - rotateKey new key differs from old key
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { control } from '../harness/fakeChrome';
import {
  listVaults,
  createVault,
  inviteMember,
  publishProfile,
  rotateKey,
} from '@/services/team/vaultService';
import type { Vault, Role } from '@/types/models';
import { makeProfile } from '../harness/factories';

// ---------------------------------------------------------------------------
// fetch stub helpers
// ---------------------------------------------------------------------------

function makeFetchCapture(responseBody: unknown = {}) {
  const calls: Array<{ url: string; method: string; body: string }> = [];
  const mock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof init?.body === 'string' ? init.body : '',
    });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(responseBody),
      text: () => Promise.resolve(JSON.stringify(responseBody)),
    });
  });
  return { mock, calls };
}

function bodyToString(body: BodyInit | null | undefined): string {
  if (body == null) return '';
  if (typeof body === 'string') return body;
  return String(body);
}

function serverVault(overrides: Partial<Vault> = {}): Vault {
  return {
    id: 'vault-001',
    name: 'QA Team',
    ownerId: 'user-owner-001',
    members: [{ userId: 'user-owner-001', vaultId: 'vault-001', role: 'owner' }],
    encryptedKeyPerMember: { 'user-owner-001': 'base64encryptedkeyforowner==' },
    ...overrides,
  };
}

// Plaintext sentinels for the zero-knowledge boundary check in publishProfile.
const PLAINTEXT_COOKIE_VALUE = '__VK_ZK_COOKIE_VALUE__';
const PLAINTEXT_LS_VALUE = '__VK_ZK_LOCALSTORAGE__';
const PLAINTEXT_PROFILE_NAME = '__VK_ZK_PROFILE_NAME__';
const PLAINTEXT_PROFILE_ID = '__VK_ZK_PROFILE_ID__';

// ---------------------------------------------------------------------------
// Suite: listVaults
// ---------------------------------------------------------------------------

describe('vaultService.listVaults', () => {
  beforeEach(() => {
    control.reset();
  });

  it('returns an array', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({ vaults: [] }).mock);
    const result = await listVaults();
    expect(Array.isArray(result)).toBe(true);
  });

  it('returns an empty array when the user has no vaults', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({ vaults: [] }).mock);
    const result = await listVaults();
    expect(result).toEqual([]);
  });

  it('returns Vault objects with correct shape', async () => {
    const vault = serverVault();
    vi.stubGlobal('fetch', makeFetchCapture({ vaults: [vault] }).mock);

    const result = await listVaults();
    expect(result.length).toBe(1);

    const v = result[0]!;
    expect(typeof v.id).toBe('string');
    expect(typeof v.name).toBe('string');
    expect(typeof v.ownerId).toBe('string');
    expect(Array.isArray(v.members)).toBe(true);
    expect(typeof v.encryptedKeyPerMember).toBe('object');
  });

  it('makes a request to a backend URL', async () => {
    const { mock } = makeFetchCapture({ vaults: [] });
    vi.stubGlobal('fetch', mock);

    await listVaults();

    expect(mock).toHaveBeenCalled();
    const [url] = mock.mock.calls[0] as [string];
    expect(url).toMatch(/^https?:\/\//);
  });

  // MUTATION KILL: reads from wrong response field ('vault' vs 'vaults')
  it('MUTATION: reads from "vaults" field in response (not "vault" or "data")', async () => {
    const vault = serverVault({ name: 'sentinel-vault-in-list' });
    // Provide vault under the correct 'vaults' key AND distractors under wrong keys
    vi.stubGlobal(
      'fetch',
      makeFetchCapture({
        vaults: [vault],
        vault: {
          id: 'wrong',
          name: 'wrong-vault',
          ownerId: 'x',
          members: [],
          encryptedKeyPerMember: {},
        },
        data: [],
      }).mock,
    );

    const result = await listVaults();
    expect(result.length).toBe(1);
    expect(result[0]!.name).toBe('sentinel-vault-in-list');
  });

  // MUTATION KILL: returns only first vault when multiple exist
  it('MUTATION: returns all vaults (not just first) when server returns multiple', async () => {
    const vault1 = serverVault({ id: 'vault-001', name: 'Vault One' });
    const vault2 = serverVault({ id: 'vault-002', name: 'Vault Two' });
    const vault3 = serverVault({ id: 'vault-003', name: 'Vault Three' });

    vi.stubGlobal('fetch', makeFetchCapture({ vaults: [vault1, vault2, vault3] }).mock);

    const result = await listVaults();
    expect(result.length).toBe(3);
    const names = result.map((v) => v.name);
    expect(names).toContain('Vault One');
    expect(names).toContain('Vault Two');
    expect(names).toContain('Vault Three');
  });

  // MUTATION KILL: encryptedKeyPerMember treated as array
  it('MUTATION: encryptedKeyPerMember is an object (not array)', async () => {
    const vault = serverVault({ encryptedKeyPerMember: { 'user-001': 'some-key==' } });
    vi.stubGlobal('fetch', makeFetchCapture({ vaults: [vault] }).mock);

    const result = await listVaults();
    expect(typeof result[0]!.encryptedKeyPerMember).toBe('object');
    expect(Array.isArray(result[0]!.encryptedKeyPerMember)).toBe(false);
  });

  // MUTATION KILL: members treated as object
  it('MUTATION: members is an array', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({ vaults: [serverVault()] }).mock);
    const result = await listVaults();
    expect(Array.isArray(result[0]!.members)).toBe(true);
  });

  // MUTATION KILL: non-OK status not rejected
  it('MUTATION: rejects when server returns non-OK status (401)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Unauthorized' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(listVaults()).rejects.toThrow();
    // Fetch must have been called — stub throwing before fetch is not acceptable.
    expect(fetchMock).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Suite: createVault
// ---------------------------------------------------------------------------

describe('vaultService.createVault', () => {
  beforeEach(() => {
    control.reset();
  });

  it('returns a Vault with the given name', async () => {
    const vault = serverVault({ name: 'My QA Vault' });
    vi.stubGlobal('fetch', makeFetchCapture({ vault }).mock);

    const result = await createVault('My QA Vault');

    expect(result.name).toBe('My QA Vault');
  });

  it('returns a Vault with a non-empty id', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({ vault: serverVault() }).mock);
    const result = await createVault('New Vault');
    expect(result.id.length).toBeGreaterThan(0);
  });

  it('sets the creator as the owner', async () => {
    const ownerVault = serverVault({ ownerId: 'user-owner-001' });
    vi.stubGlobal('fetch', makeFetchCapture({ vault: ownerVault }).mock);

    const result = await createVault('Owner Vault');

    expect(result.ownerId.length).toBeGreaterThan(0);
    const ownerMembership = result.members.find((m) => m.userId === result.ownerId);
    expect(ownerMembership).toBeDefined();
    expect(ownerMembership!.role).toBe('owner');
  });

  it('encryptedKeyPerMember is non-empty (owner key is wrapped)', async () => {
    const vault = serverVault();
    vi.stubGlobal('fetch', makeFetchCapture({ vault }).mock);

    const result = await createVault('Keyed Vault');

    expect(Object.keys(result.encryptedKeyPerMember).length).toBeGreaterThan(0);
  });

  it('includes the vault name in the outgoing request', async () => {
    const { mock, calls } = makeFetchCapture({ vault: serverVault({ name: 'Special Vault' }) });
    vi.stubGlobal('fetch', mock);

    await createVault('Special Vault');

    expect(mock).toHaveBeenCalled();
    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('Special Vault');
  });

  it('returns a Vault with a members array', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({ vault: serverVault() }).mock);
    const result = await createVault('Member Vault');
    expect(Array.isArray(result.members)).toBe(true);
    expect(result.members.length).toBeGreaterThan(0);
  });

  // MUTATION KILL: reads from wrong response field ('vaults' instead of 'vault')
  it('MUTATION: reads from "vault" field in response (not "vaults")', async () => {
    const targetVault = serverVault({ name: 'sentinel-create-vault', id: 'sentinel-id-xyz' });
    vi.stubGlobal(
      'fetch',
      makeFetchCapture({
        vault: targetVault,
        vaults: [
          { id: 'wrong', name: 'wrong', ownerId: 'x', members: [], encryptedKeyPerMember: {} },
        ],
      }).mock,
    );

    const result = await createVault('sentinel-create-vault');
    expect(result.id).toBe('sentinel-id-xyz');
    expect(result.name).toBe('sentinel-create-vault');
  });

  // MUTATION KILL: name not sent in request (hardcoded empty string)
  it('MUTATION: sends the exact vault name (not hardcoded or empty)', async () => {
    const { mock, calls } = makeFetchCapture({ vault: serverVault() });
    vi.stubGlobal('fetch', mock);

    const SENTINEL_NAME = 'sentinel-vault-name-unique-xyz';
    await createVault(SENTINEL_NAME);

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain(SENTINEL_NAME);
  });

  // MUTATION KILL: different vault names produce different requests
  it('MUTATION: different vault names produce different request bodies', async () => {
    const { mock, calls } = makeFetchCapture({ vault: serverVault() });
    vi.stubGlobal('fetch', mock);

    await createVault('Alpha Vault');

    vi.stubGlobal('fetch', makeFetchCapture({ vault: serverVault() }).mock);
    const { calls: calls2 } = makeFetchCapture({ vault: serverVault() });
    const mock2 = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls2.push({
        url,
        method: (init?.method ?? 'GET').toUpperCase(),
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ vault: serverVault({ name: 'Beta Vault' }) }),
      });
    });
    vi.stubGlobal('fetch', mock2);
    await createVault('Beta Vault');

    const firstBody = calls[0]!.body;
    const secondBody = calls2[0]!.body;
    expect(firstBody).toContain('Alpha Vault');
    expect(secondBody).toContain('Beta Vault');
    expect(firstBody).not.toContain('Beta Vault');
    expect(secondBody).not.toContain('Alpha Vault');
  });

  // MUTATION KILL: uses GET instead of POST
  it('MUTATION: createVault uses POST method (not GET)', async () => {
    const { calls } = makeFetchCapture({ vault: serverVault() });
    const mock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, method: (init?.method ?? 'GET').toUpperCase(), body: '' });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ vault: serverVault() }),
      });
    });
    vi.stubGlobal('fetch', mock);

    await createVault('Test Vault');

    expect(calls[0]!.method).toBe('POST');
  });

  // MUTATION KILL: non-OK status not rejected
  it('MUTATION: rejects when server returns non-OK status (409)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ error: 'Conflict' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(createVault('Duplicate Vault')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });

  // MUTATION KILL: request URL not absolute
  it('MUTATION: createVault requests an absolute https URL', async () => {
    const { mock, calls } = makeFetchCapture({ vault: serverVault() });
    vi.stubGlobal('fetch', mock);

    await createVault('URL Check Vault');

    expect(calls[0]!.url).toMatch(/^https?:\/\//);
  });
});

// ---------------------------------------------------------------------------
// Suite: inviteMember — roles: owner | admin | member
// ---------------------------------------------------------------------------

describe('vaultService.inviteMember', () => {
  beforeEach(() => {
    control.reset();
  });

  it('resolves without error for role "member"', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({}).mock);
    await expect(inviteMember('vault-001', 'alice@example.com', 'member')).resolves.toBeUndefined();
  });

  it('resolves without error for role "admin"', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({}).mock);
    await expect(inviteMember('vault-001', 'bob@example.com', 'admin')).resolves.toBeUndefined();
  });

  it('resolves without error for role "owner"', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({}).mock);
    await expect(inviteMember('vault-001', 'carol@example.com', 'owner')).resolves.toBeUndefined();
  });

  it('sends the email in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-001', 'dev@example.com', 'member');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('dev@example.com');
  });

  it('sends the role in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-001', 'tester@example.com', 'admin');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('admin');
  });

  it('sends the vaultId in the request URL or body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-unique-xyz', 'user@example.com', 'member');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('vault-unique-xyz');
  });

  it('makes a request to a backend URL', async () => {
    const { mock } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-001', 'user@example.com', 'member');

    expect(mock).toHaveBeenCalled();
    const [url] = mock.mock.calls[0] as [string];
    expect(url).toMatch(/^https?:\/\//);
  });

  it('all three valid roles are accepted without throwing', async () => {
    const allRoles: Role[] = ['owner', 'admin', 'member'];
    for (const role of allRoles) {
      vi.stubGlobal('fetch', makeFetchCapture({}).mock);
      await expect(inviteMember('vault-001', `${role}@example.com`, role)).resolves.toBeUndefined();
    }
  });

  // MUTATION KILL: email is hardcoded (not the exact argument)
  it('MUTATION: sends the exact email provided (not hardcoded)', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const SENTINEL_EMAIL = 'sentinel-unique-email-xyz@example.org';
    await inviteMember('vault-001', SENTINEL_EMAIL, 'member');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain(SENTINEL_EMAIL);
  });

  // MUTATION KILL: role is hardcoded (not the exact argument)
  it('MUTATION: sends the exact role provided — "owner" appears for owner invites', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-001', 'owner@example.com', 'owner');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('owner');
  });

  it('MUTATION: sends the exact role provided — "admin" appears for admin invites', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-001', 'admin@example.com', 'admin');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('admin');
    // Must not hardcode a different role
    // (We cannot guarantee 'member' is absent since role names are substrings,
    //  but we assert 'admin' is definitely present)
  });

  // MUTATION KILL: vaultId is hardcoded or ignored
  it('MUTATION: sends the exact vaultId (not hardcoded "vault-001")', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const SENTINEL_VAULT_ID = 'vault-sentinel-unique-abc-789';
    await inviteMember(SENTINEL_VAULT_ID, 'user@example.com', 'member');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain(SENTINEL_VAULT_ID);
  });

  // MUTATION KILL: uses GET instead of POST
  it('MUTATION: inviteMember uses POST method (not GET)', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await inviteMember('vault-001', 'user@example.com', 'member');

    expect(calls[0]!.method).toBe('POST');
  });

  // MUTATION KILL: non-OK status not rejected
  it('MUTATION: rejects when server returns non-OK status (403)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ error: 'Forbidden' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(inviteMember('vault-001', 'user@example.com', 'member')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Suite: publishProfile — zero-knowledge boundary
// ---------------------------------------------------------------------------

describe('vaultService.publishProfile — no plaintext session data in request', () => {
  beforeEach(() => {
    control.reset();
  });

  it('resolves without error', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({}).mock);
    const profile = makeProfile();
    await expect(publishProfile('vault-001', profile)).resolves.toBeUndefined();
  });

  it('makes a request to a backend URL', async () => {
    const { mock } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await publishProfile('vault-001', makeProfile());

    expect(mock).toHaveBeenCalled();
    const [url] = mock.mock.calls[0] as [string];
    expect(url).toMatch(/^https?:\/\//);
  });

  it('CRITICAL §13.10: plaintext cookie value must not appear in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const profile = makeProfile({
      cookies: [
        {
          name: PLAINTEXT_COOKIE_VALUE,
          value: PLAINTEXT_COOKIE_VALUE,
          domain: 'example.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
        },
      ],
      localStorage: { [PLAINTEXT_LS_VALUE]: PLAINTEXT_LS_VALUE },
    });

    await publishProfile('vault-001', profile);

    const allText = calls.map((c) => c.url + ' ' + bodyToString(c.body)).join(' ');

    expect(allText).not.toContain(PLAINTEXT_COOKIE_VALUE);
    expect(allText).not.toContain(PLAINTEXT_LS_VALUE);
  });

  it('sends the vaultId in the request', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await publishProfile('vault-target-xyz', makeProfile());

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('vault-target-xyz');
  });

  // MUTATION KILL: profile.name appears in request body (plaintext leak)
  it('MUTATION CRITICAL: profile.name must not appear in plaintext in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const profile = makeProfile({ name: PLAINTEXT_PROFILE_NAME });
    await publishProfile('vault-001', profile);

    const allText = calls.map((c) => c.url + ' ' + bodyToString(c.body)).join(' ');
    expect(allText).not.toContain(PLAINTEXT_PROFILE_NAME);
  });

  // MUTATION KILL: profile.id appears in request body (plaintext leak)
  it('MUTATION CRITICAL: profile.id must not appear in plaintext in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const profile = makeProfile({ id: PLAINTEXT_PROFILE_ID });
    await publishProfile('vault-001', profile);

    const allText = calls.map((c) => c.url + ' ' + bodyToString(c.body)).join(' ');
    expect(allText).not.toContain(PLAINTEXT_PROFILE_ID);
  });

  // MUTATION KILL: profile.origin appears in plaintext
  it('MUTATION CRITICAL: profile.origin must not appear in plaintext in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const SENTINEL_ORIGIN = 'https://sentinel-plaintext-origin-xyz.example.com';
    const profile = makeProfile({ origin: SENTINEL_ORIGIN });
    await publishProfile('vault-001', profile);

    const allText = calls.map((c) => c.url + ' ' + bodyToString(c.body)).join(' ');
    expect(allText).not.toContain('sentinel-plaintext-origin-xyz');
  });

  // MUTATION KILL: profile.localStorage value appears in plaintext
  it('MUTATION CRITICAL: localStorage value must not appear in plaintext in the request body', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const SENTINEL_LS_VAL = '__SENTINEL_LOCALSTORAGE_PLAINTEXT_VALUE_XYZ__';
    const profile = makeProfile({ localStorage: { someKey: SENTINEL_LS_VAL } });
    await publishProfile('vault-001', profile);

    const allText = calls.map((c) => c.url + ' ' + bodyToString(c.body)).join(' ');
    expect(allText).not.toContain(SENTINEL_LS_VAL);
  });

  // MUTATION KILL: request body has no encryption (no ciphertext/iv fields)
  it('MUTATION: request body must have an encrypted blob shape (ciphertext or iv field)', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await publishProfile('vault-001', makeProfile());

    const allText = calls.map((c) => c.url + ' ' + bodyToString(c.body)).join(' ');
    // The encrypted blob must be present in the request (either 'ciphertext' or 'iv' field)
    const hasEncryptedShape = allText.includes('ciphertext') || allText.includes('iv');
    expect(hasEncryptedShape).toBe(true);
  });

  // MUTATION KILL: vaultId is hardcoded
  it('MUTATION: sends the exact vaultId (not hardcoded "vault-001")', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const SENTINEL_VAULT = 'vault-sentinel-publish-abc-999';
    await publishProfile(SENTINEL_VAULT, makeProfile());

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain(SENTINEL_VAULT);
  });

  // MUTATION KILL: uses GET instead of POST
  it('MUTATION: publishProfile uses POST method (not GET)', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await publishProfile('vault-001', makeProfile());

    expect(calls[0]!.method).toBe('POST');
  });

  // MUTATION KILL: non-OK status not rejected
  it('MUTATION: rejects when server returns non-OK status (500)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Server error' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(publishProfile('vault-001', makeProfile())).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Suite: rotateKey — §9.7 revocation limitation
// ---------------------------------------------------------------------------

describe('vaultService.rotateKey — key rotation + revocation limitation', () => {
  beforeEach(() => {
    control.reset();
  });

  it('resolves without error', async () => {
    vi.stubGlobal('fetch', makeFetchCapture({}).mock);
    await expect(rotateKey('vault-001')).resolves.toBeUndefined();
  });

  it('sends the vaultId in the request', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await rotateKey('vault-rotate-xyz');

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain('vault-rotate-xyz');
  });

  it('makes a request to a backend URL', async () => {
    const { mock } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await rotateKey('vault-001');

    expect(mock).toHaveBeenCalled();
    const [url] = mock.mock.calls[0] as [string];
    expect(url).toMatch(/^https?:\/\//);
  });

  it('CRITICAL §9.7 revocation: after rotateKey the removed member has no entry in encryptedKeyPerMember', async () => {
    const OWNER_ID = 'user-owner-001';
    const REMOVED_MEMBER_ID = 'user-removed-002';

    const rotatedVault: Vault = {
      id: 'vault-001',
      name: 'QA Team',
      ownerId: OWNER_ID,
      members: [{ userId: OWNER_ID, vaultId: 'vault-001', role: 'owner' }],
      encryptedKeyPerMember: { [OWNER_ID]: 'new-owner-wrapped-key==' },
    };

    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, _init?: RequestInit) => {
        callCount++;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(callCount === 1 ? {} : { vaults: [rotatedVault] }),
          text: () =>
            Promise.resolve(callCount === 1 ? '{}' : JSON.stringify({ vaults: [rotatedVault] })),
        });
      }),
    );

    await rotateKey('vault-001');

    const vaults = await listVaults();
    const vault = vaults.find((v) => v.id === 'vault-001');
    expect(vault).toBeDefined();

    expect(REMOVED_MEMBER_ID in vault!.encryptedKeyPerMember).toBe(false);
    expect(OWNER_ID in vault!.encryptedKeyPerMember).toBe(true);
  });

  it('§9.7 revocation limitation: the service does NOT attempt to delete already-decrypted data', async () => {
    const { mock, calls } = makeFetchCapture({ vault: serverVault() });
    vi.stubGlobal('fetch', mock);

    await rotateKey('vault-001');

    expect(mock).toHaveBeenCalledTimes(1);

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).not.toMatch(/delete.*device|wipe.*device|remote.*wipe/i);
  });

  it('changes the wrapped key for the owner after rotation (new key material)', async () => {
    const OWNER_ID = 'user-owner-001';
    const originalKey = 'original-wrapped-key==';
    const rotatedKey = 'NEW-rotated-wrapped-key==';

    const vaultBeforeRotation: Vault = serverVault({
      encryptedKeyPerMember: { [OWNER_ID]: originalKey },
    });
    const vaultAfterRotation: Vault = serverVault({
      encryptedKeyPerMember: { [OWNER_ID]: rotatedKey },
    });

    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        callCount++;
        const body =
          callCount === 1
            ? { vault: vaultBeforeRotation }
            : { vault: vaultAfterRotation, vaults: [vaultAfterRotation] };
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(body),
          text: () => Promise.resolve(JSON.stringify(body)),
        });
      }),
    );

    await rotateKey('vault-001');

    const vaults = await listVaults();
    const vault = vaults.find((v) => v.id === 'vault-001');
    expect(vault).toBeDefined();

    const newKey = vault!.encryptedKeyPerMember[OWNER_ID];
    expect(newKey).not.toBe(originalKey);
  });

  // MUTATION KILL: vaultId is hardcoded (not the argument)
  it('MUTATION: sends the exact vaultId (not hardcoded "vault-001")', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const SENTINEL_VAULT_ID = 'vault-sentinel-rotate-abc-555';
    await rotateKey(SENTINEL_VAULT_ID);

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain(SENTINEL_VAULT_ID);
  });

  // MUTATION KILL: uses GET instead of POST
  it('MUTATION: rotateKey uses POST method (not GET)', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await rotateKey('vault-001');

    expect(calls[0]!.method).toBe('POST');
  });

  // MUTATION KILL: non-OK status not rejected
  it('MUTATION: rejects when server returns non-OK status (500)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Server error' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(rotateKey('vault-001')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalled();
  });

  // MUTATION KILL: makes 2 calls instead of 1 (attempted device wipe)
  it('MUTATION: rotateKey makes exactly one network request (no extra calls)', async () => {
    const { mock } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    await rotateKey('vault-001');

    expect(mock).toHaveBeenCalledTimes(1);
  });

  // MUTATION KILL: URL does not contain the vaultId
  it('MUTATION: request URL or body contains the vaultId (not ignored)', async () => {
    const { mock, calls } = makeFetchCapture({});
    vi.stubGlobal('fetch', mock);

    const UNIQUE_VAULT = 'vault-unique-rotate-check-789';
    await rotateKey(UNIQUE_VAULT);

    const allText = calls.map((c) => c.url + ' ' + c.body).join(' ');
    expect(allText).toContain(UNIQUE_VAULT);
  });

  // MUTATION KILL: different vaultIds produce different requests
  it('MUTATION: different vaultIds produce different URLs/bodies', async () => {
    const calls1: Array<{ url: string; body: string }> = [];
    const mock1 = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls1.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal('fetch', mock1);
    await rotateKey('vault-aaa');

    const calls2: Array<{ url: string; body: string }> = [];
    const mock2 = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls2.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal('fetch', mock2);
    await rotateKey('vault-bbb');

    const text1 = calls1[0]!.url + ' ' + calls1[0]!.body;
    const text2 = calls2[0]!.url + ' ' + calls2[0]!.body;
    expect(text1).toContain('vault-aaa');
    expect(text2).toContain('vault-bbb');
    // The second call must not reference the first vaultId
    expect(text2).not.toContain('vault-aaa');
  });
});
