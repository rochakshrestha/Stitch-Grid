import {
  cropRgba,
  detectGrid,
  detectParts,
  type CraftId,
  type GaugeSpec,
  type ImageCrop,
  type RgbaImage,
} from '@stitchgrid/core';
import { detectGraphGrid, type GraphGridDetection } from '@/lib/graph-grid-detect';

export interface ProposedPartRegion {
  label: string;
  crop: ImageCrop;
  cols: number;
  rows: number;
}

export interface MultiPartAssessment {
  recommended: boolean;
  reason: 'distinct-pitches' | 'separate-panels' | 'outside-grid-crop' | null;
  summary: string | null;
  parts: ProposedPartRegion[];
}

export interface MultiPartTransferPayload {
  transferId: number;
  source: RgbaImage;
  fileName: string;
  parts: ProposedPartRegion[];
  title?: string;
  craft?: CraftId;
  sample: 'majority' | 'center';
  maxColors: number;
  clarity: number;
  backgroundMode: 'auto' | 'keep' | 'custom';
  bgColor: string;
  bgTolerance: number;
  gauge?: GaugeSpec | null;
  excludeGridLines?: boolean;
  bandAware?: boolean;
  cleanSpecks?: boolean;
  snapToTile?: boolean;
  colorMerges?: Record<string, string>;
  deletedColors?: string[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function normalizeCrop(crop: ImageCrop, img: RgbaImage): ImageCrop {
  const x = Math.round(clamp(crop.x, 0, Math.max(0, img.width - 1)));
  const y = Math.round(clamp(crop.y, 0, Math.max(0, img.height - 1)));
  const width = Math.round(clamp(crop.width, 1, img.width - x));
  const height = Math.round(clamp(crop.height, 1, img.height - y));
  return { x, y, width, height };
}

function estimateBorderRgb(img: RgbaImage): [number, number, number] | null {
  const { width: w, height: h, data } = img;
  const stepX = Math.max(1, Math.floor(w / 64));
  const stepY = Math.max(1, Math.floor(h / 64));
  const bins = new Map<number, { r: number; g: number; b: number; n: number }>();
  let total = 0;
  let transparent = 0;

  const visit = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    total++;
    if (data[i + 3]! < 16) {
      transparent++;
      return;
    }
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cur = bins.get(key);
    if (cur) {
      cur.r += r;
      cur.g += g;
      cur.b += b;
      cur.n++;
    } else {
      bins.set(key, { r, g, b, n: 1 });
    }
  };

  for (let x = 0; x < w; x += stepX) {
    visit(x, 0);
    if (h > 1) visit(x, h - 1);
  }
  for (let y = 1; y < h - 1; y += stepY) {
    visit(0, y);
    if (w > 1) visit(w - 1, y);
  }

  if (total === 0 || transparent * 2 >= total || bins.size === 0) return null;
  let best: { r: number; g: number; b: number; n: number } | null = null;
  for (const bin of bins.values()) {
    if (!best || bin.n > best.n) best = bin;
  }
  if (!best || best.n / Math.max(1, total - transparent) < 0.3) return null;
  return [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
}

function fitPartDims(img: RgbaImage, crop: ImageCrop): { cols: number; rows: number } {
  const normalized = normalizeCrop(crop, img);
  const sub = cropRgba(img, normalized);
  try {
    const graphMatch = detectGraphGrid(sub);
    if (graphMatch && graphMatch.isGraphGrid) {
      return {
        cols: clamp(graphMatch.grid.cols, 1, 200),
        rows: clamp(graphMatch.grid.rows, 1, 200),
      };
    }
  } catch {
    /* fallback below */
  }
  try {
    const grid = detectGrid(sub);
    return {
      cols: clamp(grid.cols, 1, 200),
      rows: clamp(grid.rows, 1, 200),
    };
  } catch {
    return {
      cols: clamp(Math.round(normalized.width / 10), 1, 200),
      rows: clamp(Math.round(normalized.height / 10), 1, 200),
    };
  }
}

interface Span {
  start: number;
  end: number;
}

function splitNonEmptySpans(counts: Uint32Array, totalPerSlice: number, minBandPx: number, minGapPx: number): Span[] {
  const len = counts.length;
  const activeThreshold = Math.max(1, Math.ceil(totalPerSlice * 0.015));
  const raw: Span[] = [];
  let inSpan = false;
  let start = 0;

  for (let i = 0; i < len; i++) {
    const active = counts[i]! >= activeThreshold;
    if (active && !inSpan) {
      inSpan = true;
      start = i;
    } else if (!active && inSpan) {
      inSpan = false;
      raw.push({ start, end: i });
    }
  }
  if (inSpan) raw.push({ start, end: len });

  // Merge neighboring spans separated by a smaller-than-gutter gap (e.g. grid lines/text spacing).
  const merged: Span[] = [];
  for (const s of raw) {
    const last = merged[merged.length - 1];
    if (last && s.start - last.end < minGapPx) {
      last.end = s.end;
    } else {
      merged.push({ ...s });
    }
  }
  return merged.filter((s) => s.end - s.start >= minBandPx);
}

function detectSeparatedPanelIslands(img: RgbaImage): ProposedPartRegion[] {
  const { width: w, height: h, data } = img;
  if (w < 48 || h < 48) return [];

  const borderRgb = estimateBorderRgb(img);
  const stepX = Math.max(1, Math.floor(w / 180));
  const stepY = Math.max(1, Math.floor(h / 180));
  const sampledCols = Math.ceil(w / stepX);
  const sampledRows = Math.ceil(h / stepY);

  const rowCounts = new Uint32Array(h);
  const colCounts = new Uint32Array(w);
  const bgTolSq = 34 * 34;

  const isForeground = (x: number, y: number): boolean => {
    const i = (y * w + x) * 4;
    if (data[i + 3]! < 16) return false;
    if (!borderRgb) return true;
    const dr = data[i]! - borderRgb[0];
    const dg = data[i + 1]! - borderRgb[1];
    const db = data[i + 2]! - borderRgb[2];
    return dr * dr + dg * dg + db * db > bgTolSq;
  };

  for (let y = 0; y < h; y += stepY) {
    let fgInRow = 0;
    for (let x = 0; x < w; x += stepX) {
      if (isForeground(x, y)) {
        fgInRow++;
        colCounts[x]!++;
      }
    }
    for (let dy = 0; dy < stepY && y + dy < h; dy++) {
      rowCounts[y + dy] = fgInRow;
    }
  }
  for (let x = 0; x < w; x += stepX) {
    const v = colCounts[x]!;
    for (let dx = 1; dx < stepX && x + dx < w; dx++) {
      colCounts[x + dx] = v;
    }
  }

  const minBandH = Math.max(20, Math.round(h * 0.12));
  const minGapH = Math.max(8, Math.round(h * 0.025));
  const minBandW = Math.max(20, Math.round(w * 0.12));
  const minGapW = Math.max(8, Math.round(w * 0.025));

  const rowSpans = splitNonEmptySpans(rowCounts, sampledCols, minBandH, minGapH);
  const colSpans = splitNonEmptySpans(colCounts, sampledRows, minBandW, minGapW);

  const tightenCrop = (bx: number, by: number, bw: number, bh: number): ImageCrop => {
    let minX = bx + bw;
    let maxX = bx;
    let minY = by + bh;
    let maxY = by;
    for (let y = by; y < by + bh; y += stepY) {
      for (let x = bx; x < bx + bw; x += stepX) {
        if (!isForeground(x, y)) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX <= minX || maxY <= minY) return { x: bx, y: by, width: bw, height: bh };
    const pad = 2;
    const x = Math.max(bx, minX - pad);
    const y = Math.max(by, minY - pad);
    const x2 = Math.min(bx + bw, maxX + stepX + pad);
    const y2 = Math.min(by + bh, maxY + stepY + pad);
    return normalizeCrop({ x, y, width: x2 - x, height: y2 - y }, img);
  };

  const candidates: ImageCrop[] = [];
  if (rowSpans.length >= 2 && rowSpans.length <= 6) {
    for (const rs of rowSpans) {
      candidates.push(tightenCrop(0, rs.start, w, rs.end - rs.start));
    }
  } else if (colSpans.length >= 2 && colSpans.length <= 6) {
    for (const cs of colSpans) {
      candidates.push(tightenCrop(cs.start, 0, cs.end - cs.start, h));
    }
  }

  if (candidates.length < 2) return [];
  return candidates.map((crop, i) => {
    const dims = fitPartDims(img, crop);
    return {
      label: `Part ${i + 1}`,
      crop,
      cols: dims.cols,
      rows: dims.rows,
    };
  });
}

function detectOutsideGridCropPart(img: RgbaImage, graphMatch: GraphGridDetection | null): ProposedPartRegion[] {
  if (!graphMatch || !graphMatch.isGraphGrid || !graphMatch.hasMargins) return [];
  const main = normalizeCrop(graphMatch.crop, img);
  const borderRgb = estimateBorderRgb(img);
  const stepX = Math.max(1, Math.floor(img.width / 160));
  const stepY = Math.max(1, Math.floor(img.height / 160));
  const bgTolSq = 34 * 34;

  let insideCount = 0;
  let outsideCount = 0;
  let outMinX = img.width;
  let outMaxX = 0;
  let outMinY = img.height;
  let outMaxY = 0;

  for (let y = 0; y < img.height; y += stepY) {
    for (let x = 0; x < img.width; x += stepX) {
      const i = (y * img.width + x) * 4;
      if (img.data[i + 3]! < 16) continue;
      if (borderRgb) {
        const dr = img.data[i]! - borderRgb[0];
        const dg = img.data[i + 1]! - borderRgb[1];
        const db = img.data[i + 2]! - borderRgb[2];
        if (dr * dr + dg * dg + db * db <= bgTolSq) continue;
      }
      const inMain = x >= main.x && x < main.x + main.width && y >= main.y && y < main.y + main.height;
      if (inMain) {
        insideCount++;
      } else {
        outsideCount++;
        if (x < outMinX) outMinX = x;
        if (x > outMaxX) outMaxX = x;
        if (y < outMinY) outMinY = y;
        if (y > outMaxY) outMaxY = y;
      }
    }
  }

  const total = insideCount + outsideCount;
  if (total === 0 || outsideCount / total < 0.18) return [];
  const outW = outMaxX - outMinX + stepX;
  const outH = outMaxY - outMinY + stepY;
  if (outW < Math.max(24, img.width * 0.14) || outH < Math.max(24, img.height * 0.14)) return [];

  // Only propose if the outside content sits predominantly on one clean side of the matched grid
  // rather than wrapping around all four borders (like frame annotations).
  const outCrop = normalizeCrop({ x: outMinX, y: outMinY, width: outW, height: outH }, img);
  const overlapsMain =
    outCrop.x < main.x + main.width * 0.7 &&
    outCrop.x + outCrop.width > main.x + main.width * 0.3 &&
    outCrop.y < main.y + main.height * 0.7 &&
    outCrop.y + outCrop.height > main.y + main.height * 0.3;
  if (overlapsMain) return [];

  const outDims = fitPartDims(img, outCrop);
  return [
    {
      label: 'Part 1',
      crop: main,
      cols: clamp(graphMatch.grid.cols, 1, 200),
      rows: clamp(graphMatch.grid.rows, 1, 200),
    },
    {
      label: 'Part 2',
      crop: outCrop,
      cols: outDims.cols,
      rows: outDims.rows,
    },
  ];
}

export function detectMultiPartRegions(img: RgbaImage): ProposedPartRegion[] {
  try {
    const detected = detectParts(img);
    if (detected.length >= 2) {
      return detected.map((r, i) => ({
        label: r.label || `Part ${i + 1}`,
        crop: normalizeCrop(r.crop, img),
        cols: clamp(r.grid.cols, 1, 200),
        rows: clamp(r.grid.rows, 1, 200),
      }));
    }
  } catch {
    /* fallback below */
  }

  const islands = detectSeparatedPanelIslands(img);
  if (islands.length >= 2) return islands;

  try {
    const single = detectParts(img);
    if (single.length === 1) {
      const r = single[0]!;
      return [
        {
          label: r.label || 'Part 1',
          crop: normalizeCrop(r.crop, img),
          cols: clamp(r.grid.cols, 1, 200),
          rows: clamp(r.grid.rows, 1, 200),
        },
      ];
    }
  } catch {
    /* fallback below */
  }

  const full: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
  const dims = fitPartDims(img, full);
  return [{ label: 'Part 1', crop: full, cols: dims.cols, rows: dims.rows }];
}

export function assessMultiPartFit(img: RgbaImage, graphMatch: GraphGridDetection | null = null): MultiPartAssessment {
  let detectedParts: ReturnType<typeof detectParts> = [];
  try {
    detectedParts = detectParts(img);
    if (detectedParts.length >= 2) {
      const parts = detectedParts.map((r, i) => ({
        label: r.label || `Part ${i + 1}`,
        crop: normalizeCrop(r.crop, img),
        cols: clamp(r.grid.cols, 1, 200),
        rows: clamp(r.grid.rows, 1, 200),
      }));
      return {
        recommended: true,
        reason: 'distinct-pitches',
        summary: `Detected ${parts.length} stacked sections with different stitch grids — multi-part import lets you align each section separately.`,
        parts,
      };
    }
  } catch {
    detectedParts = [];
  }

  const islands = detectSeparatedPanelIslands(img);
  if (islands.length >= 2) {
    return {
      recommended: true,
      reason: 'separate-panels',
      summary: `Detected ${islands.length} separate chart regions in this image — multi-part import splits them into individual linked charts.`,
      parts: islands,
    };
  }

  const outsideParts = detectOutsideGridCropPart(img, graphMatch);
  if (outsideParts.length >= 2) {
    return {
      recommended: true,
      reason: 'outside-grid-crop',
      summary: 'Additional artwork sits outside the main auto-cropped grid — multi-part import lets you capture every section in one project.',
      parts: outsideParts,
    };
  }

  if (detectedParts.length === 1) {
    const r = detectedParts[0]!;
    return {
      recommended: false,
      reason: null,
      summary: null,
      parts: [
        {
          label: r.label || 'Part 1',
          crop: normalizeCrop(r.crop, img),
          cols: clamp(r.grid.cols, 1, 200),
          rows: clamp(r.grid.rows, 1, 200),
        },
      ],
    };
  }

  return {
    recommended: false,
    reason: null,
    summary: null,
    parts: [],
  };
}
