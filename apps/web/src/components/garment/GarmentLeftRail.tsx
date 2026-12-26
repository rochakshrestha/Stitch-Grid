import { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  RIB_OPTIONS,
  motifHeightForWidth,
  type ChartRecord,
  type ChartSummary,
  type GarmentLayoutState,
  type GarmentMotifItem,
  type GarmentPresetZone,
  type RibType,
} from '@stitchgrid/core';
import {
  BEANIE_SIZE_PRESETS,
  SWEATER_SIZE_PRESETS,
  computePresetZone,
  type ResolvedGarmentGrid,
} from '@/lib/garmentStudio';
import { cn } from '@/lib/utils';

interface GarmentLeftRailProps {
  layout: GarmentLayoutState;
  grid: ResolvedGarmentGrid;
  primaryDoc: ChartRecord;
  sourcesById: Record<string, ChartRecord>;
  libraryCharts: ChartSummary[];
  loadingMotifChartId: string | null;
  onPatchLayout: (patch: Partial<GarmentLayoutState>) => void;
  onUpdateMotif: (id: string, patch: Partial<GarmentMotifItem>, commit?: boolean) => void;
  onSelectMotif: (id: string | null) => void;
  onAddCurrentChart: () => void;
  onAddLibraryChart: (chartId: string) => void;
  onDuplicateMotif: (id: string) => void;
  onDeleteMotif: (id: string) => void;
  onReorderMotif: (id: string, dir: 'up' | 'down') => void;
}

const PRESET_ZONES: Array<{ id: GarmentPresetZone; label: string }> = [
  { id: 'center', label: 'Center' },
  { id: 'yoke', label: 'Yoke' },
  { id: 'band', label: 'Band' },
  { id: 'hem', label: 'Hem' },
  { id: 'pocket', label: 'Pocket' },
];

function SectionHeading({
  title,
  open,
  onToggle,
  meta,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  meta?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-paper/40"
      aria-expanded={open}
    >
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="font-display text-sm font-semibold text-ink">{title}</span>
        {meta && <span className="truncate text-[11px] text-ink-soft tabular-nums">{meta}</span>}
      </span>
      {open ? <ChevronUp className="h-3.5 w-3.5 shrink-0 text-ink-soft" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-soft" />}
    </button>
  );
}

function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) onChange(parsed);
          }}
          className="input px-2.5 py-1.5 pr-8 text-xs font-semibold tabular-nums"
        />
        {suffix && <span className="pointer-events-none absolute right-2 text-[10px] text-ink-soft">{suffix}</span>}
      </span>
    </label>
  );
}

