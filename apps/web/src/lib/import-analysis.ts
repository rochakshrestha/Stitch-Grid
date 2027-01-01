import {
  analyzeImage,
  convertGenericImage,
  cropRgba,
  type AnalyzeImageOptions,
  type DitherMode,
  type GridSpec,
  type ImageCrop,
  type ImportAnalysis,
  type PaletteInputColor,
  type RgbaImage,
} from '@stitchgrid/core';
import {
  cleanIsolatedCells,
  detectRepeatingTile,
  detectShiftedBands,
  reconstructRepeatingPattern,
  sampleBandAwareCellRaster,
  sampleCleanCellRaster,
  type PatternBand,
} from '@/lib/graph-grid-detect';
import { recomputeAnalysisStats } from '@/lib/import-helpers';

export interface TileInfoSummary {
  periodX: number;
  periodY: number;
  confidence: number;
  applied: boolean;
  changedCells: number;
}

export interface SingleChartAnalysisInput {
  cropped: RgbaImage;
  isGenericMode: boolean;
  targetWidth: number;
  targetHeight?: number;
  maxColors: number;
  clarity: number;
  background: string;
  backgroundTolerance: number;
  ditherMode: DitherMode;
  targetPalette?: PaletteInputColor[];
  excludeGridLines: boolean;
  bandAware: boolean;
  shiftedBandCount: number;
  detectedBands: PatternBand[];
  grid: GridSpec;
  sample: AnalyzeImageOptions['sample'];
  snapToTile: boolean;
  cleanSpecks: boolean;
}

export type SingleChartAnalysisResult =
  | {
      ok: true;
      analysis: ImportAnalysis;
      tileInfo: TileInfoSummary | null;
      cleanedCells: number;
    }
  | { ok: false; error: string };

export function runSingleChartAnalysis(input: SingleChartAnalysisInput): SingleChartAnalysisResult {
  try {
    let baseAnalysis: ImportAnalysis;
    if (input.isGenericMode) {
      baseAnalysis = convertGenericImage(input.cropped, {
        targetWidth: input.targetWidth,
        targetHeight: input.targetHeight,
        maxColors: input.maxColors,
        clarity: input.clarity,
        background: input.background,
        backgroundTolerance: input.backgroundTolerance,
        dither: input.ditherMode,
        ...(input.targetPalette ? { palette: input.targetPalette } : {}),
      });
    } else if (input.excludeGridLines) {
      const cellRaster =
        input.bandAware && input.shiftedBandCount > 0
          ? sampleBandAwareCellRaster(input.cropped, input.grid, input.detectedBands)
          : sampleCleanCellRaster(input.cropped, input.grid);
      const options: AnalyzeImageOptions = {
        grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
        sample: 'center',
        maxColors: input.maxColors,
        clarity: input.clarity,
        background: input.background,
        backgroundTolerance: input.backgroundTolerance,
        ...(input.targetPalette ? { palette: input.targetPalette } : {}),
      };
      const raw = analyzeImage(cellRaster, options);
      baseAnalysis = { ...raw, grid: input.grid };
    } else {
      const options: AnalyzeImageOptions = {
        grid: input.grid,
        sample: input.sample,
        maxColors: input.maxColors,
        clarity: input.clarity,
        background: input.background,
        backgroundTolerance: input.backgroundTolerance,
        ...(input.targetPalette ? { palette: input.targetPalette } : {}),
      };
      baseAnalysis = analyzeImage(input.cropped, options);
    }

    let tileInfo: TileInfoSummary | null = null;
    if (input.snapToTile) {
      const recon = reconstructRepeatingPattern(baseAnalysis.cells);
      if (recon.applied) baseAnalysis = recomputeAnalysisStats(baseAnalysis, recon.cells);
      if (recon.periodX > 0 && recon.periodY > 0) {
        tileInfo = {
          periodX: recon.periodX,
          periodY: recon.periodY,
          confidence: recon.confidence,
          applied: recon.applied,
          changedCells: recon.changedCells,
        };
      }
    } else {
      const detected = detectRepeatingTile(baseAnalysis.cells);
      if (detected) {
        tileInfo = {
          periodX: detected.periodX,
          periodY: detected.periodY,
          confidence: detected.confidence,
          applied: false,
          changedCells: 0,
        };
      }
    }

    let cleanedCells = 0;
    if (input.cleanSpecks) {
      const cleaned = cleanIsolatedCells(baseAnalysis.cells);
      if (cleaned.cleaned > 0) {
        baseAnalysis = recomputeAnalysisStats(baseAnalysis, cleaned.cells);
        cleanedCells = cleaned.cleaned;
      }
    }

    return { ok: true, analysis: baseAnalysis, tileInfo, cleanedCells };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not analyze the image with these settings.' };
  }
}

