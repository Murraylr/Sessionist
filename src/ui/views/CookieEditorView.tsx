/**
 * Cookie editor — free forever (PRD §9.1). View, search, add, edit, delete,
 * bulk delete (with confirm), lock, JSON import/export. Never paywalled.
 */

import React, { useEffect, useState } from 'react';
import { Panel, Button, Empty } from '@/ui/components/primitives';
import { useBackground } from '@/ui/hooks/useBackground';
import { useStore } from '@/state/store';
import type { CookieRecord } from '@/types/models';

const blankCookie = (domain: string): CookieRecord => ({
  name: '',
  value: '',
  domain,
  path: '/',
  secure: true,
  httpOnly: false,
  sameSite: 'lax',
});

export function CookieEditorView() {
  const { call, loading, error } = useBackground();
  const cookies = useStore((s) => s.cookies);
  const setCookies = useStore((s) => s.setCookies);
  const activeOrigin = useStore((s) => s.activeOrigin);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<CookieRecord | null>(null);
  const [importing, setImporting] = useState(false);
  const [importText, setImportText] = useState('');
  const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false);

  const refresh = () => {
    if (!activeOrigin) return;
    call({ type: 'cookies/list', origin: activeOrigin }).then((c) => c && setCookies(c));
  };

  useEffect(refresh, [activeOrigin, call, setCookies]);

  const filtered = cookies.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <Panel
      title="Cookies"
      actions={
        <div className="flex gap-2">
          <Button onClick={() => setEditing(blankCookie(domainFromOrigin(activeOrigin)))}>
            Add
          </Button>
          <Button onClick={() => setImporting((v) => !v)}>Import</Button>
          <Button
            onClick={() => activeOrigin && call({ type: 'cookies/export', origin: activeOrigin })}
          >
            Export
          </Button>
        </div>
      }
    >
      <label className="sr-only" htmlFor="cookie-search">
        Search cookies
      </label>
      <input
        id="cookie-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search cookies…"
        className="w-full mb-3 px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 bg-transparent"
      />

      {importing && (
        <div className="mb-3 p-3 rounded border border-gray-200 dark:border-gray-700">
          <p className="text-sm font-medium mb-1">Paste cookie-editor JSON</p>
          <textarea
            aria-label="Cookie import JSON"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="w-full h-24 text-xs font-mono p-2 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
          />
          <div className="flex gap-2 mt-2">
            <Button
              variant="primary"
              onClick={async () => {
                await call({ type: 'cookies/import', json: importText });
                setImportText('');
                setImporting(false);
                refresh();
              }}
            >
              Import
            </Button>
            <Button onClick={() => setImporting(false)}>Cancel</Button>
          </div>
        </div>
      )}

      {editing && (
        <CookieForm
          cookie={editing}
          onCancel={() => setEditing(null)}
          onSave={async (c) => {
            await call({ type: 'cookies/set', cookie: c });
            setEditing(null);
            refresh();
          }}
        />
      )}

      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}
      {loading && <p className="text-sm text-gray-500">Loading…</p>}

      {!loading && filtered.length === 0 ? (
        <Empty>No cookies for this site yet.</Empty>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {filtered.map((c) => (
            <li
              key={`${c.domain}|${c.path}|${c.name}|${c.partitionKey ?? ''}`}
              className="py-2 flex items-center justify-between"
            >
              <button
                className="min-w-0 text-left flex-1"
                onClick={() => setEditing(c)}
                aria-label={`Edit cookie ${c.name}`}
              >
                <p className="text-sm font-medium truncate">{c.name}</p>
                <p className="text-xs text-gray-500 truncate">
                  {c.domain}
                  {c.path}
                </p>
              </button>
              <div className="flex gap-1">
                <Button
                  aria-label={`${c.locked ? 'Unlock' : 'Lock'} cookie ${c.name}`}
                  aria-pressed={!!c.locked}
                  onClick={async () => {
                    await call(
                      c.locked
                        ? { type: 'cookies/unlock', cookie: c }
                        : { type: 'cookies/lock', cookie: c },
                    );
                    refresh();
                  }}
                >
                  {c.locked ? '🔒' : '🔓'}
                </Button>
                <Button
                  variant="danger"
                  aria-label={`Delete cookie ${c.name}`}
                  onClick={async () => {
                    await call({ type: 'cookies/delete', cookie: c });
                    refresh();
                  }}
                  disabled={c.locked}
                >
                  {c.locked ? 'Locked' : 'Delete'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4">
        {confirmingDeleteAll ? (
          <div className="flex items-center gap-2 text-sm">
            <span>Delete all cookies for this site?</span>
            <Button
              variant="danger"
              onClick={async () => {
                if (activeOrigin) await call({ type: 'cookies/deleteAll', origin: activeOrigin });
                setConfirmingDeleteAll(false);
                refresh();
              }}
            >
              Yes, delete all
            </Button>
            <Button onClick={() => setConfirmingDeleteAll(false)}>Cancel</Button>
          </div>
        ) : (
          <Button
            variant="danger"
            onClick={() => setConfirmingDeleteAll(true)}
            disabled={!activeOrigin}
          >
            Delete all for this site
          </Button>
        )}
      </div>
    </Panel>
  );
}

function CookieForm({
  cookie,
  onSave,
  onCancel,
}: {
  cookie: CookieRecord;
  onSave: (c: CookieRecord) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<CookieRecord>(cookie);
  const set = (patch: Partial<CookieRecord>) => setDraft({ ...draft, ...patch });

  return (
    <div className="mb-3 p-3 rounded border border-gray-200 dark:border-gray-700 space-y-2">
      <Field label="Name" value={draft.name} onChange={(v) => set({ name: v })} />
      <Field label="Value" value={draft.value} onChange={(v) => set({ value: v })} />
      <Field label="Domain" value={draft.domain} onChange={(v) => set({ domain: v })} />
      <Field label="Path" value={draft.path} onChange={(v) => set({ path: v })} />
      <label className="block text-sm">
        SameSite
        <select
          value={draft.sameSite}
          onChange={(e) => set({ sameSite: e.target.value as CookieRecord['sameSite'] })}
          className="block w-full mt-0.5 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
        >
          <option value="no_restriction">no_restriction</option>
          <option value="lax">lax</option>
          <option value="strict">strict</option>
          <option value="unspecified">unspecified</option>
        </select>
      </label>
      <label className="block text-sm">
        Expiry (Unix seconds, blank = session)
        <input
          value={draft.expirationDate ?? ''}
          onChange={(e) =>
            set({ expirationDate: e.target.value ? Number(e.target.value) : undefined })
          }
          className="block w-full mt-0.5 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
        />
      </label>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={draft.secure}
            onChange={(e) => set({ secure: e.target.checked })}
          />
          Secure
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={draft.httpOnly}
            onChange={(e) => set({ httpOnly: e.target.checked })}
          />
          HttpOnly
        </label>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => onSave(draft)} disabled={!draft.name}>
          Save
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="block w-full mt-0.5 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-transparent"
      />
    </label>
  );
}

function domainFromOrigin(origin: string | null): string {
  if (!origin) return '';
  try {
    return new URL(origin).hostname;
  } catch {
    return '';
  }
}
