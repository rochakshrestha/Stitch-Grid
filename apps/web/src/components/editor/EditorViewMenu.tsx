import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Grid3x3,
  MoveHorizontal,
  MoveVertical,
  PanelTop,
  RotateCcw,
  SlidersHorizontal,
  Tag,
  Type,
} from 'lucide-react';
import { SmoothCollapse } from '@/components/SmoothCollapse';
import { SpringPopover } from '@/components/SpringPopover';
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
  toolDock: 'left' | 'right' | 'top' | 'bottom';
  onToolDockChange: (dock: 'left' | 'right' | 'top' | 'bottom') => void;
  placement?: 'down' | 'up';
  compact?: boolean;
}

function IconToggleTile({
  icon: Icon,
  label,
  active,
  title,
  onClick,
}: {
  icon: typeof Grid3x3;
  label: string;
  active: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title ?? label}
      className={cn(
        'flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[10.5px] font-semibold transition cursor-pointer',
        active
          ? 'border-ink bg-ink text-cream'
          : 'border-line bg-white text-ink-soft hover:border-ink/35 hover:text-ink',
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.1} />
      <span className="truncate">{label}</span>
    </button>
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
      <span className="mb-1 block text-[10px] font-semibold text-ink-soft">{label}</span>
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
        className="h-7 w-full rounded-lg border border-line bg-white px-2 text-[11.5px] font-semibold text-ink tabular-nums outline-none transition focus:border-teal focus:ring-2 focus:ring-teal/20"
      />
    </label>
  );
}

