import type { GridSpec, ImageCrop, PartRegion, RgbaImage } from './import.ts';

export type GraphGridKind = 'lined-grid' | 'pixel-grid' | 'none';
export type GraphLinePolarity = 'dark' | 'light' | 'color' | 'none';

export interface GraphGridDetection {
  /** True when the image is confidently recognized as an existing graph-grid pattern. */
  isGraphGrid: boolean;
  /** 0–1 overall confidence score for the detection. */
  confidence: number;
  /** Whether the pattern has drawn grid lines, crisp gridless pixel blocks, or neither. */
  kind: GraphGridKind;
  /** Dominant visual polarity of the detected grid lines (for lined grids). */
  linePolarity: GraphLinePolarity;
  /** Tight crop around the detected grid area in source image pixels. */
  crop: ImageCrop;
  /** Grid specification relative to `crop`. */
  grid: GridSpec;
  /** True when outer margins/labels/legend were trimmed compared to the input image bounds. */
  hasMargins: boolean;
  /** Diagnostic scores used by the UI, API, and tests. */
  stats: {
    xConfidence: number;
    yConfidence: number;
    xHitRate: number;
    yHitRate: number;
    cellUniformity: number;
    hasSymbols: boolean;
    detectedLinesX: number;
    detectedLinesY: number;
  };
}

export interface DetectGraphGridOptions {
  /** Maximum columns or rows to return (default 200). */
  maxSide?: number;
  /** Smallest cell pitch to consider in pixels (default 3). */
  minCell?: number;
  /** Largest cell pitch to consider in pixels (default 180). */
  maxCell?: number;
}

export interface PatternBand {
  startRow: number;
  endRow: number; // exclusive
  y0: number;
  y1: number;
  offsetX: number;
  offsetY: number;
  cellWidth: number;
  cellHeight: number;
  isShifted: boolean;
  shiftX: number;
  shiftY: number;
}

export interface RepeatingTileResult {
  periodX: number;
  periodY: number;
  startRow: number;
  endRow: number; // exclusive
  errorX: number;
  errorY: number;
  confidence: number;
  tile: number[][];
}

export interface BandTileSummary {
  periodX: number;
  periodY: number;
  startRow: number;
  endRow: number;
  confidence: number;
  applied: boolean;
  changedCells: number;
}

export interface ReconstructPatternResult {
  cells: number[][];
  applied: boolean;
  periodX: number;
  periodY: number;
  startRow: number;
  endRow: number;
  changedCells: number;
  confidence: number;
  bandTiles?: BandTileSummary[];
}

interface Peak {
  pos: number;
  weight: number;
}

interface AxisFit {
  pitch: number;
  phase: number;
  kMin: number;
  kMax: number;
  firstPos: number;
  lastPos: number;
  hitRate: number;
  onLineMean: number;
  offLineMean: number;
  contrast: number;
  score: number;
  matchedCount: number;
  expectedCount: number;
  peaks: Peak[];
  signal: Float64Array;
  signalKind: GraphLinePolarity | 'step';
}

interface ProfileBundle {
  dark: Float64Array;
  light: Float64Array;
  ridge: Float64Array;
  step: Float64Array;
  darkCov: Float64Array;
  lightCov: Float64Array;
  ridgeCov: Float64Array;
  stepCov: Float64Array;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function luminanceAt(data: Uint8ClampedArray | Uint8Array, i: number): number {
  return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
}

function rgbL1(data: Uint8ClampedArray | Uint8Array, i: number, j: number): number {
  return (
    (Math.abs(data[i]! - data[j]!) +
      Math.abs(data[i + 1]! - data[j + 1]!) +
      Math.abs(data[i + 2]! - data[j + 2]!)) /
    3
  );
}

function computeAxisProfiles(
  image: RgbaImage,
  axis: 'x' | 'y',
  crossStart: number,
  crossEnd: number,
): ProfileBundle {
  const { width: w, height: h, data } = image;
  const len = axis === 'x' ? w : h;
  const c0 = clamp(Math.floor(crossStart), 0, (axis === 'x' ? h : w) - 1);
  const c1 = clamp(Math.ceil(crossEnd), c0 + 1, axis === 'x' ? h : w);
  const span = Math.max(1, c1 - c0);

  const dark = new Float64Array(len);
  const light = new Float64Array(len);
  const ridge = new Float64Array(len);
  const step = new Float64Array(len);
  const darkCov = new Float64Array(len);
  const lightCov = new Float64Array(len);
  const ridgeCov = new Float64Array(len);
  const stepCov = new Float64Array(len);

  const stride = Math.max(1, Math.floor(span / 450));
  const counts = new Float64Array(len);
  const cap = 64;
  const ridgeLumThr = 5.5;
  const ridgeRgbThr = 7.5;
  const stepRgbThr = 10;

  for (let cross = c0; cross < c1; cross += stride) {
    for (let pos = 1; pos < len - 1; pos++) {
      const x = axis === 'x' ? pos : cross;
      const y = axis === 'x' ? cross : pos;
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) continue;

      const delta = axis === 'x' ? 4 : w * 4;
      const il1 = i - delta;
      const ir1 = i + delta;
      if (data[il1 + 3]! < 16 || data[ir1 + 3]! < 16) continue;

      counts[pos]! += 1;

      const lC = luminanceAt(data, i);
      const lL1 = luminanceAt(data, il1);
      const lR1 = luminanceAt(data, ir1);

      let darkVal = Math.min(lL1 - lC, lR1 - lC);
      let lightVal = Math.min(lC - lL1, lC - lR1);
      let ridgeVal = Math.min(rgbL1(data, i, il1), rgbL1(data, i, ir1));

      if (pos >= 2 && pos < len - 2) {
        const il2 = i - delta * 2;
        const ir2 = i + delta * 2;
        if (data[il2 + 3]! >= 16 && data[ir2 + 3]! >= 16) {
          const lL2 = luminanceAt(data, il2);
          const lR2 = luminanceAt(data, ir2);
          const d2 = Math.min(lL2 - lC, lR2 - lC);
          const g2 = Math.min(lC - lL2, lC - lR2);
          const r2 = Math.min(rgbL1(data, i, il2), rgbL1(data, i, ir2));
          if (d2 > darkVal) darkVal = d2;
          if (g2 > lightVal) lightVal = g2;
          if (r2 > ridgeVal) ridgeVal = r2;
        }
      }

      if (darkVal > 0) {
        dark[pos]! += Math.min(cap, darkVal);
        if (darkVal >= ridgeLumThr) darkCov[pos]! += 1;
      }
      if (lightVal > 0) {
        light[pos]! += Math.min(cap, lightVal);
        if (lightVal >= ridgeLumThr) lightCov[pos]! += 1;
      }
      if (ridgeVal > 0) {
        ridge[pos]! += Math.min(cap, ridgeVal);
        if (ridgeVal >= ridgeRgbThr) ridgeCov[pos]! += 1;
      }

      const stepVal = rgbL1(data, i, il1);
      if (stepVal > 0) {
        step[pos]! += Math.min(cap, stepVal);
        if (stepVal >= stepRgbThr) stepCov[pos]! += 1;
      }
    }
  }

  for (let pos = 0; pos < len; pos++) {
    const n = counts[pos]!;
    if (n <= 0) continue;
    dark[pos] = dark[pos]! / (n * cap);
    light[pos] = light[pos]! / (n * cap);
    ridge[pos] = ridge[pos]! / (n * cap);
    step[pos] = step[pos]! / (n * cap);
    darkCov[pos] = darkCov[pos]! / n;
    lightCov[pos] = lightCov[pos]! / n;
    ridgeCov[pos] = ridgeCov[pos]! / n;
    stepCov[pos] = stepCov[pos]! / n;
  }

  return { dark, light, ridge, step, darkCov, lightCov, ridgeCov, stepCov };
}

function combineSignal(strength: Float64Array, coverage: Float64Array): Float64Array {
  const out = new Float64Array(strength.length);
  for (let i = 0; i < strength.length; i++) {
    out[i] = coverage[i]! * 0.65 + strength[i]! * 0.35;
  }
  return out;
}

function findGridBand(
  image: RgbaImage,
  axis: 'x' | 'y',
  polarityHint: 'dark' | 'light' | 'ridge',
): { start: number; end: number; active: boolean } {
  const { width: w, height: h, data } = image;
  const scanLen = axis === 'y' ? h : w;
  const lineLen = axis === 'y' ? w : h;
  const delta = axis === 'y' ? 4 : w * 4;
  const stride = Math.max(1, Math.floor(lineLen / 600));
  const counts = new Float64Array(scanLen);
  const thr = polarityHint === 'ridge' ? 8 : 6;

  for (let s = 0; s < scanLen; s++) {
    let hits = 0;
    let inRun = false;
    for (let p = 2; p < lineLen - 2; p += stride) {
      const x = axis === 'y' ? p : s;
      const y = axis === 'y' ? s : p;
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) {
        inRun = false;
        continue;
      }
      const il1 = i - delta;
      const ir1 = i + delta;
      const il2 = i - delta * 2;
      const ir2 = i + delta * 2;
      if (data[il1 + 3]! < 16 || data[ir1 + 3]! < 16) {
        inRun = false;
        continue;
      }

      let hit = false;
      if (polarityHint === 'dark') {
        const lC = luminanceAt(data, i);
        hit = Math.min(luminanceAt(data, il1) - lC, luminanceAt(data, ir1) - lC) >= thr;
        if (!hit && data[il2 + 3]! >= 16 && data[ir2 + 3]! >= 16) {
          hit = Math.min(luminanceAt(data, il2) - lC, luminanceAt(data, ir2) - lC) >= thr;
        }
      } else if (polarityHint === 'light') {
        const lC = luminanceAt(data, i);
        hit = Math.min(lC - luminanceAt(data, il1), lC - luminanceAt(data, ir1)) >= thr;
        if (!hit && data[il2 + 3]! >= 16 && data[ir2 + 3]! >= 16) {
          hit = Math.min(lC - luminanceAt(data, il2), lC - luminanceAt(data, ir2)) >= thr;
        }
      } else {
        hit = Math.min(rgbL1(data, i, il1), rgbL1(data, i, ir1)) >= thr;
        if (!hit && data[il2 + 3]! >= 16 && data[ir2 + 3]! >= 16) {
          hit = Math.min(rgbL1(data, i, il2), rgbL1(data, i, ir2)) >= thr;
        }
      }

      if (hit && !inRun) hits += 1;
      inRun = hit;
    }
    counts[s] = hits;
  }

  const sorted = [...counts].filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length < Math.max(8, scanLen * 0.08)) {
    return { start: 0, end: scanLen, active: false };
  }
  const ref = sorted[Math.floor(sorted.length * 0.75)] ?? 0;
  if (ref < 4) return { start: 0, end: scanLen, active: false };
  const gate = Math.max(3, ref * 0.45);

  let bestStart = 0;
  let bestEnd = scanLen;
  let bestScore = -1;
  let curStart = -1;
  let gap = 0;
  let sum = 0;

  for (let s = 0; s <= scanLen; s++) {
    const ok = s < scanLen && counts[s]! >= gate;
    if (ok) {
      if (curStart < 0) {
        curStart = s;
        sum = 0;
      }
      gap = 0;
      sum += counts[s]!;
    } else if (curStart >= 0) {
      gap += 1;
      if (gap > 4 || s === scanLen) {
        const end = s - gap + 1;
        if (end - curStart >= 12 && sum > bestScore) {
          bestScore = sum;
          bestStart = curStart;
          bestEnd = end;
        }
        curStart = -1;
        gap = 0;
        sum = 0;
      }
    }
  }

  if (bestScore <= 0 || bestEnd - bestStart < 12) return { start: 0, end: scanLen, active: false };
  return { start: Math.max(0, bestStart - 3), end: Math.min(scanLen, bestEnd + 3), active: true };
}

function smooth1D(src: Float64Array): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (src[Math.max(0, i - 1)]! + 2 * src[i]! + src[Math.min(n - 1, i + 1)]!) / 4;
  }
  return out;
}

