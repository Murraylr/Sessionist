/**
 * Automation export (PRD §9.3 P0 Playwright; §9.4 P1 Puppeteer/Selenium/cURL).
 * Playwright storageState is free/MVP; the rest are Pro fast-follow.
 * Copy-to-clipboard + download, with redaction warnings before sharing secrets.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Panel, Button, Empty, ProBadge } from '@/ui/components/primitives';
import { useBackground } from '@/ui/hooks/useBackground';
import { useStore } from '@/state/store';
import { trackAsync } from '@/services/telemetry/telemetry';
import { copyToClipboard, downloadText } from '@/lib/clipboard';
import { scanForSecrets, type RedactionWarning } from '@/services/export/redaction';

type Target = 'playwright' | 'puppeteer' | 'selenium' | 'curl';

// Playwright export is free/MVP; the rest are Pro (PRD §9.4 / §11).
const PRO_TARGETS: ReadonlySet<Target> = new Set(['puppeteer', 'selenium', 'curl']);

export function ExportView() {
  const { call, error } = useBackground();
  const profiles = useStore((s) => s.profiles);
  const setProfiles = useStore((s) => s.setProfiles);
  const entitlement = useStore((s) => s.entitlement);
  const setEntitlement = useStore((s) => s.setEntitlement);
  const setView = useStore((s) => s.setView);
  const [selected, setSelected] = useState<string>('');
  const [output, setOutput] = useState<string>('');

  const isPro = entitlement?.tier === 'pro' || entitlement?.tier === 'team';

  // Per-field redaction warnings for the selected profile (PRD §9.3). Computed
  // defensively so a not-yet-implemented scanner can't crash the view.
  const warnings: RedactionWarning[] = useMemo(() => {
    const profile = profiles.find((p) => p.id === selected);
    if (!profile) return [];
    try {
      return scanForSecrets(profile);
    } catch {
      return [];
    }
  }, [profiles, selected]);

  useEffect(() => {
    call({ type: 'profiles/list' }).then((p) => {
      if (p) {
        setProfiles(p);
        if (p[0]) setSelected(p[0].id);
      }
    });
    call({ type: 'entitlement/get' }).then((e) => e && setEntitlement(e));
  }, [call, setProfiles, setEntitlement]);

  const doExport = async (target: Target) => {
    if (!selected) return;
    // Enforce Pro gating, not just the cosmetic badge (PRD §11).
    if (PRO_TARGETS.has(target) && !isPro) {
      setView('upgrade');
      return;
    }
    let res: string | null = null;
    if (target === 'playwright') {
      res = await call({ type: 'export/playwright', profileId: selected });
      if (res) trackAsync('playwright_export_used');
    }
    if (target === 'puppeteer') res = await call({ type: 'export/puppeteer', profileId: selected });
    if (target === 'selenium')
      res = await call({ type: 'export/selenium', profileId: selected, lang: 'python' });
    if (target === 'curl') res = await call({ type: 'export/curl', profileId: selected });
    setOutput(res ?? '');
  };

  if (profiles.length === 0) {
    return (
      <Panel title="Export">
        <Empty>Capture a profile first, then export it for your test framework.</Empty>
      </Panel>
    );
  }

  return (
    <Panel title="Export to automation">
      <label className="block text-sm mb-2">
        Profile
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="block w-full mt-1 px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 bg-transparent"
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap gap-2 my-3">
        <Button variant="primary" onClick={() => doExport('playwright')}>
          Playwright storageState
        </Button>
        <Button onClick={() => doExport('puppeteer')}>
          Puppeteer <ProBadge />
        </Button>
        <Button onClick={() => doExport('selenium')}>
          Selenium <ProBadge />
        </Button>
        <Button onClick={() => doExport('curl')}>
          cURL <ProBadge />
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}

      <p className="text-xs text-amber-700 dark:text-amber-400 mb-2">
        ⚠ Exports contain real session secrets. Don't paste them where others can read them.
      </p>

      {warnings.length > 0 && (
        <ul
          aria-label="Redaction warnings"
          className="text-xs text-amber-700 dark:text-amber-400 mb-2 list-disc pl-4"
        >
          {warnings.map((w, i) => (
            <li key={`${w.field}-${i}`}>
              {w.field}: {w.reason}
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2 mb-2">
        <Button onClick={() => output && copyToClipboard(output)} disabled={!output}>
          Copy
        </Button>
        <Button onClick={() => downloadText('sessionist-export.txt', output)} disabled={!output}>
          Download
        </Button>
      </div>

      <textarea
        readOnly
        aria-label="Export output"
        value={output}
        placeholder="Export output appears here…"
        className="w-full h-40 text-xs font-mono p-2 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
      />
    </Panel>
  );
}
