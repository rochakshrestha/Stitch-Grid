import { randomUUID } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { and, desc, eq } from 'drizzle-orm';
import {
  ChartError,
  DEFAULT_KNIT_SHADER_PARAMS,
  KNIT_PARAM_BOUNDS,
  blendKnitShaderParams,
  clampKnitShaderParams,
  type KnitCalibrationProfile,
  type KnitSampleMetrics,
  type KnitSampleRecord,
  type KnitShaderParams,
} from '@stitchgrid/core';
import type { AppDb } from './db/client.ts';
import {
  knitCalibrationProfiles,
  knitCalibrationSamples,
  type KnitCalibrationSampleRow,
} from './db/schema.ts';
import { NotFoundError } from './charts.ts';

export const MAX_KNIT_SAMPLE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_KNIT_SAMPLES = 40;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'tiff', 'gif']);
const ANALYSIS_MAX_SIDE = 640;
const THUMB_SIZE = 128;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function toSampleRecord(row: KnitCalibrationSampleRow): KnitSampleRecord {
  return {
    id: row.id,
    label: row.label,
    width: row.width,
    height: row.height,
    thumbnailDataUrl: row.thumbnailDataUrl,
    metrics: row.metrics,
    derivedParams: clampKnitShaderParams(row.derivedParams),
    enabled: Boolean(row.enabled),
    createdAt: row.createdAt,
  };
}

/**
 * Find the strongest periodic repeat lag in a 1D zero-mean signal using
 * normalized autocorrelation. Returns null if no clear periodicity exists.
 */
function findAutocorrelationPeak(signal: Float32Array, minLag: number, maxLag: number): { lag: number; strength: number } | null {
  const n = signal.length;
  if (n < minLag * 2 + 4) return null;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += signal[i]! * signal[i]!;
  if (energy <= 1e-6) return null;

  const upper = Math.min(maxLag, Math.floor(n / 2.2));
  if (upper <= minLag + 1) return null;

  const corr = new Float32Array(upper + 1);
  for (let lag = minLag; lag <= upper; lag++) {
    let sum = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) {
      sum += signal[i]! * signal[i + lag]!;
    }
    corr[lag] = (sum / count) / (energy / n);
  }

  let bestLag = -1;
  let bestVal = -Infinity;
  for (let lag = minLag + 1; lag < upper; lag++) {
    const val = corr[lag]!;
    if (val > corr[lag - 1]! && val >= corr[lag + 1]! && val > bestVal) {
      bestVal = val;
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestVal < 0.08) return null;
  return { lag: bestLag, strength: clamp(bestVal, 0, 1) };
}

/**
 * Compute deterministic stockinette stitch visual metrics and calibrated shader
 * parameters directly from a real knitwear photo's decoded RGB pixels.
 */
