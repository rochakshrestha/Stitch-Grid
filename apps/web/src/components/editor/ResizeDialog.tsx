import { useEffect, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Frame, X } from 'lucide-react';
import type { ChartOp, ChartRecord } from '@stitchgrid/core';

interface ResizeDialogProps {
  open: boolean;
  onClose: () => void;
  doc: ChartRecord;
  onApply: (ops: ChartOp[], label: string) => void;
}

const MAX = 200;

function parseIntStrict(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) ? n : null;
}

function SpaceButton({
  icon: Icon,
  label,
  ariaLabel,
  hint,
  disabled,
  onClick,
}: {
  icon: typeof ArrowLeft;
  label: string;
  ariaLabel?: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={hint ?? ariaLabel ?? label}
      aria-label={ariaLabel ?? label}
      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-white px-2.5 py-2 text-[12px] font-semibold whitespace-nowrap text-ink transition hover:border-ink/40 hover:bg-paper disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-soft" strokeWidth={2.3} />
      <span>{label}</span>
    </button>
  );
}

export function ResizeDialog({ open, onClose, doc, onApply }: ResizeDialogProps) {
  const [width, setWidth] = useState(String(doc.width));
  const [height, setHeight] = useState(String(doc.height));
  const [amount, setAmount] = useState('1');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setWidth(String(doc.width));
    setHeight(String(doc.height));
    setAmount('1');
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, doc.width, doc.height, onClose]);

  if (!open) return null;

  const w = doc.width;
  const h = doc.height;
  const n = parseIntStrict(amount) ?? 0;
  const nValid = n >= 1 && n <= 50;

  function apply(newW: number, newH: number, offsetRow: number, offsetCol: number, label: string) {
    if (!Number.isInteger(newW) || !Number.isInteger(newH) || newW < 1 || newH < 1) {
      setError('Width and height must be at least 1 square.');
      return;
    }
    if (newW > MAX || newH > MAX) {
      setError(`Width and height can be at most ${MAX} squares.`);
      return;
    }
    setError(null);
    const op: ChartOp = {
      type: 'resize',
      width: newW,
      height: newH,
      ...(offsetRow !== 0 ? { offsetRow } : {}),
      ...(offsetCol !== 0 ? { offsetCol } : {}),
    };
    onApply([op], label);
    onClose();
  }

  function applyTypedSize() {
    const tw = parseIntStrict(width);
    const th = parseIntStrict(height);
    if (tw === null || th === null) {
      setError('Width and height must be whole numbers.');
      return;
    }
    if (tw === w && th === h) {
      setError('That is already the current size.');
      return;
    }
    apply(tw, th, 0, 0, `Resize chart to ${tw}×${th}`);
  }

  const amountLabel = nValid ? String(n) : '?';
  const colUnit = n === 1 ? 'column' : 'columns';
  const rowUnit = n === 1 ? 'row' : 'rows';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div className="animate-pop relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop" role="dialog" aria-label="Canvas size and borders">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <Frame className="h-3.5 w-3.5" /> Chart settings
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Rows, columns &amp; canvas size</h2>
            <p className="text-xs text-ink-soft">
              Current size: <span className="font-semibold text-ink">{w} × {h}</span> squares
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close canvas settings">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Set exact size */}
          <section>
            <h3 className="mb-1 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Set chart size</h3>
            <p className="mb-2.5 text-[12px] leading-relaxed text-ink-soft">
              Content stays anchored to the top-left. Shrinking crops from the right and bottom; growing pads with empty squares.
            </p>
            <div className="flex flex-wrap items-end gap-2.5">
              <div className="w-24">
                <label htmlFor="resize-width" className="label">Width</label>
                <input
                  id="resize-width"
                  className="input px-3 py-2"
                  inputMode="numeric"
                  value={width}
                  onChange={(e) => {
                    setWidth(e.target.value);
                    setError(null);
                  }}
                />
              </div>
              <span className="pb-2.5 text-ink-soft">×</span>
              <div className="w-24">
                <label htmlFor="resize-height" className="label">Height</label>
                <input
                  id="resize-height"
                  className="input px-3 py-2"
                  inputMode="numeric"
                  value={height}
                  onChange={(e) => {
                    setHeight(e.target.value);
                    setError(null);
                  }}
                />
              </div>
              <button type="button" onClick={applyTypedSize} className="btn btn-primary ml-auto px-3.5 py-2 text-[12.5px]">
                Apply size
              </button>
            </div>
          </section>

          <div className="h-px bg-line" />

          {/* Add / remove space */}
          <section>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Add or remove space</h3>
              <label className="flex items-center gap-2 text-[12px] font-medium text-ink-soft">
                Amount
                <input
                  className="input w-16 px-2 py-1.5 text-center text-[13px] font-semibold"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setError(null);
                  }}
                  aria-label="How many rows or columns"
                />
              </label>
            </div>
            <p className="mb-3 text-[12px] leading-relaxed text-ink-soft">
              Add space on any side (existing art shifts instead of being cropped), or remove rows / columns from an edge.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-line bg-white/60 p-3">
                <div className="mb-2 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Columns</div>
                <div className="grid grid-cols-2 gap-2">
                  <SpaceButton
                    icon={ArrowLeft}
                    label="Add left"
                    ariaLabel={`Add ${amountLabel} ${colUnit} left`}
                    disabled={!nValid || w + n > MAX}
                    onClick={() => apply(w + n, h, 0, n, `Add ${n} ${colUnit} on the left`)}
                  />
                  <SpaceButton
                    icon={ArrowRight}
                    label="Add right"
                    ariaLabel={`Add ${amountLabel} ${colUnit} right`}
                    disabled={!nValid || w + n > MAX}
                    onClick={() => apply(w + n, h, 0, 0, `Add ${n} ${colUnit} on the right`)}
                  />
                  <SpaceButton
                    icon={ArrowRight}
                    label="Remove left"
                    ariaLabel={`Remove ${amountLabel} ${colUnit} left`}
                    disabled={!nValid || w - n < 1}
                    onClick={() => apply(w - n, h, 0, -n, `Remove ${n} ${colUnit} on the left`)}
                  />
                  <SpaceButton
                    icon={ArrowLeft}
                    label="Remove right"
                    ariaLabel={`Remove ${amountLabel} ${colUnit} right`}
                    disabled={!nValid || w - n < 1}
                    onClick={() => apply(w - n, h, 0, 0, `Remove ${n} ${colUnit} on the right`)}
                  />
                </div>
              </div>
              <div className="rounded-2xl border border-line bg-white/60 p-3">
                <div className="mb-2 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Rows</div>
                <div className="grid grid-cols-2 gap-2">
                  <SpaceButton
                    icon={ArrowUp}
                    label="Add above"
                    ariaLabel={`Add ${amountLabel} ${rowUnit} above`}
                    disabled={!nValid || h + n > MAX}
                    onClick={() => apply(w, h + n, n, 0, `Add ${n} ${rowUnit} above`)}
                  />
                  <SpaceButton
                    icon={ArrowDown}
                    label="Add below"
                    ariaLabel={`Add ${amountLabel} ${rowUnit} below`}
                    disabled={!nValid || h + n > MAX}
                    onClick={() => apply(w, h + n, 0, 0, `Add ${n} ${rowUnit} below`)}
                  />
                  <SpaceButton
                    icon={ArrowDown}
                    label="Remove top"
                    ariaLabel={`Remove ${amountLabel} ${rowUnit} top`}
                    disabled={!nValid || h - n < 1}
                    onClick={() => apply(w, h - n, -n, 0, `Remove ${n} ${rowUnit} from the top`)}
                  />
                  <SpaceButton
                    icon={ArrowUp}
                    label="Remove bottom"
                    ariaLabel={`Remove ${amountLabel} ${rowUnit} bottom`}
                    disabled={!nValid || h - n < 1}
                    onClick={() => apply(w, h - n, 0, 0, `Remove ${n} ${rowUnit} from the bottom`)}
                  />
                </div>
              </div>
            </div>
            {!nValid && (
              <p className="mt-2 text-[11px] font-medium text-coral-dark">Amount must be a whole number from 1 to 50.</p>
            )}
          </section>

          {error && (
            <p className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{error}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line bg-paper/50 px-5 py-3">
          <span className="text-[11px] text-ink-soft">Every change is undoable (⌘Z) and creates a version snapshot.</span>
          <button type="button" onClick={onClose} className="btn btn-outline px-3.5 py-2 text-xs">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
