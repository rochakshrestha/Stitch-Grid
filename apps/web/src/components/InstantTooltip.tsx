import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface TipState {
  text: string;
  /** Horizontal center of the hovered control. */
  anchorX: number;
  anchorTop: number;
  anchorBottom: number;
  placement: 'top' | 'bottom';
}

function TooltipBubble({ tip }: { tip: TipState }) {
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 8;
    const gap = 7;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(margin, Math.min(vw - margin - w, tip.anchorX - w / 2));

    let top: number;
    if (tip.placement === 'bottom') {
      top = tip.anchorBottom + gap;
      if (top + h > vh - margin) {
        const above = tip.anchorTop - gap - h;
        top = above >= margin ? above : Math.max(margin, vh - margin - h);
      }
    } else {
      top = tip.anchorTop - gap - h;
      if (top < margin) {
        const below = tip.anchorBottom + gap;
        top = below + h <= vh - margin ? below : Math.max(margin, vh - margin - h);
      }
    }
    top = Math.max(margin, Math.min(vh - margin - h, top));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [tip]);

  return (
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed z-[220] max-w-[min(260px,calc(100vw-16px))] rounded-lg bg-[#161e24] px-2.5 py-1.5 text-[11px] font-semibold leading-snug text-[#f7f4ec] shadow-[0_10px_24px_-8px_rgba(10,20,20,0.55)]"
      style={{ left: 0, top: 0 }}
    >
      {tip.text}
    </div>
  );
}

/**
 * Displays immediate (0ms delay), viewport-clamped tooltips for any hovered/focused
 * button, link, or control with a `title` or `data-tip` attribute. Holding Alt/Option
 * swaps to `data-alt-tip` when present. Temporarily swaps `title` while hovered so the
 * delayed native browser tooltip never doubles up.
 */
export function InstantTooltipProvider() {
  const [tip, setTip] = useState<TipState | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const altHeldRef = useRef(false);

  useEffect(() => {
    const restoreTitle = (el: HTMLElement | null) => {
      if (!el) return;
      const saved = el.getAttribute('data-sg-title');
      if (saved !== null) {
        el.setAttribute('title', saved);
        el.removeAttribute('data-sg-title');
      }
    };

    const showFor = (el: HTMLElement, altHeld = altHeldRef.current) => {
      const baseText = el.getAttribute('data-tip') ?? el.getAttribute('data-sg-title') ?? el.getAttribute('title') ?? '';
      const altText = el.getAttribute('data-alt-tip') ?? '';
      const text = (altHeld && altText.trim() ? `${baseText} · ${altText}` : baseText).trim();
      if (!text) return;

      if (activeElRef.current && activeElRef.current !== el) restoreTitle(activeElRef.current);
      activeElRef.current = el;
      if (el.hasAttribute('title')) {
        el.setAttribute('data-sg-title', el.getAttribute('title') ?? '');
        el.removeAttribute('title');
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const spaceBelow = window.innerHeight - rect.bottom;
      const placement: 'top' | 'bottom' = spaceBelow < 46 ? 'top' : 'bottom';
      setTip({
        text,
        anchorX: rect.left + rect.width / 2,
        anchorTop: rect.top,
        anchorBottom: rect.bottom,
        placement,
      });
    };

    const hide = () => {
      if (activeElRef.current) {
        restoreTitle(activeElRef.current);
        activeElRef.current = null;
      }
      setTip(null);
    };

    const findTarget = (node: EventTarget | null): HTMLElement | null => {
      if (!(node instanceof Element)) return null;
      return node.closest('[title], [data-tip], [data-sg-title]') as HTMLElement | null;
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      altHeldRef.current = e.altKey;
      const target = findTarget(e.target);
      if (target) showFor(target, e.altKey);
      else hide();
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!activeElRef.current) return;
      const related = e.relatedTarget as Node | null;
      if (related && activeElRef.current.contains(related)) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = findTarget(e.target);
      if (!target) return;
      try {
        if (target.matches(':focus-visible')) showFor(target);
      } catch {
        // Older WebKit can throw SyntaxError on :focus-visible
      }
    };

    const isAltKey = (e: KeyboardEvent) =>
      e.key === 'Alt' ||
      e.key === 'Option' ||
      e.code === 'AltLeft' ||
      e.code === 'AltRight' ||
      (typeof e.getModifierState === 'function' && e.getModifierState('Alt'));

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isAltKey(e)) return;
      altHeldRef.current = true;
      if (activeElRef.current) showFor(activeElRef.current, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!isAltKey(e)) return;
      altHeldRef.current = false;
      if (activeElRef.current) showFor(activeElRef.current, false);
    };

    const onPointerDown = () => hide();
    const onScroll = () => hide();
    const onBlur = () => {
      altHeldRef.current = false;
      hide();
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', onBlur);

    return () => {
      hide();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  if (!tip) return null;

  return <TooltipBubble tip={tip} />;
}
