import type { ChartRecord } from '@stitchgrid/core';

export const KNIT_BASE_YARN = '#efe5d3';

export type YarnStyle = 'merino' | 'chunky' | 'mohair';
export type KnitPlacement = 'motif' | 'repeat' | 'band' | 'hem' | 'yoke' | 'pocket';

export const KNIT_PLACEMENT_OPTIONS: Array<{ id: KnitPlacement; label: string; desc: string }> = [
  { id: 'motif', label: 'Motif', desc: 'Centered motif surrounded by base wool' },
  { id: 'repeat', label: 'Repeat', desc: 'All-over tiled pattern across body and sleeves' },
  { id: 'band', label: 'Band', desc: 'Horizontal band across the center' },
  { id: 'hem', label: 'Hem', desc: 'Border band sitting above the ribbed hem or brim' },
  { id: 'yoke', label: 'Yoke', desc: 'Upper yoke band across chest or crown' },
  { id: 'pocket', label: 'Pocket', desc: 'Small chest crest on sweater or compact emblem on beanie' },
];

export interface YarnSwatch {
  id: string;
  label: string;
  hex: string;
}

export const YARN_SWATCHES: YarnSwatch[] = [
  { id: 'cream', label: 'Natural Cream', hex: '#efe5d3' },
  { id: 'oatmeal', label: 'Heather Oatmeal', hex: '#d8cab4' },
  { id: 'sage', label: 'Sage Wool', hex: '#b8c3b4' },
  { id: 'slate', label: 'Slate Blue', hex: '#7b8c9d' },
  { id: 'navy', label: 'Deep Navy', hex: '#28364b' },
  { id: 'charcoal', label: 'Charcoal', hex: '#383b40' },
];

export const YARN_STYLE_LABELS: Record<YarnStyle, { label: string; desc: string }> = {
  merino: { label: 'Merino', desc: '3-ply spun wool with crisp braided V-stitches' },
  chunky: { label: 'Chunky', desc: 'Plump roving wool with deep sculpted twist valleys' },
  mohair: { label: 'Mohair', desc: 'Brushed alpaca-mohair with luminous fuzzy halo' },
};

/** Classic stockinette stitch aspect ratio (real knit stitches are wider than tall). */
export const STITCH_ASPECT = 1.2;

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [239, 229, 211];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Mix color `a` toward color `b` by `t` (0..1). */
export function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

