/**
 * Tests for profileService: listProfiles, saveCapturedProfile, deleteProfile,
 * updateProfileMeta, shouldPromptUpsell.
 * PRD §9.2, §11.1, CONTRACTS §3, §11.
 *
 * Golden rule: never assert NotImplementedError is thrown.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import {
  listProfiles,
  saveCapturedProfile,
  deleteProfile,
  updateProfileMeta,
  shouldPromptUpsell,
} from '@/services/profiles/profileService';
import { patchSettings } from '@/services/storage/settingsRepository';
import { makeProfile, makeCookie } from '../harness/factories';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function baseProfile(name: string, origin = 'https://example.com') {
  return makeProfile({ name, origin, domainScope: [origin] });
}

// ---------------------------------------------------------------------------
// listProfiles
// ---------------------------------------------------------------------------

describe('listProfiles', () => {
  it('returns an empty array when no profiles have been saved', async () => {
    const profiles = await listProfiles();
    expect(Array.isArray(profiles)).toBe(true);
    expect(profiles).toHaveLength(0);
  });

  it('returns all saved profiles after saving one', async () => {
    const p = baseProfile('admin');
    await saveCapturedProfile(p);
    const profiles = await listProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0].id).toBe(p.id);
  });

  it('returns all saved profiles (multiple)', async () => {
    const p1 = baseProfile('admin');
    const p2 = baseProfile('user');
    await saveCapturedProfile(p1);
    await saveCapturedProfile(p2);
    const profiles = await listProfiles();
    expect(profiles).toHaveLength(2);
    const ids = profiles.map((p) => p.id);
    expect(ids).toContain(p1.id);
    expect(ids).toContain(p2.id);
  });

  it('profiles list does not contain deleted profiles', async () => {
    const p1 = baseProfile('to-delete');
    const p2 = baseProfile('to-keep');
    await saveCapturedProfile(p1);
    await saveCapturedProfile(p2);
    await deleteProfile(p1.id);
    const profiles = await listProfiles();
    const ids = profiles.map((p) => p.id);
    expect(ids).not.toContain(p1.id);
    expect(ids).toContain(p2.id);
  });
});

// ---------------------------------------------------------------------------
// saveCapturedProfile
// ---------------------------------------------------------------------------

describe('saveCapturedProfile', () => {
  it('returns the saved profile', async () => {
    const p = baseProfile('saved');
    const returned = await saveCapturedProfile(p);
    expect(returned).toHaveProperty('id', p.id);
    expect(returned).toHaveProperty('name', 'saved');
  });

  it('the returned profile has sizeBytes > 0', async () => {
    const p = makeProfile({
      name: 'sz-test',
      cookies: [makeCookie()],
      localStorage: { tok: 'abc' },
    });
    const returned = await saveCapturedProfile(p);
    expect(returned.sizeBytes).toBeGreaterThan(0);
  });

  it('persists the profile so it appears in listProfiles', async () => {
    const p = baseProfile('persist-check');
    await saveCapturedProfile(p);
    const profiles = await listProfiles();
    expect(profiles.some((x) => x.id === p.id)).toBe(true);
  });

  it('saves cookie data without data loss', async () => {
    const cookie = makeCookie({ name: 'auth', value: 'secret123', domain: 'example.com' });
    const p = makeProfile({ cookies: [cookie] });
    await saveCapturedProfile(p);
    const profiles = await listProfiles();
    const saved = profiles.find((x) => x.id === p.id)!;
    expect(saved.cookies[0].name).toBe('auth');
    expect(saved.cookies[0].value).toBe('secret123');
  });

  it('saves localStorage data without data loss', async () => {
    const p = makeProfile({ localStorage: { tok: 'ls_value', lang: 'en' } });
    await saveCapturedProfile(p);
    const profiles = await listProfiles();
    const saved = profiles.find((x) => x.id === p.id)!;
    expect(saved.localStorage['tok']).toBe('ls_value');
    expect(saved.localStorage['lang']).toBe('en');
  });

  it('saving the same id twice updates the stored profile (no duplicate)', async () => {
    const p = baseProfile('update-on-save');
    await saveCapturedProfile(p);
    const updated = { ...p, name: 'updated-name' };
    await saveCapturedProfile(updated);
    const profiles = await listProfiles();
    const matches = profiles.filter((x) => x.id === p.id);
    expect(matches).toHaveLength(1);
    expect(matches[0].name).toBe('updated-name');
  });
});

// ---------------------------------------------------------------------------
// deleteProfile
// ---------------------------------------------------------------------------

describe('deleteProfile', () => {
  it('removes the profile from storage', async () => {
    const p = baseProfile('to-delete');
    await saveCapturedProfile(p);
    await deleteProfile(p.id);
    const profiles = await listProfiles();
    expect(profiles.some((x) => x.id === p.id)).toBe(false);
  });

  it('does not remove other profiles', async () => {
    const p1 = baseProfile('del-me');
    const p2 = baseProfile('keep-me');
    await saveCapturedProfile(p1);
    await saveCapturedProfile(p2);
    await deleteProfile(p1.id);
    const profiles = await listProfiles();
    expect(profiles.some((x) => x.id === p2.id)).toBe(true);
  });

  it('deleting a non-existent id does not throw', async () => {
    await expect(deleteProfile('ghost-id')).resolves.not.toThrow();
  });

  it('profile count drops by 1 after delete', async () => {
    const p1 = baseProfile('a');
    const p2 = baseProfile('b');
    await saveCapturedProfile(p1);
    await saveCapturedProfile(p2);
    await deleteProfile(p1.id);
    const profiles = await listProfiles();
    expect(profiles).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// updateProfileMeta
// ---------------------------------------------------------------------------

describe('updateProfileMeta', () => {
  it('updates the name field', async () => {
    const p = baseProfile('old-name');
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { name: 'new-name' });
    expect(updated.name).toBe('new-name');
  });

  it('updates the environment field', async () => {
    const p = baseProfile('env-test');
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { environment: 'prod' });
    expect(updated.environment).toBe('prod');
  });

  it('updates the tags field', async () => {
    const p = baseProfile('tags-test');
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { tags: ['admin', 'qa'] });
    expect(updated.tags).toEqual(['admin', 'qa']);
  });

  it('partial update: only specified fields change', async () => {
    const p = makeProfile({ name: 'partial', environment: 'dev', tags: ['tag1'] });
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { name: 'updated-name' });
    // Other fields must be unchanged.
    expect(updated.environment).toBe('dev');
    expect(updated.tags).toEqual(['tag1']);
  });

  it('update is reflected in listProfiles', async () => {
    const p = baseProfile('list-update');
    await saveCapturedProfile(p);
    await updateProfileMeta(p.id, { name: 'reflected' });
    const profiles = await listProfiles();
    const found = profiles.find((x) => x.id === p.id)!;
    expect(found.name).toBe('reflected');
  });

  it('rejects for a non-existent profile id', async () => {
    await expect(updateProfileMeta('ghost-id', { name: 'irrelevant' })).rejects.toThrow();
  });

  it('non-meta fields (cookies, localStorage) are not modified by updateProfileMeta', async () => {
    const p = makeProfile({ localStorage: { tok: 'secret' } });
    await saveCapturedProfile(p);
    await updateProfileMeta(p.id, { name: 'meta-only' });
    const profiles = await listProfiles();
    const saved = profiles.find((x) => x.id === p.id)!;
    expect(saved.localStorage['tok']).toBe('secret');
  });
});

// ---------------------------------------------------------------------------
// shouldPromptUpsell — PRD §9.2 / CONTRACTS §11
// ---------------------------------------------------------------------------

describe('shouldPromptUpsell (CONTRACTS §11 / PRD §9.2)', () => {
  it('returns false when no profiles have been saved (below free limit)', async () => {
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(false);
  });

  it('returns false after saving 1 profile (below free limit of 3)', async () => {
    await saveCapturedProfile(baseProfile('p1'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(false);
  });

  it('returns false after saving 2 profiles (below free limit of 3)', async () => {
    await saveCapturedProfile(baseProfile('p1'));
    await saveCapturedProfile(baseProfile('p2'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(false);
  });

  it('returns true at the free milestone (3rd profile — default freeProfileLimit=3)', async () => {
    await saveCapturedProfile(baseProfile('p1'));
    await saveCapturedProfile(baseProfile('p2'));
    await saveCapturedProfile(baseProfile('p3'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(true);
  });

  it('returns true when more than 3 profiles are saved', async () => {
    await saveCapturedProfile(baseProfile('p1'));
    await saveCapturedProfile(baseProfile('p2'));
    await saveCapturedProfile(baseProfile('p3'));
    await saveCapturedProfile(baseProfile('p4'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(true);
  });

  it('returns false again if profiles drop below the limit after deletion', async () => {
    const p1 = baseProfile('p1');
    const p2 = baseProfile('p2');
    const p3 = baseProfile('p3');
    await saveCapturedProfile(p1);
    await saveCapturedProfile(p2);
    await saveCapturedProfile(p3);
    // Deleting one should bring count back below the milestone.
    await deleteProfile(p3.id);
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(false);
  });

  it('switching (switchToProfile) is never gated — always callable regardless of upsell', async () => {
    // This test documents the contract: switchToProfile must not throw a
    // "free limit exceeded" error. The upsell is a soft prompt, not a hard gate.
    // (Full wiring tested in switchEngine.test.ts; here we assert shouldPromptUpsell
    // returns a boolean and not an Error, confirming the function contract is clear.)
    await saveCapturedProfile(baseProfile('p1'));
    await saveCapturedProfile(baseProfile('p2'));
    await saveCapturedProfile(baseProfile('p3'));
    const prompt = await shouldPromptUpsell();
    // Prompt is a boolean signal — not an Error, not a thrown exception.
    expect(typeof prompt).toBe('boolean');
  });

  it('respects a non-default freeProfileLimit=2: true at 2 profiles', async () => {
    /**
     * CONTRACTS §11: shouldPromptUpsell reads settings.freeProfileLimit (tunable).
     * Patching to 2 means: true when count >= 2, false when count < 2.
     */
    await patchSettings({ freeProfileLimit: 2 });
    await saveCapturedProfile(baseProfile('p1'));
    await saveCapturedProfile(baseProfile('p2'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(true);
  });

  it('respects a non-default freeProfileLimit=2: false at 1 profile (below limit)', async () => {
    await patchSettings({ freeProfileLimit: 2 });
    await saveCapturedProfile(baseProfile('p1'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(false);
  });

  it('respects freeProfileLimit=1: true at 1 profile', async () => {
    await patchSettings({ freeProfileLimit: 1 });
    await saveCapturedProfile(baseProfile('p1'));
    const prompt = await shouldPromptUpsell();
    expect(prompt).toBe(true);
  });

  it('returns boolean (not undefined/null/Error)', async () => {
    const prompt = await shouldPromptUpsell();
    expect(typeof prompt).toBe('boolean');
  });
});

