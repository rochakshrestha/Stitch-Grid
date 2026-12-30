import { useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { SmoothCollapse } from '@/components/SmoothCollapse';
import { cn } from '@/lib/utils';

interface SidebarAccordionProps {
  /** Stable key used to remember open/closed state in localStorage. */
  storageKey: string;
  title: string;
  icon: LucideIcon;
  badge?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function SidebarAccordion({ storageKey, title, icon: Icon, badge, defaultOpen = false, children }: SidebarAccordionProps) {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(`stitchgrid:sidebar-section:${storageKey}`);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      /* ignore */
    }
    return defaultOpen;
  });

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(`stitchgrid:sidebar-section:${storageKey}`, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  return (
    <section className="border-b border-line last:border-b-0">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-white/40 cursor-pointer"
      >
        <Icon className="h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.1} />
        <span className="flex-1 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">{title}</span>
        {badge !== undefined && (
          <span className="max-w-[110px] truncate rounded-full bg-ink/6 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft">
            {badge}
          </span>
        )}
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-ink-soft transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]',
            open && 'rotate-180',
          )}
          strokeWidth={2.2}
        />
      </button>
      <SmoothCollapse open={open} className="px-3 pb-3">
        {children}
      </SmoothCollapse>
    </section>
  );
}
