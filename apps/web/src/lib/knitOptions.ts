import { useEffect, useState } from 'react';
import { KNIT_BASE_YARN, type KnitPlacement, type YarnStyle } from './knitTile';

export interface KnitPreviewOptions {
  yarnStyle: YarnStyle;
  baseYarn: string;
  placement: KnitPlacement;
}

const STORAGE_KEY = 'stitchgrid:knit-preview-opts:v1';

const DEFAULT_OPTS: KnitPreviewOptions = {
  yarnStyle: 'merino',
  baseYarn: KNIT_BASE_YARN,
  placement: 'motif',
};

function readStored(): KnitPreviewOptions {
  if (typeof window === 'undefined') return DEFAULT_OPTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_OPTS;
    const parsed = JSON.parse(raw) as Partial<KnitPreviewOptions>;
    const yarnStyle: YarnStyle =
      parsed.yarnStyle === 'chunky' || parsed.yarnStyle === 'mohair' || parsed.yarnStyle === 'merino'
        ? parsed.yarnStyle
        : DEFAULT_OPTS.yarnStyle;
    const placement: KnitPlacement =
      parsed.placement === 'repeat' ||
      parsed.placement === 'band' ||
      parsed.placement === 'hem' ||
      parsed.placement === 'yoke' ||
      parsed.placement === 'pocket' ||
      parsed.placement === 'motif'
        ? parsed.placement
        : DEFAULT_OPTS.placement;
    const baseYarn = typeof parsed.baseYarn === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.baseYarn)
      ? parsed.baseYarn
      : DEFAULT_OPTS.baseYarn;
    return { yarnStyle, baseYarn, placement };
  } catch {
    return DEFAULT_OPTS;
  }
}

let currentOpts: KnitPreviewOptions = readStored();
const listeners = new Set<(opts: KnitPreviewOptions) => void>();

export function updateKnitPreviewOptions(patch: Partial<KnitPreviewOptions>) {
  currentOpts = { ...currentOpts, ...patch };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentOpts));
  } catch {
    /* ignore quota errors */
  }
  for (const fn of listeners) fn(currentOpts);
}

/** Shared hook keeping LivePreviewPane and KnitPreviewModal yarn/placement controls in sync. */
export function useKnitPreviewOptions(): [KnitPreviewOptions, (patch: Partial<KnitPreviewOptions>) => void] {
  const [opts, setOpts] = useState<KnitPreviewOptions>(currentOpts);
  useEffect(() => {
    setOpts(currentOpts);
    listeners.add(setOpts);
    return () => {
      listeners.delete(setOpts);
    };
  }, []);
  return [opts, updateKnitPreviewOptions];
}
