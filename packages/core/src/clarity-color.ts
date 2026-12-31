import { converter, differenceCiede2000, type Lab65 } from 'culori';

export type Lab = [number, number, number];

const toLab65 = converter('lab65');
const ciede2000 = differenceCiede2000();

/** Convert 8-bit sRGB to culori's CIE Lab (D65) used for CIEDE2000 matching. */
export function rgbToLab65(r: number, g: number, b: number): Lab65 {
  const color = toLab65({
    mode: 'rgb',
    r: Math.max(0, Math.min(255, r)) / 255,
    g: Math.max(0, Math.min(255, g)) / 255,
    b: Math.max(0, Math.min(255, b)) / 255,
  });
  return color ?? { mode: 'lab65', l: 0, a: 0, b: 0 };
}

/** Perceptual CIEDE2000 distance between two pre-converted Lab65 colors. */
export function ciede2000Distance(a: Lab65, b: Lab65): number {
  return ciede2000(a, b) ?? 0;
}

const SRGB_TO_LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LINEAR[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function srgbChannelToLinear(c: number): number {
  if (Number.isInteger(c) && c >= 0 && c <= 255) return SRGB_TO_LINEAR[c]!;
  const clamped = c <= 0 ? 0 : c >= 255 ? 255 : c;
  const s = clamped / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const rl = srgbChannelToLinear(r);
  const gl = srgbChannelToLinear(g);
  const bl = srgbChannelToLinear(b);

  // sRGB D65 -> XYZ
  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
  const y = 0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl;
  const z = (0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labDistSq(a: Lab, b: Lab): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return dl * dl + da * da + db * db;
}

/**
 * Perceptual distance tailored for shading/gradient detection:
 * relaxes lightness sensitivity as `clarityNorm` increases while keeping chromaticity
 * and hue-angle shifts strict so distinct hues never merge into mud.
 */
export function gradientLabDistSq(a: Lab, b: Lab, clarityNorm: number): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  const wL = 1 - 0.55 * clarityNorm;

  const cA = Math.hypot(a[1], a[2]);
  const cB = Math.hypot(b[1], b[2]);
  let huePenalty = 0;
  if (cA > 10 && cB > 10) {
    const cosH = Math.max(-1, Math.min(1, (a[1] * b[1] + a[2] * b[2]) / (cA * cB)));
    if (cosH < 0.94) {
      huePenalty = 0.5 * cA * cB * (1 - cosH);
    }
  }

  return wL * wL * dl * dl + da * da + db * db + huePenalty;
}

function withinGradientSpan(a: Lab, b: Lab, maxL: number, maxAB: number, maxHueChord: number): boolean {
  if (Math.abs(a[0] - b[0]) > maxL) return false;
  if (Math.hypot(a[1] - b[1], a[2] - b[2]) > maxAB) return false;
  const cA = Math.hypot(a[1], a[2]);
  const cB = Math.hypot(b[1], b[2]);
  if (cA > 12 && cB > 12) {
    const cosH = Math.max(-1, Math.min(1, (a[1] * b[1] + a[2] * b[2]) / (cA * cB)));
    const chordSq = 2 * Math.min(cA, cB) * Math.min(cA, cB) * (1 - cosH);
    if (chordSq > maxHueChord * maxHueChord) return false;
  }
  return true;
}

/**
 * Pack two 15-bit quantized RGB bucket keys into a single deterministic undirected edge key.
 * Keys are in `[0, 32767]`, so `min * 32768 + max <= 1_073_741_823` (fits well inside safe integers).
 */
export function packBucketEdge(k1: number, k2: number): number {
  return k1 < k2 ? k1 * 32768 + k2 : k2 * 32768 + k1;
}

export function unpackBucketEdge(packed: number): [number, number] {
  const k1 = Math.floor(packed / 32768);
  const k2 = packed - k1 * 32768;
  return [k1, k2];
}

export interface GradientBucketInput {
  key: number;
  r: number;
  g: number;
  b: number;
  weight: number;
}

export interface ConsolidatedCluster {
  r: number;
  g: number;
  b: number;
  lab: Lab;
  weight: number;
  gradMass: number;
  edgeMass: number;
  /** Fraction `[0, 1]` of spatial transitions involving this cluster that are smooth gradients. */
  gradScore: number;
}

interface WorkingCluster {
  rSum: number;
  gSum: number;
  bSum: number;
  weight: number;
  lab: Lab;
  anchorLab: Lab;
  maxWeight: number;
  gradMass: number;
  edgeMass: number;
}

/**
 * Consolidate continuous spatial gradients and perceptually close color shades in CIE Lab space
 * while bounding chromatic/hue drift so multi-hue gradients and crisp accent details stay intact.
 */
export function consolidateGradientBuckets(
  buckets: GradientBucketInput[],
  spatialEdges: Map<number, number>,
  clarity: number,
  zeroClarityMergeRadius = 0,
): ConsolidatedCluster[] {
  if (buckets.length === 0) return [];

  const clarityNorm = Math.max(0, Math.min(1, clarity / 100));
  const sorted = [...buckets].sort((a, b) => b.weight - a.weight);
  const keyToIdx = new Map<number, number>();
  const clusters: WorkingCluster[] = sorted.map((b, idx) => {
    keyToIdx.set(b.key, idx);
    return {
      rSum: b.r * b.weight,
      gSum: b.g * b.weight,
      bSum: b.b * b.weight,
      weight: b.weight,
      lab: rgbToLab(b.r, b.g, b.b),
      anchorLab: rgbToLab(b.r, b.g, b.b),
      maxWeight: b.weight,
      gradMass: 0,
      edgeMass: 0,
    };
  });

  const softStepLimit = 10 + clarityNorm * 14;
  interface SoftLink {
    i1: number;
    i2: number;
    distSq: number;
  }
  const softLinks: SoftLink[] = [];

  for (const [packed, edgeWeight] of spatialEdges) {
    const [k1, k2] = unpackBucketEdge(packed);
    const i1 = keyToIdx.get(k1);
    const i2 = keyToIdx.get(k2);
    if (i1 === undefined || i2 === undefined || i1 === i2) continue;
    const c1 = clusters[i1]!;
    const c2 = clusters[i2]!;
    const dESq = labDistSq(c1.lab, c2.lab);
    if (dESq <= softStepLimit * softStepLimit) {
      c1.gradMass += edgeWeight;
      c2.gradMass += edgeWeight;
      if (clarityNorm > 0) {
        softLinks.push({
          i1,
          i2,
          distSq: gradientLabDistSq(c1.lab, c2.lab, clarityNorm),
        });
      }
    } else {
      c1.edgeMass += edgeWeight;
      c2.edgeMass += edgeWeight;
    }
  }

  const finalize = (list: WorkingCluster[]): ConsolidatedCluster[] =>
    list
      .sort((a, b) => b.weight - a.weight)
      .map((c) => {
        const denom = c.gradMass + c.edgeMass + c.weight * 0.25;
        return {
          r: c.rSum / c.weight,
          g: c.gSum / c.weight,
          b: c.bSum / c.weight,
          lab: c.lab,
          weight: c.weight,
          gradMass: c.gradMass,
          edgeMass: c.edgeMass,
          gradScore: denom > 0 ? c.gradMass / denom : 0,
        };
      });

  if (clarityNorm <= 0) {
    if (zeroClarityMergeRadius <= 0) return finalize(clusters);
    const tolSq = zeroClarityMergeRadius * zeroClarityMergeRadius;
    const kept: WorkingCluster[] = [];
    for (const c of clusters) {
      let target: WorkingCluster | null = null;
      let bestD = tolSq;
      for (const m of kept) {
        const d = labDistSq(c.lab, m.lab);
        if (d <= bestD) {
          bestD = d;
          target = m;
        }
      }
      if (target) {
        mergeWorking(target, c);
      } else {
        kept.push({ ...c });
      }
    }
    return finalize(kept);
  }

  // Pass 1: Bounded spatial gradient-ramp collapsing along connected low-step neighbor links.
  const parent = Int32Array.from({ length: clusters.length }, (_, i) => i);
  const alive = new Uint8Array(clusters.length).fill(1);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[x] !== root) {
      const next = parent[x]!;
      parent[x] = root;
      x = next;
    }
    return root;
  };

  const maxStepGradDistSq = (4 + clarityNorm * 18) ** 2;
  const maxAnchorL = 7 + clarityNorm * 38;
  const maxAnchorAB = 4 + clarityNorm * 18;
  const maxAnchorHueChord = 5 + clarityNorm * 13;

  softLinks.sort((a, b) => a.distSq - b.distSq);
  for (const link of softLinks) {
    const r1 = find(link.i1);
    const r2 = find(link.i2);
    if (r1 === r2) continue;
    const c1 = clusters[r1]!;
    const c2 = clusters[r2]!;
    const keepRoot = c1.weight >= c2.weight ? r1 : r2;
    const dropRoot = keepRoot === r1 ? r2 : r1;
    const keeper = clusters[keepRoot]!;
    const dropper = clusters[dropRoot]!;

    if (gradientLabDistSq(keeper.lab, dropper.lab, clarityNorm) > maxStepGradDistSq) continue;
    if (!withinGradientSpan(keeper.anchorLab, dropper.anchorLab, maxAnchorL, maxAnchorAB, maxAnchorHueChord)) continue;
    if (!withinGradientSpan(keeper.lab, dropper.lab, maxAnchorL, maxAnchorAB, maxAnchorHueChord)) continue;

    mergeWorking(keeper, dropper);
    parent[dropRoot] = keepRoot;
    alive[dropRoot] = 0;
  }

  // Pass 2: Global perceptual consolidation of any remaining near-identical gradient stops / speckles.
  const stage1 = clusters.filter((_, i) => alive[i] === 1).sort((a, b) => b.weight - a.weight);
  const baseRadius = 3 + clarityNorm * 15;
  const kept: WorkingCluster[] = [];

  for (const c of stage1) {
    const cDenom = c.gradMass + c.edgeMass + c.weight * 0.25;
    const cGrad = cDenom > 0 ? c.gradMass / cDenom : 0;

    let target: WorkingCluster | null = null;
    let bestD = Infinity;
    for (const m of kept) {
      const mDenom = m.gradMass + m.edgeMass + m.weight * 0.25;
      const mGrad = mDenom > 0 ? m.gradMass / mDenom : 0;
      const radiusBoost = cGrad > 0.45 && mGrad > 0.45 ? 1.25 : 1;
      const limitSq = (baseRadius * radiusBoost) ** 2;
      const d = gradientLabDistSq(c.lab, m.lab, clarityNorm);
      if (d <= limitSq && d < bestD && withinGradientSpan(c.anchorLab, m.anchorLab, maxAnchorL * 1.1, maxAnchorAB * 1.15, maxAnchorHueChord * 1.1)) {
        bestD = d;
        target = m;
      }
    }

    if (target) {
      mergeWorking(target, c);
    } else {
      kept.push({ ...c });
    }
  }

  return finalize(kept);
}

function mergeWorking(target: WorkingCluster, source: WorkingCluster): void {
  target.rSum += source.rSum;
  target.gSum += source.gSum;
  target.bSum += source.bSum;
  target.weight += source.weight;
  target.gradMass += source.gradMass;
  target.edgeMass += source.edgeMass;
  if (source.maxWeight > target.maxWeight) {
    target.maxWeight = source.maxWeight;
    target.anchorLab = source.anchorLab;
  }
  target.lab = rgbToLab(target.rSum / target.weight, target.gSum / target.weight, target.bSum / target.weight);
}
