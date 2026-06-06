/**
 * Applies the resolved theme to <html> (PRD §9.8). Tailwind is in `class` dark
 * mode, so 'system' must be resolved manually against the OS preference and
 * kept in sync via matchMedia.
 */

import { useEffect } from 'react';
import type { AppSettings } from '@/services/storage/settingsRepository';

export function useTheme(theme: AppSettings['theme'] | undefined) {
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mql.matches);
      root.classList.toggle('dark', dark);
    };

    apply();
    if (theme === 'system') {
      mql.addEventListener('change', apply);
      return () => mql.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme]);
}
