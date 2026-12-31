import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Info,
  Maximize2,
  Minus,
  Plus,
  Sparkles,
} from 'lucide-react';
import { resolveCardiganButtons, resolveGarmentMeasurements, resolveSleeveSize, type ChartRecord, type GarmentLayoutState } from '@stitchgrid/core';
import { KnitwearStage } from '@/components/editor/KnitwearStage';
import { GarmentLivePreviewModal } from '@/components/garment/GarmentLivePreviewModal';
import { GarmentAiFitPanel } from '@/components/garment/GarmentAiFitPanel';
import { getTubeDimensions, isBackViewShift, normalizeBorShift } from '@/components/garment/WrapTubeDiagram';
import { SmoothCollapse } from '@/components/SmoothCollapse';
import {
  CARDIGAN_CONSTRUCTION_OPTIONS,
  SWEATER_CONSTRUCTION_OPTIONS,
  type ComposedGarmentResult,
  type GarmentWarning,
  type GarmentWarningFix,
} from '@/lib/garmentStudio';
import {
  BEANIE_CONSTRUCTION_OPTIONS,
  MITTEN_CONSTRUCTION_OPTIONS,
  savePanelPrefs,
  type BaseYarnSwatch,
  type BeanieConstruction,
  type MittenConstruction,
  type StoredMittenOptions,
  type StudioGarmentMode,
  type YarnWeightEstimate,
} from '@/lib/garmentPrefs';
import { cn } from '@/lib/utils';

interface GarmentRightRailProps {
  layout: GarmentLayoutState;
  previewLayout: GarmentLayoutState | null;
  garmentMode: StudioGarmentMode;
  composed: ComposedGarmentResult;
  displayComposed: ComposedGarmentResult;
  primaryDoc: ChartRecord;
  sourcesById: Record<string, ChartRecord>;
  highlightedWarningId: string | null;
  baseYarns: BaseYarnSwatch[];
  weightEstimate: YarnWeightEstimate | null;
  onAddBaseYarn: (swatch: { hex: string; label: string }) => void;
  onRemoveBaseYarn: (id: string) => void;
  onResetBaseYarns: () => void;
  onPatchLayout: (patch: Partial<GarmentLayoutState>) => void;
  onHighlightWarning: (warning: GarmentWarning | null) => void;
  onApplyFix: (fix: GarmentWarningFix) => void;
  onSetPreviewLayout: (next: GarmentLayoutState | null) => void;
  onApplyAiLayout: (next: GarmentLayoutState) => void;
  beanieConstruction?: BeanieConstruction;
  mittenConstruction?: MittenConstruction;
  mittenOptions?: StoredMittenOptions;
  brimColor?: string | null;
  beaniePom?: boolean | null;
  width?: number;
}

