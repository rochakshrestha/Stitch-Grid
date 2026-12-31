/**
 * Tablet/stylus input policy: pointer ownership, pen-first palm rejection, and
 * coalesced-event extraction shared by the drawing canvas and its tests.
 */

export type PointerKind = 'pen' | 'touch' | 'mouse';

/** Ignore touches for this long after any pen event (palm resting / hand down). */
export const PEN_TOUCH_GRACE_MS = 600;

/** Contact width/height (CSS px) at or above which a touch is treated as palm-sized. */
export const PALM_CONTACT_SIZE = 45;

export interface PointerLike {
  pointerId: number;
  pointerType?: string;
  width?: number;
  height?: number;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
  clientX?: number;
  clientY?: number;
}

export interface BeginOptions {
  now: number;
  /** Whether finger/touch input is allowed to ink on the canvas. */
  allowTouchInk: boolean;
  graceMs?: number;
}

export type BeginResult = 'started' | 'replaced' | false;

export function pointerKind(pointerType: string | undefined): PointerKind {
  if (pointerType === 'pen') return 'pen';
  if (pointerType === 'touch') return 'touch';
  return 'mouse';
}

export function isPalmSizedContact(e: PointerLike): boolean {
  return (e.width ?? 0) >= PALM_CONTACT_SIZE || (e.height ?? 0) >= PALM_CONTACT_SIZE;
}

/**
 * Tracks which pointer owns the current drag/ink gesture.
 * - Only one pointer can own an interaction at a time.
 * - Touch input is rejected while a pen is active, shortly after pen activity,
 *   when it looks palm-sized, or when finger drawing is disabled.
 * - A pen landing during a finger/touch gesture preempts the touch gesture.
 */
export class PointerOwnership {
  private activeId: number | null = null;
  private activeType: PointerKind | null = null;
  private lastPenAt = -Infinity;

  get activePointerId(): number | null {
    return this.activeId;
  }

  get activePointerType(): PointerKind | null {
    return this.activeType;
  }

  get hasActive(): boolean {
    return this.activeId !== null;
  }

  /** Record any pen activity (including hover) for the palm-rejection grace window. */
  observe(e: PointerLike, now: number): void {
    if (pointerKind(e.pointerType) === 'pen') {
      this.lastPenAt = now;
    }
  }

  isPenRecent(now: number, graceMs = PEN_TOUCH_GRACE_MS): boolean {
    return now - this.lastPenAt < graceMs;
  }

  canBegin(e: PointerLike, opts: BeginOptions): boolean {
    const kind = pointerKind(e.pointerType);
    // Pen preempts an in-flight touch gesture.
    if (this.activeId !== null) {
      return kind === 'pen' && this.activeType === 'touch';
    }
    if (kind === 'pen' || kind === 'mouse') return true;
    if (!opts.allowTouchInk) return false;
    if (this.isPenRecent(opts.now, opts.graceMs ?? PEN_TOUCH_GRACE_MS)) return false;
    if (isPalmSizedContact(e)) return false;
    return true;
  }

  begin(e: PointerLike, opts: BeginOptions): BeginResult {
    if (!this.canBegin(e, opts)) return false;
    const kind = pointerKind(e.pointerType);
    const replaced = this.activeId !== null;
    if (kind === 'pen') this.lastPenAt = opts.now;
    this.activeId = e.pointerId;
    this.activeType = kind;
    return replaced ? 'replaced' : 'started';
  }

  owns(e: Pick<PointerLike, 'pointerId'>): boolean {
    return this.activeId !== null && e.pointerId === this.activeId;
  }

  end(e: Pick<PointerLike, 'pointerId'>): boolean {
    if (!this.owns(e)) return false;
    this.activeId = null;
    this.activeType = null;
    return true;
  }

  cancel(): void {
    this.activeId = null;
    this.activeType = null;
  }
}

/**
 * Return the coalesced samples for a pointermove event, synchronously during
 * dispatch. Falls back to the raw event when the API is missing or returns an
 * empty list (synthetic events, some browsers).
 */
export function coalescedPointerSamples<T extends PointerLike>(
  event: T,
  getCoalescedEvents?: (this: T) => T[],
): T[] {
  if (typeof getCoalescedEvents === 'function') {
    try {
      const samples = getCoalescedEvents.call(event);
      if (samples && samples.length > 0) return samples;
    } catch {
      /* fall through to the raw event */
    }
  }
  return [event];
}
