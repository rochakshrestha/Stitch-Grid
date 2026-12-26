import type { GaugeSpec } from '@stitchgrid/core';

export interface SavedGaugePreset {
  id: string;
  name: string;
  swatchWidthCm: number;
  swatchHeightCm: number;
  stitches: number;
  rows: number;
}

const STORAGE_KEY = 'stitchgrid.garment.gaugePresets.v1';

export const DEFAULT_GAUGE_PRESETS: SavedGaugePreset[] = [
  { id: 'preset-fingering', name: 'Fingering', swatchWidthCm: 10, swatchHeightCm: 10, stitches: 28, rows: 36 },
  { id: 'preset-dk', name: 'DK Merino', swatchWidthCm: 10, swatchHeightCm: 10, stitches: 22, rows: 30 },
  { id: 'preset-worsted', name: 'Worsted', swatchWidthCm: 10, swatchHeightCm: 10, stitches: 18, rows: 24 },
  { id: 'preset-bulky', name: 'Bulky', swatchWidthCm: 10, swatchHeightCm: 10, stitches: 14, rows: 19 },
];

function clampNum(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizePreset(raw: unknown): SavedGaugePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 40) : '';
  if (!id || !name) return null;
  return {
    id,
    name,
    swatchWidthCm: clampNum(obj.swatchWidthCm, 10, 1, 50),
    swatchHeightCm: clampNum(obj.swatchHeightCm, 10, 1, 50),
    stitches: Math.round(clampNum(obj.stitches, 20, 1, 200)),
    rows: Math.round(clampNum(obj.rows, 26, 1, 250)),
  };
}

export function loadGaugePresets(): SavedGaugePreset[] {
  if (typeof window === 'undefined') return DEFAULT_GAUGE_PRESETS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_GAUGE_PRESETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_GAUGE_PRESETS;
    return parsed.map(sanitizePreset).filter((p): p is SavedGaugePreset => p !== null);
  } catch {
    return DEFAULT_GAUGE_PRESETS;
  }
}

export function saveGaugePresets(presets: SavedGaugePreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
  } catch {
    /* ignore storage quota or privacy-mode errors */
  }
}

export function makeGaugePresetId(): string {
  return `gp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function matchesGaugePreset(gauge: GaugeSpec, preset: SavedGaugePreset): boolean {
  return (
    Math.abs(gauge.swatchWidthCm - preset.swatchWidthCm) < 0.01 &&
    Math.abs(gauge.swatchHeightCm - preset.swatchHeightCm) < 0.01 &&
    Math.round(gauge.stitches) === Math.round(preset.stitches) &&
    Math.round(gauge.rows) === Math.round(preset.rows)
  );
}