// ---------------------------------------------------------------------------
// MUTATION SWEEP: saveCapturedProfile + listProfiles + updateProfileMeta
// ---------------------------------------------------------------------------

describe('saveCapturedProfile — mutation sweep', () => {
  it('returned profile id matches the saved profile id', async () => {
    const p = baseProfile('id-match');
    const returned = await saveCapturedProfile(p);
    expect(returned.id).toBe(p.id);
  });

  it('returned profile name matches the saved name', async () => {
    const p = makeProfile({ name: 'precise-name' });
    const returned = await saveCapturedProfile(p);
    expect(returned.name).toBe('precise-name');
  });

  it('sizeBytes is positive (reflects actual content size)', async () => {
    const p = makeProfile({ localStorage: { large: 'x'.repeat(500) } });
    const returned = await saveCapturedProfile(p);
    expect(returned.sizeBytes).toBeGreaterThan(0);
  });

  it('larger profile has larger sizeBytes than smaller profile', async () => {
    const small = makeProfile({ cookies: [], localStorage: {} });
    const large = makeProfile({
      cookies: Array.from({ length: 10 }, (_, i) => makeCookie({ name: `c${i}` })),
      localStorage: { key: 'x'.repeat(200) },
    });
    const savedSmall = await saveCapturedProfile(small);
    const savedLarge = await saveCapturedProfile(large);
    expect(savedLarge.sizeBytes).toBeGreaterThan(savedSmall.sizeBytes);
  });

  it('listProfiles reflects saved profiles in isolation', async () => {
    expect(await listProfiles()).toHaveLength(0);
    await saveCapturedProfile(baseProfile('only'));
    const profiles = await listProfiles();
    expect(profiles).toHaveLength(1);
  });

  it('all fields (domainScope, origin, tags, environment) round-trip through save+list', async () => {
    const p = makeProfile({
      origin: 'https://roundtrip.com',
      domainScope: ['https://roundtrip.com', 'https://other.com'],
      environment: 'staging',
      tags: ['admin', 'qa'],
    });
    await saveCapturedProfile(p);
    const profiles = await listProfiles();
    const saved = profiles.find((x) => x.id === p.id)!;
    expect(saved.origin).toBe('https://roundtrip.com');
    expect(saved.domainScope).toContain('https://roundtrip.com');
    expect(saved.environment).toBe('staging');
    expect(saved.tags).toContain('admin');
  });
});

