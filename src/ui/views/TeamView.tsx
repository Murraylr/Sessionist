/**
 * Team sync & shared vaults (P2 — PRD §9.7). Build only after validation gates.
 * This is the entry point; the feature is intentionally gated/disabled in MVP.
 */

import React from 'react';
import { Panel, Button, Empty } from '@/ui/components/primitives';

export function TeamView() {
  return (
    <Panel title="Team (coming later)">
      <Empty>
        Encrypted cloud sync and shared vaults are a P2 feature. They unlock after Sessionist proves
        install, activation, and Pro-conversion demand.
      </Empty>
      <div className="space-y-2 opacity-50 pointer-events-none">
        <Button>Sign in with Google</Button>
        <Button>Create a shared vault</Button>
        <Button>Invite a teammate</Button>
      </div>
      <p className="text-xs text-gray-500 mt-4">
        Note: zero-knowledge sync stops our servers reading your data — it cannot stop an authorized
        teammate from exporting a decrypted profile on their own device.
      </p>
    </Panel>
  );
}
