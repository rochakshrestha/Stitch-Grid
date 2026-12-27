import { useMemo } from 'react';
import type { ChartRecord, RibType, SweaterConstruction } from '@stitchgrid/core';
import { GARMENT_H, GARMENT_W, renderGarmentDataUrl } from '@/lib/knitGarment';
import { KNIT_BASE_YARN, type KnitPlacement, type YarnStyle } from '@/lib/knitTile';

export type Garment = 'sweater' | 'beanie' | 'mittens' | 'free';

interface KnitwearSvgProps {
  doc: ChartRecord;
  garment: Garment;
  /** SVG viewBox — pass a zoomed / panned box to zoom into the knit structure. */
  viewBox?: string;
  quality?: 'live' | 'modal';
  yarnStyle?: YarnStyle;
  baseYarn?: string;
  placement?: KnitPlacement;
  construction?: SweaterConstruction;
  ribType?: RibType;
  ribRows?: number;
  viewSide?: 'front' | 'back';
  widthCm?: number;
  heightCm?: number;
  neutralBackdrop?: boolean;
  className?: string;
  svgRef?: React.Ref<SVGSVGElement>;
}

/**
 * Realistic knitwear mockup embedded cleanly in an SVG frame so zoom/pan
 * and SVG mockup download continue to work seamlessly.
 */
export function KnitwearSvg({
  doc,
  garment,
  viewBox = `0 0 ${GARMENT_W} ${GARMENT_H}`,
  quality = 'live',
  yarnStyle = 'merino',
  baseYarn = KNIT_BASE_YARN,
  placement = 'motif',
  construction,
  ribType,
  ribRows,
  viewSide = 'front',
  widthCm,
  heightCm,
  neutralBackdrop = true,
  className,
  svgRef,
}: KnitwearSvgProps) {
  const imageUrl = useMemo(
    () =>
      renderGarmentDataUrl(doc, garment, {
        quality,
        yarnStyle,
        baseYarn,
        placement,
        construction,
        ribType,
        ribRows,
        viewSide,
        widthCm,
        heightCm,
        neutralBackdrop,
      }),
    [doc, garment, quality, yarnStyle, baseYarn, placement, construction, ribType, ribRows, viewSide, widthCm, heightCm, neutralBackdrop],
  );

  return (
    <svg
      ref={svgRef}
      viewBox={viewBox}
      className={className}
      role="img"
      aria-label={`${doc.title} previewed on a knitted ${garment} (${viewSide} view)`}
    >
      <rect width={GARMENT_W} height={GARMENT_H} fill={neutralBackdrop ? '#eef0f3' : '#efe5d3'} />
      {imageUrl && (
        <image
          href={imageUrl}
          x="0"
          y="0"
          width={GARMENT_W}
          height={GARMENT_H}
          preserveAspectRatio="xMidYMid slice"
        />
      )}
    </svg>
  );
}
