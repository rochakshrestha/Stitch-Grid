import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface ResizeHandleProps {
  /** Which edge of the panel the handle sits on. 'left' widens when dragged left; 'right' widens when dragged right. */
  side: 'left' | 'right';
  width: number;
  minWidth: number;
  maxWidth: number;
  defaultWidth: number;
  onWidthChange: (width: number) => void;
  label?: string;
  className?: string;
  onDraggingChange?: (dragging: boolean) => void;
}

/** Accessible drag-to-resize splitter for desktop sidebars. Double-click resets width. */
export function ResizeHandle({
  side,
  width,
  minWidth,
  maxWidth,
  defaultWidth,
  onWidthChange,
  label = 'Resize sidebar',
  className,
  onDraggingChange,
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; w: number } | null>(null);

  const clamp = (w: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(w)));

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      title={`${label} (drag or double-click to reset)`}
      onDoubleClick={() => onWidthChange(defaultWidth)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onWidthChange(clamp(width + (side === 'left' ? 12 : -12)));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onWidthChange(clamp(width + (side === 'left' ? -12 : 12)));
        }
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        startRef.current = { x: e.clientX, w: width };
        setDragging(true);
        onDraggingChange?.(true);
      }}
      onPointerMove={(e) => {
        const s = startRef.current;
        if (!s) return;
        const delta = e.clientX - s.x;
        const next = side === 'left' ? s.w - delta : s.w + delta;
        onWidthChange(clamp(next));
      }}
      onPointerUp={(e) => {
        if (startRef.current) {
          startRef.current = null;
          setDragging(false);
          onDraggingChange?.(false);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            /* ignore */
          }
        }
      }}
      onPointerCancel={() => {
        startRef.current = null;
        setDragging(false);
        onDraggingChange?.(false);
      }}
      className={cn(
        'group relative hidden w-1.5 shrink-0 cursor-col-resize touch-none select-none items-center justify-center transition-colors focus-visible:outline-none lg:flex',
        dragging ? 'bg-teal/15' : 'bg-transparent hover:bg-teal/10',
        className,
      )}
    >
      <span
        className={cn(
          'h-full w-px transition-colors',
          dragging
            ? 'w-[2px] bg-teal'
            : 'bg-transparent group-hover:bg-teal/60 group-focus-visible:w-[2px] group-focus-visible:bg-teal',
        )}
        aria-hidden="true"
      />
    </div>
  );
}
