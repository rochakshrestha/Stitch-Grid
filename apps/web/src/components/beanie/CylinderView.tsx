import { lazy, Suspense, useEffect, useState } from 'react';
import type { PaletteColor } from '@stitchgrid/core';

const Knit3DPreview = lazy(() => import('@/components/three/Knit3DPreview'));

export interface CylinderHighlight {
  col: number;
  row: number;
  width: number;
  height: number;
}

/**
 * Interactive WebGL beanie preview. The chart wraps seamlessly around a rounded
 * knit tube; drag or use ←/→ to orbit and inspect the crown, cuff fold and yarn sheen.
 * `centerFraction` selects the initial side (25% = front, 75% = back).
 */
export function CylinderView({
  cells,
  palette,
  baseColorHex,
  crownRows,
  brimRows,
  centerFraction,
  highlight,
  className,
  label,
}: {
  cells: number[][];
  palette: PaletteColor[];
  baseColorHex: string;
  crownRows: number;
  brimRows: number;
  centerFraction: number;
  highlight?: CylinderHighlight | null;
  className?: string;
  label?: string;
}) {
  // CylinderGeometry maps texture u=0 to +Z (front). Rotate by -fraction*360°
  // so chart column `centerFraction * width` faces the camera and u=0 stays off-front.
  const rotationForCenter = (fraction: number) => -fraction * 360;
  const [rotationDeg, setRotationDeg] = useState(() => rotationForCenter(centerFraction));

  useEffect(() => {
    setRotationDeg(rotationForCenter(centerFraction));
  }, [centerFraction]);

  return (
    <Suspense
      fallback={
        <div className="flex h-[300px] w-full max-w-[440px] items-center justify-center rounded-2xl border border-line bg-cream/70 text-xs font-medium text-ink-soft">
          Loading 3D beanie preview…
        </div>
      }
    >
      <Knit3DPreview
        cells={cells}
        palette={palette}
        baseColorHex={baseColorHex}
        shape="beanie"
        crownRows={crownRows}
        brimRows={brimRows}
        highlight={highlight}
        rotationDeg={rotationDeg}
        onRotationChange={setRotationDeg}
        className={className}
        label={label ?? 'Interactive 3D beanie preview — drag to rotate'}
      />
    </Suspense>
  );
}
