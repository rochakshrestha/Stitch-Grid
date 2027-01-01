import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import * as Popover from '@radix-ui/react-popover';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ContextMenuEntry =
  | { kind: 'separator'; id: string }
  | { kind: 'label'; id: string; text: string }
  | {
      kind: 'item';
      id: string;
      label: string;
      icon: LucideIcon;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      accent?: 'teal' | 'coral';
      onSelect: () => void;
    };

/**
 * Canvas right-click menu anchored at pointer `(x, y)` via Radix Popover.Anchor:
 * viewport collision-aware positioning, roving keyboard focus, typeahead, outside-click & Escape handling.
 */
export function CanvasContextMenu({
  open,
  x,
  y,
  title,
  subtitle,
  entries,
  onClose,
}: {
  open: boolean;
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  entries: ContextMenuEntry[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: '', timer: null });

  const enabledItems = entries.filter(
    (entry): entry is Extract<ContextMenuEntry, { kind: 'item' }> =>
      entry.kind === 'item' && !entry.disabled,
  );

  const focusItemById = useCallback((id: string | undefined) => {
    if (!id) return;
    setActiveId(id);
    const el = menuRef.current?.querySelector<HTMLButtonElement>(`[data-menu-item-id="${CSS.escape(id)}"]`);
    el?.focus();
  }, []);

  useEffect(() => {
    if (!open) {
      setActiveId(null);
      return;
    }
    setActiveId(enabledItems[0]?.id ?? null);
  }, [open, x, y]);

  useEffect(() => {
    return () => {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer);
      }
    };
  }, []);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (enabledItems.length === 0) return;
    const currentIndex = enabledItems.findIndex((item) => item.id === activeId);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = enabledItems[(currentIndex + 1 + enabledItems.length) % enabledItems.length];
      focusItemById(next?.id);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = enabledItems[(currentIndex - 1 + enabledItems.length) % enabledItems.length];
      focusItemById(prev?.id);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      focusItemById(enabledItems[0]?.id);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      focusItemById(enabledItems[enabledItems.length - 1]?.id);
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const char = event.key.toLowerCase();
      const ta = typeaheadRef.current;
      ta.buffer += char;
      if (ta.timer !== null) window.clearTimeout(ta.timer);
      ta.timer = window.setTimeout(() => {
        ta.buffer = '';
        ta.timer = null;
      }, 500);
      const match =
        enabledItems.find((item) => item.label.toLowerCase().startsWith(ta.buffer)) ??
        enabledItems.find((item) => item.label.toLowerCase().startsWith(char));
      if (match) {
        event.preventDefault();
        focusItemById(match.id);
      }
    }
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Popover.Anchor asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: x, top: y, width: 1, height: 1, pointerEvents: 'none' }}
        />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={menuRef}
          role="menu"
          aria-label={title ? `${title} actions` : 'Canvas actions'}
          side="right"
          sideOffset={2}
          align="start"
          collisionPadding={10}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onKeyDown={handleMenuKeyDown}
          onContextMenu={(event) => event.preventDefault()}
          className="context-menu-popover z-[71] max-h-[calc(100dvh-20px)] w-[248px] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop outline-none"
        >
          {(title || subtitle) && (
            <div className="mb-1 flex items-center justify-between gap-2 border-b border-line/80 px-2.5 pt-1 pb-2">
              <span className="truncate text-[11.5px] font-semibold text-ink tabular-nums">{title}</span>
              {subtitle && (
                <span className="shrink-0 text-[10.5px] font-medium text-ink-soft tabular-nums">{subtitle}</span>
              )}
            </div>
          )}

          <div className="space-y-0.5">
            {entries.map((entry) => {
              if (entry.kind === 'separator') {
                return <div key={entry.id} role="separator" className="my-1 h-px bg-line" />;
              }
              if (entry.kind === 'label') {
                return (
                  <div
                    key={entry.id}
                    className="px-2.5 pt-1.5 pb-0.5 text-[10.5px] font-semibold tracking-wide text-ink-soft"
                  >
                    {entry.text}
                  </div>
                );
              }
              const Icon = entry.icon;
              const isHighlighted = activeId === entry.id && !entry.disabled;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  data-menu-item-id={entry.id}
                  disabled={entry.disabled}
                  onMouseEnter={() => {
                    if (!entry.disabled) setActiveId(entry.id);
                  }}
                  onClick={() => {
                    if (entry.disabled) return;
                    onClose();
                    entry.onSelect();
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium outline-none transition select-none disabled:cursor-not-allowed disabled:opacity-35 focus-visible:ring-2 focus-visible:ring-teal/40',
                    entry.danger
                      ? cn('text-coral-dark', isHighlighted && 'bg-coral-soft')
                      : cn('text-ink', isHighlighted && 'bg-paper'),
                  )}
                >
                  <Icon
                    className={cn(
                      'h-[15px] w-[15px] shrink-0',
                      entry.danger
                        ? 'text-coral-dark'
                        : entry.accent === 'teal'
                          ? 'text-teal-dark'
                          : entry.accent === 'coral'
                            ? 'text-coral-dark'
                            : 'text-ink-soft',
                    )}
                    strokeWidth={2.1}
                  />
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {entry.shortcut && (
                    <span className="shrink-0 text-[10.5px] font-medium text-ink-soft/80 tabular-nums">
                      {entry.shortcut}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
