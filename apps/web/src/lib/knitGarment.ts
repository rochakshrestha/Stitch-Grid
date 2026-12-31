import type { ChartRecord, GarmentPartColors, GarmentSleeveStyle, ResolvedCardiganButtons, ResolvedGarmentMeasurements, RibType, SweaterConstruction, SweaterEdgeFinish, SweaterFrontStyle } from '@stitchgrid/core';
import {
  KNIT_BASE_YARN,
  getActiveStitchAspect,
  hash2,
  luminance,
  mixHex,
  renderPomPomCanvas,
  renderRibFabricCanvas,
  renderStockinetteGridCanvas,
  rgba,
  subscribeKnitCalibration,
  type KnitPlacement,
  type YarnStyle,
} from './knitTile';
import {
  defaultMittenOptionsForConstruction,
  resolveMittenFingers,
  type BeanieConstruction,
  type MittenConstruction,
  type StoredMittenOptions,
} from './garmentPrefs';
import type { Garment } from '@/components/editor/KnitwearSvg';

export const GARMENT_W = 640;
export const GARMENT_H = 560;

const SHADOW_INK = '#1d140e';
const WARM_KEY = '#fff8ea';

const ribCache = new Map<string, HTMLCanvasElement>();
const pomCache = new Map<string, HTMLCanvasElement>();
const plainSleeveCache = new Map<string, HTMLCanvasElement>();
let linenTileCache: HTMLCanvasElement | null = null;
let filmGrainCache: HTMLCanvasElement | null = null;

// Clear derived fabric/rib/pom caches whenever the global photo calibration changes.
subscribeKnitCalibration(() => {
  ribCache.clear();
  pomCache.clear();
  plainSleeveCache.clear();
});

