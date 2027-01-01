import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Download, Ruler, Shirt, Sparkles, X } from 'lucide-react';
import {
  garmentDisplayName,
  isCardiganLayout,
  resolveCardiganButtons,
  resolveGarmentMeasurements,
  resolveSleeveSize,
  type ChartRecord,
  type GarmentLayoutState,
} from '@stitchgrid/core';
import { AnimatedDialog } from '@/components/AnimatedDialog';
import { KnitwearStage } from '@/components/editor/KnitwearStage';

const Knit3DPreview = lazy(() => import('@/components/three/Knit3DPreview'));
import { SWEATER_CONSTRUCTION_OPTIONS, type ComposedGarmentResult } from '@/lib/garmentStudio';
import {
  BEANIE_CONSTRUCTION_OPTIONS,
  MITTEN_CONSTRUCTION_OPTIONS,
  type BeanieConstruction,
  type MittenConstruction,
  type StoredMittenOptions,
  type StudioGarmentMode,
} from '@/lib/garmentPrefs';
import { cn } from '@/lib/utils';

interface GarmentLivePreviewModalProps {
  open: boolean;
  onClose: () => void;
  garmentMode: StudioGarmentMode;
  layout: GarmentLayoutState;
  displayComposed: ComposedGarmentResult;
  isBackFocused: boolean;
  halfCols: number;
  beanieConstruction?: BeanieConstruction;
  mittenConstruction?: MittenConstruction;
  mittenOptions?: StoredMittenOptions;
  brimColor?: string | null;
  beaniePom?: boolean | null;
  onPatchLayout: (patch: Partial<GarmentLayoutState>) => void;
}

