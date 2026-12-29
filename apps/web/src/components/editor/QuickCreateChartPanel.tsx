import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Loader2, Plus } from 'lucide-react';
import type { CraftDef, CraftId } from '@stitchgrid/core';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const QUICK_SIZES = [
  { w: 20, h: 20, label: '20×20' },
  { w: 30, h: 30, label: '30×30' },
  { w: 40, h: 40, label: '40×40' },
  { w: 60, h: 60, label: '60×60' },
];

export function QuickCreateChartPanel({
  crafts,
  defaultCraft = 'knitting',
}: {
  crafts: CraftDef[];
  defaultCraft?: CraftId;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftId>(defaultCraft);
  const [width, setWidth] = useState(20);
  const [height, setHeight] = useState(20);
  const [error, setError] = useState<string | null>(null);

  const createMut = useMutation({
    mutationFn: () =>
      api.createChart({
        title: title.trim() || undefined,
        craft,
        width: Math.max(1, Math.min(200, Math.round(width))),
        height: Math.max(1, Math.min(200, Math.round(height))),
      }),
    onSuccess: (created) => {
      setError(null);
      setTitle('');
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
      void navigate({ to: '/charts/$chartId', params: { chartId: created.id } });
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Could not create chart.');
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        createMut.mutate();
      }}
      className="space-y-2.5"
    >
      <div>
        <label htmlFor="sidebar-new-title" className="mb-1 block text-[10px] font-semibold tracking-wide text-ink-soft uppercase">
          Title
        </label>
        <input
          id="sidebar-new-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Winter snowflake"
          maxLength={90}
          className="input px-2.5 py-1.5 text-[12px]"
        />
      </div>

      <div>
        <label htmlFor="sidebar-new-craft" className="mb-1 block text-[10px] font-semibold tracking-wide text-ink-soft uppercase">
          Craft
        </label>
        <select
          id="sidebar-new-craft"
          value={craft}
          onChange={(e) => {
            const next = e.target.value as CraftId;
            setCraft(next);
            const def = crafts.find((c) => c.id === next);
            if (def) {
              setWidth(def.defaultSize.width);
              setHeight(def.defaultSize.height);
            }
          }}
          className="input px-2.5 py-1.5 text-[12px] font-semibold"
        >
          {crafts.map((def) => (
            <option key={def.id} value={def.id}>
              {def.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Width</span>
          <span className="relative flex items-center">
            <input
              type="number"
              min={1}
              max={200}
              value={width}
              onChange={(e) => setWidth(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
              className="input min-w-0 px-2.5 py-1.5 pr-7 text-[12px] font-semibold tabular-nums"
              aria-label="New chart width"
            />
            <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-ink-soft">st</span>
          </span>
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Height</span>
          <span className="relative flex items-center">
            <input
              type="number"
              min={1}
              max={200}
              value={height}
              onChange={(e) => setHeight(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
              className="input min-w-0 px-2.5 py-1.5 pr-6 text-[12px] font-semibold tabular-nums"
              aria-label="New chart height"
            />
            <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-ink-soft">r</span>
          </span>
        </label>
      </div>

      <div className="flex flex-wrap gap-1">
        {QUICK_SIZES.map((p) => {
          const active = width === p.w && height === p.h;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setWidth(p.w);
                setHeight(p.h);
              }}
              className={cn(
                'rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition cursor-pointer',
                active
                  ? 'border-ink bg-ink text-cream'
                  : 'border-line bg-white text-ink-soft hover:border-ink/40 hover:text-ink',
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {error && <p className="rounded-lg bg-coral-soft px-2.5 py-1.5 text-[11px] font-medium text-coral-dark">{error}</p>}

      <button type="submit" disabled={createMut.isPending} className="btn btn-dark w-full py-2 text-[12px]">
        {createMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
        Create chart
      </button>
    </form>
  );
}
