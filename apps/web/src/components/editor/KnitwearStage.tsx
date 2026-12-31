import { useCallback, useEffect, useRef, useState } from 'react';
import { useGesture } from '@use-gesture/react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { ChartRecord, GarmentPartColors, GarmentSleeveStyle, ResolvedCardiganButtons, ResolvedGarmentMeasurements, RibType, SweaterConstruction, SweaterEdgeFinish, SweaterFrontStyle } from '@stitchgrid/core';
import { KnitwearSvg, type Garment } from './KnitwearSvg';
import type { KnitPlacement, YarnStyle } from '@/lib/knitTile';
import type { BeanieConstruction, MittenConstruction, StoredMittenOptions } from '@/lib/garmentPrefs';
import { cn } from '@/lib/utils';

const VB_W = 640;
const VB_H = 560;
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

function defaultFocus(garment: Garment): { x: number; y: number } {
  if (garment === 'sweater') return { x: 320, y: 278 };
  if (garment === 'mittens') return { x: 320, y: 288 };
  if (garment === 'free') return { x: 320, y: 276 };
  return { x: 320, y: 292 };
}

interface KnitwearStageProps {
  doc: ChartRecord;
  garment: Garment;
  quality?: 'live' | 'modal';
  yarnStyle?: YarnStyle;
  baseYarn?: string;
  placement?: KnitPlacement;
  construction?: SweaterConstruction;
  frontStyle?: SweaterFrontStyle;
  hemFinish?: SweaterEdgeFinish;
  cuffFinish?: SweaterEdgeFinish;
  sleeveStyle?: GarmentSleeveStyle;
  measurements?: ResolvedGarmentMeasurements;
  cardiganButtons?: ResolvedCardiganButtons | null;
  sleeveSize?: { lengthCm: number; widthCm: number };
  wrapX?: boolean;
  beanieConstruction?: BeanieConstruction;
  mittenConstruction?: MittenConstruction;
  mittenOptions?: StoredMittenOptions;
  ribType?: RibType;
  ribRows?: number;
  cuffRibRows?: number;
  neckRibRows?: number;
  brimColor?: string | null;
  partColors?: GarmentPartColors;
  showPom?: boolean | null;
  borShiftCols?: number;
  viewSide?: 'front' | 'back';
  widthCm?: number;
  heightCm?: number;
  neutralBackdrop?: boolean;
  initialZoom?: number;
  className?: string;
  svgRef?: React.Ref<SVGSVGElement>;
  showControls?: boolean;
}

/**
 * Zoomable / pannable knitwear preview stage.
 * Zoom buttons, double-click to zoom toward the cursor, drag to pan while zoomed.
 */
