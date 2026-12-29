import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BookOpen, ChevronDown, Grid3x3, RotateCcw, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DEFAULT_EDITOR_VIEW_OPTIONS,
  GRID_CONTRAST_ORDER,
  GRID_CONTRAST_STYLES,
  NUMBER_MODE_LABELS,
  NUMBER_MODE_ORDER,
  type EditorViewOptions,
  type GridContrast,
  type NumberMode,
} from '@/lib/editor-view';

interface EditorViewMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: EditorViewOptions;
  onChange: (patch: Partial<EditorViewOptions>) => void;
  showSymbols: boolean;
  onShowSymbolsChange: (value: boolean) => void;
  selectionBarPinned: boolean;
  onSelectionBarPinnedChange: (value: boolean) => void;
  selectionBarLabels: boolean;
  onSelectionBarLabelsChange: (value: boolean) => void;
}

function ViewCheck({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 transition hover:bg-paper">
      <span className="min-w-0">
        <span className="block text-[12.5px] font-semibold text-ink">{label}</span>
        {description && <span className="block text-[10.5px] leading-snug text-ink-soft">{description}</span>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 accent-[#0f766e]"
      />
    </label>
  );
}

function NumberInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const next = Math.max(-999, Math.min(9999, Math.trunc(n)));
    setDraft(String(next));
    onChange(next);
  };

  return (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-semibold text-ink-soft">{label}</span>
      <input
        type="number"
        min={-999}
        max={9999}
        step={1}
        value={draft}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() === '') return;
          const n = Number(raw);
          if (Number.isFinite(n)) onChange(Math.max(-999, Math.min(9999, Math.trunc(n))));
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            e.currentTarget.blur();
          }
        }}
        className="h-8 w-full rounded-lg border border-line bg-white px-2 text-[12px] font-semibold text-ink tabular-nums outline-none transition focus:border-teal focus:ring-2 focus:ring-teal/20"
      />
    </label>
  );
}

