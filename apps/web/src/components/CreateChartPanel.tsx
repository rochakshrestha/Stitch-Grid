import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Check, Circle, Gem, Grid3x3, Image as ImageIcon, Layers, Loader2, Pencil, Plus, QrCode, Shell, Shirt, Sparkles, X } from 'lucide-react';
import { createQrChartDoc, generateQrMatrix, type CraftDef, type CraftId, type QrContentType, type QrErrorCorrection } from '@stitchgrid/core';
import { ImageImportStudio, type ImportedImagePayload } from '@/components/ImageImportStudio';
import { ProjectImportStudio } from '@/components/ProjectImportStudio';
import { api } from '@/lib/api';
import type { MultiPartTransferPayload } from '@/lib/multi-part-detect';
import { CRAFT_META, cn } from '@/lib/utils';

const CRAFT_ICONS: Record<CraftId, typeof Grid3x3> = {
  pixel: Grid3x3,
  'cross-stitch': X,
  'fuse-beads': Circle,
  'diamond-painting': Gem,
  knitting: Shirt,
  crochet: Shell,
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

export type CreateChartMode = 'blank' | 'image' | 'project' | 'qr';

export function CreateChartPanel({
  crafts,
  onModeChange,
  initialMode = 'blank',
}: {
  crafts: CraftDef[];
  onModeChange?: (mode: CreateChartMode) => void;
  initialMode?: CreateChartMode;
}) {
  const [mode, setMode] = useState<CreateChartMode>(initialMode);
  const [transferredMultiPart, setTransferredMultiPart] = useState<MultiPartTransferPayload | null>(null);
  const selectMode = (next: CreateChartMode) => {
    setMode(next);
    onModeChange?.(next);
  };
  return (
    <div className="card w-full overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-paper/60 p-2">
        <button
          type="button"
          onClick={() => selectMode('blank')}
          aria-pressed={mode === 'blank'}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold transition cursor-pointer',
            mode === 'blank' ? 'bg-ink text-cream shadow-[0_3px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
          )}
        >
          <Pencil className="h-3.5 w-3.5" />
          Draw from scratch
        </button>
        <button
          type="button"
          onClick={() => selectMode('image')}
          aria-pressed={mode === 'image'}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold transition cursor-pointer',
            mode === 'image' ? 'bg-ink text-cream shadow-[0_3px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
          )}
        >
          <ImageIcon className="h-3.5 w-3.5" />
          Import from image
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide uppercase',
              mode === 'image' ? 'bg-butter text-ink' : 'bg-coral-soft text-coral-dark',
            )}
          >
            New
          </span>
        </button>
        <button
          type="button"
          onClick={() => selectMode('project')}
          aria-pressed={mode === 'project'}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold transition cursor-pointer',
            mode === 'project' ? 'bg-ink text-cream shadow-[0_3px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
          )}
        >
          <Layers className="h-3.5 w-3.5" />
          Multi-part import
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide uppercase',
              mode === 'project' ? 'bg-butter text-ink' : 'bg-teal-soft text-teal-dark',
            )}
          >
            Project
          </span>
        </button>
        <button
          type="button"
          onClick={() => selectMode('qr')}
          aria-pressed={mode === 'qr'}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold transition cursor-pointer',
            mode === 'qr' ? 'bg-ink text-cream shadow-[0_3px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
          )}
        >
          <QrCode className="h-3.5 w-3.5" />
          QR code
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide uppercase',
              mode === 'qr' ? 'bg-butter text-ink' : 'bg-coral-soft text-coral-dark',
            )}
          >
            New
          </span>
        </button>
        <span className="ml-auto hidden items-center gap-1.5 pr-2 text-[11.5px] text-ink-soft xl:inline-flex">
          <Sparkles className="h-3.5 w-3.5 text-coral" />
          {mode === 'image'
            ? 'Upload a PNG/JPG or Stitch Fiddle SVG · adjustable grid overlay · palette preview before saving'
            : mode === 'project'
              ? 'Split a cap + cuff mockup into parts · review boxes, labels & grids · create one project'
              : mode === 'qr'
                ? 'Type text or a link · preview the QR · choose stitches per module and quiet zone'
                : 'Pick a craft, name it, and jump straight into the editor.'}
        </span>
      </div>
      {mode === 'blank' ? (
        <BlankChartForm crafts={crafts} />
      ) : mode === 'image' ? (
        <ImageImportPanel
          crafts={crafts}
          onTransferToMultiPart={(payload) => {
            setTransferredMultiPart(payload);
            selectMode('project');
          }}
        />
      ) : mode === 'qr' ? (
        <QrChartPanel crafts={crafts} />
      ) : (
        <ProjectImportStudio
          crafts={crafts}
          initialTransfer={transferredMultiPart}
          onResetTransfer={() => setTransferredMultiPart(null)}
        />
      )}
    </div>
  );
}

