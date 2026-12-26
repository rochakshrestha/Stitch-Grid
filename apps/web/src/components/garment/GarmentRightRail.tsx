import { AlertTriangle, CheckCircle2, Info, Sparkles } from 'lucide-react';
import type { GarmentLayoutState, GarmentYarnStyle } from '@stitchgrid/core';
import { YARN_STYLE_LABELS, YARN_SWATCHES } from '@/lib/knitTile';
import { KnitwearStage } from '@/components/editor/KnitwearStage';
import type { ComposedGarmentResult, GarmentWarning, GarmentWarningFix } from '@/lib/garmentStudio';
import { cn } from '@/lib/utils';

interface GarmentRightRailProps {
  layout: GarmentLayoutState;
  composed: ComposedGarmentResult;
  highlightedWarningId: string | null;
  onPatchLayout: (patch: Partial<GarmentLayoutState>) => void;
  onHighlightWarning: (warning: GarmentWarning | null) => void;
  onApplyFix: (fix: GarmentWarningFix) => void;
}

export function GarmentRightRail({
  layout,
  composed,
  highlightedWarningId,
  onPatchLayout,
  onHighlightWarning,
  onApplyFix,
}: GarmentRightRailProps) {
  const { warnings, grid, maxFloat } = composed;
  const warnCount = warnings.filter((w) => w.severity === 'warn').length;

  return (
    <aside className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto border-l border-line bg-cream lg:w-[316px]" aria-label="Live knit preview and warnings">
      {/* Live Garment Mockup */}
      <section className="border-b border-line p-4">
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-ink">Live knit preview</h2>
          <span className="text-[11px] text-ink-soft capitalize">{layout.garment}</span>
        </div>

        <KnitwearStage
          doc={composed.doc}
          garment={layout.garment}
          quality="live"
          yarnStyle={layout.yarnStyle}
          baseYarn={layout.baseYarnHex}
          placement="repeat"
          initialZoom={1.15}
        />

        <div className="mt-3 space-y-2.5">
          <div className="flex rounded-lg bg-paper p-0.5" role="group" aria-label="Yarn texture">
            {(['merino', 'chunky', 'mohair'] as GarmentYarnStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => onPatchLayout({ yarnStyle: style })}
                aria-pressed={layout.yarnStyle === style}
                className={cn(
                  'flex-1 rounded-md px-2 py-1 text-[11px] font-semibold transition',
                  layout.yarnStyle === style ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                )}
              >
                {YARN_STYLE_LABELS[style].label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-ink-soft">Base yarn</span>
            <div className="flex items-center gap-1">
              {YARN_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => onPatchLayout({ baseYarnHex: sw.hex })}
                  aria-label={sw.label}
                  title={sw.label}
                  className={cn(
                    'h-5 w-5 rounded-full border transition',
                    layout.baseYarnHex.toLowerCase() === sw.hex.toLowerCase()
                      ? 'scale-110 border-ink ring-2 ring-teal/40'
                      : 'border-ink/20 hover:scale-105',
                  )}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Fit & Knit Practical Warnings (never blocking) */}
      <section className="flex-1 p-4">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-ink">Fit &amp; knit check</h2>
          <span className="text-[11px] text-ink-soft tabular-nums">
            {warnings.length === 0 ? 'All clear' : `${warnCount} warn · ${warnings.length - warnCount} note`}
          </span>
        </div>
        <p className="mb-3 text-[11px] leading-relaxed text-ink-soft">
          Advisory only — a few stitches off won’t block saving. Click any note to highlight it on the grid.
        </p>

        {/* Quick stats strip */}
        <div className="mb-3.5 grid grid-cols-3 gap-2 border-y border-line py-2.5 text-[11px] tabular-nums">
          <div>
            <div className="text-ink-soft">Size</div>
            <div className="font-semibold text-ink">
              {grid.actualWidthCm}×{grid.actualHeightCm}
            </div>
          </div>
          <div>
            <div className="text-ink-soft">Max float</div>
            <div className={cn('font-semibold', maxFloat > layout.floatThreshold ? 'text-coral-dark' : 'text-ink')}>
              {maxFloat} st
            </div>
          </div>
          <div>
            <div className="text-ink-soft">Colors</div>
            <div className="font-semibold text-ink">{composed.doc.palette.length}</div>
          </div>
        </div>

        {warnings.length === 0 ? (
          <div className="rounded-xl border border-teal/25 bg-teal-soft/45 p-3 text-xs text-teal-dark">
            <div className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Looking practical and balanced
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-teal-dark/90">
              No clipping, ribbing mismatch, long floats, or crown overlap detected for your current settings.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {warnings.map((w) => {
              const active = highlightedWarningId === w.id;
              const canHighlight = Boolean(w.rows?.length || w.cells?.length);
              const isWarn = w.severity === 'warn';
              return (
                <div
                  key={w.id}
                  className={cn(
                    'rounded-xl border p-3 transition',
                    active
                      ? 'border-coral bg-coral-soft/50'
                      : isWarn
                        ? 'border-butter bg-butter-soft/45'
                        : 'border-line bg-paper/45',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onHighlightWarning(active ? null : canHighlight ? w : null)}
                    className={cn('w-full text-left', canHighlight ? 'cursor-pointer' : 'cursor-default')}
                  >
                    <div className="flex items-start gap-2">
                      {isWarn ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9a6308]" />
                      ) : (
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-dark" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold leading-snug text-ink">{w.title}</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">{w.detail}</p>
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
                          className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-white px-2 py-1 text-[11px] font-semibold text-ink transition hover:border-teal hover:text-teal-dark"
                        >
                          <Sparkles className="h-3 w-3 text-teal" />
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
      </section>
    </aside>
  );
}
