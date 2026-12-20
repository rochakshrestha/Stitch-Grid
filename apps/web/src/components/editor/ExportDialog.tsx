import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Braces,
  Download,
  Frame,
  Image as ImageIcon,
  Scissors,
  X,
} from 'lucide-react';
import { CRAFTS, finishedSizeForGrid, pageLabelOf, planPages, type ChartRecord } from '@stitchgrid/core';
import { formatFinishedSize } from '@/lib/gauge';
import { renderUrl } from '@/lib/api';
import { cn } from '@/lib/utils';

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  doc: ChartRecord;
}

type ExportFormat = 'png' | 'svg';

interface ExportSettings {
  format: ExportFormat;
  cellSize: number;
  grid: boolean;
  symbols: boolean;
  numbers: boolean;
  legend: boolean;
  title: boolean;
  borderOpacity: number;
  borderWidth: number;
  gridOpacity: number;
  split: boolean;
  pageCols: number;
  pageRows: number;
}

function defaultSettings(doc: ChartRecord): ExportSettings {
  return {
    format: 'png',
    cellSize: 32,
    grid: true,
    symbols: CRAFTS[doc.craft].showSymbols,
    numbers: true,
    legend: true,
    title: true,
    borderOpacity: 0.55,
    borderWidth: 1.5,
    gridOpacity: 1,
    split: false,
    pageCols: Math.max(1, Math.ceil(doc.width / 2)),
    pageRows: Math.max(1, Math.ceil(doc.height / 2)),
  };
}

function CheckOption({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className={cn(
        'flex items-center justify-between gap-2 rounded-xl border border-line bg-white/60 px-3 py-2 text-[12px] font-medium transition',
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer hover:border-ink/30 hover:bg-paper',
      )}
    >
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#0f766e]"
      />
    </label>
  );
}

