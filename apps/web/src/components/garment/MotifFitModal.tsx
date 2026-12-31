import { useEffect } from 'react';
import { AlertTriangle, Expand, Layers, Minimize2, X } from 'lucide-react';
import type { ChartRecord, GarmentLayoutState } from '@stitchgrid/core';
import {
  computeExpandedGridForMotif,
  computeScaledToFit,
  type ResolvedGarmentGrid,
} from '@/lib/garmentStudio';
import type { StudioGarmentMode } from '@/lib/garmentPrefs';

interface MotifFitModalProps {
  chart: ChartRecord | null;
  layout: GarmentLayoutState;
  garmentMode: StudioGarmentMode;
  grid: ResolvedGarmentGrid;
  onCancel: () => void;
  onPlaceFullSize: (chart: ChartRecord) => void;
  onExpandGridAndPlace: (chart: ChartRecord, cols: number, rows: number) => void;
  onScaleAndPlace: (chart: ChartRecord, widthStitches: number, heightRounds: number) => void;
}

function garmentDisplayName(mode: StudioGarmentMode): string {
  if (mode === 'beanie') return 'Beanie';
  if (mode === 'sweater') return 'Sweater';
  if (mode === 'cardigan') return 'Cardigan';
  if (mode === 'mittens') return 'Mittens';
  return 'Free size';
}

/**
 * Explicit decision dialog when a motif exceeds the current garment studio grid.
 * Never silently shrinks or crops the user's motif.
 */
export function MotifFitModal({
  chart,
  layout,
  garmentMode,
  grid,
  onCancel,
  onPlaceFullSize,
  onExpandGridAndPlace,
  onScaleAndPlace,
}: MotifFitModalProps) {
  useEffect(() => {
    if (!chart) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chart, onCancel]);

  if (!chart) return null;

  const usableRows = Math.max(1, grid.rows - Math.max(0, layout.rib.rows));
  const excessW = Math.max(0, chart.width - grid.cols);
  const excessH = Math.max(0, chart.height - usableRows);
  const isPresetGarment = garmentMode !== 'free';
  const garmentLabel = garmentDisplayName(garmentMode);
  const rowWord = garmentMode === 'beanie' || garmentMode === 'mittens' ? 'rnds' : 'rows';

  const expanded = computeExpandedGridForMotif(layout, grid, chart.width, chart.height);
  const scaled = computeScaledToFit(chart.width, chart.height, grid.cols, usableRows, grid.cellAspect);

  const excessParts: string[] = [];
  if (excessW > 0) excessParts.push(`${excessW} st wider`);
  if (excessH > 0) excessParts.push(`${excessH} ${rowWord} taller`);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-[#161e24]/50 backdrop-blur-[2px]"
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Motif is larger than garment size"
        className="animate-pop relative flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#e4e7ec] bg-white shadow-[0_24px_64px_rgba(16,24,40,0.24)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#e4e7ec] px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fff4e5] text-[#b45309]">
              <AlertTriangle className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#161e24]">
                Motif doesn’t fit this {garmentLabel.toLowerCase()}
              </h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-[#667085]">
                <strong className="font-semibold text-[#161e24]">“{chart.title}”</strong> is{' '}
                <span className="font-semibold text-[#b43d22]">{excessParts.join(' and ')}</span> than your current grid. Your motif has not been changed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#667085] transition hover:bg-[#eef0f3] hover:text-[#161e24]"
            aria-label="Cancel adding motif"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Size comparison strip */}
        <div className="grid grid-cols-2 gap-2.5 border-b border-[#e4e7ec] bg-[#fafbfc] px-5 py-3 text-[11.5px] tabular-nums">
          <div className="rounded-lg border border-[#e4e7ec] bg-white px-3 py-2">
            <div className="text-[10.5px] font-medium text-[#667085]">Motif (original 1:1)</div>
            <div className="mt-0.5 font-semibold text-[#161e24]">
              {chart.width} st × {chart.height} {rowWord}
            </div>
          </div>
          <div className="rounded-lg border border-[#e4e7ec] bg-white px-3 py-2">
            <div className="text-[10.5px] font-medium text-[#667085]">
              {garmentLabel} ({grid.actualWidthCm}×{grid.actualHeightCm} cm)
            </div>
            <div className="mt-0.5 font-semibold text-[#161e24]">
              {grid.cols} st × {usableRows} usable {rowWord}
            </div>
            {layout.rib.rows > 0 && (
              <div className="text-[10px] text-[#8c95a3]">
                {grid.rows} total incl. {layout.rib.rows} {rowWord} rib
              </div>
            )}
          </div>
        </div>

        {/* Choices */}
        <div className="space-y-2.5 px-5 py-4">
          <p className="text-[11.5px] font-medium text-[#475467]">
            {isPresetGarment
              ? `Because ${garmentLabel} uses a set garment size, choose how you’d like to proceed:`
              : 'Choose how you’d like to proceed:'}
          </p>

          {/* Option 1: Place at full 1:1 size with translucent excess */}
          <button
            type="button"
            onClick={() => onPlaceFullSize(chart)}
            className="flex w-full items-start gap-3 rounded-xl border border-[#dce1e8] bg-white px-3.5 py-3 text-left transition hover:border-[#22736c] hover:bg-[#f6fbfa]"
          >
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-[#22736c]" />
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold text-[#161e24]">
                Keep full motif size &amp; show excess
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#667085]">
                Places “{chart.title}” at {chart.width}×{chart.height} untouched. Any excess stitches appear lightly transparent outside the garment boundary.
              </p>
            </div>
          </button>

          {/* Option 2: Expand grid */}
          <button
            type="button"
            onClick={() => onExpandGridAndPlace(chart, expanded.cols, expanded.rows)}
            className="flex w-full items-start gap-3 rounded-xl border border-[#dce1e8] bg-white px-3.5 py-3 text-left transition hover:border-[#22736c] hover:bg-[#f6fbfa]"
          >
            <Expand className="mt-0.5 h-4 w-4 shrink-0 text-[#22736c]" />
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold text-[#161e24]">
                Expand {garmentLabel.toLowerCase()} grid to fit ({expanded.cols}×{expanded.rows})
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#667085]">
                {isPresetGarment
                  ? `Overrides the preset ${garmentLabel.toLowerCase()} size to ~${expanded.widthCm}×${expanded.heightCm} cm so the full motif fits.`
                  : `Grows your free-size grid to ~${expanded.widthCm}×${expanded.heightCm} cm so the full motif fits.`}
                {expanded.capped && ' (Capped at 200 st/rows maximum.)'}
              </p>
            </div>
          </button>

          {/* Option 3: Explicitly scale motif down */}
          <button
            type="button"
            onClick={() => onScaleAndPlace(chart, scaled.widthStitches, scaled.heightRounds)}
            className="flex w-full items-start gap-3 rounded-xl border border-[#dce1e8] bg-white px-3.5 py-3 text-left transition hover:border-[#b45309]/50 hover:bg-[#fffcf5]"
          >
            <Minimize2 className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]" />
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold text-[#161e24]">
                Scale motif down to fit ({scaled.widthStitches}×{scaled.heightRounds})
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#667085]">
                Keeps the current {garmentLabel.toLowerCase()} size ({grid.cols}×{grid.rows}) and rescales this placement while preserving aspect ratio. Your saved chart is never modified.
              </p>
            </div>
          </button>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#e4e7ec] bg-[#fafbfc] px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#dce1e8] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#475467] transition hover:border-[#b8c0cc] hover:text-[#161e24]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
