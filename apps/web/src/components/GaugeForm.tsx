import { useEffect, useState } from 'react';
import { Check, Loader2, Ruler } from 'lucide-react';
import { finishedSizeForGrid, gaugeMetrics, type FinishedSize, type GaugeSpec } from '@stitchgrid/core';
import {
  formatCm,
  formatFinishedSize,
  gaugeDraftError,
  gaugeDraftFromGauge,
  parseGaugeDraft,
  type GaugeDraft,
} from '@/lib/gauge';
import { cn } from '@/lib/utils';

interface GaugeFieldProps {
  label: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  suffix?: string;
  step?: string;
  placeholder?: string;
  min?: number;
}

function GaugeField({ label, ariaLabel, value, onChange, suffix, step = '1', placeholder, min = 0.1 }: GaugeFieldProps) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block truncate text-[10px] font-semibold tracking-wide text-ink-soft uppercase">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          inputMode="decimal"
          aria-label={ariaLabel}
          value={value}
          min={min}
          step={step}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            'input min-w-0 appearance-none px-2.5 py-1.5 text-[12.5px] font-semibold tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
            suffix ? (suffix.length <= 2 ? 'pr-7' : 'pr-9') : 'pr-2.5',
          )}
        />
        {suffix && <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-ink-soft">{suffix}</span>}
      </span>
    </label>
  );
}

export interface GaugePreviewItem {
  label: string;
  cols: number;
  rows: number;
}

export interface GaugeFormProps {
  draft: GaugeDraft;
  onChange: (next: GaugeDraft) => void;
  cols?: number;
  rows?: number;
  previews?: GaugePreviewItem[];
  title?: string;
  description?: string;
  className?: string;
}

/**
 * Swatch / gauge editor shared by the single image import, multi-part import, chart editor
 * and project workspace. Shows the finished width × length in cm for the current grid.
 */