function getLinenTile(): HTMLCanvasElement {
  if (linenTileCache) return linenTileCache;
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  // Delicate alternating linen warp & weft threads with natural slubs
  for (let y = 0; y < size; y += 2) {
    const t = hash2(y, 17, 307);
    ctx.fillStyle = t > 0.5 ? `rgba(255,252,244,${(0.06 + t * 0.06).toFixed(3)})` : `rgba(120,98,72,${(0.03 + t * 0.04).toFixed(3)})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 2) {
    const t = hash2(x, 43, 521);
    ctx.fillStyle = t > 0.5 ? `rgba(255,252,244,${(0.05 + t * 0.05).toFixed(3)})` : `rgba(115,92,68,${(0.03 + t * 0.04).toFixed(3)})`;
    ctx.fillRect(x, 0, 1, size);
  }
  // Tiny organic linen slub flecks
  for (let i = 0; i < 42; i++) {
    const sx = hash2(i, 1, 911) * size;
    const sy = hash2(i, 2, 911) * size;
    const sl = 4 + hash2(i, 3, 911) * 14;
    ctx.fillStyle = hash2(i, 4, 911) > 0.5 ? 'rgba(130,104,76,0.065)' : 'rgba(255,252,245,0.07)';
    if (hash2(i, 5, 911) > 0.5) ctx.fillRect(sx, sy, sl, 1);
    else ctx.fillRect(sx, sy, 1, sl);
  }
  linenTileCache = cv;
  return cv;
}

function getFilmGrainTile(): HTMLCanvasElement {
  if (filmGrainCache) return filmGrainCache;
  const size = 160;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = hash2(i, i >> 2, 7771);
    const bright = n > 0.5 ? 255 : 26;
    img.data[i] = bright;
    img.data[i + 1] = bright === 255 ? 250 : 20;
    img.data[i + 2] = bright === 255 ? 240 : 14;
    img.data[i + 3] = Math.floor(hash2(i, 99, 7771) * 11);
  }
  ctx.putImageData(img, 0, 0);
  filmGrainCache = cv;
  return cv;
}

function getCachedRib(
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  baseYarn: string,
  style: YarnStyle,
  ribType: RibType = '1x1',
) {
  const key = `${cols}x${rows}|${pw}x${ph}|${baseYarn.toLowerCase()}|${style}|${ribType}`;
  let cv = ribCache.get(key);
  if (!cv) {
    cv = renderRibFabricCanvas(cols, rows, pw, ph, baseYarn, style, ribType);
    if (ribCache.size > 48) ribCache.clear();
    ribCache.set(key, cv);
  }
  return cv;
}

function getCachedPom(radiusPx: number, baseYarn: string, style: YarnStyle) {
  const key = `${radiusPx}|${baseYarn.toLowerCase()}|${style}`;
  let cv = pomCache.get(key);
  if (!cv) {
    cv = renderPomPomCanvas(radiusPx, baseYarn, style);
    if (pomCache.size > 24) pomCache.clear();
    pomCache.set(key, cv);
  }
  return cv;
}

function getCachedPlainFabric(cols: number, rows: number, pw: number, ph: number, baseYarn: string, style: YarnStyle) {
  const key = `plain|${cols}x${rows}|${pw}x${ph}|${baseYarn.toLowerCase()}|${style}`;
  let cv = plainSleeveCache.get(key);
  if (!cv) {
    cv = renderStockinetteGridCanvas(cols, rows, pw, ph, () => baseYarn, baseYarn, style);
    if (plainSleeveCache.size > 24) plainSleeveCache.clear();
    plainSleeveCache.set(key, cv);
  }
  return cv;
}

function chartColorAt(doc: ChartRecord, r: number, c: number, baseYarn: string): string {
  const idx = doc.cells[r]?.[c] ?? -1;
  if (idx >= 0 && idx < doc.palette.length) return doc.palette[idx]!.hex;
  return baseYarn;
}

function normalizeHex(hex: string | undefined | null): string {
  return (hex || '').trim().toLowerCase();
}

function sampleExactZoneHex(
  doc: ChartRecord,
  r: number,
  c: number,
  cols: number,
  rows: number,
  srcRowStart: number,
  srcRowEnd: number,
  baseYarn: string,
  emptyFallbackHex: string,
  viewSide: 'front' | 'back' = 'front',
  borShiftCols?: number,
): string {
  const startR = Math.max(0, Math.min(doc.height - 1, Math.floor(srcRowStart)));
  const endR = Math.max(startR + 1, Math.min(doc.height, Math.ceil(srcRowEnd)));
  const spanR = Math.max(1, endR - startR);
  const sr = Math.max(startR, Math.min(endR - 1, startR + Math.floor((r / Math.max(1, rows)) * spanR)));
  const rawC = Math.floor((c / Math.max(1, cols)) * doc.width);
  const baseShift =
    typeof borShiftCols === 'number'
      ? ((Math.round(borShiftCols) % doc.width) + doc.width) % doc.width
      : viewSide === 'back'
        ? Math.floor(doc.width / 2)
        : 0;
  const sc = ((rawC + baseShift) % doc.width + doc.width) % doc.width;
  const idx = doc.cells[sr]?.[sc] ?? -1;
  if (idx < 0 || idx >= doc.palette.length) return emptyFallbackHex;
  const hex = doc.palette[idx]!.hex;
  return normalizeHex(hex) === normalizeHex(baseYarn) ? emptyFallbackHex : hex;
}

function hasPatternInRowRange(doc: ChartRecord, startR: number, endR: number, baseYarn: string): boolean {
  const base = normalizeHex(baseYarn);
  const s = Math.max(0, Math.min(doc.height, Math.floor(startR)));
  const e = Math.max(s, Math.min(doc.height, Math.ceil(endR)));
  for (let r = s; r < e; r++) {
    const row = doc.cells[r];
    if (!row) continue;
    for (let c = 0; c < doc.width; c++) {
      const idx = row[c] ?? -1;
      if (idx >= 0 && idx < doc.palette.length && normalizeHex(doc.palette[idx]!.hex) !== base) {
        return true;
      }
    }
  }
  return false;
}

function buildTrimRibCanvas(
  doc: ChartRecord,
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  baseYarn: string,
  trimColor: string,
  style: YarnStyle,
  ribType: RibType,
  srcRowStart: number,
  srcRowEnd: number,
  viewSide: 'front' | 'back',
  borShiftCols?: number,
  isExact = false,
): HTMLCanvasElement {
  if (isExact && hasPatternInRowRange(doc, srcRowStart, srcRowEnd, baseYarn)) {
    return renderRibFabricCanvas(
      cols,
      rows,
      pw,
      ph,
      trimColor,
      style,
      ribType,
      (r, c) =>
        sampleExactZoneHex(doc, r, c, cols, rows, srcRowStart, srcRowEnd, baseYarn, trimColor, viewSide, borShiftCols),
    );
  }
  return getCachedRib(cols, rows, pw, ph, trimColor, style, ribType);
}

function buildTrimPlainCanvas(
  doc: ChartRecord,
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  baseYarn: string,
  trimColor: string,
  style: YarnStyle,
  srcRowStart: number,
  srcRowEnd: number,
  viewSide: 'front' | 'back',
  borShiftCols?: number,
  isExact = false,
): HTMLCanvasElement {
  if (isExact && hasPatternInRowRange(doc, srcRowStart, srcRowEnd, baseYarn)) {
    return renderStockinetteGridCanvas(
      cols,
      rows,
      pw,
      ph,
      (r, c) =>
        sampleExactZoneHex(doc, r, c, cols, rows, srcRowStart, srcRowEnd, baseYarn, trimColor, viewSide, borShiftCols),
      trimColor,
      style,
    );
  }
  return getCachedPlainFabric(cols, rows, pw, ph, trimColor, style);
}

function sampleExactStockinetteHex(
  doc: ChartRecord,
  r: number,
  c: number,
  cols: number,
  rows: number,
  stockinetteRows: number,
  baseYarn: string,
  viewSide: 'front' | 'back' = 'front',
  borShiftCols?: number,
): string {
  return sampleExactZoneHex(doc, r, c, cols, rows, 0, Math.max(1, Math.min(doc.height, stockinetteRows)), baseYarn, baseYarn, viewSide, borShiftCols);
}

function samplePlacementHex(
  doc: ChartRecord,
  r: number,
  c: number,
  cols: number,
  rows: number,
  centerR: number,
  centerC: number,
  placement: KnitPlacement,
  baseYarn: string,
  garment: Garment,
  viewSide: 'front' | 'back' = 'front',
): string {
  if (placement === 'exact') {
    return sampleExactStockinetteHex(doc, r, c, cols, rows, doc.height, baseYarn, viewSide);
  }
  if (placement === 'repeat') {
    const sr = ((r - Math.round(centerR - doc.height / 2)) % doc.height + doc.height) % doc.height;
    const sc = ((c - Math.round(centerC - doc.width / 2)) % doc.width + doc.width) % doc.width;
    return chartColorAt(doc, sr, sc, baseYarn);
  }
  if (placement === 'band') {
    const topR = Math.round(centerR - doc.height / 2);
    if (r >= topR && r < topR + doc.height) {
      const sc = ((c - Math.round(centerC - doc.width / 2)) % doc.width + doc.width) % doc.width;
      return chartColorAt(doc, r - topR, sc, baseYarn);
    }
    return baseYarn;
  }
  if (placement === 'hem') {
    // Border band just above the ribbed hem (sweater) or folded ribbed brim (beanie)
    const bottomMargin = garment === 'sweater' ? Math.max(4, Math.round(rows * 0.09)) : 2;
    const topR = rows - bottomMargin - doc.height;
    if (r >= topR && r < topR + doc.height) {
      const sc = ((c - Math.round(centerC - doc.width / 2)) % doc.width + doc.width) % doc.width;
      return chartColorAt(doc, r - topR, sc, baseYarn);
    }
    return baseYarn;
  }
  if (placement === 'yoke') {
    // Upper yoke band across chest/shoulders (sweater) or upper crown dome (beanie)
    const topR = garment === 'sweater' ? Math.max(2, Math.round(rows * 0.14)) : Math.max(2, Math.round(rows * 0.24));
    if (r >= topR && r < topR + doc.height) {
      const sc = ((c - Math.round(centerC - doc.width / 2)) % doc.width + doc.width) % doc.width;
      return chartColorAt(doc, r - topR, sc, baseYarn);
    }
    return baseYarn;
  }
  if (placement === 'pocket') {
    // Small wearer's left-chest crest on sweater, or compact lower-front emblem on beanie
    const targetW = Math.max(4, Math.min(doc.width, Math.round(cols * (garment === 'sweater' ? 0.34 : 0.42))));
    const scale = targetW / Math.max(1, doc.width);
    const targetH = Math.max(4, Math.round(doc.height * scale));
    const anchorC = garment === 'sweater' ? Math.round(cols * 0.67) : Math.round(centerC);
    const anchorR = garment === 'sweater' ? Math.round(rows * 0.33) : Math.round(rows * 0.72);
    const leftC = Math.round(anchorC - targetW / 2);
    const topR = Math.round(anchorR - targetH / 2);
    if (r >= topR && r < topR + targetH && c >= leftC && c < leftC + targetW) {
      const sr = Math.min(doc.height - 1, Math.floor(((r - topR) / targetH) * doc.height));
      const sc = Math.min(doc.width - 1, Math.floor(((c - leftC) / targetW) * doc.width));
      return chartColorAt(doc, sr, sc, baseYarn);
    }
    return baseYarn;
  }
  // 'motif' — centered chart surrounded by continuous base yarn
  const topR = Math.round(centerR - doc.height / 2);
  const leftC = Math.round(centerC - doc.width / 2);
  if (r >= topR && r < topR + doc.height && c >= leftC && c < leftC + doc.width) {
    return chartColorAt(doc, r - topR, c - leftC, baseYarn);
  }
  return baseYarn;
}

/**
 * Draw subtle outer wool fuzz along a stroked silhouette path so the garment edge
 * looks softly tactile and woven instead of sharply laser-cut.
 */
function strokeEdgeFuzz(
  ctx: CanvasRenderingContext2D,
  points: Array<[number, number]>,
  baseYarn: string,
  style: YarnStyle,
  intensity = 1,
) {
  ctx.save();
  ctx.lineCap = 'round';
  const fuzzCol = mixHex(baseYarn, WARM_KEY, 0.25);
  const darkCol = mixHex(baseYarn, SHADOW_INK, 0.35);
  const perSeg = style === 'mohair' ? 5 : style === 'chunky' ? 3 : 2;
  const maxLen = (style === 'mohair' ? 7.5 : style === 'chunky' ? 4.2 : 2.8) * intensity;

  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const count = Math.max(1, Math.round((len / 9) * perSeg));
    for (let k = 0; k < count; k++) {
      const t = hash2(i, k, 701);
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const hLen = (0.4 + hash2(i, k, 809) * 0.8) * maxLen;
      const side = hash2(i, k, 313) > 0.25 ? 1 : -1;
      const spread = (hash2(i, k, 619) - 0.5) * 1.1;
      const ang = Math.atan2(ny * side, nx * side) + spread;
      ctx.strokeStyle = hash2(i, k, 113) > 0.35 ? rgba(fuzzCol, style === 'mohair' ? 0.38 : 0.24) : rgba(darkCol, 0.16);
      ctx.lineWidth = style === 'mohair' ? 0.75 : 0.65;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(
        px + Math.cos(ang + 0.3) * hLen * 0.55,
        py + Math.sin(ang + 0.3) * hLen * 0.55,
        px + Math.cos(ang) * hLen,
        py + Math.sin(ang) * hLen,
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draw a fabric canvas warped gently onto a rounded vertical cylinder
 * (compresses outer left/right columns and optionally adds subtle vertical drape slouch).
 */
function drawCylindricalFabric(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  curveAmount: number, // 0..0.45
  verticalSag = 0, // slight natural gravity droop in center
  rippleAmp = 0, // subtle organic wool cloth drape undulation
) {
  const strips = Math.max(56, Math.min(160, Math.round(dw / 2.2)));
  const stripW = dw / strips;
  for (let i = 0; i < strips; i++) {
    const u0 = i / strips;
    const u1 = (i + 1) / strips;
    const warp = (u: number) => {
      const s = u * 2 - 1;
      const asinLike = Math.sin(s * (Math.PI / 2)) * 0.62 + s * 0.38;
      const mapped = s * (1 - curveAmount) + asinLike * curveAmount;
      return mapped * 0.5 + 0.5;
    };
    const su0 = Math.max(0, Math.min(1, warp(u0)));
    const su1 = Math.max(0, Math.min(1, warp(u1)));
    const sx = su0 * src.width;
    const sw = Math.max(0.5, (su1 - su0) * src.width);
    const mid = (u0 + u1) * 0.5;
    const sag = verticalSag * Math.sin(mid * Math.PI);
    const ripple = rippleAmp * (Math.sin(mid * Math.PI * 3.0 + 0.6) * 0.65 + Math.cos(mid * Math.PI * 5.0 - 0.3) * 0.35);
    const x = dx + i * stripW;
    ctx.drawImage(src, sx, 0, sw, src.height, x, dy + sag + ripple, stripW + 0.72, dh);
  }
}

/** Draw clean neutral gallery photography backdrop with soft directional daylight (lets all yarn colors pop). */
function drawStudioBackdrop(ctx: CanvasRenderingContext2D, neutral = true) {
  if (neutral) {
    const bg = ctx.createLinearGradient(0, 0, GARMENT_W, GARMENT_H);
    bg.addColorStop(0, '#f7f8fa');
    bg.addColorStop(0.55, '#eef0f3');
    bg.addColorStop(1, '#e3e6eb');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);

    // Subtle soft diffused gallery window pool from upper-left
    const key = ctx.createRadialGradient(180, 108, 24, 290, 230, 500);
    key.addColorStop(0, 'rgba(255,255,255,0.85)');
    key.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    key.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = key;
    ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);

    // Gentle cool studio vignette
    const vig = ctx.createRadialGradient(320, 276, 185, 320, 280, 480);
    vig.addColorStop(0, 'rgba(22,30,36,0)');
    vig.addColorStop(1, 'rgba(22,30,36,0.08)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);
    return;
  }

  const bg = ctx.createLinearGradient(0, 0, GARMENT_W, GARMENT_H);
  bg.addColorStop(0, '#f8f2e7');
  bg.addColorStop(0.52, '#ede2cf');
  bg.addColorStop(1, '#e1d3bc');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);

  const linen = ctx.createPattern(getLinenTile(), 'repeat');
  if (linen) {
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = linen;
    ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);
    ctx.restore();
  }

  const key = ctx.createRadialGradient(185, 118, 24, 290, 240, 480);
  key.addColorStop(0, 'rgba(255,253,246,0.72)');
  key.addColorStop(0.5, 'rgba(255,250,240,0.20)');
  key.addColorStop(1, 'rgba(255,250,240,0)');
  ctx.fillStyle = key;
  ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);

  const vig = ctx.createRadialGradient(320, 276, 175, 320, 280, 470);
  vig.addColorStop(0, 'rgba(38,26,14,0)');
  vig.addColorStop(1, 'rgba(42,28,16,0.16)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);
}

/** Subtle unifying photographic camera grain and gentle tonal curve. */
function applyCameraGrade(ctx: CanvasRenderingContext2D) {
  const grain = ctx.createPattern(getFilmGrainTile(), 'repeat');
  if (grain) {
    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, GARMENT_W, GARMENT_H);
    ctx.restore();
  }
}

/** Draw dashed hand-sewn seam welt stitches along a quadratic curve. */
function drawSeamWelt(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  baseYarn: string,
  width = 2.6,
) {
  ctx.save();
  // Recessed seam shadow groove
  ctx.strokeStyle = rgba(mixHex(baseYarn, SHADOW_INK, 0.72), 0.34);
  ctx.lineWidth = width * 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();

  // Raised seam welt
  ctx.strokeStyle = rgba(mixHex(baseYarn, WARM_KEY, 0.2), 0.38);
  ctx.lineWidth = width * 0.65;
  ctx.beginPath();
  ctx.moveTo(x0 + 1.2, y0);
  ctx.quadraticCurveTo(cx + 1.2, cy, x1 + 1.2, y1);
  ctx.stroke();

  // Tiny interlocking whip-stitches along the seam
  const steps = 18;
  ctx.strokeStyle = rgba(mixHex(baseYarn, SHADOW_INK, 0.6), 0.38);
  ctx.lineWidth = 0.9;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const dx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
    const dy = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    ctx.beginPath();
    ctx.moveTo(px - nx * 2.1, py - ny * 2.1);
    ctx.lineTo(px + nx * 2.1, py + ny * 2.1);
    ctx.stroke();
  }
  ctx.restore();
}

/** Add subtle soft diagonal cloth drape crease shadows inside current clip path. */
function drawFoldCrease(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  darkAlpha: number,
  lightAlpha: number,
) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const g = ctx.createLinearGradient(x0 - nx * radius, y0 - ny * radius, x0 + nx * radius, y0 + ny * radius);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.36, `rgba(26,16,8,${darkAlpha})`);
  g.addColorStop(0.55, `rgba(255,248,236,${lightAlpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x0 - nx * radius, y0 - ny * radius);
  ctx.lineTo(x1 - nx * radius, y1 - ny * radius);
  ctx.lineTo(x1 + nx * radius, y1 + ny * radius);
  ctx.lineTo(x0 + nx * radius, y0 + ny * radius);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draw the tailored crewneck knitted sweater with natural draped sleeves,
 * set-in shoulder seams, cylindrical torso wrap, radial ribbed collar with interior purl
 * back-neck & woven tag, cinched ribbed hem/cuffs, and realistic studio shadows.
 */
function drawSweater(
  ctx: CanvasRenderingContext2D,
  doc: ChartRecord,
  baseYarn: string,
  style: YarnStyle,
  placement: KnitPlacement,
  quality: 'live' | 'modal',
  construction: SweaterConstruction = 'set-in',
  ribType: RibType = '1x1',
  ribRows = 12,
  viewSide: 'front' | 'back' = 'front',
  brimColor?: string | null,
  borShiftCols?: number,
  partColors?: GarmentPartColors,
  cuffRows?: number,
  neckRows?: number,
  isCardigan = false,
  sleeveless = false,
  measurements?: ResolvedGarmentMeasurements,
  cardiganButtons?: ResolvedCardiganButtons | null,
  sleeveSize?: { lengthCm: number; widthCm: number },
  wrapX = false,
  bodyWidthCm?: number,
  bodyHeightCm?: number,
  hemFinish: SweaterEdgeFinish = 'ribbed',
  cuffFinish: SweaterEdgeFinish = 'ribbed',
) {
  const hemColor = partColors?.hem || brimColor || baseYarn;
  const cuffColor = partColors?.cuff || brimColor || baseYarn;
  const neckColor = partColors?.neck || brimColor || baseYarn;
  const maxSide = Math.max(doc.width, doc.height);
  // Match mittens' crisp, well-defined stockinette V-stitch clarity across all garments
  const stitchDispH = placement === 'exact'
    ? Math.max(4.6, Math.min(9.5, 372 / Math.max(16, doc.height)))
    : Math.max(5.0, Math.min(9.8, 168 / Math.max(12, maxSide)));
  const stitchAspect = getActiveStitchAspect();
  const stitchDispW = stitchDispH * stitchAspect;

  // Consistent crisp internal stitch pixel resolution matching mittens
  const pxScale = quality === 'modal' ? 4.6 : 2.15;
  const ph = Math.max(quality === 'modal' ? 24 : 18, Math.min(quality === 'modal' ? 62 : 42, Math.round(stitchDispH * pxScale)));
  const pw = Math.max(quality === 'modal' ? 19 : 14, Math.round(ph * stitchAspect));

  // Torso bounding box (in 640×560 logical coordinates)
  // Align stockinette body strictly between top shoulder/neckline and top edge of the ribbed hem!
  const effectiveRibRows = Math.max(0, Math.min(doc.height - 1, Math.round(ribRows)));
  const stockinetteRows = placement === 'exact' ? Math.max(1, doc.height - effectiveRibRows) : doc.height;
  const hasRibHem = effectiveRibRows > 0 || placement !== 'exact';
  const hemVisualH = hasRibHem ? Math.round(32 + Math.max(4, Math.min(24, ribRows || 10)) * 2.1) : 0;
  const hemTopY = hasRibHem ? Math.max(398, Math.min(460, 492 - hemVisualH)) : 472;

  const torsoLeft = 188;
  const torsoRight = 452;
  const torsoTop = placement === 'exact' ? 98 : 88;
  const torsoBottom = placement === 'exact' ? (hasRibHem ? hemTopY : 472) : Math.min(466, hemTopY + 26);
  const torsoW = torsoRight - torsoLeft;
  const torsoH = torsoBottom - torsoTop;

  // Detailed garment measurements drive the live preview silhouette, neckline,
  // sleeve proportions, and cardigan button/placket placement.
  const refHeight = bodyHeightCm && bodyHeightCm > 0 ? bodyHeightCm : 62;
  const refWidth = bodyWidthCm && bodyWidthCm > 0 ? (wrapX ? bodyWidthCm / 2 : bodyWidthCm) : 52;
  const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const neckCm = clampNum(measurements?.neckSizeCm ?? refWidth * 0.34, 4, refWidth);
  const frontDropCm = clampNum(measurements?.frontDropCm ?? refHeight * 0.11, 1, refHeight * 0.5);
  const backDropCm = clampNum(measurements?.backDropCm ?? refHeight * 0.045, 1, refHeight * 0.4);
  const shoulderDropCm = clampNum(measurements?.shoulderDropCm ?? refHeight * 0.045, 0, refHeight * 0.2);
  const waistCm = clampNum(measurements?.waistCm ?? refWidth, refWidth * 0.72, refWidth);
  const bottomCm = clampNum(measurements?.bottomWidthCm ?? refWidth, refWidth * 0.72, refWidth);
  const neckHalfPx = clampNum((neckCm / refWidth) / 0.34 * 64, 34, 98);
  const shoulderDropPx = clampNum((shoulderDropCm / refHeight) * torsoH * 1.2, 8, 48);
  const shoulderY = torsoTop + shoulderDropPx;
  const neckDropPx = clampNum(((viewSide === 'back' ? backDropCm : frontDropCm) / refHeight) * torsoH * 0.8, 8, torsoH * 0.55);
  const waistHalfPx = 122 * (waistCm / refWidth);
  const bottomHalfPx = 122 * (bottomCm / refWidth);
  const sleeveLenRatio = sleeveless || !sleeveSize
    ? 1
    : clampNum(sleeveSize.lengthCm / Math.max(1, refHeight * 0.72), 0.72, 1.25);
  const sleeveWidthRatio = sleeveless || !sleeveSize
    ? 1
    : clampNum(sleeveSize.widthCm / Math.max(1, refWidth * 0.42), 0.72, 1.3);

  const applySleeveTransform = (side: 'left' | 'right') => {
    const pivotX = side === 'left' ? 202 : 438;
    const pivotY = 118;
    ctx.translate(pivotX, pivotY);
    ctx.scale(sleeveWidthRatio, sleeveLenRatio);
    ctx.translate(-pivotX, -pivotY);
  };

  const torsoCols = placement === 'exact' ? Math.max(12, Math.min(120, doc.width)) : Math.ceil(torsoW / stitchDispW) + 2;
  const torsoRows = placement === 'exact' ? Math.max(12, Math.min(120, stockinetteRows)) : Math.ceil(torsoH / stitchDispH) + 2;
  const centerR = torsoRows * 0.44;
  const centerC = torsoCols * 0.5;

  // Build torso stockinette canvas with pattern placement (exact mode maps only non-rib rows above hem!)
  const torsoFabric = renderStockinetteGridCanvas(
    torsoCols,
    torsoRows,
    pw,
    ph,
    (r, c) =>
      placement === 'exact'
        ? sampleExactStockinetteHex(doc, r, c, torsoCols, torsoRows, stockinetteRows, baseYarn, viewSide, borShiftCols)
        : samplePlacementHex(doc, r, c, torsoCols, torsoRows, centerR, centerC, placement, baseYarn, 'sweater', viewSide),
    baseYarn,
    style,
  );

  // Build sleeve stockinette canvas (plain base wool for motif/band, or tiled pattern for repeat)
  const sleeveCols = Math.ceil(118 / stitchDispW) + 2;
  const sleeveRows = Math.ceil(280 / stitchDispH) + 2;
  const sleeveFabric =
    placement === 'repeat'
      ? renderStockinetteGridCanvas(
          sleeveCols,
          sleeveRows,
          pw,
          ph,
          (r, c) => chartColorAt(doc, ((r % doc.height) + doc.height) % doc.height, ((c % doc.width) + doc.width) % doc.width, baseYarn),
          baseYarn,
          style,
        )
      : placement === 'yoke' || placement === 'hem'
        ? renderStockinetteGridCanvas(
            sleeveCols,
            sleeveRows,
            pw,
            ph,
            (r, c) => {
              const bandTop =
                placement === 'yoke'
                  ? Math.max(2, Math.round(sleeveRows * 0.14))
                  : sleeveRows - Math.max(4, Math.round(sleeveRows * 0.1)) - doc.height;
              if (r >= bandTop && r < bandTop + doc.height) {
                return chartColorAt(doc, r - bandTop, ((c % doc.width) + doc.width) % doc.width, baseYarn);
              }
              return baseYarn;
            },
            baseYarn,
            style,
          )
        : getCachedPlainFabric(sleeveCols, sleeveRows, pw, ph, baseYarn, style);

  // Build dense rib-knit canvas matching user's exact ribType (1x1 / 2x2 / 3x2)
  const ribPh = Math.max(12, Math.round(ph * 0.92));
  const ribPw = Math.max(10, Math.round(ribPh * 0.88));
  const hemRibRows = Math.max(4, Math.min(30, ribRows > 0 ? Math.round(ribRows) : 8));
  const hemRibCols = placement === 'exact' ? Math.max(24, Math.min(120, doc.width)) : 54;
  const hemExact = placement === 'exact' && effectiveRibRows > 0;
  const hemBand =
    hemFinish === 'rolled'
      ? buildTrimPlainCanvas(
          doc,
          hemRibCols,
          hemRibRows,
          ribPw,
          ribPh,
          baseYarn,
          hemColor,
          style,
          stockinetteRows,
          doc.height,
          viewSide,
          borShiftCols,
          hemExact,
        )
      : buildTrimRibCanvas(
          doc,
          hemRibCols,
          hemRibRows,
          ribPw,
          ribPh,
          baseYarn,
          hemColor,
          style,
          ribType,
          stockinetteRows,
          doc.height,
          viewSide,
          borShiftCols,
          hemExact,
        );
  const cuffRibRowsCount = Math.max(4, Math.min(30, Math.round(cuffRows ?? 10)));
  const neckRibRowsCount = Math.max(4, Math.min(24, Math.round(neckRows ?? 8)));
  const cuffBand =
    cuffFinish === 'rolled'
      ? getCachedPlainFabric(26, cuffRibRowsCount, ribPw, ribPh, cuffColor, style)
      : getCachedRib(26, cuffRibRowsCount, ribPw, ribPh, cuffColor, style, ribType);
  const neckRib = getCachedRib(18, neckRibRowsCount, ribPw, ribPh, neckColor, style, ribType);

  // Organic garment paths
  const leftSleevePath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(202, 118); // shoulder top
    c.bezierCurveTo(164, 126, 134, 152, 104, 214); // outer upper shoulder -> outer arm
    c.bezierCurveTo(78, 270, 56, 336, 44, 388); // outer forearm -> wrist
    c.quadraticCurveTo(78, 405, 112, 402); // wrist cuff line
    c.bezierCurveTo(132, 344, 154, 286, 178, 240); // inner forearm -> elbow
    c.quadraticCurveTo(192, 216, 200, 210); // armpit join
    c.closePath();
  };

  const rightSleevePath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(438, 118);
    c.bezierCurveTo(476, 126, 506, 152, 536, 214);
    c.bezierCurveTo(562, 270, 584, 336, 596, 388);
    c.quadraticCurveTo(562, 405, 528, 402);
    c.bezierCurveTo(508, 344, 486, 286, 462, 240);
    c.quadraticCurveTo(448, 216, 440, 210);
    c.closePath();
  };

  const neckLeftX = 320 - neckHalfPx;
  const neckRightX = 320 + neckHalfPx;
  const leftTopX = 198;
  const rightTopX = 442;
  const leftWaistX = 320 - waistHalfPx;
  const rightWaistX = 320 + waistHalfPx;
  const leftBottomX = 320 - bottomHalfPx;
  const rightBottomX = 320 + bottomHalfPx;

  const torsoPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(neckLeftX, torsoTop); // left neck base
    c.quadraticCurveTo((neckLeftX + leftTopX) / 2 + 2, torsoTop + 10, leftTopX, shoulderY); // left shoulder slope
    c.bezierCurveTo(leftTopX - 4, shoulderY + 40, leftTopX - 3, torsoTop + 94, leftTopX, torsoTop + 116); // left armhole drop
    c.bezierCurveTo(leftTopX - 3 + (leftWaistX - leftTopX) * 0.25, 292, leftWaistX - 5, 366, leftBottomX + 2, 448);
    c.quadraticCurveTo(leftBottomX + 4, 462, leftBottomX + 14, 466);
    c.quadraticCurveTo(320, 476, rightBottomX - 14, 466); // slight curved lower waist edge
    c.quadraticCurveTo(rightBottomX - 4, 462, rightBottomX - 2, 448);
    c.bezierCurveTo(rightWaistX + 5, 366, rightTopX + 3 - (rightTopX - rightWaistX) * 0.25, 292, rightTopX, torsoTop + 116); // right torso
    c.bezierCurveTo(rightTopX + 3, torsoTop + 94, rightTopX + 4, shoulderY + 40, rightTopX, shoulderY); // right armhole
    c.quadraticCurveTo((neckRightX + rightTopX) / 2 - 2, torsoTop + 10, neckRightX, torsoTop); // right shoulder slope
    c.quadraticCurveTo(320, torsoTop + neckDropPx * 2, neckLeftX, torsoTop); // neck scoop dip
    c.closePath();
  };

  const hemHalfPx = Math.max(84, bottomHalfPx - 5);
  const hemPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(320 - hemHalfPx, hemTopY);
    c.quadraticCurveTo(320, hemTopY + 10, 320 + hemHalfPx, hemTopY);
    c.lineTo(320 + hemHalfPx - 6, 480);
    c.quadraticCurveTo(320 + hemHalfPx - 8, 490, 320 + hemHalfPx - 19, 492);
    c.quadraticCurveTo(320, 502, 320 - hemHalfPx + 19, 492);
    c.quadraticCurveTo(320 - hemHalfPx + 8, 490, 320 - hemHalfPx + 6, 480);
    c.closePath();
  };

  const leftCuffPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(48, 370);
    c.quadraticCurveTo(82, 386, 115, 385);
    c.lineTo(106, 416);
    c.quadraticCurveTo(103, 423, 94, 423);
    c.quadraticCurveTo(70, 422, 49, 409);
    c.quadraticCurveTo(41, 405, 42, 396);
    c.closePath();
  };

  const rightCuffPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(592, 370);
    c.quadraticCurveTo(558, 386, 525, 385);
    c.lineTo(534, 416);
    c.quadraticCurveTo(537, 423, 546, 423);
    c.quadraticCurveTo(570, 422, 591, 409);
    c.quadraticCurveTo(599, 405, 598, 396);
    c.closePath();
  };

  // --- 1. Soft multi-layered studio drop shadow beneath flat-lay sweater ---
  const castShadow = (fn: (c: CanvasRenderingContext2D) => void, blur: number, ox: number, oy: number, alpha: number) => {
    ctx.save();
    ctx.shadowColor = rgba(SHADOW_INK, alpha);
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = ox;
    ctx.shadowOffsetY = oy;
    ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.3);
    fn(ctx);
    ctx.fill();
    ctx.restore();
  };

  if (!sleeveless) {
    ctx.save();
    applySleeveTransform('left');
    castShadow(leftSleevePath, 26, 8, 16, 0.16);
    ctx.restore();
    ctx.save();
    applySleeveTransform('right');
    castShadow(rightSleevePath, 26, 10, 18, 0.18);
    ctx.restore();
  }
  castShadow(torsoPath, 30, 8, 18, 0.18);
  castShadow(hemPath, 20, 4, 12, 0.18);

  if (!sleeveless) {
  // --- 2. Left Sleeve (rotated knit grain flowing down the arm!) ---
  ctx.save();
  applySleeveTransform('left');
  leftSleevePath(ctx);
  ctx.clip();
  ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.15);
  ctx.fillRect(20, 100, 200, 340);

  ctx.save();
  ctx.translate(148, 250);
  ctx.rotate(0.41); // Matches natural downward arm angle
  drawCylindricalFabric(ctx, sleeveFabric, -62, -165, 124, 330, 0.32, 0);
  ctx.restore();

  // Cylindrical sleeve lighting (sunlit outer left edge, shaded inner/underarm)
  const lsLight = ctx.createLinearGradient(68, 210, 186, 262);
  lsLight.addColorStop(0, rgba(WARM_KEY, 0.18));
  lsLight.addColorStop(0.32, 'rgba(255,255,255,0)');
  lsLight.addColorStop(0.75, rgba(SHADOW_INK, 0.14));
  lsLight.addColorStop(1, rgba(SHADOW_INK, 0.34));
  ctx.fillStyle = lsLight;
  ctx.fillRect(20, 100, 200, 340);

  // Soft elbow crease shadow & wrist cinch shadow
  drawFoldCrease(ctx, 90, 265, 170, 240, 22, 0.12, 0.05);
  drawFoldCrease(ctx, 118, 308, 152, 290, 18, 0.10, 0.04);
  const lsCuffAO = ctx.createLinearGradient(75, 360, 88, 396);
  lsCuffAO.addColorStop(0, 'rgba(0,0,0,0)');
  lsCuffAO.addColorStop(1, rgba(SHADOW_INK, 0.28));
  ctx.fillStyle = lsCuffAO;
  ctx.fillRect(30, 345, 120, 65);
  // Subtle sleeve shoulder shadow under torso armhole
  const lsArmShadow = ctx.createLinearGradient(178, 165, 206, 175);
  lsArmShadow.addColorStop(0, 'rgba(0,0,0,0)');
  lsArmShadow.addColorStop(1, rgba(SHADOW_INK, 0.26));
  ctx.fillStyle = lsArmShadow;
  ctx.fillRect(160, 105, 55, 145);
  ctx.restore();

  // --- 3. Right Sleeve (mirrored natural downward arm drape!) ---
  ctx.save();
  applySleeveTransform('right');
  rightSleevePath(ctx);
  ctx.clip();
  ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.18);
  ctx.fillRect(420, 100, 200, 340);

  ctx.save();
  ctx.translate(492, 250);
  ctx.rotate(-0.41);
  drawCylindricalFabric(ctx, sleeveFabric, -62, -165, 124, 330, 0.32, 0);
  ctx.restore();

  const rsLight = ctx.createLinearGradient(454, 262, 572, 210);
  rsLight.addColorStop(0, rgba(SHADOW_INK, 0.32));
  rsLight.addColorStop(0.28, rgba(SHADOW_INK, 0.10));
  rsLight.addColorStop(0.68, rgba(WARM_KEY, 0.08));
  rsLight.addColorStop(1, rgba(SHADOW_INK, 0.20));
  ctx.fillStyle = rsLight;
  ctx.fillRect(420, 100, 200, 340);

  drawFoldCrease(ctx, 470, 240, 550, 265, 22, 0.12, 0.04);
  const rsCuffAO = ctx.createLinearGradient(565, 360, 552, 396);
  rsCuffAO.addColorStop(0, 'rgba(0,0,0,0)');
  rsCuffAO.addColorStop(1, rgba(SHADOW_INK, 0.30));
  ctx.fillStyle = rsCuffAO;
  ctx.fillRect(490, 345, 120, 65);
  const rsArmShadow = ctx.createLinearGradient(462, 165, 434, 175);
  rsArmShadow.addColorStop(0, 'rgba(0,0,0,0)');
  rsArmShadow.addColorStop(1, rgba(SHADOW_INK, 0.28));
  ctx.fillStyle = rsArmShadow;
  ctx.fillRect(425, 105, 55, 145);
  ctx.restore();

  // --- 4. Ribbed Cuffs (cinched & rotated perpendicular to wrist) ---
  const drawCuff = (clipFn: (c: CanvasRenderingContext2D) => void, cx: number, cy: number, rot: number, shadowDir: number) => {
    ctx.save();
    clipFn(ctx);
    ctx.clip();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    drawCylindricalFabric(ctx, cuffBand, -42, -26, 84, 52, 0.34, 0);
    if (cuffFinish === 'rolled') {
      ctx.strokeStyle = rgba(WARM_KEY, 0.34);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-36, 18);
      ctx.quadraticCurveTo(0, 23, 36, 18);
      ctx.stroke();
    }
    // Cast-on bottom edge shadow + wrist lighting
    const cg = ctx.createLinearGradient(-42, 0, 42, 0);
    cg.addColorStop(0, rgba(SHADOW_INK, shadowDir > 0 ? 0.16 : 0.3));
    cg.addColorStop(0.45, rgba(WARM_KEY, 0.12));
    cg.addColorStop(1, rgba(SHADOW_INK, shadowDir > 0 ? 0.32 : 0.18));
    ctx.fillStyle = cg;
    ctx.fillRect(-44, -28, 88, 56);
    const edgeG = ctx.createLinearGradient(0, -24, 0, 24);
    edgeG.addColorStop(0, rgba(SHADOW_INK, 0.32));
    edgeG.addColorStop(0.22, 'rgba(0,0,0,0)');
    edgeG.addColorStop(0.75, 'rgba(0,0,0,0)');
    edgeG.addColorStop(1, rgba(SHADOW_INK, 0.36));
    ctx.fillStyle = edgeG;
    ctx.fillRect(-44, -28, 88, 56);
    ctx.restore();
    ctx.restore();
  };
  ctx.save();
  applySleeveTransform('left');
  drawCuff(leftCuffPath, 78, 398, 0.41, 1);
  ctx.restore();
  ctx.save();
  applySleeveTransform('right');
  drawCuff(rightCuffPath, 562, 398, -0.41, -1);
  ctx.restore();
  }

  // --- 5. Torso Body (with cylindrical horizontal wrap & natural cloth folds!) ---
  ctx.save();
  torsoPath(ctx);
  ctx.clip();
  ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.1);
  ctx.fillRect(torsoLeft - 10, torsoTop - 10, torsoW + 20, torsoH + 20);

  // Draw cylindrically wrapped stockinette torso fabric
  drawCylindricalFabric(ctx, torsoFabric, torsoLeft, torsoTop, torsoW, torsoH, 0.24, 5.5, 1.4);

  // Broad warm top-left studio lighting + cylindrical side wrap falloff
  const cylLight = ctx.createLinearGradient(torsoLeft, 0, torsoRight, 0);
  cylLight.addColorStop(0, rgba(SHADOW_INK, 0.26));
  cylLight.addColorStop(0.16, rgba(SHADOW_INK, 0.06));
  cylLight.addColorStop(0.36, rgba(WARM_KEY, 0.14));
  cylLight.addColorStop(0.65, 'rgba(255,255,255,0)');
  cylLight.addColorStop(0.86, rgba(SHADOW_INK, 0.10));
  cylLight.addColorStop(1, rgba(SHADOW_INK, 0.30));
  ctx.fillStyle = cylLight;
  ctx.fillRect(torsoLeft, torsoTop, torsoW, torsoH);

  // Subtle vertical body drape lighting (soft chest loft, gentle shadow above ribbed hem)
  const vLight = ctx.createLinearGradient(0, torsoTop, 0, torsoBottom);
  vLight.addColorStop(0, rgba(WARM_KEY, 0.12));
  vLight.addColorStop(0.38, rgba(WARM_KEY, 0.04));
  vLight.addColorStop(0.76, 'rgba(0,0,0,0)');
  vLight.addColorStop(1, rgba(SHADOW_INK, 0.24));
  ctx.fillStyle = vLight;
  ctx.fillRect(torsoLeft, torsoTop, torsoW, torsoH);

  // Subtle diagonal cloth folds radiating softly from both underarms & mid-torso
  drawFoldCrease(ctx, 198, 224, 268, 286, 26, 0.09, 0.04);
  drawFoldCrease(ctx, 442, 224, 372, 286, 26, 0.10, 0.035);
  drawFoldCrease(ctx, 212, 396, 290, 422, 22, 0.075, 0.035);
  drawFoldCrease(ctx, 428, 392, 344, 422, 22, 0.085, 0.035);

  // Subtle contact shadow directly under the folded ribbed collar
  const neckCast = ctx.createRadialGradient(320, 128, 36, 320, 134, 96);
  neckCast.addColorStop(0, rgba(SHADOW_INK, 0.30));
  neckCast.addColorStop(0.65, rgba(SHADOW_INK, 0.10));
  neckCast.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = neckCast;
  ctx.fillRect(210, 90, 220, 110);

  // Soft transition shadow right above the cinched ribbed hem
  if (hasRibHem) {
    ctx.save();
    ctx.strokeStyle = rgba(SHADOW_INK, 0.34);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(200, hemTopY + 1);
    ctx.quadraticCurveTo(320, hemTopY + 11, 440, hemTopY + 1);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // --- 6. Construction-Specific Hand-Sewn Seam Welts (Drop / Raglan / Set-in / Yoke) ---
  if (sleeveless) {
    // Finished sleeveless armhole bindings along the torso edges
    drawSeamWelt(ctx, 199, 122, 196, 166, 199, 212, baseYarn, 2.6);
    drawSeamWelt(ctx, 441, 122, 444, 166, 441, 212, baseYarn, 2.6);
  } else if (construction === 'raglan') {
    // Crisp diagonal raglan decrease lines sweeping from collar corners straight down to underarms
    drawSeamWelt(ctx, 256, 118, 224, 166, 198, 214, baseYarn, 2.8);
    drawSeamWelt(ctx, 384, 118, 416, 166, 442, 214, baseYarn, 2.8);
  } else if (construction === 'drop') {
    // Flat dropped shoulder seam positioned lower out along the upper arm
    drawSeamWelt(ctx, 200, 118, 178, 166, 168, 232, baseYarn, 2.4);
    drawSeamWelt(ctx, 440, 118, 462, 166, 472, 232, baseYarn, 2.4);
  } else if (construction === 'set-in') {
    // Tailored curved set-in armhole scoop
    drawSeamWelt(ctx, 199, 121, 191, 170, 199, 213, baseYarn, 2.3);
    drawSeamWelt(ctx, 441, 121, 449, 170, 441, 213, baseYarn, 2.3);
  }
  // Circular yoke is intentionally seamless — no armhole seam welts!
  if (viewSide === 'back') {
    // Subtle center-back BOR seam guide line when viewing the back side
    drawSeamWelt(ctx, 320, 130, 320, 290, 320, hasRibHem ? 434 : 466, baseYarn, 1.3);
  }

  // --- 7. Ribbed Waistband / Hem (cinched tubular rib-knit, skipped when ribRows === 0 in exact mode) ---
  if (hasRibHem) {
    const hemDrawTop = hemTopY - 2;
    const hemDrawH = Math.max(36, 502 - hemDrawTop);
    ctx.save();
    hemPath(ctx);
    ctx.clip();
    drawCylindricalFabric(ctx, hemBand, 200, hemDrawTop, 240, hemDrawH, 0.28, hemFinish === 'rolled' ? 0 : 5, hemFinish === 'rolled' ? 0 : 1.1);
    if (hemFinish === 'rolled') {
      ctx.strokeStyle = rgba(WARM_KEY, 0.34);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(206, 496);
      ctx.quadraticCurveTo(320, 506, 434, 496);
      ctx.stroke();
    }
    const hemCyl = ctx.createLinearGradient(200, 0, 440, 0);
    hemCyl.addColorStop(0, rgba(SHADOW_INK, 0.28));
    hemCyl.addColorStop(0.18, rgba(SHADOW_INK, 0.06));
    hemCyl.addColorStop(0.42, rgba(WARM_KEY, 0.12));
    hemCyl.addColorStop(0.8, rgba(SHADOW_INK, 0.08));
    hemCyl.addColorStop(1, rgba(SHADOW_INK, 0.30));
    ctx.fillStyle = hemCyl;
    ctx.fillRect(198, hemDrawTop - 4, 244, hemDrawH + 10);

    const hemV = ctx.createLinearGradient(0, hemTopY, 0, 496);
    hemV.addColorStop(0, rgba(SHADOW_INK, 0.34));
    hemV.addColorStop(0.18, rgba(WARM_KEY, 0.10));
    hemV.addColorStop(0.75, 'rgba(0,0,0,0)');
    hemV.addColorStop(1, rgba(SHADOW_INK, 0.36));
    ctx.fillStyle = hemV;
    ctx.fillRect(198, hemDrawTop - 4, 244, hemDrawH + 10);
    ctx.restore();

    // Subtle rolled highlight right at top of ribbed hem transition
    ctx.save();
    ctx.strokeStyle = rgba(WARM_KEY, 0.24);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(205, hemTopY + 1.5);
    ctx.quadraticCurveTo(320, hemTopY + 11.5, 435, hemTopY + 1.5);
    ctx.stroke();
    ctx.restore();
  }

  // --- 8. Double-Folded Ribbed Crewneck Collar + Back-Neck Cavity + Woven Tag ---
  // Outer thick tubular collar ring
  const collarOuterRx = clampNum(neckHalfPx + 8, 46, 90);
  const collarInnerRx = clampNum(neckHalfPx * 0.82, 28, 76);
  const outerCollarPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.ellipse(320, torsoTop + 10, collarOuterRx, 34, 0, 0, Math.PI * 2);
  };
  const innerNeckPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.ellipse(320, torsoTop + 8, collarInnerRx, 22, 0, 0, Math.PI * 2);
  };

  // Collar drop shadow onto upper chest
  ctx.save();
  ctx.shadowColor = rgba(SHADOW_INK, 0.3);
  ctx.shadowBlur = 9;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.3);
  outerCollarPath(ctx);
  ctx.fill();
  ctx.restore();

  // Radially oriented ribbed collar wedges around the crewneck ellipse!
  ctx.save();
  outerCollarPath(ctx);
  ctx.clip();
  ctx.fillStyle = mixHex(neckColor, SHADOW_INK, 0.14);
  ctx.fillRect(240, 66, 160, 88);

  const collarSegments = 36;
  const ribPairW = Math.max(12, Math.round(ribPw * 2));
  for (let i = 0; i < collarSegments; i++) {
    const a0 = (i / collarSegments) * Math.PI * 2;
    const a1 = ((i + 1) / collarSegments) * Math.PI * 2;
    const amid = (a0 + a1) * 0.5;
    const rx = Math.max(42, collarOuterRx - 9);
    const ry = 28;
    const px = 320 + Math.cos(amid) * rx;
    const py = torsoTop + 10 + Math.sin(amid) * ry;
    const rot = Math.atan2(Math.sin(amid) / (ry * ry), Math.cos(amid) / (rx * rx)) + Math.PI / 2;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    // Align each wedge to one exact knit+purl rib repeat for seamless tubular ribbing
    const sw = Math.min(ribPairW, neckRib.width);
    ctx.drawImage(neckRib, 0, 0, sw, neckRib.height, -7, -14, 14, 28);
    ctx.restore();
  }

  // Collar tubular shading (sunlit left/front rim, deeper outer fold seam)
  const collarShade = ctx.createLinearGradient(252, 74, 388, 142);
  collarShade.addColorStop(0, rgba(WARM_KEY, 0.16));
  collarShade.addColorStop(0.45, 'rgba(0,0,0,0)');
  collarShade.addColorStop(1, rgba(SHADOW_INK, 0.30));
  ctx.fillStyle = collarShade;
  ctx.fillRect(240, 66, 160, 88);
  ctx.restore();

  // Outer collar seam stitching ring
  ctx.save();
  outerCollarPath(ctx);
  ctx.strokeStyle = rgba(SHADOW_INK, 0.34);
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // Inner back-neck hollow (reverse stockinette / purl shadow + tiny woven cream neck label!)
  ctx.save();
  innerNeckPath(ctx);
  ctx.clip();
  const neckInside = getCachedPlainFabric(24, 10, Math.round(pw * 0.72), Math.round(ph * 0.72), mixHex(baseYarn, SHADOW_INK, 0.25), style);
  ctx.drawImage(neckInside, 260, 78, 120, 60);

  const cavityGrad = ctx.createRadialGradient(320, 96, 8, 320, 108, 62);
  cavityGrad.addColorStop(0, rgba(SHADOW_INK, 0.56));
  cavityGrad.addColorStop(0.52, rgba(SHADOW_INK, 0.28));
  cavityGrad.addColorStop(1, rgba(SHADOW_INK, 0.08));
  ctx.fillStyle = cavityGrad;
  ctx.fillRect(256, 76, 128, 60);

  // Subtle woven cream neck label tucked inside the back neckline
  ctx.save();
  ctx.fillStyle = rgba('#f8f1e4', luminance(baseYarn) > 0.7 ? 0.88 : 0.78);
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.roundRect(298, 92, 44, 13, 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // Minimal stitch dots on label corners (no distracting text)
  ctx.strokeStyle = rgba('#6b5b49', 0.55);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(301, 95);
  ctx.lineTo(301, 102);
  ctx.moveTo(339, 95);
  ctx.lineTo(339, 102);
  ctx.stroke();
  // Tiny subtle emblem line inside tag
  ctx.fillStyle = rgba('#22736c', 0.36);
  ctx.fillRect(309, 97.5, 22, 1.8);
  ctx.restore();
  ctx.restore();

  // Inner collar lip edge
  ctx.save();
  innerNeckPath(ctx);
  ctx.strokeStyle = rgba(SHADOW_INK, 0.38);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  if (isCardigan) {
    const bandBottomY = hemTopY + 2;
    const placketWidthCm = clampNum(cardiganButtons?.placketWidthCm ?? 3, 1, 12);
    const placketLengthCm = clampNum(cardiganButtons?.placketLengthCm ?? refHeight * 0.85, 6, refHeight);
    const bandWidth = clampNum((placketWidthCm / refWidth) * 244, 8, 36);
    const pxPerCm = torsoH / refHeight;
    const maxBandH = Math.max(40, bandBottomY - torsoTop - 6);
    const bandH = clampNum(placketLengthCm * pxPerCm, 40, maxBandH);
    const bandY = bandBottomY - bandH;
    const bandX = 320 - bandWidth / 2;
    ctx.save();
    ctx.fillStyle = mixHex(hemColor, SHADOW_INK, 0.06);
    ctx.fillRect(bandX, bandY, bandWidth, bandH);
    ctx.strokeStyle = rgba(SHADOW_INK, 0.28);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bandX + 0.5, bandY + 0.5, bandWidth - 1, bandH - 1);

    const fallbackCount = Math.max(3, Math.min(7, Math.round(bandH / 54)));
    const btnCount = cardiganButtons ? cardiganButtons.buttonCount : fallbackCount;
    const gapCm = cardiganButtons?.buttonGapCm ?? (placketLengthCm - 5) / Math.max(1, fallbackCount - 1);
    const startCm = cardiganButtons?.buttonStartCm ?? 3;
    const holeSizeCm = cardiganButtons?.buttonholeSizeCm ?? 1.8;
    const btnRadius = clampNum((holeSizeCm / refWidth) * 244 * 0.32, 2, 5);
    for (let i = 0; i < btnCount; i++) {
      const fromBottom = startCm + i * gapCm;
      const by = clampNum(bandBottomY - fromBottom * pxPerCm, bandY + 6, bandBottomY - 6);
      ctx.beginPath();
      ctx.arc(320, by, btnRadius, 0, Math.PI * 2);
      ctx.fillStyle = mixHex(hemColor, SHADOW_INK, 0.42);
      ctx.fill();
      ctx.strokeStyle = rgba('#fff8ea', 0.35);
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    // Open cardigan front shadow gap
    ctx.strokeStyle = rgba(SHADOW_INK, 0.42);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(320, bandY + 4);
    ctx.lineTo(320, bandY + bandH - 4);
    ctx.stroke();
    ctx.restore();
  }

  // --- 9. Subtle outer wool fuzz halo around the garment silhouette ---
  const sleeveFuzz = (x: number, y: number, side: 'left' | 'right'): [number, number] => {
    const pivotX = side === 'left' ? 202 : 438;
    return [
      pivotX + (x - pivotX) * sleeveWidthRatio,
      118 + (y - 118) * sleeveLenRatio,
    ];
  };
  const fuzzPoints: Array<[number, number]> = sleeveless
    ? [
        [neckLeftX, torsoTop], [(neckLeftX + leftTopX) / 2, torsoTop + 12], [leftTopX, shoulderY],
        [195, 170], [199, 212], [leftWaistX - 3, 320], [leftBottomX + 2, 442],
        [leftBottomX + 12, 488], [320, 498], [rightBottomX - 12, 488], [rightBottomX - 2, 442],
        [rightWaistX + 3, 320], [441, 212], [445, 170], [rightTopX, shoulderY],
        [(neckRightX + rightTopX) / 2, torsoTop + 12], [neckRightX, torsoTop],
      ]
    : [
        [neckLeftX, torsoTop], [(neckLeftX + leftTopX) / 2, torsoTop + 12], [leftTopX, shoulderY],
        sleeveFuzz(160, 134, 'left'), sleeveFuzz(122, 180, 'left'), sleeveFuzz(82, 260, 'left'),
        sleeveFuzz(50, 360, 'left'), sleeveFuzz(44, 396, 'left'), sleeveFuzz(68, 418, 'left'),
        sleeveFuzz(104, 418, 'left'), sleeveFuzz(140, 316, 'left'),
        [196, 212], [leftWaistX - 3, 320], [leftBottomX + 2, 442],
        [leftBottomX + 12, 488], [320, 498], [rightBottomX - 12, 488], [rightBottomX - 2, 442],
        [rightWaistX + 3, 320], [444, 212],
        sleeveFuzz(500, 316, 'right'), sleeveFuzz(536, 418, 'right'), sleeveFuzz(572, 418, 'right'),
        sleeveFuzz(596, 396, 'right'), sleeveFuzz(590, 360, 'right'), sleeveFuzz(558, 260, 'right'),
        sleeveFuzz(518, 180, 'right'), sleeveFuzz(480, 134, 'right'),
        [rightTopX, shoulderY], [(neckRightX + rightTopX) / 2, torsoTop + 12], [neckRightX, torsoTop],
      ];
  strokeEdgeFuzz(ctx, fuzzPoints, baseYarn, style, 1.0);
}

