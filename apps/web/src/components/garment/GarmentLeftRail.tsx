import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  LayoutGrid,
  Lock,
  Minus,
  Move,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Scaling,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import {
  EMPTY_CARDIGAN_BUTTONS,
  EMPTY_GARMENT_MEASUREMENTS,
  RIB_OPTIONS,
  garmentDisplayName,
  isCardiganLayout,
  motifHeightForWidth,
  resolveCardiganButtons,
  resolveGarmentMeasurements,
  type CardiganButtonSettings,
  type ChartRecord,
  type ChartSummary,
  type GarmentLayoutState,
  type GarmentMeasurements,
  type GarmentMotifItem,
  type GarmentPresetZone,
  type GarmentSleeveStyle,
  type GarmentStripeBand,
  type RibType,
  type SweaterConstruction,
  type SweaterEdgeFinish,
  type SweaterFrontStyle,
  type SweaterNeckline,
} from '@stitchgrid/core';
import {
  BEANIE_SIZE_PRESETS,
  SLEEVE_STYLE_OPTIONS,
  SWEATER_CONSTRUCTION_OPTIONS,
  SWEATER_EDGE_FINISH_OPTIONS,
  SWEATER_FRONT_OPTIONS,
  SWEATER_NECKLINE_OPTIONS,
  SWEATER_SIZE_PRESETS,
  computePresetZone,
  getSleevePanelInfo,
  makeStripeId,
  type ResolvedGarmentGrid,
} from '@/lib/garmentStudio';
import {
  DEFAULT_BASE_YARNS,
  BEANIE_CONSTRUCTION_OPTIONS,
  MITTEN_CONSTRUCTION_OPTIONS,
  MITTEN_SIZE_PRESETS,
  defaultMittenOptionsForConstruction,
  resolveMittenFingers,
  savePanelPrefs,
  type BaseYarnSwatch,
  type BeanieConstruction,
  type MittenConstruction,
  type MittenTopMode,
  type StoredMittenOptions,
  type StudioGarmentMode,
  type YarnWeightEstimate,
} from '@/lib/garmentPrefs';
import { formatMotifScaleDelta } from '@/components/garment/GarmentGridCanvas';
import {
  WrapTubeDiagram,
  getTubeDimensions,
  getWrapPresetShifts,
  normalizeBorShift,
} from '@/components/garment/WrapTubeDiagram';
import { AnimatedDialog } from '@/components/AnimatedDialog';
import { SmoothCollapse } from '@/components/SmoothCollapse';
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
  onOpenMotifInChart?: (id: string) => void;
  hasPrimaryChart?: boolean;
  garmentColors?: string[];
  onSwapGarmentColor?: (fromHex: string, toHex: string) => void;
  baseYarns?: BaseYarnSwatch[];
  onAddBaseYarn?: (swatch: { hex: string; label: string }) => void;
  onRemoveBaseYarn?: (id: string) => void;
  onResetBaseYarns?: () => void;
  beanieConstruction?: BeanieConstruction;
  mittenConstruction?: MittenConstruction;
  mittenOptions?: StoredMittenOptions;
  onChangeBeanieConstruction?: (next: BeanieConstruction) => void;
  onChangeMittenConstruction?: (next: MittenConstruction) => void;
  onChangeMittenOptions?: (patch: Partial<StoredMittenOptions>) => void;
  brimColor?: string | null;
  beaniePom?: boolean | null;
  needleSizeMm?: number | null;
  onChangeBrimColor?: (next: string | null) => void;
  onChangeBeaniePom?: (next: boolean | null) => void;
  onChangeNeedleSizeMm?: (next: number | null) => void;
  dimBack?: boolean;
  onToggleDimBack?: () => void;
  activePanel?: 'body' | 'sleeves';
  width?: number;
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
        'flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors',
        open
          ? 'bg-[#e6f2f0] text-[#143733]'
          : 'bg-white text-[#161e24] hover:bg-[#f6f7f9]',
      )}
      aria-expanded={open}
    >
      <span className="flex min-w-0 items-center gap-2">
        {open && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#22736c]" aria-hidden="true" />}
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            className={cn(
              'text-[13px] font-semibold tracking-[-0.01em] whitespace-nowrap',
              open ? 'text-[#143733]' : 'text-[#161e24]',
            )}
          >
            {title}
          </span>
          {meta && (
            <span
              className={cn(
                'truncate text-[11px] font-medium tabular-nums',
                open ? 'text-[#2f6660]' : 'text-[#667085]',
              )}
            >
              {meta}
            </span>
          )}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {open && <span className="text-[9.5px] font-semibold tracking-[0.04em] text-[#22736c] uppercase">Editing</span>}
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]',
            open ? 'rotate-180 text-[#22736c]' : 'text-[#8c95a3]',
          )}
        />
      </span>
    </button>
  );
}

