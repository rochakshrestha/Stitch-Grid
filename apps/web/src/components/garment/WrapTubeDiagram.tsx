import { cn } from '@/lib/utils';

export function normalizeBorShift(borShiftCols: number, cols: number): number {
  const safeCols = Math.max(1, Math.round(cols));
  return ((Math.round(borShiftCols || 0) % safeCols) + safeCols) % safeCols;
}

export function isBackViewShift(borShiftCols: number, cols: number): boolean {
  const safeCols = Math.max(1, Math.round(cols));
  const norm = normalizeBorShift(borShiftCols, safeCols);
  return norm >= Math.floor(safeCols * 0.25) && norm < Math.ceil(safeCols * 0.75);
}

export function getTubeDimensions(cols: number, actualWidthCm: number) {
  const fullCols = Math.max(1, Math.round(cols));
  const fullWidthCm = Math.round(actualWidthCm * 10) / 10;
  const halfCols = Math.max(1, Math.round(fullCols / 2));
  const halfWidthCm = Math.round((fullWidthCm / 2) * 10) / 10;
  return { fullCols, fullWidthCm, halfCols, halfWidthCm };
}

export function getWrapPresetShifts(cols: number) {
  const safeCols = Math.max(1, Math.round(cols));
  return {
    front: 0,
    leftSide: Math.round(safeCols * 0.25) % safeCols,
    back: Math.floor(safeCols / 2) % safeCols,
    rightSide: Math.round(safeCols * 0.75) % safeCols,
  };
}

interface WrapTubeDiagramProps {
  wrapX: boolean;
  cols: number;
  actualWidthCm: number;
  borShiftCols: number;
  onShiftChange?: (nextShiftCols: number) => void;
  onToggleWrap?: (nextWrap: boolean) => void;
  /** Optional quick button to double single-panel stitches or halve round stitches. */
  onDoubleToRound?: () => void;
  onHalveToFlat?: () => void;
  compact?: boolean;
  className?: string;
}

/**
 * Interactive flat-vs-round tube diagram that makes stitch halving
 * (full round circumference vs ~half flat wearing width) immediately clear
 * and visualizes the BOR seam rotating around the garment tube.
 */