/**
 * Draw the classic cuffed fisherman beanie with spherical crown decrease warping,
 * curved cylindrical ribbed cuff/brim, realistic fold shadows, and fluffy radiating wool pom-pom.
 */
function drawBeanie(
  ctx: CanvasRenderingContext2D,
  doc: ChartRecord,
  baseYarn: string,
  style: YarnStyle,
  placement: KnitPlacement,
  quality: 'live' | 'modal',
  ribType: RibType = '2x2',
  ribRows = 10,
  viewSide: 'front' | 'back' = 'front',
  beanieConstruction: BeanieConstruction = 'cuffed',
  brimColor?: string | null,
  showPomOverride?: boolean | null,
  borShiftCols?: number,
) {
  const trimColor = brimColor || baseYarn;
  const maxSide = Math.max(doc.width, doc.height);
  const stitchDispH = placement === 'exact'
    ? Math.max(4.6, Math.min(9.6, 260 / Math.max(12, doc.height)))
    : Math.max(5.6, Math.min(11.4, 198 / Math.max(12, maxSide)));
  const stitchAspect = getActiveStitchAspect();
  const stitchDispW = stitchDispH * stitchAspect;
  // Match mittens' crisp stockinette resolution floor so every beanie V-stitch stays sharp
  const pxScale = quality === 'modal' ? 4.6 : 2.15;
  const ph = Math.max(quality === 'modal' ? 24 : 18, Math.min(quality === 'modal' ? 62 : 42, Math.round(stitchDispH * pxScale)));
  const pw = Math.max(quality === 'modal' ? 19 : 14, Math.round(ph * stitchAspect));

  const effectiveRibRows = Math.max(0, Math.min(doc.height - 1, Math.round(ribRows)));
  const stockinetteRows = placement === 'exact' ? Math.max(1, doc.height - effectiveRibRows) : doc.height;
  const hasRibBrim = effectiveRibRows > 0 || placement !== 'exact';

  // Adjust crown & brim silhouette dynamically by beanie construction + brim size (ribRows)
  const crownTop = beanieConstruction === 'slouchy' ? 98 : beanieConstruction === 'watch' ? 148 : 128;
  const totalHeightForScale = Math.max(24, doc.height);
  const rawBrimPx = (Math.max(4, effectiveRibRows || 8) / totalHeightForScale) * (496 - crownTop);
  const constructionBias = beanieConstruction === 'watch' ? 24 : beanieConstruction === 'cuffed' ? 12 : -4;
  const minBrimPx = beanieConstruction === 'watch' ? 76 : beanieConstruction === 'cuffed' ? 58 : 38;
  const targetBrimPx = Math.max(minBrimPx, Math.min(196, Math.round(rawBrimPx + constructionBias)));
  const crownBottom = !hasRibBrim ? 478 : Math.max(crownTop + 112, Math.min(448, 492 - targetBrimPx));
  const crownH = crownBottom - crownTop;
  const crownMaxW = beanieConstruction === 'slouchy' ? 364 : 344;
  const showPom =
    showPomOverride !== null && showPomOverride !== undefined
      ? showPomOverride
      : beanieConstruction === 'cuffed' || beanieConstruction === 'stockinette';

  const crownCols = placement === 'exact' ? Math.max(12, Math.min(120, doc.width)) : Math.ceil(crownMaxW / stitchDispW) + 2;
  const crownRows = placement === 'exact' ? Math.max(12, Math.min(120, stockinetteRows)) : Math.ceil(crownH / stitchDispH) + 2;
  const centerR = crownRows * 0.56;
  const centerC = crownCols * 0.5;

  const crownFabric = renderStockinetteGridCanvas(
    crownCols,
    crownRows,
    pw,
    ph,
    (r, c) =>
      placement === 'exact'
        ? sampleExactStockinetteHex(doc, r, c, crownCols, crownRows, stockinetteRows, baseYarn, viewSide, borShiftCols)
        : samplePlacementHex(doc, r, c, crownCols, crownRows, centerR, centerC, placement, baseYarn, 'beanie', viewSide),
    baseYarn,
    style,
  );

  const ribPh = Math.max(quality === 'modal' ? 24 : 16, Math.round(ph * 1.0));
  const ribPw = Math.max(quality === 'modal' ? 20 : 14, Math.round(ribPh * 0.88));
  const brimRows =
    ribRows > 0
      ? Math.max(4, Math.min(36, Math.round(ribRows)))
      : beanieConstruction === 'watch'
        ? 14
        : beanieConstruction === 'slouchy' || beanieConstruction === 'stockinette'
          ? 6
          : 10;
  const brimCols = placement === 'exact' ? Math.max(24, Math.min(120, doc.width)) : 42;
  const brimRib = buildTrimRibCanvas(
    doc,
    brimCols,
    brimRows,
    ribPw,
    ribPh,
    baseYarn,
    trimColor,
    style,
    ribType,
    stockinetteRows,
    doc.height,
    viewSide,
    borShiftCols,
    placement === 'exact' && effectiveRibRows > 0,
  );

  const crownPath = (c: CanvasRenderingContext2D) => {
    const baseSideX = beanieConstruction === 'slouchy' ? 138 : 148;
    const rightSideX = 640 - baseSideX;
    const brimJoinY = hasRibBrim ? crownBottom + 4 : 478;
    c.beginPath();
    c.moveTo(baseSideX, brimJoinY);
    if (beanieConstruction === 'slouchy') {
      c.bezierCurveTo(118, 260, 162, 106, 320, crownTop);
      c.bezierCurveTo(478, 106, 522, 260, rightSideX, brimJoinY);
    } else {
      c.bezierCurveTo(146, crownTop + crownH * 0.48, 186, crownTop + 6, 320, crownTop);
      c.bezierCurveTo(454, crownTop + 6, 494, crownTop + crownH * 0.48, rightSideX, brimJoinY);
    }
    c.quadraticCurveTo(320, hasRibBrim ? brimJoinY + 18 : 494, baseSideX, brimJoinY);
    c.closePath();
  };

  const brimPath = (c: CanvasRenderingContext2D) => {
    const brimTopY = crownBottom - 4;
    const isFolded = beanieConstruction === 'cuffed' || beanieConstruction === 'watch';
    const leftX = isFolded ? 138 : 148;
    const rightX = 640 - leftX;
    const outX = isFolded ? 130 : 144;
    c.beginPath();
    c.moveTo(leftX, brimTopY);
    c.quadraticCurveTo(320, brimTopY + 15, rightX, brimTopY);
    c.bezierCurveTo(640 - outX, brimTopY + 34, 640 - outX - 4, 456, 494, 474);
    c.quadraticCurveTo(488, 483, 476, 484);
    c.quadraticCurveTo(320, 500, 164, 484);
    c.quadraticCurveTo(152, 483, 146, 474);
    c.bezierCurveTo(outX + 4, 456, outX, brimTopY + 34, leftX, brimTopY);
    c.closePath();
  };

  // --- 1. Ground contact shadow ---
  ctx.save();
  ctx.fillStyle = rgba(SHADOW_INK, 0.16);
  ctx.filter = 'blur(8px)';
  ctx.beginPath();
  ctx.ellipse(324, 496, 178, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- 2. Beanie Crown with true spherical decrease warp! ---
  ctx.save();
  ctx.shadowColor = rgba(SHADOW_INK, 0.18);
  ctx.shadowBlur = 28;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = baseYarn;
  crownPath(ctx);
  ctx.fill();
  ctx.restore();

  ctx.save();
  crownPath(ctx);
  ctx.clip();
  ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.12);
  ctx.fillRect(130, 118, 380, 290);

  // Crisp spherical crown decrease warp (clean minimal overlap so V-stitches stay as sharp as mittens!)
  const rowSlices = 36;
  const sliceH = crownH / rowSlices;
  for (let s = 0; s < rowSlices; s++) {
    const v = s / rowSlices; // 0 apex .. 1 brim line
    const y = crownTop + v * crownH;
    const domeWidthFactor =
      beanieConstruction === 'slouchy'
        ? Math.pow(Math.sin(Math.min(1, v * 0.92 + 0.08) * Math.PI * 0.5), 0.55)
        : Math.pow(Math.sin(Math.min(1, v * 0.95 + 0.05) * Math.PI * 0.5), 0.65);
    const drawW = 48 + (crownMaxW - 48) * domeWidthFactor;
    const xLeft = 320 - drawW / 2;
    const sy = v * crownFabric.height;
    const sh = Math.max(1, crownFabric.height / rowSlices);

    const hSlices = 28;
    const hW = drawW / hSlices;
    for (let i = 0; i < hSlices; i++) {
      const u0 = i / hSlices;
      const u1 = (i + 1) / hSlices;
      const mapU = (u: number) => {
        const z = u * 2 - 1;
        const curved = Math.sin(z * Math.PI * 0.5) * 0.52 + z * 0.48;
        return (z * 0.66 + curved * 0.34) * 0.5 + 0.5;
      };
      const su0 = mapU(u0);
      const su1 = mapU(u1);
      const uMid = (u0 + u1) * 0.5;
      const latBow = Math.sin(uMid * Math.PI) * 8 * (1 - v * 0.45);
      ctx.drawImage(
        crownFabric,
        su0 * crownFabric.width,
        sy,
        Math.max(0.5, (su1 - su0) * crownFabric.width),
        sh,
        xLeft + i * hW,
        placement === 'exact' ? y + latBow : y + latBow - 4,
        hW + 0.35,
        sliceH + 0.35,
      );
    }
  }

  // Subtle radial crown decrease shaping lines converging gently toward the pom-pom apex
  for (let d = -2; d <= 2; d++) {
    if (d === 0) continue;
    ctx.save();
    ctx.strokeStyle = rgba(SHADOW_INK, 0.14);
    ctx.lineWidth = 6;
    ctx.filter = 'blur(3px)';
    ctx.beginPath();
    ctx.moveTo(320 + d * 12, 130);
    ctx.quadraticCurveTo(320 + d * 54, 210, 320 + d * 80, 310);
    ctx.stroke();
    ctx.restore();
  }

  // 3D Dome Lighting (broad soft studio light upper-left, wrap shadow around right flank)
  const domeCyl = ctx.createLinearGradient(148, 0, 492, 0);
  domeCyl.addColorStop(0, rgba(SHADOW_INK, 0.30));
  domeCyl.addColorStop(0.18, rgba(SHADOW_INK, 0.06));
  domeCyl.addColorStop(0.38, rgba(WARM_KEY, 0.18));
  domeCyl.addColorStop(0.66, 'rgba(0,0,0,0)');
  domeCyl.addColorStop(0.86, rgba(SHADOW_INK, 0.14));
  domeCyl.addColorStop(1, rgba(SHADOW_INK, 0.36));
  ctx.fillStyle = domeCyl;
  ctx.fillRect(140, 118, 360, 290);

  // Top highlight & soft contact shadow directly beneath the pom-pom
  const pomShadow = ctx.createRadialGradient(320, 146, 6, 320, 152, 54);
  pomShadow.addColorStop(0, rgba(SHADOW_INK, 0.42));
  pomShadow.addColorStop(0.55, rgba(SHADOW_INK, 0.14));
  pomShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pomShadow;
  ctx.fillRect(250, 118, 140, 90);

  // Upward cast shadow from the turned-up brim fold
  if (hasRibBrim) {
    const brimCast = ctx.createLinearGradient(0, crownBottom - 26, 0, crownBottom + 10);
    brimCast.addColorStop(0, 'rgba(0,0,0,0)');
    brimCast.addColorStop(1, rgba(SHADOW_INK, beanieConstruction === 'cuffed' || beanieConstruction === 'watch' ? 0.34 : 0.18));
    ctx.fillStyle = brimCast;
    ctx.fillRect(128, crownBottom - 30, 384, 44);
  }
  ctx.restore();

  // --- 3. Thick Folded Ribbed Brim / Cuff (skipped when ribRows === 0 in exact mode) ---
  if (hasRibBrim) {
  const brimDrawTop = crownBottom - 10;
  const brimDrawH = 496 - brimDrawTop;
  ctx.save();
  ctx.shadowColor = rgba(SHADOW_INK, 0.24);
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = trimColor;
  brimPath(ctx);
  ctx.fill();
  ctx.restore();

  ctx.save();
  brimPath(ctx);
  ctx.clip();
  ctx.fillStyle = mixHex(trimColor, SHADOW_INK, 0.1);
  ctx.fillRect(124, brimDrawTop - 4, 392, brimDrawH + 16);

  // Cylindrically foreshortened vertical rib-knit wrapping smoothly around the cuff!
  drawCylindricalFabric(ctx, brimRib, 132, brimDrawTop, 376, brimDrawH, 0.34, 8, 1.6);

  // Cuff horizontal cylindrical lighting
  const brimCyl = ctx.createLinearGradient(132, 0, 508, 0);
  brimCyl.addColorStop(0, rgba(SHADOW_INK, 0.34));
  brimCyl.addColorStop(0.15, rgba(SHADOW_INK, 0.08));
  brimCyl.addColorStop(0.38, rgba(WARM_KEY, 0.16));
  brimCyl.addColorStop(0.66, 'rgba(0,0,0,0)');
  brimCyl.addColorStop(0.86, rgba(SHADOW_INK, 0.16));
  brimCyl.addColorStop(1, rgba(SHADOW_INK, 0.38));
  ctx.fillStyle = brimCyl;
  ctx.fillRect(124, brimDrawTop - 4, 392, brimDrawH + 16);

  // Plush top rounded roll highlight & bottom cast-on shadow
  const brimV = ctx.createLinearGradient(0, brimDrawTop, 0, 492);
  brimV.addColorStop(0, rgba(WARM_KEY, 0.20));
  brimV.addColorStop(0.22, 'rgba(0,0,0,0)');
  brimV.addColorStop(0.76, 'rgba(0,0,0,0)');
  brimV.addColorStop(1, rgba(SHADOW_INK, 0.38));
  ctx.fillStyle = brimV;
  ctx.fillRect(124, brimDrawTop - 4, 392, brimDrawH + 16);
  ctx.restore();

  // Subtle top-fold crease highlight along the brim roll
  ctx.save();
  ctx.strokeStyle = rgba(WARM_KEY, 0.30);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(144, crownBottom - 1.5);
  ctx.quadraticCurveTo(320, crownBottom + 13.5, 496, crownBottom - 1.5);
  ctx.stroke();
  ctx.restore();

  // Subtle scalloped bottom cast-on shadow edge grounding the ribbed cuff
  ctx.save();
  ctx.strokeStyle = rgba(SHADOW_INK, 0.28);
  ctx.lineWidth = 2.0;
  ctx.setLineDash([4.5, 3.2]);
  ctx.beginPath();
  ctx.moveTo(156, 483.5);
  ctx.quadraticCurveTo(320, 498.5, 484, 483.5);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Minimalist folded suede/linen maker tab sewn neatly on the lower-right cuff edge
  ctx.save();
  ctx.translate(426, 470);
  ctx.rotate(-0.08);
  ctx.shadowColor = rgba(SHADOW_INK, 0.32);
  ctx.shadowBlur = 4;
  ctx.shadowOffsetX = 1;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = luminance(baseYarn) > 0.45 ? '#b99672' : '#d2c2a8';
  ctx.beginPath();
  ctx.roundRect(-17, -11, 34, 21, 3);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // Subtle leather/linen top bevel highlight
  ctx.strokeStyle = 'rgba(255,248,236,0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-16, -10, 32, 19, 2.5);
  ctx.stroke();
  // Crisp stitched corner bar-tacks
  ctx.strokeStyle = rgba(mixHex(baseYarn, '#f5ebd8', 0.4), 0.85);
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-12.5, -6.5);
  ctx.lineTo(-12.5, 3.5);
  ctx.moveTo(12.5, -6.5);
  ctx.lineTo(12.5, 3.5);
  ctx.stroke();
  // Tiny subtle embossed mark (clean horizontal stitch dash)
  ctx.strokeStyle = rgba(SHADOW_INK, 0.25);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-6, -1);
  ctx.lineTo(6, -1);
  ctx.stroke();
  ctx.restore();
  }

  // --- 4. Subtle outer wool fuzz silhouette ---
  strokeEdgeFuzz(
    ctx,
    [
      [148, 384], [150, 290], [184, 198], [244, 144], [320, 128], [396, 144],
      [456, 198], [490, 290], [492, 384], [504, 434], [490, 478], [320, 494],
      [150, 478], [136, 434], [148, 384],
    ],
    baseYarn,
    style,
    1.15,
  );

  // --- 5. Fluffy Radiating Wool Pom-Pom (for cuffed & single brim constructions) ---
  if (showPom) {
    const pomScale = quality === 'modal' ? 3.0 : 1.55;
    const pomRadius = 40;
    const pomCv = getCachedPom(Math.round(pomRadius * pomScale), baseYarn, style);
    const pomDrawSize = pomCv.width / pomScale;
    ctx.save();
    ctx.shadowColor = rgba(SHADOW_INK, 0.24);
    ctx.shadowBlur = 16;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 9;
    ctx.drawImage(pomCv, 320 - pomDrawSize / 2, crownTop - 14 - pomDrawSize / 2, pomDrawSize, pomDrawSize);
    ctx.restore();
  }
}

