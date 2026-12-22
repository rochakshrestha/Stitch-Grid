import { Link } from '@tanstack/react-router';
import { BookOpen, SlidersHorizontal } from 'lucide-react';
import type { EditorViewOptions, GridContrast, NumberMode } from '@/lib/editor-view';
import { cn } from '@/lib/utils';

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-[12.5px] font-medium text-ink transition hover:bg-paper cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150',
          checked ? 'bg-teal' : 'bg-ink/15',
        )}
      >
        <span
          className={cn(
            'inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-150',
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]',
          )}
        />
      </span>
    </button>
  );
}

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
        className={cn('icon-btn qtip', open && 'bg-ink text-cream hover:bg-ink hover:text-cream')}
        data-tip="View options"
        aria-label="View options"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <SlidersHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => onOpenChange(false)} />
          <div
            role="menu"
            className="card animate-pop fixed inset-x-2 top-16 z-40 max-h-[calc(100dvh-80px)] space-y-2.5 overflow-y-auto rounded-2xl border-line bg-cream p-2.5 text-xs shadow-pop sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-64 sm:max-h-none"
          >
            <div className="px-2 pt-0.5 text-[11px] font-semibold tracking-wide text-ink-soft">Canvas display</div>
            <div className="space-y-0.5">
              <ToggleRow label="Grid lines" checked={options.showGrid} onChange={(v) => onChange({ showGrid: v })} />
              <ToggleRow label="Row & column guide" checked={options.showCrosshair} onChange={(v) => onChange({ showCrosshair: v })} />
              <label className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-ink">
                <span>Grid contrast</span>
                <select
                  className="input w-28 rounded-lg px-2 py-1 text-xs"
                  value={options.gridContrast}
                  onChange={(e) => onChange({ gridContrast: e.target.value as GridContrast })}
                >
                  <option value="subtle">Subtle</option>
                  <option value="standard">Standard</option>
                  <option value="strong">Strong</option>
                </select>
              </label>
              <ToggleRow label="Symbols" checked={showSymbols} onChange={onShowSymbolsChange} />
            </div>

            <div className="border-t border-line pt-2 space-y-0.5">
              <div className="px-2 pb-0.5 text-[11px] font-semibold tracking-wide text-ink-soft">Numbers</div>
              <ToggleRow label="Row numbers" checked={options.showRowNumbers} onChange={(v) => onChange({ showRowNumbers: v })} />
              <ToggleRow label="Column numbers" checked={options.showColumnNumbers} onChange={(v) => onChange({ showColumnNumbers: v })} />
              <label className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-ink">
                <span>Density</span>
                <select
                  className="input w-28 rounded-lg px-2 py-1 text-xs"
                  value={options.numberMode}
                  onChange={(e) => onChange({ numberMode: e.target.value as NumberMode })}
                >
                  <option value="auto">Auto</option>
                  <option value="all">All</option>
                  <option value="fives">Every 5</option>
                  <option value="tens">Every 10</option>
                </select>
              </label>
            </div>

            <div className="border-t border-line pt-2 space-y-0.5">
              <div className="px-2 pb-0.5 text-[11px] font-semibold tracking-wide text-ink-soft">Selection toolbar</div>
              <ToggleRow label="Pin below header" checked={selectionBarPinned} onChange={onSelectionBarPinnedChange} />
              <ToggleRow label="Show text labels" checked={selectionBarLabels} onChange={onSelectionBarLabelsChange} />
            </div>

            <div className="border-t border-line pt-1.5">
              <Link
                to="/features"
                onClick={() => onOpenChange(false)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-teal-dark transition hover:bg-teal-soft/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Feature guide</span>
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
