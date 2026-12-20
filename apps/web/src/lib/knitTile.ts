import type { ChartRecord } from '@stitchgrid/core';

export const KNIT_BASE_YARN = '#f1e7d5';

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [241, 231, 213];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Mix color `a` toward color `b` by `t` (0..1). */
export function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

const SHADOW_COLOR = '#2a1c11';

/** Cache of per-color stitch sprites, keyed by resolution and yarn color. */
const spriteCache = new Map<string, HTMLCanvasElement>();

/**
 * One stockinette knit stitch: a braided “V” made of two yarn legs.
 * Each leg gets a dark lower outline, the main yarn color and a soft top highlight,
 * so columns of these sprites read as real interlocking knit stitches.
 */
function getStitchSprite(px: number, yarnHex: string): HTMLCanvasElement {
  const key = `${px}|${yarnHex.toLowerCase()}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const cv = document.createElement('canvas');
  cv.width = px;
  cv.height = px;
  const ctx = cv.getContext('2d')!;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const deep = mixHex(yarnHex, SHADOW_COLOR, 0.46);
  const shade = mixHex(yarnHex, SHADOW_COLOR, 0.2);
  const mid = yarnHex;
  const light = mixHex(yarnHex, '#ffffff', 0.34);
  const bright = mixHex(yarnHex, '#ffffff', 0.58);

  // Draw one yarn leg: shadow pass → body pass → highlight pass
  const leg = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, tilt: number) => {
    // soft dark outline / groove
    ctx.strokeStyle = deep;
    ctx.lineWidth = px * 0.44;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    // shaded lower body
    ctx.strokeStyle = shade;
    ctx.lineWidth = px * 0.36;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    // main yarn color (nudged toward the top/outer edge)
    ctx.strokeStyle = mid;
    ctx.lineWidth = px * 0.27;
    ctx.beginPath();
    ctx.moveTo(x0 + tilt * px * 0.03, y0 + px * 0.01);
    ctx.quadraticCurveTo(cx + tilt * px * 0.03, cy, x1 + tilt * px * 0.015, y1 - px * 0.02);
    ctx.stroke();

    // glossy yarn highlight
    ctx.strokeStyle = light;
    ctx.lineWidth = px * 0.1;
    ctx.beginPath();
    ctx.moveTo(x0 + tilt * px * 0.075, y0 + px * 0.025);
    ctx.quadraticCurveTo(cx + tilt * px * 0.075, cy - px * 0.02, x1 + tilt * px * 0.045, y1 - px * 0.06);
    ctx.stroke();

    // thin sparkle line
    ctx.strokeStyle = bright;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = px * 0.035;
    ctx.beginPath();
    ctx.moveTo(x0 + tilt * px * 0.09, y0 + px * 0.04);
    ctx.quadraticCurveTo(cx + tilt * px * 0.09, cy - px * 0.03, x1 + tilt * px * 0.055, y1 - px * 0.075);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  // Left leg leans down-right, right leg leans down-left; their tips meet at the bottom of the V.
  leg(px * 0.28, px * 0.23, px * 0.33, px * 0.52, px * 0.475, px * 0.79, -1);
  // Slight darker seam where the right leg crosses over the left at the tip
  ctx.strokeStyle = deep;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = px * 0.03;
  ctx.beginPath();
  ctx.moveTo(px * 0.5, px * 0.63);
  ctx.lineTo(px * 0.49, px * 0.8);
  ctx.stroke();
  ctx.globalAlpha = 1;
  leg(px * 0.72, px * 0.23, px * 0.67, px * 0.52, px * 0.525, px * 0.79, 1);

  // dark gap at the top notch between the legs, where the stitch emerges from the row above
  ctx.fillStyle = deep;
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.ellipse(px * 0.5, px * 0.17, px * 0.075, px * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  spriteCache.set(key, cv);
  return cv;
}

export function knitPxPerStitch(maxSide: number, quality: 'live' | 'modal'): number {
  const target = quality === 'modal' ? 1600 : 860;
  return Math.max(quality === 'modal' ? 12 : 10, Math.min(quality === 'modal' ? 56 : 34, Math.floor(target / Math.max(1, maxSide))));
}

/**
 * Render the whole chart as a tile of realistic stockinette knit stitches.
 * Empty squares become base-yarn stitches so the fabric is continuous.
 */
export function renderStitchTile(doc: ChartRecord, pxPerStitch: number): string {
  if (typeof document === 'undefined') return '';
  const P = Math.max(6, Math.round(pxPerStitch));
  const cv = document.createElement('canvas');
  cv.width = doc.width * P;
  cv.height = doc.height * P;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';

  // deep groove color shows between stitches / where the V notch opens
  ctx.fillStyle = mixHex(KNIT_BASE_YARN, SHADOW_COLOR, 0.4);
  ctx.fillRect(0, 0, cv.width, cv.height);

  const baseSprite = getStitchSprite(P, KNIT_BASE_YARN);
  const sprites = doc.palette.map((c) => getStitchSprite(P, c.hex));
  for (let r = 0; r < doc.height; r++) {
    for (let c = 0; c < doc.width; c++) {
      const idx = doc.cells[r]?.[c] ?? -1;
      const sp = idx >= 0 && idx < sprites.length ? sprites[idx]! : baseSprite;
      ctx.drawImage(sp, c * P, r * P);
    }
  }
  return cv.toDataURL('image/png');
}

/** Small base-yarn stockinette tile (2×2 stitches) used for the pom-pom. */
export function renderBaseYarnTile(baseYarn = KNIT_BASE_YARN): string {
  if (typeof document === 'undefined') return '';
  const P = 26;
  const cv = document.createElement('canvas');
  cv.width = P * 2;
  cv.height = P * 2;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.4);
  ctx.fillRect(0, 0, cv.width, cv.height);
  const sp = getStitchSprite(P, baseYarn);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) ctx.drawImage(sp, c * P, r * P);
  return cv.toDataURL('image/png');
}

/**
 * Real rib-knit tile for cuffs, hems and brims:
 * alternating raised knit columns (V stitches) and recessed purl columns with horizontal bumps.
 */
export function renderRibTile(baseYarn = KNIT_BASE_YARN): string {
  if (typeof document === 'undefined') return '';
  const P = 24;
  const cols = 4;
  const rows = 2;
  const cv = document.createElement('canvas');
  cv.width = cols * P;
  cv.height = rows * P;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.42);
  ctx.fillRect(0, 0, cv.width, cv.height);
  const knitSprite = getStitchSprite(P, baseYarn);
  for (let k = 0; k < cols; k++) {
    if (k % 2 === 0) {
      // raised knit column: stacked V stitches
      for (let r = 0; r < rows; r++) ctx.drawImage(knitSprite, k * P, r * P);
    } else {
      // recessed purl column: rows of horizontal purl bumps
      for (let r = 0; r < rows; r++) {
        const x = k * P;
        const y = r * P;
        const bumpW = P * 0.68;
        const bumpH = P * 0.34;
        const cx = x + P * 0.5;
        const cy = y + P * 0.5;
        // shadow under bump
        ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.38);
        ctx.beginPath();
        ctx.roundRect(cx - bumpW / 2, cy - bumpH / 2 + P * 0.12, bumpW, bumpH, bumpH / 2);
        ctx.fill();
        // bump body (slightly recessed tint)
        ctx.fillStyle = mixHex(baseYarn, SHADOW_COLOR, 0.13);
        ctx.beginPath();
        ctx.roundRect(cx - bumpW / 2, cy - bumpH / 2, bumpW, bumpH, bumpH / 2);
        ctx.fill();
        // top highlight
        ctx.fillStyle = mixHex(baseYarn, '#ffffff', 0.3);
        ctx.beginPath();
        ctx.roundRect(cx - bumpW * 0.36, cy - bumpH * 0.32, bumpW * 0.72, bumpH * 0.3, bumpH * 0.15);
        ctx.fill();
      }
    }
  }
  return cv.toDataURL('image/png');
}