/**
 * Draw a realistic pair of knitted handwarmers / mittens with curved thumb gussets,
 * ribbed wrist cuffs & top hems, cylindrical hand shading, and live pattern sync.
 */
function drawMittens(
  ctx: CanvasRenderingContext2D,
  doc: ChartRecord,
  baseYarn: string,
  style: YarnStyle,
  placement: KnitPlacement,
  quality: 'live' | 'modal',
  ribType: RibType = '1x1',
  ribRows = 10,
  viewSide: 'front' | 'back' = 'front',
  mittenConstruction: MittenConstruction = 'fingerless',
  brimColor?: string | null,
  borShiftCols?: number,
  mittenOptions?: StoredMittenOptions,
  widthCm?: number,
  heightCm?: number,
) {
  const trimColor = brimColor || baseYarn;
  const effOpts = mittenOptions ?? defaultMittenOptionsForConstruction(mittenConstruction);
  const hasThumb = effOpts.hasThumb;
  const topMode = effOpts.topMode ?? (effOpts.hasFingers ? 'fingers' : mittenConstruction === 'classic' ? 'none' : 'trim');
  const thumbHex = effOpts.thumbColor || null;
  const fingerHex = effOpts.fingerColor || trimColor;
  const hasFingerColorOverride = Boolean(effOpts.fingerColor);
  const effectiveRibRows = Math.max(0, Math.min(doc.height - 1, Math.round(ribRows)));
  const stockinetteRows = placement === 'exact' ? Math.max(1, doc.height - effectiveRibRows) : doc.height;
  const hasRibCuff = effectiveRibRows > 0 || placement !== 'exact';
  const cuffTopY = hasRibCuff ? Math.max(76, Math.min(152, 198 - Math.round(42 + Math.max(4, Math.min(24, ribRows || 10)) * 2.8))) : 196;
  const rawTopRows =
    topMode !== 'none'
      ? effOpts.fingerLengthRows
      : Math.max(2, Math.round(doc.height * 0.08));
  const topTrimRows =
    placement === 'exact' && topMode === 'trim'
      ? Math.min(Math.max(1, stockinetteRows - 1), Math.max(2, Math.round(rawTopRows)))
      : 0;

  const cols = Math.max(12, Math.min(120, doc.width));
  const bodyRows = Math.max(12, Math.min(120, Math.max(1, stockinetteRows - topTrimRows)));
  const stitchDispH = Math.max(4.6, Math.min(9.6, 250 / Math.max(12, bodyRows)));
  const pxScale = quality === 'modal' ? 4.6 : 2.15;
  const ph = Math.max(quality === 'modal' ? 24 : 18, Math.min(quality === 'modal' ? 62 : 42, Math.round(stitchDispH * pxScale)));
  const pw = Math.max(quality === 'modal' ? 19 : 14, Math.round(ph * getActiveStitchAspect()));

  const fabric = renderStockinetteGridCanvas(
    cols,
    bodyRows,
    pw,
    ph,
    (r, c) =>
      placement === 'exact'
        ? sampleExactZoneHex(doc, r, c, cols, bodyRows, topTrimRows, stockinetteRows, baseYarn, baseYarn, viewSide, borShiftCols)
        : samplePlacementHex(doc, r, c, cols, bodyRows, bodyRows * 0.5, cols * 0.5, placement, baseYarn, 'mittens', viewSide),
    baseYarn,
    style,
  );
  const ribPh = Math.max(12, Math.round(ph * 0.95));
  const ribPw = Math.max(10, Math.round(ribPh * 0.9));
  const wristCols = placement === 'exact' ? Math.max(16, Math.min(120, doc.width)) : 26;
  const wristRows = Math.max(4, Math.min(36, ribRows || 10));
  const wristRib = buildTrimRibCanvas(
    doc,
    wristCols,
    wristRows,
    ribPw,
    ribPh,
    baseYarn,
    trimColor,
    style,
    ribType,
    stockinetteRows,
    doc.height,
    viewSide,
    borShiftCols,
    placement === 'exact' && effectiveRibRows > 0,
  );
  const topCols = placement === 'exact' ? Math.max(16, Math.min(120, doc.width)) : 22;
  const topRib = buildTrimRibCanvas(
    doc,
    topCols,
    Math.max(3, topTrimRows || 6),
    ribPw,
    ribPh,
    baseYarn,
    fingerHex,
    style,
    ribType,
    0,
    Math.max(1, topTrimRows),
    viewSide,
    borShiftCols,
    placement === 'exact' && topTrimRows > 0 && !mittenOptions?.fingerColor,
  );

  // Normalized thumb / finger vertical geometry driven by mittenOptions
  const totalRows = Math.max(8, doc.height);
  const autoThumbStart = Math.max(1, Math.round(totalRows * 0.44));
  const thumbStartRow1 = mittenOptions?.thumbStartRow
    ? Math.max(1, Math.min(totalRows - 1, mittenOptions.thumbStartRow))
    : autoThumbStart;
  const thumbLenRows = mittenOptions?.thumbLengthRows ?? 10;
  const thumbWidthScale = mittenOptions ? Math.max(0.55, Math.min(1.55, mittenOptions.thumbWidthSt / 9)) : 1;
  const thumbLenScale = mittenOptions ? Math.max(0.55, Math.min(1.6, thumbLenRows / 10)) : 1;
  // Map 1-based bottom row into local mitten Y (cuff bottom 198 -> top -150)
  const bottomLimitY = hasRibCuff ? 196 : 196;
  const topLimitY = -148;
  const rowToY = (r1: number) => {
    const frac = Math.max(0, Math.min(1, (r1 - 1) / Math.max(1, totalRows - 1)));
    return bottomLimitY + (topLimitY - bottomLimitY) * frac;
  };
  const thumbBaseY = Math.max(-75, Math.min(130, rowToY(thumbStartRow1)));
  const thumbTopY = Math.max(-128, Math.min(thumbBaseY - 22, rowToY(thumbStartRow1 + thumbLenRows)));
  const thumbMidY = (thumbBaseY + thumbTopY) * 0.5;
  const thumbOutX = 70 + 54 * thumbWidthScale;

  // Finger / flap / top trim geometry
  const stWidthCm = (widthCm ?? 21) / Math.max(1, doc.width);
  const rHeightCm = (heightCm ?? 21) / Math.max(1, doc.height);
  const resolvedFingers = resolveMittenFingers(effOpts, doc.width, doc.height, stWidthCm, rHeightCm);
  // Pinky on outer edge (-64) -> Ring -> Middle -> Index on thumb side (+64); mirrored cleanly for right hand
  const fingerOrder = [...resolvedFingers].reverse();
  const totalFingerSt = Math.max(1, fingerOrder.reduce((sum, f) => sum + f.stitches, 0));
  const handTopY = topMode === 'fingers' ? -98 : -148;
  const flapRows = effOpts.fingerLengthRows ?? Math.round(totalRows * 0.24);
  const flapFrac = Math.max(0.14, Math.min(0.46, flapRows / totalRows));
  const flapSeamY = topMode === 'fingers' ? handTopY + 10 : topLimitY + (bottomLimitY - topLimitY) * flapFrac;
  const trimHeightPx = Math.max(18, Math.min(72, 24 + (effOpts.fingerLengthRows ?? 6) * (mittenConstruction === 'convertible' ? 2.6 : 1.6)));
  const fingerBaseYarn = hasFingerColorOverride ? fingerHex : baseYarn;
  const fingerFabric =
    topMode === 'fingers'
      ? getCachedPlainFabric(12, 16, Math.max(12, Math.round(pw * 0.85)), Math.max(14, Math.round(ph * 0.85)), fingerBaseYarn, style)
      : null;
  const fingerUnitPx = 5.4;

  const drawOne = (cx: number, mirror: 1 | -1, tilt: number) => {
    ctx.save();
    ctx.translate(cx, topMode === 'fingers' ? 304 : 286);
    ctx.rotate(tilt);
    ctx.scale(mirror, 1);

    const bodyPath = (c: CanvasRenderingContext2D) => {
      const bottomY = hasRibCuff ? cuffTopY + 4 : 196;
      const isClosed = topMode === 'none' && mittenConstruction === 'classic';
      const hasThumbBump = hasThumb && mittenConstruction !== 'wrist-warmer';
      c.beginPath();
      c.moveTo(-66, bottomY);
      if (isClosed) {
        c.bezierCurveTo(-74, 42, -74, -54, -62, -112);
        c.bezierCurveTo(-50, -168, 50, -168, 62, -112);
        c.bezierCurveTo(72, -74, 72, Math.min(-34, thumbTopY - 12), 70, thumbTopY);
      } else {
        c.bezierCurveTo(-72, 42, -74, topMode === 'fingers' ? -30 : -44, -64, handTopY);
        c.quadraticCurveTo(0, handTopY - 10, 64, handTopY);
        c.bezierCurveTo(72, handTopY + 42, 72, Math.min(handTopY + 60, thumbTopY - 12), 70, thumbTopY);
      }
      if (hasThumbBump) {
        // Curved thumb gusset silhouette scaled by user thumb size & start row
        c.bezierCurveTo(
          70 + 36 * thumbWidthScale,
          thumbTopY - 16 * thumbLenScale,
          thumbOutX,
          thumbMidY - 12,
          thumbOutX - 2,
          thumbMidY + 8,
        );
        c.bezierCurveTo(
          thumbOutX - 6,
          thumbBaseY - 8,
          70 + 28 * thumbWidthScale,
          thumbBaseY + 6,
          70,
          Math.min(bottomY - 8, thumbBaseY + 18),
        );
      } else {
        c.bezierCurveTo(72, 20, 70, 56, 68, 84);
      }
      c.lineTo(66, bottomY);
      if (!hasRibCuff) {
        c.quadraticCurveTo(0, 206, -66, bottomY);
      }
      c.closePath();
    };

    const cuffPath = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      c.moveTo(-62, cuffTopY);
      c.quadraticCurveTo(0, cuffTopY + 10, 62, cuffTopY);
      c.lineTo(58, 198);
      c.quadraticCurveTo(0, 208, -58, 198);
      c.closePath();
    };

    const trimPath = (c: CanvasRenderingContext2D) => {
      const trimBotY = -148 + trimHeightPx;
      c.beginPath();
      c.moveTo(-64, -148);
      c.quadraticCurveTo(0, -160, 64, -148);
      c.lineTo(62, trimBotY);
      c.quadraticCurveTo(0, trimBotY - 10, -62, trimBotY);
      c.closePath();
    };

    // Soft studio contact shadow
    ctx.save();
    ctx.shadowColor = rgba(SHADOW_INK, 0.16);
    ctx.shadowBlur = 24;
    ctx.shadowOffsetX = 6 * mirror;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = mixHex(baseYarn, SHADOW_INK, 0.2);
    bodyPath(ctx);
    ctx.fill();
    cuffPath(ctx);
    ctx.fill();
    ctx.restore();

    // Hand body with cylindrical knit wrap (stockinette mapped strictly between top trim/fingers and wrist cuff)
    ctx.save();
    bodyPath(ctx);
    ctx.clip();
    const bodyDrawTop = topMode === 'fingers' ? handTopY - 6 : -125;
    const bodyDrawH = hasRibCuff ? Math.max(150, cuffTopY - bodyDrawTop + 2) : Math.max(240, 198 - bodyDrawTop);
    drawCylindricalFabric(ctx, fabric, -76, bodyDrawTop, 204, bodyDrawH, 0.28, 3, 0.8);

    // Optional contrast thumb overlay tint
    if (hasThumb && thumbHex && mittenConstruction !== 'wrist-warmer') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(64, thumbTopY - 10);
      ctx.bezierCurveTo(
        70 + 38 * thumbWidthScale,
        thumbTopY - 22 * thumbLenScale,
        thumbOutX + 6,
        thumbMidY - 14,
        thumbOutX + 4,
        thumbMidY + 10,
      );
      ctx.bezierCurveTo(
        thumbOutX - 4,
        thumbBaseY - 4,
        70 + 28 * thumbWidthScale,
        thumbBaseY + 10,
        64,
        thumbBaseY + 22,
      );
      ctx.closePath();
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = thumbHex;
      ctx.fill();
      ctx.restore();
    }

    const bodyLight = ctx.createLinearGradient(-72, 0, 118, 0);
    bodyLight.addColorStop(0, rgba(SHADOW_INK, 0.28));
    bodyLight.addColorStop(0.22, rgba(WARM_KEY, 0.14));
    bodyLight.addColorStop(0.62, 'rgba(0,0,0,0)');
    bodyLight.addColorStop(1, rgba(SHADOW_INK, 0.34));
    ctx.fillStyle = bodyLight;
    ctx.fillRect(-84, -170, 224, 320);
    if (hasThumb && mittenConstruction !== 'wrist-warmer') {
      drawFoldCrease(ctx, 50, thumbMidY + 10, 88, thumbTopY + 12, 16, 0.16, 0.05);
    }
    ctx.restore();

    // Ribbed wrist cuff
    if (hasRibCuff) {
      const cuffH = Math.max(48, 208 - cuffTopY);
      ctx.save();
      cuffPath(ctx);
      ctx.clip();
      drawCylindricalFabric(ctx, wristRib, -64, cuffTopY - 2, 128, cuffH + 2, 0.32, 4, 0.8);
      const cuffLight = ctx.createLinearGradient(-64, 0, 64, 0);
      cuffLight.addColorStop(0, rgba(SHADOW_INK, 0.3));
      cuffLight.addColorStop(0.35, rgba(WARM_KEY, 0.14));
      cuffLight.addColorStop(1, rgba(SHADOW_INK, 0.34));
      ctx.fillStyle = cuffLight;
      ctx.fillRect(-70, cuffTopY - 6, 140, cuffH + 14);
      ctx.restore();
    }

    // Mutually exclusive top edge: 4 distinct knitted finger tubes OR ribbed top trim band
    if (topMode === 'fingers' && fingerFabric) {
      let curX = -64;
      const totalSpan = 128;
      fingerOrder.forEach((f, idx) => {
        const fw = (f.stitches / totalFingerSt) * totalSpan;
        const fh = Math.max(28, Math.min(118, f.rows * fingerUnitPx));
        // Slight anatomical arch across knuckles (pinky sits slightly lower than middle)
        const baseY = handTopY + (f.id === 'pinky' ? 8 : f.id === 'ring' ? 2 : f.id === 'middle' ? 0 : 4);
        const topY = baseY - fh;
        const r = Math.min(fw * 0.48, fh * 0.42);
        const gap = 1.4;
        const fx0 = curX + gap * 0.5;
        const fxW = Math.max(10, fw - gap);

        const fingerPath = (c: CanvasRenderingContext2D) => {
          c.beginPath();
          c.moveTo(fx0, baseY + 8);
          c.lineTo(fx0, topY + r);
          c.arcTo(fx0, topY, fx0 + fxW / 2, topY, r);
          c.arcTo(fx0 + fxW, topY, fx0 + fxW, topY + r, r);
          c.lineTo(fx0 + fxW, baseY + 8);
          c.closePath();
        };

        // Soft studio shadow behind each finger tube
        ctx.save();
        ctx.shadowColor = rgba(SHADOW_INK, 0.14);
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 2 * mirror;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = mixHex(fingerBaseYarn, SHADOW_INK, 0.18);
        fingerPath(ctx);
        ctx.fill();
        ctx.restore();

        ctx.save();
        fingerPath(ctx);
        ctx.clip();
        drawCylindricalFabric(ctx, fingerFabric, fx0 - 2, topY - 2, fxW + 4, fh + 14, 0.34, 1, 0.3);
        const fShade = ctx.createLinearGradient(fx0, 0, fx0 + fxW, 0);
        fShade.addColorStop(0, rgba(SHADOW_INK, 0.28));
        fShade.addColorStop(0.28, rgba(WARM_KEY, 0.16));
        fShade.addColorStop(0.68, 'rgba(0,0,0,0)');
        fShade.addColorStop(1, rgba(SHADOW_INK, 0.34));
        ctx.fillStyle = fShade;
        ctx.fillRect(fx0 - 2, topY - 2, fxW + 4, fh + 14);
        // Subtle knit tip darkening
        const tipShade = ctx.createLinearGradient(0, topY, 0, baseY + 8);
        tipShade.addColorStop(0, rgba(WARM_KEY, 0.08));
        tipShade.addColorStop(0.75, 'rgba(0,0,0,0)');
        tipShade.addColorStop(1, rgba(SHADOW_INK, 0.26));
        ctx.fillStyle = tipShade;
        ctx.fillRect(fx0 - 2, topY - 2, fxW + 4, fh + 14);
        ctx.restore();

        // Crisp subtle separation welt between fingers
        if (idx > 0) {
          ctx.save();
          ctx.strokeStyle = rgba(SHADOW_INK, 0.24);
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(curX, baseY + 6);
          ctx.lineTo(curX, Math.max(topY + r * 0.8, baseY - 18));
          ctx.stroke();
          ctx.restore();
        }
        curX += fw;
      });
    } else if (topMode === 'trim') {
      ctx.save();
      trimPath(ctx);
      ctx.clip();
      drawCylindricalFabric(ctx, topRib, -66, -158, 132, trimHeightPx + 18, 0.3, 2, 0.5);
      if (hasFingerColorOverride && effOpts.fingerColor) {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = effOpts.fingerColor;
        ctx.fillRect(-70, -166, 140, trimHeightPx + 30);
        ctx.globalAlpha = 1;
      }
      const topLight = ctx.createLinearGradient(-66, 0, 66, 0);
      topLight.addColorStop(0, rgba(SHADOW_INK, 0.24));
      topLight.addColorStop(0.4, rgba(WARM_KEY, 0.14));
      topLight.addColorStop(1, rgba(SHADOW_INK, 0.3));
      ctx.fillStyle = topLight;
      ctx.fillRect(-70, -166, 140, trimHeightPx + 30);
      ctx.restore();
    }

    if (mittenConstruction === 'convertible' && topMode !== 'none') {
      drawSeamWelt(ctx, -66, flapSeamY, 0, flapSeamY + 7, 66, flapSeamY, effOpts.fingerColor || baseYarn, 2.4);
    } else if (mittenConstruction === 'wrist-warmer' && hasThumb) {
      // Configurable vertical thumb slot slit
      ctx.save();
      ctx.strokeStyle = thumbHex || rgba(SHADOW_INK, 0.58);
      ctx.lineWidth = Math.max(3.5, Math.min(7, (mittenOptions?.thumbWidthSt ?? 4) * 1.0));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(64, thumbTopY);
      ctx.lineTo(66, Math.min(cuffTopY - 8, thumbBaseY));
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  };

  drawOne(206, 1, -0.055);
  drawOne(434, -1, 0.055);
}