export function GarmentLeftRail({
  layout,
  grid,
  primaryDoc,
  sourcesById,
  libraryCharts,
  loadingMotifChartId,
  onPatchLayout,
  onUpdateMotif,
  onSelectMotif,
  onAddCurrentChart,
  onAddLibraryChart,
  onDuplicateMotif,
  onDeleteMotif,
  onReorderMotif,
}: GarmentLeftRailProps) {
  const [openSize, setOpenSize] = useState(true);
  const [openMotifs, setOpenMotifs] = useState(true);
  const [openTransform, setOpenTransform] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  const presets = layout.garment === 'beanie' ? BEANIE_SIZE_PRESETS : SWEATER_SIZE_PRESETS;
  const selected = layout.motifs.find((m) => m.id === layout.selectedMotifId) ?? null;
  const selectedSource = selected ? (sourcesById[selected.sourceChartId] ?? (selected.sourceChartId === primaryDoc.id ? primaryDoc : null)) : null;
  const selectedAspect = selectedSource
    ? selectedSource.width / Math.max(1, selectedSource.height)
    : selected
      ? selected.widthStitches / Math.max(1, selected.heightRounds)
      : 1;

  const filteredCharts = libraryCharts.filter((c) => {
    const q = pickerQuery.trim().toLowerCase();
    return !q || c.title.toLowerCase().includes(q) || c.craft.toLowerCase().includes(q);
  });

  const handleWidthChange = (nextW: number) => {
    if (!selected) return;
    const clampedW = Math.max(2, Math.min(200, Math.round(nextW)));
    const nextH = selected.lockAspect
      ? Math.max(2, Math.min(200, motifHeightForWidth(clampedW, selectedAspect, grid.cellAspect)))
      : selected.heightRounds;
    onUpdateMotif(selected.id, { widthStitches: clampedW, heightRounds: nextH, presetZone: 'custom' });
  };

  const nudge = (dRow: number, dCol: number) => {
    if (!selected || selected.locked) return;
    const rawCol = selected.col + dCol;
    const nextCol = layout.wrapX ? ((rawCol % grid.cols) + grid.cols) % grid.cols : rawCol;
    onUpdateMotif(selected.id, { row: selected.row + dRow, col: nextCol, presetZone: 'custom' });
  };

  return (
    <aside className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto border-r border-line bg-cream lg:w-[304px]" aria-label="Garment setup and motifs">
      {/* 1. Size & Gauge */}
      <section className="border-b border-line">
        <SectionHeading
          title="Size & gauge"
          open={openSize}
          onToggle={() => setOpenSize((v) => !v)}
          meta={`${grid.cols} × ${grid.rows} st`}
        />
        {openSize && (
          <div className="space-y-3.5 px-4 pb-4">
            {/* Presets */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-soft">
                  {layout.garment === 'beanie' ? 'Head size presets' : 'Panel size presets'}
                </span>
                <span className="text-[10.5px] text-ink-soft tabular-nums">
                  {layout.targetSize.widthCm} × {layout.targetSize.heightCm} cm
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {presets.map((p) => {
                  const active = layout.targetSize.widthCm === p.widthCm && layout.targetSize.heightCm === p.heightCm;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        onPatchLayout({
                          targetSize: { widthCm: p.widthCm, heightCm: p.heightCm },
                          gridOverrides: { cols: null, rows: null },
                        })
                      }
                      className={cn(
                        'rounded-lg border px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                        active ? 'border-ink bg-ink text-cream' : 'border-line bg-white text-ink-soft hover:border-ink/30 hover:text-ink',
                      )}
                      title={p.note}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Target dimensions */}
            <div className="grid grid-cols-2 gap-2">
              <NumberInput
                label={layout.garment === 'beanie' ? 'Circumference' : 'Panel width'}
                value={layout.targetSize.widthCm}
                min={5}
                max={200}
                step={0.5}
                suffix="cm"
                onChange={(v) => onPatchLayout({ targetSize: { ...layout.targetSize, widthCm: v } })}
              />
              <NumberInput
                label={layout.garment === 'beanie' ? 'Hat height' : 'Body length'}
                value={layout.targetSize.heightCm}
                min={5}
                max={200}
                step={0.5}
                suffix="cm"
                onChange={(v) => onPatchLayout({ targetSize: { ...layout.targetSize, heightCm: v } })}
              />
            </div>

            {/* Yarn swatch gauge */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-soft">Yarn gauge swatch</span>
                <span className="text-[10.5px] text-teal-dark tabular-nums">
                  {grid.stitchesPerCm.toFixed(1)} st/cm · {grid.rowsPerCm.toFixed(1)} r/cm
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <NumberInput
                  label="Swatch W"
                  value={layout.gauge.swatchWidthCm}
                  min={1}
                  max={50}
                  step={0.5}
                  suffix="cm"
                  onChange={(v) => onPatchLayout({ gauge: { ...layout.gauge, swatchWidthCm: v } })}
                />
                <NumberInput
                  label="Swatch H"
                  value={layout.gauge.swatchHeightCm}
                  min={1}
                  max={50}
                  step={0.5}
                  suffix="cm"
                  onChange={(v) => onPatchLayout({ gauge: { ...layout.gauge, swatchHeightCm: v } })}
                />
                <NumberInput
                  label="Stitches"
                  value={layout.gauge.stitches}
                  min={1}
                  max={200}
                  suffix="st"
                  onChange={(v) => onPatchLayout({ gauge: { ...layout.gauge, stitches: Math.round(v) } })}
                />
                <NumberInput
                  label="Rows"
                  value={layout.gauge.rows}
                  min={1}
                  max={250}
                  suffix="rnd"
                  onChange={(v) => onPatchLayout({ gauge: { ...layout.gauge, rows: Math.round(v) } })}
                />
              </div>
            </div>

            {/* Direct stitch / row fine-tuning */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-soft">Fine-tune stitch grid</span>
                {(layout.gridOverrides.cols !== null || layout.gridOverrides.rows !== null) && (
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { cols: null, rows: null } })}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-teal-dark hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between rounded-xl border border-line bg-white px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { ...layout.gridOverrides, cols: Math.max(8, grid.cols - 1) } })}
                    className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                    aria-label="Remove 1 column"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="text-[11.5px] font-semibold text-ink tabular-nums">{grid.cols} st</span>
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { ...layout.gridOverrides, cols: Math.min(200, grid.cols + 1) } })}
                    className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                    aria-label="Add 1 column"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-line bg-white px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { ...layout.gridOverrides, rows: Math.max(8, grid.rows - 1) } })}
                    className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                    aria-label="Remove 1 row"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="text-[11.5px] font-semibold text-ink tabular-nums">{grid.rows} r</span>
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { ...layout.gridOverrides, rows: Math.min(200, grid.rows + 1) } })}
                    className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                    aria-label="Add 1 row"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-ink-soft tabular-nums">
                Finished: <span className="font-semibold text-ink">{grid.actualWidthCm} × {grid.actualHeightCm} cm</span>
                {(grid.deltaWidthCm !== 0 || grid.deltaHeightCm !== 0) && (
                  <span>
                    {' '}
                    ({grid.deltaWidthCm >= 0 ? '+' : ''}
                    {grid.deltaWidthCm} / {grid.deltaHeightCm >= 0 ? '+' : ''}
                    {grid.deltaHeightCm} cm)
                  </span>
                )}
              </p>
            </div>

            {/* Ribbing & practical checks */}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">Ribbing</span>
                <select
                  value={layout.rib.type}
                  onChange={(e) => onPatchLayout({ rib: { ...layout.rib, type: e.target.value as RibType } })}
                  className="input px-2 py-1.5 text-xs font-semibold"
                >
                  {RIB_OPTIONS.map((r) => (
                    <option key={r.type} value={r.type}>
                      {r.label} (×{r.multiple})
                    </option>
                  ))}
                </select>
              </label>
              <NumberInput
                label="Rib rounds"
                value={layout.rib.rows}
                min={0}
                max={40}
                onChange={(v) => onPatchLayout({ rib: { ...layout.rib, rows: Math.round(v) } })}
              />
            </div>

            {/* Garment-specific shaping & float threshold */}
            <div className="grid grid-cols-2 gap-2">
              {layout.garment === 'beanie' ? (
                <NumberInput
                  label="Crown wedges"
                  value={layout.beanie.crownWedges}
                  min={4}
                  max={16}
                  onChange={(v) => onPatchLayout({ beanie: { ...layout.beanie, crownWedges: Math.round(v) } })}
                />
              ) : (
                <label className="flex items-center gap-2 pt-5 text-[11.5px] font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={layout.sweater.showSeamGuides}
                    onChange={(e) => onPatchLayout({ sweater: { ...layout.sweater, showSeamGuides: e.target.checked } })}
                    className="accent-[#22736c]"
                  />
                  Seam guides
                </label>
              )}
              <NumberInput
                label="Float warn >"
                value={layout.floatThreshold}
                min={3}
                max={15}
                suffix="st"
                onChange={(v) => onPatchLayout({ floatThreshold: Math.round(v) })}
              />
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-2 text-[11.5px] font-medium text-ink">
              <span>Wrap horizontally around tube</span>
              <input
                type="checkbox"
                checked={layout.wrapX}
                onChange={(e) => onPatchLayout({ wrapX: e.target.checked })}
                className="accent-[#22736c]"
              />
            </label>
          </div>
        )}
      </section>

      {/* 2. Motif Stack */}
      <section className="border-b border-line">
        <SectionHeading
          title="Motifs"
          open={openMotifs}
          onToggle={() => setOpenMotifs((v) => !v)}
          meta={`${layout.motifs.length}`}
        />
        {openMotifs && (
          <div className="space-y-2.5 px-4 pb-4">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={onAddCurrentChart}
                className="btn btn-outline flex-1 px-2.5 py-1.5 text-[11.5px]"
              >
                <Plus className="h-3.5 w-3.5" /> Add copy
              </button>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="btn btn-outline flex-1 px-2.5 py-1.5 text-[11.5px]"
              >
                From library
              </button>
            </div>

            {layout.motifs.length === 0 ? (
              <p className="py-2 text-[11.5px] text-ink-soft">No motifs placed yet. Add a copy of your chart or pick one from your library.</p>
            ) : (
              <div className="divide-y divide-line border-y border-line">
                {/* Display top-most layer first so ordering matches visual stacking */}
                {[...layout.motifs].reverse().map((m, revIdx) => {
                  const isSelected = m.id === layout.selectedMotifId;
                  const canMoveUp = revIdx > 0;
                  const canMoveDown = revIdx < layout.motifs.length - 1;
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        'flex items-center gap-1.5 py-2 transition',
                        isSelected ? 'bg-teal-soft/50 -mx-2 px-2 rounded-lg' : 'hover:bg-paper/40',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectMotif(m.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className={cn('truncate text-xs font-semibold', m.visible ? 'text-ink' : 'text-ink-soft line-through')}>
                          {m.label}
                        </div>
                        <div className="text-[10.5px] text-ink-soft tabular-nums">
                          {m.widthStitches}×{m.heightRounds} · c{m.col + 1}, r{grid.rows - m.row}
                          {m.repeatX > 1 ? ` · ×${m.repeatX}` : ''}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          onClick={() => onReorderMotif(m.id, 'up')}
                          disabled={!canMoveUp}
                          className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                          title="Bring forward"
                          aria-label="Bring motif forward"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderMotif(m.id, 'down')}
                          disabled={!canMoveDown}
                          className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                          title="Send backward"
                          aria-label="Send motif backward"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateMotif(m.id, { visible: !m.visible })}
                          className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                          title={m.visible ? 'Hide motif' : 'Show motif'}
                          aria-label={m.visible ? 'Hide motif' : 'Show motif'}
                        >
                          {m.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateMotif(m.id, { locked: !m.locked })}
                          className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                          title={m.locked ? 'Unlock motif' : 'Lock motif'}
                          aria-label={m.locked ? 'Unlock motif' : 'Lock motif'}
                        >
                          {m.locked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Selected Motif Transform & Zones */}
      {selected && (
        <section>
          <SectionHeading
            title="Adjust motif"
            open={openTransform}
            onToggle={() => setOpenTransform((v) => !v)}
            meta={selected.label}
          />
          {openTransform && (
            <div className="space-y-3.5 px-4 pb-6">
              {/* Quick Preset Zones */}
              <div>
                <span className="mb-1.5 block text-[11px] font-medium text-ink-soft">Quick placement zones</span>
                <div className="grid grid-cols-5 gap-1">
                  {PRESET_ZONES.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      disabled={selected.locked}
                      onClick={() => onUpdateMotif(selected.id, computePresetZone(selected, z.id, layout, grid))}
                      className={cn(
                        'rounded-lg border px-1 py-1.5 text-[10.5px] font-semibold transition whitespace-nowrap disabled:opacity-40',
                        selected.presetZone === z.id
                          ? 'border-teal bg-teal text-white'
                          : 'border-line bg-white text-ink-soft hover:border-ink/30 hover:text-ink',
                      )}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Position & Nudge */}
              <div>
                <div className="mb-1.5 grid grid-cols-2 gap-2">
                  <NumberInput
                    label="Left col"
                    value={selected.col + 1}
                    min={-300}
                    max={300}
                    onChange={(v) => onUpdateMotif(selected.id, { col: Math.round(v) - 1, presetZone: 'custom' })}
                  />
                  <NumberInput
                    label="Top row (from top)"
                    value={selected.row + 1}
                    min={-300}
                    max={300}
                    onChange={(v) => onUpdateMotif(selected.id, { row: Math.round(v) - 1, presetZone: 'custom' })}
                  />
                </div>
                <div className="flex items-center justify-between gap-1 rounded-xl bg-paper/70 p-1">
                  <button type="button" disabled={selected.locked} onClick={() => nudge(0, -1)} className="icon-btn h-7 w-7 sm:h-7 sm:w-7" title="Nudge left 1 st" aria-label="Nudge left">
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" disabled={selected.locked} onClick={() => nudge(-1, 0)} className="icon-btn h-7 w-7 sm:h-7 sm:w-7" title="Nudge up 1 row" aria-label="Nudge up">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" disabled={selected.locked} onClick={() => nudge(1, 0)} className="icon-btn h-7 w-7 sm:h-7 sm:w-7" title="Nudge down 1 row" aria-label="Nudge down">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" disabled={selected.locked} onClick={() => nudge(0, 1)} className="icon-btn h-7 w-7 sm:h-7 sm:w-7" title="Nudge right 1 st" aria-label="Nudge right">
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <span className="h-4 w-px bg-line-strong" />
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() => onUpdateMotif(selected.id, { flipX: !selected.flipX })}
                    className={cn('icon-btn h-7 w-7 sm:h-7 sm:w-7', selected.flipX && 'bg-ink text-cream hover:bg-ink hover:text-cream')}
                    title="Flip horizontally"
                    aria-label="Flip horizontally"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() => onUpdateMotif(selected.id, { flipY: !selected.flipY })}
                    className={cn('icon-btn h-7 w-7 sm:h-7 sm:w-7', selected.flipY && 'bg-ink text-cream hover:bg-ink hover:text-cream')}
                    title="Flip vertically"
                    aria-label="Flip vertically"
                  >
                    <FlipVertical2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Scale with Aspect Lock */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-ink-soft">Motif scale</span>
                  <button
                    type="button"
                    onClick={() => onUpdateMotif(selected.id, { lockAspect: !selected.lockAspect })}
                    className={cn(
                      'inline-flex items-center gap-1 text-[10.5px] font-semibold',
                      selected.lockAspect ? 'text-teal-dark' : 'text-ink-soft',
                    )}
                  >
                    {selected.lockAspect ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    {selected.lockAspect ? 'Aspect locked' : 'Free stretch'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <NumberInput
                    label="Width"
                    value={selected.widthStitches}
                    min={2}
                    max={200}
                    suffix="st"
                    onChange={handleWidthChange}
                  />
                  <NumberInput
                    label="Height"
                    value={selected.heightRounds}
                    min={2}
                    max={200}
                    suffix="rnd"
                    onChange={(v) => {
                      const nextH = Math.max(2, Math.min(200, Math.round(v)));
                      if (selected.lockAspect) {
                        const nextW = Math.max(2, Math.min(200, Math.round((nextH * selectedAspect) / grid.cellAspect)));
                        onUpdateMotif(selected.id, { widthStitches: nextW, heightRounds: nextH, presetZone: 'custom' });
                      } else {
                        onUpdateMotif(selected.id, { heightRounds: nextH, presetZone: 'custom' });
                      }
                    }}
                  />
                </div>
                <input
                  type="range"
                  min={4}
                  max={Math.max(24, grid.cols)}
                  value={selected.widthStitches}
                  disabled={selected.locked}
                  onChange={(e) => handleWidthChange(Number(e.target.value))}
                  className="mt-2 w-full accent-teal cursor-pointer disabled:opacity-40"
                  aria-label="Scale motif width"
                />
              </div>

              {/* Tile / Horizontal Repeat */}
              <div className="grid grid-cols-2 gap-2">
                <NumberInput
                  label="Horizontal repeat"
                  value={selected.repeatX}
                  min={1}
                  max={24}
                  suffix="×"
                  onChange={(v) => onUpdateMotif(selected.id, { repeatX: Math.round(v), presetZone: 'custom' })}
                />
                <NumberInput
                  label="Gap between"
                  value={selected.gapCols}
                  min={0}
                  max={60}
                  suffix="st"
                  onChange={(v) => onUpdateMotif(selected.id, { gapCols: Math.round(v) })}
                />
              </div>

              {/* Duplicate / Delete */}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => onDuplicateMotif(selected.id)} className="btn btn-outline flex-1 px-2.5 py-1.5 text-[11.5px]">
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMotif(selected.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-coral/35 bg-coral-soft/60 px-3 py-1.5 text-[11.5px] font-semibold text-coral-dark transition hover:bg-coral-soft"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Library chart picker modal */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={() => setPickerOpen(false)} />
          <div className="animate-pop relative flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop" role="dialog" aria-label="Add motif from chart library">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h3 className="font-display text-lg font-semibold text-ink">Add motif from library</h3>
              <button type="button" onClick={() => setPickerOpen(false)} className="icon-btn" aria-label="Close picker">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-line px-5 py-3">
              <input
                type="search"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search charts…"
                className="input py-2 text-xs"
              />
            </div>
            <div className="thin-scroll flex-1 overflow-y-auto px-3 py-2">
              {filteredCharts.length === 0 ? (
                <p className="p-4 text-center text-xs text-ink-soft">No matching charts found.</p>
              ) : (
                <div className="divide-y divide-line">
                  {filteredCharts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={loadingMotifChartId === c.id}
                      onClick={() => {
                        onAddLibraryChart(c.id);
                        setPickerOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition hover:bg-paper/70"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-ink">{c.title}</div>
                        <div className="text-[11px] text-ink-soft tabular-nums">
                          {c.width} × {c.height} · {c.colorsUsed} colors
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-teal-dark">
                        {loadingMotifChartId === c.id ? 'Adding…' : 'Add'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
