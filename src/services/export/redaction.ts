/**
 * Redaction / preview warnings for exports (PRD §9.3 / §9.4 / §14.3).
 * Exports contain secrets — warn before clipboard/file, offer obfuscation.
 */

import type { Profile } from '@/types/models';
import { NotImplementedError } from '@/lib/result';

export interface RedactionWarning {
  field: string;
  reason: string;
}

/** Flag values that look like secrets so the UI can warn before sharing. */
export function scanForSecrets(_profile: Profile): RedactionWarning[] {
  throw new NotImplementedError('export/redaction.scanForSecrets');
}

/** Mask sensitive values in a snippet for safe sharing (Pro, PRD §9.4). */
export function redactSnippet(_snippet: string): string {
  throw new NotImplementedError('export/redaction.redactSnippet');
}