function extractPeaks(signal: Float64Array, mergeDist: number, minHeight: number): Peak[] {
  const peaks: Peak[] = [];
  const n = signal.length;
  for (let i = 1; i < n - 1; i++) {
    const cur = signal[i]!;
    if (cur < minHeight) continue;
    if (cur < signal[i - 1]! || cur < signal[i + 1]!) continue;
    if (cur === signal[i - 1] && cur === signal[i + 1]) continue;

    const l = Math.max(0, signal[i - 1]!);
    const r = Math.max(0, signal[i + 1]!);
    const denom = l + cur + r;
    const subPos = denom > 1e-9 ? i + ((r - l) / denom) * 0.5 : i;

    const prev = peaks[peaks.length - 1];
    if (prev && subPos - prev.pos <= mergeDist) {
      const wSum = prev.weight + cur;
      prev.pos = (prev.pos * prev.weight + subPos * cur) / wSum;
      prev.weight = Math.max(prev.weight, cur) + Math.min(prev.weight, cur) * 0.2;
    } else {
      peaks.push({ pos: subPos, weight: cur });
    }
  }
  return peaks;
}

function candidatePitchesFromAcf(signal: Float64Array, minPitch: number, maxPitch: number): number[] {
  const n = signal.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += signal[i]!;
  mean /= Math.max(1, n);

  const centered = new Float64Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const v = signal[i]! - mean;
    centered[i] = v;
    energy += v * v;
  }
  if (energy <= 1e-9) return [];

  const lo = Math.max(2, Math.floor(minPitch));
  const hi = Math.min(Math.floor(maxPitch), Math.floor(n / 2.2));
  if (hi <= lo) return [];

  const acf = new Float64Array(hi + 2);
  for (let lag = lo; lag <= hi; lag++) {
    let sum = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) sum += centered[i]! * centered[i + lag]!;
    acf[lag] = sum / ((energy * limit) / n);
  }

  const scored: Array<{ lag: number; val: number }> = [];
  for (let lag = lo; lag <= hi; lag++) {
    const v = acf[lag]!;
    if (v <= 0.08) continue;
    if (v >= acf[lag - 1]! && v >= acf[lag + 1]!) {
      const a = acf[lag - 1]!;
      const c = acf[lag + 1]!;
      const denom = a - 2 * v + c;
      const offset = Math.abs(denom) > 1e-9 ? clamp((0.5 * (a - c)) / denom, -0.5, 0.5) : 0;
      scored.push({ lag: lag + offset, val: v });
    }
  }
  scored.sort((a, b) => b.val - a.val);

  const out: number[] = [];
  for (const item of scored.slice(0, 18)) {
    out.push(item.lag);
    for (const m of [2, 3, 4, 5, 6, 8, 10]) {
      const sub = item.lag / m;
      if (sub >= minPitch && sub <= maxPitch) out.push(sub);
    }
  }
  return out;
}

function nearestPeak(peaks: Peak[], target: number, tol: number): Peak | null {
  let lo = 0;
  let hi = peaks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (peaks[mid]!.pos < target) lo = mid + 1;
    else hi = mid - 1;
  }
  let best: Peak | null = null;
  let bestD = tol;
  for (const idx of [lo - 1, lo]) {
    if (idx < 0 || idx >= peaks.length) continue;
    const d = Math.abs(peaks[idx]!.pos - target);
    if (d <= bestD) {
      bestD = d;
      best = peaks[idx]!;
    }
  }
  return best;
}

function estimateTopPhases(peaks: Peak[], pitch: number): number[] {
  const bins = clamp(Math.round(pitch * 2), 16, 80);
  const hist = new Float64Array(bins);
  for (const pk of peaks) {
    const m = ((pk.pos % pitch) + pitch) % pitch;
    const b = Math.floor((m / pitch) * bins) % bins;
    hist[b]! += 0.55 + pk.weight * 0.45;
    hist[(b + 1) % bins]! += 0.25 + pk.weight * 0.2;
    hist[(b - 1 + bins) % bins]! += 0.25 + pk.weight * 0.2;
  }
  const indices = Array.from({ length: bins }, (_, i) => i).sort((a, b) => hist[b]! - hist[a]!);
  const phases: number[] = [];
  for (const idx of indices) {
    const p = ((idx + 0.5) / bins) * pitch;
    const far = phases.every((prev) => {
      const d = Math.abs(prev - p);
      return Math.min(d, pitch - d) > Math.max(1.2, pitch * 0.14);
    });
    if (far) phases.push(p);
    if (phases.length >= 2) break;
  }
  return phases;
}

function evaluateLattice(
  signal: Float64Array,
  peaks: Peak[],
  signalKind: AxisFit['signalKind'],
  initialPitch: number,
  initialPhase: number,
  minPitch: number,
  maxPitch: number,
): AxisFit | null {
  let pitch = initialPitch;
  let phase = initialPhase;
  const len = signal.length;
  const baseTol = clamp(pitch * 0.15, 1.0, 2.5);

  for (let pass = 0; pass < 3; pass++) {
    const tol = pass === 0 ? baseTol : pass === 1 ? Math.max(0.95, baseTol * 0.8) : Math.max(0.85, baseTol * 0.65);
    const kStart = Math.ceil((1 - phase) / pitch);
    const kEnd = Math.floor((len - 2 - phase) / pitch);
    let sw = 0;
    let sk = 0;
    let sy = 0;
    let skk = 0;
    let sky = 0;
    let count = 0;

    for (let k = kStart; k <= kEnd; k++) {
      const expected = phase + k * pitch;
      const pk = nearestPeak(peaks, expected, tol);
      if (!pk) continue;
      const w = 0.5 + pk.weight * 0.5;
      sw += w;
      sk += w * k;
      sy += w * pk.pos;
      skk += w * k * k;
      sky += w * k * pk.pos;
      count += 1;
    }

    if (count < 3) return null;
    const denom = sw * skk - sk * sk;
    if (denom <= 1e-9) break;
    const slope = (sw * sky - sk * sy) / denom;
    const intercept = (sy - slope * sk) / sw;
    if (!Number.isFinite(slope) || slope < minPitch * 0.85 || slope > maxPitch * 1.15) return null;
    pitch = slope;
    phase = intercept;
  }

  const finalTol = clamp(pitch * 0.15, 1.0, 2.4);
  const kStart = Math.ceil((1 - phase) / pitch);
  const kEnd = Math.floor((len - 2 - phase) / pitch);
  if (kEnd - kStart < 2) return null;

  const hitFlags: boolean[] = [];
  const hitPos: number[] = [];
  const hitVal: number[] = [];
  for (let k = kStart; k <= kEnd; k++) {
    const expected = phase + k * pitch;
    const pk = nearestPeak(peaks, expected, finalTol);
    hitFlags.push(Boolean(pk));
    hitPos.push(pk ? pk.pos : expected);
    if (pk) {
      hitVal.push(signal[clamp(Math.round(pk.pos), 0, len - 1)]!);
    } else {
      hitVal.push(0);
    }
  }

  let bestRunStart = -1;
  let bestRunEnd = -1;
  let bestRunHits = 0;
  let runStart = -1;
  let runHits = 0;
  let misses = 0;
  for (let i = 0; i <= hitFlags.length; i++) {
    const hit = i < hitFlags.length && hitFlags[i]!;
    if (hit) {
      if (runStart < 0) {
        runStart = i;
        runHits = 0;
      }
      runHits += 1;
      misses = 0;
    } else if (runStart >= 0) {
      misses += 1;
      if (misses > 2 || i === hitFlags.length) {
        let end = i - misses;
        while (end > runStart && !hitFlags[end]!) end -= 1;
        if (runHits > bestRunHits) {
          bestRunHits = runHits;
          bestRunStart = runStart;
          bestRunEnd = end;
        }
        runStart = -1;
        runHits = 0;
        misses = 0;
      }
    }
  }

  if (bestRunStart < 0 || bestRunEnd - bestRunStart < 2) return null;

  const expectedCount = bestRunEnd - bestRunStart + 1;
  const matchedCount = bestRunHits;
  const hitRate = matchedCount / expectedCount;
  const kMin = kStart + bestRunStart;
  const kMax = kStart + bestRunEnd;
  const firstPos = phase + kMin * pitch;
  const lastPos = phase + kMax * pitch;

  let onLineSum = 0;
  for (let i = bestRunStart; i <= bestRunEnd; i++) {
    if (hitFlags[i]!) onLineSum += hitVal[i]!;
  }
  const onLineMean = matchedCount > 0 ? onLineSum / matchedCount : 0;

  const inset = clamp(pitch * 0.28, 1.5, 5);
  let offSum = 0;
  let offN = 0;
  for (let i = bestRunStart; i < bestRunEnd; i++) {
    const a = Math.ceil(hitPos[i]! + inset);
    const b = Math.floor(hitPos[i + 1]! - inset);
    for (let x = a; x <= b; x++) {
      if (x >= 0 && x < len) {
        offSum += signal[x]!;
        offN += 1;
      }
    }
  }
  const offLineMean = offN > 0 ? offSum / offN : 0;
  const contrast = Math.max(0, onLineMean - offLineMean);

  let totalPeakWeight = 0;
  let explainedPeakWeight = 0;
  for (const pk of peaks) {
    totalPeakWeight += pk.weight;
    const kNear = Math.round((pk.pos - phase) / pitch);
    if (kNear >= kMin && kNear <= kMax) {
      if (Math.abs(pk.pos - (phase + kNear * pitch)) <= finalTol) {
        explainedPeakWeight += pk.weight;
      }
    }
  }
  const explainedWeightFrac = totalPeakWeight > 0 ? explainedPeakWeight / totalPeakWeight : 0;
  const clarity = onLineMean > 1e-6 ? contrast / onLineMean : 0;
  const peakExplainFactor = 0.2 + 0.8 * explainedWeightFrac;
  const score = hitRate * hitRate * clarity * Math.min(1, onLineMean * 2.2) * peakExplainFactor;

  return {
    pitch,
    phase,
    kMin,
    kMax,
    firstPos,
    lastPos,
    hitRate,
    onLineMean,
    offLineMean,
    contrast,
    score,
    matchedCount,
    expectedCount,
    peaks,
    signal,
    signalKind,
  };
}

function refineToFundamental(fit: AxisFit, minPitch: number, maxPitch: number): AxisFit {
  const { signal, peaks, signalKind } = fit;
  let current = fit;

  for (let round = 0; round < 3; round++) {
    let improved: AxisFit | null = null;
    for (const m of [10, 8, 6, 5, 4, 3, 2]) {
      const subPitch = current.pitch / m;
      if (subPitch < minPitch) continue;

      const subFit = evaluateLattice(signal, peaks, signalKind, subPitch, current.phase, minPitch, maxPitch);
      if (!subFit || subFit.hitRate < 0.72) continue;

      const tol = clamp(subFit.pitch * 0.15, 1.0, 2.3);
      let newSlots = 0;
      let newHits = 0;
      let newSignalSum = 0;
      const kOrigin = Math.round((current.firstPos - subFit.phase) / subFit.pitch);
      for (let k = subFit.kMin; k <= subFit.kMax; k++) {
        const rel = (((k - kOrigin) % m) + m) % m;
        if (rel === 0) continue;
        newSlots += 1;
        const pk = nearestPeak(peaks, subFit.phase + k * subFit.pitch, tol);
        if (pk) {
          newHits += 1;
          newSignalSum += signal[clamp(Math.round(pk.pos), 0, signal.length - 1)]!;
        }
      }

      if (newSlots < 2) continue;
      const newHitRate = newHits / newSlots;
      const newMean = newHits > 0 ? newSignalSum / newHits : 0;
      const interiorFloor = Math.max(0.06, subFit.offLineMean * 2.1);
      if (newHitRate >= 0.68 && newMean >= interiorFloor) {
        improved = subFit;
        break;
      }
    }
    if (!improved) break;
    current = improved;
  }

  return current;
}

