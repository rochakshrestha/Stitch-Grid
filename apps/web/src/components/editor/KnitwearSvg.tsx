import { useMemo } from 'react';
import type { ChartRecord } from '@stitchgrid/core';
import { GARMENT_H, GARMENT_W, renderGarmentDataUrl } from '@/lib/knitGarment';
import { KNIT_BASE_YARN, type KnitPlacement, type YarnStyle } from '@/lib/knitTile';

export type Garment = 'sweater' | 'beanie';

interface KnitwearSvgProps {
  doc: ChartRecord;
  garment: Garment;
  /** SVG viewBox — pass a zoomed / panned box to zoom into the knit structure. */
  viewBox?: string;
  quality?: 'live' | 'modal';
  yarnStyle?: YarnStyle;
  baseYarn?: string;
  placement?: KnitPlacement;
  className?: string;
  svgRef?: React.Ref<SVGSVGElement>;
}

/**
 * Photorealistic knitwear mockup embedded cleanly in an SVG frame so zoom/pan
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
      }),
    [doc, garment, quality, yarnStyle, baseYarn, placement],
  );

  return (
    <svg
      ref={svgRef}
      viewBox={viewBox}
      className={className}
      role="img"
      aria-label={`${doc.title} previewed on a knitted ${garment} (${yarnStyle} wool, ${placement} layout)`}
    >
      <rect width={GARMENT_W} height={GARMENT_H} fill="#efe5d3" />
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
