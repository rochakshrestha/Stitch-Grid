import { useId, useMemo } from 'react';
import type { ChartRecord } from '@stitchgrid/core';
import { KNIT_BASE_YARN, knitPxPerStitch, renderBaseYarnTile, renderRibTile, renderStitchTile } from '@/lib/knitTile';

export type Garment = 'sweater' | 'beanie';

interface KnitwearSvgProps {
  doc: ChartRecord;
  garment: Garment;
  /** SVG viewBox — pass a zoomed / panned box to zoom into the knit structure. */
  viewBox?: string;
  quality?: 'live' | 'modal';
  className?: string;
  svgRef?: React.Ref<SVGSVGElement>;
}

/**
 * Knit mockup rendered with realistic knit structure:
 * every chart square becomes a stockinette V-stitch (shaded yarn legs, highlights, grooves),
 * while cuffs, hem, brim and collar use a rib-knit texture (raised knit columns + recessed purl bumps).
 */
export function KnitwearSvg({ doc, garment, viewBox = '0 0 640 560', quality = 'live', className, svgRef }: KnitwearSvgProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = (name: string) => `${uid}-${name}`;
  const url = (name: string) => `url(#${id(name)})`;

  const maxSide = Math.max(doc.width, doc.height);
  const px = knitPxPerStitch(maxSide, quality);
  const tileUrl = useMemo(() => renderStitchTile(doc, px), [doc, px]);
  const ribUrl = useMemo(() => renderRibTile(KNIT_BASE_YARN), []);
  const baseTileUrl = useMemo(() => renderBaseYarnTile(KNIT_BASE_YARN), []);

  // Display size of one chart square on the garment (in SVG user units)
  const cell = Math.max(3.4, Math.min(10, 176 / maxSide));
  const tileW = doc.width * cell;
  const tileH = doc.height * cell;
  const tileTransform =
    garment === 'sweater' ? `translate(${320 - tileW / 2} ${288 - tileH / 2})` : `translate(${320 - tileW / 2} ${292 - tileH / 2})`;

  // Rib pattern: 4 rib columns × 2 rows of stitches
  const RIB_W = 18;
  const RIB_H = 8;

  return (
    <svg ref={svgRef} viewBox={viewBox} className={className} role="img" aria-label={`${doc.title} previewed on a knitted ${garment}`}>
      <defs>
        <pattern id={id('tile')} patternUnits="userSpaceOnUse" width={tileW} height={tileH} patternTransform={tileTransform}>
          <image href={tileUrl} width={tileW} height={tileH} preserveAspectRatio="none" />
        </pattern>
        <pattern id={id('rib')} patternUnits="userSpaceOnUse" width={RIB_W} height={RIB_H}>
          <image href={ribUrl} width={RIB_W} height={RIB_H} preserveAspectRatio="none" />
        </pattern>
        <pattern id={id('pom')} patternUnits="userSpaceOnUse" width="8.4" height="8.4">
          <image href={baseTileUrl} width="8.4" height="8.4" preserveAspectRatio="none" />
        </pattern>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f8f2e6" />
          <stop offset="100%" stopColor="#e9dfcc" />
        </linearGradient>
        <linearGradient id={id('shade')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.16)" />
          <stop offset="40%" stopColor="rgba(255,255,255,0)" />
          <stop offset="100%" stopColor="rgba(15,35,35,0.26)" />
        </linearGradient>
        <linearGradient id={id('shadeX')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(15,35,35,0.18)" />
          <stop offset="18%" stopColor="rgba(15,35,35,0)" />
          <stop offset="82%" stopColor="rgba(15,35,35,0)" />
          <stop offset="100%" stopColor="rgba(15,35,35,0.18)" />
        </linearGradient>
        <radialGradient id={id('pomShade')} cx="0.36" cy="0.3" r="0.78">
          <stop offset="0%" stopColor="rgba(255,255,255,0.5)" />
          <stop offset="55%" stopColor="rgba(255,255,255,0)" />
          <stop offset="100%" stopColor="rgba(44,28,12,0.42)" />
        </radialGradient>
        <radialGradient id={id('neckIn')} cx="0.5" cy="0.2" r="0.9">
          <stop offset="0%" stopColor="#b7a88f" />
          <stop offset="55%" stopColor="#d9ccb7" />
          <stop offset="100%" stopColor="#efe5d3" />
        </radialGradient>
        <linearGradient id={id('trimShade')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.10)" />
          <stop offset="35%" stopColor="rgba(255,255,255,0)" />
          <stop offset="100%" stopColor="rgba(15,35,35,0.2)" />
        </linearGradient>
      </defs>

      <rect width="640" height="560" fill={url('bg')} />

      {garment === 'sweater' ? (
        <>
          <ellipse cx="320" cy="512" rx="214" ry="16" fill="#1d2b2f" opacity="0.15" />
          <clipPath id={id('sweaterClip')}>
            <rect x="56" y="112" width="166" height="88" rx="30" transform="rotate(-33 212 152)" />
            <rect x="45" y="116" width="28" height="80" rx="12" transform="rotate(-33 212 152)" />
            <rect x="56" y="112" width="166" height="88" rx="30" transform="translate(640 0) scale(-1 1) rotate(-33 212 152)" />
            <rect x="45" y="116" width="28" height="80" rx="12" transform="translate(640 0) scale(-1 1) rotate(-33 212 152)" />
            <rect x="200" y="112" width="240" height="372" rx="34" />
            <rect x="200" y="444" width="240" height="40" rx="20" />
          </clipPath>

          <g clipPath={url('sweaterClip')}>
            {/* body: stockinette chart stitches + fabric shading */}
            <rect width="640" height="560" fill={KNIT_BASE_YARN} />
            <rect width="640" height="560" fill={url('tile')} />
            <rect width="640" height="560" fill={url('shade')} />
            <rect width="640" height="560" fill={url('shadeX')} />

            {/* ribbed hem (knit + purl columns) */}
            <rect x="200" y="444" width="240" height="40" fill={url('rib')} />
            <rect x="200" y="444" width="240" height="40" fill={url('trimShade')} />
            <line x1="200" y1="444" x2="440" y2="444" stroke="rgba(18,36,36,0.38)" strokeWidth="2.6" />
            <line x1="202" y1="445.2" x2="438" y2="445.2" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />

            {/* ribbed cuffs */}
            <g transform="rotate(-33 212 152)">
              <rect x="45" y="116" width="28" height="80" rx="12" fill={url('rib')} />
              <rect x="45" y="116" width="28" height="80" rx="12" fill={url('trimShade')} />
              <line x1="73" y1="119" x2="73" y2="193" stroke="rgba(18,36,36,0.32)" strokeWidth="2.2" />
            </g>
            <g transform="translate(640 0) scale(-1 1)">
              <g transform="rotate(-33 212 152)">
                <rect x="45" y="116" width="28" height="80" rx="12" fill={url('rib')} />
                <rect x="45" y="116" width="28" height="80" rx="12" fill={url('trimShade')} />
                <line x1="73" y1="119" x2="73" y2="193" stroke="rgba(18,36,36,0.32)" strokeWidth="2.2" />
              </g>
            </g>
          </g>

          {/* ribbed collar + neck opening */}
          <ellipse cx="320" cy="115" rx="64" ry="30" fill={url('rib')} />
          <ellipse cx="320" cy="115" rx="64" ry="30" fill="none" stroke="rgba(18,36,36,0.35)" strokeWidth="1.6" />
          <ellipse cx="320" cy="116" rx="52" ry="21.5" fill={url('neckIn')} />
          <ellipse cx="320" cy="116" rx="52" ry="21.5" fill="none" stroke="rgba(18,36,36,0.35)" strokeWidth="1.6" />
        </>
      ) : (
        <>
          <ellipse cx="320" cy="512" rx="196" ry="15" fill="#1d2b2f" opacity="0.15" />
          <clipPath id={id('beanieClip')}>
            <path d="M 152 404 Q 150 168 320 124 Q 490 168 488 404 Z" />
            <rect x="140" y="392" width="360" height="88" rx="30" />
          </clipPath>
          <g clipPath={url('beanieClip')}>
            <rect width="640" height="560" fill={KNIT_BASE_YARN} />
            <rect width="640" height="560" fill={url('tile')} />
            <rect width="640" height="560" fill={url('shade')} />
            <rect width="640" height="560" fill={url('shadeX')} />

            {/* ribbed brim */}
            <rect x="140" y="392" width="360" height="88" rx="30" fill={url('rib')} />
            <rect x="140" y="392" width="360" height="88" rx="30" fill={url('trimShade')} />
            <line x1="148" y1="397" x2="492" y2="397" stroke="rgba(18,36,36,0.38)" strokeWidth="2.8" />
            <line x1="150" y1="398.6" x2="490" y2="398.6" stroke="rgba(255,255,255,0.32)" strokeWidth="0.9" />
          </g>
          {/* knitted pom-pom */}
          <circle cx="320" cy="122" r="31" fill={url('pom')} />
          <circle cx="320" cy="122" r="31" fill={url('pomShade')} />
          <circle cx="320" cy="122" r="31" fill="none" stroke="rgba(60,40,18,0.35)" strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}