describe('deleteProfile — mutation sweep', () => {
  it('delete is idempotent: deleting the same id twice does not throw', async () => {
    const p = baseProfile('idem');
    await saveCapturedProfile(p);
    await deleteProfile(p.id);
    await expect(deleteProfile(p.id)).resolves.not.toThrow();
  });

  it('list is empty after deleting the only profile', async () => {
    const p = baseProfile('last');
    await saveCapturedProfile(p);
    await deleteProfile(p.id);
    expect(await listProfiles()).toHaveLength(0);
  });
});

describe('updateProfileMeta — mutation sweep', () => {
  it('updatedAt is updated to a more recent timestamp after meta update', async () => {
    const p = makeProfile({ updatedAt: '2020-01-01T00:00:00.000Z' });
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { name: 'new' });
    expect(new Date(updated.updatedAt).getTime()).toBeGreaterThan(
      new Date('2020-01-01T00:00:00.000Z').getTime(),
    );
  });

  it('projectId can be updated', async () => {
    const p = baseProfile('project-test');
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { projectId: 'proj-123' });
    expect(updated.projectId).toBe('proj-123');
  });

  it('id is unchanged after meta update', async () => {
    const p = baseProfile('id-unchanged');
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { name: 'new-name' });
    expect(updated.id).toBe(p.id);
  });

  it('origin is unchanged after meta update', async () => {
    const p = makeProfile({ origin: 'https://should-not-change.com' });
    await saveCapturedProfile(p);
    const updated = await updateProfileMeta(p.id, { name: 'new-name' });
    expect(updated.origin).toBe('https://should-not-change.com');
  });
});