function ImageImportPanel({
  crafts,
  onTransferToMultiPart,
}: {
  crafts: CraftDef[];
  onTransferToMultiPart?: (payload: MultiPartTransferPayload) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftId>('pixel');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (payload: ImportedImagePayload) => {
    setPending(true);
    setError(null);
    try {
      const chart = await api.createChart({
        title: title.trim() || undefined,
        craft,
        width: payload.width,
        height: payload.height,
        palette: payload.palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol })),
        cells: payload.cells,
        gauge: payload.gauge ?? null,
      });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
      void navigate({ to: '/charts/$chartId', params: { chartId: chart.id } }).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the chart.');
      setPending(false);
    }
  };

  const header = (
    <div className="mb-4 space-y-3.5 border-b border-line pb-4">
      <div>
        <label htmlFor="import-chart-title" className="sr-only">
          Chart title
        </label>
        <input
          id="import-chart-title"
          className="input"
          placeholder="Chart title — e.g. Mockup cap"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={90}
        />
      </div>
      <div>
        <div className="label">Craft</div>
        <div className="grid grid-cols-2 gap-2">
          {crafts.map((def) => {
            const Icon = CRAFT_ICONS[def.id];
            const meta = CRAFT_META[def.id];
            const selected = craft === def.id;
            return (
              <button
                key={def.id}
                type="button"
                onClick={() => setCraft(def.id)}
                aria-pressed={selected}
                className={cn(
                  'flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[12px] font-semibold transition cursor-pointer',
                  selected ? 'border-ink bg-white shadow-soft' : 'border-line bg-cream/70 hover:border-line-strong hover:bg-white',
                )}
              >
                <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-lg', meta.chipClass)}>
                  <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />
                </span>
                <span className="truncate">{def.name}</span>
                {selected && <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.6} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <ImageImportStudio
      craft={craft}
      header={header}
      submitLabel="Create chart"
      pending={pending}
      error={error}
      onClearError={() => setError(null)}
      onSubmit={submit}
      onTransferToMultiPart={
        onTransferToMultiPart
          ? (payload) =>
              onTransferToMultiPart({
                ...payload,
                title: title.trim() || payload.title,
                craft,
              })
          : undefined
      }
    />
  );
}

function QrPreview({ modules, quietZone, darkHex, lightHex }: { modules: boolean[][]; quietZone: number; darkHex: string; lightHex: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = modules.length + quietZone * 2;
    const px = 264;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = px * dpr;
    canvas.height = px * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = lightHex;
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = darkHex;
    const scale = px / size;
    for (let r = 0; r < modules.length; r++) {
      for (let c = 0; c < modules[r]!.length; c++) {
        if (!modules[r]![c]) continue;
        ctx.fillRect((c + quietZone) * scale, (r + quietZone) * scale, Math.ceil(scale), Math.ceil(scale));
      }
    }
  }, [modules, quietZone, darkHex, lightHex]);
  return <canvas ref={canvasRef} className="h-auto w-full max-w-[264px] rounded-xl border border-line bg-white shadow-pop" aria-label="QR code preview" />;
}

function QrChartPanel({ crafts }: { crafts: CraftDef[] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [contentType, setContentType] = useState<QrContentType>('url');
  const [text, setText] = useState('https://stitchgrid.local');
  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftId>('pixel');
  const [moduleSize, setModuleSize] = useState(1);
  const [quietZone, setQuietZone] = useState(4);
  const [errorCorrection, setErrorCorrection] = useState<QrErrorCorrection>('M');
  const [leaveLightEmpty, setLeaveLightEmpty] = useState(false);
  const [darkHex, setDarkHex] = useState('#111111');
  const [lightHex, setLightHex] = useState('#ffffff');
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const preview = useMemo(() => {
    if (!text.trim()) return { error: null as string | null, matrix: null };
    try {
      const matrix = generateQrMatrix(text, { contentType, errorCorrection });
      // Validate the final chart too (size limit, colors, etc.)
      const chart = createQrChartDoc({ text, contentType, errorCorrection, moduleSize, quietZone, craft, leaveLightEmpty, darkHex, lightHex });
      return { error: null as string | null, matrix, chart, content: chart.content };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Could not generate this QR code.', matrix: null };
    }
  }, [text, contentType, errorCorrection, moduleSize, quietZone, craft, leaveLightEmpty, darkHex, lightHex]);

  const submit = async () => {
    setPending(true);
    setSubmitError(null);
    try {
      const chart = await api.createQrChart({
        title: title.trim() || undefined,
        text,
        contentType,
        errorCorrection,
        moduleSize,
        quietZone,
        craft,
        leaveLightEmpty,
        darkHex,
        lightHex,
      });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
      void navigate({ to: '/charts/$chartId', params: { chartId: chart.id } }).catch(() => {});
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not create the QR chart.');
      setPending(false);
    }
  };

  const placeholder =
    contentType === 'url' ? 'example.com or https://…' : contentType === 'email' ? 'hello@example.com' : contentType === 'phone' ? '+1 555 010 1234' : 'Type anything…';

  return (
    <div className="grid lg:grid-cols-[1.08fr_1fr]">
      <div className="border-b border-line p-5 sm:p-7 lg:border-r lg:border-b-0">
        <div className="label">1 · What should the QR code contain?</div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['text', 'Text'],
              ['url', 'Website'],
              ['email', 'Email'],
              ['phone', 'Phone'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setContentType(value)}
              aria-pressed={contentType === value}
              className={cn(
                'rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                contentType === value ? 'border-ink bg-ink text-cream' : 'border-line bg-cream text-ink-soft hover:border-line-strong hover:bg-white hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-3">
          <label htmlFor="qr-content" className="label">
            {contentType === 'url' ? 'Website address' : contentType === 'email' ? 'Email address' : contentType === 'phone' ? 'Phone number' : 'Text'}
          </label>
          <textarea
            id="qr-content"
            className="input min-h-[84px] resize-y text-[13px]"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
            maxLength={2000}
          />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="qr-title" className="label">Chart title <span className="font-normal normal-case tracking-normal text-ink-soft/70">optional</span></label>
            <input id="qr-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Shop QR banner" maxLength={90} />
          </div>
          <div>
            <div className="label">Craft</div>
            <select className="input" value={craft} onChange={(e) => setCraft(e.target.value as CraftId)} aria-label="QR chart craft">
              {crafts.map((def) => (
                <option key={def.id} value={def.id}>
                  {def.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="qr-module-size" className="label">Stitches / module</label>
            <input
              id="qr-module-size"
              type="number"
              min={1}
              max={12}
              className="input px-3 py-2 text-sm font-semibold tabular-nums"
              value={moduleSize}
              onChange={(e) => setModuleSize(Math.max(1, Math.min(12, Math.trunc(Number(e.target.value) || 1))))}
            />
          </div>
          <div>
            <label htmlFor="qr-quiet-zone" className="label">Quiet zone</label>
            <input
              id="qr-quiet-zone"
              type="number"
              min={0}
              max={16}
              className="input px-3 py-2 text-sm font-semibold tabular-nums"
              value={quietZone}
              onChange={(e) => setQuietZone(Math.max(0, Math.min(16, Math.trunc(Number(e.target.value) || 0))))}
            />
          </div>
          <div>
            <label htmlFor="qr-ec" className="label">Error correction</label>
            <select id="qr-ec" className="input px-3 py-2 text-sm font-semibold" value={errorCorrection} onChange={(e) => setErrorCorrection(e.target.value as QrErrorCorrection)}>
              <option value="L">L · 7%</option>
              <option value="M">M · 15%</option>
              <option value="Q">Q · 25%</option>
              <option value="H">H · 30%</option>
            </select>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-xl border border-line bg-white/60 px-3 py-2 text-[12px] font-medium">
            <input type="checkbox" checked={leaveLightEmpty} onChange={(e) => setLeaveLightEmpty(e.target.checked)} className="h-4 w-4 accent-[#0f766e]" />
            Leave light modules as empty cells
          </label>
          <div className="flex items-center gap-2 rounded-xl border border-line bg-white/60 px-3 py-2">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-soft">
              Dark
              <input type="color" className="h-6 w-7 cursor-pointer rounded border border-line bg-transparent p-0.5" value={darkHex} onChange={(e) => setDarkHex(e.target.value)} />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-soft">
              Light
              <input type="color" className="h-6 w-7 cursor-pointer rounded border border-line bg-transparent p-0.5" value={lightHex} onChange={(e) => setLightHex(e.target.value)} />
            </label>
          </div>
        </div>

        <p className="mt-3 rounded-xl bg-paper/70 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
          Each QR module becomes a square of <span className="font-semibold text-ink">{moduleSize}</span> stitch{moduleSize === 1 ? '' : 'es'}. Larger modules are easier to stitch and scan on knitted or beaded fabric; keep the quiet zone clear for reliable scanning.
        </p>
        {submitError && <p className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{submitError}</p>}
      </div>

      <div className="flex flex-col p-5 sm:p-7">
        <div className="label">2 · Preview &amp; create</div>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-line bg-paper/40 p-5">
          {preview.matrix ? (
            <>
              <QrPreview modules={preview.matrix.modules} quietZone={quietZone} darkHex={darkHex} lightHex={lightHex} />
              <div className="text-center">
                <div className="text-[13px] font-semibold text-ink">
                  {preview.chart?.width} × {preview.chart?.height} stitches
                </div>
                <div className="mt-0.5 text-[11px] text-ink-soft">
                  QR version {preview.matrix.version} · {preview.matrix.size} modules · {errorCorrection} error correction
                </div>
                {preview.content && (
                  <div className="mt-1 max-w-[280px] truncate rounded-full bg-white/70 px-2.5 py-1 font-mono text-[10px] text-ink-soft">{preview.content}</div>
                )}
              </div>
            </>
          ) : preview.error ? (
            <div className="max-w-xs text-center text-xs leading-relaxed text-coral-dark">{preview.error}</div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center text-xs text-ink-soft">
              <QrCode className="h-10 w-10 text-ink-soft/40" />
              Type something to preview the QR code.
            </div>
          )}
        </div>
        <button type="button" onClick={() => void submit()} disabled={pending || !preview.matrix} className="btn btn-primary mt-4 w-full py-3 text-[15px]">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
          Create QR chart
          <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
        </button>
        <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-soft/80">
          Creates a normal editable chart · works with pattern check, Make mode, PDF / XLSX / DOCX export and agents.
        </p>
      </div>
    </div>
  );
}

function BlankChartForm({ crafts }: { crafts: CraftDef[] }) {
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
        void navigate({ to: '/charts/$chartId', params: { chartId: chart.id } }).catch(() => {});
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Could not create the chart.');
      }
    },
  });

  return (
    <form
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
                      <div className="flex flex-wrap items-center gap-1">
                        {def.defaultPalette.slice(0, 7).map((c) => (
                          <span key={c.id} className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-black/10" style={{ background: c.hex }} />
                        ))}
                        <span className="ml-0.5 text-[10px] font-medium text-ink-soft/80">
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