/** Header dropdown for chart view preferences (grid lines, numbering, symbols). */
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
}: EditorViewMenuProps) {
  const gridStyle = GRID_CONTRAST_STYLES[options.gridContrast];

  return (
    <div className="relative ml-0.5">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        className={cn(
          'inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[12px] font-semibold transition cursor-pointer',
          open ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="View options"
        title="View — grid lines, numbering and symbols"
      >
        <Grid3x3 className="h-4 w-4" />
        <span className="hidden md:inline">View</span>
        <ChevronDown className="hidden h-3.5 w-3.5 opacity-70 md:inline" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => onOpenChange(false)} />
          <div className="animate-pop fixed inset-x-2 top-16 z-40 mt-0 max-h-[calc(100dvh-80px)] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:max-h-[calc(100dvh-72px)] sm:w-[302px]">
            <div className="flex items-center justify-between px-2.5 pt-1.5 pb-1">
              <span className="text-[10px] font-semibold tracking-[0.1em] text-ink-soft uppercase">View options</span>
              <button
                type="button"
                onClick={() => onChange({ ...DEFAULT_EDITOR_VIEW_OPTIONS })}
                className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-soft transition hover:bg-paper hover:text-ink cursor-pointer"
                title="Reset view options"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>

            <div className="space-y-0.5">
              <ViewCheck
                label="Symbols"
                description="Show the palette symbol inside each filled square"
                checked={showSymbols}
                onChange={onShowSymbolsChange}
              />
              <ViewCheck
                label="Grid lines"
                description="Single-stitch lines plus 5×5 and 10×10 guides"
                checked={options.showGrid}
                onChange={(value) => onChange({ showGrid: value })}
              />
              <ViewCheck
                label="Row & column guide"
                description="Highlight the hovered row and column across the canvas"
                checked={options.showCrosshair}
                onChange={(value) => onChange({ showCrosshair: value })}
              />
            </div>

            <div className={cn('px-2.5 pt-2 pb-1.5', !options.showGrid && 'opacity-45')}>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10.5px] font-semibold text-ink">Grid line darkness</span>
                <span className="font-mono text-[10px] text-ink-soft">{gridStyle.label}</span>
              </div>
              <div className="grid grid-cols-5 gap-1" role="group" aria-label="Grid line darkness">
                {GRID_CONTRAST_ORDER.map((key: GridContrast) => {
                  const style = GRID_CONTRAST_STYLES[key];
                  const active = options.gridContrast === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!options.showGrid}
                      onClick={() => onChange({ gridContrast: key })}
                      title={style.hint}
                      aria-pressed={active}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-lg border px-0.5 py-1 text-[9px] font-semibold transition cursor-pointer disabled:cursor-not-allowed',
                        active ? 'border-ink bg-ink text-cream' : 'border-line bg-white/70 text-ink-soft hover:border-ink/30 hover:text-ink',
                      )}
                    >
                      <span className="relative block h-5 w-7 overflow-hidden rounded-[3px] bg-white ring-1 ring-black/10">
                        <span
                          className="absolute inset-0 grid grid-cols-5 grid-rows-4"
                          style={{ opacity: 0.95 }}
                        >
                          {Array.from({ length: 20 }, (_, i) => (
                            <span key={i} className="border-r border-b" style={{ borderColor: `rgba(29,43,47,${style.minorOpacity})` }} />
                          ))}
                        </span>
                        <span
                          className="absolute inset-y-0 left-1/2 w-0 border-l"
                          style={{ borderColor: `rgba(29,43,47,${style.midOpacity})`, borderLeftWidth: Math.max(1, style.midWidth) }}
                        />
                        <span
                          className="absolute inset-x-0 top-1/2 h-0 border-t"
                          style={{ borderColor: `rgba(29,43,47,${style.majorOpacity})`, borderTopWidth: Math.max(1.2, style.majorWidth) }}
                        />
                      </span>
                      {style.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[10px] leading-snug text-ink-soft">
                Each square stays light; every 5th line is darker and every 10th is darkest.
              </p>
            </div>

            <div className="my-1 h-px bg-line" />

            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 px-2.5 pt-1 pb-0.5 text-[10.5px] font-semibold text-ink">
                <Type className="h-3 w-3 text-ink-soft" />
                Stitch &amp; row numbering
              </div>
              <div className="grid grid-cols-2 gap-0.5">
                <ViewCheck
                  label="Column numbers"
                  checked={options.showColumnNumbers}
                  onChange={(value) => onChange({ showColumnNumbers: value })}
                />
                <ViewCheck
                  label="Row numbers"
                  checked={options.showRowNumbers}
                  onChange={(value) => onChange({ showRowNumbers: value })}
                />
                <ViewCheck
                  label="Bottom numbers"
                  checked={options.showColBottom}
                  onChange={(value) => onChange({ showColBottom: value })}
                />
                <ViewCheck
                  label="Right numbers"
                  checked={options.showRowRight}
                  onChange={(value) => onChange({ showRowRight: value })}
                />
              </div>
              <div className="space-y-0.5">
                <ViewCheck
                  label="Right to left columns"
                  description="Uncheck to number columns left to right"
                  checked={options.colRtl}
                  onChange={(value) => onChange({ colRtl: value })}
                />
                <ViewCheck
                  label="Bottom to top rows"
                  description="Uncheck to number rows top to bottom"
                  checked={options.rowBottomToTop}
                  onChange={(value) => onChange({ rowBottomToTop: value })}
                />
              </div>
              <div className="px-2.5 pt-1">
                <label className="block">
                  <span className="mb-1 block text-[10.5px] font-semibold text-ink-soft">Label density</span>
                  <select
                    value={options.numberMode}
                    onChange={(e) => onChange({ numberMode: e.target.value as NumberMode })}
                    className="h-8 w-full rounded-lg border border-line bg-white px-2 text-[12px] font-semibold text-ink outline-none transition focus:border-teal focus:ring-2 focus:ring-teal/20"
                  >
                    {NUMBER_MODE_ORDER.map((mode) => (
                      <option key={mode} value={mode}>
                        {NUMBER_MODE_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 px-2.5 pt-1">
                <NumberInput label="Start stitch (column)" value={options.startCol} onChange={(value) => onChange({ startCol: value })} />
                <NumberInput label="Start row" value={options.startRow} onChange={(value) => onChange({ startRow: value })} />
              </div>
              <p className="px-2.5 pt-1.5 pb-1.5 text-[10px] leading-snug text-ink-soft">
                Default numbering counts right to left and bottom to top (knitting standard). Starting numbers only change labels — cells stay the same.
              </p>
            </div>

            <div className="my-1 h-px bg-line" />

            <div className="space-y-0.5">
              <div className="px-2.5 pt-1 pb-0.5 text-[10.5px] font-semibold text-ink">Selection toolbar</div>
              <ViewCheck
                label="Pin toolbar to header"
                description="Keep the selection toolbar fixed under the top bar"
                checked={selectionBarPinned}
                onChange={onSelectionBarPinnedChange}
              />
              <ViewCheck
                label="Show button labels"
                description="Hide for icons only; tooltips appear immediately on hover"
                checked={selectionBarLabels}
                onChange={onSelectionBarLabelsChange}
              />
            </div>

            <div className="my-1 h-px bg-line" />
            <Link
              to="/features"
              onClick={() => onOpenChange(false)}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-teal-dark transition hover:bg-teal-soft/70"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              Feature guide
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