export function GaugeForm({
  draft,
  onChange,
  cols,
  rows,
  previews,
  title = 'Yarn swatch & finished size',
  description = 'Measure a 10 × 10 cm swatch (or any size) and count its stitches and rows. StitchGrid converts the design grid into finished centimetres.',
  className,
}: GaugeFormProps) {
  // Pass title="" and description="" to hide the heading (e.g. inside an accordion).
  const gauge = parseGaugeDraft(draft);
  const error = gaugeDraftError(draft);
  const metrics = gauge ? gaugeMetrics(gauge) : null;
  const sizeCols = cols ?? previews?.[0]?.cols;
  const sizeRows = rows ?? previews?.[0]?.rows;
  const primarySize: FinishedSize | null =
    gauge && sizeCols && sizeRows ? finishedSizeForGrid(sizeCols, sizeRows, gauge) : null;
  const previewItems = previews?.map((item) => ({
    ...item,
    finishedSize: gauge ? finishedSizeForGrid(item.cols, item.rows, gauge) : null,
  }));

  const patch = (partial: Partial<GaugeDraft>) => onChange({ ...draft, ...partial });

  const hasHeading = Boolean(title || description);

  return (
    <div className={cn('rounded-2xl border border-line bg-paper/50 p-3.5', className)}>
      <div className={cn('flex flex-wrap items-start gap-2', hasHeading ? 'justify-between' : 'justify-end')}>
        {hasHeading && (
          <div>
            <div className="label mb-0 flex items-center gap-1.5">
              <Ruler className="h-3.5 w-3.5 text-teal" />
              {title}
            </div>
            {description && <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-ink-soft">{description}</p>}
          </div>
        )}
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border border-line bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-ink transition hover:border-line-strong">
          <input
            type="checkbox"
            aria-label="Use a yarn swatch / gauge"
            checked={draft.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
            className="accent-[#0f766e]"
          />
          Use swatch
        </label>
      </div>

      {!draft.enabled ? (
        <p className="mt-2.5 rounded-xl border border-line bg-white/50 px-2.5 py-2 text-[11.5px] leading-relaxed text-ink-soft">
          Not using a swatch — finished size follows the design grid
          {sizeCols && sizeRows ? (
            <>
              {' '}
              <span className="font-semibold text-ink">
                ({sizeCols} × {sizeRows} stitches)
              </span>
            </>
          ) : null}
          . Enable this to convert stitches × rows into centimetres.
        </p>
      ) : (
        <>
          <div className={cn('mt-2.5 grid grid-cols-2 gap-2.5', hasHeading && 'sm:grid-cols-4')}>
            <GaugeField label="Swatch W" ariaLabel="Swatch width in cm" value={draft.swatchWidthCm} suffix="cm" step="0.1" onChange={(v) => patch({ swatchWidthCm: v })} />
            <GaugeField label="Swatch H" ariaLabel="Swatch height in cm" value={draft.swatchHeightCm} suffix="cm" step="0.1" onChange={(v) => patch({ swatchHeightCm: v })} />
            <GaugeField
              label="Stitches"
              ariaLabel="Stitches in swatch"
              value={draft.stitches}
              suffix="st"
              step="1"
              placeholder="e.g. 21"
              onChange={(v) => patch({ stitches: v })}
            />
            <GaugeField label="Rows" ariaLabel="Rows in swatch" value={draft.rows} suffix="r" step="1" placeholder="e.g. 30" onChange={(v) => patch({ rows: v })} />
          </div>
          <label className="mt-2 block">
            <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Yarn / needles (optional)</span>
            <input
              aria-label="Yarn or needles (optional)"
              value={draft.yarn}
              onChange={(e) => patch({ yarn: e.target.value })}
              maxLength={60}
              placeholder="e.g. Merino 4-ply, 3.5 mm needles"
              className="input px-2 py-1 text-[12px] font-semibold"
            />
          </label>

          {error && <p className="mt-2 text-[11.5px] font-medium text-coral-dark">{error}</p>}

          {gauge && metrics && (
            <div className="mt-2.5 rounded-xl border border-teal/25 bg-teal-soft/50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-teal-dark">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Check className="h-3.5 w-3.5" />
                  Gauge
                </span>
                <span className="font-mono tabular-nums">
                  {formatCm(metrics.stitchesPerCm)} st/cm · {formatCm(metrics.rowsPerCm)} rows/cm
                </span>
                <span className="opacity-50">·</span>
                <span>
                  1 stitch = {formatCm(metrics.stitchWidthCm)} cm wide · 1 row = {formatCm(metrics.rowHeightCm)} cm tall
                </span>
              </div>

              {previewItems && previewItems.length > 1 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {previewItems.map((item) => (
                    <span
                      key={item.label}
                      className="inline-flex items-center gap-1 rounded-full border border-teal/20 bg-white/75 px-2 py-0.5 text-[11px] font-semibold text-ink"
                    >
                      <span>{item.label}</span>
                      <span className="font-normal text-ink-soft tabular-nums">
                        {item.cols}×{item.rows}
                      </span>
                      {item.finishedSize && <span className="text-teal-dark tabular-nums">{formatFinishedSize(item.finishedSize)}</span>}
                    </span>
                  ))}
                </div>
              ) : primarySize ? (
                <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-[12px] text-ink">
                  <span className="font-semibold">Finished size</span>
                  <span className="font-display text-[17px] font-semibold text-teal-dark tabular-nums">{formatFinishedSize(primarySize)}</span>
                  <span className="text-[11px] text-ink-soft">
                    for {sizeCols} × {sizeRows} stitches
                  </span>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface GaugeSettingCardProps {
  value: GaugeSpec | null;
  cols?: number;
  rows?: number;
  previews?: GaugePreviewItem[];
  title?: string;
  description?: string;
  /** Remove the outer card chrome/padding when nested inside another panel. */
  embedded?: boolean;
  onSave: (gauge: GaugeSpec | null) => Promise<void> | void;
}

/** Saved-entity variant: edits a draft and persists via an explicit Save button. */
export function GaugeSettingCard({ value, cols, rows, previews, title, description, embedded = false, onSave }: GaugeSettingCardProps) {
  const savedKey = JSON.stringify(value ?? null);
  const [draft, setDraft] = useState<GaugeDraft>(() => gaugeDraftFromGauge(value));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(gaugeDraftFromGauge(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  const parsed = parseGaugeDraft(draft);
  const draftError = gaugeDraftError(draft);
  const dirty = JSON.stringify(parsed) !== savedKey;

  const save = async () => {
    if (!dirty || draftError) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the swatch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={embedded ? '' : 'card p-4'}>
      <GaugeForm
        draft={draft}
        onChange={setDraft}
        cols={cols}
        rows={rows}
        previews={previews}
        title={title}
        description={description}
        className="border-0 bg-transparent p-0"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || saving || Boolean(draftError)}
          className="btn btn-dark px-3 py-1.5 text-[11.5px] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          Save swatch
        </button>
        {dirty && (
          <span className="text-[11px] font-medium text-ink-soft">Unsaved changes — finished size above updates live.</span>
        )}
        {!dirty && value && <span className="text-[11px] text-ink-soft">Saved · {value.yarn ? `${value.yarn} · ` : ''}gauge {formatCm(value.stitches / value.swatchWidthCm)} st/cm</span>}
      </div>
      {error && <p className="mt-2 text-[11.5px] font-medium text-coral-dark">{error}</p>}
    </div>
  );
}