function fitBestAxis(
  signal: Float64Array,
  signalKind: AxisFit['signalKind'],
  minPitch: number,
  maxPitch: number,
  extraCandidates: number[] = [],
): AxisFit | null {
  const sm = smooth1D(signal);
  let maxVal = 0;
  for (let i = 1; i < sm.length - 1; i++) if (sm[i]! > maxVal) maxVal = sm[i]!;
  if (maxVal < 0.06) return null;

  const minPeakHeight = Math.max(0.055, maxVal * 0.14);
  const mergeDist = signalKind === 'step' ? 2.0 : 2.5;
  const peaks = extractPeaks(sm, mergeDist, minPeakHeight);
  if (peaks.length < 4) return null;

  const candSet = new Set<number>();
  const addCand = (v: number) => {
    if (!Number.isFinite(v) || v < minPitch || v > maxPitch) return;
    candSet.add(Math.round(v * 100) / 100);
  };

  for (const v of candidatePitchesFromAcf(sm, minPitch, maxPitch)) addCand(v);
  for (const v of extraCandidates) addCand(v);

  const strongest =
    peaks.length > 160
      ? [...peaks].sort((a, b) => b.weight - a.weight).slice(0, 160).sort((a, b) => a.pos - b.pos)
      : peaks;
  const gapHist = new Map<number, number>();
  for (let i = 0; i < strongest.length - 1; i++) {
    const d = strongest[i + 1]!.pos - strongest[i]!.pos;
    if (d < minPitch || d > maxPitch) continue;
    const key = Math.round(d);
    gapHist.set(key, (gapHist.get(key) ?? 0) + 1);
  }
  const topGaps = [...gapHist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  for (const [g] of topGaps) {
    addCand(g);
    for (const m of [2, 3, 4, 5]) addCand(g / m);
  }

  let best: AxisFit | null = null;
  for (const cand of candSet) {
    for (const phase of estimateTopPhases(peaks, cand)) {
      const fit = evaluateLattice(sm, peaks, signalKind, cand, phase, minPitch, maxPitch);
      if (!fit) continue;
      if (!best || fit.score > best.score + 0.002) {
        best = fit;
      } else if (Math.abs(fit.score - best.score) <= 0.015 && fit.pitch < best.pitch * 0.9 && fit.hitRate >= 0.8) {
        best = fit;
      }
    }
  }

  if (!best) return null;
  return refineToFundamental(best, minPitch, maxPitch);
}

function detectLinedAxis(
  image: RgbaImage,
  axis: 'x' | 'y',
  minPitch: number,
  maxPitch: number,
  extraCandidates: number[] = [],
): { fit: AxisFit; bandStart: number; bandEnd: number } | null {
  const crossLen = axis === 'x' ? image.height : image.width;
  const modes: Array<{ key: 'dark' | 'light' | 'ridge'; polarity: GraphLinePolarity }> = [
    { key: 'dark', polarity: 'dark' },
    { key: 'light', polarity: 'light' },
    { key: 'ridge', polarity: 'color' },
  ];

  let bestResult: { fit: AxisFit; bandStart: number; bandEnd: number } | null = null;
  for (const mode of modes) {
    const band = findGridBand(image, axis === 'x' ? 'y' : 'x', mode.key);
    const b0 = band.active ? band.start : 0;
    const b1 = band.active ? band.end : crossLen;
    if (b1 - b0 < 12) continue;

    const profiles = computeAxisProfiles(image, axis, b0, b1);
    const sig =
      mode.key === 'dark'
        ? combineSignal(profiles.dark, profiles.darkCov)
        : mode.key === 'light'
          ? combineSignal(profiles.light, profiles.lightCov)
          : combineSignal(profiles.ridge, profiles.ridgeCov);

    const fit = fitBestAxis(sig, mode.polarity, minPitch, maxPitch, extraCandidates);
    if (!fit) continue;
    if (!bestResult) {
      bestResult = { fit, bandStart: b0, bandEnd: b1 };
      continue;
    }
    const isSpecific = mode.polarity === 'dark' || mode.polarity === 'light';
    const bestIsSpecific = bestResult.fit.signalKind === 'dark' || bestResult.fit.signalKind === 'light';
    if (
      fit.score > bestResult.fit.score + 0.015 ||
      (isSpecific && !bestIsSpecific && fit.score >= bestResult.fit.score - 0.025) ||
      (isSpecific === bestIsSpecific && fit.score > bestResult.fit.score)
    ) {
      bestResult = { fit, bandStart: b0, bandEnd: b1 };
    }
  }
  return bestResult;
}

function measureCellUniformity(
  image: RgbaImage,
  gridStartX: number,
  gridStartY: number,
  cellW: number,
  cellH: number,
  cols: number,
  rows: number,
): { uniformity: number; symbolLikeCells: number; sampledCells: number } {
  const { width: w, height: h, data } = image;
  const insetX = cellW >= 6 ? clamp(cellW * 0.22, 1, 5) : cellW * 0.12;
  const insetY = cellH >= 6 ? clamp(cellH * 0.22, 1, 5) : cellH * 0.12;
  const stepR = Math.max(1, Math.floor(rows / 14));
  const stepC = Math.max(1, Math.floor(cols / 14));

  let sampledCells = 0;
  let uniformSum = 0;
  let symbolLikeCells = 0;

  for (let r = 0; r < rows; r += stepR) {
    const y0 = Math.max(0, Math.floor(gridStartY + r * cellH + insetY));
    const y1 = Math.min(h, Math.ceil(gridStartY + (r + 1) * cellH - insetY));
    if (y1 <= y0) continue;
    for (let c = 0; c < cols; c += stepC) {
      const x0 = Math.max(0, Math.floor(gridStartX + c * cellW + insetX));
      const x1 = Math.min(w, Math.ceil(gridStartX + (c + 1) * cellW - insetX));
      if (x1 <= x0) continue;

      const strideX = Math.max(1, Math.floor((x1 - x0) / 6));
      const strideY = Math.max(1, Math.floor((y1 - y0) / 6));
      const buckets = new Map<number, number>();
      let total = 0;

      for (let y = y0; y < y1; y += strideY) {
        for (let x = x0; x < x1; x += strideX) {
          const i = (y * w + x) * 4;
          if (data[i + 3]! < 16) continue;
          const key = ((data[i]! >> 4) << 8) | ((data[i + 1]! >> 4) << 4) | (data[i + 2]! >> 4);
          buckets.set(key, (buckets.get(key) ?? 0) + 1);
          total += 1;
        }
      }
      if (total < 2) continue;

      let best = 0;
      for (const n of buckets.values()) if (n > best) best = n;
      const purity = best / total;
      sampledCells += 1;
      uniformSum += purity;
      if (purity >= 0.45 && purity < 0.88 && buckets.size >= 2) symbolLikeCells += 1;
    }
  }

  return {
    uniformity: sampledCells > 0 ? uniformSum / sampledCells : 0,
    symbolLikeCells,
    sampledCells,
  };
}

function sampleImageOuterColor(image: RgbaImage): [number, number, number] | null {
  const { width: w, height: h, data } = image;
  const pts: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  for (const [x, y] of pts) {
    const i = (y * w + x) * 4;
    if (data[i + 3]! < 16) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cur = buckets.get(key);
    if (cur) {
      cur.r += r;
      cur.g += g;
      cur.b += b;
      cur.n += 1;
    } else {
      buckets.set(key, { r, g, b, n: 1 });
    }
  }
  let best: { r: number; g: number; b: number; n: number } | null = null;
  for (const b of buckets.values()) {
    if (!best || b.n > best.n) best = b;
  }
  return best ? [best.r / best.n, best.g / best.n, best.b / best.n] : null;
}

function stripIsOuterMargin(
  image: RgbaImage,
  axis: 'x' | 'y',
  s0: number,
  s1: number,
  cross0: number,
  cross1: number,
  marginColor?: [number, number, number] | null,
): boolean {
  const { width: w, height: h, data } = image;
  const start = clamp(Math.floor(s0), 0, (axis === 'x' ? w : h) - 1);
  const end = clamp(Math.ceil(s1), start + 1, axis === 'x' ? w : h);
  const c0 = clamp(Math.floor(cross0), 0, (axis === 'x' ? h : w) - 1);
  const c1 = clamp(Math.ceil(cross1), c0 + 1, axis === 'x' ? h : w);
  const stepS = Math.max(1, Math.floor((end - start) / 6));
  const stepC = Math.max(1, Math.floor((c1 - c0) / 36));

  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  let transparent = 0;
  let total = 0;
  for (let c = c0; c < c1; c += stepC) {
    for (let s = start; s < end; s += stepS) {
      const x = axis === 'x' ? s : c;
      const y = axis === 'x' ? c : s;
      const i = (y * w + x) * 4;
      total += 1;
      if (data[i + 3]! < 16) {
        transparent += 1;
        continue;
      }
      sr += data[i]!;
      sg += data[i + 1]!;
      sb += data[i + 2]!;
      n += 1;
    }
  }
  if (total === 0 || transparent * 2 >= total || n < 2) return true;
  const mr = sr / n;
  const mg = sg / n;
  const mb = sb / n;
  if (marginColor) {
    const dr = mr - marginColor[0];
    const dg = mg - marginColor[1];
    const db = mb - marginColor[2];
    if (dr * dr + dg * dg + db * db > 28 * 28) return false;
  }
  let matches = 0;
  for (let c = c0; c < c1; c += stepC) {
    for (let s = start; s < end; s += stepS) {
      const x = axis === 'x' ? s : c;
      const y = axis === 'x' ? c : s;
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) continue;
      const dr = data[i]! - mr;
      const dg = data[i + 1]! - mg;
      const db = data[i + 2]! - mb;
      if (dr * dr + dg * dg + db * db <= 16 * 16) matches += 1;
    }
  }
  return matches / n >= 0.97;
}

