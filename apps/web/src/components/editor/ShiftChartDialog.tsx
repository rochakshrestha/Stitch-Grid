import { useState } from 'react';
import { X } from 'lucide-react';

export function ShiftChartDialog({
  open,
  onClose,
  width,
  height,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  width: number;
  height: number;
  onApply: (dRow: number, dCol: number, label: string) => void;
}) {
  const [dRow, setDRow] = useState(0);
  const [dCol, setDCol] = useState(0);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="card w-full max-w-sm space-y-4 p-5 shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Shift chart</h2>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs text-ink-soft">Move every stitch on the {width}×{height} grid by an offset.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-ink-soft">
            Rows (+ down)
            <input type="number" className="input mt-1" value={dRow} onChange={(e) => setDRow(Math.round(Number(e.target.value) || 0))} />
          </label>
          <label className="text-xs font-semibold text-ink-soft">
            Columns (+ right)
            <input type="number" className="input mt-1" value={dCol} onChange={(e) => setDCol(Math.round(Number(e.target.value) || 0))} />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-outline text-xs">
            Cancel
          </button>
          <button
            type="button"
            disabled={dRow === 0 && dCol === 0}
            onClick={() => {
              onApply(dRow, dCol, `Shift (${dRow}, ${dCol})`);
              setDRow(0);
              setDCol(0);
              onClose();
            }}
            className="btn btn-primary text-xs"
          >
            Shift
          </button>
        </div>
      </div>
    </div>
  );
}
