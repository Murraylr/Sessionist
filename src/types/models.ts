/**
 * Core domain model for Sessionist.
 *
 * Mirrors PRD §13.11 with the supporting types the skeleton needs. Nothing here
 * has behaviour — these are the shapes every feature is wired against.
 */

export type Environment = 'dev' | 'staging' | 'prod' | 'other';

export type Tier = 'free' | 'pro' | 'team';

export type SameSite = 'no_restriction' | 'lax' | 'strict' | 'unspecified';

/** A single cookie, modelled on chrome.cookies.Cookie + Playwright's shape. */
export interface CookieRecord {
  name: string;
  value: string;
  domain: string;
  path: string;
  /** Unix seconds. Undefined => session cookie. */
  expirationDate?: number;
  secure: boolean;
  httpOnly: boolean;
  sameSite: SameSite;
  hostOnly?: boolean;
  session?: boolean;
  storeId?: string;
  /** CHIPS partition key, where the browser exposes it (PRD §9.1). */
  partitionKey?: string;
  /** User-locked cookies are protected from Sessionist delete operations. */
  locked?: boolean;
}

/** Stores Sessionist knows about but cannot capture, surfaced honestly in UI. */
export interface UnsupportedStoreNotice {
  store: 'indexedDB' | 'cacheStorage' | 'serviceWorker' | 'memory' | 'other';
  reason: string;
}

export interface Profile {
  id: string;
  name: string;
  projectId?: string;
  environment?: Environment;
  tags: string[];
  /** The origin the profile was captured from. */
  origin: string;
  /** All origins/domains this profile's auth spans (PRD §13.6 multi-domain). */
  domainScope: string[];
  cookies: CookieRecord[];
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  unsupportedStores?: UnsupportedStoreNotice[];
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

/** Pre-switch safety snapshot (PRD §9.2 / §8 principle 5). */
export interface Snapshot {
  id: string;
  /** The origin/active site this snapshot was taken for. */
  origin: string;
  /** The profile being switched away from, if the snapshot is tied to one. */
  fromProfileId?: string;
  domainScope: string[];
  cookies: CookieRecord[];
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  /** Which stores the accompanying switch cleared — makes restore precise. */
  clearedStores?: StoreKind[];
  createdAt: string;
  /** Why the snapshot was taken — e.g. 'pre-switch', 'pre-clear'. */
  reason: string;
}

export interface Project {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// Team (P2) — shapes only; no backend wired in MVP.
// ---------------------------------------------------------------------------

export type Role = 'owner' | 'admin' | 'member';

export interface Membership {
  userId: string;
  vaultId: string;
  role: Role;
}

export interface Vault {
  id: string;
  name: string;
  ownerId: string;
  members: Membership[];
  /** Team key wrapped per member (zero-knowledge sync, PRD §13.10). */
  encryptedKeyPerMember: Record<string, string>;
}

export interface Entitlement {
  subjectId: string;
  tier: Tier;
  seats?: number;
  validUntil?: string;
}

// ---------------------------------------------------------------------------
// Per-store operation results — switching must report success/failure per store
// rather than silently half-switching (PRD §9.2 / §13.6).
// ---------------------------------------------------------------------------

export type StoreKind = 'cookies' | 'localStorage' | 'sessionStorage' | 'indexedDB';

export interface StoreResult {
  store: StoreKind;
  status: 'applied' | 'cleared' | 'skipped' | 'failed' | 'not-captured';
  message?: string;
}

export interface SwitchResult {
  profileId: string;
  snapshotId: string;
  results: StoreResult[];
  reloadedTabId?: number;
  succeeded: boolean;
}
