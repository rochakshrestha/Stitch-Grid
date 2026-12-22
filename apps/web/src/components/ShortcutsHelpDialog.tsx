import { X } from 'lucide-react';
import type { ShortcutGroup } from '@/lib/shortcuts';

export function ShortcutsHelpDialog({
  open,
  onClose,
  groups,
  subtitle,
}: {
  open: boolean;
  onClose: () => void;
  groups: ShortcutGroup[];
  subtitle?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="card max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6 shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold">Keyboard shortcuts</h2>
            {subtitle && <p className="mt-1 text-xs text-ink-soft">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          {groups.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-[11px] font-bold tracking-[0.1em] text-coral uppercase">{group.title}</h3>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li key={item.label} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-ink-soft">{item.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd key={k} className="rounded border border-line-strong bg-paper px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