/** Perceptual relative luminance (0..1). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

/** Fast deterministic integer hash returning [0, 1). */
export function hash2(a: number, b: number, seed = 1337): number {
  let h = (a * 374761393 + b * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Evaluate a cubic Bézier curve and its unit tangent / normal at parameter `t`. */
function cubicBezier(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  t: number,
) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const x = mt2 * mt * p0x + 3 * mt2 * t * p1x + 3 * mt * t2 * p2x + t2 * t * p3x;
  const y = mt2 * mt * p0y + 3 * mt2 * t * p1y + 3 * mt * t2 * p2y + t2 * t * p3y;
  const dx = 3 * mt2 * (p1x - p0x) + 6 * mt * t * (p2x - p1x) + 3 * t2 * (p3x - p2x);
  const dy = 3 * mt2 * (p1y - p0y) + 6 * mt * t * (p2y - p1y) + 3 * t2 * (p3y - p2y);
  const len = Math.hypot(dx, dy) || 1;
  return { x, y, tx: dx / len, ty: dy / len, nx: -dy / len, ny: dx / len };
}

const SHADOW_COLOR = '#1d120a';
const WARM_LIGHT = '#fff9ee';
const COOL_SHADOW = '#201e26';

interface StyleParams {
  legRadius: number;
  plyCount: number; // Visible 3-strand twist turns per leg
  plyRadiusScale: number; // Thickness of each individual twisted strand
  orbitScale: number; // Radial separation of the 3 orbiting strands
  fuzzCount: number;
  fuzzLength: number;
  fuzzAlpha: number;
  aoStrength: number;
  highlightStrength: number;
  rimSheen: number; // Velvety wool grazing backscatter
  heatherAmount: number;
  jitter: number;
}

function getStyleParams(style: YarnStyle): StyleParams {
  switch (style) {
    case 'chunky':
      return {
        legRadius: 0.285,
        plyCount: 1.55,
        plyRadiusScale: 0.54,
        orbitScale: 0.56,
        fuzzCount: 22,
        fuzzLength: 0.21,
        fuzzAlpha: 0.34,
        aoStrength: 0.68,
        highlightStrength: 0.26,
        rimSheen: 0.28,
        heatherAmount: 0.06,
        jitter: 0.02,
      };
    case 'mohair':
      return {
        legRadius: 0.262,
        plyCount: 1.45,
        plyRadiusScale: 0.56,
        orbitScale: 0.44,
        fuzzCount: 56,
        fuzzLength: 0.44,
        fuzzAlpha: 0.46,
        aoStrength: 0.46,
        highlightStrength: 0.2,
        rimSheen: 0.42,
        heatherAmount: 0.08,
        jitter: 0.026,
      };
    case 'merino':
    default:
      return {
        legRadius: 0.252,
        plyCount: 1.95,
        plyRadiusScale: 0.52,
        orbitScale: 0.54,
        fuzzCount: 18,
        fuzzLength: 0.16,
        fuzzAlpha: 0.28,
        aoStrength: 0.58,
        highlightStrength: 0.24,
        rimSheen: 0.32,
        heatherAmount: 0.05,
        jitter: 0.015,
      };
  }
}

export interface StitchSprite {
  canvas: HTMLCanvasElement;
  marginX: number;
  marginY: number;
  pw: number;
  ph: number;
}

const VARIANT_COUNT = 8;
const spriteCache = new Map<string, StitchSprite>();
const purlCache = new Map<string, StitchSprite>();
const grainCache = new Map<number, HTMLCanvasElement>();

/** Subtle procedural dye-lot / natural wool heather tint per stitch variant. */
function heatherTint(baseHex: string, rand: () => number, amount: number): string {
  const lum = luminance(baseHex);
  const shift = (rand() - 0.5) * 2 * amount;
  if (shift >= 0) {
    return mixHex(baseHex, WARM_LIGHT, shift * (1.2 - lum * 0.65));
  }
  return mixHex(baseHex, rand() > 0.5 ? SHADOW_COLOR : COOL_SHADOW, -shift * (0.72 + lum * 0.55));
}

/**
 * Draw one photorealistic 3-STRAND 3D BRAIDED HELICAL WOOL YARN leg along a cubic Bézier curve.
 * Each of the 3 plies orbits in 3D `(x, y, z)`, is depth-sorted back-to-front, shaded with
 * wrapped matte wool Lambertian lighting + grazing fiber rim sheen + inter-ply crevice AO,
 * and overlaid with helical spun filaments + wispy wool halo fibers.
 */
function drawHelicalYarnLeg(
  ctx: CanvasRenderingContext2D,
  curve: readonly [number, number, number, number, number, number, number, number],
  pw: number,
  yarnHex: string,
  style: YarnStyle,
  side: -1 | 1,
  rand: () => number,
) {
  const params = getStyleParams(style);
  const lum = luminance(yarnHex);
  const darkBoost = 0.66 + lum * 0.52;
  const crevice = mixHex(yarnHex, SHADOW_COLOR, Math.min(0.88, 0.74 * darkBoost + 0.12));
  const deepShade = mixHex(yarnHex, SHADOW_COLOR, Math.min(0.76, 0.54 * darkBoost + 0.12));
  const midShade = mixHex(yarnHex, SHADOW_COLOR, Math.min(0.45, 0.25 * darkBoost));
  const bodyTone = yarnHex;
  const litTone = mixHex(yarnHex, WARM_LIGHT, params.highlightStrength * (1.08 - lum * 0.44) + 0.08);
  const rimTone = mixHex(yarnHex, WARM_LIGHT, params.rimSheen * (1.1 - lum * 0.35) + 0.16);

  const [x0, y0, x1, y1, x2, y2, x3, y3] = curve;
  // Natural slight spinning slub thickness variation
  const rLeg = pw * params.legRadius * (0.94 + rand() * 0.12);
  const slubPhase = rand() * Math.PI * 2;
  const twistPhase = rand() * Math.PI * 2;
  // Opposite apparent twist direction on left vs right leg of a stockinette V
  const twistDir = side === -1 ? 1 : -1;
  const twistFreq = params.plyCount * Math.PI * 2 * twistDir;
  const steps = Math.max(18, Math.min(40, Math.round(pw * 1.15)));

  // 1) Broad soft cast shadow nestled into the knit valley beneath this leg
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba(crevice, 0.46 * params.aoStrength + 0.1);
  ctx.lineWidth = rLeg * 2.55;
  ctx.beginPath();
  ctx.moveTo(x0 + pw * 0.025, y0 + pw * 0.04);
  ctx.bezierCurveTo(
    x1 + pw * 0.03,
    y1 + pw * 0.045,
    x2 + pw * 0.03,
    y2 + pw * 0.045,
    x3 + pw * 0.025,
    y3 + pw * 0.04,
  );
  ctx.stroke();

  // Tighter dark contact AO directly under the yarn body
  ctx.strokeStyle = rgba(crevice, 0.62 * params.aoStrength + 0.14);
  ctx.lineWidth = rLeg * 2.08;
  ctx.beginPath();
  ctx.moveTo(x0 + pw * 0.012, y0 + pw * 0.022);
  ctx.bezierCurveTo(
    x1 + pw * 0.014,
    y1 + pw * 0.026,
    x2 + pw * 0.014,
    y2 + pw * 0.026,
    x3 + pw * 0.012,
    y3 + pw * 0.022,
  );
  ctx.stroke();
  ctx.restore();

  // 2) Back halo wool fibers (curving naturally out into neighboring dark valleys)
  ctx.save();
  ctx.lineCap = 'round';
  for (let f = 0; f < params.fuzzCount; f++) {
    const t = 0.05 + rand() * 0.9;
    const pt = cubicBezier(x0, y0, x1, y1, x2, y2, x3, y3, t);
    const outSide = rand() > 0.3 ? side : -side;
    const startX = pt.x + pt.nx * outSide * rLeg * (0.5 + rand() * 0.38);
    const startY = pt.y + pt.ny * outSide * rLeg * (0.5 + rand() * 0.38);
    const len = pw * params.fuzzLength * (0.4 + rand() * 1.05);
    const ang = Math.atan2(pt.ny * outSide, pt.nx * outSide) + (rand() - 0.5) * 1.5;
    const bend = (rand() - 0.5) * 1.05;
    const endX = startX + Math.cos(ang) * len;
    const endY = startY + Math.sin(ang) * len;
    const cx = startX + Math.cos(ang + bend) * len * 0.55;
    const cy = startY + Math.sin(ang + bend) * len * 0.55;
    // Slight backlit shimmer on upper-left wool fibers
    const backlit = outSide === -1 || pt.ny < -0.2;
    const col = backlit ? rimTone : rand() > 0.45 ? bodyTone : midShade;
    ctx.strokeStyle = rgba(col, params.fuzzAlpha * (backlit ? 1.15 : 0.72) * (0.48 + rand() * 0.7));
    ctx.lineWidth = Math.max(0.45, pw * (style === 'mohair' ? 0.022 : 0.015) * (0.65 + rand() * 0.75));
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(cx, cy, endX, endY);
    ctx.stroke();
  }
  ctx.restore();

  // 3) Deep inner yarn core preventing any gap inside the twist
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = deepShade;
  ctx.lineWidth = rLeg * 1.72;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3);
  ctx.stroke();
  ctx.restore();

  // 4) TRUE 3-STRAND 3D HELICAL PLY TUBES (depth-sorted back-to-front!)
  // Precompute sample points along the Bézier curve for all 3 orbiting strands
  interface PlySeg {
    px: number;
    py: number;
    nx: number;
    ny: number;
    z: number; // -1 back .. +1 front
    r: number;
    t: number;
    ply: number;
    angle: number;
    archAO: number;
    cosTheta: number;
    nx3: number;
    ny3: number;
    nz3: number;
  }

  // Slight organic per-ply shade variation (subtle twisted heather feel)
  const plyTint = [
    yarnHex,
    mixHex(yarnHex, WARM_LIGHT, 0.045 * (1 - lum * 0.4)),
    mixHex(yarnHex, SHADOW_COLOR, 0.05 * (0.6 + lum * 0.5)),
  ];

  // Collect overlapping short segments per step so plies genuinely weave over/under each other
  const segments: PlySeg[] = [];
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const pt = cubicBezier(x0, y0, x1, y1, x2, y2, x3, y3, t);
    const archAO = Math.sin(t * Math.PI); // 0 tucked under row above/below, 1 plump belly
    const slub = 1 + 0.075 * Math.sin(t * Math.PI * 3.1 + slubPhase);
    const rLocal = rLeg * slub * (0.86 + 0.16 * archAO);
    const orbitR = rLocal * params.orbitScale;
    const plyR = rLocal * params.plyRadiusScale;

    for (let ply = 0; ply < 3; ply++) {
      const theta = t * twistFreq + twistPhase + ply * ((Math.PI * 2) / 3);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta); // depth z
      const px = pt.x + pt.nx * (cosT * orbitR);
      const py = pt.y + pt.ny * (cosT * orbitR);

      // Approximate 3D surface normal pointing outward from the strand helix
      const nx3 = pt.nx * cosT * 0.85 - 0.18 * (side === -1 ? 1 : -1);
      const ny3 = pt.ny * cosT * 0.85 - 0.28 * (1 - Math.abs(sinT) * 0.3);
      const nz3 = Math.max(0.1, 0.55 + sinT * 0.45);
      const nLen = Math.hypot(nx3, ny3, nz3) || 1;

      segments.push({
        px,
        py,
        nx: pt.nx,
        ny: pt.ny,
        z: sinT,
        r: plyR,
        t,
        ply,
        angle: Math.atan2(pt.ty, pt.tx) + (twistDir * 0.42 * (0.45 + 0.55 * Math.abs(sinT))),
        archAO,
        cosTheta: cosT,
        nx3: nx3 / nLen,
        ny3: ny3 / nLen,
        nz3: nz3 / nLen,
      });
    }
  }

  // Sort back-to-front so front plies cleanly occlude rear plies and cast crisp helical crevices!
  segments.sort((a, b) => a.z - b.z);

  // Studio softbox key light from upper-left-front
  const lx = -0.56;
  const ly = -0.62;
  const lz = 0.55;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const pBase = plyTint[seg.ply]!;
    const depthFactor = seg.z * 0.5 + 0.5; // 0 rear .. 1 front

    // Wrapped matte wool Lambertian shading (soft rolloff, never harsh plastic specularity)
    const ndl = seg.nx3 * lx + seg.ny3 * ly + seg.nz3 * lz;
    const wrapped = Math.max(0, Math.min(1, (ndl + 0.62) / 1.48));
    // Deepen tucked top/bottom ends where the yarn dives under adjacent loops
    const endOcclusion = 1 - Math.pow(1 - seg.archAO, 1.75) * params.aoStrength * 0.88;
    // Slight crease darkening right where one ply tucks beneath another
    const tuckAO = 0.58 + 0.42 * depthFactor;
    const shadeVal = Math.max(0, Math.min(1, wrapped * tuckAO * endOcclusion));

    let fillCol: string;
    if (shadeVal < 0.34) fillCol = mixHex(crevice, deepShade, shadeVal / 0.34);
    else if (shadeVal < 0.62) fillCol = mixHex(deepShade, pBase, (shadeVal - 0.34) / 0.28);
    else fillCol = mixHex(pBase, litTone, (shadeVal - 0.62) / 0.38);

    // Draw dark inter-ply shadow halo underneath front-facing plies
    ctx.save();
    ctx.translate(seg.px, seg.py);
    ctx.rotate(seg.angle);
    if (seg.z > -0.15) {
      ctx.fillStyle = rgba(crevice, (0.28 + 0.22 * depthFactor) * params.aoStrength);
      ctx.beginPath();
      ctx.ellipse(0.6, 0.9, seg.r * 1.24, seg.r * 1.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Main plump cylindrical wool ply segment
    ctx.fillStyle = fillCol;
    ctx.beginPath();
    ctx.ellipse(0, 0, seg.r * 1.14, seg.r * 0.96, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft velvety wool sheen (broad low-opacity matte crown — never sharp specular dot)
    if (shadeVal > 0.52 && seg.z > 0.05 && pw >= 12) {
      const sheenAlpha = Math.min(0.45, (shadeVal - 0.48) * 0.85 * seg.archAO);
      ctx.fillStyle = rgba(rimTone, sheenAlpha);
      ctx.beginPath();
      ctx.ellipse(-seg.r * 0.14, -seg.r * 0.16, seg.r * 0.68, seg.r * 0.44, -0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5) Helical spun micro-filaments tracing along each individual ply strand (insane 6× macro detail!)
  if (pw >= 13) {
    ctx.save();
    ctx.lineCap = 'round';
    const fibersPerPly = style === 'mohair' ? 5 : 4;
    for (let ply = 0; ply < 3; ply++) {
      for (let fl = 0; fl < fibersPerPly; fl++) {
        const radialOff = ((fl / Math.max(1, fibersPerPly - 1)) - 0.5) * 0.88;
        const isLight = fl % 2 === 0;
        const fCol = isLight ? rimTone : crevice;
        ctx.strokeStyle = rgba(fCol, isLight ? 0.28 : 0.24);
        ctx.lineWidth = Math.max(0.42, pw * (style === 'mohair' ? 0.017 : 0.013));

        let drawing = false;
        ctx.beginPath();
        const fSteps = Math.max(16, Math.round(steps * 0.9));
        for (let s = 0; s <= fSteps; s++) {
          const t = s / fSteps;
          const theta = t * twistFreq + twistPhase + ply * ((Math.PI * 2) / 3);
          const sinT = Math.sin(theta);
          // Only trace filaments on the camera-facing front side of each ply!
          if (sinT < 0.08) {
            drawing = false;
            continue;
          }
          const pt = cubicBezier(x0, y0, x1, y1, x2, y2, x3, y3, t);
          const archAO = Math.sin(t * Math.PI);
          const rLocal = rLeg * (0.86 + 0.16 * archAO);
          const orbitR = rLocal * params.orbitScale;
          const plyR = rLocal * params.plyRadiusScale;
          const off = Math.cos(theta) * orbitR + radialOff * plyR;
          const fx = pt.x + pt.nx * off;
          const fy = pt.y + pt.ny * off;
          if (!drawing) {
            ctx.moveTo(fx, fy);
            drawing = true;
          } else {
            ctx.lineTo(fx, fy);
          }
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 6) Crisp delicate stray wool wisps crossing the front silhouette of the yarn
  if (style === 'mohair' || pw >= 18) {
    ctx.save();
    ctx.lineCap = 'round';
    const wisps = style === 'mohair' ? 14 : 4;
    for (let i = 0; i < wisps; i++) {
      const t = 0.12 + rand() * 0.76;
      const pt = cubicBezier(x0, y0, x1, y1, x2, y2, x3, y3, t);
      const outSide = rand() > 0.42 ? side : -side;
      const ang = Math.atan2(pt.ny * outSide, pt.nx * outSide) + (rand() - 0.5) * 1.2;
      const len = pw * (style === 'mohair' ? 0.34 : 0.14) * (0.5 + rand() * 0.9);
      const sx = pt.x + pt.nx * outSide * rLeg * (0.28 + rand() * 0.4);
      const sy = pt.y + pt.ny * outSide * rLeg * (0.28 + rand() * 0.4);
      ctx.strokeStyle = rgba(rimTone, style === 'mohair' ? 0.42 : 0.22);
      ctx.lineWidth = Math.max(0.4, pw * 0.012);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(
        sx + Math.cos(ang + 0.4) * len * 0.55,
        sy + Math.sin(ang + 0.4) * len * 0.55,
        sx + Math.cos(ang) * len,
        sy + Math.sin(ang) * len,
      );
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Cached interlocking stockinette stitch sprite (3-strand braided helical wool V).
 * Upper shoulders tuck seamlessly behind row r-1; lower V-tips nest into row r+1.
 */
export function getStitchSprite(
  pw: number,
  ph: number,
  yarnHex: string,
  style: YarnStyle,
  variant: number,
): StitchSprite {
  const v = ((variant % VARIANT_COUNT) + VARIANT_COUNT) % VARIANT_COUNT;
  const key = `${pw}x${ph}|${yarnHex.toLowerCase()}|${style}|${v}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const params = getStyleParams(style);
  const marginX = Math.max(3, Math.ceil(pw * (style === 'mohair' ? 0.48 : 0.32)));
  const marginY = Math.max(3, Math.ceil(ph * (style === 'mohair' ? 0.54 : 0.44)));
  const cv = document.createElement('canvas');
  cv.width = pw + marginX * 2;
  cv.height = ph + marginY * 2;
  const ctx = cv.getContext('2d')!;

  const seed = hash2(v * 131 + 19, yarnHex.charCodeAt(1) * 37 + yarnHex.charCodeAt(3), style.length * 887);
  const rand = mulberry32(Math.floor(seed * 1e9));
  const tintedHex = heatherTint(yarnHex, rand, params.heatherAmount);

  // Subtle organic tension variation unique to each variant
  const lean = (rand() - 0.5) * pw * 0.048;
  const bow = (rand() - 0.5) * pw * 0.045;
  const spread = 1 + (rand() - 0.5) * 0.05;
  const ox = marginX;
  const oy = marginY;

  // Soft radial wool backing under this stitch (replaces harsh square cell fillRect!)
  const backGrad = ctx.createRadialGradient(
    ox + pw * 0.5,
    oy + ph * 0.48,
    pw * 0.08,
    ox + pw * 0.5,
    oy + ph * 0.48,
    pw * 0.72,
  );
  const backDark = mixHex(tintedHex, SHADOW_COLOR, 0.72);
  backGrad.addColorStop(0, rgba(backDark, 0.65));
  backGrad.addColorStop(1, rgba(backDark, 0));
  ctx.fillStyle = backGrad;
  ctx.fillRect(0, 0, cv.width, cv.height);

  // True interlocking stockinette loop topology:
  // Upper shoulders curve up behind row r-1; lower V-tips plunge down into row r+1!
  const leftCurve: [number, number, number, number, number, number, number, number] = [
    ox + pw * (0.21 - 0.01 * spread) + lean * 0.4,
    oy - ph * 0.12,
    ox + pw * (0.055 * spread) + bow,
    oy + ph * 0.24,
    ox + pw * 0.2 + lean * 0.6,
    oy + ph * 0.7,
    ox + pw * 0.478 + lean,
    oy + ph * 1.15,
  ];
  const rightCurve: [number, number, number, number, number, number, number, number] = [
    ox + pw * (0.79 + 0.01 * spread) + lean * 0.4,
    oy - ph * 0.12,
    ox + pw * (1 - 0.055 * spread) - bow,
    oy + ph * 0.24,
    ox + pw * 0.8 + lean * 0.6,
    oy + ph * 0.7,
    ox + pw * 0.522 + lean,
    oy + ph * 1.15,
  ];

  // Deep center V-cleft AO pocket nestled between the two legs
  const cleftGrad = ctx.createRadialGradient(
    ox + pw * 0.5,
    oy + ph * 0.36,
    pw * 0.02,
    ox + pw * 0.5,
    oy + ph * 0.46,
    pw * 0.38,
  );
  cleftGrad.addColorStop(0, rgba(SHADOW_COLOR, 0.58));
  cleftGrad.addColorStop(0.6, rgba(SHADOW_COLOR, 0.22));
  cleftGrad.addColorStop(1, rgba(SHADOW_COLOR, 0));
  ctx.fillStyle = cleftGrad;
  ctx.fillRect(ox, oy - ph * 0.15, pw, ph * 1.3);

  // Subtle head shadow under row r-1's V-tip peeking into the top center
  drawHelicalYarnLeg(ctx, leftCurve, pw, tintedHex, style, -1, rand);

  // Realistic contact seam shadow where the right leg kisses the left leg at the V-tip
  ctx.save();
  ctx.strokeStyle = rgba(SHADOW_COLOR, 0.46);
  ctx.lineWidth = Math.max(1, pw * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ox + pw * 0.492 + lean, oy + ph * 0.62);
  ctx.lineTo(ox + pw * 0.498 + lean, oy + ph * 1.1);
  ctx.stroke();
  ctx.restore();

  drawHelicalYarnLeg(ctx, rightCurve, pw, tintedHex, style, 1, rand);

  // Soft cast shadow beneath the stitch's V-tip (naturally shadows row r+1's shoulders!)
  const tipShadow = ctx.createRadialGradient(
    ox + pw * 0.5 + lean,
    oy + ph * 1.06,
    pw * 0.02,
    ox + pw * 0.5 + lean,
    oy + ph * 1.08,
    pw * 0.36,
  );
  tipShadow.addColorStop(0, rgba(SHADOW_COLOR, 0.38));
  tipShadow.addColorStop(1, rgba(SHADOW_COLOR, 0));
  ctx.fillStyle = tipShadow;
  ctx.fillRect(ox, oy + ph * 0.72, pw, ph * 0.65);

  const sprite: StitchSprite = { canvas: cv, marginX, marginY, pw, ph };
  if (spriteCache.size > 1100) spriteCache.clear();
  spriteCache.set(key, sprite);
  return sprite;
}

/** Cached realistic horizontal 3-ply twisted purl bump sprite (rib-knit valleys & collar interior). */
export function getPurlSprite(
  pw: number,
  ph: number,
  yarnHex: string,
  style: YarnStyle,
  variant: number,
): StitchSprite {
  const v = ((variant % VARIANT_COUNT) + VARIANT_COUNT) % VARIANT_COUNT;
  const key = `${pw}x${ph}|${yarnHex.toLowerCase()}|${style}|${v}`;
  const cached = purlCache.get(key);
  if (cached) return cached;

  const marginX = Math.max(2, Math.ceil(pw * 0.36));
  const marginY = Math.max(2, Math.ceil(ph * 0.42));
  const cv = document.createElement('canvas');
  cv.width = pw + marginX * 2;
  cv.height = ph + marginY * 2;
  const ctx = cv.getContext('2d')!;

  const seed = hash2(v * 67 + 11, yarnHex.charCodeAt(2) * 47, style.length * 431);
  const rand = mulberry32(Math.floor(seed * 1e9));
  const recessedBase = mixHex(yarnHex, SHADOW_COLOR, 0.16);
  const tinted = heatherTint(recessedBase, rand, 0.045);

  const ox = marginX;
  const oy = marginY;
  // Wavy horizontal collar-bump characteristic of a real purl stitch
  const bumpCurve: [number, number, number, number, number, number, number, number] = [
    ox - pw * 0.08,
    oy + ph * 0.34 + (rand() - 0.5) * ph * 0.04,
    ox + pw * 0.24,
    oy + ph * 0.82,
    ox + pw * 0.76,
    oy + ph * 0.82,
    ox + pw * 1.08,
    oy + ph * 0.34 + (rand() - 0.5) * ph * 0.04,
  ];
  drawHelicalYarnLeg(ctx, bumpCurve, pw * 0.96, tinted, style, 1, rand);

  const sprite: StitchSprite = { canvas: cv, marginX, marginY, pw, ph };
  if (purlCache.size > 480) purlCache.clear();
  purlCache.set(key, sprite);
  return sprite;
}

/** Tileable ultra-fine soft wool fiber grain overlay. */
export function getWoolGrainCanvas(size = 180): HTMLCanvasElement {
  const cached = grainCache.get(size);
  if (cached) return cached;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = mulberry32(424242);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rand() > 0.5 ? 255 : 22;
    const a = Math.floor(rand() * 15);
    img.data[i] = v;
    img.data[i + 1] = v === 255 ? 248 : 16;
    img.data[i + 2] = v === 255 ? 236 : 10;
    img.data[i + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  // Subtle micro-fibers scattered across wool surface
  ctx.lineCap = 'round';
  for (let i = 0; i < 85; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const ang = rand() * Math.PI * 2;
    const len = 3 + rand() * 9;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,250,240,0.075)' : 'rgba(28,18,10,0.06)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(ang + 0.4) * len * 0.5,
      y + Math.sin(ang + 0.4) * len * 0.5,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len,
    );
    ctx.stroke();
  }
  grainCache.set(size, cv);
  return cv;
}

/**
 * Render an interlocking grid of 3-strand helical stockinette stitches onto a Canvas.
 * Uses soft radial color valleys (no hard square grid bleed!) and subtle organic
 * hand-knit tension waves so rows gently breathe like real wool fabric.
 */
export function renderStockinetteGridCanvas(
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  getHex: (r: number, c: number) => string,
  baseYarn: string,
  style: YarnStyle,
): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(cols * pw));
  cv.height = Math.max(1, Math.round(rows * ph));
  const ctx = cv.getContext('2d')!;
  const params = getStyleParams(style);

  // Deep shadow valley beneath the knit mesh
  ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.78);
  ctx.fillRect(0, 0, cv.width, cv.height);

  // Soft diffused yarn-color bleed underneath neighboring cells (NO harsh square cell boxes!)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hex = getHex(r, c);
      const cx = (c + 0.5) * pw;
      const cy = (r + 0.5) * ph;
      const g = ctx.createRadialGradient(cx, cy, pw * 0.05, cx, cy, pw * 0.85);
      const deep = mixHex(hex, SHADOW_COLOR, 0.58);
      g.addColorStop(0, rgba(deep, 0.85));
      g.addColorStop(1, rgba(deep, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - pw * 0.85, cy - ph * 0.85, pw * 1.7, ph * 1.7);
    }
  }

  // Sprite bank per color for instant draw passes
  const bankMap = new Map<string, StitchSprite[]>();
  const getBank = (hex: string): StitchSprite[] => {
    const k = hex.toLowerCase();
    let bank = bankMap.get(k);
    if (!bank) {
      bank = [];
      for (let v = 0; v < VARIANT_COUNT; v++) bank.push(getStitchSprite(pw, ph, hex, style, v));
      bankMap.set(k, bank);
    }
    return bank;
  };

  // Draw bottom-to-top so row r's V-tips physically layer over the shoulders of row r+1
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = 0; c < cols; c++) {
      const hex = getHex(r, c);
      const bank = getBank(hex);
      const vIdx = Math.floor(hash2(r, c, 919) * VARIANT_COUNT);
      const sp = bank[vIdx]!;
      // Subtle organic hand-knit tension breathing wave + microscopic cell jitter
      const waveX = Math.sin(r * 0.55 + c * 0.25) * pw * 0.022;
      const waveY = Math.cos(c * 0.45 + r * 0.3) * ph * 0.02;
      const jx = (hash2(r, c, 17) - 0.5) * pw * params.jitter * 2 + waveX;
      const jy = (hash2(r, c, 41) - 0.5) * ph * params.jitter * 2 + waveY;
      ctx.drawImage(sp.canvas, c * pw - sp.marginX + jx, r * ph - sp.marginY + jy);
    }
  }

  // Subtle textile wool micro-grain unifying all stitches
  const grain = ctx.createPattern(getWoolGrainCanvas(180), 'repeat');
  if (grain) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.restore();
  }

  return cv;
}

/**
 * Render realistic rib-knit fabric (1×1, 2×2, or 3×2 — deeply recessed purl valleys + protruding 3-ply knit ribs).
 */
export function renderRibFabricCanvas(
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  baseYarn: string,
  style: YarnStyle,
  ribType: '1x1' | '2x2' | '3x2' = '1x1',
): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(cols * pw));
  cv.height = Math.max(1, Math.round(rows * ph));
  const ctx = cv.getContext('2d')!;

  const kCount = ribType === '3x2' ? 3 : ribType === '2x2' ? 2 : 1;
  const pCount = ribType === '1x1' ? 1 : 2;
  const period = kCount + pCount;
  const isKnitCol = (c: number) => (c % period) < kCount;

  ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.76);
  ctx.fillRect(0, 0, cv.width, cv.height);

  // Deep undulating background rib troughs
  for (let c = 0; c < cols; c++) {
    const isKnit = isKnitCol(c);
    const x = c * pw;
    if (isKnit) {
      const grad = ctx.createLinearGradient(x, 0, x + pw, 0);
      grad.addColorStop(0, mixHex(baseYarn, SHADOW_COLOR, 0.44));
      grad.addColorStop(0.5, mixHex(baseYarn, SHADOW_COLOR, 0.14));
      grad.addColorStop(1, mixHex(baseYarn, SHADOW_COLOR, 0.46));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.7);
    }
    ctx.fillRect(x, 0, pw + 0.5, cv.height);
  }

  // Draw recessed purl columns first
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = 0; c < cols; c++) {
      if (isKnitCol(c)) continue;
      const vIdx = Math.floor(hash2(r, c, 211) * VARIANT_COUNT);
      const sp = getPurlSprite(pw, ph, baseYarn, style, vIdx);
      ctx.drawImage(sp.canvas, c * pw - sp.marginX, r * ph - sp.marginY);
    }
  }

  // Strong valley ambient occlusion beside each protruding knit column
  for (let c = 0; c < cols; c++) {
    if (isKnitCol(c)) continue;
    const x = c * pw;
    const vg = ctx.createLinearGradient(x, 0, x + pw, 0);
    vg.addColorStop(0, rgba(SHADOW_COLOR, 0.54));
    vg.addColorStop(0.28, rgba(SHADOW_COLOR, 0.18));
    vg.addColorStop(0.72, rgba(SHADOW_COLOR, 0.2));
    vg.addColorStop(1, rgba(SHADOW_COLOR, 0.56));
    ctx.fillStyle = vg;
    ctx.fillRect(x, 0, pw, cv.height);
  }

  // Draw protruding 3-ply knit ribs on top
  const raisedBase = mixHex(baseYarn, WARM_LIGHT, 0.08);
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = 0; c < cols; c++) {
      if (!isKnitCol(c)) continue;
      const vIdx = Math.floor(hash2(r, c, 503) * VARIANT_COUNT);
      const sp = getStitchSprite(pw, ph, raisedBase, style, vIdx);
      const jy = (hash2(r, c, 73) - 0.5) * ph * 0.025;
      ctx.drawImage(sp.canvas, c * pw - sp.marginX, r * ph - sp.marginY + jy);
    }
  }

  // Subtle sunlit rib crest line
  for (let c = 0; c < cols; c++) {
    if (!isKnitCol(c)) continue;
    const x = c * pw;
    const rg = ctx.createLinearGradient(x, 0, x + pw, 0);
    rg.addColorStop(0, 'rgba(255,250,240,0)');
    rg.addColorStop(0.42, 'rgba(255,250,240,0.14)');
    rg.addColorStop(1, 'rgba(255,250,240,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x, 0, pw, cv.height);
  }

  const grain = ctx.createPattern(getWoolGrainCanvas(180), 'repeat');
  if (grain) {
    ctx.save();
    ctx.globalAlpha = 0.58;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.restore();
  }

  return cv;
}

/**
 * Render an ultra-fluffy radiating wool pom-pom with crimped/wavy multi-tone yarn tufts,
 * deep core occlusion, sunlit top-left crown, and delicate backlit halo wisps.
 */
export function renderPomPomCanvas(radiusPx: number, baseYarn: string, style: YarnStyle): HTMLCanvasElement {
  const pad = Math.ceil(radiusPx * 0.46);
  const size = Math.ceil((radiusPx + pad) * 2);
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const rand = mulberry32(99123 + baseYarn.charCodeAt(1) * 97);
  const deep = mixHex(baseYarn, SHADOW_COLOR, 0.62);
  const shade = mixHex(baseYarn, SHADOW_COLOR, 0.34);
  const mid = baseYarn;
  const light = mixHex(baseYarn, WARM_LIGHT, 0.36);
  const rim = mixHex(baseYarn, WARM_LIGHT, 0.58);

  // Soft fuzzy inner ball core
  const core = ctx.createRadialGradient(
    cx - radiusPx * 0.28,
    cy - radiusPx * 0.3,
    radiusPx * 0.08,
    cx,
    cy,
    radiusPx * 1.06,
  );
  core.addColorStop(0, mid);
  core.addColorStop(0.55, shade);
  core.addColorStop(1, rgba(deep, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, radiusPx * 1.06, 0, Math.PI * 2);
  ctx.fill();

  const strandCount = style === 'mohair' ? 440 : style === 'chunky' ? 260 : 360;
  const baseThick = radiusPx * (style === 'chunky' ? 0.14 : style === 'mohair' ? 0.08 : 0.105);

  for (let i = 0; i < strandCount; i++) {
    const progress = i / strandCount;
    const angle = rand() * Math.PI * 2;
    const startDist = radiusPx * (0.04 + Math.pow(rand(), 0.72) * 0.3);
    const len = radiusPx * (0.56 + rand() * (style === 'mohair' ? 0.58 : 0.44));
    const sx = cx + Math.cos(angle) * startDist;
    const sy = cy + Math.sin(angle) * startDist;

    // Crimped / softly wavy wool tuft curve (instead of rigid straight hair!)
    const wave1 = (rand() - 0.5) * 0.48;
    const wave2 = -wave1 * (0.55 + rand() * 0.5);
    const c1x = cx + Math.cos(angle + wave1 * 0.5) * (startDist + len * 0.36);
    const c1y = cy + Math.sin(angle + wave1 * 0.5) * (startDist + len * 0.36);
    const c2x = cx + Math.cos(angle + wave2 * 0.55) * (startDist + len * 0.72);
    const c2y = cy + Math.sin(angle + wave2 * 0.55) * (startDist + len * 0.72);
    const ex = cx + Math.cos(angle + wave1 * 0.18) * (startDist + len);
    const ey = cy + Math.sin(angle + wave1 * 0.18) * (startDist + len);

    const dirLight = (Math.cos(angle) * -0.62 + Math.sin(angle) * -0.74) * 0.5 + 0.5;
    const lumFactor = Math.max(0, Math.min(1, progress * 0.52 + dirLight * 0.54 - 0.08 + (rand() - 0.5) * 0.12));

    let col: string;
    if (lumFactor < 0.34) col = mixHex(deep, shade, lumFactor / 0.34);
    else if (lumFactor < 0.7) col = mixHex(shade, mid, (lumFactor - 0.34) / 0.36);
    else col = mixHex(mid, light, (lumFactor - 0.7) / 0.3);

    const thick = baseThick * (0.64 + rand() * 0.58);
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(deep, 0.28 + (1 - progress) * 0.26);
    ctx.lineWidth = thick * 1.24;
    ctx.beginPath();
    ctx.moveTo(sx + 1, sy + 1.5);
    ctx.bezierCurveTo(c1x + 1, c1y + 1.5, c2x + 1, c2y + 1.5, ex + 1, ey + 1.5);
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
    ctx.stroke();

    // Subtle twisted highlight on sunlit outer tuft ends
    if (lumFactor > 0.42 && rand() > 0.2) {
      ctx.strokeStyle = rgba(mixHex(col, rim, 0.58), 0.46);
      ctx.lineWidth = thick * 0.32;
      ctx.beginPath();
      ctx.moveTo(c2x, c2y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
  }

  // Abundant sunlit stray halo wisps framing the pom-pom
  const wispCount = style === 'mohair' ? 170 : 88;
  ctx.lineCap = 'round';
  for (let i = 0; i < wispCount; i++) {
    const angle = rand() * Math.PI * 2;
    const r0 = radiusPx * (0.72 + rand() * 0.26);
    const len = radiusPx * (0.14 + rand() * (style === 'mohair' ? 0.42 : 0.25));
    const sx = cx + Math.cos(angle) * r0;
    const sy = cy + Math.sin(angle) * r0;
    const ex = cx + Math.cos(angle + (rand() - 0.5) * 0.48) * (r0 + len);
    const ey = cy + Math.sin(angle + (rand() - 0.5) * 0.48) * (r0 + len);
    const isTopLeft = Math.cos(angle) * -0.6 + Math.sin(angle) * -0.7 > 0;
    ctx.strokeStyle = rgba(isTopLeft ? rim : mid, (isTopLeft ? 0.42 : 0.24) + rand() * 0.2);
    ctx.lineWidth = Math.max(0.55, radiusPx * 0.016);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(
      (sx + ex) / 2 + (rand() - 0.5) * 6,
      (sy + ey) / 2 + (rand() - 0.5) * 6,
      ex,
      ey,
    );
    ctx.stroke();
  }

  ctx.globalCompositeOperation = 'source-atop';
  const aoGrad = ctx.createRadialGradient(
    cx - radiusPx * 0.28,
    cy - radiusPx * 0.34,
    radiusPx * 0.2,
    cx,
    cy,
    radiusPx * 1.18,
  );
  aoGrad.addColorStop(0, 'rgba(255,250,238,0.16)');
  aoGrad.addColorStop(0.56, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, rgba(deep, 0.48));
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  return cv;
}

/** Recommended stitch resolution for live editing vs full-screen macro inspection. */
export function knitPxPerStitch(maxSide: number, quality: 'live' | 'modal'): number {
  const target = quality === 'modal' ? 1480 : 880;
  return Math.max(quality === 'modal' ? 16 : 11, Math.min(quality === 'modal' ? 50 : 34, Math.floor(target / Math.max(1, maxSide))));
}

/** Renders a chart alone as a stockinette stitch tile PNG data URL. */
export function renderStitchTile(doc: ChartRecord, pxPerStitch: number, style: YarnStyle = 'merino', baseYarn = KNIT_BASE_YARN): string {
  if (typeof document === 'undefined') return '';
  const ph = Math.max(8, Math.round(pxPerStitch));
  const pw = Math.round(ph * STITCH_ASPECT);
  const cv = renderStockinetteGridCanvas(
    doc.width,
    doc.height,
    pw,
    ph,
    (r, c) => {
      const idx = doc.cells[r]?.[c] ?? -1;
      return idx >= 0 && idx < doc.palette.length ? doc.palette[idx]!.hex : baseYarn;
    },
    baseYarn,
    style,
  );
  return cv.toDataURL('image/png');
}
