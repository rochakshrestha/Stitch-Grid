import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Layers, Loader2, Shirt, Trash2 } from 'lucide-react';
import { api, garmentRenderUrl, projectRenderUrl, type ProjectSummary } from '@/lib/api';
import { formatFinishedSize } from '@/lib/gauge';
import { CRAFT_META, cn, relativeTime } from '@/lib/utils';

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const [confirming, setConfirming] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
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
    <article className="card group relative flex flex-col overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-pop">
      <Link to="/projects/$projectId" params={{ projectId: project.id }} className="block flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal/40">
        <div className="editor-bg relative flex h-44 items-center justify-center border-b border-line p-4">
          {!imgFailed && hasParts ? (
            <img
              src={projectRenderUrl(project.id, { width: 420, background: '#ffffff' })}
              alt={`Composite preview of ${project.title}`}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="max-h-full max-w-full rounded-md drop-shadow-[0_6px_10px_rgba(29,43,47,0.16)] transition-transform duration-200 group-hover:scale-[1.03]"
              style={{ imageRendering: 'pixelated' }}
            />
          ) : !imgFailed && previewGarment ? (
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
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="max-h-full max-w-full rounded-md object-contain drop-shadow-[0_6px_10px_rgba(29,43,47,0.16)] transition-transform duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex flex-col items-center gap-1.5 text-ink-soft/65">
              <Layers className="h-9 w-9" />
              <span className="text-[11px] font-medium">
                {hasParts || hasGarments ? `${project.partCount} chart${project.partCount === 1 ? '' : 's'}` : 'Empty project'}
              </span>
            </div>
          )}
        </div>
        <div className="p-4">
          <h3 className="line-clamp-1 pr-8 font-display text-[18px] leading-tight font-semibold text-ink group-hover:text-teal-dark transition-colors">
            {project.title}
          </h3>
          <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-soft tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink/85">
              <span className={cn('h-2 w-2 rounded-full', meta.dotClass)} aria-hidden="true" />
              {meta.short}
            </span>
            <span aria-hidden="true" className="text-ink-soft/45">·</span>
            <span>
              {project.partCount} chart{project.partCount === 1 ? '' : 's'}
            </span>
            {hasGarments && (
              <>
                <span aria-hidden="true" className="text-ink-soft/45">·</span>
                <span>
                  {project.garmentCount} garment{project.garmentCount === 1 ? '' : 's'}
                </span>
              </>
            )}
            {hasParts && (
              <>
                <span aria-hidden="true" className="text-ink-soft/45">·</span>
                <span>{project.totalStitches.toLocaleString()} sts</span>
              </>
            )}
          </div>

          {(project.parts.length > 0 || garments.length > 0) && (
            <div className="mt-2.5 space-y-1 border-t border-line/70 pt-2 text-[11px] text-ink-soft tabular-nums">
              {project.parts.slice(0, 3).map((part) => (
                <div key={part.chartId} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-ink/85">{part.label}</span>
                  <span className="shrink-0">
                    {part.width}×{part.height}
                    {part.finishedSize ? ` · ${formatFinishedSize(part.finishedSize)}` : ''}
                  </span>
                </div>
              ))}
              {garments.slice(0, 2).map((garment) => (
                <div key={garment.id} className="flex items-center justify-between gap-2 text-coral-dark">
                  <span className="inline-flex min-w-0 items-center gap-1 font-medium">
                    <Shirt className="h-3 w-3 shrink-0" />
                    <span className="truncate">{garment.title}</span>
                  </span>
                  <span className="shrink-0 opacity-80">
                    {garment.widthCm}×{garment.heightCm} cm
                  </span>
                </div>
              ))}
              {project.parts.length > 3 && (
                <div className="text-[10.5px] text-ink-soft/80">+{project.parts.length - 3} more panel{project.parts.length - 3 === 1 ? '' : 's'}</div>
              )}
            </div>
          )}

          <div className="mt-2.5 flex items-center justify-between text-[11px] text-ink-soft/80 tabular-nums">
            <span>Updated {relativeTime(project.updatedAt)}</span>
            <span className="font-mono">v{project.version}</span>
          </div>
        </div>
      </Link>

      <div className="flex items-center justify-between border-t border-line bg-paper/35 px-3 py-2">
        <span className="text-[11px] text-ink-soft tabular-nums">
          {hasParts ? `${project.colorsUsed} color${project.colorsUsed === 1 ? '' : 's'} across project` : 'Composite workspace'}
        </span>
        <Link
          to="/projects/$projectId"
          params={{ projectId: project.id }}
          className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-ink whitespace-nowrap transition hover:border-teal/50 hover:text-teal-dark"
        >
          Open project
          <ArrowRight className="h-3 w-3" />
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
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-cream/90 text-ink-soft opacity-100 backdrop-blur transition hover:border-coral/40 hover:text-coral-dark sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}
