import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eye, EyeOff, Grid3x3, Maximize2, Move, ZoomIn, ZoomOut } from 'lucide-react';
import {
  motifHeightForWidth,
  placementColumnSegments,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
} from '@stitchgrid/core';
import type { ComposedGarmentResult, GarmentWarning } from '@/lib/garmentStudio';
import { cn, contrastText } from '@/lib/utils';

interface GarmentGridCanvasProps {
  layout: GarmentLayoutState;
  composed: ComposedGarmentResult;
  primaryDoc: ChartRecord;
  sourcesById: Record<string, ChartRecord>;
  selectedMotifId: string | null;
  highlightedWarning: GarmentWarning | null;
  onSelectMotif: (id: string | null) => void;
  onUpdateMotif: (id: string, patch: Partial<GarmentMotifItem>, commit?: boolean) => void;
  onBeginDrag?: () => void;
  onClearHighlight?: () => void;
}

const GUTTER_LEFT = 34;
const GUTTER_TOP = 24;
const MIN_CELL_W = 5;
const MAX_CELL_W = 34;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function GarmentGridCanvas({
  layout,
  composed,
  primaryDoc,
  sourcesById,
  selectedMotifId,
  highlightedWarning,
  onSelectMotif,
  onUpdateMotif,
  onBeginDrag,
  onClearHighlight,
}: GarmentGridCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cellW, setCellW] = useState<number>(12);
  const [hasAutoFit, setHasAutoFit] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [showSymbols, setShowSymbols] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ row: number; col: number; motifLabel?: string } | null>(null);
  const [snappedCenter, setSnappedCenter] = useState(false);

  const dragRef = useRef<{
    mode: 'move' | 'resize';
    motifId: string;
    startClientX: number;
    startClientY: number;
    origCol: number;
    origRow: number;
    origW: number;
    origH: number;
    srcAspect: number;
    lockAspect: boolean;
    moved: boolean;
  } | null>(null);

  const { grid, doc, owner } = composed;
  const cellH = Math.max(4, Math.round(cellW / grid.cellAspect));
  const boardW = GUTTER_LEFT + grid.cols * cellW;
  const boardH = GUTTER_TOP + grid.rows * cellH;

  const computeFit = useCallback(() => {
    const el = viewportRef.current;
    const availW = Math.max(260, (el?.clientWidth ?? 720) - 64 - GUTTER_LEFT);
    const availH = Math.max(240, (el?.clientHeight ?? 540) - 84 - GUTTER_TOP);
    const fitByW = availW / Math.max(1, grid.cols);
    const fitByH = (availH / Math.max(1, grid.rows)) * grid.cellAspect;
    return clamp(Math.floor(Math.min(fitByW, fitByH)), MIN_CELL_W, 24);
  }, [grid.cols, grid.rows, grid.cellAspect]);

  useEffect(() => {
    if (hasAutoFit) return;
    setCellW(computeFit());
    setHasAutoFit(true);
  }, [computeFit, hasAutoFit]);

  const highlightRowSet = useMemo(() => new Set(highlightedWarning?.rows ?? []), [highlightedWarning]);
  const highlightCellSet = useMemo(() => {
    const s = new Set<string>();
    for (const [r, c] of highlightedWarning?.cells ?? []) s.add(`${r},${c}`);
    return s;
  }, [highlightedWarning]);

  const selectedMotif = useMemo(
    () => layout.motifs.find((m) => m.id === selectedMotifId) ?? null,
    [layout.motifs, selectedMotifId],
  );

  // Draw crisp high-DPI garment stitch grid
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(boardW * dpr);
    canvas.height = Math.round(boardH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, boardW, boardH);

    // Card background
    ctx.fillStyle = '#fffcf5';
    ctx.fillRect(0, 0, boardW, boardH);

    const ox = GUTTER_LEFT;
    const oy = GUTTER_TOP;
    const gridW = grid.cols * cellW;
    const gridH = grid.rows * cellH;

    // 1. Base stitch cells
    for (let r = 0; r < grid.rows; r++) {
      const y = oy + r * cellH;
      const row = doc.cells[r];
      for (let c = 0; c < grid.cols; c++) {
        const x = ox + c * cellW;
        const idx = row?.[c] ?? -1;
        const colDef = idx >= 0 ? doc.palette[idx] : null;
        ctx.fillStyle = colDef?.hex ?? layout.baseYarnHex;
        ctx.fillRect(x, y, cellW, cellH);

        if (showSymbols && cellW >= 13 && cellH >= 13 && idx > 0 && colDef?.symbol) {
          ctx.fillStyle = contrastText(colDef.hex);
          ctx.font = `700 ${Math.max(8, Math.min(12, Math.floor(Math.min(cellW, cellH) * 0.56)))}px "DM Sans Variable", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(colDef.symbol, x + cellW / 2, y + cellH / 2 + 0.5);
        }
      }
    }

    // 2. Subtle grid lines (major every 10, minor every 5)
    ctx.lineWidth = 1;
    for (let c = 0; c <= grid.cols; c++) {
      const x = Math.round(ox + c * cellW) + 0.5;
      const isMajor = c % 10 === 0;
      const isMinor = c % 5 === 0;
      ctx.strokeStyle = isMajor ? 'rgba(29,43,47,0.28)' : isMinor ? 'rgba(29,43,47,0.14)' : 'rgba(29,43,47,0.06)';
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + gridH);
      ctx.stroke();
    }
    for (let r = 0; r <= grid.rows; r++) {
      const y = Math.round(oy + r * cellH) + 0.5;
      const fromBottom = grid.rows - r;
      const isMajor = fromBottom % 10 === 0;
      const isMinor = fromBottom % 5 === 0;
      ctx.strokeStyle = isMajor ? 'rgba(29,43,47,0.28)' : isMinor ? 'rgba(29,43,47,0.14)' : 'rgba(29,43,47,0.06)';
      ctx.beginPath();
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + gridW, y);
      ctx.stroke();
    }

    // 3. Soft knitting zone guides (rib hem/brim, beanie crown decreases, sweater seams)
    if (showGuides) {
      // Ribbed brim / hem zone
      if (layout.rib.rows > 0) {
        const ribY = oy + Math.max(0, grid.rows - layout.rib.rows) * cellH;
        const ribH = Math.min(grid.rows, layout.rib.rows) * cellH;
        ctx.save();
        ctx.fillStyle = 'rgba(34, 115, 108, 0.08)';
        ctx.fillRect(ox, ribY, gridW, ribH);
        // Vertical rib stripe suggestion
        ctx.strokeStyle = 'rgba(24, 88, 83, 0.24)';
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ox, ribY + 0.5);
        ctx.lineTo(ox + gridW, ribY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#185853';
        ctx.font = '700 9.5px "DM Sans Variable", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        if (ribH >= 14) {
          ctx.fillText(`${layout.rib.type.replace('x', '×')} rib (${layout.rib.rows} rnds)`, ox + 5, ribY + 3);
        }
        ctx.restore();
      }

      // Beanie crown decrease zone
      if (layout.garment === 'beanie' && layout.beanie.showCrownZone && grid.crownRounds > 0) {
        const crownH = grid.crownRounds * cellH;
        ctx.save();
        ctx.fillStyle = 'rgba(224, 96, 60, 0.11)';
        ctx.fillRect(ox, oy, gridW, crownH);
        // Wedge lines
        ctx.strokeStyle = 'rgba(194, 76, 43, 0.28)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        const wedges = Math.max(4, layout.beanie.crownWedges);
        for (let w = 1; w < wedges; w++) {
          const wx = ox + (w / wedges) * gridW;
          ctx.beginPath();
          ctx.moveTo(wx, oy);
          ctx.lineTo(wx, oy + crownH);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(ox, oy + crownH + 0.5);
        ctx.lineTo(ox + gridW, oy + crownH + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#c24c2b';
        ctx.font = '700 9.5px "DM Sans Variable", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        if (crownH >= 14) {
          ctx.fillText(`Crown decreases (${grid.crownRounds} rnds · ${wedges} wedges)`, ox + 5, oy + 3);
        }
        ctx.restore();
      }

      // Sweater neckline & armhole seam guides
      if (layout.garment === 'sweater' && layout.sweater.showSeamGuides && grid.sweaterGuides) {
        const sg = grid.sweaterGuides;
        ctx.save();
        ctx.fillStyle = 'rgba(224, 96, 60, 0.1)';
        ctx.strokeStyle = 'rgba(194, 76, 43, 0.45)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.25;

        // Neckline box
        const nx = ox + sg.neckLeftCol * cellW;
        const nw = Math.max(1, sg.neckRightCol - sg.neckLeftCol + 1) * cellW;
        const nh = sg.neckDepthRows * cellH;
        ctx.fillRect(nx, oy, nw, nh);
        ctx.strokeRect(nx, oy, nw, nh);

        // Left & right armhole shaping boxes
        const aw = sg.armholeInsetCols * cellW;
        const ah = sg.armholeBottomRow * cellH;
        ctx.fillRect(ox, oy, aw, ah);
        ctx.strokeRect(ox, oy, aw, ah);
        ctx.fillRect(ox + gridW - aw, oy, aw, ah);
        ctx.strokeRect(ox + gridW - aw, oy, aw, ah);

        ctx.setLineDash([]);
        ctx.fillStyle = '#c24c2b';
        ctx.font = '700 9.5px "DM Sans Variable", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        if (nh >= 14 && nw >= 44) {
          ctx.fillText('Neckline', nx + nw / 2, oy + 3);
        }
        ctx.restore();
      }
    }

    // 4. Warning highlight overlays (clicked warning row/cells)
    if (highlightRowSet.size > 0) {
      ctx.save();
      for (const r of highlightRowSet) {
        if (r < 0 || r >= grid.rows) continue;
        ctx.fillStyle = 'rgba(245, 201, 91, 0.34)';
        ctx.fillRect(ox, oy + r * cellH, gridW, cellH);
        ctx.strokeStyle = 'rgba(194, 76, 43, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox + 0.5, oy + r * cellH + 0.5, gridW - 1, cellH - 1);
      }
      ctx.restore();
    }
    if (highlightCellSet.size > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(224, 96, 60, 0.35)';
      ctx.strokeStyle = 'rgba(194, 76, 43, 0.9)';
      ctx.lineWidth = 1.25;
      for (const key of highlightCellSet) {
        const [rs, cs] = key.split(',');
        const r = Number(rs);
        const c = Number(cs);
        if (r < 0 || r >= grid.rows || c < 0 || c >= grid.cols) continue;
        ctx.fillRect(ox + c * cellW, oy + r * cellH, cellW, cellH);
        ctx.strokeRect(ox + c * cellW + 0.5, oy + r * cellH + 0.5, cellW - 1, cellH - 1);
      }
      ctx.restore();
    }

    // 5. Horizontal center fold/seam line
    const midCol = Math.floor(grid.cols / 2);
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 115, 108, 0.32)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox + midCol * cellW + 0.5, oy);
    ctx.lineTo(ox + midCol * cellW + 0.5, oy + gridH);
    ctx.stroke();
    ctx.restore();

    // 6. Selected motif outline(s) including wrapped horizontal copies
    if (selectedMotif && selectedMotif.visible) {
      const step = selectedMotif.widthStitches + selectedMotif.gapCols;
      const topY = oy + selectedMotif.row * cellH;
      const hPx = selectedMotif.heightRounds * cellH;

      ctx.save();
      for (let rep = 0; rep < Math.max(1, selectedMotif.repeatX); rep++) {
        const rawCol = selectedMotif.col + rep * step;
        const segments = layout.wrapX
          ? placementColumnSegments(rawCol, selectedMotif.widthStitches, grid.cols)
          : (() => {
              const start = Math.max(0, rawCol);
              const end = Math.min(grid.cols, rawCol + selectedMotif.widthStitches);
              return end > start ? [{ startCol: start, width: end - start }] : [];
            })();

        for (const seg of segments) {
          const sx = ox + seg.startCol * cellW;
          const sw = seg.width * cellW;
          const visTop = Math.max(oy, topY);
          const visBot = Math.min(oy + gridH, topY + hPx);
          if (visBot <= visTop) continue;
          ctx.strokeStyle = rep === 0 ? '#1d2b2f' : 'rgba(29,43,47,0.5)';
          ctx.lineWidth = rep === 0 ? 2 : 1.25;
          ctx.setLineDash(rep === 0 ? [] : [4, 3]);
          ctx.strokeRect(sx + 0.5, visTop + 0.5, sw - 1, visBot - visTop - 1);

          // Corner outline in coral for high contrast on dark yarns
          ctx.strokeStyle = rep === 0 ? '#e0603c' : 'rgba(224,96,60,0.6)';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(sx + 2, visTop + 2, Math.max(0, sw - 4), Math.max(0, visBot - visTop - 4));
        }
      }

      // Draw clipped off-bounds dashed indicator if motif extends outside top/bottom or non-wrap sides
      const rawLeft = ox + selectedMotif.col * cellW;
      const rawW = selectedMotif.widthStitches * cellW;
      if (selectedMotif.row < 0 || selectedMotif.row + selectedMotif.heightRounds > grid.rows || (!layout.wrapX && (selectedMotif.col < 0 || selectedMotif.col + selectedMotif.widthStitches > grid.cols))) {
        ctx.strokeStyle = 'rgba(224,96,60,0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(Math.max(0, rawLeft), Math.max(0, topY), Math.min(boardW, rawLeft + rawW) - Math.max(0, rawLeft), Math.min(boardH, topY + hPx) - Math.max(0, topY));
      }

      // Resize handle on primary motif bottom-right corner
      if (!selectedMotif.locked) {
        const handleCol = layout.wrapX
          ? ((selectedMotif.col + selectedMotif.widthStitches) % grid.cols + grid.cols) % grid.cols || grid.cols
          : selectedMotif.col + selectedMotif.widthStitches;
        const hx = clamp(ox + handleCol * cellW, ox + 8, ox + gridW - 4);
        const hy = clamp(topY + hPx, oy + 8, oy + gridH - 4);
        ctx.setLineDash([]);
        ctx.fillStyle = '#e0603c';
        ctx.strokeStyle = '#fffcf5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Center alignment snap guide (shown only while dragging near center)
    if (snappedCenter) {
      const centerX = ox + (grid.cols * cellW) / 2;
      ctx.save();
      ctx.strokeStyle = 'rgba(24, 128, 118, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(centerX, oy);
      ctx.lineTo(centerX, oy + gridH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#185853';
      ctx.font = '700 9.5px "DM Sans Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('Centered', centerX, oy + 4);
      ctx.restore();
    }

    // 7. Numbered gutters (clear white/cream strip covering edges)
    ctx.fillStyle = '#fffcf5';
    ctx.fillRect(0, 0, ox, boardH);
    ctx.fillRect(0, 0, boardW, oy);
    ctx.strokeStyle = '#e4dac6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox + 0.5, 0);
    ctx.lineTo(ox + 0.5, boardH);
    ctx.moveTo(0, oy + 0.5);
    ctx.lineTo(boardW, oy + 0.5);
    ctx.stroke();

    // Column labels
    ctx.fillStyle = '#5d7075';
    ctx.font = '600 9px "DM Sans Variable", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const colEvery = cellW >= 18 ? 1 : cellW >= 9 ? 5 : 10;
    for (let c = 0; c < grid.cols; c++) {
      const num = c + 1;
      if (num === 1 || num === grid.cols || num % colEvery === 0) {
        ctx.fillText(String(num), ox + c * cellW + cellW / 2, oy / 2);
      }
    }

    // Row labels (bottom-up knitting numbering!)
    ctx.textAlign = 'right';
    const rowEvery = cellH >= 15 ? 1 : cellH >= 8 ? 5 : 10;
    for (let r = 0; r < grid.rows; r++) {
      const rndNum = grid.rows - r;
      if (rndNum === 1 || rndNum === grid.rows || rndNum % rowEvery === 0) {
        ctx.fillStyle = highlightRowSet.has(r) ? '#c24c2b' : '#5d7075';
        ctx.fillText(String(rndNum), ox - 5, oy + r * cellH + cellH / 2);
      }
    }
  }, [
    boardW,
    boardH,
    cellW,
    cellH,
    doc,
    grid,
    layout,
    selectedMotif,
    showGuides,
    showSymbols,
    highlightRowSet,
    highlightCellSet,
    snappedCenter,
  ]);

  const pointToCell = useCallback(
    (clientX: number, clientY: number): { row: number; col: number; x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const col = Math.floor((x - GUTTER_LEFT) / cellW);
      const row = Math.floor((y - GUTTER_TOP) / cellH);
      return { row, col, x, y };
    },
    [cellW, cellH],
  );

  const isOverResizeHandle = useCallback(
    (x: number, y: number): boolean => {
      if (!selectedMotif || !selectedMotif.visible || selectedMotif.locked) return false;
      const handleCol = layout.wrapX
        ? ((selectedMotif.col + selectedMotif.widthStitches) % grid.cols + grid.cols) % grid.cols || grid.cols
        : selectedMotif.col + selectedMotif.widthStitches;
      const hx = clamp(GUTTER_LEFT + handleCol * cellW, GUTTER_LEFT + 8, GUTTER_LEFT + grid.cols * cellW - 4);
      const hy = clamp(GUTTER_TOP + (selectedMotif.row + selectedMotif.heightRounds) * cellH, GUTTER_TOP + 8, GUTTER_TOP + grid.rows * cellH - 4);
      return Math.hypot(x - hx, y - hy) <= 12;
    },
    [selectedMotif, layout.wrapX, grid.cols, grid.rows, cellW, cellH],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = pointToCell(e.clientX, e.clientY);
    if (!pt) return;
    onClearHighlight?.();

    // Check resize handle on selected motif first
    if (selectedMotif && isOverResizeHandle(pt.x, pt.y)) {
      const src = sourcesById[selectedMotif.sourceChartId] ?? (selectedMotif.sourceChartId === primaryDoc.id ? primaryDoc : null);
      const srcAspect = src ? src.width / Math.max(1, src.height) : selectedMotif.widthStitches / Math.max(1, selectedMotif.heightRounds);
      e.currentTarget.setPointerCapture(e.pointerId);
      onBeginDrag?.();
      dragRef.current = {
        mode: 'resize',
        motifId: selectedMotif.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origCol: selectedMotif.col,
        origRow: selectedMotif.row,
        origW: selectedMotif.widthStitches,
        origH: selectedMotif.heightRounds,
        srcAspect,
        lockAspect: selectedMotif.lockAspect,
        moved: false,
      };
      return;
    }

    if (pt.row < 0 || pt.row >= grid.rows || pt.col < 0 || pt.col >= grid.cols) return;

    // Hit-test topmost motif owning this cell, or fallback to bounding box check
    let hitId = owner[pt.row]?.[pt.col] ?? null;
    if (!hitId) {
      for (let i = layout.motifs.length - 1; i >= 0; i--) {
        const m = layout.motifs[i]!;
        if (!m.visible) continue;
        if (pt.row < m.row || pt.row >= m.row + m.heightRounds) continue;
        const step = m.widthStitches + m.gapCols;
        for (let rep = 0; rep < Math.max(1, m.repeatX); rep++) {
          const segs = layout.wrapX
            ? placementColumnSegments(m.col + rep * step, m.widthStitches, grid.cols)
            : [{ startCol: m.col + rep * step, width: m.widthStitches }];
          if (segs.some((seg) => pt.col >= seg.startCol && pt.col < seg.startCol + seg.width)) {
            hitId = m.id;
            break;
          }
        }
        if (hitId) break;
      }
    }

    onSelectMotif(hitId);
    if (!hitId) return;
    const hitMotif = layout.motifs.find((m) => m.id === hitId);
    if (!hitMotif || hitMotif.locked) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    onBeginDrag?.();
    dragRef.current = {
      mode: 'move',
      motifId: hitMotif.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origCol: hitMotif.col,
      origRow: hitMotif.row,
      origW: hitMotif.widthStitches,
      origH: hitMotif.heightRounds,
      srcAspect: 1,
      lockAspect: hitMotif.lockAspect,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = pointToCell(e.clientX, e.clientY);
    if (pt && pt.row >= 0 && pt.row < grid.rows && pt.col >= 0 && pt.col < grid.cols) {
      const mId = owner[pt.row]?.[pt.col];
      const motifLabel = mId ? layout.motifs.find((m) => m.id === mId)?.label : undefined;
      setHoverInfo({ row: grid.rows - pt.row, col: pt.col + 1, motifLabel });
    } else {
      setHoverInfo(null);
    }

    const drag = dragRef.current;
    if (!drag) return;
    const dxCols = Math.round((e.clientX - drag.startClientX) / cellW);
    const dyRows = Math.round((e.clientY - drag.startClientY) / cellH);
    if (dxCols === 0 && dyRows === 0 && !drag.moved) return;
    drag.moved = true;

    if (drag.mode === 'move') {
      let nextCol = drag.origCol + dxCols;
      // Snap gently to garment horizontal center when within ±1 stitch
      const movingMotif = layout.motifs.find((m) => m.id === drag.motifId);
      const span = movingMotif
        ? movingMotif.repeatX * movingMotif.widthStitches + Math.max(0, movingMotif.repeatX - 1) * movingMotif.gapCols
        : drag.origW;
      const centeredCol = Math.round((grid.cols - span) / 2);
      if (Math.abs(nextCol - centeredCol) <= 1) {
        nextCol = centeredCol;
        setSnappedCenter(true);
      } else {
        setSnappedCenter(false);
      }
      if (layout.wrapX) {
        nextCol = ((nextCol % grid.cols) + grid.cols) % grid.cols;
      }
      const nextRow = drag.origRow + dyRows;
      onUpdateMotif(drag.motifId, { col: nextCol, row: nextRow, presetZone: 'custom' }, false);
    } else {
      setSnappedCenter(false);
      const nextW = clamp(drag.origW + dxCols, 2, Math.max(grid.cols, 200));
      const nextH = drag.lockAspect
        ? clamp(motifHeightForWidth(nextW, drag.srcAspect, grid.cellAspect), 2, Math.max(grid.rows, 200))
        : clamp(drag.origH + dyRows, 2, Math.max(grid.rows, 200));
      onUpdateMotif(drag.motifId, { widthStitches: nextW, heightRounds: nextH, presetZone: 'custom' }, false);
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    setSnappedCenter(false);
    if (!drag) return;
    dragRef.current = null;
    if (drag.moved) {
      onUpdateMotif(drag.motifId, {}, true);
    }
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Compact floating canvas toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-cream/90 px-3 py-2 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-ink-soft tabular-nums">
          <span className="font-semibold text-ink">
            {grid.cols} st × {grid.rows} {layout.garment === 'beanie' ? 'rnds' : 'rows'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {grid.actualWidthCm} × {grid.actualHeightCm} cm
          </span>
          <span aria-hidden="true">·</span>
          <span>Ratio {grid.cellAspect.toFixed(2)}:1</span>
          {hoverInfo && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-ink">
                {layout.garment === 'beanie' ? 'Rnd' : 'Row'} {hoverInfo.row}, St {hoverInfo.col}
                {hoverInfo.motifLabel ? ` (${hoverInfo.motifLabel})` : ''}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowGuides((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition whitespace-nowrap',
              showGuides ? 'border-teal bg-teal-soft text-teal-dark' : 'border-line bg-white text-ink-soft hover:text-ink',
            )}
            aria-pressed={showGuides}
          >
            <Grid3x3 className="h-3.5 w-3.5" /> Guides
          </button>
          <button
            type="button"
            onClick={() => setShowSymbols((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition whitespace-nowrap',
              showSymbols ? 'border-ink bg-ink text-cream' : 'border-line bg-white text-ink-soft hover:text-ink',
            )}
            aria-pressed={showSymbols}
            title="Show chart symbols when zoomed in"
          >
            {showSymbols ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            Symbols
          </button>
          <div className="toolbar-group">
            <button
              type="button"
              onClick={() => setCellW((w) => Math.max(MIN_CELL_W, w - 2))}
              disabled={cellW <= MIN_CELL_W}
              className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
              aria-label="Zoom out grid"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCellW(computeFit())}
              className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-ink tabular-nums hover:bg-white"
              title="Fit garment grid to canvas"
            >
              <Maximize2 className="h-3 w-3 text-ink-soft" />
              {cellW}px
            </button>
            <button
              type="button"
              onClick={() => setCellW((w) => Math.min(MAX_CELL_W, w + 2))}
              disabled={cellW >= MAX_CELL_W}
              className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
              aria-label="Zoom in grid"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable grid viewport */}
      <div ref={viewportRef} className="editor-bg thin-scroll relative flex min-h-0 flex-1 overflow-auto p-5 sm:p-8">
        <div className="m-auto flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-soft">
            <span className="inline-flex items-center gap-1 font-medium">
              <Move className="h-3.5 w-3.5 text-coral" />
              Drag any motif to move · Drag orange corner dot to resize
            </span>
            {layout.wrapX && (
              <>
                <span aria-hidden="true">·</span>
                <span>Seamless horizontal tube wrap active</span>
              </>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-line-strong bg-cream shadow-pop">
            <canvas
              ref={canvasRef}
              style={{ width: boardW, height: boardH }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => setHoverInfo(null)}
              className={cn(
                'block touch-none select-none',
                selectedMotif && !selectedMotif.locked ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