export function KnitwearStage({
  doc,
  garment,
  quality = 'live',
  yarnStyle,
  baseYarn,
  placement,
  construction,
  frontStyle,
  hemFinish,
  cuffFinish,
  sleeveStyle,
  measurements,
  cardiganButtons,
  sleeveSize,
  wrapX,
  beanieConstruction,
  mittenConstruction,
  mittenOptions,
  ribType,
  ribRows,
  cuffRibRows,
  neckRibRows,
  brimColor,
  partColors,
  showPom,
  borShiftCols,
  viewSide,
  widthCm,
  heightCm,
  neutralBackdrop = true,
  initialZoom = 1,
  className,
  svgRef,
  showControls = true,
}: KnitwearStageProps) {
  const [zoom, setZoom] = useState(() => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, initialZoom)));
  const [focus, setFocus] = useState(() => defaultFocus(garment));
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ px: number; py: number; fx: number; fy: number } | null>(null);

  const clampFocus = useCallback((f: { x: number; y: number }, z: number) => {
    const vw = VB_W / z;
    const vh = VB_H / z;
    return {
      x: Math.min(VB_W - vw / 2, Math.max(vw / 2, f.x)),
      y: Math.min(VB_H - vh / 2, Math.max(vh / 2, f.y)),
    };
  }, []);

  useEffect(() => {
    setFocus(defaultFocus(garment));
  }, [garment]);

  const applyZoom = useCallback(
    (next: number, anchor?: { x: number; y: number }) => {
      const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      const a = anchor ?? { x: VB_W / 2, y: VB_H / 2 };
      setFocus(
        clampFocus(
          {
            x: a.x + (focus.x - a.x) * (zoom / nz),
            y: a.y + (focus.y - a.y) * (zoom / nz),
          },
          nz,
        ),
      );
      setZoom(nz);
    },
    [clampFocus, focus, zoom],
  );

  const reset = useCallback(() => {
    setZoom(1);
    setFocus(defaultFocus(garment));
  }, [garment]);

  const vw = VB_W / zoom;
  const vh = VB_H / zoom;
  const viewBox = `${focus.x - vw / 2} ${focus.y - vh / 2} ${vw} ${vh}`;

  const clientToViewBox = (clientX: number, clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: focus.x, y: focus.y };
    return {
      x: focus.x - vw / 2 + ((clientX - rect.left) / Math.max(1, rect.width)) * vw,
      y: focus.y - vh / 2 + ((clientY - rect.top) / Math.max(1, rect.height)) * vh,
    };
  };

  // Trackpad pinch / ctrl-wheel and two-finger touch pinch share one @use-gesture pipeline,
  // anchored at the pointer so the stitch under the fingers stays put.
  useGesture(
    {
      onPinch: ({ offset: [scale], origin, event }) => {
        event?.preventDefault?.();
        const anchor = clientToViewBox(origin[0], origin[1]);
        applyZoom(scale, anchor);
      },
    },
    {
      target: wrapRef,
      eventOptions: { passive: false },
      pinch: {
        from: () => [zoom, 0],
        scaleBounds: { min: MIN_ZOOM, max: MAX_ZOOM },
        modifierKey: ['ctrlKey', 'metaKey'],
        pinchOnWheel: true,
      },
    },
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = { px: e.clientX, py: e.clientY, fx: focus.x, fy: focus.y };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = ((e.clientX - d.px) / Math.max(1, rect.width)) * vw;
    const dy = ((e.clientY - d.py) / Math.max(1, rect.height)) * vh;
    setFocus(clampFocus({ x: d.fx - dx, y: d.fy - dy }, zoom));
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (zoom >= MAX_ZOOM - 0.01) {
      reset();
      return;
    }
    const pt = clientToViewBox(e.clientX, e.clientY);
    applyZoom(zoom * 1.7, pt);
  };

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border',
        neutralBackdrop ? 'border-[#e4e7ec] bg-[#eef0f3]' : 'border-line bg-[#efe6d6] shadow-soft',
      )}
    >
      <div
        ref={wrapRef}
        className={cn('relative select-none', zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in')}
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={onDoubleClick}
        title={zoom > 1 ? 'Drag to pan · double-click to zoom' : 'Double-click or use + to zoom in'}
      >
        <KnitwearSvg
          svgRef={svgRef}
          doc={doc}
          garment={garment}
          quality={quality}
          yarnStyle={yarnStyle}
          baseYarn={baseYarn}
          placement={placement}
          construction={construction}
          frontStyle={frontStyle}
          hemFinish={hemFinish}
          cuffFinish={cuffFinish}
          sleeveStyle={sleeveStyle}
          measurements={measurements}
          cardiganButtons={cardiganButtons}
          sleeveSize={sleeveSize}
          wrapX={wrapX}
          beanieConstruction={beanieConstruction}
          mittenConstruction={mittenConstruction}
          mittenOptions={mittenOptions}
          ribType={ribType}
          ribRows={ribRows}
          cuffRibRows={cuffRibRows}
          neckRibRows={neckRibRows}
          brimColor={brimColor}
          partColors={partColors}
          showPom={showPom}
          borShiftCols={borShiftCols}
          viewSide={viewSide}
          widthCm={widthCm}
          heightCm={heightCm}
          neutralBackdrop={neutralBackdrop}
          viewBox={viewBox}
          className={cn('block h-auto w-full', className)}
        />
      </div>

      {showControls && (
        <div
          className={cn(
            'absolute right-2 bottom-2 flex items-center gap-0.5 rounded-lg border p-0.5 backdrop-blur',
            neutralBackdrop ? 'border-[#e4e7ec] bg-white/92' : 'border-line bg-cream/92 shadow-soft',
          )}
        >
          <button
            type="button"
            onClick={() => applyZoom(zoom / 1.45)}
            disabled={zoom <= MIN_ZOOM + 0.001}
            className="icon-btn h-9 w-9 sm:h-9 sm:w-9"
            title="Zoom out"
            aria-label="Zoom out preview"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-9 text-center font-mono text-[10.5px] font-semibold tabular-nums text-[#475467]" aria-live="polite">
            {zoom.toFixed(1)}×
          </span>
          <button
            type="button"
            onClick={() => applyZoom(zoom * 1.45)}
            disabled={zoom >= MAX_ZOOM - 0.001}
            className="icon-btn h-9 w-9 sm:h-9 sm:w-9"
            title="Zoom in"
            aria-label="Zoom in preview"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={zoom <= MIN_ZOOM + 0.001}
            className="icon-btn h-9 w-9 sm:h-9 sm:w-9"
            title="Reset zoom"
            aria-label="Reset preview zoom"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
