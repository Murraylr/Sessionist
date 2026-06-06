/**
 * Capture the current session for the active site as a Profile (PRD §9.2).
 *
 * Scope: cookies (cookies API) + localStorage + active-tab sessionStorage
 * (read by injecting a function via chrome.scripting.executeScript — see
 * services/capture/webStorageCapture.ts). IndexedDB capture is gated on the
 * auth-storage spike (PRD §9.2 / §17) and surfaced as an UnsupportedStoreNotice
 * until then.
 *
 * Web-storage limitation (PRD §13.6): localStorage/sessionStorage are
 * origin-partitioned and only reachable in the active tab's origin. For
 * multi-domain SSO (domainScope spanning several origins), cookies cover the
 * full scope but web storage is captured for the active origin only — surface
 * the other origins as not-captured rather than half-applying silently.
 */

import type { Profile } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export interface CaptureOptions {
  name: string;
  tabId: number;
  /** Origins beyond the active one to include (multi-domain SSO, PRD §13.6). */
  extraOrigins?: string[];
}

/** Capture supported stores into a new Profile (not yet persisted). */
export async function captureProfile(_opts: CaptureOptions): Promise<Profile> {
  // TODO: gather cookies for domainScope + web storage via executeScript,
  // attach UnsupportedStoreNotice for IndexedDB and non-active-origin web storage.
  throw new NotImplementedError('profiles/capture.captureProfile');
}

/** Resolve the full domain scope (auth often spans several domains). */
export async function resolveDomainScope(_origin: string): Promise<string[]> {
  throw new NotImplementedError('profiles/capture.resolveDomainScope');
}