function finalizeCropAndGrid(
  image: RgbaImage,
  xFit: AxisFit,
  yFit: AxisFit,
  maxSide: number,
  includePartialEdges: boolean,
): { crop: ImageCrop; grid: GridSpec; hasMargins: boolean } {
  const { width: w, height: h } = image;
  let firstX = xFit.firstPos;
  let lastX = xFit.lastPos;
  let firstY = yFit.firstPos;
  let lastY = yFit.lastPos;
  let cols = xFit.kMax - xFit.kMin;
  let rows = yFit.kMax - yFit.kMin;

  const isLined = xFit.signalKind !== 'step' && yFit.signalKind !== 'step';
  const outerMarginColor = isLined ? null : sampleImageOuterColor(image);
  if (includePartialEdges) {
    const canExpand = (axis: 'x' | 'y', s0: number, s1: number, c0: number, c1: number) =>
      !isLined || !stripIsOuterMargin(image, axis, s0, s1, c0, c1);
    const pad = 2.5;

    if (firstX >= xFit.pitch * 0.72 && firstX <= xFit.pitch * 1.25 && cols < maxSide && canExpand('x', Math.max(0, firstX - xFit.pitch + 1), firstX - pad, firstY + pad, lastY - pad)) {
      firstX -= xFit.pitch;
      cols += 1;
    }
    if (w - 1 - lastX >= xFit.pitch * 0.72 && w - 1 - lastX <= xFit.pitch * 1.25 && cols < maxSide && canExpand('x', lastX + pad, Math.min(w, lastX + xFit.pitch - 1), firstY + pad, lastY - pad)) {
      lastX += xFit.pitch;
      cols += 1;
    }
    if (firstY >= yFit.pitch * 0.72 && firstY <= yFit.pitch * 1.25 && rows < maxSide && canExpand('y', Math.max(0, firstY - yFit.pitch + 1), firstY - pad, firstX + pad, lastX - pad)) {
      firstY -= yFit.pitch;
      rows += 1;
    }
    if (h - 1 - lastY >= yFit.pitch * 0.72 && h - 1 - lastY <= yFit.pitch * 1.25 && rows < maxSide && canExpand('y', lastY + pad, Math.min(h, lastY + yFit.pitch - 1), firstX + pad, lastX - pad)) {
      lastY += yFit.pitch;
      rows += 1;
    }
  }

  if (!isLined) {
    while (firstX - xFit.pitch >= -xFit.pitch * 0.35 && cols < maxSide) {
      const s0 = Math.max(0, firstX - xFit.pitch + 1);
      const s1 = Math.max(s0 + 1, firstX - 1);
      if (stripIsOuterMargin(image, 'x', s0, s1, firstY, lastY, outerMarginColor)) break;
      firstX -= xFit.pitch;
      cols += 1;
    }
    while (lastX + xFit.pitch <= w + xFit.pitch * 0.35 && cols < maxSide) {
      const s0 = Math.min(w - 1, lastX + 1);
      const s1 = Math.min(w, lastX + xFit.pitch - 1);
      if (stripIsOuterMargin(image, 'x', s0, s1, firstY, lastY, outerMarginColor)) break;
      lastX += xFit.pitch;
      cols += 1;
    }
    while (firstY - yFit.pitch >= -yFit.pitch * 0.35 && rows < maxSide) {
      const s0 = Math.max(0, firstY - yFit.pitch + 1);
      const s1 = Math.max(s0 + 1, firstY - 1);
      if (stripIsOuterMargin(image, 'y', s0, s1, firstX, lastX, outerMarginColor)) break;
      firstY -= yFit.pitch;
      rows += 1;
    }
    while (lastY + yFit.pitch <= h + yFit.pitch * 0.35 && rows < maxSide) {
      const s0 = Math.min(h - 1, lastY + 1);
      const s1 = Math.min(h, lastY + yFit.pitch - 1);
      if (stripIsOuterMargin(image, 'y', s0, s1, firstX, lastX, outerMarginColor)) break;
      lastY += yFit.pitch;
      rows += 1;
    }
  }

  cols = clamp(Math.round(cols), 1, maxSide);
  rows = clamp(Math.round(rows), 1, maxSide);

  const x0 = clamp(Math.floor(Math.max(0, firstX)), 0, w - 1);
  const y0 = clamp(Math.floor(Math.max(0, firstY)), 0, h - 1);
  const x1 = clamp(Math.ceil(Math.min(w, lastX)), x0 + 1, w);
  const y1 = clamp(Math.ceil(Math.min(h, lastY)), y0 + 1, h);

  const crop: ImageCrop = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const exactCellW = (lastX - firstX) / Math.max(1, cols);
  const exactCellH = (lastY - firstY) / Math.max(1, rows);
  let offsetX = firstX - x0;
  let offsetY = firstY - y0;
  if (Math.abs(offsetX) < 0.05) offsetX = 0;
  if (Math.abs(offsetY) < 0.05) offsetY = 0;

  const hasMargins =
    x0 >= Math.max(6, xFit.pitch * 0.4) ||
    y0 >= Math.max(6, yFit.pitch * 0.4) ||
    w - x1 >= Math.max(6, xFit.pitch * 0.4) ||
    h - y1 >= Math.max(6, yFit.pitch * 0.4);

  return {
    crop,
    grid: {
      offsetX: round4(offsetX),
      offsetY: round4(offsetY),
      cellWidth: round4(exactCellW),
      cellHeight: round4(exactCellH),
      cols,
      rows,
    },
    hasMargins,
  };
}

/**
 * Detect whether an uploaded image is already a graph-grid / pattern chart
 * (with visible dark, light, or colored grid lines — or crisp scaled pixel blocks)
 * and return the exact square grid alignment + tight margin-free crop.
 */
export function detectGraphGrid(image: RgbaImage, opts: DetectGraphGridOptions = {}): GraphGridDetection | null {
  if (!image || image.width < 16 || image.height < 16) return null;
  const maxSide = clamp(Math.round(opts.maxSide ?? 200), 4, 200);
  const { width: w, height: h } = image;
  const minX = Math.max(opts.minCell ?? 3, w / (maxSide + 0.5));
  const minY = Math.max(opts.minCell ?? 3, h / (maxSide + 0.5));
  const maxX = Math.max(minX + 1, Math.min(opts.maxCell ?? 180, Math.floor(w / 3)));
  const maxY = Math.max(minY + 1, Math.min(opts.maxCell ?? 180, Math.floor(h / 3)));

  // 1) Try lined graph-grid detection (dark, light, or colored lines between squares).
  let xRes = detectLinedAxis(image, 'x', Math.min(minX, maxX), maxX);
  let yRes = detectLinedAxis(image, 'y', Math.min(minY, maxY), maxY);

  if (xRes && (!yRes || yRes.fit.score < 0.25) && xRes.fit.score >= 0.4) {
    const seeded = detectLinedAxis(image, 'y', Math.min(minY, maxY), maxY, [xRes.fit.pitch]);
    if (seeded && (!yRes || seeded.fit.score > yRes.fit.score)) yRes = seeded;
  } else if (yRes && (!xRes || xRes.fit.score < 0.25) && yRes.fit.score >= 0.4) {
    const seeded = detectLinedAxis(image, 'x', Math.min(minX, maxX), maxX, [yRes.fit.pitch]);
    if (seeded && (!xRes || seeded.fit.score > xRes.fit.score)) xRes = seeded;
  }

  if (xRes && yRes) {
    const ratio = xRes.fit.pitch / yRes.fit.pitch;
    if (ratio > 1.75 && ratio < 10.5 && Math.abs(ratio - Math.round(ratio)) < 0.14) {
      const alt = evaluateLattice(xRes.fit.signal, xRes.fit.peaks, xRes.fit.signalKind, yRes.fit.pitch, xRes.fit.phase, minX, maxX);
      if (alt && alt.hitRate >= 0.72 && alt.onLineMean >= Math.max(0.06, alt.offLineMean * 2.0)) xRes = { ...xRes, fit: alt };
    } else if (1 / ratio > 1.75 && 1 / ratio < 10.5 && Math.abs(1 / ratio - Math.round(1 / ratio)) < 0.14) {
      const alt = evaluateLattice(yRes.fit.signal, yRes.fit.peaks, yRes.fit.signalKind, xRes.fit.pitch, yRes.fit.phase, minY, maxY);
      if (alt && alt.hitRate >= 0.72 && alt.onLineMean >= Math.max(0.06, alt.offLineMean * 2.0)) yRes = { ...yRes, fit: alt };
    }
  }

  if (xRes && yRes) {
    const xf = xRes.fit;
    const yf = yRes.fit;
    const minHit = Math.min(xf.hitRate, yf.hitRate);
    const minScore = Math.min(xf.score, yf.score);
    const contrastOk = xf.onLineMean > Math.max(0.055, xf.offLineMean * 1.9) && yf.onLineMean > Math.max(0.055, yf.offLineMean * 1.9);

    if (minHit >= 0.7 && minScore >= 0.25 && contrastOk) {
      const { crop, grid, hasMargins } = finalizeCropAndGrid(image, xf, yf, maxSide, true);
      if (grid.cols >= 3 && grid.rows >= 3) {
        const { uniformity, symbolLikeCells, sampledCells } = measureCellUniformity(
          image,
          crop.x + grid.offsetX,
          crop.y + grid.offsetY,
          grid.cellWidth,
          grid.cellHeight,
          grid.cols,
          grid.rows,
        );
        const hasSymbols = sampledCells >= 6 && symbolLikeCells / sampledCells >= 0.2;
        const polarity: GraphLinePolarity =
          xf.signalKind === 'dark' || yf.signalKind === 'dark'
            ? 'dark'
            : xf.signalKind === 'light' || yf.signalKind === 'light'
              ? 'light'
              : 'color';

        const confidence = clamp(
          Math.min(xf.hitRate, yf.hitRate) * 0.5 +
            Math.min(1, Math.min(xf.score, yf.score) * 1.45) * 0.35 +
            uniformity * 0.15,
          0,
          1,
        );
        if (confidence >= 0.55) {
          return {
            isGraphGrid: true,
            confidence: round4(confidence),
            kind: 'lined-grid',
            linePolarity: polarity,
            crop,
            grid,
            hasMargins,
            stats: {
              xConfidence: round4(Math.min(1, xf.score * 1.4)),
              yConfidence: round4(Math.min(1, yf.score * 1.4)),
              xHitRate: round4(xf.hitRate),
              yHitRate: round4(yf.hitRate),
              cellUniformity: round4(uniformity),
              hasSymbols,
              detectedLinesX: xf.matchedCount,
              detectedLinesY: yf.matchedCount,
            },
          };
        }
      }
    }
  }

  // 2) Fallback: check for crisp gridless flat pixel-block patterns (no visible grid lines).
  const pxProfX = computeAxisProfiles(image, 'x', 0, h);
  const pxProfY = computeAxisProfiles(image, 'y', 0, w);
  const fitX = fitBestAxis(combineSignal(pxProfX.step, pxProfX.stepCov), 'step', Math.min(minX, maxX), maxX);
  const fitY = fitBestAxis(combineSignal(pxProfY.step, pxProfY.stepCov), 'step', Math.min(minY, maxY), maxY);

  if (fitX && fitY) {
    const minHit = Math.min(fitX.hitRate, fitY.hitRate);
    const ratio = fitX.pitch / Math.max(1e-6, fitY.pitch);
    const saneAspect = ratio >= 1 / 1.65 && ratio <= 1.65;
    if (saneAspect && minHit >= 0.62 && fitX.score >= 0.14 && fitY.score >= 0.14) {
      const { crop, grid, hasMargins } = finalizeCropAndGrid(image, fitX, fitY, maxSide, true);
      if (grid.cols >= 4 && grid.rows >= 4) {
        const { uniformity, symbolLikeCells, sampledCells } = measureCellUniformity(
          image,
          crop.x + grid.offsetX,
          crop.y + grid.offsetY,
          grid.cellWidth,
          grid.cellHeight,
          grid.cols,
          grid.rows,
        );
        if (uniformity >= 0.86 && grid.cellWidth >= 3 && grid.cellHeight >= 3) {
          const confidence = clamp(
            Math.min(fitX.hitRate, fitY.hitRate) * 0.4 +
              uniformity * 0.4 +
              Math.min(1, Math.min(fitX.score, fitY.score) * 1.5) * 0.2,
            0,
            1,
          );
          if (confidence >= 0.68) {
            return {
              isGraphGrid: true,
              confidence: round4(confidence),
              kind: 'pixel-grid',
              linePolarity: 'none',
              crop,
              grid,
              hasMargins,
              stats: {
                xConfidence: round4(Math.min(1, fitX.score * 1.4)),
                yConfidence: round4(Math.min(1, fitY.score * 1.4)),
                xHitRate: round4(fitX.hitRate),
                yHitRate: round4(fitY.hitRate),
                cellUniformity: round4(uniformity),
                hasSymbols: sampledCells >= 6 && symbolLikeCells / sampledCells >= 0.25,
                detectedLinesX: fitX.matchedCount,
                detectedLinesY: fitY.matchedCount,
              },
            };
          }
        }
      }
    }
  }

  return null;
}

/**
 * Sample each grid square's clean *interior* dominant color into a crisp `cols × rows` RGBA raster.
 */