export interface ProjectPartAnalysisSpec {
  crop: ImageCrop;
  offsetX: number;
  offsetY: number;
  cellWidth: number;
  cellHeight: number;
  cols: number;
  rows: number;
  mode: 'grid' | 'generic';
  targetWidth: number;
  targetHeight: number;
  lockAspect: boolean;
  ditherMode: DitherMode;
  excludeGridLines: boolean;
}

export interface ProjectPartsAnalysisInput {
  source: RgbaImage;
  parts: ProjectPartAnalysisSpec[];
  sample: AnalyzeImageOptions['sample'];
  maxColors: number;
  clarity: number;
  backgroundOption: string;
  backgroundTolerance: number;
  bandAware: boolean;
  snapToTile: boolean;
  cleanSpecks: boolean;
}

export type ProjectPartRawResult =
  | {
      ok: true;
      rawAnalysis: ImportAnalysis;
      grid: GridSpec;
      shiftedBandCount: number;
      cleanedCells: number;
      tileInfo: TileInfoSummary | null;
    }
  | { ok: false; error: string };

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function runProjectPartsAnalysis(input: ProjectPartsAnalysisInput): ProjectPartRawResult[] {
  return input.parts.map((part) => {
    try {
      const cropped = cropRgba(input.source, part.crop);
      const grid: GridSpec = {
        offsetX: part.offsetX,
        offsetY: part.offsetY,
        cellWidth: Math.max(0.25, part.cellWidth),
        cellHeight: Math.max(0.25, part.cellHeight),
        cols: part.cols,
        rows: part.rows,
      };

      let shiftedBandCount = 0;
      let baseAnalysis: ImportAnalysis;
      if (part.mode === 'generic') {
        baseAnalysis = convertGenericImage(cropped, {
          targetWidth: clampInt(part.targetWidth, 1, 200),
          targetHeight: part.lockAspect ? undefined : clampInt(part.targetHeight, 1, 200),
          maxColors: input.maxColors,
          clarity: input.clarity,
          background: input.backgroundOption,
          backgroundTolerance: input.backgroundTolerance,
          dither: part.ditherMode,
        });
      } else if (part.excludeGridLines) {
        const bands = input.bandAware ? detectShiftedBands(cropped, grid) : [];
        shiftedBandCount = bands.filter((b) => b.isShifted).length;
        const cellRaster =
          input.bandAware && shiftedBandCount > 0
            ? sampleBandAwareCellRaster(cropped, grid, bands)
            : sampleCleanCellRaster(cropped, grid);
        const options: AnalyzeImageOptions = {
          grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
          sample: 'center',
          maxColors: input.maxColors,
          clarity: input.clarity,
          background: input.backgroundOption,
          backgroundTolerance: input.backgroundTolerance,
        };
        const raw = analyzeImage(cellRaster, options);
        baseAnalysis = { ...raw, grid };
      } else {
        baseAnalysis = analyzeImage(cropped, {
          grid,
          sample: input.sample,
          maxColors: input.maxColors,
          clarity: input.clarity,
          background: input.backgroundOption,
          backgroundTolerance: input.backgroundTolerance,
        });
      }

      let tileInfo: TileInfoSummary | null = null;
      if (input.snapToTile) {
        const recon = reconstructRepeatingPattern(baseAnalysis.cells);
        if (recon.applied) baseAnalysis = recomputeAnalysisStats(baseAnalysis, recon.cells);
        if (recon.periodX > 0 && recon.periodY > 0) {
          tileInfo = {
            periodX: recon.periodX,
            periodY: recon.periodY,
            confidence: recon.confidence,
            applied: recon.applied,
            changedCells: recon.changedCells,
          };
        }
      } else {
        const detected = detectRepeatingTile(baseAnalysis.cells);
        if (detected) {
          tileInfo = {
            periodX: detected.periodX,
            periodY: detected.periodY,
            confidence: detected.confidence,
            applied: false,
            changedCells: 0,
          };
        }
      }

      let cleanedCells = 0;
      if (input.cleanSpecks) {
        const cleaned = cleanIsolatedCells(baseAnalysis.cells);
        if (cleaned.cleaned > 0) {
          baseAnalysis = recomputeAnalysisStats(baseAnalysis, cleaned.cells);
          cleanedCells = cleaned.cleaned;
        }
      }

      return {
        ok: true,
        rawAnalysis: baseAnalysis,
        grid,
        shiftedBandCount,
        cleanedCells,
        tileInfo,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid grid.' };
    }
  });
}
