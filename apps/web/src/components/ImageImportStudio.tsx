import { useState, type ReactNode } from 'react';
import { Image as ImageIcon, Loader2, Upload } from 'lucide-react';
import type { CraftId, GaugeSpec, PaletteColor } from '@stitchgrid/core';

export interface ImportedImagePayload {
  width: number;
  height: number;
  palette: PaletteColor[];
  cells: number[][];
  gauge?: GaugeSpec | null;
}

interface PreviewResult extends ImportedImagePayload {
  previewPng?: string;
}

export function ImageImportStudio({
  craft,
  header,
  submitLabel = 'Create chart',
  pending = false,
  error = null,
  onSubmit,
  initialGauge = null,
}: {
  craft: CraftId;
  palette?: PaletteColor[];
  initialGauge?: GaugeSpec | null;
  header?: ReactNode;
  submitLabel?: string;
  pending?: boolean;
  error?: string | null;
  onSubmit: (payload: ImportedImagePayload) => void | Promise<void>;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [width, setWidth] = useState(32);
  const [maxColors, setMaxColors] = useState(12);
  const [background, setBackground] = useState<'auto' | 'none'>('auto');
  const [analyzing, setAnalyzing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);

  const runAnalyze = async (imgUrl: string, w: number, colors: number, bg: 'auto' | 'none') => {
    setAnalyzing(true);
    setLocalError(null);
    try {
      const res = await fetch('/api/import/image', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          craft,
          image: imgUrl,
          width: w,
          maxColors: colors,
          background: bg,
          includePreview: true,
        }),
      });
      const json = (await res.json()) as PreviewResult & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Import failed (${res.status})`);
      setPreview(json);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not analyze image.');
      setPreview(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      setDataUrl(result);
      void runAnalyze(result, width, maxColors, background);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="grid lg:grid-cols-[1.05fr_1fr]">
      <div className="border-b border-line p-5 sm:p-7 lg:border-r lg:border-b-0">
        {header}
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-paper/50 p-6 text-center transition hover:border-coral hover:bg-white/70">
          <Upload className="h-6 w-6 text-coral" />
          <span className="text-sm font-semibold text-ink">{fileName ?? 'Upload PNG, JPG, or WebP'}</span>
          <span className="text-[11px] text-ink-soft">Click to choose an image to convert into a stitch grid.</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
        </label>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          <label className="text-[11px] font-semibold text-ink-soft">
            Grid width
            <input
              type="number"
              min={4}
              max={200}
              className="input mt-1 px-2.5 py-1.5 text-xs"
              value={width}
              onChange={(e) => setWidth(Math.max(4, Math.min(200, Number(e.target.value) || 32)))}
            />
          </label>
          <label className="text-[11px] font-semibold text-ink-soft">
            Max colors
            <input
              type="number"
              min={2}
              max={32}
              className="input mt-1 px-2.5 py-1.5 text-xs"
              value={maxColors}
              onChange={(e) => setMaxColors(Math.max(2, Math.min(32, Number(e.target.value) || 12)))}
            />
          </label>
          <label className="text-[11px] font-semibold text-ink-soft">
            Background
            <select className="input mt-1 px-2 py-1.5 text-xs" value={background} onChange={(e) => setBackground(e.target.value as 'auto' | 'none')}>
              <option value="auto">Auto remove</option>
              <option value="none">Keep all</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          disabled={!dataUrl || analyzing}
          onClick={() => dataUrl && void runAnalyze(dataUrl, width, maxColors, background)}
          className="btn btn-outline mt-3 w-full py-2 text-xs"
        >
          {analyzing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Re-analyze preview
        </button>

        {(localError || error) && (
          <p className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{localError || error}</p>
        )}
      </div>

      <div className="flex flex-col p-5 sm:p-7">
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-paper/40 p-5">
          {analyzing ? (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-ink-soft">
              <Loader2 className="h-4 w-4 animate-spin" /> Extracting grid &amp; palette…
            </div>
          ) : preview?.previewPng ? (
            <>
              <img src={preview.previewPng} alt="Converted grid preview" className="max-h-64 max-w-full rounded-lg border border-line bg-white shadow-soft" />
              <div className="text-xs font-medium text-ink-soft">
                {preview.width} × {preview.height} grid · {preview.palette.length} colors
              </div>
              <div className="flex flex-wrap justify-center gap-1">
                {preview.palette.map((c) => (
                  <span key={c.id} className="h-4 w-4 rounded border border-black/15" style={{ background: c.hex }} title={`${c.name} ${c.hex}`} />
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center text-xs text-ink-soft">
              <ImageIcon className="h-10 w-10 text-ink-soft/40" />
              Upload an image to preview the stitch grid before saving.
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={!preview || pending || analyzing}
          onClick={() =>
            preview &&
            void onSubmit({
              width: preview.width,
              height: preview.height,
              palette: preview.palette,
              cells: preview.cells,
              gauge: initialGauge,
            })
          }
          className="btn btn-primary mt-4 w-full py-3 text-[15px]"
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitLabel}
        </button>
      </div>
    </div>
  );
}
