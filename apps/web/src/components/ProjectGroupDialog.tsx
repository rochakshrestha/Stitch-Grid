import { useEffect, useMemo, useState } from 'react';
import { Layers, Loader2, Shirt, X } from 'lucide-react';
import type { ChartSummary, GarmentSummary, ProjectSummary } from '@/lib/api';
import { CRAFT_META, cn } from '@/lib/utils';

const GARMENT_LABELS: Record<string, string> = {
  beanie: 'Beanie',
  sweater: 'Sweater',
  cardigan: 'Cardigan',
  mittens: 'Mittens',
  free: 'Free size',
};

export interface ProjectGroupSelection {
  title: string;
  chartIds: string[];
  garmentIds: string[];
}

export function ProjectGroupDialog({
  open,
  onClose,
  charts,
  garments,
  projects,
  pending,
  error,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  charts: ChartSummary[];
  garments: Array<GarmentSummary & { version: number }>;
  projects: ProjectSummary[];
  pending?: boolean;
  error?: string | null;
  onCreate: (selection: ProjectGroupSelection) => void;
}) {
  const [title, setTitle] = useState('');
  const [selectedChartIds, setSelectedChartIds] = useState<Set<string>>(() => new Set());
  const [selectedGarmentIds, setSelectedGarmentIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setSelectedChartIds(new Set());
    setSelectedGarmentIds(new Set());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pending) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, pending, onClose]);

  const { availableCharts, availableGarments, assignedCount } = useMemo(() => {
    const usedCharts = new Set<string>();
    const usedGarments = new Set<string>();
    for (const project of projects) {
      for (const part of project.parts) usedCharts.add(part.chartId);
      for (const garment of project.garments ?? []) usedGarments.add(garment.id);
    }
    const nextCharts = charts.filter((chart) => !usedCharts.has(chart.id));
    const nextGarments = garments.filter((garment) => !usedGarments.has(garment.id));
    return {
      availableCharts: nextCharts,
      availableGarments: nextGarments,
      assignedCount: charts.length - nextCharts.length + (garments.length - nextGarments.length),
    };
  }, [charts, garments, projects]);

  if (!open) return null;

  const toggle = (setter: typeof setSelectedChartIds, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalSelected = selectedChartIds.size + selectedGarmentIds.size;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="New project"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="animate-pop card flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-dark">
              <Layers className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-xl font-semibold text-ink">New project</h2>
              <p className="mt-0.5 text-xs text-ink-soft">
                Group charts and garments into one project. You can attach or detach more items later.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close new project dialog" disabled={pending}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div>
            <label htmlFor="project-title" className="label">
              Project title
            </label>
            <input
              id="project-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Project title — e.g. Winter hat set"
              maxLength={120}
              autoFocus
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-2xl border border-line bg-paper/45 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-[0.08em] text-ink-soft uppercase">Charts</span>
                <span className="text-[10.5px] text-ink-soft tabular-nums">{availableCharts.length} available</span>
              </div>
              {availableCharts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-[11.5px] leading-relaxed text-ink-soft">
                  No ungrouped charts. Create a chart first or add it after creating this project.
                </p>
              ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                  {availableCharts.map((chart) => {
                    const checked = selectedChartIds.has(chart.id);
                    const meta = CRAFT_META[chart.craft] ?? CRAFT_META.pixel;
                    return (
                      <label
                        key={chart.id}
                        className={cn(
                          'flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 transition',
                          checked
                            ? 'border-teal/60 bg-teal-soft/60 shadow-soft'
                            : 'border-line bg-white hover:border-line-strong',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(setSelectedChartIds, chart.id)}
                          className="h-4 w-4 shrink-0 accent-[#0f766e]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-semibold text-ink">{chart.title}</span>
                          <span className="block truncate text-[10.5px] text-ink-soft">
                            {chart.width}×{chart.height} · {meta.short} · {chart.stitches.toLocaleString()} stitches
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-line bg-paper/45 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold tracking-[0.08em] text-ink-soft uppercase">
                  <Shirt className="h-3 w-3" />
                  Garments
                </span>
                <span className="text-[10.5px] text-ink-soft tabular-nums">{availableGarments.length} available</span>
              </div>
              {availableGarments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-[11.5px] leading-relaxed text-ink-soft">
                  No ungrouped garments. Create a garment first or add it after creating this project.
                </p>
              ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                  {availableGarments.map((garment) => {
                    const checked = selectedGarmentIds.has(garment.id);
                    return (
                      <label
                        key={garment.id}
                        className={cn(
                          'flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 transition',
                          checked
                            ? 'border-coral/60 bg-coral-soft/60 shadow-soft'
                            : 'border-line bg-white hover:border-line-strong',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(setSelectedGarmentIds, garment.id)}
                          className="h-4 w-4 shrink-0 accent-[#e07a5f]"
                        />
                        <span
                          className="h-5 w-5 shrink-0 rounded-full border border-black/10"
                          style={{ backgroundColor: garment.baseYarnHex }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-semibold text-ink">{garment.title}</span>
                          <span className="block truncate text-[10.5px] text-ink-soft">
                            {GARMENT_LABELS[garment.garment] ?? garment.garment} · {garment.widthCm}×{garment.heightCm} cm ·{' '}
                            {garment.motifCount} motif{garment.motifCount === 1 ? '' : 's'}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {assignedCount > 0 && (
            <p className="text-[11px] leading-relaxed text-ink-soft">
              {assignedCount} item{assignedCount === 1 ? ' is' : 's are'} already grouped into another project. Detach an item from its
              project first to move it here.
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/35 px-5 py-4">
          <span className="text-[11.5px] text-ink-soft">
            {totalSelected === 0
              ? 'No items selected — creates an empty project you can fill later.'
              : `${totalSelected} item${totalSelected === 1 ? '' : 's'} selected`}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-outline px-3.5 py-2 text-xs" disabled={pending}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                onCreate({
                  title: title.trim(),
                  chartIds: [...selectedChartIds],
                  garmentIds: [...selectedGarmentIds],
                })
              }
              disabled={pending}
              className="btn btn-primary px-4 py-2 text-xs"
            >
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
              {totalSelected === 0 ? 'Create empty project' : 'Create project'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
