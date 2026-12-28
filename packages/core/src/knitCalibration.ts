export interface KnitShaderParams {
  /** Radius of each knitted V-leg relative to stitch cell width (0.18–0.36). */
  legRadius: number;
  /** Number of visible 3-ply helical twist turns per stitch leg (0.8–3.2). */
  plyCount: number;
  /** Radius of each individual twisted strand relative to legRadius (0.38–0.68). */
  plyRadiusScale: number;
  /** Radial orbit separation of the 3 twisted plies (0.28–0.75). */
  orbitScale: number;
  /** Number of wispy halo wool fibers drawn per stitch leg (0–70). */
  fuzzCount: number;
  /** Length of halo wool fibers relative to stitch width (0.04–0.50). */
  fuzzLength: number;
  /** Softness / opacity of wool halo fibers (0.05–0.60). */
  fuzzAlpha: number;
  /** Inter-stitch ambient occlusion / crevice shadow strength (0.15–0.90). */
  aoStrength: number;
  /** Matte wool highlight strength on lit yarn crowns (0.05–0.55). */
  highlightStrength: number;
  /** Soft grazing fiber rim backscatter strength (0.05–0.60). */
  rimSheen: number;
  /** Natural stitch-to-stitch dye-lot / heathering variation (0.01–0.14). */
  heatherAmount: number;
  /** Organic hand-knit tension irregularity per stitch (0.005–0.045). */
  jitter: number;
  /** Vertical stitch height / width ratio in stockinette fabric (0.75–1.55). */
  stitchAspect: number;
  /** Depth of the vertical trough shading behind each stitch column (0.10–0.85). */
  valleyDarkness: number;
  /** Subtle fuzz/fiber bleed across colorwork stitch boundaries (0–0.55). */
  colorworkBleed: number;
}

export interface KnitSampleMetrics {
  detectedCols: number | null;
  detectedRows: number | null;
  stitchPitchPxX: number | null;
  stitchPitchPxY: number | null;
  aspectRatio: number | null;
  contrast: number;
  valleyDepth: number;
  highFreqEnergy: number;
  diagonalEnergy: number;
  twistPeriodicity: number;
  meanLuminance: number;
  saturation: number;
  highlightSpread: number;
  shadowSpread: number;
  heatherVariance: number;
  colorTransitions: number;
  qualityScore: number;
}

export interface KnitSampleRecord {
  id: string;
  label: string;
  width: number;
  height: number;
  thumbnailDataUrl: string;
  metrics: KnitSampleMetrics;
  derivedParams: KnitShaderParams;
  enabled: boolean;
  createdAt: string;
}

export interface KnitCalibrationProfile {
  id: string;
  mode: 'default' | 'calibrated';
  sampleCount: number;
  enabledSampleCount: number;
  params: KnitShaderParams;
  updatedAt: string;
}

export const DEFAULT_KNIT_SHADER_PARAMS: KnitShaderParams = {
  legRadius: 0.285,
  plyCount: 1.55,
  plyRadiusScale: 0.58,
  orbitScale: 0.46,
  fuzzCount: 24,
  fuzzLength: 0.18,
  fuzzAlpha: 0.24,
  aoStrength: 0.52,
  highlightStrength: 0.14,
  rimSheen: 0.2,
  heatherAmount: 0.068,
  jitter: 0.022,
  stitchAspect: 0.82,
  valleyDarkness: 0.32,
  colorworkBleed: 0.26,
};

export const KNIT_PARAM_BOUNDS: Record<keyof KnitShaderParams, { min: number; max: number }> = {
  legRadius: { min: 0.18, max: 0.36 },
  plyCount: { min: 0.8, max: 3.2 },
  plyRadiusScale: { min: 0.38, max: 0.68 },
  orbitScale: { min: 0.28, max: 0.75 },
  fuzzCount: { min: 0, max: 70 },
  fuzzLength: { min: 0.04, max: 0.5 },
  fuzzAlpha: { min: 0.05, max: 0.6 },
  aoStrength: { min: 0.15, max: 0.9 },
  highlightStrength: { min: 0.05, max: 0.55 },
  rimSheen: { min: 0.05, max: 0.6 },
  heatherAmount: { min: 0.01, max: 0.14 },
  jitter: { min: 0.005, max: 0.045 },
  stitchAspect: { min: 0.75, max: 1.55 },
  valleyDarkness: { min: 0.1, max: 0.85 },
  colorworkBleed: { min: 0, max: 0.55 },
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function clampKnitShaderParams(raw: unknown, fallback: KnitShaderParams = DEFAULT_KNIT_SHADER_PARAMS): KnitShaderParams {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = {} as KnitShaderParams;
  for (const key of Object.keys(KNIT_PARAM_BOUNDS) as Array<keyof KnitShaderParams>) {
    const { min, max } = KNIT_PARAM_BOUNDS[key];
    const num = Number(obj[key]);
    const safe = Number.isFinite(num) ? Math.max(min, Math.min(max, num)) : fallback[key];
    out[key] = key === 'fuzzCount' ? Math.round(safe) : round4(safe);
  }
  return out;
}

/**
 * Blend two KnitShaderParams objects (t = 0 returns a, t = 1 returns b).
 */
export function blendKnitShaderParams(a: KnitShaderParams, b: KnitShaderParams, t: number): KnitShaderParams {
  const w = Math.max(0, Math.min(1, t));
  const out = {} as KnitShaderParams;
  for (const key of Object.keys(KNIT_PARAM_BOUNDS) as Array<keyof KnitShaderParams>) {
    const v = a[key] * (1 - w) + b[key] * w;
    out[key] = key === 'fuzzCount' ? Math.round(v) : round4(v);
  }
  return out;
}