function SubSection({
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#d6e4e1] bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          'flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors',
          open ? 'bg-[#f0f7f6]' : 'bg-white hover:bg-[#f7faf9]',
        )}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="text-[11px] font-semibold text-[#161e24] whitespace-nowrap">{title}</span>
          {meta && (
            <span className="truncate text-[10px] font-medium text-[#667085] tabular-nums">{meta}</span>
          )}
        </span>
        <ChevronDown
          className={cn(
            'h-3 w-3 shrink-0 transition-transform duration-200',
            open ? 'rotate-180 text-[#22736c]' : 'text-[#98a2b3]',
          )}
        />
      </button>
      {open && <div className="space-y-2 border-t border-[#e8eeed] px-2.5 pb-2.5 pt-2">{children}</div>}
    </div>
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
  const [draft, setDraft] = useState<string>(() => String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commit = () => {
    const raw = draft.trim();
    if (!raw) {
      setDraft(String(value));
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    let next = parsed;
    if (typeof min === 'number') next = Math.max(min, next);
    if (typeof max === 'number') next = Math.min(max, next);
    setDraft(String(next));
    if (next !== value) {
      onChange(next);
    }
  };

  return (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-medium text-[#667085]">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          inputMode="decimal"
          value={draft}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          onFocus={() => {
            setFocused(true);
            setDraft(String(value));
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setFocused(false);
            commit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              (e.currentTarget as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setDraft(String(value));
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          className={cn(
            INPUT_CLASS,
            'tabular-nums disabled:opacity-50',
            suffix ? (suffix.length <= 2 ? 'pr-7' : 'pr-9') : 'pr-2.5',
          )}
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
  onOpenMotifInChart,
  hasPrimaryChart = true,
  garmentColors = [],
  onSwapGarmentColor,
  baseYarns = DEFAULT_BASE_YARNS,
  onAddBaseYarn,
  onRemoveBaseYarn,
  onResetBaseYarns,
  beanieConstruction = 'cuffed',
  mittenConstruction = 'fingerless',
  mittenOptions,
  onChangeBeanieConstruction,
  onChangeMittenConstruction,
  onChangeMittenOptions,
  brimColor = null,
  beaniePom = null,
  needleSizeMm = null,
  onChangeBrimColor,
  onChangeBeaniePom,
  onChangeNeedleSizeMm,
  dimBack = true,
  onToggleDimBack,
  activePanel = 'body',
  width = 344,
}: GarmentLeftRailProps) {
  const queryClient = useQueryClient();

  // All accordions start closed on open (whether opened directly or from Chart Maker)
  const [openShape, setOpenShape] = useState(false);
  const [openSize, setOpenSize] = useState(false);
  const [openRib, setOpenRib] = useState(false);
  const [openGauge, setOpenGauge] = useState(false);
  const [openPresets, setOpenPresets] = useState(false);
  const [openMotifs, setOpenMotifs] = useState(false);
  const [expandedMotifId, setExpandedMotifId] = useState<string | null>(null);
  const [openStripes, setOpenStripes] = useState(false);
  const [openSleeveSize, setOpenSleeveSize] = useState(false);
  const [openMeasurements, setOpenMeasurements] = useState(false);
  const [openCardiganButtons, setOpenCardiganButtons] = useState(false);

  const toggleGauge = () => setOpenGauge((v) => { const n = !v; savePanelPrefs({ leftGauge: n }); return n; });
  const toggleShape = () => setOpenShape((v) => { const n = !v; savePanelPrefs({ leftShape: n }); return n; });
  const toggleSize = () => setOpenSize((v) => { const n = !v; savePanelPrefs({ leftSize: n }); return n; });
  const toggleRib = () => setOpenRib((v) => { const n = !v; savePanelPrefs({ leftRib: n }); return n; });
  const togglePresets = () => setOpenPresets((v) => { const n = !v; savePanelPrefs({ leftPresets: n }); return n; });
  const toggleMotifs = () => setOpenMotifs((v) => { const n = !v; if (n) setExpandedMotifId(null); savePanelPrefs({ leftMotifs: n }); return n; });
  const toggleStripes = () => setOpenStripes((v) => { const n = !v; savePanelPrefs({ leftStripes: n }); return n; });

  // Background & stripes local form state (1-based row numbers counted from bottom cast-on edge)
  const [newYarnHex, setNewYarnHex] = useState<string>('#4a6b5d');
  const [newYarnLabel, setNewYarnLabel] = useState<string>('');
  const [stripeFromRow, setStripeFromRow] = useState<number>(1);
  const [stripeToRow, setStripeToRow] = useState<number>(4);
  const [stripeHex, setStripeHex] = useState<string>('#d95334');
  const [stripeLabel, setStripeLabel] = useState<string>('');

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [openMotifMore, setOpenMotifMore] = useState<Record<string, boolean>>({});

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
  const addPresetInputRef = useRef<HTMLInputElement | null>(null);
  const editPresetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!addingPreset) return;
    const raf = window.requestAnimationFrame(() => addPresetInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [addingPreset]);

  useEffect(() => {
    if (!editingPresetId) return;
    const raf = window.requestAnimationFrame(() => editPresetInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [editingPresetId]);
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

  const { fullCols, fullWidthCm, halfCols: wrappedCols, halfWidthCm: wrappedWidthCm } = getTubeDimensions(
    grid.cols,
    grid.actualWidthCm,
  );
  const normBorShift = normalizeBorShift(layout.borShiftCols, fullCols);
  const wrapPresets = getWrapPresetShifts(fullCols);

  const isTailoredTop = garmentMode === 'sweater';
  const isCardiganFront = isCardiganLayout(layout);
  const hasTopSleeves = isTailoredTop && layout.sleeveStyle !== 'sleeveless';
  const sleevePanelInfo = hasTopSleeves ? getSleevePanelInfo(layout) : null;
  const sleeveSizeState = layout.sleeveSize ?? { lengthCm: null, widthCm: null };
  const hasCustomSleeveSize = sleeveSizeState.lengthCm !== null || sleeveSizeState.widthCm !== null;
  const measurementState: GarmentMeasurements = { ...EMPTY_GARMENT_MEASUREMENTS, ...(layout.measurements ?? {}) };
  const resolvedMeasurements = isTailoredTop ? resolveGarmentMeasurements(layout) : null;
  const hasCustomMeasurements = Object.values(measurementState).some((v) => v !== null);
  const buttonState: CardiganButtonSettings = { ...EMPTY_CARDIGAN_BUTTONS, ...(layout.cardiganButtons ?? {}) };
  const resolvedButtons = isCardiganFront ? resolveCardiganButtons(layout) : null;
  const hasCustomButtons = Object.values(buttonState).some((v) => v !== null);
  const measurementFields: Array<{ key: keyof GarmentMeasurements; label: string; sleeveOnly?: boolean }> = [
    { key: 'waistCm', label: 'Waist width' },
    { key: 'bottomWidthCm', label: 'Bottom width' },
    { key: 'shoulderFullWidthCm', label: 'Shoulder full width' },
    { key: 'shoulderSeamCm', label: 'Shoulder seam' },
    { key: 'cuffWidthCm', label: 'Cuff width', sleeveOnly: true },
    { key: 'cuffHeightCm', label: 'Cuff height', sleeveOnly: true },
    { key: 'armholeCm', label: 'Armhole' },
    { key: 'neckSizeCm', label: 'Neck size' },
    { key: 'frontDropCm', label: 'Front drop' },
    { key: 'backDropCm', label: 'Back drop' },
    { key: 'shoulderDropCm', label: 'Shoulder drop' },
    { key: 'centerBackLengthCm', label: 'Center back length' },
  ];
  const cardiganButtonFields: Array<{ key: keyof CardiganButtonSettings; label: string }> = [
    { key: 'buttonholeSizeCm', label: 'Buttonhole size' },
    { key: 'buttonGapCm', label: 'Button gap' },
    { key: 'buttonStartCm', label: 'First button from hem' },
    { key: 'placketWidthCm', label: 'Placket width' },
    { key: 'placketLengthCm', label: 'Placket length' },
  ];
  const patchMeasurement = (key: keyof GarmentMeasurements, value: number) => {
    const rounded = Math.round(value * 10) / 10;
    const patch: Partial<GarmentLayoutState> = {
      measurements: { ...measurementState, [key]: rounded },
    };
    if (key === 'bottomWidthCm') {
      patch.targetSize = {
        ...layout.targetSize,
        widthCm: Math.max(5, Math.min(200, layout.wrapX ? rounded * 2 : rounded)),
      };
      patch.gridOverrides = { ...layout.gridOverrides, cols: null };
    } else if (key === 'centerBackLengthCm') {
      patch.targetSize = { ...layout.targetSize, heightCm: Math.max(5, Math.min(200, rounded)) };
      patch.gridOverrides = { ...layout.gridOverrides, rows: null };
    } else if (key === 'cuffHeightCm') {
      const rh = grid.rowHeightCm > 0 ? grid.rowHeightCm : 0.4;
      patch.rib = { ...layout.rib, cuffRows: Math.max(0, Math.min(40, Math.round(rounded / rh))) };
    }
    onPatchLayout(patch);
  };
  const patchCardiganButton = (key: keyof CardiganButtonSettings, value: number) => {
    onPatchLayout({
      cardiganButtons: { ...buttonState, [key]: Math.round(value * 10) / 10 },
    });
  };
  const shapeMetaBase = isTailoredTop
    ? `${garmentDisplayName(layout)} · ${
        SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.shortLabel ?? 'Drop'
      }${layout.sweater.neckline === 'v-neck' ? ' · V-neck' : ''}${hasTopSleeves ? '' : ' · Sleeveless'}`
    : garmentMode === 'beanie'
      ? `Beanie · ${BEANIE_CONSTRUCTION_OPTIONS.find((o) => o.id === beanieConstruction)?.shortLabel ?? 'Cuffed'}`
      : garmentMode === 'mittens'
        ? `Mittens · ${MITTEN_CONSTRUCTION_OPTIONS.find((o) => o.id === mittenConstruction)?.shortLabel ?? 'Open'}`
        : modeLabel(garmentMode);
  const shapeMeta = `${shapeMetaBase} · ${layout.wrapX ? 'In the round' : 'Flat panel'}`;
  const sizeMeta = `${fullWidthCm}×${grid.actualHeightCm} cm${
    sleevePanelInfo ? ` · sleeve ${sleevePanelInfo.lengthCm}×${sleevePanelInfo.widthCm} cm` : ''
  }`;

  const isOutOfSyncWithGauge =
    hasGridOverride && (grid.cols !== grid.plannedCols || grid.rows !== grid.plannedRows);

  const gaugeMetaParts = [
    activeGaugePreset ? activeGaugePreset.name : `${layout.gauge.stitches}×${layout.gauge.rows}`,
  ];
  if (needleSizeMm !== null) gaugeMetaParts.push(`${needleSizeMm} mm`);
  if (weightEstimate) gaugeMetaParts.push(`~${weightEstimate.totalGrams} g`);
  if (isOutOfSyncWithGauge) gaugeMetaParts.push('Out of sync');
  else if (hasGridOverride) gaugeMetaParts.push('Grid locked');
  const gaugeMeta = gaugeMetaParts.join(' · ');

  const motifsMeta =
    layout.motifs.length === 0
      ? 'None'
      : `${layout.motifs.length} motif${layout.motifs.length === 1 ? '' : 's'}`;

  const stripes = layout.stripes ?? [];
  const trimLabel =
    garmentMode === 'beanie'
      ? 'Brim'
      : garmentMode === 'sweater'
        ? hasTopSleeves
          ? 'Hem, cuff & neck'
          : 'Hem & neck'
        : garmentMode === 'mittens'
          ? 'Cuff & trim'
          : 'Bottom rib';
  const trimShortLabel =
    garmentMode === 'beanie'
      ? 'Brim'
      : garmentMode === 'sweater'
        ? 'Hem'
        : garmentMode === 'mittens'
          ? 'Cuff'
          : 'Rib';
  const trimHeightCm =
    grid.rows > 0 && grid.actualHeightCm > 0
      ? Math.round(((Math.max(0, Math.min(grid.rows, layout.rib.rows)) / grid.rows) * grid.actualHeightCm) * 10) / 10
      : 0;
  const effectiveBrimColor = (brimColor || layout.baseYarnHex).toLowerCase();
  const hasCustomBrimColor = Boolean(brimColor && brimColor.toLowerCase() !== layout.baseYarnHex.toLowerCase());
  const effectiveBeaniePom =
    beaniePom !== null ? beaniePom : beanieConstruction === 'cuffed' || beanieConstruction === 'stockinette';
  const ribDetailsMeta =
    garmentMode === 'sweater'
      ? `${layout.rib.type.replace('x', '×')} · ${layout.sweater.hemFinish === 'rolled' ? 'hem rolled' : `hem ${layout.rib.rows}`}${hasTopSleeves ? ` · ${layout.sweater.cuffFinish === 'rolled' ? 'cuff rolled' : `cuff ${layout.rib.cuffRows}`}` : ''} · neck ${layout.rib.neckRows}`
      : layout.rib.rows > 0
        ? `${layout.rib.type.replace('x', '×')} · ${layout.rib.rows} rnd${trimHeightCm > 0 ? ` · ~${trimHeightCm} cm` : ''}`
        : 'No rib';
  const partColorsState = layout.partColors ?? { hem: null, cuff: null, neck: null };
  const customPartCount = [
    partColorsState.hem,
    hasTopSleeves || !isTailoredTop ? partColorsState.cuff : null,
    partColorsState.neck,
  ].filter(Boolean).length;
  const hasAnyCustomTrim = customPartCount > 0 || hasCustomBrimColor;
  const stripesMeta = [
    stripes.length === 0 ? 'Solid' : `${stripes.length} band${stripes.length === 1 ? '' : 's'}`,
    customPartCount > 0 ? `${customPartCount} trim color${customPartCount === 1 ? '' : 's'}` : hasCustomBrimColor ? `${trimShortLabel} contrast` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  void garmentColors;
  void onSwapGarmentColor;
  const activeBaseYarn = useMemo(
    () => baseYarns.find((s) => s.hex.toLowerCase() === layout.baseYarnHex.toLowerCase()) ?? null,
    [baseYarns, layout.baseYarnHex],
  );

  const effectiveMittenOpts = useMemo(
    () => mittenOptions ?? defaultMittenOptionsForConstruction(mittenConstruction),
    [mittenOptions, mittenConstruction],
  );
  const effectiveTopMode: MittenTopMode =
    effectiveMittenOpts.topMode ??
    (effectiveMittenOpts.hasFingers ? 'fingers' : mittenConstruction === 'classic' ? 'none' : 'trim');
  const autoThumbStartRow = Math.max(1, Math.round(grid.rows * 0.44));
  const resolvedThumbStartRow = effectiveMittenOpts.thumbStartRow ?? autoThumbStartRow;
  const resolvedThumbEndRow = Math.min(grid.rows, resolvedThumbStartRow + effectiveMittenOpts.thumbLengthRows - 1);
  const stWidthCm = grid.stitchWidthCm > 0 ? grid.stitchWidthCm : grid.actualWidthCm / Math.max(1, grid.cols);
  const rowHeightCm = grid.rowHeightCm > 0 ? grid.rowHeightCm : grid.actualHeightCm / Math.max(1, grid.rows);
  const thumbStartCm = Math.round(((resolvedThumbStartRow - 1) * rowHeightCm) * 10) / 10;
  const thumbLenCm = Math.round((effectiveMittenOpts.thumbLengthRows * rowHeightCm) * 10) / 10;
  const thumbWidthCm = Math.round((effectiveMittenOpts.thumbWidthSt * stWidthCm) * 10) / 10;
  const topTrimCm = Math.round((effectiveMittenOpts.fingerLengthRows * rowHeightCm) * 10) / 10;
  const resolvedFingers = useMemo(
    () => resolveMittenFingers(effectiveMittenOpts, grid.cols, grid.rows, stWidthCm, rowHeightCm),
    [effectiveMittenOpts, grid.cols, grid.rows, stWidthCm, rowHeightCm],
  );
  const totalFingerSt = resolvedFingers.reduce((sum, f) => sum + f.stitches, 0);
  const hasFingerOverrides = Boolean(
    (effectiveMittenOpts.fingerRows && Object.keys(effectiveMittenOpts.fingerRows).length > 0) ||
      (effectiveMittenOpts.fingerStitches && Object.keys(effectiveMittenOpts.fingerStitches).length > 0),
  );
  const thumbConflictsWithCuff =
    garmentMode === 'mittens' &&
    effectiveMittenOpts.hasThumb &&
    layout.rib.rows > 0 &&
    resolvedThumbStartRow <= layout.rib.rows;

  const sortedStripes = useMemo(() => {
    const maxR = Math.max(1, grid.rows);
    return [...stripes]
      .map((s) => {
        const bLow = Math.max(1, maxR - Math.max(s.startRow, s.endRow));
        const bHigh = Math.min(maxR, maxR - Math.min(s.startRow, s.endRow));
        return { stripe: s, bLow, bHigh, overlapsCuff: layout.rib.rows > 0 && bLow <= layout.rib.rows };
      })
      // Highest row numbers on top, row 1–4 at bottom to match chart orientation
      .sort((a, b) => b.bHigh - a.bHigh || b.bLow - a.bLow);
  }, [stripes, grid.rows, layout.rib.rows]);

  const draftBandLow = Math.max(1, Math.min(Math.max(1, grid.rows), Math.round(Math.min(stripeFromRow, stripeToRow))));
  const draftBandHigh = Math.max(1, Math.min(Math.max(1, grid.rows), Math.round(Math.max(stripeFromRow, stripeToRow))));
  const draftOverlapsCuff = layout.rib.rows > 0 && draftBandLow <= layout.rib.rows;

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

  const patchPartColor = (part: 'hem' | 'cuff' | 'neck', hex: string | null) => {
    const current = layout.partColors ?? { hem: null, cuff: null, neck: null };
    const next = hex ? hex.toLowerCase() : null;
    onPatchLayout({ partColors: { ...current, [part]: next } });
    if (part === 'hem' && onChangeBrimColor) onChangeBrimColor(next);
    if (part === 'cuff' && onChangeBrimColor && (garmentMode === 'beanie' || garmentMode === 'mittens')) {
      onChangeBrimColor(next);
    }
  };

  const ribColorLayers =
    garmentMode === 'sweater'
      ? ([
          { part: 'neck' as const, label: 'Neck', rows: layout.rib.neckRows },
          ...(hasTopSleeves ? [{ part: 'cuff' as const, label: 'Cuff', rows: layout.rib.cuffRows }] : []),
          { part: 'hem' as const, label: 'Hem', rows: layout.rib.rows },
        ])
      : garmentMode === 'beanie'
        ? [{ part: 'hem' as const, label: 'Brim', rows: layout.rib.rows }]
        : garmentMode === 'mittens'
          ? [{ part: 'cuff' as const, label: 'Cuff', rows: layout.rib.rows }]
          : [{ part: 'hem' as const, label: 'Bottom rib', rows: layout.rib.rows }];

  const handleDeleteStripe = (id: string) => {
    onPatchLayout({ stripes: stripes.filter((s) => s.id !== id) });
  };

  return (
    <aside
      style={{ '--rail-w': `${width}px` } as CSSProperties}
      className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-[#e4e7ec] bg-white lg:[width:var(--rail-w)]"
      aria-label="Garment setup and motifs"
    >
      {/* 1. Yarn Gauge (with Needle size, Swatch Weight & collapsed Saved Presets) */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openGauge ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Yarn gauge"
          open={openGauge}
          onToggle={toggleGauge}
          meta={gaugeMeta}
        />
        <SmoothCollapse open={openGauge}>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
            {hasGridOverride && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-[#f0d3a8] bg-[#fff8ec] px-2.5 py-2 text-[10.5px] leading-snug text-[#7c3f0c]">
                <span className="tabular-nums">
                  {isOutOfSyncWithGauge ? (
                    <>
                      <strong className="font-semibold text-[#161e24]">Out of sync:</strong> manual grid is {grid.cols}×{grid.rows} st (gauge target {grid.plannedCols}×{grid.plannedRows} st).
                    </>
                  ) : (
                    <>
                      Manual grid is locked at {grid.cols}×{grid.rows} st. Editing gauge changes finished cm only.
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onPatchLayout({ gridOverrides: { cols: null, rows: null } })}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e3b97a] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#7c3f0c] transition hover:border-[#b45309] hover:text-[#161e24] whitespace-nowrap"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> Sync
                </button>
              </div>
            )}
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

            {/* Needle size (mm) & Swatch weight (g) */}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 flex items-baseline justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Needle size</span>
                  {needleSizeMm !== null && onChangeNeedleSizeMm && (
                    <button
                      type="button"
                      onClick={() => onChangeNeedleSizeMm(null)}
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
                    max={30}
                    step={0.25}
                    placeholder="e.g. 4.5"
                    value={needleSizeMm ?? ''}
                    onChange={(e) => {
                      if (!onChangeNeedleSizeMm) return;
                      const raw = e.target.value.trim();
                      if (!raw) {
                        onChangeNeedleSizeMm(null);
                        return;
                      }
                      const n = Number(raw);
                      if (Number.isFinite(n) && n >= 0.5 && n <= 30) {
                        onChangeNeedleSizeMm(Math.round(n * 100) / 100);
                      }
                    }}
                    className={cn(INPUT_CLASS, 'pr-9 tabular-nums')}
                  />
                  <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-[#8c95a3]">mm</span>
                </span>
              </label>

              <label className="block">
                <span className="mb-1 flex items-baseline justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Swatch weight</span>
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
            </div>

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
                onClick={togglePresets}
                className={cn(
                  'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors',
                  openPresets
                    ? 'bg-[#e6f2f0] text-[#143733]'
                    : 'text-[#475467] hover:bg-[#e6f2f0]/50 hover:text-[#161e24]',
                )}
                aria-expanded={openPresets}
              >
                <span className="flex items-baseline gap-1.5">
                  <span>Saved presets</span>
                  <span className="text-[10.5px] font-medium text-[#8c95a3] tabular-nums">{gaugePresets.length}</span>
                </span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    openPresets && 'rotate-180 text-[#22736c]',
                  )}
                />
              </button>

              <SmoothCollapse open={openPresets}>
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

                  <SmoothCollapse open={addingPreset}>
                    <div className="space-y-2 rounded-lg border border-[#22736c]/35 bg-white p-2.5">
                      <input
                        ref={addPresetInputRef}
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitNewPreset();
                          if (e.key === 'Escape') setAddingPreset(false);
                        }}
                        placeholder="Nickname (e.g. Malabrigo Rios)"
                        maxLength={40}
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
                  </SmoothCollapse>

                  {gaugePresets.length > 0 && (
                    <div className="stagger-preset-cards space-y-1.5">
                      {gaugePresets.map((preset) => {
                        const isActive = activeGaugePreset?.id === preset.id;
                        const isEditing = editingPresetId === preset.id;

                        return (
                          <div
                            key={preset.id}
                            className={cn(
                              'rounded-xl border transition-[transform,box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
                              isEditing
                                ? 'border-[#22736c]/45 bg-white shadow-[0_6px_16px_-6px_rgba(34,115,108,0.22)]'
                                : isActive
                                  ? 'border-[#22736c]/45 bg-[#f0f7f6] shadow-[0_6px_14px_-6px_rgba(34,115,108,0.28)] hover:shadow-[0_10px_18px_-6px_rgba(34,115,108,0.34)] motion-safe:hover:-translate-y-0.5'
                                  : 'border-[#e4e7ec] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#cfd5df] hover:bg-[#fcfcfd] hover:shadow-[0_8px_16px_-8px_rgba(16,24,40,0.18)] motion-safe:hover:-translate-y-0.5',
                            )}
                          >
                            <div className="flex items-center gap-1.5 px-2.5 py-2">
                              <button
                                type="button"
                                onClick={() => applyPreset(preset)}
                                className="min-w-0 flex-1 text-left focus-visible:outline-none"
                                title={`Apply ${preset.name}`}
                              >
                                <div
                                  className={cn(
                                    'truncate text-[11.5px] font-semibold',
                                    isActive || isEditing ? 'text-[#1b5c56]' : 'text-[#161e24]',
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
                                  onClick={() => (isEditing ? setEditingPresetId(null) : startEditPreset(preset))}
                                  className={cn(
                                    ICON_BTN_CLASS,
                                    'h-6 w-6',
                                    isEditing && 'bg-[#e6f2f0] text-[#143733]',
                                  )}
                                  title={isEditing ? 'Close preset editor' : 'Edit preset'}
                                  aria-label={isEditing ? `Close editor for ${preset.name}` : `Edit ${preset.name}`}
                                  aria-expanded={isEditing}
                                >
                                  {isEditing ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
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

                            <SmoothCollapse open={isEditing}>
                              <div className="space-y-2 border-t border-[#e4e7ec] px-2.5 pb-2.5 pt-2">
                                <input
                                  ref={isEditing ? editPresetInputRef : undefined}
                                  type="text"
                                  value={draft.name}
                                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitEditPreset();
                                    if (e.key === 'Escape') setEditingPresetId(null);
                                  }}
                                  placeholder="Preset nickname"
                                  maxLength={40}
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
                            </SmoothCollapse>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </SmoothCollapse>
            </div>
          </div>
        </SmoothCollapse>
      </section>

      {/* 2. Shape — flat/in-the-round, construction & shaping guides */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openShape ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Shape"
          open={openShape}
          onToggle={toggleShape}
          meta={shapeMeta}
        />
        <SmoothCollapse open={openShape}>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
            {/* Sweater front style: cardigan is a front closure, not a separate garment or shoulder construction */}
            {garmentMode === 'sweater' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Front</span>
                  <span className="truncate pl-2 font-semibold text-[#161e24]">
                    {SWEATER_FRONT_OPTIONS.find((o) => o.id === layout.sweater.frontStyle)?.label ?? 'Pullover'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1" role="group" aria-label="Sweater front style">
                  {SWEATER_FRONT_OPTIONS.map((opt) => {
                    const active = (layout.sweater.frontStyle ?? 'pullover') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onPatchLayout({
                            sweater: { ...layout.sweater, frontStyle: opt.id as SweaterFrontStyle },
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
                {isCardiganFront && (
                  <p className="text-[10px] leading-snug text-[#667085]">
                    Button-front cardigan works with any shoulder construction below. Button & placket settings appear in Size.
                  </p>
                )}
              </div>
            )}

            {/* Sweater shoulder construction */}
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
                {layout.sweater.construction === 'yoke' && (
                  <p className="text-[10px] leading-snug text-[#667085]">
                    Circular yoke automatically switches to <span className="font-semibold text-[#1b5c56]">In the round</span>.
                  </p>
                )}
              </div>
            )}

            {/* Sweater neckline */}
            {garmentMode === 'sweater' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Neckline</span>
                  <span className="truncate pl-2 font-semibold text-[#161e24]">
                    {SWEATER_NECKLINE_OPTIONS.find((o) => o.id === layout.sweater.neckline)?.label ?? 'Crew neck'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1" role="group" aria-label="Sweater neckline">
                  {SWEATER_NECKLINE_OPTIONS.map((opt) => {
                    const active = (layout.sweater.neckline ?? 'crew') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onPatchLayout({
                            sweater: { ...layout.sweater, neckline: opt.id as SweaterNeckline },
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

            {/* Sweater sleeve option */}
            {isTailoredTop && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Sleeve option</span>
                  <span className="truncate pl-2 font-semibold text-[#161e24]">
                    {SLEEVE_STYLE_OPTIONS.find((o) => o.id === layout.sleeveStyle)?.label ?? 'With sleeves'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1" role="group" aria-label="Sleeve option">
                  {SLEEVE_STYLE_OPTIONS.map((opt) => {
                    const active = (layout.sleeveStyle ?? 'sleeves') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onPatchLayout({ sleeveStyle: opt.id as GarmentSleeveStyle })}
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
                {layout.sleeveStyle === 'sleeveless' && (
                  <p className="text-[10px] leading-snug text-[#667085]">
                    Sleeveless hides the sleeve canvas, cuff ribbing, and sleeve size. Saved sleeve motifs return when you switch back to sleeves.
                  </p>
                )}
              </div>
            )}

            {/* Beanie Construction selector */}
            {garmentMode === 'beanie' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Construction</span>
                  <span className="truncate pl-2 font-semibold text-[#161e24]">
                    {BEANIE_CONSTRUCTION_OPTIONS.find((o) => o.id === beanieConstruction)?.label ?? 'Folded cuff'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1" role="group" aria-label="Beanie construction">
                  {BEANIE_CONSTRUCTION_OPTIONS.map((opt) => {
                    const active = beanieConstruction === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeBeanieConstruction?.(opt.id)}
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

            {/* Mittens Construction selector */}
            {garmentMode === 'mittens' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                  <span>Construction</span>
                  <span className="truncate pl-2 font-semibold text-[#161e24]">
                    {MITTEN_CONSTRUCTION_OPTIONS.find((o) => o.id === mittenConstruction)?.label ?? 'Fingerless'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1" role="group" aria-label="Mitten construction">
                  {MITTEN_CONSTRUCTION_OPTIONS.map((opt) => {
                    const active = mittenConstruction === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeMittenConstruction?.(opt.id)}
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

            {/* Flat panel vs In the round toggle + interactive tube visualizer */}
            <div className="space-y-2 rounded-lg border border-[#d6e4e1] bg-white px-2.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#161e24]">Shape</span>
                <div
                  className="grid grid-cols-2 gap-0.5 rounded-lg border border-[#e4e7ec] bg-[#eef0f3] p-0.5"
                  role="group"
                  aria-label="Flat or in the round"
                >
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ wrapX: false })}
                    aria-pressed={!layout.wrapX}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                      !layout.wrapX
                        ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                        : 'text-[#667085] hover:text-[#161e24]',
                    )}
                  >
                    Flat panel
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ wrapX: true })}
                    aria-pressed={layout.wrapX}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                      layout.wrapX
                        ? 'bg-[#22736c] text-white shadow-[0_1px_2px_rgba(20,55,51,0.18)]'
                        : 'text-[#667085] hover:text-[#161e24]',
                    )}
                  >
                    In the round
                  </button>
                </div>
              </div>

              <WrapTubeDiagram
                wrapX={layout.wrapX}
                cols={fullCols}
                actualWidthCm={fullWidthCm}
                borShiftCols={normBorShift}
                onShiftChange={(nextShift) => onPatchLayout({ borShiftCols: nextShift })}
                onDoubleToRound={() =>
                  onPatchLayout({
                    targetSize: { ...layout.targetSize, widthCm: Math.min(200, Math.round(fullWidthCm * 2 * 10) / 10) },
                    gridOverrides: {
                      ...layout.gridOverrides,
                      cols: Math.min(200, fullCols * 2),
                    },
                  })
                }
                onHalveToFlat={() =>
                  onPatchLayout({
                    targetSize: { ...layout.targetSize, widthCm: Math.max(5, Math.round((fullWidthCm / 2) * 10) / 10) },
                    gridOverrides: {
                      ...layout.gridOverrides,
                      cols: Math.max(8, Math.round(fullCols / 2)),
                    },
                  })
                }
              />

              {layout.wrapX && (
                <div className="space-y-1.5 border-t border-[#e8eeed] pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#475467]">Rotate tube / BOR seam</span>
                    <span className="text-[10.5px] font-semibold text-[#c24c2b] tabular-nums">
                      {normBorShift === 0 ? 'Center back' : `${normBorShift} st`}
                    </span>
                  </div>

                  {/* Quick side presets */}
                  <div className="grid grid-cols-4 gap-1" role="group" aria-label="Quick tube rotation">
                    {(
                      [
                        ['Front', wrapPresets.front],
                        ['L side', wrapPresets.leftSide],
                        ['Back', wrapPresets.back],
                        ['R side', wrapPresets.rightSide],
                      ] as const
                    ).map(([label, shift]) => {
                      const active = normBorShift === shift;
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => onPatchLayout({ borShiftCols: shift })}
                          aria-pressed={active}
                          className={cn(
                            'rounded-md border px-1 py-1 text-[10px] font-semibold transition whitespace-nowrap',
                            active
                              ? 'border-[#161e24] bg-[#161e24] text-white'
                              : 'border-[#dce1e8] bg-[#fafbfc] text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Scrubber slider + fine ±1 stitch buttons */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPatchLayout({ borShiftCols: normalizeBorShift(normBorShift - 1, fullCols) })}
                      className={cn(ICON_BTN_CLASS, 'h-6 w-6 shrink-0 border border-[#e4e7ec] bg-white')}
                      title="Shift BOR left 1 stitch"
                      aria-label="Shift BOR left 1 stitch"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, fullCols - 1)}
                      step={1}
                      value={normBorShift}
                      onChange={(e) => onPatchLayout({ borShiftCols: Number(e.target.value) })}
                      aria-label="Rotate tube stitch offset"
                      className="h-1.5 flex-1 cursor-pointer accent-[#c24c2b]"
                    />
                    <button
                      type="button"
                      onClick={() => onPatchLayout({ borShiftCols: normalizeBorShift(normBorShift + 1, fullCols) })}
                      className={cn(ICON_BTN_CLASS, 'h-6 w-6 shrink-0 border border-[#e4e7ec] bg-white')}
                      title="Shift BOR right 1 stitch"
                      aria-label="Shift BOR right 1 stitch"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  {onToggleDimBack && (
                    <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 text-[10.5px] font-medium text-[#475467]">
                      <span>Dim wrapped-away side on grid</span>
                      <input
                        type="checkbox"
                        checked={dimBack}
                        onChange={onToggleDimBack}
                        className="h-3.5 w-3.5 accent-[#22736c]"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Construction-specific shaping controls */}
            {(garmentMode === 'beanie' || garmentMode === 'mittens') && (
              <div className="space-y-2.5 border-t border-[#e4e7ec] pt-2.5">
                  {garmentMode === 'beanie' && (
                    <div className="space-y-2 rounded-lg border border-[#e4e7ec] bg-white p-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <NumberInput
                          label="Crown wedges"
                          value={layout.beanie.crownWedges}
                          min={4}
                          max={16}
                          onChange={(v) => onPatchLayout({ beanie: { ...layout.beanie, crownWedges: Math.round(v) } })}
                        />
                        <div className="flex flex-col justify-end gap-1.5 pb-1">
                          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#161e24]">
                            <input
                              type="checkbox"
                              checked={layout.beanie.showCrownZone}
                              onChange={(e) =>
                                onPatchLayout({ beanie: { ...layout.beanie, showCrownZone: e.target.checked } })
                              }
                              className="accent-[#22736c]"
                            />
                            Crown guide
                          </label>
                          {onChangeBeaniePom && (
                            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#161e24]">
                              <input
                                type="checkbox"
                                checked={effectiveBeaniePom}
                                onChange={(e) => onChangeBeaniePom(e.target.checked)}
                                className="accent-[#22736c]"
                              />
                              Pom-pom
                            </label>
                          )}
                        </div>
                      </div>
                      <p className="text-[10.5px] leading-snug text-[#667085]">
                        {beanieConstruction === 'cuffed'
                          ? 'Turned-up double cuff — brim size adjusts the folded rib height.'
                          : beanieConstruction === 'watch'
                            ? 'Extra-tall folded watch cuff with snug compact crown.'
                            : beanieConstruction === 'slouchy'
                              ? 'Relaxed taller crown paired with a light single ribbed edge.'
                              : 'Single unfolded ribbed brim with classic rounded dome.'}
                      </p>
                    </div>
                  )}

                  {garmentMode === 'mittens' && (
                    <div className="space-y-2.5 rounded-lg border border-[#e4e7ec] bg-white p-2.5">
                      <p className="text-[10.5px] leading-snug text-[#667085]">
                        {mittenConstruction === 'fingerless'
                          ? 'Open ribbed top trim, thumb gusset & adjustable wrist cuff.'
                          : mittenConstruction === 'classic'
                            ? 'Closed rounded top decreases with full thumb & wrist cuff.'
                            : mittenConstruction === 'convertible'
                              ? 'Fingerless hand with fold-over hood flap covering all fingers.'
                              : 'Sleek tubular handwarmer with customizable side thumb slit.'}
                      </p>

                      {/* Thumb toggle & controls */}
                      <div className="space-y-2 border-t border-[#e4e7ec] pt-2">
                        <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] font-semibold text-[#161e24]">
                          <span>{mittenConstruction === 'wrist-warmer' ? 'Has thumb slit' : 'Has thumb'}</span>
                          <input
                            type="checkbox"
                            checked={effectiveMittenOpts.hasThumb}
                            onChange={(e) => onChangeMittenOptions?.({ hasThumb: e.target.checked })}
                            className="accent-[#22736c]"
                          />
                        </label>

                        {effectiveMittenOpts.hasThumb && (
                          <div className="space-y-2.5 pl-0.5">
                            {/* Start position (cm from bottom ↔ row) */}
                            <div className="grid grid-cols-2 gap-2">
                              <NumberInput
                                label={mittenConstruction === 'wrist-warmer' ? 'Slit start (cm)' : 'Start from bottom'}
                                value={thumbStartCm}
                                min={0}
                                max={Math.max(1, Math.round(grid.actualHeightCm * 10) / 10)}
                                step={0.5}
                                suffix="cm"
                                onChange={(cm) => {
                                  const nextRow = Math.max(1, Math.min(grid.rows, Math.round(cm / Math.max(0.05, rowHeightCm)) + 1));
                                  onChangeMittenOptions?.({ thumbStartRow: nextRow });
                                }}
                              />
                              <NumberInput
                                label={mittenConstruction === 'wrist-warmer' ? 'Slit starts row' : 'Starts at row'}
                                value={resolvedThumbStartRow}
                                min={1}
                                max={Math.max(1, grid.rows)}
                                suffix="r"
                                onChange={(v) =>
                                  onChangeMittenOptions?.({
                                    thumbStartRow: Math.max(1, Math.min(grid.rows, Math.round(v))),
                                  })
                                }
                              />
                            </div>

                            {/* Length (cm ↔ rnd) */}
                            <div className="grid grid-cols-2 gap-2">
                              <NumberInput
                                label={mittenConstruction === 'wrist-warmer' ? 'Slit length (cm)' : 'Thumb length (cm)'}
                                value={thumbLenCm}
                                min={0.5}
                                max={25}
                                step={0.5}
                                suffix="cm"
                                onChange={(cm) => {
                                  const nextLen = Math.max(2, Math.min(40, Math.round(cm / Math.max(0.05, rowHeightCm))));
                                  onChangeMittenOptions?.({ thumbLengthRows: nextLen });
                                }}
                              />
                              <NumberInput
                                label={mittenConstruction === 'wrist-warmer' ? 'Slit length' : 'Thumb length'}
                                value={effectiveMittenOpts.thumbLengthRows}
                                min={2}
                                max={40}
                                suffix="rnd"
                                onChange={(v) =>
                                  onChangeMittenOptions?.({
                                    thumbLengthRows: Math.max(2, Math.min(40, Math.round(v))),
                                  })
                                }
                              />
                            </div>

                            {/* Width / thickness (cm ↔ st) */}
                            <div className="grid grid-cols-2 gap-2">
                              <NumberInput
                                label={mittenConstruction === 'wrist-warmer' ? 'Slit thick. (cm)' : 'Thumb width (cm)'}
                                value={thumbWidthCm}
                                min={0.5}
                                max={20}
                                step={0.5}
                                suffix="cm"
                                onChange={(cm) => {
                                  const nextSt = Math.max(2, Math.min(32, Math.round(cm / Math.max(0.05, stWidthCm))));
                                  onChangeMittenOptions?.({ thumbWidthSt: nextSt });
                                }}
                              />
                              <NumberInput
                                label={mittenConstruction === 'wrist-warmer' ? 'Slit thickness' : 'Thumb width'}
                                value={effectiveMittenOpts.thumbWidthSt}
                                min={2}
                                max={32}
                                suffix="st"
                                onChange={(v) =>
                                  onChangeMittenOptions?.({
                                    thumbWidthSt: Math.max(2, Math.min(32, Math.round(v))),
                                  })
                                }
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#667085] tabular-nums">
                              <span>
                                Rows {resolvedThumbStartRow}–{resolvedThumbEndRow}
                                {effectiveMittenOpts.thumbStartRow !== null && (
                                  <button
                                    type="button"
                                    onClick={() => onChangeMittenOptions?.({ thumbStartRow: null })}
                                    className="ml-1.5 font-semibold text-[#22736c] hover:underline"
                                  >
                                    Auto
                                  </button>
                                )}
                              </span>
                              <span>
                                Color in <strong className="font-semibold text-[#161e24]">Colors</strong>
                              </span>
                            </div>
                            {thumbConflictsWithCuff && (
                              <div className="flex items-start justify-between gap-2 rounded-md border border-[#f0d3a8] bg-[#fff8ec] px-2 py-1.5 text-[10px] leading-snug text-[#7c3f0c]">
                                <span className="flex items-start gap-1">
                                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#b45309]" />
                                  Overlaps cuff rows 1–{layout.rib.rows}.
                                </span>
                                {layout.rib.rows + 1 <= grid.rows && (
                                  <button
                                    type="button"
                                    onClick={() => onChangeMittenOptions?.({ thumbStartRow: Math.min(grid.rows, layout.rib.rows + 1) })}
                                    className="shrink-0 font-semibold text-[#161e24] underline hover:text-[#b45309] whitespace-nowrap"
                                  >
                                    Move to r{layout.rib.rows + 1}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Mutually exclusive Top edge: Top trim (default) | 4 fingers | None */}
                      <div className="space-y-2 border-t border-[#e4e7ec] pt-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#161e24]">Top edge style</span>
                          <span className="text-[10px] text-[#667085]">Choose one</span>
                        </div>
                        <div
                          className="grid grid-cols-3 gap-0.5 rounded-lg border border-[#dce1e8] bg-[#eef0f3] p-0.5"
                          role="group"
                          aria-label="Mitten top edge style"
                        >
                          {(
                            [
                              { id: 'trim' as const, label: mittenConstruction === 'convertible' ? 'Flap trim' : 'Top trim' },
                              { id: 'fingers' as const, label: '4 fingers' },
                              { id: 'none' as const, label: mittenConstruction === 'classic' ? 'Closed' : 'None' },
                            ]
                          ).map((opt) => {
                            const active = effectiveTopMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  onChangeMittenOptions?.({
                                    topMode: opt.id,
                                    hasFingers: opt.id === 'fingers',
                                  })
                                }
                                aria-pressed={active}
                                className={cn(
                                  'rounded-md px-1.5 py-1 text-[10.5px] font-semibold transition whitespace-nowrap',
                                  active
                                    ? 'bg-white text-[#143733] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                                    : 'text-[#667085] hover:text-[#161e24]',
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>

                        {effectiveTopMode === 'trim' && (
                          <div className="space-y-1.5 pl-0.5">
                            <div className="grid grid-cols-2 gap-2">
                              <NumberInput
                                label={mittenConstruction === 'convertible' ? 'Flap height (cm)' : 'Trim height (cm)'}
                                value={topTrimCm}
                                min={0.5}
                                max={20}
                                step={0.5}
                                suffix="cm"
                                onChange={(cm) => {
                                  const nextRows = Math.max(2, Math.min(40, Math.round(cm / Math.max(0.05, rowHeightCm))));
                                  onChangeMittenOptions?.({ fingerLengthRows: nextRows });
                                }}
                              />
                              <NumberInput
                                label={mittenConstruction === 'convertible' ? 'Flap rows' : 'Trim rows'}
                                value={effectiveMittenOpts.fingerLengthRows}
                                min={2}
                                max={40}
                                suffix="rnd"
                                onChange={(v) =>
                                  onChangeMittenOptions?.({
                                    fingerLengthRows: Math.max(2, Math.min(40, Math.round(v))),
                                  })
                                }
                              />
                            </div>
                            <p className="text-[10px] text-[#667085]">
                              Color is in <strong className="font-semibold text-[#161e24]">Colors</strong>.
                            </p>
                          </div>
                        )}

                        {effectiveTopMode === 'fingers' && (
                          <div className="space-y-2 pl-0.5">
                            <div className="grid grid-cols-2 gap-2">
                              <NumberInput
                                label="Base length (cm)"
                                value={topTrimCm}
                                min={1}
                                max={20}
                                step={0.5}
                                suffix="cm"
                                onChange={(cm) => {
                                  const nextRows = Math.max(2, Math.min(40, Math.round(cm / Math.max(0.05, rowHeightCm))));
                                  onChangeMittenOptions?.({ fingerLengthRows: nextRows });
                                }}
                              />
                              <NumberInput
                                label="Base length"
                                value={effectiveMittenOpts.fingerLengthRows}
                                min={2}
                                max={40}
                                suffix="rnd"
                                onChange={(v) =>
                                  onChangeMittenOptions?.({
                                    fingerLengthRows: Math.max(2, Math.min(40, Math.round(v))),
                                  })
                                }
                              />
                            </div>

                            <div className="space-y-1.5 rounded-md border border-[#e4e7ec] bg-[#f6f7f9] p-2">
                              <div className="flex items-center justify-between gap-2 text-[10px]">
                                <span className="font-semibold text-[#475467]">All 4 fingers (paired cm ↔ grid)</span>
                                {hasFingerOverrides && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onChangeMittenOptions?.({
                                        fingerRows: undefined,
                                        fingerStitches: undefined,
                                      })
                                    }
                                    className="font-semibold text-[#22736c] hover:underline"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>

                              <div className="space-y-1.5">
                                {resolvedFingers.map((f) => (
                                  <div key={f.id} className="rounded border border-[#e4e7ec] bg-white p-1.5 space-y-1.5">
                                    <div className="flex items-baseline justify-between gap-2 text-[10px] tabular-nums">
                                      <span className="font-semibold text-[#161e24]">{f.label}</span>
                                      <span className="text-[#667085]">
                                        {f.lengthCm} cm × {f.widthCm} cm · {f.rows}r × {f.stitches}st
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <NumberInput
                                        label="Length (cm)"
                                        value={f.lengthCm}
                                        min={0.5}
                                        max={20}
                                        step={0.5}
                                        suffix="cm"
                                        onChange={(cm) =>
                                          onChangeMittenOptions?.({
                                            fingerRows: {
                                              ...(effectiveMittenOpts.fingerRows ?? {}),
                                              [f.id]: Math.max(2, Math.min(40, Math.round(cm / Math.max(0.05, rowHeightCm)))),
                                            },
                                          })
                                        }
                                      />
                                      <NumberInput
                                        label="Length"
                                        value={f.rows}
                                        min={2}
                                        max={40}
                                        suffix="rnd"
                                        onChange={(v) =>
                                          onChangeMittenOptions?.({
                                            fingerRows: {
                                              ...(effectiveMittenOpts.fingerRows ?? {}),
                                              [f.id]: Math.max(2, Math.min(40, Math.round(v))),
                                            },
                                          })
                                        }
                                      />
                                      <NumberInput
                                        label="Width (cm)"
                                        value={f.widthCm}
                                        min={0.5}
                                        max={20}
                                        step={0.5}
                                        suffix="cm"
                                        onChange={(cm) =>
                                          onChangeMittenOptions?.({
                                            fingerStitches: {
                                              ...(effectiveMittenOpts.fingerStitches ?? {}),
                                              [f.id]: Math.max(2, Math.min(60, Math.round(cm / Math.max(0.05, stWidthCm)))),
                                            },
                                          })
                                        }
                                      />
                                      <NumberInput
                                        label="Width"
                                        value={f.stitches}
                                        min={2}
                                        max={60}
                                        suffix="st"
                                        onChange={(v) =>
                                          onChangeMittenOptions?.({
                                            fingerStitches: {
                                              ...(effectiveMittenOpts.fingerStitches ?? {}),
                                              [f.id]: Math.max(2, Math.min(60, Math.round(v))),
                                            },
                                          })
                                        }
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <div className="flex items-center justify-between pt-0.5 text-[10px] tabular-nums">
                                <span
                                  className={cn(
                                    'font-medium',
                                    totalFingerSt === grid.cols ? 'text-[#22736c]' : 'text-[#b45309]',
                                  )}
                                >
                                  Total: {totalFingerSt} / {grid.cols} st
                                </span>
                                <span className="text-[#667085]">
                                  Color in <strong className="font-semibold text-[#161e24]">Colors</strong>
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

              </div>
            )}
          </div>
        </SmoothCollapse>
      </section>

      {/* 3. Size — size presets, physical cm & stitch/row counts */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openSize ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Size"
          open={openSize}
          onToggle={toggleSize}
          meta={sizeMeta}
        />
        <SmoothCollapse open={openSize}>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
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
                          ...(isTailoredTop
                            ? {
                                sleeveSize: { lengthCm: null, widthCm: null },
                                measurements: { ...EMPTY_GARMENT_MEASUREMENTS },
                                cardiganButtons: { ...EMPTY_CARDIGAN_BUTTONS },
                              }
                            : {}),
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

            {/* Paired physical size (cm) ↔ grid stitch/row controls */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2">
                {/* Width / Circumference ↔ Stitches (columns) — always shows full chart width unambiguously */}
                <div className="space-y-1.5">
                  <NumberInput
                    label={layout.wrapX ? `${widthLabel} (round)` : widthLabel}
                    value={fullWidthCm}
                    min={5}
                    max={200}
                    step={0.5}
                    suffix="cm"
                    onChange={(v) =>
                      onPatchLayout({
                        targetSize: { ...layout.targetSize, widthCm: v },
                        gridOverrides: { ...layout.gridOverrides, cols: null },
                      })
                    }
                  />
                  {garmentMode === 'free' ? (
                    <NumberInput
                      label={layout.wrapX ? 'Round stitches' : 'Boundary st'}
                      value={fullCols}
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
                  ) : (
                    <div className="flex items-center justify-between rounded-lg border border-[#dce1e8] bg-white px-1.5 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          onPatchLayout({
                            gridOverrides: {
                              ...layout.gridOverrides,
                              cols: Math.max(8, fullCols - 1),
                            },
                          })
                        }
                        className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                        title="Remove 1 stitch"
                        aria-label="Remove column"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="text-[11px] font-semibold text-[#161e24] tabular-nums">
                        {fullCols} st
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onPatchLayout({
                            gridOverrides: {
                              ...layout.gridOverrides,
                              cols: Math.min(200, fullCols + 1),
                            },
                          })
                        }
                        className={cn(ICON_BTN_CLASS, 'h-6 w-6')}
                        title="Add 1 stitch"
                        aria-label="Add column"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                  {layout.wrapX && (
                    <div className="px-0.5 text-[10px] font-medium text-[#1b5c56] tabular-nums">
                      ≈ ½ flat front: {wrappedWidthCm} cm · {wrappedCols} st
                    </div>
                  )}
                </div>

                {/* Height / Length ↔ Rows / Rounds */}
                <div className="space-y-1.5">
                  <NumberInput
                    label={heightLabel}
                    value={grid.actualHeightCm}
                    min={5}
                    max={200}
                    step={0.5}
                    suffix="cm"
                    onChange={(v) =>
                      onPatchLayout({
                        targetSize: { ...layout.targetSize, heightCm: v },
                        gridOverrides: { ...layout.gridOverrides, rows: null },
                      })
                    }
                  />
                  {garmentMode === 'free' ? (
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
                  ) : (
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
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[10.5px] text-[#667085] tabular-nums">
                <span>
                  Editing cm updates stitches; editing stitches updates cm.
                </span>
              </div>

              {hasGridOverride && (
                <div className="flex items-start justify-between gap-2 rounded-lg border border-[#f0d3a8] bg-[#fff8ec] px-2.5 py-2 text-[10.5px] leading-snug text-[#7c3f0c]">
                  <div className="flex min-w-0 items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#b45309]" />
                    <span className="tabular-nums">
                      {isOutOfSyncWithGauge ? (
                        <>
                          <strong className="font-semibold text-[#161e24]">Out of sync with gauge.</strong>{' '}
                          Gauge calculates {grid.plannedCols}×{grid.plannedRows} st for this target size.
                        </>
                      ) : (
                        <>
                          <strong className="font-semibold text-[#161e24]">Grid count locked.</strong>{' '}
                          Changing gauge will update cm size instead.
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ gridOverrides: { cols: null, rows: null } })}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e3b97a] bg-white px-2 py-1 text-[10px] font-semibold text-[#7c3f0c] transition hover:border-[#b45309] hover:text-[#161e24] whitespace-nowrap"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> Sync to gauge
                  </button>
                </div>
              )}
            </div>

            {hasTopSleeves && sleevePanelInfo && (
              <SubSection
                title="Sleeve size"
                meta={`make 2 · ${sleevePanelInfo.lengthCm}×${sleevePanelInfo.widthCm} cm`}
                open={openSleeveSize}
                onToggle={() => setOpenSleeveSize((v) => !v)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 text-[10px] leading-snug text-[#667085]">
                    Flat sleeve panel, cuff to armhole. Auto-derived from body unless edited.
                  </div>
                  {hasCustomSleeveSize && (
                    <button
                      type="button"
                      onClick={() => onPatchLayout({ sleeveSize: { lengthCm: null, widthCm: null } })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[10px] font-semibold text-[#475467] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> Auto
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <NumberInput
                    label="Sleeve length"
                    value={sleevePanelInfo.lengthCm}
                    min={5}
                    max={200}
                    step={0.5}
                    suffix="cm"
                    onChange={(v) =>
                      onPatchLayout({
                        sleeveSize: {
                          ...sleeveSizeState,
                          lengthCm: Math.round(v * 10) / 10,
                        },
                      })
                    }
                  />
                  <NumberInput
                    label="Sleeve width"
                    value={sleevePanelInfo.widthCm}
                    min={5}
                    max={200}
                    step={0.5}
                    suffix="cm"
                    onChange={(v) =>
                      onPatchLayout({
                        sleeveSize: {
                          ...sleeveSizeState,
                          widthCm: Math.round(v * 10) / 10,
                        },
                      })
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#667085] tabular-nums">
                  <span>
                    ≈ {sleevePanelInfo.cols} st × {sleevePanelInfo.rows} rows per sleeve
                  </span>
                  <span>
                    {sleevePanelInfo.actualLengthCm}×{sleevePanelInfo.actualWidthCm} cm panel
                  </span>
                </div>
              </SubSection>
            )}

            {isTailoredTop && resolvedMeasurements && (
              <SubSection
                title="Garment measurements"
                meta={`${resolvedMeasurements.waistCm}×${resolvedMeasurements.centerBackLengthCm} cm`}
                open={openMeasurements}
                onToggle={() => setOpenMeasurements((v) => !v)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 text-[10px] leading-snug text-[#667085]">
                    Auto-derived from body, construction, sleeve and rib settings. Edit any value to override.
                  </div>
                  {hasCustomMeasurements && (
                    <button
                      type="button"
                      onClick={() => onPatchLayout({ measurements: { ...EMPTY_GARMENT_MEASUREMENTS } })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[10px] font-semibold text-[#475467] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> Auto
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {measurementFields
                    .filter((field) => !field.sleeveOnly || hasTopSleeves)
                    .map((field) => (
                      <NumberInput
                        key={field.key}
                        label={field.label}
                        value={resolvedMeasurements[field.key]}
                        min={0}
                        max={200}
                        step={0.5}
                        suffix="cm"
                        onChange={(v) => patchMeasurement(field.key, v)}
                      />
                    ))}
                </div>
              </SubSection>
            )}

            {isCardiganFront && resolvedButtons && (
              <SubSection
                title="Buttons & placket"
                meta={`${resolvedButtons.buttonCount} buttons`}
                open={openCardiganButtons}
                onToggle={() => setOpenCardiganButtons((v) => !v)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 text-[10px] leading-snug text-[#667085]">
                    Buttonhole size, spacing, start point from bottom hem, and front placket.
                  </div>
                  {hasCustomButtons && (
                    <button
                      type="button"
                      onClick={() => onPatchLayout({ cardiganButtons: { ...EMPTY_CARDIGAN_BUTTONS } })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[10px] font-semibold text-[#475467] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> Auto
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {cardiganButtonFields.map((field) => (
                    <NumberInput
                      key={field.key}
                      label={field.label}
                      value={resolvedButtons[field.key]}
                      min={0}
                      max={200}
                      step={0.5}
                      suffix="cm"
                      onChange={(v) => patchCardiganButton(field.key, v)}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-[#667085] tabular-nums">
                  <span>≈ {resolvedButtons.buttonCount} buttons</span>
                  <span>
                    placket {resolvedButtons.placketWidthCm} × {resolvedButtons.placketLengthCm} cm · first at{' '}
                    {resolvedButtons.buttonStartCm} cm
                  </span>
                </div>
              </SubSection>
            )}

          </div>
        </SmoothCollapse>
      </section>

      {/* 4. Edges & rib — sweater edge finishes plus per-part rib/roll depth */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openRib ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title={garmentMode === 'sweater' ? 'Edges & rib' : 'Rib'}
          open={openRib}
          onToggle={toggleRib}
          meta={ribDetailsMeta}
        />
        <SmoothCollapse open={openRib}>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
            {garmentMode === 'sweater' && (
              <div className={cn('grid gap-2', hasTopSleeves ? 'grid-cols-2' : 'grid-cols-1')}>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                    <span>Bottom edge</span>
                    <span className="truncate pl-2 font-semibold text-[#161e24]">
                      {SWEATER_EDGE_FINISH_OPTIONS.find((o) => o.id === layout.sweater.hemFinish)?.label ?? 'Ribbed'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1" role="group" aria-label="Bottom edge finish">
                    {SWEATER_EDGE_FINISH_OPTIONS.map((opt) => {
                      const active = (layout.sweater.hemFinish ?? 'ribbed') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const next: Partial<GarmentLayoutState> = {
                              sweater: { ...layout.sweater, hemFinish: opt.id as SweaterEdgeFinish },
                            };
                            if (opt.id === 'rolled' && layout.rib.rows === 0) {
                              next.rib = { ...layout.rib, rows: 8 };
                            }
                            onPatchLayout(next);
                          }}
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
                {hasTopSleeves && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] font-medium text-[#667085]">
                      <span>Cuff</span>
                      <span className="truncate pl-2 font-semibold text-[#161e24]">
                        {SWEATER_EDGE_FINISH_OPTIONS.find((o) => o.id === layout.sweater.cuffFinish)?.label ?? 'Ribbed'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1" role="group" aria-label="Cuff finish">
                      {SWEATER_EDGE_FINISH_OPTIONS.map((opt) => {
                        const active = (layout.sweater.cuffFinish ?? 'ribbed') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              const next: Partial<GarmentLayoutState> = {
                                sweater: { ...layout.sweater, cuffFinish: opt.id as SweaterEdgeFinish },
                              };
                              if (opt.id === 'rolled' && layout.rib.cuffRows === 0) {
                                next.rib = { ...layout.rib, cuffRows: 8 };
                              }
                              onPatchLayout(next);
                            }}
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
              </div>
            )}

            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium text-[#667085]">Ribbing pattern</span>
              <select
                value={layout.rib.type}
                onChange={(e) => onPatchLayout({ rib: { ...layout.rib, type: e.target.value as RibType } })}
                className={cn(INPUT_CLASS, 'px-2')}
              >
                {RIB_OPTIONS.map((r) => (
                  <option key={r.type} value={r.type}>
                    {r.label} (multiple of {r.multiple})
                  </option>
                ))}
              </select>
            </label>

            {garmentMode === 'sweater' ? (
              <div className={cn('grid gap-2', hasTopSleeves ? 'grid-cols-3' : 'grid-cols-2')}>
                <NumberInput
                  label={layout.sweater.hemFinish === 'rolled' ? 'Hem roll' : 'Bottom rib'}
                  value={layout.rib.rows}
                  min={0}
                  max={40}
                  suffix="rnd"
                  onChange={(v) =>
                    onPatchLayout({ rib: { ...layout.rib, rows: Math.max(0, Math.min(40, Math.round(v))) } })
                  }
                />
                {hasTopSleeves && (
                  <NumberInput
                    label={layout.sweater.cuffFinish === 'rolled' ? 'Cuff roll' : 'Cuff'}
                    value={layout.rib.cuffRows}
                    min={0}
                    max={40}
                    suffix="rnd"
                    onChange={(v) =>
                      onPatchLayout({ rib: { ...layout.rib, cuffRows: Math.max(0, Math.min(40, Math.round(v))) } })
                    }
                  />
                )}
                <NumberInput
                  label="Neck"
                  value={layout.rib.neckRows}
                  min={0}
                  max={40}
                  suffix="rnd"
                  onChange={(v) =>
                    onPatchLayout({ rib: { ...layout.rib, neckRows: Math.max(0, Math.min(40, Math.round(v))) } })
                  }
                />
              </div>
            ) : (
              <NumberInput
                label={`${trimShortLabel} size`}
                value={layout.rib.rows}
                min={0}
                max={40}
                suffix="rnd"
                onChange={(v) =>
                  onPatchLayout({ rib: { ...layout.rib, rows: Math.max(0, Math.min(40, Math.round(v))) } })
                }
              />
            )}

            <p className="text-[10.5px] leading-snug text-[#667085]">
              {garmentMode === 'sweater'
                ? layout.sweater.hemFinish === 'rolled' || (hasTopSleeves && layout.sweater.cuffFinish === 'rolled')
                  ? 'Rolled edges use stockinette that curls naturally; set the roll depth in rows. Ribbing pattern still applies to ribbed edges and the neckband. Colors for each part live in Colors.'
                  : hasTopSleeves
                    ? 'Set separate rib heights for the bottom hem, both sleeve cuffs and the neckband. Colors for each part live in Colors.'
                    : 'Sleeveless: set rib heights for the bottom hem and neckband. Colors for each part live in Colors.'
                : garmentMode === 'beanie'
                  ? 'Brim size controls the folded/unfolded rib height around the bottom edge.'
                  : garmentMode === 'mittens'
                    ? 'Cuff size controls the wrist ribbing; top trim uses the finger/top setting.'
                    : 'Rows of ribbing added to the bottom edge of your custom panel.'}
            </p>
          </div>
        </SmoothCollapse>
      </section>

      {/* 5. Motifs — with inline Adjust editor directly inside the selected motif row */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openMotifs ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Motifs"
          open={openMotifs}
          onToggle={toggleMotifs}
          meta={motifsMeta}
        />
        <SmoothCollapse open={openMotifs}>
          <div className="space-y-2.5 bg-[#f3f9f8] px-4 pb-4 pt-2">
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

            {(garmentMode === 'sweater') && (
              <p className="text-[10px] leading-snug text-[#667085]">
                New motifs are added to the{' '}
                <span className="font-semibold text-[#1b5c56]">
                  {hasTopSleeves && activePanel === 'sleeves' ? 'Sleeves' : 'Body'}
                </span>{' '}
                canvas.{' '}
                {hasTopSleeves
                  ? 'Switch canvases above the grid to place sleeve motifs.'
                  : 'Sleeveless mode uses the body canvas only; sleeve motifs stay saved but hidden.'}
              </p>
            )}

            {layout.motifs.length === 0 ? (
              <p className="py-1 text-[11px] text-[#667085]">No motifs placed yet.</p>
            ) : (
              <div className="space-y-1.5">
                {/* Top-most layer first so ordering matches visual stacking */}
                {[...layout.motifs].reverse().map((m, revIdx) => {
                  const isSelected = m.id === layout.selectedMotifId;
                  const isExpanded = expandedMotifId === m.id;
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
                          onClick={() => {
                            const next = isExpanded ? null : m.id;
                            setExpandedMotifId(next);
                            onSelectMotif(next);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          aria-expanded={isExpanded}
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
                              {m.panel === 'sleeves' && (
                                <span className="shrink-0 rounded bg-[#e6f2f0] px-1 py-0.5 text-[9px] font-semibold text-[#1b5c56]">
                                  {hasTopSleeves ? 'Sleeve' : 'Sleeve · hidden'}
                                </span>
                              )}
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
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#22736c]" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8c95a3]" aria-hidden="true" />
                          )}
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e4e7ec] bg-[#fafbfc] p-0.5">
                          <button
                            type="button"
                            onClick={() => onEditMotif(m.id)}
                            className={cn(
                              ICON_BTN_CLASS,
                              'h-7 w-7 border border-[#cbe3df] bg-[#e6f2f0] text-[#1b5c56] hover:bg-[#d8ece9] hover:text-[#143733]',
                            )}
                            title="Quick-edit motif pixels (E)"
                            aria-label={`Quick edit ${m.label}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {onOpenMotifInChart && (
                            <button
                              type="button"
                              onClick={() => onOpenMotifInChart(m.id)}
                              className={cn(ICON_BTN_CLASS, 'h-7 w-7 text-[#475467] hover:bg-[#e1efed] hover:text-[#1b5c56]')}
                              title="Open motif in Chart Editor (⇧E)"
                              aria-label={`Open ${m.label} in Chart Editor`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onUpdateMotif(m.id, { visible: !m.visible })}
                            className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                            title={m.visible ? 'Hide motif' : 'Show motif'}
                            aria-label={m.visible ? 'Hide motif' : 'Show motif'}
                          >
                            {m.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateMotif(m.id, { locked: !m.locked })}
                            className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                            title={m.locked ? 'Unlock motif' : 'Lock motif'}
                            aria-label={m.locked ? 'Unlock motif' : 'Lock motif'}
                          >
                            {m.locked ? <Lock className="h-3.5 w-3.5 text-[#d95334]" /> : <Unlock className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMotif(m.id)}
                            className={cn(ICON_BTN_CLASS, 'h-7 w-7 hover:bg-[#fef3f0] hover:text-[#b43d22]')}
                            title="Delete motif"
                            aria-label={`Delete ${m.label}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Inline motif settings — expanded on click, never auto-opened */}
                      {isExpanded && (
                        <div className="space-y-3 border-t border-[#e4e7ec] bg-white px-3 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#22736c]">
                              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">Motif settings · {m.label}</span>
                            </span>
                            <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e4e7ec] bg-white p-0.5">
                              <button
                                type="button"
                                onClick={() => onReorderMotif(m.id, 'up')}
                                disabled={!canMoveUp}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Bring forward"
                                aria-label="Bring motif forward"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onReorderMotif(m.id, 'down')}
                                disabled={!canMoveDown}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Send backward"
                                aria-label="Send motif backward"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateMotif(m.id)}
                                className={cn(ICON_BTN_CLASS, 'h-7 w-7')}
                                title="Duplicate motif"
                                aria-label="Duplicate motif"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Name + Quick edit / Full chart editor */}
                          <div className="space-y-2">
                            <label className="block">
                              <span className="mb-1 flex items-center gap-1 text-[10.5px] font-medium text-[#667085]">
                                <Type className="h-3 w-3" /> Name
                              </span>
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
                            <div className={cn('grid gap-1.5', onOpenMotifInChart ? 'grid-cols-2' : 'grid-cols-1')}>
                              <button
                                type="button"
                                onClick={() => onEditMotif(m.id)}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white px-2.5 py-2 text-[11px] font-semibold text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                                title="Quick-edit motif pixels in a popup (E)"
                              >
                                <Pencil className="h-3.5 w-3.5 text-[#22736c]" /> Quick edit
                              </button>
                              {onOpenMotifInChart && (
                                <button
                                  type="button"
                                  onClick={() => onOpenMotifInChart(m.id)}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#22736c]/35 bg-[#e6f2f0] px-2.5 py-2 text-[11px] font-semibold text-[#143733] transition hover:border-[#22736c] hover:bg-[#d8ece9] whitespace-nowrap"
                                  title="Jump to full Chart Editor to edit layers, shapes & size (⇧E)"
                                >
                                  <ExternalLink className="h-3.5 w-3.5 text-[#22736c]" /> Edit in chart
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Placement preset zone */}
                          <div className="space-y-1.5">
                            <span className="flex items-center gap-1 text-[10.5px] font-medium text-[#667085]">
                              <LayoutGrid className="h-3 w-3" /> Placement preset
                            </span>
                            <div className="grid grid-cols-5 gap-1">
                              {PRESET_ZONES.map((z) => (
                                <button
                                  key={z.id}
                                  type="button"
                                  disabled={m.locked}
                                  onClick={() => onUpdateMotif(m.id, computePresetZone(m, z.id, layout, grid))}
                                  className={cn(
                                    'rounded-md border px-1 py-1.5 text-[10.5px] font-semibold transition whitespace-nowrap disabled:opacity-40',
                                    m.presetZone === z.id
                                      ? 'border-[#22736c] bg-[#22736c] text-white shadow-[0_1px_2px_rgba(20,55,51,0.18)]'
                                      : 'border-[#dce1e8] bg-[#f6f7f9] text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
                                  )}
                                >
                                  {z.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Position & Nudge */}
                          <div className="space-y-1.5 border-t border-[#e4e7ec] pt-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1 text-[11px] font-semibold text-[#161e24]">
                                <Move className="h-3 w-3 text-[#22736c]" /> Position
                              </span>
                              <span className="text-[10px] font-medium text-[#667085] tabular-nums">
                                col {m.col + 1} · row {m.row + 1}
                              </span>
                            </div>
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
                              <span className="flex items-center gap-1 text-[11px] font-semibold text-[#161e24]">
                                <Scaling className="h-3 w-3 text-[#22736c]" /> Size &amp; scale
                              </span>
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
                                    <RotateCcw className="h-3.5 w-3.5" /> Reset 1:1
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
                                  {m.lockAspect ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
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

                          {/* Progressive disclosure: Repeat / Gap & Color replace */}
                          {(() => {
                            const hasCustomColors = Object.keys(m.colorMap ?? {}).length > 0;
                            const hasRepeat = m.repeatX > 1;
                            const moreCount = (hasRepeat ? 1 : 0) + (hasCustomColors ? 1 : 0);
                            const isMoreOpen = Boolean(openMotifMore[m.id]);
                            const metaSummary = [
                              hasRepeat ? `×${m.repeatX}` : null,
                              hasCustomColors ? `${Object.keys(m.colorMap ?? {}).length} swapped` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            return (
                              <div className="border-t border-[#e4e7ec] pt-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenMotifMore((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                                  }
                                  aria-expanded={isMoreOpen}
                                  className="flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[11px] font-semibold text-[#475467] transition hover:bg-[#f2f4f7] hover:text-[#161e24]"
                                >
                                  <span className="flex items-center gap-1.5">
                                    <Settings2 className="h-3.5 w-3.5 text-[#22736c]" />
                                    <span>More options</span>
                                    {moreCount > 0 && !isMoreOpen && (
                                      <span className="text-[10px] font-medium text-[#22736c] tabular-nums">
                                        · {metaSummary}
                                      </span>
                                    )}
                                  </span>
                                  {isMoreOpen ? (
                                    <ChevronUp className="h-3.5 w-3.5 text-[#22736c]" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5 text-[#8c95a3]" />
                                  )}
                                </button>
                                {isMoreOpen && (
                                  <div className="mt-2 space-y-2.5">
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
                                  <span className="flex items-center gap-1 text-[11px] font-semibold text-[#161e24]">
                                    <Palette className="h-3 w-3 text-[#22736c]" /> Colors
                                  </span>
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
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </SmoothCollapse>
      </section>

      {/* 6. Colors — layers, mitten part colors, cuff & row fill bands */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openStripes ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Colors"
          open={openStripes}
          onToggle={toggleStripes}
          meta={stripesMeta}
        />
        <SmoothCollapse open={openStripes}>
          <div className="space-y-3.5 bg-[#f3f9f8] px-4 pb-4 pt-2">
            {/* Layers: base color and separate rib/trim colors (matches Hem & Cuff behavior) */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#161e24]">Layers</span>
                <span className="text-[10px] text-[#667085]">Base + rib trims</span>
              </div>
              <div className="divide-y divide-[#e4e7ec] rounded-lg border border-[#e4e7ec] bg-white">
                {/* Base color layer */}
                <div className="flex items-center gap-2 px-2.5 py-2">
                  <label
                    className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-black/15"
                    title="Pick base color for the body"
                  >
                    <input
                      type="color"
                      value={layout.baseYarnHex.toLowerCase()}
                      onChange={(e) => onPatchLayout({ baseYarnHex: e.target.value.toLowerCase() })}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      aria-label="Base color"
                    />
                    <span className="h-full w-full" style={{ backgroundColor: layout.baseYarnHex }} />
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11.5px] font-semibold text-[#161e24]">Base color</div>
                    <div className="text-[10px] text-[#667085] tabular-nums">
                      {layout.baseYarnHex.toUpperCase()} · body &amp; stockinette
                    </div>
                  </div>
                </div>

                {/* Separate rib / trim layers */}
                {ribColorLayers.map((layer) => {
                  const customHex = partColorsState[layer.part];
                  const effectiveHex = (customHex ?? layout.baseYarnHex).toLowerCase();
                  const isCustom = Boolean(customHex);
                  const isBase = layer.part === 'hem' && (garmentMode === 'beanie' || garmentMode === 'free');
                  return (
                    <div key={layer.part} className="flex items-center gap-2 px-2.5 py-2">
                      <label
                        className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-black/15"
                        title={
                          isCustom
                            ? `${layer.label} color (${effectiveHex.toUpperCase()})`
                            : `Matches base color — click to pick ${layer.label.toLowerCase()} color`
                        }
                      >
                        <input
                          type="color"
                          value={effectiveHex}
                          onChange={(e) => patchPartColor(layer.part, e.target.value.toLowerCase())}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          aria-label={`${layer.label} color`}
                        />
                        <span className="h-full w-full" style={{ backgroundColor: effectiveHex }} />
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[11.5px] font-semibold text-[#161e24]">{layer.label}</span>
                          {!isCustom && (
                            <span className="shrink-0 rounded bg-[#eef0f3] px-1 py-0.5 text-[9px] font-semibold text-[#667085]">
                              Base
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#667085] tabular-nums">
                          {layer.rows > 0
                            ? `${layer.rows} rnd · ${layout.rib.type.replace('x', '×')} · ${effectiveHex.toUpperCase()}`
                            : `No ${isBase ? 'rib' : 'rib rows'} · ${effectiveHex.toUpperCase()}`}
                        </div>
                      </div>
                      {isCustom ? (
                        <button
                          type="button"
                          onClick={() => patchPartColor(layer.part, null)}
                          className="shrink-0 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[10px] font-semibold text-[#475467] hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                        >
                          Match base
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <p className="text-[10px] leading-snug text-[#667085]">
                Pick each color directly, just like a layer. Click Match base to inherit the Base color.
              </p>
            </div>

            {/* Mitten thumb / finger / top trim colors (auto-shown when enabled) */}
            {garmentMode === 'mittens' && (effectiveMittenOpts.hasThumb || effectiveTopMode !== 'none') && (
              <div className="space-y-2 border-t border-[#e4e7ec] pt-3">
                <div className="text-[11px] font-semibold text-[#161e24]">Mitten part colors</div>
                <div className="divide-y divide-[#e4e7ec] rounded-lg border border-[#e4e7ec] bg-white">
                  {effectiveMittenOpts.hasThumb && (
                    <div className="flex items-center gap-2 px-2.5 py-2">
                      <label
                        className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-black/15"
                        title="Pick contrast color for thumb"
                      >
                        <input
                          type="color"
                          value={(effectiveMittenOpts.thumbColor || layout.baseYarnHex).toLowerCase()}
                          onChange={(e) => onChangeMittenOptions?.({ thumbColor: e.target.value.toLowerCase() })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          aria-label={mittenConstruction === 'wrist-warmer' ? 'Thumb slit color' : 'Thumb color'}
                        />
                        <span
                          className="h-full w-full"
                          style={{ backgroundColor: (effectiveMittenOpts.thumbColor || layout.baseYarnHex).toLowerCase() }}
                        />
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-semibold text-[#161e24]">
                          {mittenConstruction === 'wrist-warmer' ? 'Thumb slit' : 'Thumb'}
                        </div>
                        <div className="text-[10px] text-[#667085] tabular-nums">
                          {effectiveMittenOpts.thumbColor
                            ? effectiveMittenOpts.thumbColor.toUpperCase()
                            : 'Matches base yarn'}
                        </div>
                      </div>
                      {effectiveMittenOpts.thumbColor && (
                        <button
                          type="button"
                          onClick={() => onChangeMittenOptions?.({ thumbColor: null })}
                          className="shrink-0 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[10px] font-semibold text-[#475467] hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                        >
                          Match base
                        </button>
                      )}
                    </div>
                  )}

                  {effectiveTopMode !== 'none' && (
                    <div className="flex items-center gap-2 px-2.5 py-2">
                      <label
                        className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-black/15"
                        title="Pick contrast color for top trim, fingers, or flap"
                      >
                        <input
                          type="color"
                          value={(effectiveMittenOpts.fingerColor || effectiveBrimColor).toLowerCase()}
                          onChange={(e) => onChangeMittenOptions?.({ fingerColor: e.target.value.toLowerCase() })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          aria-label={
                            effectiveTopMode === 'fingers'
                              ? 'Finger color'
                              : mittenConstruction === 'convertible'
                                ? 'Flap color'
                                : 'Top trim color'
                          }
                        />
                        <span
                          className="h-full w-full"
                          style={{ backgroundColor: (effectiveMittenOpts.fingerColor || effectiveBrimColor).toLowerCase() }}
                        />
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-semibold text-[#161e24]">
                          {effectiveTopMode === 'fingers'
                            ? '4 fingers'
                            : mittenConstruction === 'convertible'
                              ? 'Flap trim'
                              : 'Top trim'}
                        </div>
                        <div className="text-[10px] text-[#667085] tabular-nums">
                          {effectiveMittenOpts.fingerColor
                            ? effectiveMittenOpts.fingerColor.toUpperCase()
                            : `Matches ${trimShortLabel.toLowerCase()}`}
                        </div>
                      </div>
                      {effectiveMittenOpts.fingerColor && (
                        <button
                          type="button"
                          onClick={() => onChangeMittenOptions?.({ fingerColor: null })}
                          className="shrink-0 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[10px] font-semibold text-[#475467] hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                        >
                          Match {trimShortLabel.toLowerCase()}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Add stripe / row fill band */}
            <div className="space-y-2 border-t border-[#e4e7ec] pt-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#161e24]">Row fill / stripe band</span>
                <span className="text-[10px] text-[#667085] tabular-nums">
                  1–{grid.rows} from bottom{layout.rib.rows > 0 ? ` · ${trimShortLabel} 1–${layout.rib.rows}` : ''}
                </span>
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
              {draftOverlapsCuff && (
                <div className="flex items-start justify-between gap-2 rounded-lg border border-[#f0d3a8] bg-[#fff8ec] px-2.5 py-1.5 text-[10.5px] leading-snug text-[#7c3f0c]">
                  <span className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#b45309]" />
                    <span>
                      Rows {draftBandLow}–{draftBandHigh} overlap the {trimShortLabel.toLowerCase()} (rows 1–{layout.rib.rows}).
                    </span>
                  </span>
                  {layout.rib.rows < grid.rows && (
                    <button
                      type="button"
                      onClick={() => {
                        const start = layout.rib.rows + 1;
                        setStripeFromRow(start);
                        setStripeToRow(Math.max(start, draftBandHigh));
                      }}
                      className="shrink-0 font-semibold text-[#161e24] underline hover:text-[#b45309] whitespace-nowrap"
                    >
                      Start at r{layout.rib.rows + 1}
                    </button>
                  )}
                </div>
              )}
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

            {/* Stripe / row fill layers (sorted top-to-bottom: higher rows on top) */}
            {sortedStripes.length === 0 ? (
              <p className="text-[11px] text-[#667085]">
                No stripe or row fill layers yet. Fills render underneath motifs.
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-medium text-[#667085]">
                  <span>Stripe / fill layers (top rows → bottom cast-on)</span>
                </div>
                <div className="divide-y divide-[#e4e7ec] rounded-lg border border-[#e4e7ec] bg-white">
                  {sortedStripes.map(({ stripe: s, bLow, bHigh, overlapsCuff }) => {
                    const rangeLabel = bLow === bHigh ? `Row ${bLow}` : `Rows ${bLow}–${bHigh}`;
                    return (
                      <div key={s.id} className={cn('px-2.5 py-2', overlapsCuff && 'bg-[#fffcf2]')}>
                        <div className="flex items-center gap-2">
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
                        {overlapsCuff && (
                          <div className="mt-1 flex items-center gap-1 text-[10px] font-medium text-[#b45309]">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>Overlaps bottom rib rows 1–{layout.rib.rows}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </SmoothCollapse>
      </section>

      {/* Library chart picker modal */}
      <AnimatedDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        backdropClassName="bg-[#161e24]/40 backdrop-blur-[2px]"
        panelClassName="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#e4e7ec] bg-white shadow-[0_24px_60px_rgba(16,24,40,0.18)]"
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
      </AnimatedDialog>
    </aside>
  );
}
