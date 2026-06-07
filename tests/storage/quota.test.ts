/**
 * Storage quota behaviour (PRD §13.4, CONTRACTS §11). estimateSizeBytes and
 * quotaStatus are pure (green now); saveProfile's over-cap rejection is a real
 * guard (green now); under-cap saveProfile remains red until persistence lands.
 */

import { describe, it, expect } from 'vitest';
import {
  estimateSizeBytes,
  quotaStatus,
  saveProfile,
  getProfile,
  PROFILE_WARN_BYTES,
  PROFILE_MAX_BYTES,
} from '@/services/storage/profileRepository';
import { UserFacingError } from '@/lib/result';
import { makeProfile } from '../harness/factories';

function profileOfBytes(targetLocalStorageBytes: number) {
  // One big localStorage value pushes the serialized size over a threshold.
  return makeProfile({ localStorage: { blob: 'x'.repeat(targetLocalStorageBytes) } });
}

describe('estimateSizeBytes (PRD §13.4)', () => {
  it('returns the UTF-8 byte length of the serialized profile', () => {
    const p = makeProfile();
    expect(estimateSizeBytes(p)).toBe(new TextEncoder().encode(JSON.stringify(p)).length);
  });

  it('is positive and finite', () => {
    const n = estimateSizeBytes(makeProfile());
    expect(n).toBeGreaterThan(0);
    expect(Number.isFinite(n)).toBe(true);
  });

  it('grows with payload size', () => {
    const small = estimateSizeBytes(profileOfBytes(10));
    const large = estimateSizeBytes(profileOfBytes(10_000));
    expect(large).toBeGreaterThan(small + 9_000);
  });

  it('counts multi-byte unicode as more than one byte', () => {
    const ascii = estimateSizeBytes(makeProfile({ localStorage: { k: 'aaaa' } }));
    const unicode = estimateSizeBytes(makeProfile({ localStorage: { k: '€€€€' } }));
    expect(unicode).toBeGreaterThan(ascii);
  });
});

describe('quotaStatus thresholds (PRD §13.4)', () => {
  it('ok for a small profile', () => {
    expect(quotaStatus(makeProfile())).toBe('ok');
  });

  it('warn just over the warn threshold', () => {
    const p = profileOfBytes(PROFILE_WARN_BYTES + 1000);
    expect(estimateSizeBytes(p)).toBeGreaterThan(PROFILE_WARN_BYTES);
    expect(estimateSizeBytes(p)).toBeLessThan(PROFILE_MAX_BYTES);
    expect(quotaStatus(p)).toBe('warn');
  });

  it('over just over the max threshold', () => {
    const p = profileOfBytes(PROFILE_MAX_BYTES + 1000);
    expect(estimateSizeBytes(p)).toBeGreaterThan(PROFILE_MAX_BYTES);
    expect(quotaStatus(p)).toBe('over');
  });

  it('thresholds are ordered warn < max', () => {
    expect(PROFILE_WARN_BYTES).toBeLessThan(PROFILE_MAX_BYTES);
  });
});

describe('saveProfile quota gate (PRD §13.4)', () => {
  it('refuses to save an over-cap profile with a UserFacingError', async () => {
    await expect(saveProfile(profileOfBytes(PROFILE_MAX_BYTES + 1000))).rejects.toBeInstanceOf(
      UserFacingError,
    );
  });

  it('saves a warn-level profile successfully (warn surfaces a UI warning but never blocks the save)', async () => {
    // CONTRACTS §11 / PRD §13.4: only 'over' is refused; 'warn' saves normally.
    const warnProfile = profileOfBytes(PROFILE_WARN_BYTES + 1000);
    await expect(saveProfile(warnProfile)).resolves.toBeUndefined();
    // And it round-trips out of storage (it really was persisted).
    const loaded = await getProfile(warnProfile.id);
    expect(loaded?.id).toBe(warnProfile.id);
  });
});