export async function analyzeStockinetteImage(inputBytes: Uint8Array): Promise<{
  width: number;
  height: number;
  thumbnailDataUrl: string;
  metrics: KnitSampleMetrics;
  derivedParams: KnitShaderParams;
}> {
  if (inputBytes.byteLength === 0) {
    throw new ChartError('Uploaded image file is empty.');
  }
  if (inputBytes.byteLength > MAX_KNIT_SAMPLE_BYTES) {
    throw new ChartError('Image exceeds the 10 MB upload limit.');
  }

  const buf = Buffer.from(inputBytes);
  let meta: Metadata;
  try {
    meta = await sharp(buf, { limitInputPixels: 25_000_000 }).metadata();
  } catch {
    throw new ChartError('Could not decode image. Please upload a valid JPEG, PNG, or WebP photo.');
  }

  const fmt = (meta.format ?? '').toLowerCase();
  if (!ALLOWED_FORMATS.has(fmt)) {
    throw new ChartError(`Unsupported image format "${fmt || 'unknown'}". Upload a JPEG, PNG, or WebP photo.`);
  }

  // Generate safe re-encoded JPEG thumbnail (never echoes raw uploaded bytes or SVG).
  const thumbBuf = await sharp(buf, { limitInputPixels: 25_000_000 })
    .rotate()
    .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover', position: 'centre' })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
  const thumbnailDataUrl = `data:image/jpeg;base64,${thumbBuf.toString('base64')}`;

  // Extract normalized RGB pixels at higher resolution so yarn twist, V-legs, and wool fuzz survive.
  const extractPixels = async (cropFraction: number) => {
    let pipe = sharp(buf, { limitInputPixels: 25_000_000 }).rotate();
    if (cropFraction < 1) {
      const oriented = await sharp(buf, { limitInputPixels: 25_000_000 })
        .rotate()
        .toBuffer({ resolveWithObject: true });
      const side = Math.max(64, Math.floor(Math.min(oriented.info.width, oriented.info.height) * cropFraction));
      const left = Math.max(0, Math.floor((oriented.info.width - side) / 2));
      const top = Math.max(0, Math.floor((oriented.info.height - side) / 2));
      pipe = sharp(oriented.data).extract({ left, top, width: side, height: side });
    }
    return pipe
      .resize(ANALYSIS_MAX_SIDE, ANALYSIS_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
  };

  let { data, info } = await extractPixels(1);
  if (info.width < 24 || info.height < 24 || info.channels < 3) {
    throw new ChartError('Image is too small to measure stockinette stitches. Upload at least a 64×64 crop.');
  }

  // If full frame shows too-tiny stitches (common on whole-garment photos), auto-zoom to center 50% crop.
  const measurePitch = (pixels: Buffer, pw: number, ph: number, channels: number) => {
    const cnt = pw * ph;
    const l = new Float32Array(cnt);
    for (let i = 0; i < cnt; i++) {
      l[i] = (0.2126 * pixels[i * channels]! + 0.7152 * pixels[i * channels + 1]! + 0.0722 * pixels[i * channels + 2]!) / 255;
    }
    const iw = Math.max(8, Math.ceil(pw * 0.88) - Math.floor(pw * 0.12));
    const ih = Math.max(8, Math.ceil(ph * 0.88) - Math.floor(ph * 0.12));
    const x0 = Math.floor(pw * 0.12);
    const y0 = Math.floor(ph * 0.12);
    const colP = new Float32Array(iw);
    for (let y = y0; y < y0 + ih; y++) {
      for (let x = x0; x < x0 + iw; x++) colP[x - x0]! += l[y * pw + x]!;
    }
    const meanC = colP.reduce((a, b) => a + b, 0) / Math.max(1, iw);
    for (let i = 0; i < iw; i++) colP[i] = colP[i]! / ih - meanC / ih;
    return findAutocorrelationPeak(colP, 6, Math.floor(iw / 2.5));
  };

  let w = info.width;
  let h = info.height;
  let ch = info.channels;
  if ((meta.width ?? w) >= 500 && (meta.height ?? h) >= 500) {
    const firstPitch = measurePitch(data, w, h, ch);
    if (!firstPitch || firstPitch.lag < 10) {
      const zoomed = await extractPixels(0.5);
      const zoomPitch = measurePitch(zoomed.data, zoomed.info.width, zoomed.info.height, zoomed.info.channels);
      if (zoomPitch && (!firstPitch || zoomPitch.strength > firstPitch.strength)) {
        data = zoomed.data;
        info = zoomed.info;
        w = info.width;
        h = info.height;
        ch = info.channels;
      }
    }
  }

  const count = w * h;
  const lum = new Float32Array(count);
  const sat = new Float32Array(count);
  let sumLum = 0;
  let sumSat = 0;

  for (let i = 0; i < count; i++) {
    const r = data[i * ch]! / 255;
    const g = data[i * ch + 1]! / 255;
    const b = data[i * ch + 2]! / 255;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const s = mx > 0.01 ? (mx - mn) / mx : 0;
    lum[i] = y;
    sat[i] = s;
    sumLum += y;
    sumSat += s;
  }

  const meanLuminance = sumLum / count;
  const saturation = sumSat / count;

  // Luminance histogram for robust p10 / p50 / p95 spread (handles dark vs cream swatches cleanly).
  const hist = new Uint32Array(256);
  for (let i = 0; i < count; i++) {
    const bin = Math.max(0, Math.min(255, Math.round(lum[i]! * 255)));
    hist[bin]!++;
  }
  const percentile = (p: number) => {
    const target = Math.floor(count * p);
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i]!;
      if (acc >= target) return i / 255;
    }
    return 1;
  };
  const p10 = percentile(0.1);
  const p50 = percentile(0.5);
  const p95 = percentile(0.95);
  const highlightSpread = Math.max(0, p95 - p50);
  const shadowSpread = Math.max(0, p50 - p10);

  // Build lighting-normalized luminance via fast separable box blur subtraction.
  const win = Math.max(11, Math.min(45, Math.round(Math.min(w, h) * 0.09)));
  const halfWin = Math.floor(win / 2);
  const tmp = new Float32Array(count);
  const hp = new Float32Array(count);

  for (let y = 0; y < h; y++) {
    let acc = 0;
    const rowOff = y * w;
    for (let x = -halfWin; x <= halfWin; x++) {
      acc += lum[rowOff + Math.max(0, Math.min(w - 1, x))]!;
    }
    for (let x = 0; x < w; x++) {
      tmp[rowOff + x] = acc / win;
      const outX = Math.max(0, Math.min(w - 1, x - halfWin));
      const inX = Math.max(0, Math.min(w - 1, x + halfWin + 1));
      acc += lum[rowOff + inX]! - lum[rowOff + outX]!;
    }
  }
  let sumSqHp = 0;
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -halfWin; y <= halfWin; y++) {
      acc += tmp[Math.max(0, Math.min(h - 1, y)) * w + x]!;
    }
    for (let y = 0; y < h; y++) {
      const localMean = acc / win;
      const v = lum[y * w + x]! - localMean;
      hp[y * w + x] = v;
      sumSqHp += v * v;
      const outY = Math.max(0, Math.min(h - 1, y - halfWin));
      const inY = Math.max(0, Math.min(h - 1, y + halfWin + 1));
      acc += tmp[inY * w + x]! - tmp[outY * w + x]!;
    }
  }
  const contrast = Math.sqrt(sumSqHp / count);

  // Measure column & row projections on central 76% crop to avoid edges/borders.
  const cx0 = Math.floor(w * 0.12);
  const cx1 = Math.ceil(w * 0.88);
  const cy0 = Math.floor(h * 0.12);
  const cy1 = Math.ceil(h * 0.88);
  const cw = Math.max(8, cx1 - cx0);
  const chInner = Math.max(8, cy1 - cy0);

  const colProj = new Float32Array(cw);
  const rowProj = new Float32Array(chInner);
  for (let y = cy0; y < cy1; y++) {
    const rIdx = y - cy0;
    for (let x = cx0; x < cx1; x++) {
      const v = hp[y * w + x]!;
      colProj[x - cx0]! += v;
      rowProj[rIdx]! += v;
    }
  }
  for (let i = 0; i < cw; i++) colProj[i]! /= chInner;
  for (let i = 0; i < chInner; i++) rowProj[i]! /= cw;

  // Autocorrelation pitch detection (stitch width & height in pixels).
  const xPeak = findAutocorrelationPeak(colProj, 6, Math.floor(cw / 2.2));
  const yPeak = findAutocorrelationPeak(rowProj, 6, Math.floor(chInner / 2.2));
  const stitchPitchPxX = xPeak ? xPeak.lag : null;
  const stitchPitchPxY = yPeak ? yPeak.lag : null;
  const detectedCols = stitchPitchPxX ? Math.max(1, Math.round(w / stitchPitchPxX)) : null;
  const detectedRows = stitchPitchPxY ? Math.max(1, Math.round(h / stitchPitchPxY)) : null;
  const aspectRatio =
    stitchPitchPxX && stitchPitchPxY
      ? clamp(stitchPitchPxY / stitchPitchPxX, 0.75, 1.55)
      : null;

  // Vertical column valley depth relative to overall local contrast.
  let colVar = 0;
  for (let i = 0; i < cw; i++) colVar += colProj[i]! * colProj[i]!;
  const colStd = Math.sqrt(colVar / cw);
  const valleyDepth = contrast > 0.005 ? clamp(colStd / contrast, 0, 1.5) : 0.45;

  // Gradient / Sobel diagonal energy (twist visibility) + Laplacian high-freq (wool fuzz / halo).
  let gradTotal = 0;
  let diagSum = 0;
  let diagBalanceSum = 0;
  let lapSum = 0;
  let colorJumpCount = 0;
  let innerPixels = 0;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx =
        -lum[idx - w - 1]! + lum[idx - w + 1]! +
        -2 * lum[idx - 1]! + 2 * lum[idx + 1]! +
        -lum[idx + w - 1]! + lum[idx + w + 1]!;
      const gy =
        -lum[idx - w - 1]! - 2 * lum[idx - w]! - lum[idx - w + 1]! +
        lum[idx + w - 1]! + 2 * lum[idx + w]! + lum[idx + w + 1]!;
      const mag = Math.hypot(gx, gy);
      const d1 = Math.abs(gx + gy) * 0.7071;
      const d2 = Math.abs(gx - gy) * 0.7071;
      gradTotal += mag;
      diagSum += d1 + d2;
      diagBalanceSum += Math.min(d1, d2) * 2; // High when BOTH '/' and '\' V-legs are strongly present!

      const lap = Math.abs(
        4 * lum[idx]! - lum[idx - 1]! - lum[idx + 1]! - lum[idx - w]! - lum[idx + w]!,
      );
      lapSum += lap;

      // Colorwork boundary transitions (large local RGB distance).
      const p0 = idx * ch;
      const pr = (idx + 1) * ch;
      const pd = (idx + w) * ch;
      const dr = Math.abs(data[p0]! - data[pr]!) + Math.abs(data[p0 + 1]! - data[pr + 1]!) + Math.abs(data[p0 + 2]! - data[pr + 2]!);
      const dd = Math.abs(data[p0]! - data[pd]!) + Math.abs(data[p0 + 1]! - data[pd + 1]!) + Math.abs(data[p0 + 2]! - data[pd + 2]!);
      if (dr > 105 || dd > 105) colorJumpCount++;
      innerPixels++;
    }
  }

  const avgGrad = gradTotal / Math.max(1, innerPixels);
  const diagonalEnergy = gradTotal > 1e-6 ? clamp(diagBalanceSum / (gradTotal * 1.45), 0, 1) : 0.4;
  const highFreqEnergy = avgGrad > 1e-5 ? clamp((lapSum / innerPixels) / (avgGrad * 1.2), 0, 1.5) : 0.4;
  const colorTransitions = clamp((colorJumpCount / Math.max(1, innerPixels)) * 12, 0, 1);

  // Twist periodicity: ratio of fine diagonal detail normalized by contrast.
  const twistPeriodicity = clamp((diagonalEnergy * 0.65) + clamp(avgGrad * 1.15, 0, 0.35), 0, 1);

  // Heather variance: measure tile-to-tile mean luminance drift across a 6x6 grid.
  const gridN = 6;
  const tw = Math.max(1, Math.floor(w / gridN));
  const th = Math.max(1, Math.floor(h / gridN));
  const tileMeans: number[] = [];
  for (let gy = 0; gy < gridN; gy++) {
    for (let gx = 0; gx < gridN; gx++) {
      let s = 0;
      let c = 0;
      for (let y = gy * th; y < Math.min(h, (gy + 1) * th); y++) {
        for (let x = gx * tw; x < Math.min(w, (gx + 1) * tw); x++) {
          s += lum[y * w + x]!;
          c++;
        }
      }
      if (c > 0) tileMeans.push(s / c);
    }
  }
  const tileAvg = tileMeans.reduce((a, b) => a + b, 0) / Math.max(1, tileMeans.length);
  const tileVar = tileMeans.reduce((a, b) => a + (b - tileAvg) ** 2, 0) / Math.max(1, tileMeans.length);
  const heatherVariance = clamp(Math.sqrt(tileVar), 0, 0.35);

  // Confidence score for weighting samples during global training.
  const periodicityBonus = (xPeak?.strength ?? 0) * 28 + (yPeak?.strength ?? 0) * 16;
  const contrastBonus = clamp(contrast / 0.14, 0, 1) * 28;
  const diagBonus = clamp(diagonalEnergy / 0.55, 0, 1) * 18;
  const resBonus = Math.min(1, (Math.min(w, h) - 32) / 180) * 10;
  const qualityScore = Math.round(clamp(periodicityBonus + contrastBonus + diagBonus + resBonus, 12, 99));

  const metrics: KnitSampleMetrics = {
    detectedCols,
    detectedRows,
    stitchPitchPxX,
    stitchPitchPxY,
    aspectRatio: aspectRatio ? round3(aspectRatio) : null,
    contrast: round3(contrast),
    valleyDepth: round3(valleyDepth),
    highFreqEnergy: round3(highFreqEnergy),
    diagonalEnergy: round3(diagonalEnergy),
    twistPeriodicity: round3(twistPeriodicity),
    meanLuminance: round3(meanLuminance),
    saturation: round3(saturation),
    highlightSpread: round3(highlightSpread),
    shadowSpread: round3(shadowSpread),
    heatherVariance: round3(heatherVariance),
    colorTransitions: round3(colorTransitions),
    qualityScore,
  };

  // Map real physical measurements across the full expressive shader range
  // so distinct knitwear textures (plump roving, crisp merino, fuzzy mohair, deep Fair Isle)
  // show an immediately visible difference from the built-in default.
  const toneNorm = 0.65 + (1 - Math.abs(meanLuminance - 0.55)) * 0.65;
  const effContrast = clamp(contrast * toneNorm, 0.03, 0.34);
  const fuzzIndex = clamp((highFreqEnergy - 0.24) / 0.58, 0, 1);
  const twistIndex = clamp((twistPeriodicity - 0.2) / 0.52, 0, 1);
  const valleyIndex = clamp(valleyDepth / 0.72, 0, 1);
  const reliefIndex = clamp((effContrast - 0.04) / 0.16, 0, 1);

  const derivedParams = clampKnitShaderParams({
    legRadius: 0.205 + (1 - valleyIndex) * 0.095 + fuzzIndex * 0.032,
    plyCount: 1.0 + twistIndex * 1.9,
    plyRadiusScale: 0.44 + (1 - twistIndex) * 0.14 + fuzzIndex * 0.05,
    orbitScale: 0.38 + twistIndex * 0.28,
    fuzzCount: Math.round(4 + fuzzIndex * 60),
    fuzzLength: 0.07 + fuzzIndex * 0.36,
    fuzzAlpha: 0.1 + fuzzIndex * 0.42,
    aoStrength: 0.24 + valleyIndex * 0.44 + reliefIndex * 0.18,
    highlightStrength: 0.09 + clamp(highlightSpread * 1.25, 0, 0.42),
    rimSheen: 0.12 + fuzzIndex * 0.3 + clamp(highlightSpread * 0.45, 0, 0.18),
    heatherAmount: 0.018 + clamp(heatherVariance * 0.55, 0, 0.115),
    jitter: 0.008 + clamp(heatherVariance * 0.16 + (1 - (xPeak?.strength ?? 0.35)) * 0.016, 0, 0.036),
    stitchAspect: aspectRatio ? clamp(aspectRatio, 0.85, 1.5) : DEFAULT_KNIT_SHADER_PARAMS.stitchAspect,
    valleyDarkness: 0.18 + valleyIndex * 0.48 + clamp(shadowSpread * 0.42, 0, 0.18),
    colorworkBleed: clamp(0.06 + fuzzIndex * 0.28 + colorTransitions * 0.2, 0.02, 0.52),
  });

  return {
    width: meta.width ?? w,
    height: meta.height ?? h,
    thumbnailDataUrl,
    metrics,
    derivedParams,
  };
}

