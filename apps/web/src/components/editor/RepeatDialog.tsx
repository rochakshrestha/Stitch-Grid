import { useState } from 'react';
import { X } from 'lucide-react';
import type { RectSelection } from '@/lib/selection';

export function RepeatDialog({
  open,
  onClose,
  selection,
  chartWidth,
  chartHeight,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  selection: RectSelection | null;
  chartWidth: number;
  chartHeight: number;
  onApply: (opts: { repeatCols: number; repeatRows: number; gapCols: number; gapRows: number }) => void;
}) {
  const [repeatCols, setRepeatCols] = useState(2);
  const [repeatRows, setRepeatRows] = useState(1);
  const [gapCols, setGapCols] = useState(0);
  const [gapRows, setGapRows] = useState(0);

  if (!open || !selection) return null;
  const w = selection.col2 - selection.col1 + 1;
  const h = selection.row2 - selection.row1 + 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="card w-full max-w-sm space-y-4 p-5 shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Repeat section</h2>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs text-ink-soft">
          Tile the {w}×{h} selection across the {chartWidth}×{chartHeight} grid.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-ink-soft">
            Repeat across
            <input type="number" min={1} max={50} className="input mt-1" value={repeatCols} onChange={(e) => setRepeatCols(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
          </label>
          <label className="text-xs font-semibold text-ink-soft">
            Repeat down
            <input type="number" min={1} max={50} className="input mt-1" value={repeatRows} onChange={(e) => setRepeatRows(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
          </label>
          <label className="text-xs font-semibold text-ink-soft">
            Gap cols
            <input type="number" min={0} max={50} className="input mt-1" value={gapCols} onChange={(e) => setGapCols(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          </label>
          <label className="text-xs font-semibold text-ink-soft">
            Gap rows
            <input type="number" min={0} max={50} className="input mt-1" value={gapRows} onChange={(e) => setGapRows(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-outline text-xs">
            Cancel
          </button>
          <button type="button" onClick={() => onApply({ repeatCols, repeatRows, gapCols, gapRows })} className="btn btn-primary text-xs">
            Repeat
          </button>
        </div>
      </div>
    </div>
  );
}
