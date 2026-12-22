import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    if (!open) return;
    const el = menuRef.current;
    const margin = 10;
    const w = el?.offsetWidth ?? 240;
    const h = el?.offsetHeight ?? 320;
    const maxLeft = Math.max(margin, window.innerWidth - w - margin);
    const maxTop = Math.max(margin, window.innerHeight - h - margin);
    setPos({
      left: Math.min(Math.max(x, margin), maxLeft),
      top: Math.min(Math.max(y, margin), maxTop),
    });
  }, [open, x, y, entries.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onScrollOrResize = () => onClose();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[70]"
        onMouseDown={(e) => {
          e.preventDefault();
          onClose();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label={title ? `${title} actions` : 'Canvas actions'}
        style={{ left: pos.left, top: pos.top }}
        onContextMenu={(e) => e.preventDefault()}
        className="animate-pop fixed z-[71] max-h-[calc(100dvh-20px)] w-[248px] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop"
      >
        {(title || subtitle) && (
          <div className="mb-1 flex items-center justify-between gap-2 border-b border-line/80 px-2.5 pt-1 pb-2">
            <span className="truncate text-[11.5px] font-semibold text-ink tabular-nums">{title}</span>
            {subtitle && <span className="shrink-0 text-[10.5px] font-medium text-ink-soft tabular-nums">{subtitle}</span>}
          </div>
        )}

        <div className="space-y-0.5">
          {entries.map((entry) => {
            if (entry.kind === 'separator') {
              return <div key={entry.id} role="separator" className="my-1 h-px bg-line" />;
            }
            if (entry.kind === 'label') {
              return (
                <div key={entry.id} className="px-2.5 pt-1.5 pb-0.5 text-[10.5px] font-semibold tracking-wide text-ink-soft">
                  {entry.text}
                </div>
              );
            }
            const Icon = entry.icon;
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                disabled={entry.disabled}
                onClick={() => {
                  if (entry.disabled) return;
                  onClose();
                  entry.onSelect();
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40 disabled:cursor-not-allowed disabled:opacity-35',
                  entry.danger
                    ? 'text-coral-dark hover:bg-coral-soft'
                    : 'text-ink hover:bg-paper',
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
                  <span className="shrink-0 text-[10.5px] font-medium text-ink-soft/80 tabular-nums">{entry.shortcut}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
