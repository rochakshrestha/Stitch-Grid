import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Circle, Gem, Grid3x3, Loader2, Plus, X } from 'lucide-react';
import type { CraftDef, CraftId } from '@stitchgrid/core';
import { api } from '@/lib/api';
import { CRAFT_META, cn } from '@/lib/utils';

const CRAFT_ICONS: Record<CraftId, typeof Grid3x3> = {
  pixel: Grid3x3,
  'cross-stitch': X,
  'fuse-beads': Circle,
  'diamond-painting': Gem,
};

const SIZE_PRESETS = [
  { w: 20, h: 20, label: '20×20' },
  { w: 30, h: 30, label: '30×30' },
  { w: 40, h: 40, label: '40×40' },
  { w: 60, h: 60, label: '60×60' },
];

function sizeValidator(label: string) {
  return ({ value }: { value: number }) => {
    if (!Number.isInteger(value) || value < 1 || value > 200) return `${label} must be a whole number from 1 to 200`;
    return undefined;
  };
}

export function CreateChartPanel({ crafts }: { crafts: CraftDef[] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const create = useMutation({ mutationFn: (input: Parameters<typeof api.createChart>[0]) => api.createChart(input) });

  const form = useForm({
    defaultValues: {
      title: '',
      craft: 'pixel' as CraftId,
      width: 20,
      height: 20,
    },
    onSubmit: async ({ value }) => {
      setSubmitError(null);
      try {
        const chart = await create.mutateAsync({
          title: value.title.trim() || undefined,
          craft: value.craft,
          width: value.width,
          height: value.height,
        });
        queryClient.invalidateQueries({ queryKey: ['charts'] });
        navigate({ to: '/charts/$chartId', params: { chartId: chart.id } });
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Could not create the chart.');
      }
    },
  });

  return (
    <form
      className="card overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <div className="grid lg:grid-cols-[1.08fr_1fr]">
        {/* Step 1 — craft */}
        <div className="border-b border-line p-5 sm:p-7 lg:border-r lg:border-b-0">
          <div className="label">1 · Pick your craft</div>
          <form.Field name="craft">
            {(field) => (
              <div className="grid grid-cols-2 gap-2.5">
                {crafts.map((def) => {
                  const Icon = CRAFT_ICONS[def.id];
                  const meta = CRAFT_META[def.id];
                  const selected = field.state.value === def.id;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        field.handleChange(def.id);
                        form.setFieldValue('width', def.defaultSize.width);
                        form.setFieldValue('height', def.defaultSize.height);
                      }}
                      className={cn(
                        'group flex flex-col gap-2 rounded-2xl border p-3.5 text-left transition-all duration-150 cursor-pointer',
                        selected
                          ? 'border-ink bg-white shadow-soft -translate-y-0.5'
                          : 'border-line bg-cream/70 hover:-translate-y-0.5 hover:border-line-strong hover:bg-white',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', meta.chipClass)}>
                          <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
                        </span>
                        <span
                          className={cn(
                            'flex h-5 w-5 items-center justify-center rounded-full border transition',
                            selected ? 'border-ink bg-ink text-cream' : 'border-line-strong text-transparent',
                          )}
                        >
                          <X className="h-3 w-3 rotate-0" strokeWidth={3} />
                        </span>
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-ink">{def.name}</div>
                        <div className="mt-0.5 text-[11px] leading-snug text-ink-soft">{def.tagline}</div>
                      </div>
                      <div className="flex items-center gap-1">
                        {def.defaultPalette.slice(0, 7).map((c) => (
                          <span key={c.id} className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-black/10" style={{ background: c.hex }} />
                        ))}
                        <span className="ml-1 text-[10px] font-medium text-ink-soft/80">
                          {def.defaultPalette.length} colors · {def.defaultSize.width}×{def.defaultSize.height}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </form.Field>
          <form.Subscribe selector={(s) => s.values.craft}>
            {(craftId) => {
              const def = crafts.find((c) => c.id === craftId);
              if (!def) return null;
              return (
                <p className="mt-4 flex items-start gap-2 rounded-xl bg-paper/70 px-3 py-2.5 text-xs leading-relaxed text-ink-soft">
                  <Plus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-coral" strokeWidth={2.5} />
                  <span>{def.description}</span>
                </p>
              );
            }}
          </form.Subscribe>
        </div>

        {/* Step 2 — details */}
        <div className="flex flex-col p-5 sm:p-7">
          <div className="label">2 · Name it &amp; choose a size</div>
          <form.Field
            name="title"
            validators={{
              onChange: ({ value }) => (value.length > 80 ? 'Keep the title under 80 characters' : undefined),
            }}
          >
            {(field) => (
              <div>
                <label htmlFor="new-chart-title" className="sr-only">
                  Chart title
                </label>
                <input
                  id="new-chart-title"
                  className="input"
                  placeholder="Chart title — e.g. Little Bluebird"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  onBlur={field.handleBlur}
                  maxLength={90}
                />
                {field.state.meta.isTouched && field.state.meta.errors.length > 0 && (
                  <p className="mt-1.5 text-xs font-medium text-coral-dark">{String(field.state.meta.errors[0])}</p>
                )}
              </div>
            )}
          </form.Field>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <form.Field name="width" validators={{ onChange: sizeValidator('Width') }}>
              {(field) => (
                <div>
                  <label htmlFor="new-chart-width" className="label">
                    Width <span className="font-normal normal-case tracking-normal text-ink-soft/70">columns</span>
                  </label>
                  <input
                    id="new-chart-width"
                    type="number"
                    min={1}
                    max={200}
                    className="input"
                    value={Number.isNaN(field.state.value) ? '' : field.state.value}
                    onChange={(e) => field.handleChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                    onBlur={field.handleBlur}
                  />
                  {field.state.meta.isTouched && field.state.meta.errors.length > 0 && (
                    <p className="mt-1.5 text-xs font-medium text-coral-dark">{String(field.state.meta.errors[0])}</p>
                  )}
                </div>
              )}
            </form.Field>
            <form.Field name="height" validators={{ onChange: sizeValidator('Height') }}>
              {(field) => (
                <div>
                  <label htmlFor="new-chart-height" className="label">
                    Height <span className="font-normal normal-case tracking-normal text-ink-soft/70">rows</span>
                  </label>
                  <input
                    id="new-chart-height"
                    type="number"
                    min={1}
                    max={200}
                    className="input"
                    value={Number.isNaN(field.state.value) ? '' : field.state.value}
                    onChange={(e) => field.handleChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                    onBlur={field.handleBlur}
                  />
                  {field.state.meta.isTouched && field.state.meta.errors.length > 0 && (
                    <p className="mt-1.5 text-xs font-medium text-coral-dark">{String(field.state.meta.errors[0])}</p>
                  )}
                </div>
              )}
            </form.Field>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-ink-soft">Quick sizes</span>
            {SIZE_PRESETS.map((p) => (
              <form.Subscribe key={p.label} selector={(s) => `${s.values.width}x${s.values.height}`}>
                {(size) => (
                  <button
                    type="button"
                    onClick={() => {
                      form.setFieldValue('width', p.w);
                      form.setFieldValue('height', p.h);
                    }}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer',
                      size === `${p.w}x${p.h}`
                        ? 'border-ink bg-ink text-cream'
                        : 'border-line-strong bg-cream text-ink-soft hover:border-ink/40 hover:text-ink',
                    )}
                  >
                    {p.label}
                  </button>
                )}
              </form.Subscribe>
            ))}
          </div>

          {submitError && (
            <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{submitError}</p>
          )}

          <div className="mt-6 flex flex-1 flex-col justify-end">
            <form.Subscribe selector={(s) => `${s.canSubmit ? '1' : '0'}|${s.isSubmitting ? '1' : '0'}`}>
              {(state) => {
                const [canSubmit, isSubmitting] = state.split('|').map((v) => v === '1') as [boolean, boolean];
                return (
                  <button type="submit" className="btn btn-primary w-full py-3 text-[15px]" disabled={!canSubmit || isSubmitting || create.isPending}>
                    {isSubmitting || create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" strokeWidth={2.6} />}
                    Create chart
                    <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
                  </button>
                );
              }}
            </form.Subscribe>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-soft/80">
              Auto-saves with version history · agent-ready via MCP · rows &amp; columns are 1-based
            </p>
          </div>
        </div>
      </div>
    </form>
  );
}