function weightedAverageParams(samples: KnitSampleRecord[]): KnitShaderParams {
  if (samples.length === 0) return { ...DEFAULT_KNIT_SHADER_PARAMS };
  let totalW = 0;
  const sums = {} as Record<keyof KnitShaderParams, number>;
  for (const k of Object.keys(KNIT_PARAM_BOUNDS) as Array<keyof KnitShaderParams>) sums[k] = 0;

  for (const s of samples) {
    const w = Math.max(0.15, (s.metrics.qualityScore || 50) / 100);
    totalW += w;
    for (const k of Object.keys(KNIT_PARAM_BOUNDS) as Array<keyof KnitShaderParams>) {
      sums[k] += s.derivedParams[k] * w;
    }
  }

  const raw = {} as KnitShaderParams;
  for (const k of Object.keys(KNIT_PARAM_BOUNDS) as Array<keyof KnitShaderParams>) {
    raw[k] = sums[k] / Math.max(1e-6, totalW);
  }
  const avg = clampKnitShaderParams(raw);

  // Apply 90% on a single sample so the uploaded photo's effect is immediately visible, 100% on 2+.
  const confidence = samples.length === 1 ? 0.9 : 1;
  return blendKnitShaderParams(DEFAULT_KNIT_SHADER_PARAMS, avg, confidence);
}