export function sampleCleanCellRaster(
  image: RgbaImage,
  grid: GridSpec,
  insetFraction = 0.22,
  rowRange?: { start: number; end: number },
): RgbaImage {
  const cols = Math.max(1, Math.round(grid.cols));
  const totalRows = Math.max(1, Math.round(grid.rows));
  const startRow = rowRange ? clamp(Math.floor(rowRange.start), 0, totalRows) : 0;
  const endRow = rowRange ? clamp(Math.floor(rowRange.end), startRow, totalRows) : totalRows;
  const rows = endRow - startRow;
  const out = new Uint8ClampedArray(cols * rows * 4);
  const { width: w, height: h, data } = image;

  const frac = clamp(insetFraction, 0, 0.36);
  const insetX = grid.cellWidth >= 5 ? clamp(grid.cellWidth * frac, 1, Math.max(1, grid.cellWidth * 0.34)) : 0;
  const insetY = grid.cellHeight >= 5 ? clamp(grid.cellHeight * frac, 1, Math.max(1, grid.cellHeight * 0.34)) : 0;

  for (let r = startRow; r < endRow; r++) {
    const rawY0 = grid.offsetY + r * grid.cellHeight + insetY;
    const rawY1 = grid.offsetY + (r + 1) * grid.cellHeight - insetY;
    const cy = clamp(Math.floor(grid.offsetY + (r + 0.5) * grid.cellHeight), 0, h - 1);
    const y0 = rawY1 - rawY0 >= 1 ? clamp(Math.floor(rawY0), 0, h - 1) : cy;
    const y1 = rawY1 - rawY0 >= 1 ? clamp(Math.ceil(rawY1), y0 + 1, h) : cy + 1;

    for (let c = 0; c < cols; c++) {
      const rawX0 = grid.offsetX + c * grid.cellWidth + insetX;
      const rawX1 = grid.offsetX + (c + 1) * grid.cellWidth - insetX;
      const cx = clamp(Math.floor(grid.offsetX + (c + 0.5) * grid.cellWidth), 0, w - 1);
      const x0 = rawX1 - rawX0 >= 1 ? clamp(Math.floor(rawX0), 0, w - 1) : cx;
      const x1 = rawX1 - rawX0 >= 1 ? clamp(Math.ceil(rawX1), x0 + 1, w) : cx + 1;

      const area = (x1 - x0) * (y1 - y0);
      const stride = Math.max(1, Math.floor(Math.sqrt(area / 121)));
      const buckets = new Map<number, { r: number; g: number; b: number; a: number; n: number }>();
      let opaque = 0;
      let total = 0;

      for (let y = y0; y < y1; y += stride) {
        for (let x = x0; x < x1; x += stride) {
          const i = (y * w + x) * 4;
          const a = data[i + 3]!;
          total += 1;
          if (a < 16) continue;
          opaque += 1;
          const rr = data[i]!;
          const gg = data[i + 1]!;
          const bb = data[i + 2]!;
          const key = ((rr >> 3) << 10) | ((gg >> 3) << 5) | (bb >> 3);
          const cur = buckets.get(key);
          if (cur) {
            cur.r += rr;
            cur.g += gg;
            cur.b += bb;
            cur.a += a;
            cur.n += 1;
          } else {
            buckets.set(key, { r: rr, g: gg, b: bb, a, n: 1 });
          }
        }
      }

      const o = ((r - startRow) * cols + c) * 4;
      if (total === 0 || opaque * 2 <= total || buckets.size === 0) {
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = 0;
        continue;
      }

      let mode: { r: number; g: number; b: number; a: number; n: number } | null = null;
      for (const b of buckets.values()) if (!mode || b.n > mode.n) mode = b;
      if (!mode) continue;

      const mr = mode.r / mode.n;
      const mg = mode.g / mode.n;
      const mb = mode.b / mode.n;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      let sn = 0;
      for (const b of buckets.values()) {
        const br = b.r / b.n;
        const bg = b.g / b.n;
        const bb = b.b / b.n;
        if ((br - mr) ** 2 + (bg - mg) ** 2 + (bb - mb) ** 2 <= 24 * 24) {
          sr += b.r;
          sg += b.g;
          sb += b.b;
          sa += b.a;
          sn += b.n;
        }
      }
      out[o] = Math.round(sr / sn);
      out[o + 1] = Math.round(sg / sn);
      out[o + 2] = Math.round(sb / sn);
      out[o + 3] = Math.round(sa / sn);
    }
  }

  return { width: cols, height: rows, data: out };
}

const MAX_SHIFTED_BANDS = 24;

/**
 * Refine a user-measured reference box against the entire crop's edge transitions.
 * The box may cover one cell or a larger area; pass how many `cols` × `rows` cells it spans
 * so the seed pitch is derived from the whole measured area.
 */
export function refineGridFromSampleBox(
  cropped: RgbaImage,
  relBox: ImageCrop,
  opts: { snap?: boolean; maxSide?: number; cols?: number; rows?: number } = {},
): { grid: GridSpec; snapped: boolean } {
  const maxSide = clamp(Math.round(opts.maxSide ?? 200), 1, 200);
  const boxCols = clamp(Math.round(opts.cols ?? 1), 1, maxSide);
  const boxRows = clamp(Math.round(opts.rows ?? 1), 1, maxSide);
  const rawW = Math.max(1, relBox.width / boxCols);
  const rawH = Math.max(1, relBox.height / boxRows);
  // Normalize the lattice offset to (-pitch, 0] so the grid always starts at or
  // before the crop edge and fully covers the selected area.
  const coverOffset = (phase: number, pitch: number) => {
    let offset = ((phase % pitch) + pitch) % pitch;
    if (offset > 0) offset -= pitch;
    if (Math.abs(offset) < 0.05) offset = 0;
    return offset;
  };
  const rawOffsetX = coverOffset(relBox.x, rawW);
  const rawOffsetY = coverOffset(relBox.y, rawH);
  const fallback: GridSpec = {
    offsetX: round4(rawOffsetX),
    offsetY: round4(rawOffsetY),
    cellWidth: round4(rawW),
    cellHeight: round4(rawH),
    cols: clamp(Math.max(1, Math.ceil((cropped.width - rawOffsetX) / rawW - 1e-6)), 1, maxSide),
    rows: clamp(Math.max(1, Math.ceil((cropped.height - rawOffsetY) / rawH - 1e-6)), 1, maxSide),
  };

  if (opts.snap === false || cropped.width < 16 || cropped.height < 16) {
    return { grid: fallback, snapped: false };
  }

  const refineAxis = (axis: 'x' | 'y', seedPitch: number, seedEdge: number) => {
    const crossLen = axis === 'x' ? cropped.height : cropped.width;
    const len = axis === 'x' ? cropped.width : cropped.height;
    const prof = computeAxisProfiles(cropped, axis, 0, crossLen);
    const stepSig = smooth1D(combineSignal(prof.step, prof.stepCov));
    const ridgeSig = smooth1D(combineSignal(prof.ridge, prof.ridgeCov));
    const sig = new Float64Array(len);
    for (let i = 0; i < len; i++) sig[i] = Math.max(stepSig[i]!, ridgeSig[i]!);

    let maxVal = 0;
    for (let i = 1; i < len - 1; i++) if (sig[i]! > maxVal) maxVal = sig[i]!;
    if (maxVal < 0.06) return null;

    const peaks = extractPeaks(sig, 2.0, Math.max(0.055, maxVal * 0.14));
    if (peaks.length < 4) return null;

    const minP = Math.max(2, seedPitch * 0.85);
    const maxP = Math.min(len / 2, seedPitch * 1.15);
    let best: AxisFit | null = null;
    for (let delta = -0.1; delta <= 0.1001; delta += 0.01) {
      const cand = seedPitch * (1 + delta);
      if (cand < minP || cand > maxP) continue;
      const fit = evaluateLattice(sig, peaks, 'step', cand, seedEdge, minP, maxP);
      if (fit && fit.hitRate >= 0.6 && (!best || fit.score > best.score)) best = fit;
    }
    if (!best) return null;

    let offset = ((best.phase % best.pitch) + best.pitch) % best.pitch;
    if (offset > best.pitch * 0.65) offset -= best.pitch;
    if (Math.abs(offset) < 0.05) offset = 0;
    return { pitch: best.pitch, offset, hitRate: best.hitRate };
  };

  const rx = refineAxis('x', rawW, relBox.x);
  const ry = refineAxis('y', rawH, relBox.y);
  if (!rx && !ry) return { grid: fallback, snapped: false };

  const cellWidth = rx ? rx.pitch : rawW;
  const offsetX = coverOffset(rx ? rx.offset : rawOffsetX, cellWidth);
  const cellHeight = ry ? ry.pitch : rawH;
  const offsetY = coverOffset(ry ? ry.offset : rawOffsetY, cellHeight);
  const cols = clamp(Math.max(1, Math.ceil((cropped.width - offsetX) / cellWidth - 1e-6)), 1, maxSide);
  const rows = clamp(Math.max(1, Math.ceil((cropped.height - offsetY) / cellHeight - 1e-6)), 1, maxSide);

  return {
    grid: { offsetX: round4(offsetX), offsetY: round4(offsetY), cellWidth: round4(cellWidth), cellHeight: round4(cellHeight), cols, rows },
    snapped: true,
  };
}

/**
 * Suggest a safe starting background-removal mode for a detected pattern image.
 */
export function suggestSafeBackgroundMode(
  image: RgbaImage,
): { mode: 'auto' } | { mode: 'keep' } | { mode: 'custom'; color: string } {
  const { width: w, height: h, data } = image;
  if (w < 8 || h < 8) return { mode: 'auto' };

  const patchMean = (x0: number, y0: number) => {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let n = 0;
    let transparent = 0;
    let total = 0;
    for (let y = y0; y < Math.min(h, y0 + 4); y++) {
      for (let x = x0; x < Math.min(w, x0 + 4); x++) {
        const i = (y * w + x) * 4;
        total += 1;
        if (data[i + 3]! < 16) {
          transparent += 1;
          continue;
        }
        sr += data[i]!;
        sg += data[i + 1]!;
        sb += data[i + 2]!;
        n += 1;
      }
    }
    if (total > 0 && transparent * 2 >= total) return { transparent: true as const, r: 0, g: 0, b: 0 };
    return { transparent: false as const, r: n ? sr / n : 255, g: n ? sg / n : 255, b: n ? sb / n : 255 };
  };

  const tl = patchMean(0, 0);
  const tr = patchMean(Math.max(0, w - 4), 0);
  const bl = patchMean(0, Math.max(0, h - 4));
  const br = patchMean(Math.max(0, w - 4), Math.max(0, h - 4));

  const isNearWhite = (p: { transparent: boolean; r: number; g: number; b: number }) => {
    if (p.transparent) return false;
    const max = Math.max(p.r, p.g, p.b);
    const min = Math.min(p.r, p.g, p.b);
    return min >= 235 && max - min <= 18;
  };
  const isDark = (p: { transparent: boolean; r: number; g: number; b: number }) =>
    !p.transparent && 0.299 * p.r + 0.587 * p.g + 0.114 * p.b < 140;

  if (tl.transparent && tr.transparent) return { mode: 'auto' };
  if (isNearWhite(tl) && isNearWhite(tr) && (isDark(bl) || isDark(br))) {
    return { mode: 'custom', color: '#ffffff' };
  }
  const corners = [tl, tr, bl, br].filter((c) => !c.transparent);
  if (corners.length >= 2) {
    const first = corners[0]!;
    const allClose = corners.every((c) => {
      const dr = c.r - first.r;
      const dg = c.g - first.g;
      const db = c.b - first.b;
      return dr * dr + dg * dg + db * db <= 32 * 32;
    });
    if (!allClose) return { mode: 'keep' };
  }
  return { mode: 'auto' };
}

/* ------------------------------------------------------------------ */
/* Band-aware alignment, confidence overlay & tile reconstruction      */
/* ------------------------------------------------------------------ */

/**
 * Compute per-cell interior purity confidence (0..1) so low-confidence / off-grid /
 * artifact-affected cells (like cursor arrows, shifted seams, or anti-aliased stripes)
 * can be highlighted in the UI and returned in API diagnostics.
 */
export function computeCellConfidenceMap(cropped: RgbaImage, grid: GridSpec): number[][] {
  const cols = Math.max(1, Math.round(grid.cols));
  const rows = Math.max(1, Math.round(grid.rows));
  const { width: w, height: h, data } = cropped;
  const insetX = grid.cellWidth >= 5 ? clamp(grid.cellWidth * 0.2, 1, Math.max(1, grid.cellWidth * 0.32)) : 0;
  const insetY = grid.cellHeight >= 5 ? clamp(grid.cellHeight * 0.2, 1, Math.max(1, grid.cellHeight * 0.32)) : 0;

  const out: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowConf: number[] = [];
    const y0 = clamp(Math.floor(grid.offsetY + r * grid.cellHeight + insetY), 0, h - 1);
    const y1 = clamp(Math.ceil(grid.offsetY + (r + 1) * grid.cellHeight - insetY), y0 + 1, h);
    for (let c = 0; c < cols; c++) {
      const x0 = clamp(Math.floor(grid.offsetX + c * grid.cellWidth + insetX), 0, w - 1);
      const x1 = clamp(Math.ceil(grid.offsetX + (c + 1) * grid.cellWidth - insetX), x0 + 1, w);
      const stride = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 64)));
      const buckets = new Map<number, number>();
      let total = 0;
      for (let y = y0; y < y1; y += stride) {
        for (let x = x0; x < x1; x += stride) {
          const i = (y * w + x) * 4;
          const a = data[i + 3]!;
          const key = a < 16 ? -1 : ((data[i]! >> 4) << 8) | ((data[i + 1]! >> 4) << 4) | (data[i + 2]! >> 4);
          buckets.set(key, (buckets.get(key) ?? 0) + 1);
          total += 1;
        }
      }
      if (total === 0) {
        rowConf.push(0);
        continue;
      }
      let best = 0;
      for (const n of buckets.values()) if (n > best) best = n;
      rowConf.push(round4(best / total));
    }
    out.push(rowConf);
  }
  return out;
}

