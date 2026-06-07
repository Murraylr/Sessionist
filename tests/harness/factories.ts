/**
 * Test data factories. Centralized so every test builds domain objects the same
 * way and so a model change surfaces in one place.
 */

import type { CookieRecord, Profile, Snapshot, Entitlement, StoreResult } from '@/types/models';

let seq = 0;
const id = (p: string) => `${p}-${++seq}`;

export function makeCookie(over: Partial<CookieRecord> = {}): CookieRecord {
  return {
    name: 'session',
    value: 'abc123',
    domain: 'example.com',
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    expirationDate: 4102444800, // 2100-01-01
    hostOnly: false,
    session: false,
    storeId: '0',
    ...over,
  };
}

export function makeProfile(over: Partial<Profile> = {}): Profile {
  return {
    id: id('profile'),
    name: 'admin / staging',
    environment: 'staging',
    tags: ['admin'],
    origin: 'https://example.com',
    domainScope: ['https://example.com'],
    cookies: [makeCookie()],
    localStorage: { token: 'lsval' },
    sessionStorage: {},
    sizeBytes: 128,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

export function makeSnapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    id: id('snapshot'),
    origin: 'https://example.com',
    domainScope: ['https://example.com'],
    cookies: [makeCookie()],
    localStorage: {},
    sessionStorage: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    reason: 'pre-switch',
    ...over,
  };
}

export function makeEntitlement(over: Partial<Entitlement> = {}): Entitlement {
  return { subjectId: 'local', tier: 'free', ...over };
}

export function makeStoreResult(over: Partial<StoreResult> = {}): StoreResult {
  return { store: 'cookies', status: 'applied', ...over };
}
