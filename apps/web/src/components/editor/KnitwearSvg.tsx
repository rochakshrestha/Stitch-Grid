import { useEffect, useMemo, useState } from 'react';
import type { ChartRecord, GarmentPartColors, GarmentSleeveStyle, GarmentType, ResolvedCardiganButtons, ResolvedGarmentMeasurements, RibType, SweaterConstruction, SweaterEdgeFinish, SweaterFrontStyle } from '@stitchgrid/core';
import { GARMENT_H, GARMENT_W, renderGarmentDataUrl } from '@/lib/knitGarment';
import {
  KNIT_BASE_YARN,
  getKnitCalibrationVersion,
  subscribeKnitCalibration,
  type KnitPlacement,
  type YarnStyle,
} from '@/lib/knitTile';
import type { BeanieConstruction, MittenConstruction, StoredMittenOptions } from '@/lib/garmentPrefs';

export type Garment = GarmentType;

/** Garments offered by the compact chart preview surfaces (not the full Garment Studio). */
export const GARMENT_OPTIONS: Array<{ id: Garment; label: string }> = [
  { id: 'sweater', label: 'Sweater' },
  { id: 'beanie', label: 'Beanie' },
  { id: 'mittens', label: 'Mittens' },
  { id: 'free', label: 'Free' },
];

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
  /** Sweater front closure: pullover (default) or open button-front cardigan. */
  frontStyle?: SweaterFrontStyle;
  /** Sweater bottom-edge finish: ribbed (default) or rolled stockinette. */
  hemFinish?: SweaterEdgeFinish;
  /** Sweater cuff finish: ribbed (default) or rolled stockinette. */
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
      aria-label={`${doc.title} previewed on a knitted ${garment === 'sweater' && frontStyle === 'cardigan' ? 'cardigan' : garment} (${viewSide} view)`}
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
