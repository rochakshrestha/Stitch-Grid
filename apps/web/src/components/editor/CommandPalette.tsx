import { useEffect, useMemo, useState } from 'react';
import { Command, useCommandState } from 'cmdk';
import { CornerDownLeft, Search, X } from 'lucide-react';

function FilteredActionCount({ total }: { total: number }) {
  const count = useCommandState((state) => state.filtered.count);
  return (
    <span className="tabular-nums">
      {count === total ? `${total} actions` : `${count} of ${total} matching`}
    </span>
  );
}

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

/**
 * Accessible quick-action palette backed by cmdk's Radix dialog:
 * built-in fuzzy scoring, roving keyboard navigation, focus trap and Escape handling.
 */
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

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, CommandItem[]>();
    for (const item of items) {
      let rows = map.get(item.group);
      if (!rows) {
        rows = [];
        map.set(item.group, rows);
        order.push(item.group);
      }
      rows.push(item);
    }
    return order.map((name) => ({ name, rows: map.get(name)! }));
  }, [items]);

  return (
    <Command.Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      label="Quick actions"
      loop
      overlayClassName="fixed inset-0 z-50 bg-forest/45 backdrop-blur-xs"
      contentClassName="fixed top-[10vh] left-1/2 z-50 flex max-h-[72vh] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-line-strong bg-white shadow-pop sm:top-[12vh]"
    >
      <div className="flex items-center gap-2.5 border-b border-line bg-cream/70 px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-teal" />
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder="Search tools, transforms, layers, exports…"
          className="w-full bg-transparent text-sm font-medium text-ink outline-none placeholder:text-ink-soft/65"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-soft hover:bg-paper hover:text-ink"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <kbd className="hidden rounded-md border border-line-strong bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-soft sm:inline">
          Esc
        </kbd>
      </div>

      <Command.List className="thin-scroll flex-1 overflow-y-auto p-2">
        <Command.Empty className="py-10 text-center">
          <p className="font-display text-base font-semibold text-ink">No matching action</p>
          <p className="mt-1 text-xs text-ink-soft">Try searching for “mirror”, “make”, “export”, or “layer”.</p>
        </Command.Empty>

        {groups.map((group) => (
          <Command.Group
            key={group.name}
            heading={group.name}
            className="mb-2 last:mb-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:tracking-[0.09em] [&_[cmdk-group-heading]]:text-ink-soft [&_[cmdk-group-heading]]:uppercase"
          >
            <div className="space-y-0.5">
              {group.rows.map((item) => {
                const Icon = item.icon;
                return (
                  <Command.Item
                    key={item.id}
                    value={`${item.id} ${item.label} ${item.group} ${item.description ?? ''} ${item.keywords ?? ''} ${item.shortcut ?? ''}`}
                    keywords={[item.label, item.group, item.description ?? '', item.keywords ?? '', item.shortcut ?? '']}
                    onSelect={() => {
                      onClose();
                      item.onSelect();
                    }}
                    className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-ink transition outline-none data-[selected=true]:bg-teal-soft data-[selected=true]:text-forest"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-cream text-ink-soft group-data-[selected=true]:border-teal/30 group-data-[selected=true]:bg-white group-data-[selected=true]:text-teal-dark">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                          <span className="truncate">{item.label}</span>
                          {item.active && (
                            <span className="rounded bg-teal px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-white uppercase">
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
                        <kbd className="rounded-md border border-line-strong bg-cream px-1.5 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap text-ink-soft group-data-[selected=true]:border-teal/35 group-data-[selected=true]:bg-white group-data-[selected=true]:text-teal-dark">
                          {item.shortcut}
                        </kbd>
                      )}
                      <CornerDownLeft className="hidden h-3.5 w-3.5 text-teal-dark group-data-[selected=true]:block" />
                    </div>
                  </Command.Item>
                );
              })}
            </div>
          </Command.Group>
        ))}
      </Command.List>

      <div className="flex items-center justify-between border-t border-line bg-paper/45 px-4 py-2 text-[11px] text-ink-soft">
        <span className="flex items-center gap-2">
          <span>↑↓ navigate</span>
          <span>·</span>
          <span>Home/End</span>
          <span>·</span>
          <span>↵ run</span>
        </span>
        <FilteredActionCount total={items.length} />
      </div>
    </Command.Dialog>
  );
}
