import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  Minus,
  Pencil,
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
  type SweaterConstruction,
} from '@stitchgrid/core';
import {
  BEANIE_SIZE_PRESETS,
  SWEATER_CONSTRUCTION_OPTIONS,
  SWEATER_SIZE_PRESETS,
  computePresetZone,
  type ResolvedGarmentGrid,
} from '@/lib/garmentStudio';
import { api, renderUrl, type GaugePresetRecord } from '@/lib/api';
import {
  DEFAULT_GAUGE_PRESETS,
  loadGaugePresets,
  matchesGaugePreset,
  type SavedGaugePreset,
} from '@/lib/gaugePresets';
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
  onEditMotif: (id: string) => void;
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
      className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition hover:bg-paper/45"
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

interface PresetDraft {
  name: string;
  swatchWidthCm: number;
  swatchHeightCm: number;
  stitches: number;
  rows: number;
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
  onEditMotif,
}: GarmentLeftRailProps) {
  const queryClient = useQueryClient();
  const [openSize, setOpenSize] = useState(true);
  const [openDetails, setOpenDetails] = useState(false);
  const [openGauge, setOpenGauge] = useState(true);
  const [openMotifs, setOpenMotifs] = useState(true);
  const [openTransform, setOpenTransform] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  // Saved nicknamed gauge presets synced with SQLite via API
  const presetsQuery = useQuery({
    queryKey: ['gauge-presets'],
    queryFn: api.listGaugePresets,
  });
  const gaugePresets: GaugePresetRecord[] = presetsQuery.data?.presets ?? [];
  const [presetError, setPresetError] = useState<string | null>(null);
  const [addingPreset, setAddingPreset] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [importingLocal, setImportingLocal] = useState(false);
  const [draft, setDraft] = useState<PresetDraft>({
    name: '',
    swatchWidthCm: layout.gauge.swatchWidthCm,
    swatchHeightCm: layout.gauge.swatchHeightCm,
    stitches: layout.gauge.stitches,
    rows: layout.gauge.rows,
  });

  // One-time browser preset import helper if user already saved custom presets locally
  const localOnlyPresets = useMemo(() => {
    const local = loadGaugePresets();
    const defaultIds = new Set(DEFAULT_GAUGE_PRESETS.map((p) => p.id));
    return local.filter((p) => !defaultIds.has(p.id) && !gaugePresets.some((dbP) => dbP.name.toLowerCase() === p.name.toLowerCase()));
  }, [gaugePresets]);

  const createPresetMut = useMutation({
    mutationFn: api.createGaugePreset,
    onSuccess: (created) => {
      setPresetError(null);
      void queryClient.invalidateQueries({ queryKey: ['gauge-presets'] });
      onPatchLayout({
        gauge: {
          ...layout.gauge,
          swatchWidthCm: created.swatchWidthCm,
          swatchHeightCm: created.swatchHeightCm,
          stitches: created.stitches,
          rows: created.rows,
          yarn: created.name,
        },
      });
      setAddingPreset(false);
      setDraft((d) => ({ ...d, name: '' }));
    },
    onError: (err) => setPresetError((err as Error)?.message || 'Could not save preset.'),
  });

  const updatePresetMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PresetDraft }) => api.updateGaugePreset(id, patch),
    onSuccess: (updated) => {
      setPresetError(null);
      void queryClient.invalidateQueries({ queryKey: ['gauge-presets'] });
      if (activeGaugePreset?.id === updated.id) {
        onPatchLayout({
          gauge: {
            ...layout.gauge,
            swatchWidthCm: updated.swatchWidthCm,
            swatchHeightCm: updated.swatchHeightCm,
            stitches: updated.stitches,
            rows: updated.rows,
            yarn: updated.name,
          },
        });
      }
      setEditingPresetId(null);
    },
    onError: (err) => setPresetError((err as Error)?.message || 'Could not update preset.'),
  });

  const deletePresetMut = useMutation({
    mutationFn: api.deleteGaugePreset,
    onSuccess: (_res, id) => {
      setPresetError(null);
      if (editingPresetId === id) setEditingPresetId(null);
      void queryClient.invalidateQueries({ queryKey: ['gauge-presets'] });
    },
    onError: (err) => setPresetError((err as Error)?.message || 'Could not delete preset.'),
  });

  const sizePresets = layout.garment === 'beanie' ? BEANIE_SIZE_PRESETS : SWEATER_SIZE_PRESETS;
  const activeGaugePreset = gaugePresets.find((p) => matchesGaugePreset(layout.gauge, p)) ?? null;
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

  const startAddPreset = () => {
    setEditingPresetId(null);
    setDraft({
      name: '',
      swatchWidthCm: layout.gauge.swatchWidthCm,
      swatchHeightCm: layout.gauge.swatchHeightCm,
      stitches: layout.gauge.stitches,
      rows: layout.gauge.rows,
    });
    setAddingPreset(true);
  };

  const startEditPreset = (preset: SavedGaugePreset) => {
    setAddingPreset(false);
    setEditingPresetId(preset.id);
    setDraft({
      name: preset.name,
      swatchWidthCm: preset.swatchWidthCm,
      swatchHeightCm: preset.swatchHeightCm,
      stitches: preset.stitches,
      rows: preset.rows,
    });
  };

  const commitNewPreset = () => {
    const name = draft.name.trim().slice(0, 40);
    if (!name) return;
    createPresetMut.mutate({
      name,
      swatchWidthCm: Math.max(1, Math.min(50, draft.swatchWidthCm)),
      swatchHeightCm: Math.max(1, Math.min(50, draft.swatchHeightCm)),
      stitches: Math.max(1, Math.min(200, Math.round(draft.stitches))),
      rows: Math.max(1, Math.min(250, Math.round(draft.rows))),
    });
  };

  const commitEditPreset = () => {
    if (!editingPresetId) return;
    const name = draft.name.trim().slice(0, 40);
    if (!name) return;
    updatePresetMut.mutate({
      id: editingPresetId,
      patch: {
        name,
        swatchWidthCm: Math.max(1, Math.min(50, draft.swatchWidthCm)),
        swatchHeightCm: Math.max(1, Math.min(50, draft.swatchHeightCm)),
        stitches: Math.max(1, Math.min(200, Math.round(draft.stitches))),
        rows: Math.max(1, Math.min(250, Math.round(draft.rows))),
      },
    });
  };

  const seedPresets = async (items: SavedGaugePreset[]) => {
    if (importingLocal || items.length === 0) return;
    setImportingLocal(true);
    setPresetError(null);
    try {
      for (const item of items) {
        await api.createGaugePreset({
          name: item.name,
          swatchWidthCm: item.swatchWidthCm,
          swatchHeightCm: item.swatchHeightCm,
          stitches: item.stitches,
          rows: item.rows,
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['gauge-presets'] });
    } catch (err) {
      setPresetError((err as Error)?.message || 'Could not import presets.');
    } finally {
      setImportingLocal(false);
    }
  };

  const applyPreset = (preset: SavedGaugePreset) => {
    onPatchLayout({
      gauge: {
        ...layout.gauge,
        swatchWidthCm: preset.swatchWidthCm,
        swatchHeightCm: preset.swatchHeightCm,
        stitches: preset.stitches,
        rows: preset.rows,
        yarn: preset.name,
      },
    });
  };

  const deletePreset = (id: string) => {
    deletePresetMut.mutate(id);
  };

  const hasGridOverride = layout.gridOverrides.cols !== null || layout.gridOverrides.rows !== null;

  return (
    <aside className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto border-r border-line bg-cream lg:w-[336px]" aria-label="Garment setup and motifs">
      {/* 1. Garment & Size */}
      <section className="border-b border-line">
        <SectionHeading
          title="Garment & size"
          open={openSize}
          onToggle={() => setOpenSize((v) => !v)}
          meta={`${grid.cols}×${grid.rows} st`}
        />
        {openSize && (
          <div className="space-y-3 px-4 pb-3.5">
            <div className="flex flex-wrap gap-1">
              {sizePresets.map((p) => {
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

            {layout.garment === 'sweater' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-ink-soft">
                  <span>Construction</span>
                  <span className="truncate pl-2 text-ink">
                    {SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.label ?? 'Drop shoulder'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1" role="group" aria-label="Sweater construction">
                  {SWEATER_CONSTRUCTION_OPTIONS.map((opt) => {
                    const active = (layout.sweater.construction ?? 'drop') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onPatchLayout({
                            sweater: { ...layout.sweater, construction: opt.id as SweaterConstruction },
                            wrapX: opt.id === 'yoke' ? true : layout.wrapX,
                          })
                        }
                        title={opt.description}
                        aria-pressed={active}
                        className={cn(
                          'rounded-lg border px-1 py-1.5 text-[10.5px] font-semibold transition whitespace-nowrap',
                          active
                            ? 'border-teal bg-teal text-white'
                            : 'border-line bg-white text-ink-soft hover:border-ink/30 hover:text-ink',
                        )}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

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

            {/* Compact grid nudge */}
            <div className="space-y-1.5">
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
                  <span className="text-[11px] font-semibold text-ink tabular-nums">{grid.cols} st</span>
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
                  <span className="text-[11px] font-semibold text-ink tabular-nums">{grid.rows} r</span>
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
              <div className="flex items-center justify-between text-[10.5px] text-ink-soft tabular-nums">
                <span>
                  Actual: <strong className="text-ink">{grid.actualWidthCm}×{grid.actualHeightCm} cm</strong>
                </span>
                {hasGridOverride && (
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { cols: null, rows: null } })}
                    className="inline-flex items-center gap-1 font-semibold text-teal-dark hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" /> Auto
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible secondary shaping & checks */}
            <div className="border-t border-line/80 pt-2">
              <button
                type="button"
                onClick={() => setOpenDetails((v) => !v)}
                className="flex w-full items-center justify-between text-[11px] font-semibold text-ink-soft transition hover:text-ink"
                aria-expanded={openDetails}
              >
                <span>Rib, guides &amp; checks</span>
                {openDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {openDetails && (
                <div className="mt-2.5 space-y-2.5">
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
                  {layout.wrapX && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white px-2.5 py-1.5">
                      <span className="text-[11px] font-medium text-ink-soft">Shift BOR view</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onPatchLayout({
                              borShiftCols: ((layout.borShiftCols - 1) % grid.cols + grid.cols) % grid.cols,
                            })
                          }
                          className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                          aria-label="Shift BOR left 1 stitch"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="min-w-[34px] text-center text-[11px] font-semibold text-ink tabular-nums">
                          {((layout.borShiftCols % grid.cols) + grid.cols) % grid.cols} st
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onPatchLayout({
                              borShiftCols: ((layout.borShiftCols + 1) % grid.cols + grid.cols) % grid.cols,
                            })
                          }
                          className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                          aria-label="Shift BOR right 1 stitch"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        {layout.borShiftCols !== 0 && (
                          <button
                            type="button"
                            onClick={() => onPatchLayout({ borShiftCols: 0 })}
                            className="ml-0.5 text-[10px] font-semibold text-teal-dark hover:underline"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Separate Yarn Gauge Section with Saved Nicknamed Presets */}
      <section className="border-b border-line">
        <SectionHeading
          title="Yarn gauge"
          open={openGauge}
          onToggle={() => setOpenGauge((v) => !v)}
          meta={activeGaugePreset ? activeGaugePreset.name : `${layout.gauge.stitches}×${layout.gauge.rows}`}
        />
        {openGauge && (
          <div className="space-y-3 px-4 pb-3.5">
            {/* Active swatch inputs */}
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

            {/* Saved presets header */}
            <div className="space-y-1.5 border-t border-line/80 pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-soft">Saved presets</span>
                <div className="flex items-center gap-2">
                  {gaugePresets.length === 0 && !presetsQuery.isPending && (
                    <button
                      type="button"
                      disabled={importingLocal}
                      onClick={() => void seedPresets(DEFAULT_GAUGE_PRESETS)}
                      className="text-[10.5px] font-semibold text-ink-soft hover:text-ink hover:underline disabled:opacity-50"
                    >
                      {importingLocal ? 'Adding…' : 'Load starters'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={addingPreset ? () => setAddingPreset(false) : startAddPreset}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-teal-dark hover:underline"
                  >
                    {addingPreset ? (
                      <>
                        <X className="h-3 w-3" /> Cancel
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" /> Save preset
                      </>
                    )}
                  </button>
                </div>
              </div>

              {presetError && (
                <p className="rounded-lg border border-coral/30 bg-coral-soft px-2 py-1 text-[10.5px] font-medium text-coral-dark">
                  {presetError}
                </p>
              )}

              {localOnlyPresets.length > 0 && (
                <button
                  type="button"
                  disabled={importingLocal}
                  onClick={() => void seedPresets(localOnlyPresets)}
                  className="w-full rounded-lg border border-dashed border-teal/40 bg-teal-soft/35 px-2.5 py-1.5 text-[10.5px] font-semibold text-teal-dark transition hover:bg-teal-soft/60 disabled:opacity-50"
                >
                  {importingLocal ? 'Syncing…' : `Import ${localOnlyPresets.length} browser preset${localOnlyPresets.length > 1 ? 's' : ''} to account`}
                </button>
              )}

              {presetsQuery.isPending && <p className="text-[10.5px] text-ink-soft">Loading saved presets…</p>}

              {/* Inline add preset form */}
              {addingPreset && (
                <div className="space-y-2 rounded-xl border border-teal/35 bg-white p-2.5">
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitNewPreset();
                      if (e.key === 'Escape') setAddingPreset(false);
                    }}
                    placeholder="Nickname (e.g. Malabrigo Rios)"
                    maxLength={40}
                    autoFocus
                    className="input px-2.5 py-1.5 text-xs font-medium"
                  />
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-soft tabular-nums">
                    <span>
                      {draft.stitches} st × {draft.rows} r / {draft.swatchWidthCm}×{draft.swatchHeightCm} cm
                    </span>
                    <button
                      type="button"
                      disabled={!draft.name.trim()}
                      onClick={commitNewPreset}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-teal-dark disabled:opacity-40"
                    >
                      <Check className="h-3 w-3" /> Save
                    </button>
                  </div>
                </div>
              )}

              {/* Preset rows */}
              {gaugePresets.length > 0 && (
                <div className="divide-y divide-line rounded-xl border border-line bg-white/75">
                  {gaugePresets.map((preset) => {
                    const isActive = activeGaugePreset?.id === preset.id;
                    const isEditing = editingPresetId === preset.id;

                    if (isEditing) {
                      return (
                        <div key={preset.id} className="space-y-2 p-2.5">
                          <input
                            type="text"
                            value={draft.name}
                            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitEditPreset();
                              if (e.key === 'Escape') setEditingPresetId(null);
                            }}
                            placeholder="Preset nickname"
                            maxLength={40}
                            autoFocus
                            className="input px-2 py-1 text-xs font-semibold"
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <NumberInput
                              label="Stitches"
                              value={draft.stitches}
                              min={1}
                              max={200}
                              suffix="st"
                              onChange={(v) => setDraft((d) => ({ ...d, stitches: Math.round(v) }))}
                            />
                            <NumberInput
                              label="Rows"
                              value={draft.rows}
                              min={1}
                              max={250}
                              suffix="rnd"
                              onChange={(v) => setDraft((d) => ({ ...d, rows: Math.round(v) }))}
                            />
                            <NumberInput
                              label="Swatch W"
                              value={draft.swatchWidthCm}
                              min={1}
                              max={50}
                              step={0.5}
                              suffix="cm"
                              onChange={(v) => setDraft((d) => ({ ...d, swatchWidthCm: v }))}
                            />
                            <NumberInput
                              label="Swatch H"
                              value={draft.swatchHeightCm}
                              min={1}
                              max={50}
                              step={0.5}
                              suffix="cm"
                              onChange={(v) => setDraft((d) => ({ ...d, swatchHeightCm: v }))}
                            />
                          </div>
                          <div className="flex justify-end gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => setEditingPresetId(null)}
                              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-ink-soft hover:bg-paper hover:text-ink"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!draft.name.trim()}
                              onClick={commitEditPreset}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-teal-dark disabled:opacity-40"
                            >
                              <Check className="h-3 w-3" /> Update
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={preset.id}
                        className={cn(
                          'flex items-center gap-1.5 px-2.5 py-1.5 transition first:rounded-t-xl last:rounded-b-xl',
                          isActive ? 'bg-teal-soft/55' : 'hover:bg-paper/50',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => applyPreset(preset)}
                          className="min-w-0 flex-1 text-left"
                          title={`Apply ${preset.name}`}
                        >
                          <div className={cn('truncate text-[11.5px] font-semibold', isActive ? 'text-teal-dark' : 'text-ink')}>
                            {preset.name}
                          </div>
                          <div className="text-[10px] text-ink-soft tabular-nums">
                            {preset.stitches}×{preset.rows} / {preset.swatchWidthCm}×{preset.swatchHeightCm} cm
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            onClick={() => startEditPreset(preset)}
                            className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
                            title="Edit preset"
                            aria-label={`Edit ${preset.name}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePreset(preset.id)}
                            className="icon-btn h-6 w-6 hover:text-coral-dark sm:h-6 sm:w-6"
                            title="Delete preset"
                            aria-label={`Delete ${preset.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. Motif Stack (with inline Copy & Delete icon buttons) */}
      <section className="border-b border-line">
        <SectionHeading
          title="Motifs"
          open={openMotifs}
          onToggle={() => setOpenMotifs((v) => !v)}
          meta={`${layout.motifs.length}`}
        />
        {openMotifs && (
          <div className="space-y-2 px-4 pb-3.5">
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
              <p className="py-1.5 text-[11px] text-ink-soft">No motifs placed yet.</p>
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
                        'flex items-center gap-1 py-1.5 transition',
                        isSelected ? '-mx-2 rounded-lg bg-teal-soft/50 px-2' : 'hover:bg-paper/40',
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
                        <div className="text-[10px] text-ink-soft tabular-nums">
                          {m.widthStitches}×{m.heightRounds} · c{m.col + 1}, r{grid.rows - m.row}
                          {m.repeatX > 1 ? ` · ×${m.repeatX}` : ''}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          onClick={() => onEditMotif(m.id)}
                          className="icon-btn h-[22px] w-[22px] text-teal-dark hover:bg-teal-soft sm:h-[22px] sm:w-[22px]"
                          title="Quick-edit motif pixels"
                          aria-label={`Quick edit ${m.label}`}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderMotif(m.id, 'up')}
                          disabled={!canMoveUp}
                          className="icon-btn h-[22px] w-[22px] sm:h-[22px] sm:w-[22px]"
                          title="Bring forward"
                          aria-label="Bring motif forward"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorderMotif(m.id, 'down')}
                          disabled={!canMoveDown}
                          className="icon-btn h-[22px] w-[22px] sm:h-[22px] sm:w-[22px]"
                          title="Send backward"
                          aria-label="Send motif backward"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateMotif(m.id)}
                          className="icon-btn h-[22px] w-[22px] sm:h-[22px] sm:w-[22px]"
                          title="Duplicate motif"
                          aria-label="Duplicate motif"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateMotif(m.id, { visible: !m.visible })}
                          className="icon-btn h-[22px] w-[22px] sm:h-[22px] sm:w-[22px]"
                          title={m.visible ? 'Hide motif' : 'Show motif'}
                          aria-label={m.visible ? 'Hide motif' : 'Show motif'}
                        >
                          {m.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateMotif(m.id, { locked: !m.locked })}
                          className="icon-btn h-[22px] w-[22px] sm:h-[22px] sm:w-[22px]"
                          title={m.locked ? 'Unlock motif' : 'Lock motif'}
                          aria-label={m.locked ? 'Unlock motif' : 'Lock motif'}
                        >
                          {m.locked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMotif(m.id)}
                          className="icon-btn h-[22px] w-[22px] text-ink-soft hover:bg-coral-soft hover:text-coral-dark sm:h-[22px] sm:w-[22px]"
                          title="Delete motif"
                          aria-label={`Delete ${m.label}`}
                        >
                          <Trash2 className="h-3 w-3" />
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

      {/* 4. Selected Motif Transform & Zones */}
      {selected && (
        <section>
          <SectionHeading
            title="Adjust motif"
            open={openTransform}
            onToggle={() => setOpenTransform((v) => !v)}
            meta={selected.label}
          />
          {openTransform && (
            <div className="space-y-3 px-4 pb-6">
              {/* Inline motif nickname + Quick-edit trigger */}
              <div className="flex items-end gap-1.5">
                <label className="min-w-0 flex-1">
                  <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">Motif label</span>
                  <input
                    type="text"
                    value={selected.label}
                    onChange={(e) => onUpdateMotif(selected.id, { label: e.target.value.slice(0, 60) }, false)}
                    onBlur={() => onUpdateMotif(selected.id, { label: selected.label.trim() || 'Motif' }, true)}
                    className="input px-2.5 py-1.5 text-xs font-semibold"
                    maxLength={60}
                    placeholder="Motif name"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => onEditMotif(selected.id)}
                  className="btn btn-outline shrink-0 px-2.5 py-1.5 text-[11px]"
                  title="Edit source motif pixels in a popup"
                >
                  <Pencil className="h-3 w-3 text-teal-dark" /> Edit pixels
                </button>
              </div>

              {/* Quick Preset Zones */}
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

              {/* Position & Nudge */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <NumberInput
                    label="Left col"
                    value={selected.col + 1}
                    min={-300}
                    max={300}
                    onChange={(v) => onUpdateMotif(selected.id, { col: Math.round(v) - 1, presetZone: 'custom' })}
                  />
                  <NumberInput
                    label="Top row"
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
                  <span className="text-[11px] font-medium text-ink-soft">Scale</span>
                  <button
                    type="button"
                    onClick={() => onUpdateMotif(selected.id, { lockAspect: !selected.lockAspect })}
                    className={cn(
                      'inline-flex items-center gap-1 text-[10.5px] font-semibold',
                      selected.lockAspect ? 'text-teal-dark' : 'text-ink-soft',
                    )}
                  >
                    {selected.lockAspect ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    {selected.lockAspect ? 'Locked' : 'Free'}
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
                  label="Repeat"
                  value={selected.repeatX}
                  min={1}
                  max={24}
                  suffix="×"
                  onChange={(v) => onUpdateMotif(selected.id, { repeatX: Math.round(v), presetZone: 'custom' })}
                />
                <NumberInput
                  label="Gap"
                  value={selected.gapCols}
                  min={0}
                  max={60}
                  suffix="st"
                  onChange={(v) => onUpdateMotif(selected.id, { gapCols: Math.round(v) })}
                />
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
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-paper/70"
                    >
                      <div className="editor-bg flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line p-1">
                        <img
                          src={renderUrl(c.id, { cellSize: 8, grid: false, numbers: false, legend: false, symbols: false })}
                          alt=""
                          className="max-h-full max-w-full rounded-sm"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-ink">{c.title}</div>
                        <div className="text-[11px] text-ink-soft tabular-nums">
                          {c.width} × {c.height} · {c.colorsUsed} colors
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-teal-dark">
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