export function WrapTubeDiagram({
  wrapX,
  cols,
  actualWidthCm,
  borShiftCols,
  onShiftChange,
  onDoubleToRound,
  onHalveToFlat,
  compact = false,
  className,
}: WrapTubeDiagramProps) {
  const { fullCols, fullWidthCm, halfCols, halfWidthCm } = getTubeDimensions(cols, actualWidthCm);
  const normShift = normalizeBorShift(borShiftCols, fullCols);
  const isBackFocused = wrapX && isBackViewShift(normShift, fullCols);
  const presets = getWrapPresetShifts(fullCols);

  // Determine facing label for the middle 50% window currently in front of the viewer
  const facingLabel = (() => {
    const dist = (a: number, b: number) => {
      const d = Math.abs(a - b);
      return Math.min(d, fullCols - d);
    };
    if (dist(normShift, presets.front) <= Math.max(2, Math.floor(fullCols * 0.08))) return 'Front half';
    if (dist(normShift, presets.back) <= Math.max(2, Math.floor(fullCols * 0.08))) return 'Back half';
    if (dist(normShift, presets.leftSide) < dist(normShift, presets.rightSide)) return 'Left side';
    return 'Right side';
  })();

  // Ellipse math for the top opening of the cylinder (viewBox 260 x 106)
  const cx = 130;
  const topY = 26;
  const botY = 72;
  const rx = 56;
  const ry = 14;

  // Map a real stitch column to its angle on the top ellipse matching GarmentGridCanvas:
  // dc = 0 -> back center (3π/2), dc = 0.25*C -> left fold (π), dc = 0.5*C -> front center (π/2), dc = 0.75*C -> right fold (0)
  const realColPoint = (rc: number) => {
    const dc = normalizeBorShift(rc - normShift, fullCols);
    const angle = Math.PI * 1.5 - (dc / fullCols) * Math.PI * 2;
    const x = cx + Math.cos(angle) * rx;
    const y = topY + Math.sin(angle) * ry;
    const onFront = Math.sin(angle) >= 0;
    return { x, y, onFront, angle };
  };

  const borPt = realColPoint(0);
  const frontPt = realColPoint(Math.floor(fullCols / 2));

  const canDouble = wrapX && onDoubleToRound && fullCols * 2 <= 200;
  const canHalve = !wrapX && onHalveToFlat && fullCols >= 16;

  return (
    <div className={cn('space-y-2', className)}>
      {!wrapX ? (
        /* Flat panel illustration */
        <div className="rounded-lg border border-[#e2e7ec] bg-[#fafbfc] px-2.5 pt-2 pb-2">
          <svg
            viewBox="0 0 260 76"
            className={cn('block w-full select-none', compact ? 'max-h-[68px]' : 'max-h-[76px]')}
            role="img"
            aria-label={`Flat panel diagram: ${fullWidthCm} cm (${fullCols} stitches) across`}
          >
            {/* Panel face */}
            <rect
              x="44"
              y="14"
              width="172"
              height="36"
              rx="4"
              fill="#e6f2f0"
              stroke="#22736c"
              strokeWidth="1.4"
            />
            {/* Subtle knit stitch texture lines */}
            <line x1="130" y1="14" x2="130" y2="50" stroke="#22736c" strokeWidth="1" strokeDasharray="3 3" opacity="0.5" />
            {/* Left & Right open edges */}
            <line x1="44" y1="14" x2="44" y2="50" stroke="#161e24" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="216" y1="14" x2="216" y2="50" stroke="#161e24" strokeWidth="2.4" strokeLinecap="round" />
            <text x="38" y="34" textAnchor="end" fill="#475467" fontSize="8.5" fontWeight="700">L edge</text>
            <text x="222" y="34" textAnchor="start" fill="#475467" fontSize="8.5" fontWeight="700">R edge</text>
            <text x="130" y="35" textAnchor="middle" fill="#143733" fontSize="9.5" fontWeight="700">
              All {fullCols} st flat
            </text>

            {/* Full width caliper underneath */}
            <line x1="44" y1="62" x2="216" y2="62" stroke="#161e24" strokeWidth="1.1" />
            <line x1="44" y1="58" x2="44" y2="66" stroke="#161e24" strokeWidth="1.1" />
            <line x1="216" y1="58" x2="216" y2="66" stroke="#161e24" strokeWidth="1.1" />
            <rect x="94" y="55" width="72" height="14" rx="3" fill="#fafbfc" />
            <text x="130" y="65" textAnchor="middle" fill="#161e24" fontSize="9" fontWeight="700">
              {fullWidthCm} cm wide
            </text>
          </svg>
          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] leading-snug text-[#667085]">
            <span>Left &amp; right edges stay open (worked back &amp; forth).</span>
            {canHalve && (
              <button
                type="button"
                onClick={onHalveToFlat}
                className="shrink-0 font-semibold text-[#22736c] hover:underline whitespace-nowrap"
                title="Halve full-round stitch count to a single flat panel width"
              >
                Halve to {halfCols} st
              </button>
            )}
          </div>
        </div>
      ) : (
        /* In-the-round 3D tube illustration */
        <div className="rounded-lg border border-[#d6e4e1] bg-white px-2.5 pt-2 pb-2">
          <svg
            viewBox="0 0 260 104"
            className={cn('block w-full select-none', compact ? 'max-h-[96px]' : 'max-h-[104px]')}
            role="img"
            aria-label={`Round tube diagram: full round ${fullWidthCm} cm (${fullCols} stitches), wearing width about ${halfWidthCm} cm (${halfCols} stitches) facing forward`}
          >
            {/* Subtle behind-the-tube arrow label */}
            <text x={cx} y="9" textAnchor="middle" fill="#667085" fontSize="8" fontWeight="600">
              {isBackFocused ? 'FRONT behind' : 'BACK behind'} · {fullCols - halfCols} st
            </text>

            {/* Back half of the tube top ellipse (dashed) */}
            <path
              d={`M ${cx - rx} ${topY} A ${rx} ${ry} 0 0 1 ${cx + rx} ${topY}`}
              fill="#f1f5f9"
              fillOpacity="0.65"
              stroke="#64748b"
              strokeWidth="1.25"
              strokeDasharray="3.5 3"
              className={onShiftChange ? 'cursor-pointer' : undefined}
              onClick={onShiftChange ? () => onShiftChange(presets.back) : undefined}
            />

            {/* Back seam vertical dashed line (when BOR is on the back half) */}
            {!borPt.onFront && (
              <line
                x1={borPt.x}
                y1={borPt.y}
                x2={borPt.x}
                y2={botY - Math.abs(Math.sin(borPt.angle)) * ry}
                stroke="#c24c2b"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                opacity="0.55"
              />
            )}

            {/* Cylinder front face body */}
            <path
              d={`M ${cx - rx} ${topY} L ${cx - rx} ${botY} A ${rx} ${ry} 0 0 0 ${cx + rx} ${botY} L ${cx + rx} ${topY} A ${rx} ${ry} 0 0 1 ${cx - rx} ${topY} Z`}
              fill="#e6f2f0"
              fillOpacity="0.88"
              stroke="#22736c"
              strokeWidth="1.35"
              className={onShiftChange ? 'cursor-pointer' : undefined}
              onClick={onShiftChange ? () => onShiftChange(presets.front) : undefined}
            />

            {/* Front curve highlights / cylinder shading */}
            <path
              d={`M ${cx - rx} ${topY} L ${cx - rx} ${botY} A ${rx} ${ry} 0 0 0 ${cx - rx * 0.55} ${botY + ry * 0.83} L ${cx - rx * 0.55} ${topY + ry * 0.83} Z`}
              fill="#143733"
              fillOpacity="0.06"
              pointerEvents="none"
            />
            <path
              d={`M ${cx + rx} ${topY} L ${cx + rx} ${botY} A ${rx} ${ry} 0 0 1 ${cx + rx * 0.55} ${botY + ry * 0.83} L ${cx + rx * 0.55} ${topY + ry * 0.83} Z`}
              fill="#143733"
              fillOpacity="0.06"
              pointerEvents="none"
            />

            {/* Front half of top ellipse */}
            <path
              d={`M ${cx - rx} ${topY} A ${rx} ${ry} 0 0 0 ${cx + rx} ${topY}`}
              fill="none"
              stroke="#22736c"
              strokeWidth="1.5"
              pointerEvents="none"
            />

            {/* Front seam vertical solid line (when BOR is on the front half) */}
            {borPt.onFront && (
              <line
                x1={borPt.x}
                y1={borPt.y}
                x2={borPt.x}
                y2={botY + Math.sin(borPt.angle) * ry}
                stroke="#c24c2b"
                strokeWidth="2"
                strokeDasharray="4 2.5"
                pointerEvents="none"
              />
            )}

            {/* Side fold markers (25% / 75% boundary = flat wearing width) */}
            <circle cx={cx - rx} cy={topY} r="2.7" fill="#185853" stroke="#ffffff" strokeWidth="1" pointerEvents="none" />
            <circle cx={cx + rx} cy={topY} r="2.7" fill="#185853" stroke="#ffffff" strokeWidth="1" pointerEvents="none" />

            {/* Subtle CF indicator dot when facing view differs */}
            {!borPt.onFront && (
              <circle cx={frontPt.x} cy={frontPt.y} r="2.2" fill="#22736c" opacity="0.6" pointerEvents="none" />
            )}

            {/* Coral BOR seam dot rotating live around the tube */}
            <circle
              cx={borPt.x}
              cy={borPt.y}
              r={borPt.onFront ? '4.2' : '3.8'}
              fill="#c24c2b"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
            <text
              x={borPt.x < cx - 22 ? borPt.x - 7 : borPt.x > cx + 22 ? borPt.x + 7 : borPt.x}
              y={borPt.onFront ? borPt.y + 13 : borPt.y - 6}
              textAnchor={borPt.x < cx - 22 ? 'end' : borPt.x > cx + 22 ? 'start' : 'middle'}
              fill="#c24c2b"
              fontSize="7.5"
              fontWeight="800"
              pointerEvents="none"
            >
              BOR
            </text>

            {/* Center label on the facing cylinder wall */}
            <text
              x={cx}
              y={54}
              textAnchor="middle"
              fill="#143733"
              fontSize="9.5"
              fontWeight="700"
              pointerEvents="none"
            >
              {facingLabel} · {halfCols} st
            </text>
            <text
              x={cx}
              y={65}
              textAnchor="middle"
              fill="#2f6660"
              fontSize="8"
              fontWeight="600"
              pointerEvents="none"
            >
              facing you (~{halfWidthCm} cm)
            </text>

            {/* Left / Right side labels */}
            <text x={cx - rx - 6} y={54} textAnchor="end" fill="#667085" fontSize="8" fontWeight="600">
              wrap
            </text>
            <text x={cx + rx + 6} y={54} textAnchor="start" fill="#667085" fontSize="8" fontWeight="600">
              wrap
            </text>

            {/* Flat wearing width caliper under the tube */}
            <line x1={cx - rx} y1="95" x2={cx + rx} y2="95" stroke="#22736c" strokeWidth="1.15" />
            <line x1={cx - rx} y1="91" x2={cx - rx} y2="99" stroke="#22736c" strokeWidth="1.15" />
            <line x1={cx + rx} y1="91" x2={cx + rx} y2="99" stroke="#22736c" strokeWidth="1.15" />
            <rect x={cx - 46} y="88" width="92" height="14" rx="3" fill="#ffffff" />
            <text x={cx} y="98" textAnchor="middle" fill="#1b5c56" fontSize="8.5" fontWeight="700">
              ≈ ½ width: {halfWidthCm} cm
            </text>
          </svg>

          {/* Stitch halving math strip */}
          <div className="mt-1.5 grid grid-cols-2 divide-x divide-[#e4e7ec] border-t border-[#eef2f1] pt-1.5 text-[10.5px] tabular-nums">
            <div className="pr-2">
              <div className="text-[#667085]">Flat wearing front</div>
              <div className="font-semibold text-[#1b5c56]">
                ~{halfWidthCm} cm · {halfCols} st
              </div>
            </div>
            <div className="pl-2.5">
              <div className="text-[#667085]">Full round (chart)</div>
              <div className="font-semibold text-[#161e24]">
                {fullWidthCm} cm · {fullCols} st
              </div>
            </div>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] leading-snug text-[#667085]">
            <span>Half faces forward; half wraps around the back.</span>
            {canDouble && (
              <button
                type="button"
                onClick={onDoubleToRound}
                className="shrink-0 font-semibold text-[#22736c] hover:underline whitespace-nowrap"
                title={`Double stitches to ${fullCols * 2} st so ${fullWidthCm} cm stays the wearing front width`}
              >
                Double to {fullCols * 2} st
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
