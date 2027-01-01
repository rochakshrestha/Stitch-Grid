import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface SmoothCollapseProps {
  open: boolean;
  /** Defer mounting children until first expanded (useful for heavy previews/fetches). */
  lazy?: boolean;
  className?: string;
  children: ReactNode;
}

/** Smooth CSS grid-row + opacity + subtle vertical slide collapse/expand container. */
export function SmoothCollapse({ open, lazy = false, className, children }: SmoothCollapseProps) {
  const [hasOpened, setHasOpened] = useState(open);

  useEffect(() => {
    if (open) setHasOpened(true);
  }, [open]);

  const shouldRender = !lazy || open || hasOpened;

  return (
    <div
      aria-hidden={!open}
      className={cn(
        'grid transition-[grid-template-rows,opacity,visibility] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
        open ? 'visible grid-rows-[1fr] opacity-100' : 'pointer-events-none invisible grid-rows-[0fr] opacity-0',
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div
          className={cn(
            'transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            open ? 'translate-y-0' : '-translate-y-1',
            className,
          )}
        >
          {shouldRender ? children : null}
        </div>
      </div>
    </div>
  );
}