/**
 * Draw a crisp flat-laid blocked knitted swatch/panel for Free Size garments,
 * complete with optional ribbed edge, realistic edge curling shadows, and cm ticks.
 */
function drawFreePanel(
  ctx: CanvasRenderingContext2D,
  doc: ChartRecord,
  baseYarn: string,
  style: YarnStyle,
  quality: 'live' | 'modal',
  ribType: RibType = '1x1',
  ribRows = 0,
  widthCm?: number,
  heightCm?: number,
  brimColor?: string | null,
) {
  const trimColor = brimColor || baseYarn;
  const cols = Math.max(8, Math.min(120, doc.width));
  const effectiveRibRows = Math.max(0, Math.min(doc.height - 1, Math.round(ribRows)));
  const stockinetteRows = Math.max(1, doc.height - effectiveRibRows);
  const rows = Math.max(8, Math.min(120, stockinetteRows));
  const stitchAspect = getActiveStitchAspect();
  const aspect = widthCm && heightCm ? widthCm / Math.max(1, heightCm) : (cols * stitchAspect) / Math.max(1, doc.height);

  const maxW = 430;
  const maxH = 380;
  let drawW = maxW;
  let drawH = drawW / Math.max(0.35, Math.min(3.2, aspect));
  if (drawH > maxH) {
    drawH = maxH;
    drawW = drawH * Math.max(0.35, Math.min(3.2, aspect));
  }
  const ribFrac = effectiveRibRows > 0 && doc.height > 4 ? Math.min(0.45, effectiveRibRows / doc.height) : 0;
  const ribH = drawH * ribFrac;
  const stockH = drawH - ribH;

  const pxScale = quality === 'modal' ? 4.6 : 2.15;
  const ph = Math.max(quality === 'modal' ? 24 : 18, Math.min(quality === 'modal' ? 62 : 42, Math.round((stockH / rows) * pxScale)));
  const pw = Math.max(quality === 'modal' ? 19 : 14, Math.round(ph * stitchAspect));

  const fabric = renderStockinetteGridCanvas(
    cols,
    rows,
    pw,
    ph,
    (r, c) => sampleExactStockinetteHex(doc, r, c, cols, rows, stockinetteRows, baseYarn, 'front'),
    baseYarn,
    style,
  );

  const x = (GARMENT_W - drawW) / 2;
  const y = (GARMENT_H - drawH) / 2 - 4;
  const r = 10;

  const panelPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.roundRect(x, y, drawW, drawH, r);
  };

  // Grounded studio drop shadow
  ctx.save();
  ctx.shadowColor = rgba(SHADOW_INK, 0.18);
  ctx.shadowBlur = 26;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = baseYarn;
  panelPath(ctx);
  ctx.fill();
  ctx.restore();

  // Clipped knitted panel (stockinette stops cleanly at the exact top of the rib band)
  ctx.save();
  panelPath(ctx);
  ctx.clip();
  ctx.drawImage(fabric, x, y, drawW, stockH);

  // Optional bottom rib band proportional to ribRows (now reflects patterns & stripes on bottom rows!)
  if (ribH > 0) {
    const ribCv = buildTrimRibCanvas(
      doc,
      Math.min(120, cols),
      Math.max(4, Math.min(36, effectiveRibRows)),
      pw,
      ph,
      baseYarn,
      trimColor,
      style,
      ribType,
      stockinetteRows,
      doc.height,
      'front',
      0,
      true,
    );
    ctx.drawImage(ribCv, x, y + stockH, drawW, ribH);
    ctx.strokeStyle = rgba(SHADOW_INK, 0.25);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + stockH);
    ctx.lineTo(x + drawW, y + stockH);
    ctx.stroke();
  }

  // Soft studio lighting + subtle curled stockinette edge falloff
  const light = ctx.createLinearGradient(x, y, x + drawW, y + drawH);
  light.addColorStop(0, rgba(WARM_KEY, 0.14));
  light.addColorStop(0.5, 'rgba(0,0,0,0)');
  light.addColorStop(1, rgba(SHADOW_INK, 0.22));
  ctx.fillStyle = light;
  ctx.fillRect(x, y, drawW, drawH);

  ctx.strokeStyle = rgba(SHADOW_INK, 0.22);
  ctx.lineWidth = 8;
  panelPath(ctx);
  ctx.stroke();
  ctx.restore();

  // Dimension ruler ticks (quiet editorial style)
  if (widthCm && heightCm) {
    ctx.save();
    ctx.strokeStyle = 'rgba(22, 30, 36, 0.3)';
    ctx.fillStyle = '#475467';
    ctx.font = '600 11px "DM Sans Variable", sans-serif';
    ctx.lineWidth = 1;

    // Bottom width line
    const by = y + drawH + 18;
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.lineTo(x + drawW, by);
    ctx.moveTo(x, by - 4);
    ctx.lineTo(x, by + 4);
    ctx.moveTo(x + drawW, by - 4);
    ctx.lineTo(x + drawW, by + 4);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${widthCm} cm`, x + drawW / 2, by + 6);

    // Right height line
    const rx = x + drawW + 18;
    ctx.beginPath();
    ctx.moveTo(rx, y);
    ctx.lineTo(rx, y + drawH);
    ctx.moveTo(rx - 4, y);
    ctx.lineTo(rx + 4, y);
    ctx.moveTo(rx - 4, y + drawH);
    ctx.lineTo(rx + 4, y + drawH);
    ctx.stroke();
    ctx.save();
    ctx.translate(rx + 12, y + drawH / 2);
    ctx.rotate(Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${heightCm} cm`, 0, 0);
    ctx.restore();
    ctx.restore();
  }
}

