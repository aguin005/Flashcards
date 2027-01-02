import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { useLeaving } from '../../lib/motion';
import { Glass } from '../glass/Glass';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** Small dropdown menu with click-outside and Escape handling. It grows out of its trigger as a glass panel. */
export function Menu({
  trigger,
  items,
  align = 'right',
  label,
}: {
  trigger: ReactNode;
  items: MenuItem[];
  align?: 'left' | 'right';
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState(align);
  const [up, setUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const { shown, leaving } = useLeaving(open, 180);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The focused item is about to go, so hand the focus back to the button.
      if (rootRef.current?.contains(document.activeElement)) rootRef.current.querySelector('button')?.focus();
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        onClick={() => {
          // Open toward the side with room, so the menu never runs off a phone screen.
          const box = rootRef.current?.getBoundingClientRect();
          const room = 232;
          if (box && align === 'right' && box.right < room) setSide('left');
          else if (box && align === 'left' && window.innerWidth - box.left < room) setSide('right');
          else setSide(align);
          // Open upward when the menu would run under the phone tab bar or off the bottom.
          if (box) {
            const height = items.length * 48 + 12;
            const reserved = window.matchMedia('(min-width: 1024px)').matches ? 16 : 104;
            setUp(window.innerHeight - box.bottom - reserved < height && box.top - 80 > height);
          }
          setOpen((o) => !o);
        }}
        className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50 active:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:active:bg-slate-700"
      >
        {trigger}
      </button>
      {shown && (
        <Glass
          adaptive
          id={menuId}
          role="menu"
          inert={leaving}
          className={cn(
            leaving ? 'glass-morph-out' : 'glass-morph',
            'absolute z-30 min-w-52 rounded-[24px] p-1.5',
            up ? 'bottom-full mb-2' : 'top-full mt-2',
            side === 'right' ? 'right-0' : 'left-0',
            up ? (side === 'right' ? 'origin-bottom-right' : 'origin-bottom-left') : side === 'right' ? 'origin-top-right' : 'origin-top-left',
          )}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={cn(
                'glass-item flex w-full items-center gap-2.5 rounded-[18px] px-3 py-3 text-left text-sm font-medium hover:bg-(--glass-hover) disabled:opacity-50 sm:py-2',
                item.danger ? 'text-(--glass-danger)' : 'text-(--glass-fg)',
              )}
            >
              {item.icon && <span className="[&>svg]:size-4">{item.icon}</span>}
              {item.label}
            </button>
          ))}
        </Glass>
      )}
    </div>
  );
}
