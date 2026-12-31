import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Grid3x3, Loader2, Pencil, Shirt, Trash2 } from 'lucide-react';
import { api, renderUrl, type ChartSummary } from '@/lib/api';
import { formatFinishedSize } from '@/lib/gauge';
import { CRAFT_META, cn, relativeTime } from '@/lib/utils';

export function ChartCard({ chart }: { chart: ChartSummary }) {
  const [confirming, setConfirming] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const queryClient = useQueryClient();
  const meta = CRAFT_META[chart.craft] ?? CRAFT_META.pixel;
  const del = useMutation({
    mutationFn: () => api.deleteChart(chart.id, chart.version),
    onSuccess: () => {
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: ['charts'] });
    },
  });

  return (
    <article className="card group relative flex flex-col overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-pop">
      <Link to="/charts/$chartId" params={{ chartId: chart.id }} className="block flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal/40">
        <div className="editor-bg flex h-44 items-center justify-center border-b border-line p-4">
          {imgFailed ? (
            <div className="flex flex-col items-center gap-1.5 text-ink-soft/65">
              <Grid3x3 className="h-8 w-8" />
              <span className="text-[11px] font-medium tabular-nums">
                {chart.width}×{chart.height}
              </span>
            </div>
          ) : (
            <img
              src={renderUrl(chart.id, { cellSize: 12, grid: false, numbers: false, legend: false, symbols: false })}
              alt={`Preview of ${chart.title}`}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="max-h-full max-w-full rounded-md drop-shadow-[0_6px_10px_rgba(29,43,47,0.16)] transition-transform duration-200 group-hover:scale-[1.03]"
              style={{ imageRendering: 'pixelated' }}
            />
          )}
        </div>
        <div className="p-4">
          <div className="flex items-start justify-between gap-2 pr-8">
            <h3 className="line-clamp-1 font-display text-[18px] leading-tight font-semibold text-ink group-hover:text-teal-dark transition-colors">
              {chart.title}
            </h3>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-soft tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink/85">
              <span className={cn('h-2 w-2 rounded-full', meta.dotClass)} aria-hidden="true" />
              {meta.short}
            </span>
            <span aria-hidden="true" className="text-ink-soft/45">·</span>
            <span>
              {chart.width}×{chart.height}
            </span>
            {chart.finishedSize && (
              <>
                <span aria-hidden="true" className="text-ink-soft/45">·</span>
                <span className="font-semibold text-teal-dark">{formatFinishedSize(chart.finishedSize)}</span>
              </>
            )}
            <span aria-hidden="true" className="text-ink-soft/45">·</span>
            <span>{chart.stitches.toLocaleString()} sts</span>
            <span aria-hidden="true" className="text-ink-soft/45">·</span>
            <span>{chart.colorsUsed} col</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-ink-soft/80 tabular-nums">
            <span>Updated {relativeTime(chart.updatedAt)}</span>
            <span className="font-mono">v{chart.version}</span>
          </div>
        </div>
      </Link>

      <div className="flex items-center gap-2 border-t border-line bg-paper/35 px-3 py-2">
        <Link
          to="/charts/$chartId"
          params={{ chartId: chart.id }}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-ink whitespace-nowrap transition hover:border-teal/50 hover:text-teal-dark"
        >
          <Pencil className="h-3 w-3" />
          Edit
        </Link>
        <Link
          to="/garment/$chartId"
          params={{ chartId: chart.id }}
          className="inline-flex flex-[1.35] items-center justify-center gap-1.5 rounded-lg border border-coral/30 bg-coral-soft/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-coral-dark whitespace-nowrap transition hover:border-coral hover:bg-coral hover:text-white"
        >
          <Shirt className="h-3.5 w-3.5" />
          Garment Studio
        </Link>
      </div>

      {/* Delete control */}
      <div className="absolute top-2.5 right-2.5">
        {confirming ? (
          <div className="animate-pop flex items-center gap-1 rounded-xl border border-line bg-cream/95 p-1 shadow-soft backdrop-blur">
            <button
              type="button"
              onClick={() => del.mutate()}
              disabled={del.isPending}
              className="inline-flex items-center gap-1 rounded-lg bg-coral px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-coral-dark cursor-pointer disabled:opacity-60"
            >
              {del.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-ink-soft hover:bg-ink/5 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label={`Delete ${chart.title}`}
            onClick={() => setConfirming(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-cream/90 text-ink-soft opacity-100 backdrop-blur transition hover:border-coral/40 hover:text-coral-dark sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}
