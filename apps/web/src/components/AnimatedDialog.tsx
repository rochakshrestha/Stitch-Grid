import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface AnimatedDialogProps {
  open: boolean;
  onClose: () => void;
  /** Set false while an async action is in flight to block backdrop/Escape closing. */
  canClose?: boolean;
  /** Attach a built-in Escape key listener while open (default true). */
  closeOnEscape?: boolean;
  /** Render into document.body via a React portal (default true). */
  portal?: boolean;
  /** Classes for the fixed viewport container (z-index, padding, alignment). */
  containerClassName?: string;
  /** Classes for the dimming backdrop (color, blur). */
  backdropClassName?: string;
  /** Classes for the dialog panel surface (width, max-height, rounding, border, background, shadow). */
  panelClassName?: string;
  /** ARIA dialog role (default 'dialog'). */
  role?: 'dialog' | 'alertdialog';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Exit animation duration in ms before unmounting (default 190). */
  exitDurationMs?: number;
  children: ReactNode;
}

/**
 * Accessible modal wrapper with smooth spring entrance and eased exit transitions.
 * Keeps the dialog mounted briefly on close so backdrop fade and panel scale/slide animate out cleanly.
 */
export function AnimatedDialog({
  open,
  onClose,
  canClose = true,
  closeOnEscape = true,
  portal = true,
  containerClassName,
  backdropClassName,
  panelClassName,
  role = 'dialog',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
  exitDurationMs = 190,
  children,
}: AnimatedDialogProps) {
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

  useEffect(() => {
    if (!open || !closeOnEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && canClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closeOnEscape, canClose, onClose]);

  if (!mounted) return null;
  if (portal && typeof document === 'undefined') return null;

  const content = (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center p-4',
        !shown && 'pointer-events-none',
        containerClassName,
      )}
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (canClose) onClose();
        }}
        className={cn(
          'absolute inset-0 bg-[#161e24]/45 backdrop-blur-[2px] transition-opacity motion-reduce:transition-none',
          backdropClassName,
          shown ? 'opacity-100 duration-200 ease-out' : 'pointer-events-none opacity-0 duration-160 ease-in',
        )}
      />
      <div
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        data-state={shown ? 'open' : 'closed'}
        className={cn(
          'relative will-change-[transform,opacity] transition-[transform,opacity] motion-reduce:transition-none',
          shown
            ? 'translate-y-0 scale-100 opacity-100 duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
            : 'pointer-events-none translate-y-2 scale-[0.96] opacity-0 duration-[170ms] ease-[cubic-bezier(0.4,0,1,1)]',
          panelClassName,
        )}
      >
        {children}
      </div>
    </div>
  );

  return portal ? createPortal(content, document.body) : content;
}
