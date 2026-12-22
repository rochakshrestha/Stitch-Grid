import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Layers, Loader2, Trash2 } from 'lucide-react';
import type { CraftId } from '@stitchgrid/core';
import { api, projectRenderUrl, type ProjectSummary } from '@/lib/api';
import { CRAFT_META, cn, relativeTime } from '@/lib/utils';

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const [confirming, setConfirming] = useState(false);
  const queryClient = useQueryClient();
  const meta = CRAFT_META[project.craft as CraftId] ?? CRAFT_META.pixel;
  const del = useMutation({
    mutationFn: () => api.deleteProject(project.id),
    onSuccess: () => {
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
    },
  });

  return (
    <article className="card group relative overflow-hidden transition-all duration-200 hover:-translate-y-1 hover:shadow-pop">
      <div className="editor-bg flex h-44 items-center justify-center border-b border-line p-4">
        <img
          src={projectRenderUrl(project.id, { width: 420, labels: true })}
          alt={`Preview of ${project.title}`}
          className="max-h-full max-w-full rounded-md drop-shadow-[0_6px_10px_rgba(29,43,47,0.18)]"
        />
      </div>
      <div className="p-4">
        <h3 className="line-clamp-1 pr-8 font-display text-[19px] leading-tight font-semibold text-ink">{project.title}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-soft">
          <span className={cn('pill', meta.chipClass)}>
            <Layers className="h-3 w-3" /> {project.partCount} part{project.partCount === 1 ? '' : 's'}
          </span>
          <span>{project.totalStitches.toLocaleString()} stitches</span>
          <span className="text-ink-soft/50">·</span>
          <span>{project.colorsUsed} colors</span>
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-ink-soft/80">
          <span>Updated {relativeTime(project.updatedAt)}</span>
          <span className="rounded-full bg-ink/5 px-2 py-0.5 font-medium">v{project.version}</span>
        </div>
      </div>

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
            aria-label={`Delete ${project.title}`}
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