function AccordionHeading({
  title,
  open,
  onToggle,
  meta,
  metaTone = 'muted',
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  meta?: string;
  metaTone?: 'muted' | 'warn' | 'ok';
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
                metaTone === 'warn'
                  ? 'text-[#a16207]'
                  : metaTone === 'ok'
                    ? 'text-[#22736c]'
                    : open
                      ? 'text-[#2f6660]'
                      : 'text-[#667085]',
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

function useDebouncedValue<T>(value: T, delayMs = 180): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function GarmentRightRail({
  layout,
  previewLayout,
  garmentMode,
  composed,
  displayComposed,
  primaryDoc,
  sourcesById,
  highlightedWarningId,
  baseYarns,
  weightEstimate,
  onAddBaseYarn,
  onRemoveBaseYarn,
  onResetBaseYarns,
  onPatchLayout,
  onHighlightWarning,
  onApplyFix,
  onSetPreviewLayout,
  onApplyAiLayout,
  beanieConstruction = 'cuffed',
  mittenConstruction = 'fingerless',
  mittenOptions,
  brimColor = null,
  beaniePom = null,
  width = 320,
}: GarmentRightRailProps) {
  const [openPreview, setOpenPreview] = useState(true);
  const [openAiFit, setOpenAiFit] = useState(false);
  const [openChecks, setOpenChecks] = useState(false);
  const [openYarn, setOpenYarn] = useState(false);

  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  // Debounce heavy live PNG knitwear rendering so size/stitch/finger edits stay instant
  const activeLayout = previewLayout ?? layout;
  const debouncedDoc = useDebouncedValue(displayComposed.doc, 180);
  const debouncedRibRows = useDebouncedValue(activeLayout.rib.rows, 180);
  const debouncedCuffRibRows = useDebouncedValue(activeLayout.rib.cuffRows, 180);
  const debouncedNeckRibRows = useDebouncedValue(activeLayout.rib.neckRows, 180);
  const debouncedRibType = useDebouncedValue(activeLayout.rib.type, 180);
  const debouncedBaseYarn = useDebouncedValue(activeLayout.baseYarnHex, 180);
  const debouncedPartColors = useDebouncedValue(activeLayout.partColors, 180);
  const debouncedBrimColor = useDebouncedValue(brimColor, 180);
  const debouncedMittenOptions = useDebouncedValue(mittenOptions, 180);
  const debouncedWidthCm = useDebouncedValue(displayComposed.grid.actualWidthCm, 180);
  const debouncedHeightCm = useDebouncedValue(displayComposed.grid.actualHeightCm, 180);
  const debouncedBorShiftCols = useDebouncedValue(activeLayout.wrapX ? activeLayout.borShiftCols : 0, 180);
  const resolvedMeasurements = useMemo(() => resolveGarmentMeasurements(activeLayout), [activeLayout]);
  const resolvedCardiganButtons = useMemo(
    () => (activeLayout.garment === 'cardigan' ? resolveCardiganButtons(activeLayout) : null),
    [activeLayout],
  );
  const resolvedSleeveSize = useMemo(() => resolveSleeveSize(activeLayout), [activeLayout]);
  const debouncedMeasurements = useDebouncedValue(resolvedMeasurements, 180);
  const debouncedCardiganButtons = useDebouncedValue(resolvedCardiganButtons, 180);
  const debouncedSleeveSize = useDebouncedValue(resolvedSleeveSize, 180);

  const { warnings, grid, maxFloat } = composed;
  const warnCount = warnings.filter((w) => w.severity === 'warn').length;

  const { fullCols, fullWidthCm, halfCols, halfWidthCm } = getTubeDimensions(grid.cols, grid.actualWidthCm);
  const normShift = normalizeBorShift(layout.borShiftCols, fullCols);
  const isBackFocused = layout.wrapX && isBackViewShift(normShift, fullCols);

  const previewMeta = (() => {
    const sleeveTag = (garmentMode === 'sweater' || garmentMode === 'cardigan') && layout.sleeveStyle === 'sleeveless'
      ? ' · Sleeveless'
      : '';
    const base =
      garmentMode === 'sweater'
        ? `Sweater · ${SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.shortLabel ?? 'Drop'}${sleeveTag}`
        : garmentMode === 'cardigan'
          ? `Cardigan · ${CARDIGAN_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.cardigan.construction)?.shortLabel ?? 'Button'}${sleeveTag}`
        : garmentMode === 'beanie'
          ? `Beanie · ${BEANIE_CONSTRUCTION_OPTIONS.find((o) => o.id === beanieConstruction)?.shortLabel ?? 'Cuffed'}`
          : garmentMode === 'mittens'
            ? `Mittens · ${MITTEN_CONSTRUCTION_OPTIONS.find((o) => o.id === mittenConstruction)?.shortLabel ?? 'Open'}`
            : `${fullWidthCm}×${grid.actualHeightCm} cm`;
    return layout.wrapX ? `${base} · Round · ${isBackFocused ? 'Back' : 'Front'}` : base;
  })();

  const checksMeta =
    warnings.length === 0
      ? 'All clear'
      : warnCount > 0
        ? `${warnCount} warn${warnings.length - warnCount > 0 ? ` · ${warnings.length - warnCount} note` : ''}`
        : `${warnings.length} note${warnings.length === 1 ? '' : 's'}`;

  const yarnMeta = weightEstimate ? `~${weightEstimate.totalGrams} g` : 'Add swatch g';
  void baseYarns;
  void onAddBaseYarn;
  void onRemoveBaseYarn;
  void onResetBaseYarns;

  return (
    <aside
      style={{ '--rail-w': `${width}px` } as CSSProperties}
      className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-x-hidden overflow-y-auto border-l border-[#e4e7ec] bg-white lg:[width:var(--rail-w)]"
      aria-label="Live knit preview and checks"
    >
      {/* 1. Live Knit Preview */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openPreview ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Live knit preview"
          open={openPreview}
          onToggle={() =>
            setOpenPreview((v) => {
              savePanelPrefs({ rightPreview: !v });
              return !v;
            })
          }
          meta={previewMeta}
        />
        <SmoothCollapse open={openPreview} lazy>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
            <KnitwearStage
              doc={debouncedDoc}
              garment={garmentMode}
              quality="live"
              baseYarn={debouncedBaseYarn}
              placement="exact"
              construction={garmentMode === 'cardigan' ? activeLayout.cardigan.construction : activeLayout.sweater.construction}
              sleeveStyle={activeLayout.sleeveStyle}
              measurements={debouncedMeasurements}
              cardiganButtons={debouncedCardiganButtons}
              sleeveSize={debouncedSleeveSize}
              wrapX={activeLayout.wrapX}
              beanieConstruction={beanieConstruction}
              mittenConstruction={mittenConstruction}
              mittenOptions={debouncedMittenOptions}
              ribType={debouncedRibType}
              ribRows={debouncedRibRows}
              cuffRibRows={debouncedCuffRibRows}
              neckRibRows={debouncedNeckRibRows}
              brimColor={debouncedBrimColor}
              partColors={debouncedPartColors}
              showPom={beaniePom}
              borShiftCols={debouncedBorShiftCols}
              viewSide={isBackFocused ? 'back' : 'front'}
              widthCm={debouncedWidthCm}
              heightCm={debouncedHeightCm}
              neutralBackdrop={true}
              initialZoom={1}
            />

            <button
              type="button"
              onClick={() => setPreviewModalOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56]"
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#22736c]" />
              Open large preview
            </button>

            {/* Front / Back sync toggle for wrapped garments */}
            {layout.wrapX && (
              <div className="space-y-1.5">
                <div
                  className="grid grid-cols-2 gap-0.5 rounded-lg border border-[#e4e7ec] bg-[#eef0f3] p-0.5"
                  role="group"
                  aria-label="Garment view side"
                >
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ borShiftCols: 0 })}
                    aria-pressed={!isBackFocused}
                    className={cn(
                      'rounded-md px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                      !isBackFocused
                        ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                        : 'text-[#667085] hover:text-[#161e24]',
                    )}
                  >
                    Front view
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ borShiftCols: Math.floor(fullCols / 2) })}
                    aria-pressed={isBackFocused}
                    className={cn(
                      'rounded-md px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                      isBackFocused
                        ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                        : 'text-[#667085] hover:text-[#161e24]',
                    )}
                  >
                    Back view
                  </button>
                </div>
                <p className="text-center text-[10.5px] text-[#667085] tabular-nums">
                  Showing ~{halfWidthCm} cm ({halfCols} st) of {fullWidthCm} cm ({fullCols} st) round
                </p>
              </div>
            )}

          </div>
        </SmoothCollapse>
      </section>

      <GarmentLivePreviewModal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        garmentMode={garmentMode}
        layout={previewLayout ?? layout}
        displayComposed={displayComposed}
        isBackFocused={isBackFocused}
        halfCols={Math.floor(fullCols / 2)}
        beanieConstruction={beanieConstruction}
        mittenConstruction={mittenConstruction}
        mittenOptions={mittenOptions}
        brimColor={brimColor}
        beaniePom={beaniePom}
        onPatchLayout={onPatchLayout}
      />

      {/* 2. AI Fit */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openAiFit ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="AI fit"
          open={openAiFit}
          onToggle={() =>
            setOpenAiFit((v) => {
              savePanelPrefs({ rightAiFit: !v });
              return !v;
            })
          }
          meta={previewLayout ? 'Previewing' : 'Beta'}
          metaTone={previewLayout ? 'ok' : 'muted'}
        />
        <SmoothCollapse open={openAiFit} lazy>
          <GarmentAiFitPanel
            layout={layout}
            composed={composed}
            primaryDoc={primaryDoc}
            sourcesById={sourcesById}
            isPreviewing={Boolean(previewLayout)}
            onSetPreviewLayout={onSetPreviewLayout}
            onApplyLayout={onApplyAiLayout}
          />
        </SmoothCollapse>
      </section>

      {/* 3. Fit & Knit Check */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openChecks ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Fit & knit check"
          open={openChecks}
          onToggle={() =>
            setOpenChecks((v) => {
              savePanelPrefs({ rightChecks: !v });
              return !v;
            })
          }
          meta={checksMeta}
          metaTone={warnings.length === 0 ? 'ok' : warnCount > 0 ? 'warn' : 'muted'}
        />
        <SmoothCollapse open={openChecks}>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
            {/* Quick stats strip */}
            <div className="grid grid-cols-3 gap-2 border-y border-[#e4e7ec] py-2 text-[11px] tabular-nums">
              <div>
                <div className="text-[#667085]">Size</div>
                <div className="font-semibold text-[#161e24]">
                  {grid.actualWidthCm}×{grid.actualHeightCm}
                </div>
              </div>
              <div>
                <div className="text-[#667085]">Max float</div>
                <div className={cn('font-semibold', maxFloat > layout.floatThreshold ? 'text-[#b43d22]' : 'text-[#161e24]')}>
                  {maxFloat} st
                </div>
              </div>
              <div>
                <div className="text-[#667085]">Colors</div>
                <div className="font-semibold text-[#161e24]">{composed.doc.palette.length}</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#e4e7ec] bg-white px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#161e24]">Float warning</div>
                <div className="text-[10px] leading-snug text-[#667085]">
                  Flag colorwork floats longer than this in checks and printed instructions.
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-[#dce1e8] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => onPatchLayout({ floatThreshold: Math.max(3, layout.floatThreshold - 1) })}
                  disabled={layout.floatThreshold <= 3}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[#667085] transition hover:bg-[#f2f4f7] hover:text-[#161e24] disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="Decrease float warning threshold"
                  title="Decrease float warning threshold"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="w-10 text-center text-[11px] font-semibold text-[#161e24] tabular-nums">
                  {layout.floatThreshold} st
                </span>
                <button
                  type="button"
                  onClick={() => onPatchLayout({ floatThreshold: Math.min(15, layout.floatThreshold + 1) })}
                  disabled={layout.floatThreshold >= 15}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[#667085] transition hover:bg-[#f2f4f7] hover:text-[#161e24] disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="Increase float warning threshold"
                  title="Increase float warning threshold"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>

            {warnings.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-[#cbe3df] bg-[#f0f7f6] px-3 py-2 text-xs font-semibold text-[#1b5c56]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Ready to knit
              </div>
            ) : (
              <div className="divide-y divide-[#e4e7ec] rounded-lg border border-[#e4e7ec] bg-white">
                {warnings.map((w) => {
                  const active = highlightedWarningId === w.id;
                  const canHighlight = Boolean(w.rows?.length || w.cells?.length);
                  const isWarn = w.severity === 'warn';
                  return (
                    <div
                      key={w.id}
                      className={cn(
                        'p-3 transition first:rounded-t-lg last:rounded-b-lg',
                        active ? 'bg-[#fef3f0]' : isWarn ? 'bg-[#fffcf2]' : 'bg-white',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onHighlightWarning(active ? null : canHighlight ? w : null)}
                        className={cn('w-full text-left', canHighlight ? 'cursor-pointer' : 'cursor-default')}
                      >
                        <div className="flex items-start gap-2">
                          {isWarn ? (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a16207]" />
                          ) : (
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#22736c]" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold leading-snug text-[#161e24]">{w.title}</div>
                            <p className="mt-1 text-[11px] leading-relaxed text-[#667085]">{w.detail}</p>
                          </div>
                        </div>
                      </button>

                      {w.fixes.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-5">
                          {w.fixes.map((fix) => (
                            <button
                              key={fix.label}
                              type="button"
                              onClick={() => onApplyFix(fix)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[11px] font-semibold text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56] whitespace-nowrap"
                            >
                              <Sparkles className="h-3 w-3 text-[#22736c]" />
                              {fix.label}
                            </button>
                          ))}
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

      {/* 3. Estimated Yarn Weight Breakdown */}
      <section className={cn('border-b border-[#e4e7ec] border-l-[3px] transition-colors duration-200', openYarn ? 'border-l-[#22736c]' : 'border-l-transparent')}>
        <AccordionHeading
          title="Estimated yarn"
          open={openYarn}
          onToggle={() =>
            setOpenYarn((v) => {
              savePanelPrefs({ rightYarn: !v });
              return !v;
            })
          }
          meta={yarnMeta}
        />
        <SmoothCollapse open={openYarn}>
          <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
            {!weightEstimate ? (
              <p className="text-[11px] leading-relaxed text-[#667085]">
                Enter your gauge swatch weight (g) inside <strong className="font-semibold text-[#161e24]">Yarn gauge</strong> to estimate total finished yarn weight and per-color usage.
              </p>
            ) : (
              <>
                <div className="flex items-baseline justify-between gap-2 border-b border-[#e4e7ec] pb-2 tabular-nums">
                  <div>
                    <div className="text-lg font-semibold leading-tight text-[#161e24]">
                      ~{weightEstimate.totalGrams} g
                    </div>
                    <div className="text-[11px] text-[#667085]">{weightEstimate.multiplierNote}</div>
                  </div>
                  <span className="text-[10.5px] text-[#8c95a3] whitespace-nowrap">
                    {weightEstimate.panelGrams} g / panel
                  </span>
                </div>

                <div className="space-y-1.5">
                  {weightEstimate.colors.map((c) => (
                    <div key={c.id} className="flex items-center gap-2 text-[11px] tabular-nums">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-[#161e24]/15"
                        style={{ backgroundColor: c.hex }}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-[#161e24]">{c.name}</span>
                      <span className="text-[#8c95a3]">{c.sharePct}%</span>
                      <span className="w-11 text-right font-semibold text-[#161e24]">~{c.grams} g</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </SmoothCollapse>
      </section>
    </aside>
  );
}
