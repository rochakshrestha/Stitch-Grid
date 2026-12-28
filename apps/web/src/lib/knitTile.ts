import {
  DEFAULT_KNIT_SHADER_PARAMS,
  clampKnitShaderParams,
  type ChartRecord,
  type KnitShaderParams,
} from '@stitchgrid/core';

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

/** Classic stockinette stitch width / height ratio (real knitted V-columns are taller than wide). */
export const STITCH_ASPECT = 0.82;

/**
 * Photo-calibrated 1×1 rib shader parameters (tuned from real folded beanie macro photos
 * IMG_3597–IMG_3605). Exportable as plain JSON so the same look can be reused in other apps.
 */
export interface RibShaderParams {
  /** Horizontal compression of raised knit V-columns inside each rib column (narrower = tighter sculpted rib). */
  ridgeWidthRatio: number;
  /** Depth of recessed same-hue purl shadow troughs between raised knit columns (0..1). */
  valleyDepth: number;
  /** Side-wall ambient occlusion cast by each raised knit column onto adjacent purl grooves (0..1). */
  wallAo: number;
  /** Warm upper-left directional crest sheen along each protruding rib ridge (0..0.4). */
  crestHighlight: number;
  /** Subtle organic vertical tension breathing along each column (0..0.06). */
  tensionJitter: number;
  /** Gentle diagonal ply asymmetry matching real S/Z-spun wool ribs (0..0.15). */
  twistSkew: number;
  /** Bottom folded edge rounding & pillowy cast-on shadow strength (0..0.6). */
  foldShadow: number;
  /** Brushed wool fiber micro-grain opacity across the rib surface (0..1). */
  grainAlpha: number;
  /** Extra slight yarn lightening on raised knit ridges vs recessed valleys. */
  ridgeLift: number;
}

export const DEFAULT_RIB_CALIBRATION: RibShaderParams = {
  ridgeWidthRatio: 1.06,
  valleyDepth: 0.78,
  wallAo: 0.68,
  crestHighlight: 0.17,
  tensionJitter: 0.028,
  twistSkew: 0.075,
  foldShadow: 0.36,
  grainAlpha: 0.74,
  ridgeLift: 0.09,
};

export function getActiveRibCalibration(): RibShaderParams {
  return DEFAULT_RIB_CALIBRATION;
}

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

/**
 * Deepen a yarn color while preserving its hue (real wool shadows stay blue on blue,
 * warm taupe on cream, ochre on yellow — never muddy brown-black).
 */
function deepenYarn(hex: string, amount: number): string {
  const t = Math.max(0, Math.min(0.95, amount));
  const [r, g, b] = hexToRgb(hex);
  const scale = 1 - t * 0.78;
  // Tiny cool ambient fill keeps shadows clean and velvety like daylight wool
  return rgbToHex(
    r * scale * 0.94 + 12 * t * 0.25,
    g * scale * 0.93 + 12 * t * 0.25,
    b * scale * 0.96 + 18 * t * 0.25,
  );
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
  valleyDarkness: number;
  colorworkBleed: number;
  stitchAspect: number;
}

let activeCalibration: KnitShaderParams | null = null;
let calibrationVersion = 0;
const calibrationListeners = new Set<() => void>();

export function getActiveKnitCalibration(): KnitShaderParams {
  return activeCalibration ?? DEFAULT_KNIT_SHADER_PARAMS;
}

export function getActiveStitchAspect(): number {
  return (activeCalibration ?? DEFAULT_KNIT_SHADER_PARAMS).stitchAspect || STITCH_ASPECT;
}

export function getKnitCalibrationVersion(): number {
  return calibrationVersion;
}

export function subscribeKnitCalibration(listener: () => void): () => void {
  calibrationListeners.add(listener);
  return () => {
    calibrationListeners.delete(listener);
  };
}

function calibrationKey(params: KnitShaderParams): string {
  return [
    params.legRadius,
    params.plyCount,
    params.plyRadiusScale,
    params.orbitScale,
    params.fuzzCount,
    params.fuzzLength,
    params.fuzzAlpha,
    params.aoStrength,
    params.highlightStrength,
    params.rimSheen,
    params.heatherAmount,
    params.jitter,
    params.valleyDarkness,
    params.colorworkBleed,
    params.stitchAspect,
  ]
    .map((n) => Math.round(n * 1000))
    .join(',');
}

