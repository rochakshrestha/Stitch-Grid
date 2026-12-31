import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  description?: string;
  icon: typeof Search;
  shortcut?: string;
  keywords?: string;
  active?: boolean;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setSelectedIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      window.clearTimeout(t);
      restoreFocusRef.current?.focus?.();
    };
  }, [open]);

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return items;
    return items.filter((item) => {
      const hay = `${item.label} ${item.group} ${item.description ?? ''} ${item.keywords ?? ''} ${item.shortcut ?? ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Keep active row scrolled into view during keyboard navigation
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-cmd-index="${selectedIndex}"]`) as HTMLElement | null;
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (query.trim().length > 0) {
          setQuery('');
          inputRef.current?.focus();
          return;
        }
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((idx) => (filtered.length === 0 ? 0 : (idx + 1) % filtered.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((idx) => (filtered.length === 0 ? 0 : (idx - 1 + filtered.length) % filtered.length));
        return;
      }
      if (e.key === 'Home') {
        if (filtered.length === 0) return;
        e.preventDefault();
        setSelectedIndex(0);
        return;
      }
      if (e.key === 'End') {
        if (filtered.length === 0) return;
        e.preventDefault();
        setSelectedIndex(filtered.length - 1);
        return;
      }
      if (e.key === 'Enter') {
        const chosen = filtered[selectedIndex];
        if (!chosen) return;
        e.preventDefault();
        onClose();
        chosen.onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, filtered, selectedIndex, onClose, query]);

  if (!open) return null;

  // Group while preserving filtered order
  const groups: Array<{ name: string; rows: Array<{ item: CommandItem; index: number }> }> = [];
  const groupMap = new Map<string, Array<{ item: CommandItem; index: number }>>();
  filtered.forEach((item, index) => {
    let rows = groupMap.get(item.group);
    if (!rows) {
      rows = [];
      groupMap.set(item.group, rows);
      groups.push({ name: item.group, rows });
    }
    rows.push({ item, index });
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-forest/45 p-3 pt-[10vh] backdrop-blur-xs sm:p-5 sm:pt-[12vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick actions"
    >
      <div
        className="animate-pop flex max-h-[72vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line-strong bg-white shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search header */}
        <div className="flex items-center gap-2.5 border-b border-line bg-cream/70 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-teal" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools, transforms, layers, exports…"
            aria-label="Search quick actions"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={filtered[selectedIndex] ? `cmd-opt-${filtered[selectedIndex]!.id}` : undefined}
            className="w-full bg-transparent text-sm font-medium text-ink outline-none placeholder:text-ink-soft/65"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-paper hover:text-ink cursor-pointer"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-line-strong bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-soft sm:inline">
            Esc
          </kbd>
        </div>

        {/* Results list */}
        <div ref={listRef} id="command-palette-listbox" role="listbox" aria-label="Quick actions" className="thin-scroll flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center">
              <p className="font-display text-base font-semibold text-ink">No matching action</p>
              <p className="mt-1 text-xs text-ink-soft">Try searching for “mirror”, “make”, “export”, or “layer”.</p>
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.name} className="mb-2 last:mb-0">
                <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-bold tracking-[0.09em] text-ink-soft uppercase">
                  {g.name}
                </div>
                <div className="space-y-0.5">
                  {g.rows.map(({ item, index }) => {
                    const Icon = item.icon;
                    const selected = index === selectedIndex;
                    return (
                      <button
                        key={item.id}
                        id={`cmd-opt-${item.id}`}
                        role="option"
                        aria-selected={selected}
                        data-cmd-index={index}
                        type="button"
                        onMouseEnter={() => setSelectedIndex(index)}
                        onClick={() => {
                          onClose();
                          item.onSelect();
                        }}
                        className={cn(
                          'flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition cursor-pointer',
                          selected ? 'bg-teal-soft text-forest' : 'text-ink hover:bg-paper/70',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={cn(
                              'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                              selected
                                ? 'border-teal/30 bg-white text-teal-dark'
                                : 'border-line bg-cream text-ink-soft',
                            )}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                              <span className="truncate">{item.label}</span>
                              {item.active && (
                                <span className="rounded bg-teal px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                                  On
                                </span>
                              )}
                            </div>
                            {item.description && (
                              <div className="truncate text-[11px] text-ink-soft">{item.description}</div>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.shortcut && (
                            <kbd
                              className={cn(
                                'rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap',
                                selected
                                  ? 'border-teal/35 bg-white text-teal-dark'
                                  : 'border-line-strong bg-cream text-ink-soft',
                              )}
                            >
                              {item.shortcut}
                            </kbd>
                          )}
                          {selected && <CornerDownLeft className="h-3.5 w-3.5 text-teal-dark" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer hint */}
        <div className="flex items-center justify-between border-t border-line bg-paper/45 px-4 py-2 text-[11px] text-ink-soft">
          <span className="flex items-center gap-2">
            <span>↑↓ navigate</span>
            <span>·</span>
            <span>Home/End</span>
            <span>·</span>
            <span>↵ run</span>
          </span>
          <span className="tabular-nums">{filtered.length} actions</span>
        </div>
      </div>
    </div>
  );
}
