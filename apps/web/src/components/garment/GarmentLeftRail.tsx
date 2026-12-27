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
  type GarmentStripeBand,
  type RibType,
  type SweaterConstruction,
} from '@stitchgrid/core';
import {
  BEANIE_SIZE_PRESETS,
  SWEATER_CONSTRUCTION_OPTIONS,
  SWEATER_SIZE_PRESETS,
  computePresetZone,
  makeStripeId,
  type ResolvedGarmentGrid,
} from '@/lib/garmentStudio';
import {
  MITTEN_SIZE_PRESETS,
  type StudioGarmentMode,
  type YarnWeightEstimate,
} from '@/lib/garmentPrefs';
import { formatMotifScaleDelta } from '@/components/garment/GarmentGridCanvas';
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
  garmentMode: StudioGarmentMode;
  grid: ResolvedGarmentGrid;
  primaryDoc: ChartRecord;
  sourcesById: Record<string, ChartRecord>;
  libraryCharts: ChartSummary[];
  loadingMotifChartId: string | null;
  swatchWeightG: number | null;
  onChangeSwatchWeightG: (g: number | null) => void;
  weightEstimate: YarnWeightEstimate | null;
  onPatchLayout: (patch: Partial<GarmentLayoutState>) => void;
  onUpdateMotif: (id: string, patch: Partial<GarmentMotifItem>, commit?: boolean) => void;
  onSelectMotif: (id: string | null) => void;
  onAddCurrentChart: () => void;
  onAddLibraryChart: (chartId: string) => void;
  onDuplicateMotif: (id: string) => void;
  onDeleteMotif: (id: string) => void;
  onReorderMotif: (id: string, dir: 'up' | 'down') => void;
  onEditMotif: (id: string) => void;
  hasPrimaryChart?: boolean;
  garmentColors?: string[];
  onSwapGarmentColor?: (fromHex: string, toHex: string) => void;
}

const PRESET_ZONES: Array<{ id: GarmentPresetZone; label: string }> = [
  { id: 'center', label: 'Center' },
  { id: 'yoke', label: 'Yoke' },
  { id: 'band', label: 'Band' },
  { id: 'hem', label: 'Hem' },
  { id: 'pocket', label: 'Pocket' },
];

const INPUT_CLASS =
  'w-full rounded-lg border border-[#dce1e8] bg-[#f6f7f9] px-2.5 py-1.5 text-xs font-semibold text-[#161e24] outline-none transition placeholder:font-normal placeholder:text-[#8c95a3] focus:border-[#22736c] focus:bg-white focus:ring-2 focus:ring-[#22736c]/15';

const ICON_BTN_CLASS =
  'inline-flex items-center justify-center rounded-md text-[#667085] transition hover:bg-[#eef0f3] hover:text-[#161e24] disabled:cursor-not-allowed disabled:opacity-35';

function AccordionHeading({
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
      className={cn(
        'flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition',
        open ? 'bg-[#fafbfc]' : 'bg-white hover:bg-[#f6f7f9]',
      )}
      aria-expanded={open}
    >
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#161e24] whitespace-nowrap">{title}</span>
        {meta && <span className="truncate text-[11px] font-medium text-[#667085] tabular-nums">{meta}</span>}
      </span>
      {open ? (
        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
      ) : (
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8c95a3]" />
      )}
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
  disabled,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-medium text-[#667085]">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) onChange(parsed);
          }}
          className={cn(INPUT_CLASS, 'tabular-nums disabled:opacity-50', suffix ? 'pr-8' : 'pr-2.5')}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-[#8c95a3]">{suffix}</span>
        )}
      </span>
    </label>
  );
}

