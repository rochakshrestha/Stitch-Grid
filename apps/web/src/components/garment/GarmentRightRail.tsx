import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { GarmentLayoutState } from '@stitchgrid/core';
import { KnitwearStage } from '@/components/editor/KnitwearStage';
import {
  SWEATER_CONSTRUCTION_OPTIONS,
  type ComposedGarmentResult,
  type GarmentWarning,
  type GarmentWarningFix,
} from '@/lib/garmentStudio';
import {
  DEFAULT_BASE_YARNS,
  type BaseYarnSwatch,
  type StudioGarmentMode,
  type YarnWeightEstimate,
} from '@/lib/garmentPrefs';
import { cn } from '@/lib/utils';

interface GarmentRightRailProps {
  layout: GarmentLayoutState;
  garmentMode: StudioGarmentMode;
  composed: ComposedGarmentResult;
  highlightedWarningId: string | null;
  baseYarns: BaseYarnSwatch[];
  weightEstimate: YarnWeightEstimate | null;
  onAddBaseYarn: (swatch: { hex: string; label: string }) => void;
  onRemoveBaseYarn: (id: string) => void;
  onResetBaseYarns: () => void;
  onPatchLayout: (patch: Partial<GarmentLayoutState>) => void;
  onHighlightWarning: (warning: GarmentWarning | null) => void;
  onApplyFix: (fix: GarmentWarningFix) => void;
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
        'flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition',
        open ? 'bg-[#fafbfc]' : 'bg-white hover:bg-[#f6f7f9]',
      )}
      aria-expanded={open}
    >
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#161e24] whitespace-nowrap">{title}</span>
        {meta && (
          <span
            className={cn(
              'truncate text-[11px] font-medium tabular-nums',
              metaTone === 'warn'
                ? 'text-[#a16207]'
                : metaTone === 'ok'
                  ? 'text-[#22736c]'
                  : 'text-[#667085]',
            )}
          >
            {meta}
          </span>
        )}
      </span>
      {open ? (
        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
      ) : (
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8c95a3]" />
      )}
    </button>
  );
}

function isSameYarnList(a: BaseYarnSwatch[], b: BaseYarnSwatch[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, i) => item.hex.toLowerCase() === b[i]?.hex.toLowerCase() && item.label === b[i]?.label);
}

