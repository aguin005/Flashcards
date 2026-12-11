import { Monitor, Moon, Sun } from 'lucide-react';
import { setPrefs, usePrefs } from '../../lib/storage';
import type { ThemePref } from '../../types';
import { cn } from '../../lib/utils';

const ORDER: ThemePref[] = ['light', 'dark', 'system'];
const LABELS: Record<ThemePref, string> = { light: 'Light', dark: 'Dark', system: 'System' };

/** Quick theme switch for desktop toolbars; phones use Settings, and System follows the device. */
export function ThemeToggle({ desktopOnly = false }: { desktopOnly?: boolean }) {
  const { theme } = usePrefs();
  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <button
      type="button"
      onClick={() => setPrefs({ theme: next })}
      aria-label={`Theme: ${LABELS[theme]}. Switch to ${LABELS[next]}.`}
      title={`Theme: ${LABELS[theme]}`}
      className={cn(
        'glass-item size-10 shrink-0 items-center justify-center rounded-full text-(--glass-fg) hover:bg-(--glass-hover)',
        desktopOnly ? 'hidden lg:inline-flex' : 'inline-flex',
      )}
    >
      <Icon className="size-5" />
    </button>
  );
}
