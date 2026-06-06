/**
 * Session profiles (PRD §9.2 / §10 flow 3).
 * Capture (inline form — native prompt() is unreliable in panels), switch
 * (transaction-like, surfaces per-store results), restore, delete, snapshots
 * recovery. Free cap surfaces as a usage-milestone upsell, not a hard block.
 */

import React, { useEffect, useState } from 'react';
import { Panel, Button, Empty } from '@/ui/components/primitives';
import { useBackground } from '@/ui/hooks/useBackground';
import { useStore } from '@/state/store';
import { trackAsync } from '@/services/telemetry/telemetry';
import type { SwitchResult, Snapshot } from '@/types/models';

export function ProfilesView() {
  const { call, loading, error } = useBackground();
  const profiles = useStore((s) => s.profiles);
  const setProfiles = useStore((s) => s.setProfiles);
  const snapshots = useStore((s) => s.snapshots);
  const setSnapshots = useStore((s) => s.setSnapshots);
  const setView = useStore((s) => s.setView);
  const activeTabId = useStore((s) => s.activeTabId);

  const [capturing, setCapturing] = useState(false);
  const [name, setName] = useState('');
  const [lastResult, setLastResult] = useState<SwitchResult | null>(null);

  const refresh = () => {
    call({ type: 'profiles/list' }).then((p) => p && setProfiles(p));
    call({ type: 'snapshots/list' }).then((s) => s && setSnapshots(s));
  };

  useEffect(refresh, [call, setProfiles, setSnapshots]);

  const submitCapture = async () => {
    if (activeTabId == null || !name.trim()) return;
    const saved = await call({ type: 'profiles/capture', name: name.trim(), tabId: activeTabId });
    // On failure, keep the error visible and the form open — do NOT refresh,
    // which would clear the error via a sibling success (PRD §9.8 explicit errors).
    if (!saved) return;
    trackAsync('profile_saved');
    setName('');
    setCapturing(false);
    refresh();
    // Usage-milestone upsell (not a hard block) — PRD §9.2 / decision #12.
    const prompt = await call({ type: 'profiles/shouldPromptUpsell' });
    if (prompt) setView('upgrade');
  };

  const doSwitch = async (profileId: string, additive: boolean) => {
    if (activeTabId == null) return;
    const res = await call(
      additive
        ? { type: 'profiles/restore', profileId, tabId: activeTabId }
        : { type: 'profiles/switch', profileId, tabId: activeTabId },
    );
    if (res) {
      setLastResult(res);
      trackAsync(res.succeeded ? 'profile_switch_success' : 'profile_switch_failure');
    }
  };

  return (
    <Panel
      title="Session profiles"
      actions={
        <Button variant="primary" onClick={() => setCapturing((v) => !v)}>
          Capture current
        </Button>
      }
    >
      {capturing && (
        <div className="mb-3 p-3 rounded border border-gray-200 dark:border-gray-700">
          <label className="block text-sm">
            Profile name
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submitCapture()}
              placeholder='e.g. "admin / staging"'
              className="block w-full mt-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
            />
          </label>
          <div className="flex gap-2 mt-2">
            <Button variant="primary" onClick={submitCapture} disabled={!name.trim()}>
              Save
            </Button>
            <Button onClick={() => setCapturing(false)}>Cancel</Button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}
      {loading && <p className="text-sm text-gray-500">Working…</p>}

      {lastResult && <SwitchResultPanel result={lastResult} />}

      {!loading && profiles.length === 0 ? (
        <Empty>No saved profiles. Capture your current login to get started.</Empty>
      ) : (
        <ul className="space-y-2">
          {profiles.map((p) => (
            <li
              key={p.id}
              className="p-3 rounded border border-gray-200 dark:border-gray-700 flex items-center justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{p.name}</p>
                <p className="text-xs text-gray-500 truncate">
                  {p.origin} · {p.environment ?? 'other'} · {p.tags.join(', ') || 'no tags'}
                </p>
                {p.unsupportedStores && p.unsupportedStores.length > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                    ⚠ Not captured: {p.unsupportedStores.map((s) => s.store).join(', ')}
                  </p>
                )}
              </div>
              <div className="flex gap-1">
                <Button variant="primary" onClick={() => doSwitch(p.id, false)}>
                  Switch
                </Button>
                <Button onClick={() => doSwitch(p.id, true)}>Restore</Button>
                <Button
                  variant="danger"
                  aria-label={`Delete profile ${p.name}`}
                  onClick={async () => {
                    await call({ type: 'profiles/delete', profileId: p.id });
                    refresh();
                  }}
                >
                  ✕
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <SnapshotList
        snapshots={snapshots}
        onRestore={async (id) => {
          if (activeTabId == null) return;
          const res = await call({ type: 'snapshots/restore', snapshotId: id, tabId: activeTabId });
          if (res) setLastResult(res);
        }}
      />
    </Panel>
  );
}

function SwitchResultPanel({ result }: { result: SwitchResult }) {
  return (
    <div
      className={`mb-3 p-2 rounded text-xs border ${
        result.succeeded
          ? 'border-green-300 bg-green-50 dark:bg-green-900/20'
          : 'border-amber-300 bg-amber-50 dark:bg-amber-900/20'
      }`}
    >
      <p className="font-medium mb-1">
        {result.succeeded ? 'Switch applied' : 'Switch completed with issues'} — a pre-switch
        snapshot was saved.
      </p>
      <ul>
        {result.results.map((r) => (
          <li key={r.store} className="flex justify-between">
            <span>{r.store}</span>
            <span className="text-gray-500">
              {r.status}
              {r.message ? ` — ${r.message}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SnapshotList({
  snapshots,
  onRestore,
}: {
  snapshots: Snapshot[];
  onRestore: (id: string) => void;
}) {
  if (snapshots.length === 0) return null;
  return (
    <section className="mt-5">
      <h3 className="text-sm font-semibold mb-2">Recovery snapshots</h3>
      <ul className="space-y-1">
        {snapshots.map((s) => (
          <li key={s.id} className="flex items-center justify-between text-xs">
            <span className="truncate text-gray-500">
              {s.origin} · {s.reason} · {new Date(s.createdAt).toLocaleString()}
            </span>
            <Button onClick={() => onRestore(s.id)}>Restore</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
