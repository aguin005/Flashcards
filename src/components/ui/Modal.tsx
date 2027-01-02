import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useLast, useLeaving } from '../../lib/motion';
import { glassClass, useGlass } from '../glass/Glass';

/** Glass sheet classes shared by dialogs: a bottom sheet on phones, a centred card on larger screens. */
export const SHEET_CLASS = glassClass(
  'thick',
  'glass-sheet fixed m-auto w-[calc(100%-2rem)] rounded-[28px] border-0 bg-transparent p-0 text-slate-900 backdrop:bg-slate-950/40 dark:text-slate-100',
  'max-sm:mb-[calc(0.5rem+env(safe-area-inset-bottom))] max-sm:w-[calc(100%-1rem)] max-sm:max-w-[calc(100%-1rem)] max-sm:rounded-[32px]',
);

/** Ref for a <dialog> that is also a glass surface. */
export function useSheetRef() {
  const ref = useRef<HTMLDialogElement>(null);
  const glass = useGlass<HTMLDialogElement>();
  const setRef = useCallback(
    (el: HTMLDialogElement | null) => {
      ref.current = el;
      return glass(el);
    },
    [glass],
  );
  return [ref, setRef] as const;
}

/** How long a sheet takes to go; the same as in index.css. */
export const SHEET_LEAVES_MS = 260;

/** Opens and closes the dialog. It always opens at its top, also when the first button is below the fold. */
export function useSheet(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelectorAll('.overflow-y-auto').forEach((el) => el.scrollTo(0, 0));
    }
    if (!open && dialog.open) dialog.close();
  }, [open, ref]);
}

/**
 * Accessible modal built on the native <dialog> element, which provides focus
 * trapping, Escape-to-close, and inert background content.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [ref, setRef] = useSheetRef();
  useSheet(ref, open);
  const { shown } = useLeaving(open, SHEET_LEAVES_MS);
  // The caller often clears its text as it closes; the sheet keeps it until it is off the screen.
  const last = useLast({ title, description, children, footer }, open);

  return (
    <dialog
      ref={setRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Clicking the backdrop (the dialog element itself) closes the modal.
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        SHEET_CLASS,
        size === 'sm' && 'max-w-sm',
        size === 'md' && 'max-w-lg',
        size === 'lg' && 'max-w-2xl',
      )}
    >
      {shown && (
        <div className="flex max-h-[85svh] flex-col">
          <div className="flex items-start justify-between gap-4 px-6 pt-6">
            <div>
              <h2 className="text-lg font-semibold">{last.title}</h2>
              {last.description && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{last.description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="glass-item -mt-1.5 -mr-1.5 rounded-full p-2 text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="size-5" />
            </button>
          </div>
          {last.children && <div className="scroll-thin overflow-y-auto px-6 pt-4 pb-1">{last.children}</div>}
          {last.footer && <div className="flex flex-wrap justify-end gap-2 px-6 pt-4 pb-6">{last.footer}</div>}
        </div>
      )}
    </dialog>
  );
}
