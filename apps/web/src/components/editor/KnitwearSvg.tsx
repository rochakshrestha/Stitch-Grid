import { useEffect, useMemo, useState } from 'react';
import type { ChartRecord, RibType, SweaterConstruction } from '@stitchgrid/core';
import { GARMENT_H, GARMENT_W, renderGarmentDataUrl } from '@/lib/knitGarment';
import {
  KNIT_BASE_YARN,
  getKnitCalibrationVersion,
  subscribeKnitCalibration,
  type KnitPlacement,
  type YarnStyle,
} from '@/lib/knitTile';
import type { BeanieConstruction, MittenConstruction, StoredMittenOptions } from '@/lib/garmentPrefs';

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
  beanieConstruction?: BeanieConstruction;
  mittenConstruction?: MittenConstruction;
  mittenOptions?: StoredMittenOptions;
  ribType?: RibType;
  ribRows?: number;
  brimColor?: string | null;
  showPom?: boolean | null;
  borShiftCols?: number;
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
  beanieConstruction,
  mittenConstruction,
  mittenOptions,
  ribType,
  ribRows,
  brimColor,
  showPom,
  borShiftCols,
  viewSide = 'front',
  widthCm,
  heightCm,
  neutralBackdrop = true,
  className,
  svgRef,
}: KnitwearSvgProps) {
  const [calVersion, setCalVersion] = useState(() => getKnitCalibrationVersion());
  useEffect(() => subscribeKnitCalibration(() => setCalVersion(getKnitCalibrationVersion())), []);

  const imageUrl = useMemo(
    () =>
      renderGarmentDataUrl(doc, garment, {
        quality,
        yarnStyle,
        baseYarn,
        placement,
        construction,
        beanieConstruction,
        mittenConstruction,
        mittenOptions,
        ribType,
        ribRows,
        brimColor,
        showPom,
        borShiftCols,
        viewSide,
        widthCm,
        heightCm,
        neutralBackdrop,
      }),
    [
      doc,
      garment,
      quality,
      yarnStyle,
      baseYarn,
      placement,
      construction,
      beanieConstruction,
      mittenConstruction,
      mittenOptions,
      ribType,
      ribRows,
      brimColor,
      showPom,
      borShiftCols,
      viewSide,
      widthCm,
      heightCm,
      neutralBackdrop,
      calVersion,
    ],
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