function modeLabel(mode: StudioGarmentMode): string {
  if (mode === 'beanie') return 'Beanie';
  if (mode === 'sweater') return 'Sweater';
  if (mode === 'mittens') return 'Mittens';
  return 'Free';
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
  garmentMode,
  grid,
  primaryDoc,
  sourcesById,
  libraryCharts,
  loadingMotifChartId,
  swatchWeightG,
  onChangeSwatchWeightG,
  weightEstimate,
  onPatchLayout,
  onUpdateMotif,
  onSelectMotif,
  onAddCurrentChart,
  onAddLibraryChart,
  onDuplicateMotif,
  onDeleteMotif,
  onReorderMotif,
  onEditMotif,
  hasPrimaryChart = true,
  garmentColors = [],
  onSwapGarmentColor,
}: GarmentLeftRailProps) {
  const queryClient = useQueryClient();

  // All accordions closed by default for crisp visual hierarchy
  const [openSize, setOpenSize] = useState(false);
  const [openDetails, setOpenDetails] = useState(false);
  const [openGauge, setOpenGauge] = useState(false);
  const [openPresets, setOpenPresets] = useState(false);
  const [openMotifs, setOpenMotifs] = useState(false);
  const [openStripes, setOpenStripes] = useState(false);

  // Background & stripes local form state (1-based row numbers counted from bottom cast-on edge)
  const [swapFromHex, setSwapFromHex] = useState<string>(layout.baseYarnHex.toLowerCase());
  const [swapToHex, setSwapToHex] = useState<string>('#28364b');
  const [stripeFromRow, setStripeFromRow] = useState<number>(1);
  const [stripeToRow, setStripeToRow] = useState<number>(4);
  const [stripeHex, setStripeHex] = useState<string>('#d95334');
  const [stripeLabel, setStripeLabel] = useState<string>('');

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

  const localOnlyPresets = useMemo(() => {
    const local = loadGaugePresets();
    const defaultIds = new Set(DEFAULT_GAUGE_PRESETS.map((p) => p.id));
    return local.filter(
      (p) => !defaultIds.has(p.id) && !gaugePresets.some((dbP) => dbP.name.toLowerCase() === p.name.toLowerCase()),
    );
  }, [gaugePresets]);

  const activeGaugePreset = gaugePresets.find((p) => matchesGaugePreset(layout.gauge, p)) ?? null;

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

  const sizePresets =
    garmentMode === 'beanie'
      ? BEANIE_SIZE_PRESETS
      : garmentMode === 'sweater'
        ? SWEATER_SIZE_PRESETS
        : garmentMode === 'mittens'
          ? MITTEN_SIZE_PRESETS
          : [];

  const filteredCharts = libraryCharts.filter((c) => {
    const q = pickerQuery.trim().toLowerCase();
    return !q || c.title.toLowerCase().includes(q) || c.craft.toLowerCase().includes(q);
  });

  const handleWidthChange = (m: GarmentMotifItem, srcAspect: number, nextW: number) => {
    const clampedW = Math.max(2, Math.min(200, Math.round(nextW)));
    const nextH = m.lockAspect
      ? Math.max(2, Math.min(200, motifHeightForWidth(clampedW, srcAspect, grid.cellAspect)))
      : m.heightRounds;
    onUpdateMotif(m.id, { widthStitches: clampedW, heightRounds: nextH, presetZone: 'custom' });
  };

  const nudge = (m: GarmentMotifItem, dRow: number, dCol: number) => {
    if (m.locked) return;
    const rawCol = m.col + dCol;
    const nextCol = layout.wrapX ? ((rawCol % grid.cols) + grid.cols) % grid.cols : rawCol;
    onUpdateMotif(m.id, { row: m.row + dRow, col: nextCol, presetZone: 'custom' });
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

  const hasGridOverride = layout.gridOverrides.cols !== null || layout.gridOverrides.rows !== null;

  const widthLabel =
    garmentMode === 'beanie'
      ? 'Circumference'
      : garmentMode === 'mittens'
        ? 'Hand circ.'
        : garmentMode === 'free'
          ? 'Boundary width'
          : 'Panel width';
  const heightLabel =
    garmentMode === 'beanie'
      ? 'Hat height'
      : garmentMode === 'mittens'
        ? 'Mitten length'
        : garmentMode === 'free'
          ? 'Boundary height'
          : 'Body length';

  const sizeMeta =
    garmentMode === 'sweater'
      ? `Sweater · ${SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.shortLabel ?? 'Drop'} · ${grid.actualWidthCm}×${grid.actualHeightCm} cm`
      : `${modeLabel(garmentMode)} · ${grid.actualWidthCm}×${grid.actualHeightCm} cm`;

  const gaugeMetaParts = [
    activeGaugePreset ? activeGaugePreset.name : `${layout.gauge.stitches}×${layout.gauge.rows}`,
  ];
  if (weightEstimate) gaugeMetaParts.push(`~${weightEstimate.totalGrams} g`);
  const gaugeMeta = gaugeMetaParts.join(' · ');

  const motifsMeta =
    layout.motifs.length === 0
      ? 'None'
      : `${layout.motifs.length} motif${layout.motifs.length === 1 ? '' : 's'}`;

  const stripes = layout.stripes ?? [];
  const stripesMeta =
    stripes.length === 0 ? 'Solid' : `${stripes.length} band${stripes.length === 1 ? '' : 's'}`;

  const availableSwapColors = useMemo(() => {
    const base = garmentColors.length > 0 ? garmentColors : [layout.baseYarnHex.toLowerCase()];
    const out = new Set<string>(base.map((h) => h.toLowerCase()));
    out.add(layout.baseYarnHex.toLowerCase());
    return Array.from(out);
  }, [garmentColors, layout.baseYarnHex]);

  const effectiveSwapFrom = availableSwapColors.includes(swapFromHex.toLowerCase())
    ? swapFromHex.toLowerCase()
    : (availableSwapColors[0] ?? layout.baseYarnHex.toLowerCase());

  const handleAddStripe = () => {
    const maxR = Math.max(1, grid.rows);
    const b1 = Math.max(1, Math.min(maxR, Math.round(Math.min(stripeFromRow, stripeToRow))));
    const b2 = Math.max(1, Math.min(maxR, Math.round(Math.max(stripeFromRow, stripeToRow))));
    // Convert 1-based bottom-up row range to 0-based top-down startRow..endRow
    const startRow = maxR - b2;
    const endRow = maxR - b1;
    const next: GarmentStripeBand = {
      id: makeStripeId(),
      startRow,
      endRow,
      hex: stripeHex.toLowerCase(),
      label: stripeLabel.trim().slice(0, 32),
    };
    onPatchLayout({ stripes: [...stripes, next] });
    setStripeLabel('');
  };

  const handleUpdateStripe = (id: string, patch: Partial<GarmentStripeBand>) => {
    onPatchLayout({
      stripes: stripes.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const handleDeleteStripe = (id: string) => {
    onPatchLayout({ stripes: stripes.filter((s) => s.id !== id) });
  };

  return (
    <aside
      className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto border-r border-[#e4e7ec] bg-white lg:w-[344px]"
      aria-label="Garment setup and motifs"
    >
      {/* 1. Garment & Size */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Garment & size"
          open={openSize}
          onToggle={() => setOpenSize((v) => !v)}
          meta={sizeMeta}
        />
        {openSize && (
          <div className="space-y-3 bg-[#fafbfc] px-4 pb-4 pt-1">
            {/* Size presets for structured garments */}
            {sizePresets.length > 0 && (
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
                        'rounded-md border px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                        active
                          ? 'border-[#161e24] bg-[#161e24] text-white'
                          : 'border-[#dce1e8] bg-white text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
                      )}
                      title={p.note}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            )}

            {garmentMode === 'free' && (
              <p className="text-[11px] leading-relaxed text-[#667085]">
                Set your custom finished boundary below (cm) or exact stitch &amp; row limits.
              </p>
            )}

            {/* Sweater Construction selector */}
            {garmentMode === 'sweater' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Construction</span>
                  <span className="truncate pl-2 font-semibold text-[#161e24]">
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
                          'rounded-md border px-1 py-1.5 text-[10.5px] font-semibold transition whitespace-nowrap',
                          active
                            ? 'border-[#22736c] bg-[#22736c] text-white'
                            : 'border-[#dce1e8] bg-white text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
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
                label={widthLabel}
                value={layout.targetSize.widthCm}
                min={5}
                max={200}
                step={0.5}
                suffix="cm"
                onChange={(v) => onPatchLayout({ targetSize: { ...layout.targetSize, widthCm: v } })}
              />
              <NumberInput
                label={heightLabel}
                value={layout.targetSize.heightCm}
                min={5}
                max={200}
                step={0.5}
                suffix="cm"
                onChange={(v) => onPatchLayout({ targetSize: { ...layout.targetSize, heightCm: v } })}
              />
            </div>

            {/* Stitch / row boundary controls */}
            <div className="space-y-1.5">
              {garmentMode === 'free' ? (
                <div className="grid grid-cols-2 gap-2">
                  <NumberInput
                    label="Boundary st"
                    value={grid.cols}
                    min={8}
                    max={200}
                    suffix="st"
                    onChange={(v) =>
                      onPatchLayout({
                        gridOverrides: {
                          ...layout.gridOverrides,
                          cols: Math.max(8, Math.min(200, Math.round(v))),
                        },
                      })
                    }
                  />
                  <NumberInput
                    label="Boundary rows"
                    value={grid.rows}
                    min={8}
                    max={200}
                    suffix="r"
                    onChange={(v) =>
                      onPatchLayout({
                        gridOverrides: {
                          ...layout.gridOverrides,
                          rows: Math.max(8, Math.min(200, Math.round(v))),
                        },
                      })
                    }
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between rounded-lg border border-[#dce1e8] bg-white px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() =>
                        onPatchLayout({ gridOverrides: { ...layout.gridOverrides, cols: Math.max(8, grid.cols - 1) } })
                      }
                      className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                      aria-label="Remove 1 column"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="text-[11px] font-semibold text-[#161e24] tabular-nums">{grid.cols} st</span>
                    <button
                      type="button"
                      onClick={() =>
                        onPatchLayout({ gridOverrides: { ...layout.gridOverrides, cols: Math.min(200, grid.cols + 1) } })
                      }
                      className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                      aria-label="Add 1 column"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[#dce1e8] bg-white px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() =>
                        onPatchLayout({ gridOverrides: { ...layout.gridOverrides, rows: Math.max(8, grid.rows - 1) } })
                      }
                      className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                      aria-label="Remove 1 row"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="text-[11px] font-semibold text-[#161e24] tabular-nums">{grid.rows} r</span>
                    <button
                      type="button"
                      onClick={() =>
                        onPatchLayout({ gridOverrides: { ...layout.gridOverrides, rows: Math.min(200, grid.rows + 1) } })
                      }
                      className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                      aria-label="Add 1 row"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[10.5px] text-[#667085] tabular-nums">
                <span>
                  Actual: <strong className="font-semibold text-[#161e24]">{grid.actualWidthCm}×{grid.actualHeightCm} cm</strong>
                  {' · '}
                  {grid.cols}×{grid.rows} st
                </span>
                {hasGridOverride && (
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { cols: null, rows: null } })}
                    className="inline-flex items-center gap-1 font-semibold text-[#22736c] hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" /> Auto
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible secondary shaping & checks */}
            <div className="border-t border-[#e4e7ec] pt-2.5">
              <button
                type="button"
                onClick={() => setOpenDetails((v) => !v)}
                className="flex w-full items-center justify-between text-[11px] font-semibold text-[#475467] transition hover:text-[#161e24]"
                aria-expanded={openDetails}
              >
                <span>Rib, guides &amp; checks</span>
                {openDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {openDetails && (
                <div className="mt-2.5 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="mb-1 block text-[10.5px] font-medium text-[#667085]">Ribbing</span>
                      <select
                        value={layout.rib.type}
                        onChange={(e) => onPatchLayout({ rib: { ...layout.rib, type: e.target.value as RibType } })}
                        className={cn(INPUT_CLASS, 'px-2')}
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
                    {garmentMode === 'beanie' ? (
                      <NumberInput
                        label="Crown wedges"
                        value={layout.beanie.crownWedges}
                        min={4}
                        max={16}
                        onChange={(v) => onPatchLayout({ beanie: { ...layout.beanie, crownWedges: Math.round(v) } })}
                      />
                    ) : garmentMode === 'sweater' ? (
                      <label className="flex items-center gap-2 pt-5 text-[11.5px] font-medium text-[#161e24]">
                        <input
                          type="checkbox"
                          checked={layout.sweater.showSeamGuides}
                          onChange={(e) =>
                            onPatchLayout({ sweater: { ...layout.sweater, showSeamGuides: e.target.checked } })
                          }
                          className="accent-[#22736c]"
                        />
                        Seam guides
                      </label>
                    ) : (
                      <div />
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
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-[11.5px] font-medium text-[#161e24]">
                    <span>Wrap horizontally around tube</span>
                    <input
                      type="checkbox"
                      checked={layout.wrapX}
                      onChange={(e) => onPatchLayout({ wrapX: e.target.checked })}
                      className="accent-[#22736c]"
                    />
                  </label>
                  {layout.wrapX && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#dce1e8] bg-white px-2.5 py-1.5">
                      <span className="text-[11px] font-medium text-[#667085]">Shift BOR view</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onPatchLayout({
                              borShiftCols: (((layout.borShiftCols - 1) % grid.cols) + grid.cols) % grid.cols,
                            })
                          }
                          className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                          aria-label="Shift BOR left 1 stitch"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="min-w-[36px] text-center text-[11px] font-semibold text-[#161e24] tabular-nums">
                          {((layout.borShiftCols % grid.cols) + grid.cols) % grid.cols} st
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onPatchLayout({
                              borShiftCols: (((layout.borShiftCols + 1) % grid.cols) + grid.cols) % grid.cols,
                            })
                          }
                          className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                          aria-label="Shift BOR right 1 stitch"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        {layout.borShiftCols !== 0 && (
                          <button
                            type="button"
                            onClick={() => onPatchLayout({ borShiftCols: 0 })}
                            className="ml-0.5 text-[10px] font-semibold text-[#22736c] hover:underline"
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

      {/* 2. Yarn Gauge (with Swatch Weight & collapsed Saved Presets) */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Yarn gauge"
          open={openGauge}
          onToggle={() => setOpenGauge((v) => !v)}
          meta={gaugeMeta}
        />
        {openGauge && (
          <div className="space-y-3 bg-[#fafbfc] px-4 pb-4 pt-1">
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

            {/* Swatch weight (g) input for total finished yarn estimate */}
            <label className="block">
              <span className="mb-1 flex items-baseline justify-between text-[10.5px] font-medium text-[#667085]">
                <span>Swatch weight (optional)</span>
                {swatchWeightG !== null && (
                  <button
                    type="button"
                    onClick={() => onChangeSwatchWeightG(null)}
                    className="text-[10px] font-semibold text-[#8c95a3] hover:text-[#161e24]"
                  >
                    Clear
                  </button>
                )}
              </span>
              <span className="relative flex items-center">
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.5}
                  max={2000}
                  step={0.5}
                  placeholder="e.g. 8"
                  value={swatchWeightG ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (!raw) {
                      onChangeSwatchWeightG(null);
                      return;
                    }
                    const n = Number(raw);
                    if (Number.isFinite(n) && n > 0 && n <= 2000) {
                      onChangeSwatchWeightG(Math.round(n * 10) / 10);
                    }
                  }}
                  className={cn(INPUT_CLASS, 'pr-7 tabular-nums')}
                />
                <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-[#8c95a3]">g</span>
              </span>
            </label>

            {weightEstimate && (
              <div className="flex items-baseline justify-between gap-2 border-t border-[#e4e7ec] pt-2 text-[11px] tabular-nums">
                <span className="truncate text-[#667085]">{weightEstimate.multiplierNote}</span>
                <span className="shrink-0 font-semibold text-[#161e24]">~{weightEstimate.totalGrams} g</span>
              </div>
            )}

            {/* Saved presets sub-accordion — CLOSED by default so "Save preset" stays tucked away */}
            <div className="border-t border-[#e4e7ec] pt-2.5">
              <button
                type="button"
                onClick={() => setOpenPresets((v) => !v)}
                className="flex w-full items-center justify-between text-[11px] font-semibold text-[#475467] transition hover:text-[#161e24]"
                aria-expanded={openPresets}
              >
                <span className="flex items-baseline gap-1.5">
                  <span>Saved presets</span>
                  <span className="text-[10.5px] font-medium text-[#8c95a3] tabular-nums">{gaugePresets.length}</span>
                </span>
                {openPresets ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {openPresets && (
                <div className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-end gap-2">
                    {gaugePresets.length === 0 && !presetsQuery.isPending && (
                      <button
                        type="button"
                        disabled={importingLocal}
                        onClick={() => void seedPresets(DEFAULT_GAUGE_PRESETS)}
                        className="text-[10.5px] font-semibold text-[#667085] hover:text-[#161e24] hover:underline disabled:opacity-50"
                      >
                        {importingLocal ? 'Adding…' : 'Load starters'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={addingPreset ? () => setAddingPreset(false) : startAddPreset}
                      className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#22736c] hover:underline whitespace-nowrap"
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

                  {presetError && (
                    <p className="rounded-lg border border-[#f2c6bc] bg-[#fef3f0] px-2.5 py-1.5 text-[10.5px] font-medium text-[#b43d22]">
                      {presetError}
                    </p>
                  )}

                  {localOnlyPresets.length > 0 && (
                    <button
                      type="button"
                      disabled={importingLocal}
                      onClick={() => void seedPresets(localOnlyPresets)}
                      className="w-full rounded-lg border border-dashed border-[#22736c]/40 bg-[#eef6f5] px-2.5 py-1.5 text-[10.5px] font-semibold text-[#1b5c56] transition hover:bg-[#e1efed] disabled:opacity-50"
                    >
                      {importingLocal
                        ? 'Syncing…'
                        : `Import ${localOnlyPresets.length} browser preset${localOnlyPresets.length > 1 ? 's' : ''} to account`}
                    </button>
                  )}

                  {presetsQuery.isPending && <p className="text-[10.5px] text-[#667085]">Loading saved presets…</p>}

                  {addingPreset && (
                    <div className="space-y-2 rounded-lg border border-[#22736c]/35 bg-white p-2.5">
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
                        className={INPUT_CLASS}
                      />
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#667085] tabular-nums">
                        <span>
                          {draft.stitches} st × {draft.rows} r / {draft.swatchWidthCm}×{draft.swatchHeightCm} cm
                        </span>
                        <button
                          type="button"
                          disabled={!draft.name.trim()}
                          onClick={commitNewPreset}
                          className="inline-flex items-center gap-1 rounded-md bg-[#22736c] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#1b5c56] disabled:opacity-40 whitespace-nowrap"
                        >
                          <Check className="h-3 w-3" /> Save
                        </button>
                      </div>
                    </div>
                  )}

                  {gaugePresets.length > 0 && (
                    <div className="divide-y divide-[#e4e7ec] rounded-lg border border-[#e4e7ec] bg-white">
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
                                className={INPUT_CLASS}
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
                                  className="rounded-md px-2 py-1 text-[11px] font-semibold text-[#667085] hover:bg-[#f2f4f7] hover:text-[#161e24]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={!draft.name.trim()}
                                  onClick={commitEditPreset}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#22736c] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#1b5c56] disabled:opacity-40 whitespace-nowrap"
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
                              'flex items-center gap-1.5 px-2.5 py-1.5 transition first:rounded-t-lg last:rounded-b-lg',
                              isActive ? 'bg-[#f0f7f6]' : 'hover:bg-[#f8f9fb]',
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => applyPreset(preset)}
                              className="min-w-0 flex-1 text-left"
                              title={`Apply ${preset.name}`}
                            >
                              <div
                                className={cn(
                                  'truncate text-[11.5px] font-semibold',
                                  isActive ? 'text-[#1b5c56]' : 'text-[#161e24]',
                                )}
                              >
                                {preset.name}
                              </div>
                              <div className="text-[10px] text-[#667085] tabular-nums">
                                {preset.stitches}×{preset.rows} / {preset.swatchWidthCm}×{preset.swatchHeightCm} cm
                              </div>
                            </button>
                            <div className="flex shrink-0 items-center">
                              <button
                                type="button"
                                onClick={() => startEditPreset(preset)}
                                className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                                title="Edit preset"
                                aria-label={`Edit ${preset.name}`}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deletePresetMut.mutate(preset.id)}
                                className={cn(ICON_BTN_CLASS, 'h-6 w-6 hover:bg-[#fef3f0] hover:text-[#b43d22]')}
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
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. Motifs — with inline Adjust editor directly inside the selected motif row */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Motifs"
          open={openMotifs}
          onToggle={() => setOpenMotifs((v) => !v)}
          meta={motifsMeta}
        />
        {openMotifs && (
          <div className="space-y-2.5 bg-[#fafbfc] px-4 pb-4 pt-1">
            <div className="flex gap-1.5">
              {hasPrimaryChart && (
                <button
                  type="button"
                  onClick={onAddCurrentChart}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#dce1e8] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#161e24] transition hover:border-[#b8c0cc] hover:bg-[#f6f7f9] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Add copy
                </button>
              )}
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#dce1e8] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#161e24] transition hover:border-[#b8c0cc] hover:bg-[#f6f7f9] whitespace-nowrap"
              >
                {!hasPrimaryChart && <Plus className="h-3.5 w-3.5" />}
                From library
              </button>
            </div>

            {layout.motifs.length === 0 ? (
              <p className="py-1 text-[11px] text-[#667085]">No motifs placed yet.</p>
            ) : (
              <div className="space-y-1.5">
                {/* Top-most layer first so ordering matches visual stacking */}
                {[...layout.motifs].reverse().map((m, revIdx) => {
                  const isSelected = m.id === layout.selectedMotifId;
                  const canMoveUp = revIdx > 0;
                  const canMoveDown = revIdx < layout.motifs.length - 1;
                  const src =
                    sourcesById[m.sourceChartId] ?? (m.sourceChartId === primaryDoc.id ? primaryDoc : null);
                  const srcAspect = src
                    ? src.width / Math.max(1, src.height)
                    : m.widthStitches / Math.max(1, m.heightRounds);
                  const scaleDelta = formatMotifScaleDelta(m, src);
                  const isScaled = Boolean(src && (m.widthStitches !== src.width || m.heightRounds !== src.height));

                  return (
                    <div
                      key={m.id}
                      className={cn(
                        'overflow-hidden rounded-xl border transition',
                        isSelected
                          ? 'border-[#22736c]/45 bg-white shadow-[0_1px_3px_rgba(16,24,40,0.06)]'
                          : 'border-[#e4e7ec] bg-white hover:border-[#cbd2dc]',
                      )}
                    >
                      {/* Motif summary row */}
                      <div className={cn('flex items-center gap-2 px-2.5 py-2', isSelected && 'bg-[#f2f8f7]')}>
                        <button
                          type="button"
                          onClick={() => onSelectMotif(isSelected ? null : m.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          aria-expanded={isSelected}
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#e4e7ec] bg-[#f4f5f7] p-0.5">
                            <img
                              src={renderUrl(m.sourceChartId, {
                                cellSize: 6,
                                grid: false,
                                numbers: false,
                                legend: false,
                                symbols: false,
                              })}
                              alt=""
                              className="max-h-full max-w-full"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  'truncate text-xs font-semibold',
                                  m.visible ? 'text-[#161e24]' : 'text-[#8c95a3] line-through',
                                )}
                              >
                                {m.label}
                              </span>
                            </div>
                            <div className="truncate text-[10px] text-[#667085] tabular-nums">
                              {src ? (
                                <>
                                  {src.width}×{src.height} → {m.widthStitches}×{m.heightRounds}
                                  {scaleDelta ? ` (${scaleDelta})` : ''}
                                </>
                              ) : (
                                `${m.widthStitches}×${m.heightRounds}`
                              )}
                              {m.repeatX > 1 ? ` · ×${m.repeatX}` : ''}
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            onClick={() => onEditMotif(m.id)}
                            className={cn(ICON_BTN_CLASS, 'h-6 w-6 text-[#22736c] hover:bg-[#e1efed] hover:text-[#1b5c56]')}
                            title="Quick-edit motif pixels"
                            aria-label={`Quick edit ${m.label}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateMotif(m.id, { visible: !m.visible })}
                            className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                            title={m.visible ? 'Hide motif' : 'Show motif'}
                            aria-label={m.visible ? 'Hide motif' : 'Show motif'}
                          >
                            {m.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateMotif(m.id, { locked: !m.locked })}
                            className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                            title={m.locked ? 'Unlock motif' : 'Lock motif'}
                            aria-label={m.locked ? 'Unlock motif' : 'Lock motif'}
                          >
                            {m.locked ? <Lock className="h-3 w-3 text-[#d95334]" /> : <Unlock className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMotif(m.id)}
                            className={cn(ICON_BTN_CLASS, 'h-6 w-6 hover:bg-[#fef3f0] hover:text-[#b43d22]')}
                            title="Delete motif"
                            aria-label={`Delete ${m.label}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Inline Adjust Motif Editor — attached directly to the active motif row */}
                      {isSelected && (
                        <div className="space-y-3 border-t border-[#e4e7ec] bg-white px-3 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-[#22736c]">
                              Editing · {m.label}
                            </span>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => onReorderMotif(m.id, 'up')}
                                disabled={!canMoveUp}
                                className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                                title="Bring forward"
                                aria-label="Bring motif forward"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onReorderMotif(m.id, 'down')}
                                disabled={!canMoveDown}
                                className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                                title="Send backward"
                                aria-label="Send motif backward"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateMotif(m.id)}
                                className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                                title="Duplicate motif"
                                aria-label="Duplicate motif"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {/* Label + Edit pixels */}
                          <div className="flex items-end gap-1.5">
                            <label className="min-w-0 flex-1">
                              <span className="mb-1 block text-[10.5px] font-medium text-[#667085]">Name</span>
                              <input
                                type="text"
                                value={m.label}
                                onChange={(e) => onUpdateMotif(m.id, { label: e.target.value.slice(0, 60) }, false)}
                                onBlur={() => onUpdateMotif(m.id, { label: m.label.trim() || 'Motif' }, true)}
                                className={INPUT_CLASS}
                                maxLength={60}
                                placeholder="Motif name"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => onEditMotif(m.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#dce1e8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                              title="Edit source motif pixels in a popup"
                            >
                              <Pencil className="h-3 w-3 text-[#22736c]" /> Edit pixels
                            </button>
                          </div>

                          {/* Preset Zones */}
                          <div className="grid grid-cols-5 gap-1">
                            {PRESET_ZONES.map((z) => (
                              <button
                                key={z.id}
                                type="button"
                                disabled={m.locked}
                                onClick={() => onUpdateMotif(m.id, computePresetZone(m, z.id, layout, grid))}
                                className={cn(
                                  'rounded-md border px-1 py-1 text-[10.5px] font-semibold transition whitespace-nowrap disabled:opacity-40',
                                  m.presetZone === z.id
                                    ? 'border-[#22736c] bg-[#22736c] text-white'
                                    : 'border-[#dce1e8] bg-[#f6f7f9] text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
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
                                value={m.col + 1}
                                min={-300}
                                max={300}
                                disabled={m.locked}
                                onChange={(v) => onUpdateMotif(m.id, { col: Math.round(v) - 1, presetZone: 'custom' })}
                              />
                              <NumberInput
                                label="Top row"
                                value={m.row + 1}
                                min={-300}
                                max={300}
                                disabled={m.locked}
                                onChange={(v) => onUpdateMotif(m.id, { row: Math.round(v) - 1, presetZone: 'custom' })}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-1 rounded-lg border border-[#e4e7ec] bg-[#f6f7f9] p-1">
                              <button
                                type="button"
                                disabled={m.locked}
                                onClick={() => nudge(m, 0, -1)}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Nudge left 1 st"
                                aria-label="Nudge left"
                              >
                                <ArrowLeft className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={m.locked}
                                onClick={() => nudge(m, -1, 0)}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Nudge up 1 row"
                                aria-label="Nudge up"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={m.locked}
                                onClick={() => nudge(m, 1, 0)}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Nudge down 1 row"
                                aria-label="Nudge down"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={m.locked}
                                onClick={() => nudge(m, 0, 1)}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Nudge right 1 st"
                                aria-label="Nudge right"
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                              <span className="h-4 w-px bg-[#dce1e8]" />
                              <button
                                type="button"
                                disabled={m.locked}
                                onClick={() => onUpdateMotif(m.id, { flipX: !m.flipX })}
                                className={cn(
                                  ICON_BTN_CLASS,
                                  'h-7 w-7',
                                  m.flipX && 'bg-[#161e24] text-white hover:bg-[#161e24] hover:text-white',
                                )}
                                title="Flip horizontally"
                                aria-label="Flip horizontally"
                              >
                                <FlipHorizontal2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={m.locked}
                                onClick={() => onUpdateMotif(m.id, { flipY: !m.flipY })}
                                className={cn(
                                  ICON_BTN_CLASS,
                                  'h-7 w-7',
                                  m.flipY && 'bg-[#161e24] text-white hover:bg-[#161e24] hover:text-white',
                                )}
                                title="Flip vertically"
                                aria-label="Flip vertically"
                              >
                                <FlipVertical2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Scale with source comparison & Reset 1:1 */}
                          <div className="space-y-1.5 border-t border-[#e4e7ec] pt-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-[#667085]">Scale</span>
                              <div className="flex items-center gap-2">
                                {isScaled && src && (
                                  <button
                                    type="button"
                                    disabled={m.locked}
                                    onClick={() =>
                                      onUpdateMotif(m.id, {
                                        widthStitches: src.width,
                                        heightRounds: src.height,
                                        presetZone: 'custom',
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#22736c] hover:underline disabled:opacity-40 whitespace-nowrap"
                                  >
                                    <RotateCcw className="h-3 w-3" /> Reset 1:1
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onUpdateMotif(m.id, { lockAspect: !m.lockAspect })}
                                  className={cn(
                                    'inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap',
                                    m.lockAspect ? 'text-[#22736c]' : 'text-[#667085]',
                                  )}
                                >
                                  {m.lockAspect ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                                  {m.lockAspect ? 'Locked' : 'Free'}
                                </button>
                              </div>
                            </div>

                            {src && (
                              <div className="flex items-baseline justify-between gap-2 text-[10.5px] tabular-nums">
                                <span className="text-[#667085]">
                                  Source <strong className="font-semibold text-[#161e24]">{src.width}×{src.height}</strong>
                                  {' → '}
                                  Placed <strong className="font-semibold text-[#161e24]">{m.widthStitches}×{m.heightRounds}</strong>
                                </span>
                                <span
                                  className={cn(
                                    'font-semibold whitespace-nowrap',
                                    isScaled ? 'text-[#22736c]' : 'text-[#667085]',
                                  )}
                                >
                                  {scaleDelta}
                                </span>
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                              <NumberInput
                                label="Width"
                                value={m.widthStitches}
                                min={2}
                                max={200}
                                suffix="st"
                                disabled={m.locked}
                                onChange={(v) => handleWidthChange(m, srcAspect, v)}
                              />
                              <NumberInput
                                label="Height"
                                value={m.heightRounds}
                                min={2}
                                max={200}
                                suffix="rnd"
                                disabled={m.locked}
                                onChange={(v) => {
                                  const nextH = Math.max(2, Math.min(200, Math.round(v)));
                                  if (m.lockAspect) {
                                    const nextW = Math.max(
                                      2,
                                      Math.min(200, Math.round((nextH * srcAspect) / grid.cellAspect)),
                                    );
                                    onUpdateMotif(m.id, {
                                      widthStitches: nextW,
                                      heightRounds: nextH,
                                      presetZone: 'custom',
                                    });
                                  } else {
                                    onUpdateMotif(m.id, { heightRounds: nextH, presetZone: 'custom' });
                                  }
                                }}
                              />
                            </div>
                            <input
                              type="range"
                              min={4}
                              max={Math.max(24, grid.cols)}
                              value={m.widthStitches}
                              disabled={m.locked}
                              onChange={(e) => handleWidthChange(m, srcAspect, Number(e.target.value))}
                              className="w-full cursor-pointer accent-[#22736c] disabled:opacity-40"
                              aria-label="Scale motif width"
                            />
                          </div>

                          {/* Tile / Horizontal Repeat */}
                          <div className="grid grid-cols-2 gap-2">
                            <NumberInput
                              label="Repeat"
                              value={m.repeatX}
                              min={1}
                              max={24}
                              suffix="×"
                              disabled={m.locked}
                              onChange={(v) => onUpdateMotif(m.id, { repeatX: Math.round(v), presetZone: 'custom' })}
                            />
                            <NumberInput
                              label="Gap"
                              value={m.gapCols}
                              min={0}
                              max={60}
                              suffix="st"
                              disabled={m.locked}
                              onChange={(v) => onUpdateMotif(m.id, { gapCols: Math.round(v) })}
                            />
                          </div>
                          {/* Non-destructive per-motif color replace */}
                          {src && src.palette.length > 0 && (() => {
                            const cmap = m.colorMap ?? {};
                            const hasOverrides = Object.keys(cmap).length > 0;
                            const uniqueSrcColors = Array.from(
                              new Map(src.palette.map((c) => [c.hex.toLowerCase(), c])).values(),
                            );
                            return (
                              <div className="space-y-1.5 border-t border-[#e4e7ec] pt-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-medium text-[#667085]">Colors</span>
                                  {hasOverrides && (
                                    <button
                                      type="button"
                                      disabled={m.locked}
                                      onClick={() => onUpdateMotif(m.id, { colorMap: {} })}
                                      className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#22736c] hover:underline disabled:opacity-40 whitespace-nowrap"
                                    >
                                      <RotateCcw className="h-3 w-3" /> Reset
                                    </button>
                                  )}
                                </div>
                                <div className="space-y-1">
                                  {uniqueSrcColors.map((c) => {
                                    const srcHex = c.hex.toLowerCase();
                                    const mapped = cmap[srcHex];
                                    const isHidden = mapped === 'transparent';
                                    const activeHex = !isHidden && mapped ? mapped : srcHex;
                                    const isChanged = Boolean(mapped && mapped !== srcHex);
                                    return (
                                      <div
                                        key={srcHex}
                                        className="flex items-center gap-2 rounded-lg border border-[#e4e7ec] bg-[#fafbfc] px-2 py-1"
                                      >
                                        <span
                                          className="h-4 w-4 shrink-0 rounded border border-black/15"
                                          style={{ backgroundColor: srcHex }}
                                          title={`Source: ${c.name} (${srcHex})`}
                                        />
                                        <ArrowRight className="h-3 w-3 shrink-0 text-[#8c95a3]" />
                                        <label
                                          className={cn(
                                            'relative flex h-5 w-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-black/15',
                                            isHidden && 'opacity-40',
                                            m.locked && 'cursor-not-allowed opacity-50',
                                          )}
                                          title={isHidden ? 'Hidden on this copy' : `Change color (${activeHex})`}
                                        >
                                          <input
                                            type="color"
                                            disabled={m.locked}
                                            value={activeHex}
                                            onChange={(e) => {
                                              const nextHex = e.target.value.toLowerCase();
                                              const nextMap = { ...cmap };
                                              if (nextHex === srcHex) delete nextMap[srcHex];
                                              else nextMap[srcHex] = nextHex;
                                              onUpdateMotif(m.id, { colorMap: nextMap });
                                            }}
                                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                            aria-label={`Replace ${c.name} on ${m.label}`}
                                          />
                                          <span
                                            className="h-full w-full"
                                            style={{
                                              backgroundColor: isHidden ? '#f4f5f7' : activeHex,
                                              backgroundImage: isHidden
                                                ? 'linear-gradient(45deg, #cbd2dc 25%, transparent 25%, transparent 75%, #cbd2dc 75%), linear-gradient(45deg, #cbd2dc 25%, transparent 25%, transparent 75%, #cbd2dc 75%)'
                                                : undefined,
                                              backgroundSize: isHidden ? '6px 6px' : undefined,
                                              backgroundPosition: isHidden ? '0 0, 3px 3px' : undefined,
                                            }}
                                          />
                                        </label>
                                        <span
                                          className={cn(
                                            'min-w-0 flex-1 truncate text-[10.5px] font-medium tabular-nums',
                                            isHidden ? 'text-[#8c95a3] line-through' : isChanged ? 'text-[#1b5c56]' : 'text-[#475467]',
                                          )}
                                        >
                                          {isHidden ? 'Transparent' : isChanged ? activeHex.toUpperCase() : c.name}
                                        </span>
                                        <button
                                          type="button"
                                          disabled={m.locked}
                                          onClick={() => {
                                            const nextMap = { ...cmap };
                                            if (isHidden) delete nextMap[srcHex];
                                            else nextMap[srcHex] = 'transparent';
                                            onUpdateMotif(m.id, { colorMap: nextMap });
                                          }}
                                          className={cn(
                                            ICON_BTN_CLASS,
                                            'h-6 w-6',
                                            isHidden && 'bg-[#fef3f0] text-[#b43d22] hover:bg-[#fde4de] hover:text-[#b43d22]',
                                          )}
                                          title={isHidden ? 'Restore color on this copy' : 'Make color transparent on this copy'}
                                          aria-label={isHidden ? `Restore ${c.name}` : `Hide ${c.name}`}
                                        >
                                          {isHidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Background & stripes — whole-garment color swap + solid row fill bands */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Background & stripes"
          open={openStripes}
          onToggle={() => setOpenStripes((v) => !v)}
          meta={stripesMeta}
        />
        {openStripes && (
          <div className="space-y-3.5 bg-[#fafbfc] px-4 pb-4 pt-1">
            {/* Whole-garment colorway swap */}
            {onSwapGarmentColor && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-[#161e24]">Replace color across garment</div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Color to replace">
                  {availableSwapColors.map((hex) => {
                    const active = effectiveSwapFrom === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setSwapFromHex(hex)}
                        title={`Select ${hex.toUpperCase()}`}
                        aria-pressed={active}
                        className={cn(
                          'h-6 w-6 rounded-md border transition',
                          active
                            ? 'scale-105 border-[#22736c] ring-2 ring-[#22736c]/25'
                            : 'border-black/15 hover:scale-105',
                        )}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] font-medium text-[#667085] tabular-nums">
                    {effectiveSwapFrom.toUpperCase()}
                  </span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-[#8c95a3]" />
                  <label className="relative flex h-7 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-[#dce1e8] bg-white">
                    <input
                      type="color"
                      value={swapToHex}
                      onChange={(e) => setSwapToHex(e.target.value.toLowerCase())}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      aria-label="Replacement color"
                    />
                    <span className="h-full w-full" style={{ backgroundColor: swapToHex }} />
                  </label>
                  <button
                    type="button"
                    disabled={effectiveSwapFrom === swapToHex.toLowerCase()}
                    onClick={() => {
                      onSwapGarmentColor(effectiveSwapFrom, swapToHex.toLowerCase());
                      setSwapFromHex(swapToHex.toLowerCase());
                    }}
                    className="ml-auto rounded-lg bg-[#22736c] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#1b5c56] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                  >
                    Replace all
                  </button>
                </div>
              </div>
            )}

            {/* Add stripe / row fill band */}
            <div className={cn('space-y-2', onSwapGarmentColor && 'border-t border-[#e4e7ec] pt-3')}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#161e24]">Row fill / stripe band</span>
                <span className="text-[10px] text-[#667085] tabular-nums">1–{grid.rows} from bottom</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <NumberInput
                  label="From row"
                  value={stripeFromRow}
                  min={1}
                  max={grid.rows}
                  onChange={(v) => setStripeFromRow(Math.max(1, Math.min(grid.rows, Math.round(v))))}
                />
                <NumberInput
                  label="To row"
                  value={stripeToRow}
                  min={1}
                  max={grid.rows}
                  onChange={(v) => setStripeToRow(Math.max(1, Math.min(grid.rows, Math.round(v))))}
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="relative flex h-8 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-[#dce1e8] bg-white">
                  <input
                    type="color"
                    value={stripeHex}
                    onChange={(e) => setStripeHex(e.target.value.toLowerCase())}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    aria-label="Stripe color"
                  />
                  <span className="h-full w-full" style={{ backgroundColor: stripeHex }} />
                </label>
                <input
                  type="text"
                  value={stripeLabel}
                  onChange={(e) => setStripeLabel(e.target.value.slice(0, 32))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddStripe();
                  }}
                  placeholder="Label (optional)"
                  maxLength={32}
                  className={cn(INPUT_CLASS, 'flex-1')}
                />
                <button
                  type="button"
                  onClick={handleAddStripe}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#dce1e8] bg-white px-2.5 text-[11px] font-semibold text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>

            {/* Active stripe list */}
            {stripes.length === 0 ? (
              <p className="text-[11px] text-[#667085]">No stripes yet. Fills render underneath motifs.</p>
            ) : (
              <div className="divide-y divide-[#e4e7ec] rounded-lg border border-[#e4e7ec] bg-white">
                {stripes.map((s) => {
                  const maxR = Math.max(1, grid.rows);
                  const bLow = Math.max(1, maxR - Math.max(s.startRow, s.endRow));
                  const bHigh = Math.min(maxR, maxR - Math.min(s.startRow, s.endRow));
                  const rangeLabel = bLow === bHigh ? `Row ${bLow}` : `Rows ${bLow}–${bHigh}`;
                  return (
                    <div key={s.id} className="flex items-center gap-2 px-2.5 py-2">
                      <label className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-black/15">
                        <input
                          type="color"
                          value={s.hex}
                          onChange={(e) => handleUpdateStripe(s.id, { hex: e.target.value.toLowerCase() })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          aria-label={`Change color for ${s.label || rangeLabel}`}
                        />
                        <span className="h-full w-full" style={{ backgroundColor: s.hex }} />
                      </label>
                      <div className="min-w-0 flex-1">
                        <input
                          type="text"
                          value={s.label}
                          onChange={(e) => handleUpdateStripe(s.id, { label: e.target.value.slice(0, 32) })}
                          placeholder={rangeLabel}
                          maxLength={32}
                          className="w-full truncate bg-transparent text-[11.5px] font-semibold text-[#161e24] outline-none placeholder:text-[#475467]"
                        />
                        <div className="text-[10px] text-[#667085] tabular-nums">
                          {rangeLabel} · {s.hex.toUpperCase()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteStripe(s.id)}
                        className={cn(ICON_BTN_CLASS, 'h-6 w-6 hover:bg-[#fef3f0] hover:text-[#b43d22]')}
                        title="Remove stripe"
                        aria-label={`Remove ${s.label || rangeLabel}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Library chart picker modal */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#161e24]/40 backdrop-blur-[2px]" onClick={() => setPickerOpen(false)} />
          <div
            className="animate-pop relative flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#e4e7ec] bg-white shadow-[0_24px_60px_rgba(16,24,40,0.18)]"
            role="dialog"
            aria-label="Add motif from chart library"
          >
            <div className="flex items-center justify-between border-b border-[#e4e7ec] px-5 py-3.5">
              <h3 className="text-[15px] font-semibold text-[#161e24]">Add motif from library</h3>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className={cn(ICON_BTN_CLASS, 'h-8 w-8')}
                aria-label="Close picker"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-[#e4e7ec] px-5 py-3">
              <input
                type="search"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search charts…"
                className={cn(INPUT_CLASS, 'py-2')}
              />
            </div>
            <div className="thin-scroll flex-1 overflow-y-auto px-3 py-2">
              {filteredCharts.length === 0 ? (
                <p className="p-4 text-center text-xs text-[#667085]">No matching charts found.</p>
              ) : (
                <div className="divide-y divide-[#eef0f3]">
                  {filteredCharts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={loadingMotifChartId === c.id}
                      onClick={() => {
                        onAddLibraryChart(c.id);
                        setPickerOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#f6f7f9]"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#e4e7ec] bg-[#f4f5f7] p-1">
                        <img
                          src={renderUrl(c.id, { cellSize: 8, grid: false, numbers: false, legend: false, symbols: false })}
                          alt=""
                          className="max-h-full max-w-full rounded-sm"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[#161e24]">{c.title}</div>
                        <div className="text-[11px] text-[#667085] tabular-nums">
                          {c.width} × {c.height} · {c.colorsUsed} colors
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-[#22736c]">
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