/**
 * Detect horizontal bands (e.g. a cuff or checkered stripe) whose cell grid is shifted
 * in X or Y relative to `baseGrid`, and compute each band's local phase alignment.
 */
export function detectShiftedBands(cropped: RgbaImage, baseGrid: GridSpec): PatternBand[] {
  const rows = Math.max(1, Math.round(baseGrid.rows));
  const { width: w, height: h, data } = cropped;
  if (rows < 6 || h < 24 || w < 24) return [];

  // Precompute vertical-transition (X-axis) and horizontal-transition (Y-axis) step energy ONCE per pixel row/col.
  const yStepSig = new Float64Array(h);
  const xStride = Math.max(1, Math.floor(w / 450));
  for (let y = 1; y < h; y++) {
    let sum = 0;
    let n = 0;
    for (let x = 0; x < w; x += xStride) {
      const i = (y * w + x) * 4;
      const iu = ((y - 1) * w + x) * 4;
      if (data[i + 3]! < 16 || data[iu + 3]! < 16) continue;
      sum += Math.min(64, rgbL1(data, i, iu));
      n += 1;
    }
    yStepSig[y] = n > 0 ? sum / (n * 64) : 0;
  }

  const rowShiftX = new Float64Array(rows);
  const rowShiftY = new Float64Array(rows);
  const xBuf = new Float64Array(w);
  const xCnt = new Float64Array(w);

  const scorePhase = (sig: Float64Array, start: number, end: number, pitch: number, baseOffset: number) => {
    if (end - start < pitch * 1.5) return 0;
    const steps = 16;
    let bestShift = 0;
    let bestScore = -1;
    let baseScore = 0;
    for (let s = 0; s < steps; s++) {
      const shift = (s / steps - 0.5) * pitch; // [-pitch/2, +pitch/2)
      const phase = baseOffset + shift;
      let sum = 0;
      let n = 0;
      for (let k = Math.ceil((start - phase) / pitch); phase + k * pitch < end - 1; k++) {
        const ix = Math.round(phase + k * pitch);
        if (ix >= start + 1 && ix < end - 1) {
          sum += Math.max(sig[ix]!, sig[ix - 1]! * 0.7, sig[ix + 1]! * 0.7);
          n += 1;
        }
      }
      const avg = n > 0 ? sum / n : 0;
      if (Math.abs(shift) < 0.01) baseScore = avg;
      if (avg > bestScore) {
        bestScore = avg;
        bestShift = shift;
      }
    }
    // Only treat a shift as meaningful if it clearly beats the base grid alignment.
    if (bestScore < baseScore * 1.24 || bestScore < 0.055 || Math.abs(bestShift) < Math.max(1.2, pitch * 0.14)) {
      return 0;
    }
    // Canonicalize near-half-cell shifts to positive (+0.5 * pitch) so adjacent rows don't flip sign.
    if (bestShift < -pitch * 0.42) {
      bestShift += pitch;
    }
    return bestShift;
  };

  for (let r = 0; r < rows; r++) {
    const y0 = clamp(Math.floor(baseGrid.offsetY + r * baseGrid.cellHeight), 0, h - 1);
    const y1 = clamp(Math.ceil(baseGrid.offsetY + (r + 1) * baseGrid.cellHeight), y0 + 1, h);
    // Sample horizontal transitions from the row's own interior so 1-2 row shifted motifs
    // (like half-cell offset Vs or stripes) are not diluted by unshifted neighbour rows.
    const inset = Math.floor(baseGrid.cellHeight * 0.14);
    const iy0 = y1 - y0 >= 4 ? Math.min(y1 - 1, y0 + inset) : y0;
    const iy1 = y1 - y0 >= 4 ? Math.max(iy0 + 1, y1 - inset) : y1;
    const wy0 = Math.max(0, Math.floor(y0 - baseGrid.cellHeight * 0.5));
    const wy1 = Math.min(h, Math.ceil(y1 + baseGrid.cellHeight * 0.5));

    xBuf.fill(0);
    xCnt.fill(0);
    const yStride = Math.max(1, Math.floor((iy1 - iy0) / 14));
    for (let y = iy0; y < iy1; y += yStride) {
      const rowOff = y * w * 4;
      for (let x = 1; x < w; x++) {
        const i = rowOff + x * 4;
        const il = i - 4;
        if (data[i + 3]! < 16 || data[il + 3]! < 16) continue;
        xBuf[x]! += Math.min(64, rgbL1(data, i, il));
        xCnt[x]! += 1;
      }
    }
    for (let x = 1; x < w; x++) {
      xBuf[x] = xCnt[x]! > 0 ? xBuf[x]! / (xCnt[x]! * 64) : 0;
    }

    rowShiftX[r] = scorePhase(xBuf, 0, w, baseGrid.cellWidth, baseGrid.offsetX);
    rowShiftY[r] = scorePhase(yStepSig, wy0, wy1, baseGrid.cellHeight, baseGrid.offsetY);
  }

  // Group contiguous rows with similar (shiftX, shiftY) into bands (comparing circularly mod pitch).
  const bands: PatternBand[] = [];
  let start = 0;
  const circDiff = (a: number, b: number, pitch: number) => {
    const d = Math.abs(a - b);
    return Math.min(d, Math.abs(pitch - d));
  };
  const sameShift = (a: number, b: number, pitch: number) => {
    if (a === 0 && b === 0) return true;
    if ((a === 0) !== (b === 0)) return false;
    return circDiff(a, b, pitch) <= Math.max(1.6, pitch * 0.18);
  };
  const unwrapMean = (arr: Float64Array, r0: number, r1: number, pitch: number) => {
    const ref = arr[r0]!;
    let sum = 0;
    for (let k = r0; k < r1; k++) {
      let v = arr[k]!;
      if (ref !== 0 && v !== 0) {
        if (v - ref > pitch * 0.5) v -= pitch;
        else if (ref - v > pitch * 0.5) v += pitch;
      }
      sum += v;
    }
    let mean = sum / Math.max(1, r1 - r0);
    if (mean > pitch * 0.56) mean -= pitch;
    else if (mean < -pitch * 0.44) mean += pitch;
    return mean;
  };

  for (let r = 1; r <= rows; r++) {
    const changed =
      r === rows ||
      !sameShift(rowShiftX[r]!, rowShiftX[start]!, baseGrid.cellWidth) ||
      !sameShift(rowShiftY[r]!, rowShiftY[start]!, baseGrid.cellHeight);
    if (changed) {
      const count = r - start;
      const sx = unwrapMean(rowShiftX, start, r, baseGrid.cellWidth);
      const sy = unwrapMean(rowShiftY, start, r, baseGrid.cellHeight);
      const strongSingleRow =
        count === 1 &&
        (Math.abs(sx) >= baseGrid.cellWidth * 0.35 || Math.abs(sy) >= baseGrid.cellHeight * 0.35);
      const isShifted =
        strongSingleRow ||
        (count >= 2 &&
          (Math.abs(sx) >= Math.max(1.2, baseGrid.cellWidth * 0.14) ||
            Math.abs(sy) >= Math.max(1.2, baseGrid.cellHeight * 0.14)));
      bands.push({
        startRow: start,
        endRow: r,
        y0: clamp(Math.floor(baseGrid.offsetY + start * baseGrid.cellHeight), 0, h - 1),
        y1: clamp(Math.ceil(baseGrid.offsetY + r * baseGrid.cellHeight), 0, h),
        offsetX: round4(baseGrid.offsetX + (isShifted ? sx : 0)),
        offsetY: round4(baseGrid.offsetY + (isShifted ? sy : 0)),
        cellWidth: baseGrid.cellWidth,
        cellHeight: baseGrid.cellHeight,
        isShifted,
        shiftX: round4(isShifted ? sx : 0),
        shiftY: round4(isShifted ? sy : 0),
      });
      start = r;
    }
  }

  return bands;
}

/**
 * Sample a crisp `cols × rows` cell raster using each band's local phase alignment
 * so shifted cuffs or stripes snap cleanly to integer squares without blurring.
 */
export function sampleBandAwareCellRaster(
  cropped: RgbaImage,
  baseGrid: GridSpec,
  bands: PatternBand[],
  insetFraction = 0.22,
): RgbaImage {
  const shifted = bands.filter((b) => b.isShifted).slice(0, MAX_SHIFTED_BANDS);
  if (shifted.length === 0) return sampleCleanCellRaster(cropped, baseGrid, insetFraction);

  const cols = Math.max(1, Math.round(baseGrid.cols));
  const rows = Math.max(1, Math.round(baseGrid.rows));
  const baseRaster = sampleCleanCellRaster(cropped, baseGrid, insetFraction);
  const out = new Uint8ClampedArray(baseRaster.data);

  for (const band of shifted) {
    const startRow = clamp(Math.floor(band.startRow), 0, rows);
    const endRow = clamp(Math.floor(band.endRow), startRow, rows);
    if (endRow <= startRow) continue;
    const bandGrid: GridSpec = {
      offsetX: band.offsetX,
      offsetY: band.offsetY,
      cellWidth: band.cellWidth,
      cellHeight: band.cellHeight,
      cols,
      rows,
    };
    const bandRaster = sampleCleanCellRaster(cropped, bandGrid, insetFraction, { start: startRow, end: endRow });
    const offset = startRow * cols * 4;
    out.set(bandRaster.data, offset);
  }

  return { width: cols, height: rows, data: out };
}

interface RowSpan {
  first: number;
  last: number;
  interiorEmptyRatio: number;
}

function computeRowSpans(cells: number[][]): RowSpan[] {
  return cells.map((row) => {
    let first = -1;
    let last = -1;
    for (let c = 0; c < row.length; c++) {
      if (row[c]! >= 0) {
        if (first < 0) first = c;
        last = c;
      }
    }
    if (first < 0) return { first: -1, last: -1, interiorEmptyRatio: 1 };
    let emptyInSpan = 0;
    const spanLen = last - first + 1;
    for (let c = first; c <= last; c++) {
      if (row[c]! < 0) emptyInSpan += 1;
    }
    return { first, last, interiorEmptyRatio: emptyInSpan / Math.max(1, spanLen) };
  });
}

function isOuterMask(spans: RowSpan[], r: number, c: number): boolean {
  const s = spans[r]!;
  return s.first < 0 || c < s.first || c > s.last;
}

