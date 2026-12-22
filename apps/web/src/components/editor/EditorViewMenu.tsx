import { Eye } from 'lucide-react';
import type { EditorViewOptions, GridContrast, NumberMode } from '@/lib/editor-view';
import { cn } from '@/lib/utils';

export function EditorViewMenu({
  open,
  onOpenChange,
  options,
  onChange,
  showSymbols,
  onShowSymbolsChange,
  selectionBarPinned,
  onSelectionBarPinnedChange,
  selectionBarLabels,
  onSelectionBarLabelsChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: EditorViewOptions;
  onChange: (patch: Partial<EditorViewOptions>) => void;
  showSymbols: boolean;
  onShowSymbolsChange: (v: boolean) => void;
  selectionBarPinned: boolean;
  onSelectionBarPinnedChange: (v: boolean) => void;
  selectionBarLabels: boolean;
  onSelectionBarLabelsChange: (v: boolean) => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        className={cn('icon-btn qtip', open && 'bg-ink text-cream')}
        data-tip="View options"
        aria-label="View options"
        aria-expanded={open}
      >
        <Eye className="h-4 w-4" />
      </button>
      {open && (
        <div className="card animate-pop absolute top-full right-0 z-40 mt-2 w-64 space-y-3 p-3 text-xs shadow-pop">
          <div className="font-semibold text-ink">View options</div>
          <label className="flex items-center justify-between">
            <span>Grid lines</span>
            <input type="checkbox" checked={options.showGrid} onChange={(e) => onChange({ showGrid: e.target.checked })} />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>Grid contrast</span>
            <select
              className="input w-28 px-2 py-1 text-xs"
              value={options.gridContrast}
              onChange={(e) => onChange({ gridContrast: e.target.value as GridContrast })}
            >
              <option value="subtle">Subtle</option>
              <option value="standard">Standard</option>
              <option value="strong">Strong</option>
            </select>
          </label>
          <label className="flex items-center justify-between">
            <span>Symbols</span>
            <input type="checkbox" checked={showSymbols} onChange={(e) => onShowSymbolsChange(e.target.checked)} />
          </label>
          <label className="flex items-center justify-between">
            <span>Row numbers</span>
            <input type="checkbox" checked={options.showRowNumbers} onChange={(e) => onChange({ showRowNumbers: e.target.checked })} />
          </label>
          <label className="flex items-center justify-between">
            <span>Column numbers</span>
            <input type="checkbox" checked={options.showColumnNumbers} onChange={(e) => onChange({ showColumnNumbers: e.target.checked })} />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>Number density</span>
            <select
              className="input w-28 px-2 py-1 text-xs"
              value={options.numberMode}
              onChange={(e) => onChange({ numberMode: e.target.value as NumberMode })}
            >
              <option value="auto">Auto</option>
              <option value="all">All</option>
              <option value="fives">Every 5</option>
              <option value="tens">Every 10</option>
            </select>
          </label>
          <div className="border-t border-line pt-2 space-y-2">
            <label className="flex items-center justify-between">
              <span>Pin selection bar</span>
              <input type="checkbox" checked={selectionBarPinned} onChange={(e) => onSelectionBarPinnedChange(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Selection bar labels</span>
              <input type="checkbox" checked={selectionBarLabels} onChange={(e) => onSelectionBarLabelsChange(e.target.checked)} />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
