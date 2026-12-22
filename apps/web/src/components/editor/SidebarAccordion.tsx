import { useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SidebarAccordion({
  storageKey,
  title,
  icon: Icon,
  badge,
  defaultOpen = false,
  children,
}: {
  storageKey: string;
  title: string;
  icon?: LucideIcon;
  badge?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const key = `stitchgrid.accordion.${storageKey}`;
  const [open, setOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return defaultOpen;
    try {
      const saved = window.localStorage.getItem(key);
      return saved === null ? defaultOpen : saved === '1';
    } catch {
      return defaultOpen;
    }
  });

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(key, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  };

  return (
    <section className="border-b border-line">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-semibold text-ink transition hover:bg-paper/70 cursor-pointer"
      >
        <span className="flex min-w-0 items-center gap-2">
          {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-teal" />}
          <span className="truncate">{title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {badge && <span className="rounded-full bg-ink/6 px-2 py-0.5 text-[10px] font-semibold text-ink-soft">{badge}</span>}
          <ChevronDown className={cn('h-3.5 w-3.5 text-ink-soft transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {open && <div className="border-t border-line/60 bg-cream/60">{children}</div>}
    </section>
  );
}
