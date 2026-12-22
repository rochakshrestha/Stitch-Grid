import { useState } from 'react';
import { Download, X } from 'lucide-react';
import type { ChartRecord } from '@stitchgrid/core';
import { offlineChartUrl, renderUrl } from '@/lib/api';
import type { RectSelection } from '@/lib/selection';

export function ExportDialog({
  open,
  onClose,
  doc,
  selection,
}: {
  open: boolean;
  onClose: () => void;
  doc: ChartRecord;
  selection: RectSelection | null;
}) {
  const [format, setFormat] = useState<'png' | 'svg' | 'pdf' | 'xlsx' | 'docx'>('png');
  const [cellSize, setCellSize] = useState(28);
  const [showGrid, setShowGrid] = useState(true);
  const [showNumbers, setShowNumbers] = useState(true);
  const [showSymbols, setShowSymbols] = useState(doc.craft === 'cross-stitch' || doc.craft === 'diamond-painting');
  const [showLegend, setShowLegend] = useState(true);
  const [showTitle, setShowTitle] = useState(true);
  const [useSelection, setUseSelection] = useState(false);

  if (!open) return null;

  const href = renderUrl(doc.id, {
    format,
    cellSize,
    grid: showGrid,
    numbers: showNumbers,
    symbols: showSymbols,
    legend: showLegend,
    title: showTitle,
    download: true,
    ...(useSelection && selection
      ? { row1: selection.row1, row2: selection.row2, col1: selection.col1, col2: selection.col2 }
      : {}),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="card w-full max-w-md space-y-4 p-5 shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Export chart</h2>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="font-semibold text-ink-soft">
            Format
            <select className="input mt-1" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
              <option value="png">PNG image</option>
              <option value="svg">SVG vector</option>
              <option value="pdf">PDF printable</option>
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="docx">Word (.docx)</option>
            </select>
          </label>
          <label className="font-semibold text-ink-soft">
            Cell size (px)
            <input
              type="number"
              min={8}
              max={80}
              className="input mt-1"
              value={cellSize}
              onChange={(e) => setCellSize(Math.max(8, Math.min(80, Math.round(Number(e.target.value) || 28))))}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Grid lines
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} /> Numbers
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showSymbols} onChange={(e) => setShowSymbols(e.target.checked)} /> Symbols
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showLegend} onChange={(e) => setShowLegend(e.target.checked)} /> Legend
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showTitle} onChange={(e) => setShowTitle(e.target.checked)} /> Title
          </label>
          {selection && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={useSelection} onChange={(e) => setUseSelection(e.target.checked)} /> Selection only
            </label>
          )}
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <a href={href} download className="btn btn-primary w-full py-2.5 text-sm">
            <Download className="h-4 w-4" /> Download {format.toUpperCase()}
          </a>
          <a href={offlineChartUrl(doc.id)} download className="btn btn-outline w-full py-2 text-xs">
            Download offline HTML chart
          </a>
        </div>
      </div>
    </div>
  );
}