/** Large high-resolution modal for inspecting live knit stitches, colorwork edges, and trims up close. */
export function GarmentLivePreviewModal({
  open,
  onClose,
  garmentMode,
  layout,
  displayComposed,
  isBackFocused,
  halfCols,
  beanieConstruction = 'cuffed',
  mittenConstruction = 'fingerless',
  mittenOptions,
  brimColor = null,
  beaniePom = null,
  onPatchLayout,
}: GarmentLivePreviewModalProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [stageZoom, setStageZoom] = useState(1);
  const [stageKey, setStageKey] = useState(0);
  const [showMeasurements, setShowMeasurements] = useState(false);
  const [view3D, setView3D] = useState(false);

  useEffect(() => {
    if (open) {
      setStageZoom(1);
      setStageKey((k) => k + 1);
      setShowMeasurements(false);
      setView3D(false);
    }
  }, [open]);

  const doc: ChartRecord = displayComposed.doc;
  const measurements = resolveGarmentMeasurements(layout);
  const cardiganButtons = isCardiganLayout(layout) ? resolveCardiganButtons(layout) : null;
  const sleeveSize = resolveSleeveSize(layout);
  const sleeveTag = garmentMode === 'sweater' && layout.sleeveStyle === 'sleeveless' ? ' · Sleeveless' : '';
  const garmentLabel =
    garmentMode === 'sweater'
      ? `${garmentDisplayName(layout)} · ${SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.shortLabel ?? 'Drop'}${layout.sweater.neckline === 'v-neck' ? ' · V-neck' : ''}${sleeveTag}`
      : garmentMode === 'beanie'
        ? `Beanie · ${BEANIE_CONSTRUCTION_OPTIONS.find((o) => o.id === beanieConstruction)?.shortLabel ?? 'Cuffed'}`
        : garmentMode === 'mittens'
          ? `Mittens · ${MITTEN_CONSTRUCTION_OPTIONS.find((o) => o.id === mittenConstruction)?.shortLabel ?? 'Open'}`
          : `Free size · ${displayComposed.grid.actualWidthCm}×${displayComposed.grid.actualHeightCm} cm`;
  const measurementWidthLabel =
    layout.wrapX ? 'Circumference' : garmentMode === 'mittens' ? 'Hand circumference' : 'Width';
  const measurementHeightLabel =
    garmentMode === 'beanie' ? 'Hat height' : garmentMode === 'mittens' ? 'Mitten length' : garmentMode === 'free' ? 'Height' : 'Body length';

  const applyPresetZoom = (z: number) => {
    setStageZoom(z);
    setStageKey((k) => k + 1);
  };

  function downloadSvg() {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'garment';
    a.download = `${slug}-${garmentDisplayName(layout).toLowerCase().replace(/\s+/g, '-')}-live-preview.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <AnimatedDialog
      open={open}
      onClose={onClose}
      containerClassName="p-3 sm:p-5"
      backdropClassName="bg-[#161e24]/55 backdrop-blur-[2px]"
      panelClassName="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#e4e7ec] bg-white shadow-[0_28px_80px_rgba(16,24,40,0.28)]"
      aria-label="Expanded live knit preview"
    >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e7ec] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#22736c]">
              <Shirt className="h-3.5 w-3.5" />
              Live knit preview
            </div>
            <h2 className="mt-0.5 truncate text-[16px] font-semibold tracking-[-0.01em] text-[#161e24]">
              {doc.title || 'Untitled garment'} <span className="font-normal text-[#667085]">· {garmentLabel}</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setView3D((v) => !v)}
              aria-pressed={view3D}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition whitespace-nowrap',
                view3D
                  ? 'border-[#22736c] bg-[#e6f2f0] text-[#143733]'
                  : 'border-[#dce1e8] bg-white text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
              )}
              title="Orbit the garment as a real 3D WebGL knit"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {view3D ? 'Knit view' : '3D view'}
            </button>
            <button
              type="button"
              onClick={() => setShowMeasurements((v) => !v)}
              aria-pressed={showMeasurements}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition whitespace-nowrap',
                showMeasurements
                  ? 'border-[#22736c] bg-[#e6f2f0] text-[#143733]'
                  : 'border-[#dce1e8] bg-white text-[#475467] hover:border-[#b8c0cc] hover:text-[#161e24]',
              )}
              title="Show finished garment measurements on the preview"
            >
              <Ruler className="h-3.5 w-3.5" />
              {showMeasurements ? 'Hide size guide' : 'Show size guide'}
            </button>

            {/* Quick zoom presets */}
            <div
              className="flex items-center gap-0.5 rounded-lg border border-[#e4e7ec] bg-[#eef0f3] p-0.5"
              role="group"
              aria-label="Zoom presets"
            >
              {[1, 2, 3.5].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => applyPresetZoom(z)}
                  className={cn(
                    'rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums transition whitespace-nowrap',
                    Math.abs(stageZoom - z) < 0.05
                      ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                      : 'text-[#667085] hover:text-[#161e24]',
                  )}
                >
                  {z === 1 ? 'Fit' : `${z}×`}
                </button>
              ))}
            </div>

            {layout.wrapX && (
              <div
                className="flex items-center gap-0.5 rounded-lg border border-[#e4e7ec] bg-[#eef0f3] p-0.5"
                role="group"
                aria-label="Garment view side"
              >
                <button
                  type="button"
                  onClick={() => onPatchLayout({ borShiftCols: 0 })}
                  aria-pressed={!isBackFocused}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                    !isBackFocused
                      ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                      : 'text-[#667085] hover:text-[#161e24]',
                  )}
                >
                  Front
                </button>
                <button
                  type="button"
                  onClick={() => onPatchLayout({ borShiftCols: halfCols })}
                  aria-pressed={isBackFocused}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                    isBackFocused
                      ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                      : 'text-[#667085] hover:text-[#161e24]',
                  )}
                >
                  Back
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#667085] transition hover:bg-[#eef0f3] hover:text-[#161e24]"
              aria-label="Close live knit preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* High-res zoomable stage */}
        <div className="thin-scroll flex-1 overflow-y-auto bg-[#eef0f3] p-3 sm:p-5">
          <div className="relative mx-auto w-full max-w-[920px]">
            {view3D ? (
              <Suspense
                fallback={
                  <div className="mx-auto flex h-[540px] max-w-[640px] items-center justify-center rounded-2xl border border-[#e4e7ec] bg-white/75 text-xs font-medium text-[#667085]">
                    Loading 3D knit preview…
                  </div>
                }
              >
                <Knit3DPreview
                  cells={doc.cells}
                  palette={doc.palette}
                  baseColorHex={layout.baseYarnHex}
                  shape={garmentMode === 'beanie' ? 'beanie' : garmentMode === 'mittens' ? 'mittens' : 'garment'}
                  frontStyle={layout.sweater.frontStyle}
                  neckline={layout.sweater.neckline}
                  sleeveStyle={layout.sleeveStyle}
                  buttonCount={cardiganButtons ?? undefined}
                  showPom={Boolean(beaniePom)}
                  brimColorHex={brimColor}
                  ribColorHex={layout.partColors?.rib ?? null}
                  className="mx-auto h-[540px] max-w-[640px]"
                  label={`${garmentLabel} — interactive 3D preview`}
                  autoRotate
                />
              </Suspense>
            ) : (
            <KnitwearStage
              key={stageKey}
              svgRef={svgRef}
              doc={doc}
              garment={garmentMode}
              quality="modal"
              baseYarn={layout.baseYarnHex}
              placement="exact"
              construction={layout.sweater.construction}
              frontStyle={layout.sweater.frontStyle}
              hemFinish={layout.sweater.hemFinish}
              cuffFinish={layout.sweater.cuffFinish}
              sleeveStyle={layout.sleeveStyle}
              measurements={measurements}
              cardiganButtons={cardiganButtons}
              sleeveSize={sleeveSize}
              wrapX={layout.wrapX}
              beanieConstruction={beanieConstruction}
              mittenConstruction={mittenConstruction}
              mittenOptions={mittenOptions}
              ribType={layout.rib.type}
              ribRows={layout.rib.rows}
              cuffRibRows={layout.rib.cuffRows}
              neckRibRows={layout.rib.neckRows}
              brimColor={brimColor}
              partColors={layout.partColors}
              showPom={beaniePom}
              borShiftCols={layout.wrapX ? layout.borShiftCols : 0}
              viewSide={isBackFocused ? 'back' : 'front'}
              widthCm={displayComposed.grid.actualWidthCm}
              heightCm={displayComposed.grid.actualHeightCm}
              neutralBackdrop={true}
              initialZoom={stageZoom}
            />
            )}
            {showMeasurements && !view3D && (
              <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
                {/* Width / circumference measurement arrow */}
                <div className="absolute top-3 left-[8%] right-[8%] flex items-center">
                  <span className="h-0 w-0 shrink-0 border-y-[4px] border-l-[7px] border-y-transparent border-l-[#22736c]" />
                  <span className="h-[2px] flex-1 bg-[#22736c]" />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#22736c]/30 bg-white/95 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#143733] shadow-sm whitespace-nowrap">
                    {measurementWidthLabel} · {displayComposed.grid.actualWidthCm} cm
                  </span>
                  <span className="h-0 w-0 shrink-0 border-y-[4px] border-r-[7px] border-y-transparent border-r-[#22736c]" />
                </div>
                {/* Height / length measurement arrow */}
                <div className="absolute top-[9%] right-3 bottom-[9%] flex flex-col items-center">
                  <span className="h-0 w-0 shrink-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-[#22736c]" />
                  <span className="w-[2px] flex-1 bg-[#22736c]" />
                  <span className="h-0 w-0 shrink-0 border-x-[4px] border-t-[7px] border-x-transparent border-t-[#22736c]" />
                  <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 rounded-full border border-[#22736c]/30 bg-white/95 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#143733] shadow-sm whitespace-nowrap">
                    {measurementHeightLabel} · {displayComposed.grid.actualHeightCm} cm
                  </span>
                </div>
              </div>
            )}
          </div>
          <p className="mx-auto mt-2.5 max-w-[820px] text-center text-[11.5px] text-[#667085]">
            High-resolution render (3.2× texture density). Double-click anywhere to zoom toward individual spun fibers, or switch to 3D view and drag to orbit the knit.
          </p>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e4e7ec] bg-[#fafbfc] px-5 py-3">
          <span className="text-[11px] text-[#667085] tabular-nums">
            {layout.wrapX
              ? `In the round · ~${Math.round((displayComposed.grid.actualWidthCm / 2) * 10) / 10} cm (${Math.round(displayComposed.grid.cols / 2)} st) visible side of ${displayComposed.grid.actualWidthCm} cm (${displayComposed.grid.cols} st) full round.`
              : 'Edit colors in the left panel.'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={downloadSvg}
              disabled={view3D}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white px-3 py-1.5 text-xs font-semibold text-[#161e24] transition hover:border-[#b8c0cc] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Download SVG
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#22736c] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1b5c56]"
            >
              Done
            </button>
          </div>
        </div>
    </AnimatedDialog>
  );
}