function profileId(ownerId: string): string {
  return `profile:${ownerId}`;
}

export function listKnitSamples(db: AppDb, ownerId: string): KnitSampleRecord[] {
  const rows = db
    .select()
    .from(knitCalibrationSamples)
    .where(eq(knitCalibrationSamples.ownerId, ownerId))
    .orderBy(desc(knitCalibrationSamples.createdAt))
    .all();
  return rows.map(toSampleRecord);
}

function saveProfile(
  db: AppDb,
  ownerId: string,
  mode: 'default' | 'calibrated',
  params: KnitShaderParams,
): KnitCalibrationProfile {
  const now = new Date().toISOString();
  const safe = clampKnitShaderParams(params);
  const id = profileId(ownerId);
  db.insert(knitCalibrationProfiles)
    .values({ id, ownerId, mode, params: safe, updatedAt: now })
    .onConflictDoUpdate({
      target: knitCalibrationProfiles.id,
      set: { ownerId, mode, params: safe, updatedAt: now },
    })
    .run();

  const samples = listKnitSamples(db, ownerId);
  return {
    id: 'global',
    mode,
    sampleCount: samples.length,
    enabledSampleCount: samples.filter((s) => s.enabled).length,
    params: safe,
    updatedAt: now,
  };
}

export function recomputeGlobalProfile(db: AppDb, ownerId: string): KnitCalibrationProfile {
  const enabled = listKnitSamples(db, ownerId).filter((s) => s.enabled);
  if (enabled.length === 0) {
    return saveProfile(db, ownerId, 'default', DEFAULT_KNIT_SHADER_PARAMS);
  }
  const trained = weightedAverageParams(enabled);
  return saveProfile(db, ownerId, 'calibrated', trained);
}