function detectTileInRange(
  cells: number[][],
  spans: RowSpan[],
  r0: number,
  r1: number,
  opts: { minPeriod?: number; maxPeriod?: number; maxError?: number; allowShortBand?: boolean } = {},
): RepeatingTileResult | null {
  const cols = cells[0]?.length ?? 0;
  const bandRows = r1 - r0;
  if (bandRows < 2 || cols < 6) return null;

  const minP = Math.max(2, Math.round(opts.minPeriod ?? 4));
  const maxErr = opts.maxError ?? 0.14;
  const minComparisons = opts.allowShortBand ? Math.max(24, Math.min(40, bandRows * cols * 0.35)) : 40;

  const findBestPeriod = (axis: 'x' | 'y') => {
    const axisLen = axis === 'x' ? cols : bandRows;
    // Require at least ~2 repeats (p <= floor(axisLen / 2)) for vertical periods and <= 62% of cols horizontally
    // so short 10-row bands don't hallucinate p=6 or p=7 from minimal overlap.
    const maxP = Math.min(
      Math.round(opts.maxPeriod ?? 64),
      axis === 'x'
        ? Math.floor(cols * (opts.allowShortBand ? 0.45 : 0.62))
        : Math.floor(bandRows / 2),
    );
    if (maxP < minP) return null;

    let best: { p: number; err: number; comparisons: number } | null = null;
    for (let p = minP; p <= maxP; p++) {
      let diff = 0;
      let total = 0;
      if (axis === 'x') {
        for (let r = r0; r < r1; r++) {
          const row = cells[r]!;
          for (let c = 0; c < cols - p; c++) {
            if (isOuterMask(spans, r, c) || isOuterMask(spans, r, c + p)) continue;
            const a = row[c]!;
            const b = row[c + p]!;
            total += 1;
            if (a !== b) diff += 1;
          }
        }
      } else {
        if (axisLen - p < Math.max(2, Math.ceil(p * 0.5))) continue;
        for (let r = r0; r < r1 - p; r++) {
          const rowA = cells[r]!;
          const rowB = cells[r + p]!;
          for (let c = 0; c < cols; c++) {
            if (isOuterMask(spans, r, c) || isOuterMask(spans, r + p, c)) continue;
            const a = rowA[c]!;
            const b = rowB[c]!;
            total += 1;
            if (a !== b) diff += 1;
          }
        }
      }
      if (total < minComparisons) continue;
      const err = diff / total;
      if (err <= maxErr && (!best || err < best.err - 0.008 || (Math.abs(err - best.err) <= 0.008 && p < best.p))) {
        best = { p, err, comparisons: total };
      }
    }
    return best;
  };

  const px = findBestPeriod('x');
  const py = bandRows >= 4 ? findBestPeriod('y') : null;
  if (!px && !py) return null;
  if (opts.allowShortBand && !px) return null;

  const periodX = px ? px.p : cols;
  const periodY = py ? py.p : bandRows;

  // Build consensus tile by majority vote across all repeats in [r0, r1).
  const tile: number[][] = [];
  let agreed = 0;
  let total = 0;
  for (let tr = 0; tr < periodY; tr++) {
    const tileRow: number[] = [];
    for (let tc = 0; tc < periodX; tc++) {
      const counts = new Map<number, number>();
      let sum = 0;
      for (let r = r0 + tr; r < r1; r += periodY) {
        for (let c = tc; c < cols; c += periodX) {
          if (isOuterMask(spans, r, c)) continue;
          const v = cells[r]![c]!;
          counts.set(v, (counts.get(v) ?? 0) + 1);
          sum += 1;
        }
      }
      if (sum === 0) {
        tileRow.push(-1);
        continue;
      }
      let bestVal = -1;
      let bestCount = 0;
      for (const [v, n] of counts.entries()) {
        if (n > bestCount) {
          bestCount = n;
          bestVal = v;
        }
      }
      tileRow.push(bestVal);
      agreed += bestCount;
      total += sum;
    }
    tile.push(tileRow);
  }

  const confidence = total > 0 ? round4(agreed / total) : 0;
  const hasRepeat = (px ? px.p < cols : false) || (py ? py.p < bandRows : false);
  if (!hasRepeat || confidence < 0.85) return null;
  return {
    periodX,
    periodY,
    startRow: r0,
    endRow: r1,
    errorX: px ? round4(px.err) : 0,
    errorY: py ? round4(py.err) : 0,
    confidence,
    tile,
  };
}

function extendTileToAdjacentRows(
  cells: number[][],
  spans: RowSpan[],
  detected: RepeatingTileResult,
): RepeatingTileResult {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const rowMatchesTile = (r: number): boolean => {
    const s = spans[r]!;
    if (s.first < 0) return false;
    const tr = (((r - detected.startRow) % detected.periodY) + detected.periodY) % detected.periodY;
    const tileRow = detected.tile[tr]!;
    let compared = 0;
    let matched = 0;
    for (let c = s.first; c <= s.last; c++) {
      const target = tileRow[c % detected.periodX]!;
      const cur = cells[r]![c]!;
      compared += 1;
      if (target === cur) matched += 1;
    }
    return compared >= Math.min(8, cols) && matched / compared >= 0.7;
  };

  let startRow = detected.startRow;
  let endRow = detected.endRow;
  while (startRow > 0 && rowMatchesTile(startRow - 1)) startRow -= 1;
  while (endRow < rows && rowMatchesTile(endRow)) endRow += 1;
  if (startRow === detected.startRow && endRow === detected.endRow) return detected;

  // Keep phase aligned with original startRow by shifting tile rows if startRow moved.
  const phaseShift = (((startRow - detected.startRow) % detected.periodY) + detected.periodY) % detected.periodY;
  const tile =
    phaseShift === 0
      ? detected.tile
      : detected.tile.map((_, idx) => detected.tile[(idx + phaseShift) % detected.periodY]!);

  return {
    ...detected,
    startRow,
    endRow,
    tile,
  };
}

/**
 * Detect a repeating tile period `(periodX, periodY)` inside the main filled region of `cells`.
 * Ignores outer empty silhouette cells (`-1`) so rounded domes (like a beanie crown) still match cleanly,
 * while treating interior `-1` background cells as part of the pattern.
 */
export function detectRepeatingTile(
  cells: number[][],
  opts: { minPeriod?: number; maxPeriod?: number; maxError?: number } = {},
): RepeatingTileResult | null {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  if (rows < 8 || cols < 8) return null;

  const spans = computeRowSpans(cells);
  // Find the largest contiguous row band with healthy fill/span width (avoids mixing dome tip with cuff).
  const rowSpanFrac = spans.map((s) => (s.first < 0 ? 0 : (s.last - s.first + 1) / Math.max(1, cols)));
  let startRow = 0;
  let endRow = rows;
  while (startRow < endRow && rowSpanFrac[startRow]! < 0.65) startRow += 1;
  while (endRow > startRow && rowSpanFrac[endRow - 1]! < 0.65) endRow -= 1;
  if (endRow - startRow < 8) {
    startRow = 0;
    endRow = rows;
  }

  // Check whole filled region first, and also check top 72% (typical body above a cuff/stripe).
  const candidateBands: Array<[number, number]> = [[startRow, endRow]];
  if (endRow - startRow >= 24) {
    candidateBands.push([startRow, startRow + Math.round((endRow - startRow) * 0.72)]);
  }

  let bestResult: RepeatingTileResult | null = null;
  for (const [r0, r1] of candidateBands) {
    const res = detectTileInRange(cells, spans, r0, r1, opts);
    if (res && (!bestResult || res.confidence > bestResult.confidence)) {
      bestResult = res;
    }
  }
  if (!bestResult) return null;
  return extendTileToAdjacentRows(cells, spans, bestResult);
}

/**
 * Segment uncovered rows into homogeneous sub-bands using shifted-band boundaries
 * plus row-level color-set and transition-density jumps, then detect repeating tiles per band.
 */
export function detectBandTiles(
  cells: number[][],
  opts: { minPeriod?: number; maxPeriod?: number; maxError?: number; bands?: PatternBand[] } = {},
): RepeatingTileResult[] {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  if (rows < 2 || cols < 6) return [];

  const spans = computeRowSpans(cells);
  const results: RepeatingTileResult[] = [];
  const covered = new Uint8Array(rows);

  const primary = rows >= 8 && cols >= 8 ? detectRepeatingTile(cells, opts) : null;
  if (primary) {
    results.push(primary);
    for (let r = primary.startRow; r < primary.endRow; r++) covered[r] = 1;
  }

  // Build row signatures for uncovered rows to split stripes vs cuffs cleanly.
  const rowColors = cells.map((row) => {
    const counts = new Map<number, number>();
    let filled = 0;
    let trans = 0;
    let prev = -999;
    for (let c = 0; c < cols; c++) {
      const v = row[c]!;
      if (v >= 0) {
        counts.set(v, (counts.get(v) ?? 0) + 1);
        filled += 1;
      }
      if (c > 0 && v !== prev) trans += 1;
      prev = v;
    }
    return { counts, filled, transRate: trans / Math.max(1, cols - 1) };
  });

  const isBoundary = new Uint8Array(rows + 1);
  isBoundary[0] = 1;
  isBoundary[rows] = 1;
  if (opts.bands) {
    for (const b of opts.bands) {
      if (b.startRow > 0 && b.startRow < rows) isBoundary[b.startRow] = 1;
      if (b.endRow > 0 && b.endRow < rows) isBoundary[b.endRow] = 1;
    }
  }
  for (let r = 1; r < rows; r++) {
    if (covered[r] !== covered[r - 1]) {
      isBoundary[r] = 1;
      continue;
    }
    if (covered[r]) continue;
    const a = rowColors[r - 1]!;
    const b = rowColors[r]!;
    if ((a.filled === 0) !== (b.filled === 0)) {
      isBoundary[r] = 1;
      continue;
    }
    // Check if a significant color (>12% of filled cells) appears or disappears sharply,
    // or if horizontal transition density jumps (e.g. checker stripe vs sparse cuff).
    let sigDiff = false;
    for (const [k, cnt] of a.counts) {
      if (cnt / Math.max(1, a.filled) >= 0.14 && !b.counts.has(k)) sigDiff = true;
    }
    for (const [k, cnt] of b.counts) {
      if (cnt / Math.max(1, b.filled) >= 0.14 && !a.counts.has(k)) sigDiff = true;
    }
    const maxRate = Math.max(a.transRate, b.transRate);
    const minRate = Math.min(a.transRate, b.transRate);
    if (sigDiff || (maxRate >= 0.25 && maxRate > minRate * 2.2)) {
      isBoundary[r] = 1;
    }
  }

  // Extract contiguous uncovered intervals and test sub-bands.
  const uncoveredRanges: Array<[number, number]> = [];
  let uStart = -1;
  for (let r = 0; r <= rows; r++) {
    const isUncov = r < rows && !covered[r] && spans[r]!.first >= 0;
    if (isUncov && uStart < 0) uStart = r;
    else if (!isUncov && uStart >= 0) {
      uncoveredRanges.push([uStart, r]);
      uStart = -1;
    }
  }

  for (const [u0, u1] of uncoveredRanges) {
    // Split [u0, u1) by detected boundaries into sub-bands.
    const subBands: Array<[number, number]> = [];
    let s0 = u0;
    for (let r = u0 + 1; r <= u1; r++) {
      if (r === u1 || isBoundary[r]) {
        if (r - s0 >= 2) subBands.push([s0, r]);
        s0 = r;
      }
    }

    // Merge tiny 1-row fragments only if they match neighbor tile later via extendTileToAdjacentRows.
    for (const [b0, b1] of subBands) {
      const len = b1 - b0;
      const tile = detectTileInRange(cells, spans, b0, b1, {
        minPeriod: Math.min(2, opts.minPeriod ?? 2),
        maxPeriod: opts.maxPeriod,
        maxError: Math.max(opts.maxError ?? 0.14, len < 8 ? 0.18 : 0.15),
        allowShortBand: len < 8,
      });
      if (tile) {
        const extended = extendTileToAdjacentRows(cells, spans, tile);
        // Clamp extension so it does not invade already covered bands.
        const clampedStart = Math.max(u0, extended.startRow);
        const clampedEnd = Math.min(u1, extended.endRow);
        if (clampedEnd - clampedStart >= 2) {
          results.push({ ...extended, startRow: clampedStart, endRow: clampedEnd });
        }
      } else if (len >= 8) {
        // Fallback: if a sub-band has >=8 rows and didn't match whole, check interior [b0+2, b1-2] or [b0, b1-2]
        // in case thin boundary stripes were lumped into it.
        const sub = detectTileInRange(cells, spans, b0 + 2, b1 - 2, {
          minPeriod: Math.min(2, opts.minPeriod ?? 2),
          maxPeriod: opts.maxPeriod,
          maxError: opts.maxError ?? 0.15,
        });
        if (sub) results.push(extendTileToAdjacentRows(cells, spans, sub));
      }
    }
  }

  results.sort((a, b) => a.startRow - b.startRow);
  return results;
}

