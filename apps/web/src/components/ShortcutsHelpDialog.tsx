import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Keyboard, Search, X } from 'lucide-react';
import { useFormatForDisplay, useHotkey } from '@tanstack/react-hotkeys';
import type { ShortcutGroup } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

interface ShortcutsHelpDialogProps {
  open: boolean;
  onClose: () => void;
  groups: ShortcutGroup[];
  title?: string;
  subtitle?: string;
  tip?: string;
}

const KBD_CLASS =
  'inline-flex min-w-6 items-center justify-center rounded-md border border-line-strong bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-semibold whitespace-nowrap text-ink shadow-[0_1px_0_rgba(29,43,47,0.14)]';

/** Reusable keyboard-shortcut and gesture cheat sheet. Opens with `?` / `Mod+/` and closes with Escape. */
export function ShortcutsHelpDialog({
  open,
  onClose,
  groups,
  title = 'Keyboard & pointer shortcuts',
  subtitle = 'Everything you can do without reaching for a menu.',
  tip = 'Tip: hold Shift with arrow keys to move a selection five cells at a time.',
}: ShortcutsHelpDialogProps) {
  const format = useFormatForDisplay();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('all');
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setShown(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setShown(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, 190);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveGroup('all');
  }, [open]);

  const totalCount = useMemo(
    () => groups.reduce((sum, g) => sum + g.items.length, 0),
    [groups],
  );

  const filteredGroups = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return groups
      .filter((g) => activeGroup === 'all' || g.title === activeGroup)
      .map((g) => {
        if (tokens.length === 0) return g;
        const matchedItems = g.items.filter((item) => {
          const keyText = (item.keys ?? []).map((k) => `${k} ${format(k)}`).join(' ');
          const hay = `${g.title} ${item.label} ${keyText} ${item.text ?? ''}`.toLowerCase();
          return tokens.every((tok) => hay.includes(tok));
        });
        return { ...g, items: matchedItems };
      })
      .filter((g) => g.items.length > 0);
  }, [groups, activeGroup, query, format]);

  const visibleCount = useMemo(
    () => filteredGroups.reduce((sum, g) => sum + g.items.length, 0),
    [filteredGroups],
  );
  const hasFilter = query.trim().length > 0 || activeGroup !== 'all';

  useHotkey('?', onClose, { enabled: open, ignoreInputs: true });
  useHotkey(
    'Mod+/',
    (e) => {
      e.preventDefault();
      onClose();
    },
    { enabled: open, ignoreInputs: false, conflictBehavior: 'allow' },
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {mounted && (
      <Dialog.Portal forceMount>
        <Dialog.Overlay
          forceMount
          className={cn(
            'fixed inset-0 z-[70] bg-ink/45 backdrop-blur-sm transition-opacity motion-reduce:transition-none',
            shown ? 'opacity-100 duration-200 ease-out' : 'pointer-events-none opacity-0 duration-160 ease-in',
          )}
        />
        <Dialog.Content
          forceMount
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            if (query.trim().length > 0) {
              event.preventDefault();
              setQuery('');
              searchRef.current?.focus();
            }
          }}
          className={cn(
            'fixed top-1/2 left-1/2 z-[71] flex max-h-[94dvh] w-[calc(100%-1.5rem)] max-w-[min(1320px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col outline-none sm:w-[96vw]',
            !shown && 'pointer-events-none',
          )}
        >
        <div
          data-state={shown ? 'open' : 'closed'}
          className={cn(
            'flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop will-change-[transform,opacity] transition-[transform,opacity] motion-reduce:transition-none',
            shown
              ? 'translate-y-0 scale-100 opacity-100 duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
              : 'pointer-events-none translate-y-2 scale-[0.96] opacity-0 duration-[170ms] ease-[cubic-bezier(0.4,0,1,1)]',
          )}
        >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-soft text-teal-dark">
              <Keyboard className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
                Shortcuts <span className="hidden text-ink-soft/70 normal-case sm:inline">· press ? anytime</span>
              </div>
              <Dialog.Title className="mt-0.5 font-display text-xl font-semibold">{title}</Dialog.Title>
              <p className="text-xs text-ink-soft">{subtitle}</p>
            </div>
          </div>
          <Dialog.Close asChild>
            <button type="button" className="icon-btn" aria-label="Close shortcuts">
              <X className="h-4 w-4" />
            </button>
          </Dialog.Close>
        </div>

        {/* Search & group filter bar */}
        <div className="flex flex-col gap-2.5 border-b border-line bg-paper/45 px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter shortcuts by action or key…"
              aria-label="Filter shortcuts"
              className="input w-full py-1.5 pl-8 pr-8 text-xs sm:text-[13px]"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                aria-label="Clear filter"
                className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-ink-soft hover:bg-paper hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0" role="group" aria-label="Filter shortcut category">
            <button
              type="button"
              onClick={() => setActiveGroup('all')}
              aria-pressed={activeGroup === 'all'}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer',
                activeGroup === 'all'
                  ? 'border-forest bg-forest text-cream'
                  : 'border-line bg-white text-ink-soft hover:border-line-strong hover:text-ink',
              )}
            >
              All <span className="opacity-75 tabular-nums">{totalCount}</span>
            </button>
            {groups.map((group) => {
              const active = activeGroup === group.title;
              return (
                <button
                  key={group.title}
                  type="button"
                  onClick={() => setActiveGroup(active ? 'all' : group.title)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer',
                    active
                      ? 'border-ink bg-ink text-cream'
                      : 'border-line bg-white text-ink-soft hover:border-line-strong hover:text-ink',
                  )}
                >
                  {group.title}
                  <span className="opacity-70 tabular-nums">{group.items.length}</span>
                </button>
              );
            })}
          </div>
        </div>

        {filteredGroups.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <p className="font-display text-lg font-semibold text-ink">No matching shortcuts</p>
            <p className="mt-1 max-w-sm text-xs text-ink-soft">
              Nothing matched “{query.trim() || activeGroup}”. Try searching for a tool, zoom, save, or arrow key.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveGroup('all');
                searchRef.current?.focus();
              }}
              className="btn btn-outline mt-3.5 px-3.5 py-1.5 text-xs"
            >
              Clear filter
            </button>
          </div>
        ) : (
          <div
            className={cn(
              'thin-scroll grid gap-x-5 gap-y-4 overflow-y-auto p-4 sm:grid-cols-2 sm:p-5',
              filteredGroups.length >= 5
                ? 'lg:grid-cols-3 xl:grid-cols-5'
                : filteredGroups.length >= 3
                  ? 'lg:grid-cols-3'
                  : filteredGroups.length === 1
                    ? 'sm:grid-cols-1 max-w-xl'
                    : '',
            )}
          >
            {filteredGroups.map((group) => (
              <section key={group.title}>
                <h3 className="mb-2 text-[10.5px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                  {group.title}
                </h3>
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li
                      key={item.label}
                      className="flex min-h-7 items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 transition hover:bg-paper/80"
                    >
                      <span className="text-[12.5px] font-medium text-ink">{item.label}</span>
                      {item.keys ? (
                        <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                          {item.keys.map((key, index) => (
                            <kbd key={index} className={KBD_CLASS}>
                              {format(key)}
                            </kbd>
                          ))}
                        </span>
                      ) : item.text ? (
                        <span className="shrink-0 rounded-md border border-line bg-paper/70 px-1.5 py-0.5 text-right text-[10.5px] font-medium text-ink-soft">
                          {item.text}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/55 px-5 py-2.5 text-[11px] text-ink-soft">
          <span>{tip}</span>
          <div className="flex items-center gap-3">
            <span className="tabular-nums">
              {hasFilter ? `${visibleCount} of ${totalCount} shortcuts` : `${totalCount} shortcuts`}
            </span>
            <Dialog.Close asChild>
              <button type="button" className="btn btn-outline px-2.5 py-1 text-[11px]">
                Close <kbd className={KBD_CLASS}>Esc</kbd>
              </button>
            </Dialog.Close>
          </div>
        </div>
        </div>
        </Dialog.Content>
      </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
