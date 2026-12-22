import { useEffect, useState } from 'react';
import { finishedSizeForGrid, type GaugeSpec } from '@stitchgrid/core';
import { formatFinishedSize } from '@/lib/gauge';

export function GaugeSettingCard({
  value,
  cols,
  rows,
  title = 'Swatch & finished size',
  description = 'Convert grid stitches into physical dimensions.',
  embedded = false,
  onSave,
}: {
  value: GaugeSpec | null;
  cols: number;
  rows: number;
  title?: string;
  description?: string;
  embedded?: boolean;
  onSave: (gauge: GaugeSpec | null) => void;
}) {
  const [swW, setSwW] = useState(String(value?.swatchWidthCm ?? 10));
  const [swH, setSwH] = useState(String(value?.swatchHeightCm ?? 10));
  const [sts, setSts] = useState(String(value?.stitches ?? 20));
  const [rws, setRws] = useState(String(value?.rows ?? 26));
  const [yarn, setYarn] = useState(value?.yarn ?? '');

  useEffect(() => {
    if (value) {
      setSwW(String(value.swatchWidthCm));
      setSwH(String(value.swatchHeightCm));
      setSts(String(value.stitches));
      setRws(String(value.rows));
      setYarn(value.yarn ?? '');
    }
  }, [value]);

  const parsed: GaugeSpec | null = (() => {
    const a = Number(swW);
    const b = Number(swH);
    const c = Number(sts);
    const d = Number(rws);
    if (![a, b, c, d].every((n) => Number.isFinite(n) && n > 0)) return null;
    return { swatchWidthCm: a, swatchHeightCm: b, stitches: c, rows: d, ...(yarn.trim() ? { yarn: yarn.trim() } : {}) };
  })();
  const size = parsed ? finishedSizeForGrid(cols, rows, parsed) : null;

  return (
    <div className={embedded ? 'space-y-3 p-3' : 'card space-y-3 p-4'}>
      {title && <div className="text-xs font-semibold text-ink">{title}</div>}
      {description && <p className="text-[11px] text-ink-soft">{description}</p>}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-ink-soft">
          Swatch W (cm)
          <input className="input mt-1 px-2.5 py-1.5 text-xs" type="number" min="0.1" step="0.5" value={swW} onChange={(e) => setSwW(e.target.value)} />
        </label>
        <label className="text-[11px] text-ink-soft">
          Swatch H (cm)
          <input className="input mt-1 px-2.5 py-1.5 text-xs" type="number" min="0.1" step="0.5" value={swH} onChange={(e) => setSwH(e.target.value)} />
        </label>
        <label className="text-[11px] text-ink-soft">
          Stitches
          <input className="input mt-1 px-2.5 py-1.5 text-xs" type="number" min="1" step="0.5" value={sts} onChange={(e) => setSts(e.target.value)} />
        </label>
        <label className="text-[11px] text-ink-soft">
          Rows
          <input className="input mt-1 px-2.5 py-1.5 text-xs" type="number" min="1" step="0.5" value={rws} onChange={(e) => setRws(e.target.value)} />
        </label>
      </div>
      <label className="block text-[11px] text-ink-soft">
        Yarn note
        <input className="input mt-1 px-2.5 py-1.5 text-xs" placeholder="e.g. Merino 4-ply" value={yarn} onChange={(e) => setYarn(e.target.value)} />
      </label>
      {size && <div className="rounded-lg bg-teal-soft px-2.5 py-1.5 text-[11px] font-semibold text-teal-dark">Finished size: {formatFinishedSize(size)}</div>}
      <div className="flex gap-2">
        <button type="button" disabled={!parsed} onClick={() => parsed && onSave(parsed)} className="btn btn-primary flex-1 py-1.5 text-xs">
          Save gauge
        </button>
        {value && (
          <button type="button" onClick={() => onSave(null)} className="btn btn-outline py-1.5 text-xs">
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
