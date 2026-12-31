import * as ContextMenu from '@radix-ui/react-context-menu';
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
 * Canvas right-click menu powered by Radix ContextMenu: roving keyboard focus,
 * typeahead, collision-aware positioning, focus restoration and portal layering.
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
  return (
    <ContextMenu.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <ContextMenu.Trigger asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: x, top: y, width: 1, height: 1, pointerEvents: 'none' }}
        />
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          aria-label={title ? `${title} actions` : 'Canvas actions'}
          collisionPadding={10}
          sideOffset={0}
          align="start"
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="animate-pop z-[71] max-h-[calc(100dvh-20px)] w-[248px] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop outline-none"
        >
          {(title || subtitle) && (
            <ContextMenu.Label className="mb-1 flex items-center justify-between gap-2 border-b border-line/80 px-2.5 pt-1 pb-2">
              <span className="truncate text-[11.5px] font-semibold text-ink tabular-nums">{title}</span>
              {subtitle && (
                <span className="shrink-0 text-[10.5px] font-medium text-ink-soft tabular-nums">{subtitle}</span>
              )}
            </ContextMenu.Label>
          )}

          <div className="space-y-0.5">
            {entries.map((entry) => {
              if (entry.kind === 'separator') {
                return <ContextMenu.Separator key={entry.id} className="my-1 h-px bg-line" />;
              }
              if (entry.kind === 'label') {
                return (
                  <ContextMenu.Label
                    key={entry.id}
                    className="px-2.5 pt-1.5 pb-0.5 text-[10.5px] font-semibold tracking-wide text-ink-soft"
                  >
                    {entry.text}
                  </ContextMenu.Label>
                );
              }
              const Icon = entry.icon;
              return (
                <ContextMenu.Item
                  key={entry.id}
                  disabled={entry.disabled}
                  onSelect={() => {
                    if (entry.disabled) return;
                    onClose();
                    entry.onSelect();
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium outline-none transition select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-35 data-[highlighted]:bg-paper focus-visible:ring-2 focus-visible:ring-teal/40',
                    entry.danger ? 'text-coral-dark data-[highlighted]:bg-coral-soft' : 'text-ink',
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
                </ContextMenu.Item>
              );
            })}
          </div>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
