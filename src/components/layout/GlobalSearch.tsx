import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Library, Search } from 'lucide-react';
import { useAppData } from '../../state/AppData';
import { cn, pluralize } from '../../lib/utils';
import { searchSets } from '../../lib/search';
import { Glass } from '../glass/Glass';

export function GlobalSearch() {
  const { sets } = useAppData();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [narrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 400px)').matches);

  const results = useMemo(() => (query.trim() ? searchSets(sets, query).slice(0, 6) : []), [sets, query]);

  // "/" focuses search from anywhere (unless typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== '/' || e.metaKey || e.ctrlKey) return;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const go = (path: string) => {
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
    navigate(path);
  };

  const submit = () => {
    const picked = results[active];
    if (picked) go(`/sets/${picked.set.id}`);
    else if (query.trim()) go(`/sets?q=${encodeURIComponent(query.trim())}`);
  };

  const showList = open && query.trim().length > 0;

  return (
    <div ref={rootRef} className="relative max-w-xl">
      <Glass
        adaptive
        className="rounded-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500"
      >
      <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-(--glass-muted)" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Search study sets"
        placeholder={narrow ? 'Search' : 'Search sets and terms'}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, Math.max(0, results.length - 1)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            setOpen(false);
            inputRef.current?.blur();
          }
        }}
        className="h-12 w-full rounded-full bg-transparent pr-4 pl-10 text-base text-(--glass-fg) placeholder:text-(--glass-muted) focus:outline-none sm:pr-11 sm:text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-4 hidden -translate-y-1/2 rounded-md border border-current/25 px-1.5 text-xs text-(--glass-muted) sm:block">
        /
      </kbd>
      </Glass>
      {showList && (
        <Glass
          adaptive
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="glass-morph absolute inset-x-0 top-14 z-40 origin-top rounded-[26px] p-1.5 max-sm:fixed max-sm:inset-x-3 max-sm:top-[calc(4rem+env(safe-area-inset-top))]"
        >
          {results.length === 0 ? (
            <p className="px-3 py-3 text-sm text-(--glass-muted)">No study sets match “{query.trim()}”.</p>
          ) : (
            results.map((r, i) => (
              <button
                key={r.set.id}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(`/sets/${r.set.id}`)}
                className={cn(
                  'glass-item flex w-full items-center gap-3 rounded-[20px] px-3 py-2 text-left',
                  i === active && 'bg-(--glass-hover)',
                )}
              >
                <Library className="size-4 shrink-0 text-(--glass-accent)" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-(--glass-fg)">{r.set.title}</span>
                  <span className="block truncate text-xs text-(--glass-muted)">
                    {pluralize(r.set.cards.length, 'card')}
                    {r.cardMatches > 0 && ` · ${pluralize(r.cardMatches, 'matching term')}`}
                  </span>
                </span>
              </button>
            ))
          )}
          <button
            type="button"
            onClick={() => go(`/sets?q=${encodeURIComponent(query.trim())}`)}
            className="glass-item mt-1 w-full rounded-[20px] px-3 py-2.5 text-left text-xs font-semibold text-(--glass-active) hover:bg-(--glass-hover)"
          >
            See all results in My Study Sets
          </button>
        </Glass>
      )}
    </div>
  );
}