function SliderRow({
  label,
  value,
  display,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className={cn('block', disabled && 'opacity-45')}>
      <span className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-ink">
        <span>{label}</span>
        <span className="font-mono text-[11px] font-medium text-ink-soft">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-[#0f766e] disabled:cursor-not-allowed"
      />
    </label>
  );
}

export function ExportDialog({ open, onClose, doc }: ExportDialogProps) {
  const [settings, setSettings] = useState<ExportSettings>(() => defaultSettings(doc));
  const [previewPage, setPreviewPage] = useState(1);

  useEffect(() => {
    if (!open) return;
    setSettings(defaultSettings(doc));
    setPreviewPage(1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // Reset when the dialog opens for a chart; parent re-renders or edits while open should not wipe settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc.id]);

  const layout = useMemo(() => {
    if (!settings.split) return planPages(doc.width, doc.height);
    return planPages(doc.width, doc.height, settings.pageCols || 1, settings.pageRows || 1);
  }, [doc.width, doc.height, settings.split, settings.pageCols, settings.pageRows]);

  if (!open) return null;

  const totalPages = settings.split ? layout.totalPages : 1;
  const activePage = Math.min(Math.max(1, previewPage), totalPages);
  const activePlan = layout.pages[activePage - 1]!;
  const splitActive = settings.split && totalPages > 1;
  const clampedCols = layout.colsPerPage;
  const clampedRows = layout.rowsPerPage;

  const update = (patch: Partial<ExportSettings>) => setSettings((prev) => ({ ...prev, ...patch }));

  const baseOpts = {
    format: settings.format,
    cellSize: settings.cellSize,
    grid: settings.grid,
    symbols: settings.symbols,
    numbers: settings.numbers,
    legend: settings.legend,
    title: settings.title,
    borderOpacity: settings.borderOpacity,
    borderWidth: settings.borderWidth,
    gridOpacity: settings.gridOpacity,
  };

  const previewUrl = renderUrl(doc.id, {
    ...baseOpts,
    ...(settings.split
      ? { pageCols: clampedCols, pageRows: clampedRows, page: activePage }
      : {}),
  });

  const downloadUrl = renderUrl(doc.id, {
    ...baseOpts,
    download: true,
    ...(settings.split
      ? splitActive
        ? { pageCols: clampedCols, pageRows: clampedRows }
        : { pageCols: clampedCols, pageRows: clampedRows, page: 1 }
      : {}),
  });

  const downloadLabel =
    settings.format === 'svg'
      ? splitActive
        ? `Download ${totalPages} SVG pages (.zip)`
        : 'Download SVG'
      : splitActive
        ? `Download ${totalPages} PNG pages (.zip)`
        : 'Download PNG';

  async function copyPreview() {
    try {
      await navigator.clipboard.writeText(previewUrl);
    } catch {
      /* ignore */
    }
  }

  function setPageCols(value: number) {
    update({ pageCols: Math.max(0, Math.min(doc.width, Math.floor(value))) });
  }

  function setPageRows(value: number) {
    update({ pageRows: Math.max(0, Math.min(doc.height, Math.floor(value))) });
  }

  function presetPages(cols: number, rows: number) {
    update({
      pageCols: Math.max(1, Math.ceil(doc.width / cols)),
      pageRows: Math.max(1, Math.ceil(doc.height / rows)),
      split: true,
    });
    setPreviewPage(1);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div
        className="animate-pop relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop"
        role="dialog"
        aria-label="Customize chart export"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <Frame className="h-3.5 w-3.5" /> Export studio
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Customize &amp; split export</h2>
            <p className="text-xs text-ink-soft">
              {doc.title} · <span className="font-semibold text-ink">{doc.width} × {doc.height}</span> cells
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close export settings">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] md:overflow-hidden">
          {/* Controls */}
          <div className="thin-scroll space-y-5 overflow-y-auto border-b border-line px-5 py-5 md:border-r md:border-b-0">
            {/* Format */}
            <section>
              <h3 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">File</h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-line bg-white/60 p-1">
                  {(['png', 'svg'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => update({ format: f })}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                        settings.format === f ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
                      )}
                    >
                      {f === 'png' ? <ImageIcon className="h-3.5 w-3.5" /> : <Braces className="h-3.5 w-3.5" />}
                      {f.toUpperCase()}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-[12px] font-medium text-ink-soft">
                  Cell size
                  <select
                    className="input w-24 px-2 py-1.5 text-[12.5px] font-semibold"
                    value={settings.cellSize}
                    onChange={(e) => update({ cellSize: Number(e.target.value) })}
                    aria-label="Cell size in pixels"
                  >
                    {[12, 16, 24, 28, 32, 40, 48, 64, 80].map((size) => (
                      <option key={size} value={size}>
                        {size} px
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            <div className="h-px bg-line" />

            {/* Elements */}
            <section>
              <h3 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Chart elements</h3>
              <div className="grid grid-cols-2 gap-2">
                <CheckOption label="Grid lines" checked={settings.grid} onChange={(v) => update({ grid: v })} />
                <CheckOption label="Row & column numbers" checked={settings.numbers} onChange={(v) => update({ numbers: v })} />
                <CheckOption label="Color symbols" checked={settings.symbols} onChange={(v) => update({ symbols: v })} />
                <CheckOption label="Color legend" checked={settings.legend} onChange={(v) => update({ legend: v })} />
                <CheckOption label="Chart title" checked={settings.title} onChange={(v) => update({ title: v })} />
              </div>
            </section>

            <div className="h-px bg-line" />

            {/* Grid & border */}
            <section>
              <h3 className="mb-3 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Grid &amp; border</h3>
              <div className="space-y-4 rounded-2xl border border-line bg-white/50 p-3.5">
                <SliderRow
                  label="Outer border darkness"
                  value={Math.round(settings.borderOpacity * 100)}
                  display={`${Math.round(settings.borderOpacity * 100)}%`}
                  min={0}
                  max={100}
                  step={5}
                  onChange={(v) => update({ borderOpacity: v / 100 })}
                />
                <SliderRow
                  label="Outer border thickness"
                  value={settings.borderWidth}
                  display={settings.borderWidth === 0 ? 'None' : `${settings.borderWidth.toFixed(1)} px`}
                  min={0}
                  max={6}
                  step={0.5}
                  onChange={(v) => update({ borderWidth: v })}
                />
                <SliderRow
                  label="Grid line darkness"
                  value={Math.round(settings.gridOpacity * 100)}
                  display={settings.gridOpacity === 0 ? 'Off' : `${Math.round(settings.gridOpacity * 100)}%`}
                  min={0}
                  max={200}
                  step={10}
                  disabled={!settings.grid}
                  onChange={(v) => update({ gridOpacity: v / 100 })}
                />
              </div>
            </section>

            <div className="h-px bg-line" />

            {/* Split */}
            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Print pages</h3>
                <span className="pill bg-teal-soft text-teal-dark">
                  <Scissors className="h-3 w-3" /> Split
                </span>
              </div>
              <CheckOption
                label="Split chart across multiple pages"
                checked={settings.split}
                onChange={(v) => {
                  update({ split: v });
                  setPreviewPage(1);
                }}
              />
              {settings.split && (
                <div className="mt-3 space-y-3 rounded-2xl border border-line bg-white/50 p-3.5">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="w-28">
                      <label htmlFor="export-page-cols" className="label">Columns / page</label>
                      <input
                        id="export-page-cols"
                        className="input px-3 py-2 text-[13px] font-semibold"
                        inputMode="numeric"
                        value={settings.pageCols > 0 ? String(settings.pageCols) : ''}
                        placeholder={String(doc.width)}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, '');
                          setPageCols(raw === '' ? 0 : Number.parseInt(raw, 10));
                        }}
                        onBlur={() => {
                          if (settings.pageCols < 1) setPageCols(1);
                        }}
                      />
                    </div>
                    <span className="pb-2.5 text-ink-soft">×</span>
                    <div className="w-28">
                      <label htmlFor="export-page-rows" className="label">Rows / page</label>
                      <input
                        id="export-page-rows"
                        className="input px-3 py-2 text-[13px] font-semibold"
                        inputMode="numeric"
                        value={settings.pageRows > 0 ? String(settings.pageRows) : ''}
                        placeholder={String(doc.height)}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, '');
                          setPageRows(raw === '' ? 0 : Number.parseInt(raw, 10));
                        }}
                        onBlur={() => {
                          if (settings.pageRows < 1) setPageRows(1);
                        }}
                      />
                    </div>
                    <div className="ml-auto flex gap-1.5">
                      <button type="button" onClick={() => presetPages(2, 2)} className="btn btn-outline px-2.5 py-1.5 text-[11px]">
                        2 × 2
                      </button>
                      <button type="button" onClick={() => presetPages(3, 3)} className="btn btn-outline px-2.5 py-1.5 text-[11px]">
                        3 × 3
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl bg-paper/80 px-3 py-2 text-[11.5px] leading-relaxed text-ink-soft">
                    {totalPages > 1 ? (
                      <>
                        <span className="font-semibold text-ink">{layout.colPages} × {layout.rowPages} = {totalPages} pages.</span>{' '}
                        Page {activePlan.page}: {pageLabelOf(activePlan).replace(/^Page \d+ of \d+ · /, '')}. Each page keeps full chart
                        coordinates, so rows and columns match across sheets. Download gives you a ZIP of all pages.
                      </>
                    ) : (
                      <>This size fits on a single page. Reduce columns or rows per page to split the chart.</>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Preview */}
          <div className="flex min-h-[360px] flex-col bg-paper/35">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <div className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Live preview</div>
              {splitActive ? (
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-soft">
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    disabled={activePage <= 1}
                    className="icon-btn h-7 w-7 disabled:cursor-not-allowed disabled:opacity-35"
                    aria-label="Previous page"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <span>
                    Page <span className="font-semibold text-ink">{activePage}</span> of {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                    disabled={activePage >= totalPages}
                    className="icon-btn h-7 w-7 disabled:cursor-not-allowed disabled:opacity-35"
                    aria-label="Next page"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <span className="text-[11.5px] text-ink-soft">Single page</span>
              )}
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto p-4">
              <img
                key={previewUrl}
                src={previewUrl}
                alt={`Export preview of ${doc.title}`}
                className="max-h-[56vh] w-auto max-w-full rounded-lg border border-line bg-white object-contain shadow-pop"
              />
            </div>
            <div className="border-t border-line px-4 py-2 text-[10.5px] text-ink-soft">
              Preview URL: <button type="button" onClick={copyPreview} className="font-mono underline decoration-dotted hover:text-ink cursor-pointer">{previewUrl}</button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/50 px-5 py-3">
          <span className="text-[11px] text-ink-soft">
            {splitActive
              ? `ZIP contains ${totalPages} ${settings.format.toUpperCase()} files with page numbers and row/column ranges.`
              : `Exports as ${settings.format.toUpperCase()} at ${settings.cellSize}px per cell.`}
            {doc.gauge && (() => {
              const size = finishedSizeForGrid(doc.width, doc.height, doc.gauge);
              return size ? ` · Finished size ${formatFinishedSize(size)}` : '';
            })()}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-outline px-3.5 py-2 text-xs">
              Cancel
            </button>
            <a href={downloadUrl} onClick={onClose} className="btn btn-primary px-4 py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> {downloadLabel}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