export function GarmentRightRail({
  layout,
  garmentMode,
  composed,
  highlightedWarningId,
  baseYarns,
  weightEstimate,
  onAddBaseYarn,
  onRemoveBaseYarn,
  onResetBaseYarns,
  onPatchLayout,
  onHighlightWarning,
  onApplyFix,
}: GarmentRightRailProps) {
  // All accordions closed by default
  const [openPreview, setOpenPreview] = useState(false);
  const [openChecks, setOpenChecks] = useState(false);
  const [openYarn, setOpenYarn] = useState(false);

  const [addingYarn, setAddingYarn] = useState(false);
  const [newYarnHex, setNewYarnHex] = useState('#5a7d7c');
  const [newYarnLabel, setNewYarnLabel] = useState('');

  const { warnings, grid, maxFloat } = composed;
  const warnCount = warnings.filter((w) => w.severity === 'warn').length;

  const halfCols = Math.max(1, Math.floor(grid.cols / 2));
  const normShift = ((layout.borShiftCols % grid.cols) + grid.cols) % grid.cols;
  const isBackFocused = layout.wrapX && normShift >= Math.floor(grid.cols * 0.25) && normShift < Math.ceil(grid.cols * 0.75);

  const previewMeta = (() => {
    const base =
      garmentMode === 'sweater'
        ? `Sweater · ${SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.shortLabel ?? 'Drop'}`
        : garmentMode === 'beanie'
          ? 'Beanie'
          : garmentMode === 'mittens'
            ? 'Mittens'
            : `${grid.actualWidthCm}×${grid.actualHeightCm} cm`;
    return layout.wrapX ? `${base} · ${isBackFocused ? 'Back' : 'Front'}` : base;
  })();

  const checksMeta =
    warnings.length === 0
      ? 'All clear'
      : warnCount > 0
        ? `${warnCount} warn${warnings.length - warnCount > 0 ? ` · ${warnings.length - warnCount} note` : ''}`
        : `${warnings.length} note${warnings.length === 1 ? '' : 's'}`;

  const yarnMeta = weightEstimate ? `~${weightEstimate.totalGrams} g` : 'Add swatch g';
  const showResetYarns = !isSameYarnList(baseYarns, DEFAULT_BASE_YARNS);

  const handleCommitNewYarn = () => {
    const label = newYarnLabel.trim().slice(0, 32) || newYarnHex.toUpperCase();
    onAddBaseYarn({ hex: newYarnHex.toLowerCase(), label });
    onPatchLayout({ baseYarnHex: newYarnHex.toLowerCase() });
    setNewYarnLabel('');
    setAddingYarn(false);
  };

  return (
    <aside
      className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto border-l border-[#e4e7ec] bg-white lg:w-[320px]"
      aria-label="Live knit preview and checks"
    >
      {/* 1. Live Knit Preview */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Live knit preview"
          open={openPreview}
          onToggle={() => setOpenPreview((v) => !v)}
          meta={previewMeta}
        />
        {openPreview && (
          <div className="space-y-3 bg-[#fafbfc] px-4 pb-4 pt-1">
            <KnitwearStage
              doc={composed.doc}
              garment={garmentMode}
              quality="live"
              baseYarn={layout.baseYarnHex}
              placement="exact"
              construction={layout.sweater.construction}
              ribType={layout.rib.type}
              ribRows={layout.rib.rows}
              viewSide={isBackFocused ? 'back' : 'front'}
              widthCm={grid.actualWidthCm}
              heightCm={grid.actualHeightCm}
              neutralBackdrop={true}
              initialZoom={1}
            />

            {/* Front / Back sync toggle for wrapped garments */}
            {layout.wrapX && (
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
                  onClick={() => onPatchLayout({ borShiftCols: halfCols })}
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
            )}

            {/* Add / Remove Base Yarn Swatches */}
            <div className="space-y-2 border-t border-[#e4e7ec] pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#667085]">Base yarn</span>
                <div className="flex items-center gap-2">
                  {showResetYarns && (
                    <button
                      type="button"
                      onClick={onResetBaseYarns}
                      className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#8c95a3] hover:text-[#161e24] whitespace-nowrap"
                      title="Restore default base yarn swatches"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAddingYarn((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#22736c] hover:underline whitespace-nowrap"
                  >
                    {addingYarn ? (
                      <>
                        <X className="h-3 w-3" /> Cancel
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" /> Add
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {baseYarns.map((sw) => {
                  const active = layout.baseYarnHex.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <div key={sw.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => onPatchLayout({ baseYarnHex: sw.hex })}
                        aria-label={sw.label}
                        title={`${sw.label} (${sw.hex.toUpperCase()})`}
                        className={cn(
                          'h-6 w-6 rounded-full border transition',
                          active
                            ? 'scale-110 border-[#161e24] ring-2 ring-[#22736c]/35'
                            : 'border-[#161e24]/20 hover:scale-105',
                        )}
                        style={{ backgroundColor: sw.hex }}
                      />
                      {baseYarns.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveBaseYarn(sw.id);
                          }}
                          aria-label={`Remove ${sw.label}`}
                          title={`Remove ${sw.label}`}
                          className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-white bg-[#161e24] text-white opacity-0 shadow-sm transition group-hover:opacity-100 focus:opacity-100"
                        >
                          <X className="h-2 w-2" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {addingYarn && (
                <div className="flex items-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white p-2">
                  <input
                    type="color"
                    value={newYarnHex}
                    onChange={(e) => setNewYarnHex(e.target.value)}
                    className="h-7 w-7 shrink-0 cursor-pointer rounded border border-[#dce1e8] bg-transparent p-0"
                    aria-label="Pick base yarn color"
                  />
                  <input
                    type="text"
                    value={newYarnLabel}
                    onChange={(e) => setNewYarnLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCommitNewYarn();
                      if (e.key === 'Escape') setAddingYarn(false);
                    }}
                    placeholder="Yarn name (optional)"
                    maxLength={32}
                    className="min-w-0 flex-1 rounded-md border border-[#dce1e8] bg-[#f6f7f9] px-2 py-1 text-[11px] font-medium text-[#161e24] outline-none focus:border-[#22736c] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleCommitNewYarn}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#22736c] px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-[#1b5c56] whitespace-nowrap"
                  >
                    <Check className="h-3 w-3" /> Add
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Fit & Knit Check */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Fit & knit check"
          open={openChecks}
          onToggle={() => setOpenChecks((v) => !v)}
          meta={checksMeta}
          metaTone={warnings.length === 0 ? 'ok' : warnCount > 0 ? 'warn' : 'muted'}
        />
        {openChecks && (
          <div className="space-y-3 bg-[#fafbfc] px-4 pb-4 pt-1">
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
        )}
      </section>

      {/* 3. Estimated Yarn Weight Breakdown */}
      <section className="border-b border-[#e4e7ec]">
        <AccordionHeading
          title="Estimated yarn"
          open={openYarn}
          onToggle={() => setOpenYarn((v) => !v)}
          meta={yarnMeta}
        />
        {openYarn && (
          <div className="space-y-3 bg-[#fafbfc] px-4 pb-4 pt-1">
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
        )}
      </section>
    </aside>
  );
}