/**
 * Apply or clear the global photo-calibrated stockinette shader parameters.
 * Invalidates cached stitch sprites so live knit previews refresh immediately.
 */
export function setActiveKnitCalibration(params: KnitShaderParams | null): void {
  const next = params ? clampKnitShaderParams(params) : null;
  const prevKey = activeCalibration ? calibrationKey(activeCalibration) : 'default';
  const nextKey = next ? calibrationKey(next) : 'default';
  if (prevKey === nextKey) return;
  activeCalibration = next;
  calibrationVersion++;
  spriteCache.clear();
  purlCache.clear();
  for (const fn of calibrationListeners) fn();
}

function getStyleParams(style: YarnStyle, override?: KnitShaderParams): StyleParams {
  const base = override ? clampKnitShaderParams(override) : getActiveKnitCalibration();
  switch (style) {
    case 'chunky':
      return {
        legRadius: Math.min(0.36, base.legRadius * 1.13),
        plyCount: Math.max(0.8, base.plyCount * 0.8),
        plyRadiusScale: Math.min(0.68, base.plyRadiusScale * 1.04),
        orbitScale: Math.min(0.75, base.orbitScale * 1.04),
        fuzzCount: Math.min(70, Math.round(base.fuzzCount * 1.22)),
        fuzzLength: Math.min(0.5, base.fuzzLength * 1.3),
        fuzzAlpha: Math.min(0.6, base.fuzzAlpha * 1.2),
        aoStrength: Math.min(0.9, base.aoStrength * 1.15),
        highlightStrength: Math.min(0.55, base.highlightStrength * 1.08),
        rimSheen: Math.min(0.6, base.rimSheen * 0.88),
        heatherAmount: Math.min(0.14, base.heatherAmount * 1.18),
        jitter: Math.min(0.045, base.jitter * 1.3),
        valleyDarkness: Math.min(0.85, base.valleyDarkness * 1.05),
        colorworkBleed: Math.min(0.55, base.colorworkBleed * 1.15),
        stitchAspect: base.stitchAspect,
      };
    case 'mohair':
      return {
        legRadius: Math.min(0.36, base.legRadius * 1.04),
        plyCount: Math.max(0.8, base.plyCount * 0.74),
        plyRadiusScale: Math.min(0.68, base.plyRadiusScale * 1.08),
        orbitScale: Math.max(0.28, base.orbitScale * 0.82),
        fuzzCount: Math.min(70, Math.max(36, Math.round(base.fuzzCount * 2.5))),
        fuzzLength: Math.min(0.5, Math.max(0.28, base.fuzzLength * 2.2)),
        fuzzAlpha: Math.min(0.6, Math.max(0.34, base.fuzzAlpha * 1.5)),
        aoStrength: Math.max(0.15, base.aoStrength * 0.8),
        highlightStrength: Math.max(0.05, base.highlightStrength * 0.84),
        rimSheen: Math.min(0.6, base.rimSheen * 1.3),
        heatherAmount: Math.min(0.14, base.heatherAmount * 1.5),
        jitter: Math.min(0.045, base.jitter * 1.65),
        valleyDarkness: Math.max(0.1, base.valleyDarkness * 0.82),
        colorworkBleed: Math.min(0.55, Math.max(0.28, base.colorworkBleed * 1.65)),
        stitchAspect: base.stitchAspect,
      };
    case 'merino':
    default:
      return { ...base };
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
 * Draw one crisp, plump, twisted wool yarn leg along a cubic Bézier curve.
 * Uses a smooth tapered capsule clip (zero beaded blobs or smeared shadow halos),
 * cylindrical matte wool shading, opposite-angled diagonal spun-ply creases
 * (matching real stockinette rope twist in IMG_3594), micro-filaments, and soft wool wisps.
 */
function drawHelicalYarnLeg(
  ctx: CanvasRenderingContext2D,
  curve: readonly [number, number, number, number, number, number, number, number],
  pw: number,
  yarnHex: string,
  style: YarnStyle,
  side: -1 | 1,
  rand: () => number,
  overrideParams?: KnitShaderParams,
) {
  const params = getStyleParams(style, overrideParams);
  const lum = luminance(yarnHex);
  const crevice = deepenYarn(yarnHex, Math.min(0.84, 0.56 + lum * 0.14));
  const deepShade = deepenYarn(yarnHex, Math.min(0.68, 0.38 + lum * 0.12));
  const midShade = deepenYarn(yarnHex, Math.min(0.42, 0.18 + lum * 0.08));
  const bodyTone = yarnHex;
  const litTone = mixHex(yarnHex, WARM_LIGHT, params.highlightStrength * (0.95 - lum * 0.38) + 0.06);
  const rimTone = mixHex(yarnHex, WARM_LIGHT, params.rimSheen * (1.0 - lum * 0.34) + 0.11);

  const [x0, y0, x1, y1, x2, y2, x3, y3] = curve;
  // Crisp narrow leg half-width so two legs + center V-cleft + column trenches read clearly at every zoom!
  const legHW = pw * (style === 'chunky' ? 0.175 : 0.152) * (0.95 + rand() * 0.1);
  const steps = Math.max(14, Math.min(44, Math.round(pw * 1.1)));
  const slubPhase = rand() * Math.PI * 2;
  const twistOffset = rand() * Math.PI;
  const samples: Array<{ x: number; y: number; tx: number; ty: number; nx: number; ny: number; hw: number; t: number }> = [];

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const pt = cubicBezier(x0, y0, x1, y1, x2, y2, x3, y3, t);
    // Natural stockinette taper: slightly tucked at top, plump upper belly, tapered sharp V-tip at bottom
    const arch = 0.78 + 0.3 * Math.sin(t * Math.PI * 0.92 + 0.12);
    const tipTaper = t > 0.72 ? 1 - (t - 0.72) * 0.85 : 1;
    const slub = 1 + 0.045 * Math.sin(t * Math.PI * 2.8 + slubPhase);
    samples.push({ ...pt, hw: legHW * arch * tipTaper * slub, t });
  }

  const traceCapsule = (offsetX = 0, offsetY = 0, widthScale = 1) => {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const p = samples[i]!;
      const px = p.x + offsetX + p.nx * p.hw * widthScale;
      const py = p.y + offsetY + p.ny * p.hw * widthScale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const p = samples[i]!;
      ctx.lineTo(p.x + offsetX - p.nx * p.hw * widthScale, p.y + offsetY - p.ny * p.hw * widthScale);
    }
    ctx.closePath();
  };

  // 1) Back halo wisps (delicate stray wool fibers peeking into adjacent seams / contrasting colors)
  const backFuzz = Math.max(0, Math.min(20, Math.round(params.fuzzCount * (style === 'mohair' ? 0.9 : 0.34))));
  if (backFuzz > 0 && pw >= 11) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let f = 0; f < backFuzz; f++) {
      const idx = 1 + Math.floor(rand() * Math.max(1, steps - 2));
      const p = samples[idx]!;
      const outSide = rand() > 0.38 ? side : -side;
      const sx = p.x + p.nx * outSide * p.hw * (0.65 + rand() * 0.25);
      const sy = p.y + p.ny * outSide * p.hw * (0.65 + rand() * 0.25);
      const ang = Math.atan2(p.ny * outSide, p.nx * outSide) + (rand() - 0.5) * 1.45;
      const len = pw * params.fuzzLength * (0.4 + rand() * 0.9);
      const bend = (rand() - 0.5) * 1.1;
      ctx.strokeStyle = rgba(outSide === -1 ? rimTone : bodyTone, Math.min(0.45, params.fuzzAlpha * (0.55 + rand() * 0.55)));
      ctx.lineWidth = Math.max(0.42, pw * (style === 'mohair' ? 0.02 : 0.013));
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(
        sx + Math.cos(ang + bend) * len * 0.55,
        sy + Math.sin(ang + bend) * len * 0.55,
        sx + Math.cos(ang) * len,
        sy + Math.sin(ang) * len,
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2) Tight local contact shadow directly beneath this leg (never smears across the stitch!)
  ctx.save();
  traceCapsule(pw * 0.025, pw * 0.038, 1.1);
  ctx.fillStyle = rgba(crevice, 0.42 * params.aoStrength + 0.14);
  ctx.fill();
  ctx.restore();

  // 3) Smooth tapered cylindrical yarn body (clipped so shading & twist grooves stay razor sharp!)
  ctx.save();
  traceCapsule(0, 0, 1);
  ctx.fillStyle = midShade;
  ctx.fill();
  ctx.clip();

  // Cross-tube matte cylindrical shading: consistent upper-left daylight on BOTH legs!
  // For vertical legs running top→bottom, +n points LEFT (lit side) and -n points RIGHT (shadow side).
  const isHorizontal = Math.abs(x3 - x0) > Math.abs(y3 - y0) * 1.4;
  const lightSign = isHorizontal ? -1 : 1;
  const ribbons: Array<{ frac: number; width: number; color: string; alpha: number }> = [
    { frac: -0.76 * lightSign, width: 0.62, color: deepShade, alpha: 0.78 },
    { frac: 0.76 * lightSign, width: 0.56, color: midShade, alpha: 0.55 },
    { frac: -0.26 * lightSign, width: 0.88, color: bodyTone, alpha: 0.94 },
    { frac: 0.18 * lightSign, width: 0.92, color: bodyTone, alpha: 0.98 },
    { frac: 0.28 * lightSign, width: 0.56, color: litTone, alpha: 0.84 },
    { frac: 0.42 * lightSign, width: 0.26, color: rimTone, alpha: 0.46 },
  ];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const rib of ribbons) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const p = samples[i]!;
      const rx = p.x + p.nx * p.hw * rib.frac;
      const ry = p.y + p.ny * p.hw * rib.frac;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.strokeStyle = rgba(rib.color, rib.alpha);
    ctx.lineWidth = legHW * rib.width;
    ctx.stroke();
  }

  // 4) Soft diagonal spun-ply twist ridges wrapping across the leg (opposite slope on left vs right leg!)
  const twistCount = Math.max(2, Math.min(5, Math.round(params.plyCount * 1.85 + 0.5)));
  const slant = side === -1 ? 1 : -1;
  ctx.lineCap = 'round';
  for (let k = 0; k < twistCount + 1; k++) {
    const tCenter = (k + 0.28 + 0.12 * Math.sin(twistOffset + k * 1.7)) / (twistCount + 0.3);
    const idx = Math.max(1, Math.min(steps - 1, Math.round(tCenter * steps)));
    const p = samples[idx]!;
    const skew = p.hw * 0.68 * slant;

    // Soft inter-ply twist groove
    ctx.strokeStyle = rgba(crevice, 0.24 + params.aoStrength * 0.22);
    ctx.lineWidth = Math.max(0.65, legHW * 0.3);
    ctx.beginPath();
    ctx.moveTo(p.x - p.nx * p.hw * 1.2 - p.tx * skew, p.y - p.ny * p.hw * 1.2 - p.ty * skew);
    ctx.quadraticCurveTo(
      p.x + p.tx * (skew * 0.16),
      p.y + p.ty * (skew * 0.16),
      p.x + p.nx * p.hw * 1.2 + p.tx * skew,
      p.y + p.ny * p.hw * 1.2 + p.ty * skew,
    );
    ctx.stroke();

    // Paired plush lit wool ply ridge directly beside the groove
    ctx.strokeStyle = rgba(litTone, 0.26 + params.highlightStrength * 0.68);
    ctx.lineWidth = Math.max(0.6, legHW * 0.28);
    const ridgeShift = p.hw * 0.28;
    ctx.beginPath();
    ctx.moveTo(
      p.x - p.nx * p.hw * 1.15 - p.tx * (skew + ridgeShift),
      p.y - p.ny * p.hw * 1.15 - p.ty * (skew + ridgeShift),
    );
    ctx.quadraticCurveTo(
      p.x + p.tx * (skew * 0.16 - ridgeShift),
      p.y + p.ty * (skew * 0.16 - ridgeShift),
      p.x + p.nx * p.hw * 1.15 + p.tx * (skew - ridgeShift),
      p.y + p.ny * p.hw * 1.15 + p.ty * (skew - ridgeShift),
    );
    ctx.stroke();
  }

  // 5) Subtle spun micro-filaments gliding diagonally along the yarn crown (visible even in live previews!)
  if (pw >= 12) {
    const filamentCount = pw >= 22 ? 5 : 3;
    for (let fl = 0; fl < filamentCount; fl++) {
      const fNorm = filamentCount === 1 ? 0 : (fl / (filamentCount - 1)) * 2 - 1;
      const fOff = fNorm * 0.44;
      const isLit = fl === Math.floor(filamentCount / 2) || (filamentCount === 5 && fl === 1);
      ctx.strokeStyle = rgba(isLit ? rimTone : deepShade, isLit ? (pw >= 22 ? 0.3 : 0.25) : 0.17);
      ctx.lineWidth = Math.max(0.42, pw * (pw >= 22 ? 0.013 : 0.015));
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const p = samples[i]!;
        const wave = Math.sin(p.t * Math.PI * (twistCount + 1) + fl * 1.8) * 0.18;
        const fx = p.x + p.nx * p.hw * (fOff + wave);
        const fy = p.y + p.ny * p.hw * (fOff + wave);
        if (i === 0) ctx.moveTo(fx, fy);
        else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
    }
  }

  // 6) Gentle top & bottom tuck shading where the yarn dives under adjacent loops
  const topFade = ctx.createLinearGradient(x0, y0, x0 + (x3 - x0) * 0.28, y0 + (y3 - y0) * 0.28);
  topFade.addColorStop(0, rgba(crevice, 0.32 + params.aoStrength * 0.24));
  topFade.addColorStop(1, rgba(crevice, 0));
  ctx.fillStyle = topFade;
  ctx.fillRect(Math.min(x0, x3) - legHW * 3, Math.min(y0, y3) - legHW * 2, Math.abs(x3 - x0) + legHW * 6, Math.abs(y3 - y0) + legHW * 4);

  const botFade = ctx.createLinearGradient(x3, y3, x3 - (x3 - x0) * 0.24, y3 - (y3 - y0) * 0.24);
  botFade.addColorStop(0, rgba(crevice, 0.28 + params.aoStrength * 0.2));
  botFade.addColorStop(1, rgba(crevice, 0));
  ctx.fillStyle = botFade;
  ctx.fillRect(Math.min(x0, x3) - legHW * 3, Math.min(y0, y3) - legHW * 2, Math.abs(x3 - x0) + legHW * 6, Math.abs(y3 - y0) + legHW * 4);

  ctx.restore();

  // 7) Subtle crisp edge rim shadow so adjacent columns always stay sharply separated!
  ctx.save();
  traceCapsule(0, 0, 1);
  ctx.strokeStyle = rgba(crevice, 0.38);
  ctx.lineWidth = Math.max(0.45, pw * 0.022);
  ctx.stroke();
  ctx.restore();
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
  overrideParams?: KnitShaderParams,
): StitchSprite {
  const v = ((variant % VARIANT_COUNT) + VARIANT_COUNT) % VARIANT_COUNT;
  const calTag = overrideParams ? `ov:${calibrationKey(overrideParams)}` : `v:${calibrationVersion}`;
  const key = `${pw}x${ph}|${yarnHex.toLowerCase()}|${style}|${v}|${calTag}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const params = getStyleParams(style, overrideParams);
  const marginX = Math.max(3, Math.ceil(pw * (style === 'mohair' || params.fuzzLength > 0.3 ? 0.48 : 0.32)));
  const marginY = Math.max(3, Math.ceil(ph * (style === 'mohair' || params.fuzzLength > 0.3 ? 0.54 : 0.44)));
  const cv = document.createElement('canvas');
  cv.width = pw + marginX * 2;
  cv.height = ph + marginY * 2;
  const ctx = cv.getContext('2d')!;

  const seed = hash2(v * 131 + 19, yarnHex.charCodeAt(1) * 37 + yarnHex.charCodeAt(3), style.length * 887);
  const rand = mulberry32(Math.floor(seed * 1e9));
  const tintedHex = heatherTint(yarnHex, rand, params.heatherAmount);

  // Subtle organic tension variation unique to each variant (like hand-knitted wool in IMG_3594)
  const lean = (rand() - 0.5) * pw * 0.06;
  const bow = (rand() - 0.5) * pw * 0.036;
  const spread = 1 + (rand() - 0.5) * 0.05;
  const ox = marginX;
  const oy = marginY;

  // True crisp braided stockinette V-shape:
  // Clean diagonal left ('\') and right ('/') legs interlocking continuously down each column
  const leftCurve: [number, number, number, number, number, number, number, number] = [
    ox + pw * (0.21 - 0.01 * spread) + lean * 0.3,
    oy - ph * 0.09,
    ox + pw * (0.125 * spread) + bow,
    oy + ph * 0.26,
    ox + pw * 0.24 + lean * 0.65,
    oy + ph * 0.7,
    ox + pw * 0.468 + lean,
    oy + ph * 1.12,
  ];
  const rightCurve: [number, number, number, number, number, number, number, number] = [
    ox + pw * (0.79 + 0.01 * spread) + lean * 0.3,
    oy - ph * 0.09,
    ox + pw * (1 - 0.125 * spread) - bow,
    oy + ph * 0.26,
    ox + pw * 0.76 + lean * 0.65,
    oy + ph * 0.7,
    ox + pw * 0.532 + lean,
    oy + ph * 1.12,
  ];

  const vCrevice = deepenYarn(tintedHex, 0.76);

  // Subtle dark center V-pocket directly between the two upper legs
  const cleftGrad = ctx.createRadialGradient(
    ox + pw * 0.5 + lean * 0.3,
    oy + ph * 0.28,
    pw * 0.02,
    ox + pw * 0.5 + lean * 0.3,
    oy + ph * 0.38,
    pw * 0.24,
  );
  cleftGrad.addColorStop(0, rgba(vCrevice, 0.5 + params.aoStrength * 0.22));
  cleftGrad.addColorStop(1, rgba(vCrevice, 0));
  ctx.fillStyle = cleftGrad;
  ctx.fillRect(ox + pw * 0.18, oy - ph * 0.08, pw * 0.64, ph * 0.88);

  // Draw left leg, crisp center V-cleft seam, then right leg
  drawHelicalYarnLeg(ctx, leftCurve, pw, tintedHex, style, -1, rand, overrideParams);

  ctx.save();
  ctx.strokeStyle = rgba(vCrevice, 0.6);
  ctx.lineWidth = Math.max(0.85, pw * 0.068);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ox + pw * 0.5 + lean * 0.4, oy + ph * 0.08);
  ctx.lineTo(ox + pw * 0.5 + lean, oy + ph * 0.98);
  ctx.stroke();
  ctx.restore();

  drawHelicalYarnLeg(ctx, rightCurve, pw, tintedHex, style, 1, rand, overrideParams);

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
  const recessedBase = deepenYarn(yarnHex, 0.22);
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
  // Subtle micro-fibers scattered across wool surface (scaled with tile size)
  ctx.lineCap = 'round';
  const fiberCount = Math.round((size / 180) * (size / 180) * 85);
  for (let i = 0; i < fiberCount; i++) {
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
  overrideParams?: KnitShaderParams,
): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(cols * pw));
  cv.height = Math.max(1, Math.round(rows * ph));
  const ctx = cv.getContext('2d')!;
  const params = getStyleParams(style, overrideParams);

  // Clean same-hue recessed seam color beneath the knit mesh (keeps column trenches crisp!)
  ctx.fillStyle = deepenYarn(baseYarn, 0.52);
  ctx.fillRect(0, 0, cv.width, cv.height);

  // Tight cell-centered color backing so colorwork areas keep vivid true hues between stitches
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hex = getHex(r, c);
      const cx = (c + 0.5) * pw;
      const cy = (r + 0.5) * ph;
      const rad = Math.max(pw, ph) * 0.62;
      const g = ctx.createRadialGradient(cx, cy, pw * 0.04, cx, cy, rad);
      const deep = deepenYarn(hex, 0.48);
      g.addColorStop(0, rgba(deep, 0.92));
      g.addColorStop(1, rgba(deep, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  }

  // Sprite bank per color for instant draw passes
  const bankMap = new Map<string, StitchSprite[]>();
  const getBank = (hex: string): StitchSprite[] => {
    const k = hex.toLowerCase();
    let bank = bankMap.get(k);
    if (!bank) {
      bank = [];
      for (let v = 0; v < VARIANT_COUNT; v++) {
        bank.push(getStitchSprite(pw, ph, hex, style, v, overrideParams));
      }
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

  // Continuous subtle vertical column trenches between adjacent stitch columns
  ctx.save();
  const trenchW = Math.max(1, pw * 0.14);
  for (let c = 1; c < cols; c++) {
    const seamX = c * pw;
    const tg = ctx.createLinearGradient(seamX - trenchW, 0, seamX + trenchW, 0);
    tg.addColorStop(0, rgba(SHADOW_COLOR, 0));
    tg.addColorStop(0.5, rgba(SHADOW_COLOR, 0.22 + params.valleyDarkness * 0.18));
    tg.addColorStop(1, rgba(SHADOW_COLOR, 0));
    ctx.fillStyle = tg;
    ctx.fillRect(seamX - trenchW, 0, trenchW * 2, cv.height);
  }
  ctx.restore();

  // Subtle colorwork fuzz halo where contrasting yarn stitches meet
  if (params.colorworkBleed > 0.06) {
    ctx.save();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cur = getHex(r, c).toLowerCase();
        const right = c + 1 < cols ? getHex(r, c + 1).toLowerCase() : cur;
        if (right !== cur) {
          const seamX = (c + 1) * pw;
          const seamY = (r + 0.5) * ph;
          const grad = ctx.createRadialGradient(seamX, seamY, 0, seamX, seamY, pw * (0.28 + params.colorworkBleed * 0.25));
          const blend = mixHex(cur, right, 0.5);
          grad.addColorStop(0, rgba(blend, Math.min(0.28, params.colorworkBleed * 0.55)));
          grad.addColorStop(1, rgba(blend, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(seamX, seamY, pw * (0.28 + params.colorworkBleed * 0.25), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // Subtle textile wool micro-grain unifying all stitches (sharper tile in modal zoom)
  const grain = ctx.createPattern(getWoolGrainCanvas(pw >= 22 ? 256 : 180), 'repeat');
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
 * Render photo-calibrated rib-knit fabric (1×1, 2×2, or 3×2).
 * Calibrated from folded 1×1 rib beanie macro photos (IMG_3597–IMG_3605):
 * deeply sculpted vertical knit V-columns with subtle left/right plied wool asymmetry,
 * velvety same-hue recessed purl troughs, side-wall AO shadows, warm upper-left ridge sheen,
 * pillowy folded bottom edge, and wool fiber micro-grain.
 */
export function renderRibFabricCanvas(
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  baseYarn: string,
  style: YarnStyle,
  ribType: '1x1' | '2x2' | '3x2' = '1x1',
  getHex?: (r: number, c: number) => string,
  ribParams: RibShaderParams = DEFAULT_RIB_CALIBRATION,
): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(cols * pw));
  cv.height = Math.max(1, Math.round(rows * ph));
  const ctx = cv.getContext('2d')!;

  const kCount = ribType === '3x2' ? 3 : ribType === '2x2' ? 2 : 1;
  const pCount = ribType === '1x1' ? 1 : 2;
  const period = kCount + pCount;
  const isKnitCol = (c: number) => (c % period) < kCount;
  const yarnAt = (r: number, c: number) => (getHex ? getHex(r, c) : baseYarn);

  // Recessed same-hue wool backing
  ctx.fillStyle = deepenYarn(baseYarn, ribParams.valleyDepth);
  ctx.fillRect(0, 0, cv.width, cv.height);

  // 1) Deep sculpted alternating vertical ridge & trough shading (per cell so striped ribs stay crisp!)
  for (let c = 0; c < cols; c++) {
    const isKnit = isKnitCol(c);
    const x = c * pw;
    for (let r = 0; r < rows; r++) {
      const y = r * ph;
      const cellYarn = yarnAt(r, c);
      if (isKnit) {
        const grad = ctx.createLinearGradient(x, 0, x + pw, 0);
        grad.addColorStop(0, deepenYarn(cellYarn, ribParams.valleyDepth * 0.62));
        grad.addColorStop(0.28, deepenYarn(cellYarn, 0.14));
        grad.addColorStop(0.54, deepenYarn(cellYarn, 0.08));
        grad.addColorStop(1, deepenYarn(cellYarn, ribParams.valleyDepth * 0.72));
        ctx.fillStyle = grad;
      } else {
        const pGrad = ctx.createLinearGradient(x, 0, x + pw, 0);
        pGrad.addColorStop(0, deepenYarn(cellYarn, Math.min(0.92, ribParams.valleyDepth * 1.06)));
        pGrad.addColorStop(0.5, deepenYarn(cellYarn, Math.min(0.86, ribParams.valleyDepth * 0.92)));
        pGrad.addColorStop(1, deepenYarn(cellYarn, Math.min(0.94, ribParams.valleyDepth * 1.08)));
        ctx.fillStyle = pGrad;
      }
      ctx.fillRect(x, y, pw + 0.5, ph + 0.5);
    }
  }

  // 2) Recessed purl collar bumps nestled deeply inside the valleys
  const purlScale = ribType === '1x1' ? 0.92 : 0.96;
  const purlPw = Math.max(6, Math.round(pw * purlScale));
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = 0; c < cols; c++) {
      if (isKnitCol(c)) continue;
      const cellYarn = deepenYarn(yarnAt(r, c), 0.24);
      const vIdx = Math.floor(hash2(r, c, 211) * VARIANT_COUNT);
      const sp = getPurlSprite(purlPw, ph, cellYarn, style, vIdx);
      const xOff = (pw - purlPw) * 0.5;
      ctx.drawImage(sp.canvas, c * pw + xOff - sp.marginX, r * ph - sp.marginY);
    }
  }

  // 3) Deep velvety same-hue ambient occlusion along both trough walls (stronger on right wall for upper-left light!)
  for (let c = 0; c < cols; c++) {
    if (isKnitCol(c)) continue;
    const x = c * pw;
    for (let r = 0; r < rows; r++) {
      const y = r * ph;
      const troughShade = deepenYarn(yarnAt(r, c), 0.9);
      const vg = ctx.createLinearGradient(x, 0, x + pw, 0);
      vg.addColorStop(0, rgba(troughShade, ribParams.wallAo * 1.02));
      vg.addColorStop(0.24, rgba(troughShade, ribParams.wallAo * 0.42));
      vg.addColorStop(0.55, rgba(troughShade, ribParams.wallAo * 0.24));
      vg.addColorStop(0.82, rgba(troughShade, ribParams.wallAo * 0.48));
      vg.addColorStop(1, rgba(troughShade, ribParams.wallAo * 0.92));
      ctx.fillStyle = vg;
      ctx.fillRect(x, y, pw + 0.3, ph + 0.3);
    }
  }

  // 4) Protruding, plump stacked knit V-columns (calibrated 1×1 ridge proportion + gentle ply skew!)
  const knitW = Math.max(8, Math.round(pw * (ribType === '1x1' ? ribParams.ridgeWidthRatio : 1.0)));
  const knitXOff = (pw - knitW) * 0.5;
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = 0; c < cols; c++) {
      if (!isKnitCol(c)) continue;
      const baseCell = yarnAt(r, c);
      const raised = mixHex(baseCell, WARM_LIGHT, ribParams.ridgeLift);
      const vIdx = Math.floor(hash2(r, c, 503) * VARIANT_COUNT);
      const sp = getStitchSprite(knitW, ph, raised, style, vIdx);
      // Organic hand-knit column sway matching the real knitted ribs in IMG_3600–IMG_3605
      const colLean = Math.sin(c * 0.9 + r * 0.28) * pw * ribParams.twistSkew * 0.35;
      const jy = (hash2(r, c, 73) - 0.5) * ph * ribParams.tensionJitter;
      // Draw with subtle dark contact seam under each raised column
      ctx.drawImage(sp.canvas, c * pw + knitXOff + colLean - sp.marginX, r * ph - sp.marginY + jy);
    }
  }

  // 5) Crisp sunlit upper-left crest + soft right-side self-shadow across each protruding ridge
  for (let c = 0; c < cols; c++) {
    if (!isKnitCol(c)) continue;
    const x = c * pw;
    const rg = ctx.createLinearGradient(x, 0, x + pw, 0);
    rg.addColorStop(0, rgba(SHADOW_COLOR, 0.08));
    rg.addColorStop(0.28, rgba(WARM_LIGHT, ribParams.crestHighlight));
    rg.addColorStop(0.5, rgba(WARM_LIGHT, ribParams.crestHighlight * 0.42));
    rg.addColorStop(0.84, 'rgba(0,0,0,0)');
    rg.addColorStop(1, rgba(deepenYarn(baseYarn, 0.85), 0.28));
    ctx.fillStyle = rg;
    ctx.fillRect(x, 0, pw, cv.height);
  }

  // 6) Pillowy folded bottom edge rounding shadow (matches real folded beanie rims!)
  if (rows >= 4 && ribParams.foldShadow > 0) {
    const foldH = Math.max(ph * 1.4, cv.height * 0.2);
    const fg = ctx.createLinearGradient(0, cv.height - foldH, 0, cv.height);
    fg.addColorStop(0, 'rgba(0,0,0,0)');
    fg.addColorStop(0.62, rgba(deepenYarn(baseYarn, 0.68), ribParams.foldShadow * 0.35));
    fg.addColorStop(1, rgba(deepenYarn(baseYarn, 0.84), ribParams.foldShadow));
    ctx.fillStyle = fg;
    ctx.fillRect(0, cv.height - foldH, cv.width, foldH);
  }

  // 7) Fine wool fiber grain unifying ridges and valleys
  const grain = ctx.createPattern(getWoolGrainCanvas(pw >= 20 ? 256 : 180), 'repeat');
  if (grain) {
    ctx.save();
    ctx.globalAlpha = ribParams.grainAlpha;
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
  const target = quality === 'modal' ? 2200 : 880;
  return Math.max(quality === 'modal' ? 22 : 11, Math.min(quality === 'modal' ? 72 : 34, Math.floor(target / Math.max(1, maxSide))));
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