/**
 * Reconstruct repeating bands of `cells` using majority-vote consensus tiles,
 * preserving outer empty silhouette cells (`-1`).
 */
export function reconstructRepeatingPattern(
  cells: number[][],
  opts: { minPeriod?: number; maxPeriod?: number; maxError?: number; bands?: PatternBand[] } = {},
): ReconstructPatternResult {
  const bandTiles = detectBandTiles(cells, opts);
  if (bandTiles.length === 0) {
    return { cells, applied: false, periodX: 0, periodY: 0, startRow: 0, endRow: 0, changedCells: 0, confidence: 0 };
  }
  const cols = cells[0]?.length ?? 0;
  const spans = computeRowSpans(cells);
  const next = cells.map((row) => [...row]);
  let totalChanged = 0;
  const summaries: BandTileSummary[] = [];

  for (const detected of bandTiles) {
    let changed = 0;
    // Allow clearing noisy foreground specks to -1 inside sparse rectangular bands (e.g. background-removed cuffs).
    let emptyInterior = 0;
    let totalInterior = 0;
    for (let r = detected.startRow; r < detected.endRow; r++) {
      const s = spans[r]!;
      if (s.first < 0) continue;
      for (let c = s.first; c <= s.last; c++) {
        totalInterior += 1;
        if (next[r]![c]! < 0) emptyInterior += 1;
      }
    }
    const clearInteriorBackground = totalInterior > 0 && emptyInterior / totalInterior >= 0.3;

    for (let r = detected.startRow; r < detected.endRow; r++) {
      for (let c = 0; c < cols; c++) {
        if (isOuterMask(spans, r, c)) continue;
        const cur = next[r]![c]!;
        if (cur < 0 && !clearInteriorBackground) continue;
        const target = detected.tile[(r - detected.startRow) % detected.periodY]![c % detected.periodX]!;
        if ((target >= 0 || clearInteriorBackground) && target !== cur) {
          next[r]![c] = target;
          changed += 1;
        }
      }
    }
    totalChanged += changed;
    summaries.push({
      periodX: detected.periodX,
      periodY: detected.periodY,
      startRow: detected.startRow,
      endRow: detected.endRow,
      confidence: detected.confidence,
      applied: true,
      changedCells: changed,
    });
  }

  // Primary tile summary (prefer largest band for backward compatibility).
  const primary = summaries.reduce((best, s) =>
    s.endRow - s.startRow > best.endRow - best.startRow ? s : best,
  );
  return {
    cells: next,
    applied: true,
    periodX: primary.periodX,
    periodY: primary.periodY,
    startRow: primary.startRow,
    endRow: primary.endRow,
    changedCells: totalChanged,
    confidence: primary.confidence,
    bandTiles: summaries,
  };
}

/**
 * Remove strictly isolated 1-cell specks surrounded on all 8 sides (cardinal + diagonal)
 * by one uniform color. Safe for checkerboards, diagonal diamond lines, and fine motifs.
 */
export function cleanIsolatedCells(cells: number[][]): { cells: number[][]; cleaned: number } {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  if (rows < 3 || cols < 3) return { cells, cleaned: 0 };

  const out = cells.map((r) => [...r]);
  let cleaned = 0;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const cur = cells[r]![c]!;
      if (cur < 0) continue;
      const n = cells[r - 1]![c]!;
      if (
        n >= 0 &&
        n !== cur &&
        cells[r + 1]![c] === n &&
        cells[r]![c + 1] === n &&
        cells[r]![c - 1] === n &&
        cells[r - 1]![c - 1] === n &&
        cells[r - 1]![c + 1] === n &&
        cells[r + 1]![c - 1] === n &&
        cells[r + 1]![c + 1] === n
      ) {
        out[r]![c] = n;
        cleaned += 1;
      }
    }
  }
  return { cells: out, cleaned };
}

function sliceRgba(image: RgbaImage, crop: ImageCrop): RgbaImage {
  const x = clamp(Math.round(crop.x), 0, Math.max(0, image.width - 1));
  const y = clamp(Math.round(crop.y), 0, Math.max(0, image.height - 1));
  const width = clamp(Math.round(crop.width), 1, image.width - x);
  const height = clamp(Math.round(crop.height), 1, image.height - y);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const srcStart = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(srcStart, srcStart + width * 4), row * width * 4);
  }
  return { width, height, data };
}

/**
 * Propose separate parts when a graph-grid image contains contiguous horizontal sections
 * with a distinct phase offset (e.g. a half-cell shifted cuff/motif band) or subtle pitch change
 * (e.g. 11.31 px body above an 11.22 px cuff) that coarse pitch clustering merges together.
 */
export function detectPartsFromGridBands(
  image: RgbaImage,
  opts: { maxParts?: number; minBandRows?: number } = {},
): PartRegion[] {
  const maxParts = clamp(Math.round(opts.maxParts ?? 6), 2, 12);
  const match = detectGraphGrid(image);
  if (!match || !match.isGraphGrid || match.grid.rows < 12) return [];

  const cropped = sliceRgba(image, match.crop);
  const bands = detectShiftedBands(cropped, match.grid);
  const totalRows = Math.round(match.grid.rows);
  const minBandRows = Math.max(4, opts.minBandRows ?? Math.round(totalRows * 0.06));

  // Build macro-sections by bridging tiny (<=2 row) gaps between shifted bands
  // and absorbing tiny (<=2 row) interior blips inside the main unshifted body.
  const rowShifted = new Uint8Array(totalRows);
  for (const b of bands) {
    if (!b.isShifted) continue;
    for (let r = Math.max(0, b.startRow); r < Math.min(totalRows, b.endRow); r++) {
      rowShifted[r] = 1;
    }
  }
  // Bridge 1-2 unshifted rows sandwiched between shifted rows (e.g. alternating green/pink cuff rows).
  for (let r = 1; r < totalRows - 1; r++) {
    if (rowShifted[r]) continue;
    const prevShifted = rowShifted[r - 1] === 1;
    const next1 = rowShifted[r + 1] === 1;
    const next2 = r + 2 < totalRows && rowShifted[r + 2] === 1;
    if (prevShifted && (next1 || next2)) rowShifted[r] = 1;
  }

  interface MacroSection {
    startRow: number;
    endRow: number;
    hasShift: boolean;
  }
  const rawSections: MacroSection[] = [];
  let secStart = 0;
  for (let r = 1; r <= totalRows; r++) {
    if (r === totalRows || rowShifted[r] !== rowShifted[secStart]) {
      rawSections.push({ startRow: secStart, endRow: r, hasShift: rowShifted[secStart] === 1 });
      secStart = r;
    }
  }

  // Merge tiny sections (< minBandRows) into neighboring sections when appropriate.
  const sections: MacroSection[] = [];
  for (const sec of rawSections) {
    const len = sec.endRow - sec.startRow;
    const prev = sections[sections.length - 1];
    if (len < minBandRows && prev) {
      prev.endRow = sec.endRow;
      prev.hasShift = prev.hasShift || sec.hasShift;
    } else {
      sections.push({ ...sec });
    }
  }
  if (sections.length >= 2 && sections[0]!.endRow - sections[0]!.startRow < minBandRows) {
    sections[1]!.startRow = sections[0]!.startRow;
    sections[1]!.hasShift = sections[1]!.hasShift || sections[0]!.hasShift;
    sections.shift();
  }

  // If shift detection found only 1 section, probe for a horizontal color-palette/edge boundary
  // separating a lower/upper cuff whose pitch differs subtly (>= 0.4%) from the main body.
  if (sections.length < 2 && totalRows >= 20) {
    const raster = sampleCleanCellRaster(cropped, match.grid);
    const { width: rw, height: rh, data: rd } = raster;
    const rowStep = new Float64Array(rh);
    for (let r = 1; r < rh; r++) {
      let diff = 0;
      let n = 0;
      for (let c = 0; c < rw; c++) {
        const i = (r * rw + c) * 4;
        const iu = ((r - 1) * rw + c) * 4;
        if (rd[i + 3]! < 16 || rd[iu + 3]! < 16) continue;
        diff += rgbL1(rd, i, iu);
        n += 1;
      }
      rowStep[r] = n > 0 ? diff / n : 0;
    }
    let bestSplit = -1;
    let bestJump = 0;
    const lo = Math.max(6, Math.floor(rh * 0.55));
    const hi = Math.min(rh - 5, Math.ceil(rh * 0.9));
    for (let r = lo; r <= hi; r++) {
      if (rowStep[r]! > bestJump) {
        bestJump = rowStep[r]!;
        bestSplit = r;
      }
    }
    if (bestSplit > 0 && bestJump >= 18) {
      const topCrop: ImageCrop = {
        x: match.crop.x,
        y: match.crop.y,
        width: match.crop.width,
        height: Math.max(12, Math.round(match.grid.offsetY + bestSplit * match.grid.cellHeight)),
      };
      const botY = Math.max(0, Math.floor(match.grid.offsetY + bestSplit * match.grid.cellHeight));
      const botCrop: ImageCrop = {
        x: match.crop.x,
        y: match.crop.y + botY,
        width: match.crop.width,
        height: Math.max(12, match.crop.height - botY),
      };
      const topM = detectGraphGrid(sliceRgba(image, topCrop));
      const botM = detectGraphGrid(sliceRgba(image, botCrop));
      if (topM?.isGraphGrid && botM?.isGraphGrid) {
        const pitchDiff = Math.abs(topM.grid.cellWidth - botM.grid.cellWidth) / Math.min(topM.grid.cellWidth, botM.grid.cellWidth);
        const phaseDiff = Math.abs(topM.grid.offsetX - botM.grid.offsetX);
        if (pitchDiff >= 0.004 || phaseDiff >= Math.min(topM.grid.cellWidth, botM.grid.cellWidth) * 0.14) {
          sections.length = 0;
          sections.push(
            { startRow: 0, endRow: bestSplit, hasShift: false },
            { startRow: bestSplit, endRow: totalRows, hasShift: true },
          );
        }
      }
    }
  }

  if (sections.length < 2) return [];

  const regions: PartRegion[] = [];
  for (const sec of sections.slice(0, maxParts)) {
    const sy0 = clamp(Math.floor(match.grid.offsetY + sec.startRow * match.grid.cellHeight), 0, cropped.height - 1);
    const sy1 = clamp(Math.ceil(match.grid.offsetY + sec.endRow * match.grid.cellHeight), sy0 + 4, cropped.height);
    const secCrop: ImageCrop = {
      x: match.crop.x,
      y: match.crop.y + sy0,
      width: match.crop.width,
      height: sy1 - sy0,
    };
    const subImg = sliceRgba(image, secCrop);
    const subMatch = detectGraphGrid(subImg);

    const idx = regions.length + 1;
    if (subMatch && subMatch.isGraphGrid) {
      regions.push({
        id: `part-${idx}`,
        label: `Part ${idx}`,
        crop: {
          x: secCrop.x + subMatch.crop.x,
          y: secCrop.y + subMatch.crop.y,
          width: subMatch.crop.width,
          height: subMatch.crop.height,
        },
        grid: subMatch.grid,
        confidence: round4(subMatch.confidence),
      });
    } else {
      const secRows = sec.endRow - sec.startRow;
      regions.push({
        id: `part-${idx}`,
        label: `Part ${idx}`,
        crop: secCrop,
        grid: {
          offsetX: match.grid.offsetX,
          offsetY: 0,
          cellWidth: match.grid.cellWidth,
          cellHeight: round4(secCrop.height / Math.max(1, secRows)),
          cols: match.grid.cols,
          rows: secRows,
        },
        confidence: round4(match.confidence * 0.85),
      });
    }
  }

  if (regions.length < 2) return [];
  // Require at least a real phase shift or subtle pitch difference across sections.
  const pitches = regions.map((r) => r.grid.cellWidth);
  const pitchSpan = (Math.max(...pitches) - Math.min(...pitches)) / Math.max(1e-6, Math.min(...pitches));
  const hasShiftedSection = sections.some((s) => s.hasShift) && sections.some((s) => !s.hasShift);
  if (!hasShiftedSection && pitchSpan < 0.004) return [];

  return regions;
}

