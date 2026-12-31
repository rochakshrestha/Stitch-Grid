import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Layers, Loader2, Shirt, Trash2 } from 'lucide-react';
import { api, garmentRenderUrl, projectRenderUrl, type ProjectSummary } from '@/lib/api';
import { formatFinishedSize } from '@/lib/gauge';
import { CRAFT_META, cn, relativeTime } from '@/lib/utils';

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const [confirming, setConfirming] = useState(false);
  const queryClient = useQueryClient();
  const meta = CRAFT_META[project.craft as keyof typeof CRAFT_META] ?? CRAFT_META.pixel;
  const del = useMutation({
    mutationFn: () => api.deleteProject(project.id, undefined, project.version),
    onSuccess: () => {
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
      queryClient.invalidateQueries({ queryKey: ['garments'] });
    },
  });
  const garments = project.garments ?? [];
  const hasParts = project.partCount > 0;
  const hasGarments = garments.length > 0;
  const previewGarment = !hasParts ? garments[0] : null;

  return (
    <article className="card group relative overflow-hidden ring-1 ring-teal/15 transition-all duration-200 hover:-translate-y-1 hover:shadow-pop">
      <Link to="/projects/$projectId" params={{ projectId: project.id }} className="block focus:outline-none">
        <div className="editor-bg relative flex h-44 items-center justify-center border-b border-line p-4">
          <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold tracking-wide text-cream uppercase">
            <Layers className="h-3 w-3" />
            {project.partCount} chart{project.partCount === 1 ? '' : 's'}
            {project.garmentCount > 0 ? ` · ${project.garmentCount} garment${project.garmentCount === 1 ? '' : 's'}` : ''}
          </span>
          {hasParts ? (
            <img
              src={projectRenderUrl(project.id, { width: 420, background: '#ffffff' })}
              alt={`Composite preview of ${project.title}`}
              className="max-h-full max-w-full rounded-md drop-shadow-[0_6px_10px_rgba(29,43,47,0.18)] transition-transform duration-200 group-hover:scale-[1.03]"
              style={{ imageRendering: 'pixelated' }}
            />
          ) : previewGarment ? (
            <img
              src={garmentRenderUrl(previewGarment.id, {
                format: 'svg',
                view: 'mockup',
                width: 420,
                grid: false,
                numbers: false,
                legend: false,
                title: false,
                v: previewGarment.version,
              })}
              alt={`Preview of ${previewGarment.title}`}
              className="max-h-full max-w-full rounded-md object-contain drop-shadow-[0_6px_10px_rgba(29,43,47,0.18)] transition-transform duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-ink-soft/60">
              <Layers className="h-10 w-10" />
              <span className="text-[11px] font-semibold">Empty project</span>
            </div>
          )}
        </div>
        <div className="p-4">
          <h3 className="line-clamp-1 pr-8 font-display text-[19px] leading-tight font-semibold text-ink">{project.title}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-soft">
            <span className={cn('pill', meta.chipClass)}>{meta.short}</span>
            <span>{project.partCount} chart{project.partCount === 1 ? '' : 's'}</span>
            {hasGarments && (
              <>
                <span className="text-ink-soft/50">·</span>
                <span>{project.garmentCount} garment{project.garmentCount === 1 ? '' : 's'}</span>
              </>
            )}
            {hasParts && (
              <>
                <span className="text-ink-soft/50">·</span>
                <span>{project.totalStitches.toLocaleString()} stitches total</span>
                <span className="text-ink-soft/50">·</span>
                <span>{project.colorsUsed} colors</span>
              </>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {project.parts.map((part) => (
              <span
                key={part.chartId}
                className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-line bg-paper/70 px-2 py-0.5 text-[10.5px] font-semibold text-ink-soft"
              >
                <span className="truncate">{part.label}</span>
                <span className="font-normal text-ink-soft/70 tabular-nums">
                  {part.width}×{part.height} · {part.stitches.toLocaleString()}
                </span>
              </span>
            ))}
            {garments.map((garment) => (
              <span
                key={garment.id}
                className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-coral/25 bg-coral-soft/45 px-2 py-0.5 text-[10.5px] font-semibold text-coral-dark"
              >
                <Shirt className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{garment.title}</span>
                <span className="font-normal text-coral-dark/70 tabular-nums">
                  {garment.widthCm}×{garment.heightCm} cm
                </span>
              </span>
            ))}
          </div>
          {project.parts.some((part) => part.finishedSize) && (
            <div className="mt-2 text-[10.5px] font-semibold text-teal-dark">
              {project.parts
                .filter((part) => part.finishedSize)
                .map((part) => `${part.label}: ${formatFinishedSize(part.finishedSize!)}`)
                .join(' · ')}
            </div>
          )}
          <div className="mt-3 flex items-center justify-between text-[11px] text-ink-soft/80">
            <span>Updated {relativeTime(project.updatedAt)}</span>
            <span className="rounded-full bg-ink/5 px-2 py-0.5 font-medium">v{project.version}</span>
          </div>
        </div>
      </Link>

      {/* Delete control */}
      <div className="absolute top-2.5 right-2.5">
        {confirming ? (
          <div className="animate-pop flex items-center gap-1 rounded-xl border border-line bg-cream/95 p-1 shadow-soft backdrop-blur">
            <button
              type="button"
              onClick={() => del.mutate()}
              disabled={del.isPending}
              className="inline-flex items-center gap-1 rounded-lg bg-coral px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-coral-dark cursor-pointer disabled:opacity-60"
              title="Deletes the project and its part charts; attached garments are kept"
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
            aria-label={`Delete project ${project.title}`}
            onClick={() => setConfirming(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-cream/85 text-ink-soft opacity-70 backdrop-blur transition hover:border-coral/40 hover:text-coral-dark hover:opacity-100 cursor-pointer group-hover:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}
