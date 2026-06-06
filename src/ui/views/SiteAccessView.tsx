/**
 * Site access settings (PRD §9.6 / §14.1).
 * Shows granted origins, lets the user grant the active site, and revoke.
 */

import React, { useEffect } from 'react';
import { Panel, Button, Empty } from '@/ui/components/primitives';
import { useBackground } from '@/ui/hooks/useBackground';
import { useStore } from '@/state/store';

export function SiteAccessView() {
  const { call, error } = useBackground();
  const granted = useStore((s) => s.grantedOrigins);
  const setGranted = useStore((s) => s.setGrantedOrigins);
  const activeOrigin = useStore((s) => s.activeOrigin);

  const refresh = () => call({ type: 'permissions/list' }).then((o) => o && setGranted(o));

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Panel
      title="Site access"
      actions={
        activeOrigin ? (
          <Button
            variant="primary"
            onClick={async () => {
              await call({ type: 'permissions/request', origin: activeOrigin });
              refresh();
            }}
          >
            Grant this site
          </Button>
        ) : null
      }
    >
      <p className="text-xs text-gray-500 mb-3">
        Sessionist only touches sites you explicitly grant. Access is per-origin and revocable.
      </p>
      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}

      {granted.length === 0 ? (
        <Empty>No sites granted yet.</Empty>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {granted.map((origin) => (
            <li key={origin} className="py-2 flex items-center justify-between">
              <span className="text-sm truncate">{origin}</span>
              <Button
                variant="danger"
                onClick={async () => {
                  await call({ type: 'permissions/revoke', origin });
                  refresh();
                }}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
