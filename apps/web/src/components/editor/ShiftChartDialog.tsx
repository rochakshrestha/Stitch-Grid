import { useEffect, useState } from 'react';
import { useHotkey } from '@tanstack/react-hotkeys';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Move, X } from 'lucide-react';

interface ShiftChartDialogProps {
  open: boolean;
  onClose: () => void;
  width: number;
  height: number;
  onApply: (dRow: number, dCol: number, label: string) => void;
}

function DirectionButton({
  icon: Icon,
  label,
  ariaLabel,
  disabled,
  onClick,
}: {
  icon: typeof ArrowLeft;
  label: string;
  ariaLabel: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-white px-3 py-2.5 text-[12px] font-semibold whitespace-nowrap text-ink transition hover:border-ink/40 hover:bg-paper disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-soft" strokeWidth={2.3} />
      {label}
    </button>
  );
}

/** Move every cell in the chart by a whole number of rows / columns (clipped at the canvas edge). */
export function ShiftChartDialog({ open, onClose, width, height, onApply }: ShiftChartDialogProps) {
  const [amount, setAmount] = useState('1');
  useHotkey('Escape', onClose, { enabled: open });

  useEffect(() => {
    if (open) setAmount('1');
  }, [open]);

  if (!open) return null;

  const n = /^\d+$/.test(amount.trim()) ? Number.parseInt(amount.trim(), 10) : null;
  const valid = n !== null && n >= 1 && n <= 50;
  const step = valid ? n : 1;
  const rowUnit = step === 1 ? 'row' : 'rows';
  const colUnit = step === 1 ? 'column' : 'columns';

  const apply = (dRow: number, dCol: number, label: string) => {
    if (!valid) return;
    onApply(dRow, dCol, label);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div
        className="animate-pop relative flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop"
        role="dialog"
        aria-modal="true"
        aria-label="Move whole chart"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <Move className="h-3.5 w-3.5" /> Whole chart
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Move whole chart</h2>
            <p className="text-xs text-ink-soft">
              Current canvas: <span className="font-semibold text-ink">{width} × {height}</span> squares
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close move chart dialog">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <label className="flex items-center gap-2 text-[12px] font-medium text-ink-soft">
            Shift by
            <input
              className="input w-16 px-2 py-1.5 text-center text-[13px] font-semibold"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-label="How many rows or columns to move"
            />
            <span>rows / columns</span>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <DirectionButton
              icon={ArrowUp}
              label="Move up"
              ariaLabel={`Move whole chart up ${step} ${rowUnit}`}
              disabled={!valid}
              onClick={() => apply(-step, 0, `Move chart up ${step} ${rowUnit}`)}
            />
            <DirectionButton
              icon={ArrowDown}
              label="Move down"
              ariaLabel={`Move whole chart down ${step} ${rowUnit}`}
              disabled={!valid}
              onClick={() => apply(step, 0, `Move chart down ${step} ${rowUnit}`)}
            />
            <DirectionButton
              icon={ArrowLeft}
              label="Move left"
              ariaLabel={`Move whole chart left ${step} ${colUnit}`}
              disabled={!valid}
              onClick={() => apply(0, -step, `Move chart left ${step} ${colUnit}`)}
            />
            <DirectionButton
              icon={ArrowRight}
              label="Move right"
              ariaLabel={`Move whole chart right ${step} ${colUnit}`}
              disabled={!valid}
              onClick={() => apply(0, step, `Move chart right ${step} ${colUnit}`)}
            />
          </div>

          {!valid && (
            <p className="text-[11px] font-medium text-coral-dark">Amount must be a whole number from 1 to 50.</p>
          )}

          <p className="rounded-xl border border-line bg-white/60 p-3 text-[11.5px] leading-relaxed text-ink-soft">
            Everything moves together; stitches pushed past an edge are clipped. To make room first, use{' '}
            <span className="font-semibold text-ink">Rows, columns &amp; canvas size…</span>. Every move is undoable.
          </p>
        </div>
      </div>
    </div>
  );
}