/**
 * Render the entire photorealistic knitwear mockup to a PNG data URL.
 * Embedded cleanly inside KnitwearSvg so zoom/pan and SVG download work seamlessly.
 */
export function renderGarmentDataUrl(
  doc: ChartRecord,
  garment: Garment,
  opts: {
    quality?: 'live' | 'modal';
    baseYarn?: string;
    yarnStyle?: YarnStyle;
    placement?: KnitPlacement;
    construction?: SweaterConstruction;
    /** Sweater front closure: pullover or open button-front cardigan. */
    frontStyle?: SweaterFrontStyle;
    /** Sweater bottom-edge finish: ribbed or rolled stockinette. */
    hemFinish?: SweaterEdgeFinish;
    /** Sweater cuff finish: ribbed or rolled stockinette. */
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
  } = {},
): string {
  if (typeof document === 'undefined') return '';
  const quality = opts.quality ?? 'live';
  const baseYarn = opts.baseYarn ?? KNIT_BASE_YARN;
  const yarnStyle = opts.yarnStyle ?? 'merino';
  const placement = opts.placement ?? 'motif';
  const neutral = opts.neutralBackdrop ?? true;

  const dpr = quality === 'modal' ? 3.2 : 1.75;
  const cv = document.createElement('canvas');
  cv.width = Math.round(GARMENT_W * dpr);
  cv.height = Math.round(GARMENT_H * dpr);
  const ctx = cv.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(dpr, dpr);
  drawStudioBackdrop(ctx, neutral);

  const trimColor = opts.partColors?.hem || opts.brimColor || null;
  if (garment === 'sweater') {
    drawSweater(
      ctx,
      doc,
      baseYarn,
      yarnStyle,
      placement,
      quality,
      opts.construction,
      opts.ribType,
      opts.ribRows,
      opts.viewSide,
      trimColor,
      opts.borShiftCols,
      opts.partColors,
      opts.cuffRibRows,
      opts.neckRibRows,
      opts.frontStyle === 'cardigan',
      opts.sleeveStyle === 'sleeveless',
      opts.measurements,
      opts.cardiganButtons,
      opts.sleeveSize,
      opts.wrapX,
      opts.widthCm,
      opts.heightCm,
      opts.hemFinish,
      opts.cuffFinish,
    );
  } else if (garment === 'mittens') {
    drawMittens(ctx, doc, baseYarn, yarnStyle, placement, quality, opts.ribType, opts.ribRows, opts.viewSide, opts.mittenConstruction, opts.partColors?.cuff || trimColor, opts.borShiftCols, opts.mittenOptions, opts.widthCm, opts.heightCm);
  } else if (garment === 'free') {
    drawFreePanel(ctx, doc, baseYarn, yarnStyle, quality, opts.ribType, opts.ribRows, opts.widthCm, opts.heightCm, trimColor);
  } else {
    drawBeanie(ctx, doc, baseYarn, yarnStyle, placement, quality, opts.ribType, opts.ribRows, opts.viewSide, opts.beanieConstruction, trimColor, opts.showPom, opts.borShiftCols);
  }

  applyCameraGrade(ctx);
  return cv.toDataURL('image/png');
}
