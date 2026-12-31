import { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useFormatForDisplay, useHotkey } from '@tanstack/react-hotkeys';
import type { ShortcutGroup } from '@/lib/shortcuts';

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

/** Reusable keyboard-shortcut and gesture cheat sheet. Opens with `?` and closes with `?` or Escape. */
export function ShortcutsHelpDialog({
  open,
  onClose,
  groups,
  title = 'Keyboard & pointer shortcuts',
  subtitle = 'Everything you can do without reaching for a menu.',
  tip = 'Tip: hold Shift with arrow keys to move a selection five cells at a time.',
}: ShortcutsHelpDialogProps) {
  const format = useFormatForDisplay();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  useHotkey('?', onClose, { enabled: open, ignoreInputs: true });
  useHotkey(
    'Mod+/',
    (e) => {
      e.preventDefault();
      onClose();
    },
    { enabled: open, ignoreInputs: false, conflictBehavior: 'allow' },
  );

  // Close on Escape directly: the hotkey library intentionally yields Escape to ARIA dialogs.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  // Move focus into the dialog, trap Tab, and restore focus to the trigger on close.
  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialogRef.current;
    node?.focus();
    const focusables = () => {
      if (!node) return [];
      return Array.from(
        node.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (list.length === 0) {
        e.preventDefault();
        node?.focus();
        return;
      }
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === node || !node?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      restoreFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0 bg-ink/45 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-pop relative flex max-h-[94dvh] w-full max-w-[min(1320px,96vw)] flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop outline-none"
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
              <h2 className="mt-0.5 font-display text-xl font-semibold">{title}</h2>
              <p className="text-xs text-ink-soft">{subtitle}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close shortcuts">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className={
            'thin-scroll grid gap-x-5 gap-y-3 overflow-y-auto p-4 sm:grid-cols-2 sm:p-5 ' +
            (groups.length >= 5 ? 'lg:grid-cols-3 xl:grid-cols-5' : groups.length >= 3 ? 'lg:grid-cols-3' : '')
          }
        >
          {groups.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-[10.5px] font-semibold tracking-[0.1em] text-ink-soft uppercase">{group.title}</h3>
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

        <div className="flex items-center justify-between gap-3 border-t border-line bg-paper/55 px-5 py-2.5 text-[11px] text-ink-soft">
          <span>{tip}</span>
          <button type="button" onClick={onClose} className="btn btn-outline px-2.5 py-1 text-[11px]">
            Close <kbd className={KBD_CLASS}>Esc</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
