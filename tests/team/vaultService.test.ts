/**
 * Tests for src/services/team/vaultService.ts (PRD §9.7 / §13.10, CONTRACTS §9.7).
 *
 * Vault contracts:
 *  - listVaults() → Vault[] (the current user's vaults)
 *  - createVault(name) → Vault { id, name, ownerId, members, encryptedKeyPerMember }
 *    - creator automatically becomes the owner
 *    - encryptedKeyPerMember is non-empty (owner's own wrapped key is present)
 *  - inviteMember(vaultId, email, role) → void
 *    - valid roles: 'owner' | 'admin' | 'member'
 *    - the invited user appears in vault.members after invite
 *    - server-side: triggers email + adds pending membership
 *  - publishProfile(vaultId, profile) → void
 *    - profile must be encrypted (EncryptedBlob) before transmission
 *    - plaintext profile fields must not reach the network
 *  - rotateKey(vaultId) → void
 *    - generates a new team key for the vault
 *    - encryptedKeyPerMember is updated with the new key wrapped for each CURRENT member
 *    - a revoked/removed member's userId is absent from encryptedKeyPerMember after rotation
 *
 * §9.7 Revocation limitation (explicitly testable):
 *  "Revocation prevents future access to newly rotated/shared material; it cannot
 *  claw back session data already decrypted, exported, or copied."
 *  Testable assertion: after rotateKey(), encryptedKeyPerMember no longer contains
 *  an entry for the removed member → they cannot decrypt FUTURE material.
 *  We do NOT assert that previously-decrypted data is gone (untestable by design).
 *
 * These tests must FAIL with NotImplementedError against the current stubs and
 * PASS only against a correct implementation. Never assert NotImplementedError.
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
import type { Vault, Role, Profile } from '@/types/models';
import { makeProfile } from '../harness/factories';

// ---------------------------------------------------------------------------
// fetch stub helpers
// ---------------------------------------------------------------------------

/** Build a makeFetchMock that tracks calls. */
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

/** Minimal server vault shape returned by the API. */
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
    // The owner must appear in members with role 'owner'.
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

    // The outgoing request body must not contain the raw plaintext sentinels.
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
    /**
     * Scenario: vault has owner + member. Member is removed. rotateKey() is
     * called. The server updates encryptedKeyPerMember to exclude the removed
     * member. The service must persist/return the updated vault state where
     * the ex-member's userId is absent from encryptedKeyPerMember.
     *
     * This encodes the §9.7 guarantee: "revocation … prevent[s] future
     * decryption of newly shared or rotated material." The new key is only
     * wrapped for current members.
     *
     * We cannot test that already-decrypted data is clawed back (by design
     * that is impossible — §9.7 is explicit). We test what IS testable:
     * that the rotated vault's encryptedKeyPerMember excludes the ex-member.
     */
    const OWNER_ID = 'user-owner-001';
    const REMOVED_MEMBER_ID = 'user-removed-002';

    // Server response after rotation: encryptedKeyPerMember only has the owner.
    const rotatedVault: Vault = {
      id: 'vault-001',
      name: 'QA Team',
      ownerId: OWNER_ID,
      members: [{ userId: OWNER_ID, vaultId: 'vault-001', role: 'owner' }],
      // The removed member's entry is NOT present — this is the key invariant.
      encryptedKeyPerMember: {
        [OWNER_ID]: 'new-owner-wrapped-key==',
      },
    };

    // First call: rotateKey sends the request.
    // Second call (if listVaults is used to verify): returns updated vault.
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

    // Perform the rotation.
    await rotateKey('vault-001');

    // Verify the vault state via listVaults (server now reflects the rotation).
    const vaults = await listVaults();
    const vault = vaults.find((v) => v.id === 'vault-001');
    expect(vault).toBeDefined();

    // The ex-member MUST NOT have a key entry — they cannot decrypt future material.
    expect(REMOVED_MEMBER_ID in vault!.encryptedKeyPerMember).toBe(false);

    // The owner MUST still have a key entry — they retain access.
    expect(OWNER_ID in vault!.encryptedKeyPerMember).toBe(true);
  });

  it('§9.7 revocation limitation: the service does NOT attempt to delete already-decrypted data', async () => {
    /**
     * This test documents the explicit limitation: rotateKey changes future
     * access. It CANNOT and DOES NOT attempt to delete data that was already
     * decrypted on the ex-member's device. This is a design property, not a bug.
     *
     * Testable form: rotateKey() must NOT call any "delete local data" endpoint
     * or interact with the removed member's device. We verify it makes exactly
     * the rotation request and nothing else that would imply remote wipe.
     */
    const { mock, calls } = makeFetchCapture({ vault: serverVault() });
    vi.stubGlobal('fetch', mock);

    await rotateKey('vault-001');

    // rotateKey should make exactly 1 call (the rotation request itself).
    // Multiple calls might indicate an attempt to "delete" something remotely,
    // which is impossible (and architecturally wrong per §9.7).
    expect(mock).toHaveBeenCalledTimes(1);

    // No call should reference "delete", "wipe", "revoke-device", etc. —
    // remote wipe is out-of-scope per §9.7.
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

    // Rotation: new key must differ from old key.
    await rotateKey('vault-001');

    const vaults = await listVaults();
    const vault = vaults.find((v) => v.id === 'vault-001');
    expect(vault).toBeDefined();

    const newKey = vault!.encryptedKeyPerMember[OWNER_ID];
    // The rotated key must differ from the original (new key material was generated).
    expect(newKey).not.toBe(originalKey);
  });
});
