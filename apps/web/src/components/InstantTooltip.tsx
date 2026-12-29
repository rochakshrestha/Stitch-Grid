import { useEffect, useState } from 'react';

interface TipState {
  text: string;
  x: number;
  y: number;
  placement: 'top' | 'bottom';
}

/**
 * Displays immediate (0ms delay), viewport-clamped tooltips for any hovered/focused
 * button, link, or control with a `title` attribute (excluding `.qtip`, which renders
 * its own immediate CSS tooltip). Temporarily swaps `title` while hovered so the
 * delayed native browser tooltip never doubles up.
 */
export function InstantTooltipProvider() {
  const [tip, setTip] = useState<TipState | null>(null);

  useEffect(() => {
    let activeEl: HTMLElement | null = null;

    const restoreTitle = (el: HTMLElement | null) => {
      if (!el) return;
      const saved = el.getAttribute('data-sg-title');
      if (saved !== null) {
        el.setAttribute('title', saved);
        el.removeAttribute('data-sg-title');
      }
    };

    const showFor = (el: HTMLElement) => {
      if (el.classList.contains('qtip')) return;
      const text = el.getAttribute('data-sg-title') ?? el.getAttribute('title');
      if (!text || !text.trim()) return;

      if (activeEl && activeEl !== el) restoreTitle(activeEl);
      activeEl = el;
      if (el.hasAttribute('title')) {
        el.setAttribute('data-sg-title', text);
        el.removeAttribute('title');
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const spaceBelow = window.innerHeight - rect.bottom;
      const placement: 'top' | 'bottom' = spaceBelow < 46 ? 'top' : 'bottom';
      const y = placement === 'bottom' ? rect.bottom + 7 : rect.top - 7;
      const rawX = rect.left + rect.width / 2;
      const x = Math.max(12, Math.min(window.innerWidth - 12, rawX));
      setTip({ text: text.trim(), x, y, placement });
    };

    const hide = () => {
      if (activeEl) {
        restoreTitle(activeEl);
        activeEl = null;
      }
      setTip(null);
    };

    const findTarget = (node: EventTarget | null): HTMLElement | null => {
      if (!(node instanceof Element)) return null;
      const el = node.closest('[title], [data-sg-title]') as HTMLElement | null;
      if (!el || el.classList.contains('qtip')) return null;
      return el;
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const target = findTarget(e.target);
      if (target) showFor(target);
      else hide();
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!activeEl) return;
      const related = e.relatedTarget as Node | null;
      if (related && activeEl.contains(related)) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = findTarget(e.target);
      if (target && target.matches(':focus-visible')) showFor(target);
    };

    const onPointerDown = () => hide();
    const onScroll = () => hide();

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', hide);

    return () => {
      hide();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[220] max-w-[260px] rounded-lg bg-[#161e24] px-2.5 py-1.5 text-[11px] font-semibold leading-snug text-[#f7f4ec] shadow-[0_10px_24px_-8px_rgba(10,20,20,0.55)]"
      style={{
        left: tip.x,
        top: tip.y,
        transform: tip.placement === 'bottom' ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
    >
      {tip.text}
    </div>
  );
}