export function getCalibrationSnapshot(
  db: AppDb,
  ownerId: string,
): {
  profile: KnitCalibrationProfile;
  samples: KnitSampleRecord[];
} {
  const samples = listKnitSamples(db, ownerId);
  const row = db
    .select()
    .from(knitCalibrationProfiles)
    .where(eq(knitCalibrationProfiles.id, profileId(ownerId)))
    .get();

  const mode = row?.mode === 'calibrated' ? 'calibrated' : 'default';
  const profile: KnitCalibrationProfile = {
    id: 'global',
    mode,
    sampleCount: samples.length,
    enabledSampleCount: samples.filter((s) => s.enabled).length,
    params: row ? clampKnitShaderParams(row.params) : { ...DEFAULT_KNIT_SHADER_PARAMS },
    updatedAt: row?.updatedAt ?? new Date(0).toISOString(),
  };

  return { profile, samples };
}

export async function ingestKnitSample(
  db: AppDb,
  ownerId: string,
  input: { bytes: Uint8Array; label?: string },
): Promise<{ sample: KnitSampleRecord; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }> {
  const existing = listKnitSamples(db, ownerId);
  if (existing.length >= MAX_KNIT_SAMPLES) {
    throw new ChartError(`Training library is full (${MAX_KNIT_SAMPLES} photos max). Remove an older sample first.`);
  }

  const analysis = await analyzeStockinetteImage(input.bytes);
  const id = `ks_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const now = new Date().toISOString();
  const fresh = listKnitSamples(db, ownerId);
  if (fresh.length >= MAX_KNIT_SAMPLES) {
    throw new ChartError(`Training library is full (${MAX_KNIT_SAMPLES} photos max). Remove an older sample first.`);
  }
  const cleanLabel = (input.label ?? '').trim().replace(/[^\w\s.\-()]/g, '').slice(0, 60) || `Swatch ${fresh.length + 1}`;

  const row: KnitCalibrationSampleRow = {
    id,
    ownerId,
    label: cleanLabel,
    width: analysis.width,
    height: analysis.height,
    thumbnailDataUrl: analysis.thumbnailDataUrl,
    metrics: analysis.metrics,
    derivedParams: analysis.derivedParams,
    enabled: true,
    createdAt: now,
  };

  db.insert(knitCalibrationSamples).values(row).run();
  const profile = recomputeGlobalProfile(db, ownerId);
  return { sample: toSampleRecord(row), profile, samples: listKnitSamples(db, ownerId) };
}

export function updateKnitSample(
  db: AppDb,
  ownerId: string,
  id: string,
  patch: { label?: string; enabled?: boolean },
): { sample: KnitSampleRecord; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] } {
  const existing = db
    .select()
    .from(knitCalibrationSamples)
    .where(and(eq(knitCalibrationSamples.id, id), eq(knitCalibrationSamples.ownerId, ownerId)))
    .get();
  if (!existing) throw new NotFoundError('Training sample not found.');

  const nextLabel =
    patch.label !== undefined
      ? patch.label.trim().replace(/[^\w\s.\-()]/g, '').slice(0, 60) || existing.label
      : existing.label;
  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : Boolean(existing.enabled);

  db.update(knitCalibrationSamples)
    .set({ label: nextLabel, enabled: nextEnabled })
    .where(and(eq(knitCalibrationSamples.id, id), eq(knitCalibrationSamples.ownerId, ownerId)))
    .run();

  const profile =
    patch.enabled !== undefined ? recomputeGlobalProfile(db, ownerId) : getCalibrationSnapshot(db, ownerId).profile;
  const updated = db
    .select()
    .from(knitCalibrationSamples)
    .where(and(eq(knitCalibrationSamples.id, id), eq(knitCalibrationSamples.ownerId, ownerId)))
    .get()!;

  return { sample: toSampleRecord(updated), profile, samples: listKnitSamples(db, ownerId) };
}

export function deleteKnitSample(
  db: AppDb,
  ownerId: string,
  id: string,
): { ok: true; id: string; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] } {
  const existing = db
    .select()
    .from(knitCalibrationSamples)
    .where(and(eq(knitCalibrationSamples.id, id), eq(knitCalibrationSamples.ownerId, ownerId)))
    .get();
  if (!existing) throw new NotFoundError('Training sample not found.');

  db.delete(knitCalibrationSamples)
    .where(and(eq(knitCalibrationSamples.id, id), eq(knitCalibrationSamples.ownerId, ownerId)))
    .run();
  const profile = recomputeGlobalProfile(db, ownerId);
  return { ok: true, id, profile, samples: listKnitSamples(db, ownerId) };
}

export function updateCalibrationProfile(
  db: AppDb,
  ownerId: string,
  input: { mode?: 'default' | 'calibrated'; params?: Partial<KnitShaderParams>; retrain?: boolean },
): { profile: KnitCalibrationProfile; samples: KnitSampleRecord[] } {
  if (input.retrain) {
    const profile = recomputeGlobalProfile(db, ownerId);
    return { profile, samples: listKnitSamples(db, ownerId) };
  }
  const current = getCalibrationSnapshot(db, ownerId).profile;
  const nextMode = input.mode ?? current.mode;
  const nextParams =
    input.params !== undefined
      ? clampKnitShaderParams({ ...current.params, ...input.params }, current.params)
      : nextMode === 'default'
        ? DEFAULT_KNIT_SHADER_PARAMS
        : current.params;
  const profile = saveProfile(db, ownerId, nextMode, nextParams);
  return { profile, samples: listKnitSamples(db, ownerId) };
}

export function resetCalibrationProfile(
  db: AppDb,
  ownerId: string,
): {
  profile: KnitCalibrationProfile;
  samples: KnitSampleRecord[];
} {
  const profile = saveProfile(db, ownerId, 'default', DEFAULT_KNIT_SHADER_PARAMS);
  return { profile, samples: listKnitSamples(db, ownerId) };
}

/**
 * Decode a base64 or data-URL image string safely into bytes.
 */
export function decodeImageBase64(raw: string): Uint8Array {
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:image\/(png|jpe?g|webp|avif|tiff|gif);base64,([a-z0-9+/=\s]+)$/i);
  const b64 = match ? match[2]! : trimmed;
  if (!/^[a-z0-9+/=\s]+$/i.test(b64)) {
    throw new ChartError('Invalid base64 image payload.');
  }
  // Rough pre-check before allocating a huge buffer.
  const estBytes = Math.floor((b64.replace(/\s+/g, '').length * 3) / 4);
  if (estBytes > MAX_KNIT_SAMPLE_BYTES) {
    throw new ChartError('Image exceeds the 10 MB upload limit.');
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}
