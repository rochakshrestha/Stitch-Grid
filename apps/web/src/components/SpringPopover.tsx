import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface SpringPopoverProps {
  open: boolean;
  onClose: () => void;
  /** Direction the popover opens relative to its trigger. */
  placement?: 'up' | 'down' | 'left' | 'right';
  /** Extra classes for the floating panel container (positioning, width, border, bg, padding). */
  className?: string;
  /** Optional inline positioning styles for fixed-coordinate popovers. */
  style?: CSSProperties;
  /** Optional ARIA role for the panel (e.g. 'menu'). */
  role?: string;
  /** Optional ARIA label for the panel. */
  'aria-label'?: string;
  children: ReactNode;
  /** Duration of the exit transition in ms before unmounting. */
  exitDurationMs?: number;
}

/**
 * Floating popover wrapper with CSS spring open and smooth eased close transitions.
 * Keeps the panel mounted during the exit transition so closing animates smoothly.
 */
export function SpringPopover({
  open,
  onClose,
  placement = 'up',
  className,
  style,
  role,
  'aria-label': ariaLabel,
  children,
  exitDurationMs = 190,
}: SpringPopoverProps) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setShown(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setShown(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [open, exitDurationMs]);

  if (!mounted) return null;

  const originCls =
    placement === 'up'
      ? 'origin-bottom-right'
      : placement === 'left'
        ? 'origin-top-right'
        : placement === 'right'
          ? 'origin-top-left'
          : 'origin-top-right';

  const closedTransform =
    placement === 'up'
      ? 'translate-y-2 scale-[0.93]'
      : placement === 'left'
        ? 'translate-x-2 scale-[0.93]'
        : placement === 'right'
          ? '-translate-x-2 scale-[0.93]'
          : '-translate-y-2 scale-[0.93]';

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-30 transition-opacity motion-reduce:transition-none',
          shown ? 'opacity-100 duration-200 ease-out' : 'pointer-events-none opacity-0 duration-160 ease-in',
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role={role}
        aria-label={ariaLabel}
        style={style}
        data-state={shown ? 'open' : 'closed'}
        className={cn(
          'spring-popover z-40 transition-[transform,opacity] will-change-[transform,opacity] motion-reduce:transition-none',
          originCls,
          shown
            ? 'translate-x-0 translate-y-0 scale-100 opacity-100 duration-[300ms] ease-[cubic-bezier(0.22,1.38,0.36,1)]'
            : cn('pointer-events-none opacity-0 duration-[185ms] ease-[cubic-bezier(0.4,0,1,1)]', closedTransform),
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}