/** Compact icon-driven dropdown for chart view preferences (grid lines, numbering, symbols). */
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
  toolDock,
  onToolDockChange,
  placement = 'down',
  compact = false,
}: EditorViewMenuProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const gridStyle = GRID_CONTRAST_STYLES[options.gridContrast];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        className={cn(
          'inline-flex shrink-0 items-center gap-1 border font-semibold transition cursor-pointer whitespace-nowrap',
          compact ? 'h-7 rounded-lg px-2 text-[11px]' : 'h-9 rounded-xl px-2.5 text-[12px]',
          open
            ? 'border-ink bg-ink text-cream'
            : 'border-line-strong bg-white text-ink-soft hover:border-ink/35 hover:text-ink',
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="View options"
        title="View — numbering, grid darkness & toolbar options"
      >
        <SlidersHorizontal className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
        <span className="hidden md:inline">View</span>
        {placement === 'up' ? (
          <ChevronUp className="hidden h-3 w-3 opacity-70 md:inline" />
        ) : (
          <ChevronDown className="hidden h-3 w-3 opacity-70 md:inline" />
        )}
      </button>

      <SpringPopover
        open={open}
        onClose={() => onOpenChange(false)}
        placement={placement}
        className={cn(
          'fixed inset-x-2 overflow-y-auto rounded-2xl border border-line bg-cream p-2 shadow-pop sm:absolute sm:inset-x-auto sm:right-0 sm:max-h-[calc(100dvh-110px)] sm:w-[276px]',
          placement === 'up'
            ? 'bottom-12 max-h-[calc(100dvh-80px)] sm:top-auto sm:bottom-full sm:mt-0 sm:mb-2'
            : 'top-16 mt-0 max-h-[calc(100dvh-80px)] sm:top-full sm:mt-1.5',
        )}
      >
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[10px] font-bold tracking-[0.08em] text-ink-soft uppercase">View</span>
              <button
                type="button"
                onClick={() => onChange({ ...DEFAULT_EDITOR_VIEW_OPTIONS })}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft transition hover:bg-paper hover:text-ink cursor-pointer"
                title="Reset view options"
              >
                <RotateCcw className="h-2.5 w-2.5" /> Reset
              </button>
            </div>

            {/* Quick icon toggles */}
            <div className="grid grid-cols-3 gap-1">
              <IconToggleTile
                icon={Grid3x3}
                label="Grid"
                active={options.showGrid}
                title="Show grid lines (⇧G)"
                onClick={() => onChange({ showGrid: !options.showGrid })}
              />
              <IconToggleTile
                icon={Type}
                label="Symbols"
                active={showSymbols}
                title="Show palette symbols (T)"
                onClick={() => onShowSymbolsChange(!showSymbols)}
              />
              <IconToggleTile
                icon={Crosshair}
                label="Guide"
                active={options.showCrosshair}
                title="Highlight hovered row & column"
                onClick={() => onChange({ showCrosshair: !options.showCrosshair })}
              />
            </div>

            {/* Grid darkness swatches */}
            <div className={cn('pt-2.5 pb-1', !options.showGrid && 'opacity-45')}>
              <div className="mb-1 flex items-center justify-between px-0.5">
                <span className="text-[10px] font-semibold text-ink-soft">Line strength</span>
                <span className="font-mono text-[9.5px] text-ink-soft">{gridStyle.label}</span>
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
                        active ? 'border-ink bg-ink text-cream' : 'border-line bg-white/80 text-ink-soft hover:border-ink/30 hover:text-ink',
                      )}
                    >
                      <span className="relative block h-4 w-6 overflow-hidden rounded-[2px] bg-white ring-1 ring-black/10">
                        <span className="absolute inset-0 grid grid-cols-4 grid-rows-3">
                          {Array.from({ length: 12 }, (_, i) => (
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
            </div>

            <div className="my-2 h-px bg-line" />

            {/* Compact numbering edge toggles */}
            <div className="space-y-1.5">
              <div className="px-0.5 text-[10px] font-semibold text-ink-soft">Numbering edges</div>
              <div className="grid grid-cols-4 gap-1">
                <IconToggleTile
                  icon={ArrowUpToLine}
                  label="Top"
                  active={options.showColumnNumbers}
                  title="Top column numbers"
                  onClick={() => onChange({ showColumnNumbers: !options.showColumnNumbers })}
                />
                <IconToggleTile
                  icon={ArrowDownToLine}
                  label="Bottom"
                  active={options.showColBottom}
                  title="Bottom column numbers"
                  onClick={() => onChange({ showColBottom: !options.showColBottom })}
                />
                <IconToggleTile
                  icon={ArrowLeftToLine}
                  label="Left"
                  active={options.showRowNumbers}
                  title="Left row numbers"
                  onClick={() => onChange({ showRowNumbers: !options.showRowNumbers })}
                />
                <IconToggleTile
                  icon={ArrowRightToLine}
                  label="Right"
                  active={options.showRowRight}
                  title="Right row numbers"
                  onClick={() => onChange({ showRowRight: !options.showRowRight })}
                />
              </div>

              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onChange({ colRtl: !options.colRtl })}
                  aria-pressed={options.colRtl}
                  title="Toggle right-to-left vs left-to-right column numbering"
                  className={cn(
                    'inline-flex h-7 items-center justify-center gap-1 rounded-lg border px-2 text-[10.5px] font-semibold transition cursor-pointer',
                    options.colRtl ? 'border-teal/40 bg-teal-soft text-teal-dark' : 'border-line bg-white text-ink-soft hover:text-ink',
                  )}
                >
                  <MoveHorizontal className="h-3 w-3 shrink-0" />
                  {options.colRtl ? 'Cols R→L' : 'Cols L→R'}
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ rowBottomToTop: !options.rowBottomToTop })}
                  aria-pressed={options.rowBottomToTop}
                  title="Toggle bottom-to-top vs top-to-bottom row numbering"
                  className={cn(
                    'inline-flex h-7 items-center justify-center gap-1 rounded-lg border px-2 text-[10.5px] font-semibold transition cursor-pointer',
                    options.rowBottomToTop ? 'border-teal/40 bg-teal-soft text-teal-dark' : 'border-line bg-white text-ink-soft hover:text-ink',
                  )}
                >
                  <MoveVertical className="h-3 w-3 shrink-0" />
                  {options.rowBottomToTop ? 'Rows B→T' : 'Rows T→B'}
                </button>
              </div>
            </div>

            <div className="mt-2 grid grid-cols-1 gap-1.5">
              <label className="block">
                <span className="mb-1 block text-[10px] font-semibold text-ink-soft">Label density</span>
                <select
                  value={options.numberMode}
                  onChange={(e) => onChange({ numberMode: e.target.value as NumberMode })}
                  className="h-7 w-full rounded-lg border border-line bg-white px-2 text-[11.5px] font-semibold text-ink outline-none transition focus:border-teal focus:ring-2 focus:ring-teal/20"
                >
                  {NUMBER_MODE_ORDER.map((mode) => (
                    <option key={mode} value={mode}>
                      {NUMBER_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberInput label="Start col" value={options.startCol} onChange={(value) => onChange({ startCol: value })} />
                <NumberInput label="Start row" value={options.startRow} onChange={(value) => onChange({ startRow: value })} />
              </div>
            </div>

            {/* Toolbar dock position */}
            <div className="mt-2 border-t border-line pt-2">
              <div className="mb-1 px-0.5 text-[10px] font-semibold text-ink-soft">Toolbar dock</div>
              <div className="grid grid-cols-4 gap-1" role="group" aria-label="Toolbar dock position">
                {(
                  [
                    ['left', 'Left', ArrowLeftToLine],
                    ['right', 'Right', ArrowRightToLine],
                    ['top', 'Top', ArrowUpToLine],
                    ['bottom', 'Bottom', ArrowDownToLine],
                  ] as const
                ).map(([dock, label, Icon]) => (
                  <button
                    key={dock}
                    type="button"
                    onClick={() => onToolDockChange(dock)}
                    aria-pressed={toolDock === dock}
                    title={`Dock toolbar ${label.toLowerCase()}`}
                    className={cn(
                      'flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-[9.5px] font-semibold transition cursor-pointer',
                      toolDock === dock
                        ? 'border-ink bg-ink text-cream'
                        : 'border-line bg-white text-ink-soft hover:border-ink/35 hover:text-ink',
                    )}
                  >
                    <Icon className="h-3 w-3 shrink-0" strokeWidth={2.1} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Secondary collapsible selection-bar preferences */}
            <div className="mt-2 border-t border-line pt-1.5">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-[10.5px] font-semibold text-ink-soft transition hover:bg-paper hover:text-ink cursor-pointer"
              >
                <span>Selection toolbar</span>
                <ChevronDown
                  className={cn(
                    'h-3 w-3 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    moreOpen && 'rotate-180',
                  )}
                />
              </button>
              <SmoothCollapse open={moreOpen}>
                <div className="mt-1 grid grid-cols-2 gap-1">
                  <IconToggleTile
                    icon={PanelTop}
                    label="Pin bar"
                    active={selectionBarPinned}
                    title="Keep selection toolbar pinned under header"
                    onClick={() => onSelectionBarPinnedChange(!selectionBarPinned)}
                  />
                  <IconToggleTile
                    icon={Tag}
                    label="Labels"
                    active={selectionBarLabels}
                    title="Show text labels on selection toolbar buttons"
                    onClick={() => onSelectionBarLabelsChange(!selectionBarLabels)}
                  />
                </div>
              </SmoothCollapse>
            </div>

            <div className="mt-1.5 border-t border-line pt-1.5">
              <Link
                to="/features"
                onClick={() => onOpenChange(false)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-[11px] font-semibold text-teal-dark transition hover:bg-teal-soft/70"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                Feature guide
              </Link>
            </div>
      </SpringPopover>
    </div>
  );
}
