import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_KNIT_SHADER_PARAMS,
  KNIT_PARAM_BOUNDS,
  type KnitCalibrationProfile,
  type KnitSampleRecord,
  type KnitShaderParams,
} from '@stitchgrid/core';
import { AnimatedDialog } from '@/components/AnimatedDialog';
import { SmoothCollapse } from '@/components/SmoothCollapse';
import { api } from '@/lib/api';
import {
  renderStockinetteGridCanvas,
  setActiveKnitCalibration,
} from '@/lib/knitTile';
import { cn } from '@/lib/utils';

interface KnitCalibrationModalProps {
  open: boolean;
  onClose: () => void;
}

const SWATCH_COLORS = ['#efe6d6', '#263850', '#c8553d'];
// 8×5 macro colorwork stockinette swatch so twist, sheen, fuzz, and valley depth are easy to compare
const SWATCH_GRID: number[][] = [
  [0, 0, 1, 0, 0, 1, 0, 0],
  [0, 1, 2, 1, 1, 2, 1, 0],
  [1, 2, 0, 2, 2, 0, 2, 1],
  [0, 1, 2, 1, 1, 2, 1, 0],
  [1, 1, 1, 1, 1, 1, 1, 1],
];

const DELTA_METRICS: Array<{ key: keyof KnitShaderParams; label: string }> = [
  { key: 'legRadius', label: 'Thickness' },
  { key: 'plyCount', label: 'Twist' },
  { key: 'aoStrength', label: 'Relief' },
  { key: 'valleyDarkness', label: 'Valleys' },
  { key: 'fuzzCount', label: 'Fuzz' },
  { key: 'rimSheen', label: 'Sheen' },
  { key: 'stitchAspect', label: 'Aspect' },
];

const PARAM_LABELS: Array<{
  key: keyof KnitShaderParams;
  label: string;
  step: number;
  hint: string;
}> = [
  { key: 'legRadius', label: 'Yarn thickness', step: 0.005, hint: 'Plumpness of each stitch leg' },
  { key: 'plyCount', label: 'Ply twist', step: 0.05, hint: 'Visible helical strand turns per leg' },
  { key: 'aoStrength', label: 'Crevice shadow', step: 0.02, hint: 'Depth between interlocking V-loops' },
  { key: 'valleyDarkness', label: 'Valley depth', step: 0.02, hint: 'Shadow trough behind stitch columns' },
  { key: 'highlightStrength', label: 'Matte highlight', step: 0.01, hint: 'Top wool crown brightness' },
  { key: 'rimSheen', label: 'Fiber sheen', step: 0.01, hint: 'Soft grazing wool halo light' },
  { key: 'fuzzCount', label: 'Halo fuzz density', step: 1, hint: 'Loose wool fibers per leg' },
  { key: 'fuzzLength', label: 'Halo fuzz length', step: 0.01, hint: 'Length of wispy yarn fibers' },
  { key: 'heatherAmount', label: 'Heather variation', step: 0.005, hint: 'Natural dye-lot shift per stitch' },
  { key: 'colorworkBleed', label: 'Colorwork bleed', step: 0.01, hint: 'Soft fuzz overlap between colors' },
  { key: 'jitter', label: 'Hand-knit jitter', step: 0.002, hint: 'Organic tension irregularity' },
];

function SwatchCanvas({
  params,
  label,
  badge,
}: {
  params: KnitShaderParams;
  label: string;
  badge?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    const cols = SWATCH_GRID[0]!.length;
    const rows = SWATCH_GRID.length;
    const pw = 34;
    const ph = Math.max(26, Math.round(pw * params.stitchAspect));
    const rendered = renderStockinetteGridCanvas(
      cols,
      rows,
      pw,
      ph,
      (r, c) => SWATCH_COLORS[SWATCH_GRID[r]?.[c] ?? 0] ?? '#efe6d6',
      SWATCH_COLORS[0]!,
      'merino',
      params,
    );
    target.width = rendered.width;
    target.height = rendered.height;
    const ctx = target.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(rendered, 0, 0);
    }
  }, [params]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#161e24]">{label}</span>
        {badge && <span className="text-[10.5px] font-medium text-[#22736c]">{badge}</span>}
      </div>
      <div className="overflow-hidden rounded-lg border border-[#e4e7ec] bg-[#eef0f3]">
        <canvas
          ref={ref}
          className="block h-auto w-full"
          aria-label={`${label} stockinette swatch preview`}
        />
      </div>
    </div>
  );
}

export function KnitCalibrationModal({ open, onClose }: KnitCalibrationModalProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const calQuery = useQuery({
    queryKey: ['knit-calibration'],
    queryFn: api.getKnitCalibration,
    enabled: open,
  });

  const [draftParams, setDraftParams] = useState<KnitShaderParams>(DEFAULT_KNIT_SHADER_PARAMS);
  const [paramsDirty, setParamsDirty] = useState(false);
  const [showSliders, setShowSliders] = useState(false);
  const [showApiHint, setShowApiHint] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const profile: KnitCalibrationProfile | null = calQuery.data?.profile ?? null;
  const samples: KnitSampleRecord[] = calQuery.data?.samples ?? [];

  useEffect(() => {
    if (!profile) return;
    setDraftParams(profile.params);
    setParamsDirty(false);
  }, [profile?.updatedAt, profile?.mode]);

  const applyServerSnapshot = (data: { profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }) => {
    queryClient.setQueryData(['knit-calibration'], data);
    setActiveKnitCalibration(data.profile.mode === 'calibrated' ? data.profile.params : null);
    setDraftParams(data.profile.params);
    setParamsDirty(false);
  };

  const toggleSampleMut = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.updateKnitSample(id, { enabled }),
    onSuccess: applyServerSnapshot,
    onError: (err) => setUploadError(err instanceof Error ? err.message : 'Could not update sample.'),
  });

  const deleteSampleMut = useMutation({
    mutationFn: (id: string) => api.deleteKnitSample(id),
    onSuccess: applyServerSnapshot,
    onError: (err) => setUploadError(err instanceof Error ? err.message : 'Could not delete sample.'),
  });

  const saveProfileMut = useMutation({
    mutationFn: api.updateKnitCalibration,
    onSuccess: applyServerSnapshot,
    onError: (err) => setUploadError(err instanceof Error ? err.message : 'Could not save calibration.'),
  });

  const resetMut = useMutation({
    mutationFn: api.resetKnitCalibration,
    onSuccess: applyServerSnapshot,
    onError: (err) => setUploadError(err instanceof Error ? err.message : 'Could not reset calibration.'),
  });

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif)$/i.test(f.name));
    if (files.length === 0) {
      setUploadError('Please choose JPEG, PNG, or WebP knitwear photos.');
      return;
    }
    setUploadError(null);
    setUploadingCount(files.length);
    let lastError: string | null = null;
    for (const file of files) {
      try {
        const res = await api.uploadKnitSample(file, file.name.replace(/\.[^.]+$/, ''));
        applyServerSnapshot(res);
      } catch (err) {
        lastError = err instanceof Error ? err.message : `Failed to analyze ${file.name}.`;
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
    if (lastError) setUploadError(lastError);
  };

  const avgQuality = useMemo(() => {
    const active = samples.filter((s) => s.enabled);
    if (active.length === 0) return null;
    return Math.round(active.reduce((sum, s) => sum + s.metrics.qualityScore, 0) / active.length);
  }, [samples]);

  const isCalibrated = profile?.mode === 'calibrated';

  return (
    <AnimatedDialog
      open={open}
      onClose={onClose}
      backdropClassName="bg-[#161e24]/45 backdrop-blur-[2px]"
      panelClassName="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#e4e7ec] bg-white shadow-[0_24px_64px_rgba(16,24,40,0.22)]"
      aria-label="Stockinette stitch calibration"
    >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#e4e7ec] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#161e24]">
              Stockinette stitch calibration
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Upload real stockinette &amp; colorwork photos to tune the live knit preview shader app-wide.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#667085] transition hover:bg-[#eef0f3] hover:text-[#161e24]"
            aria-label="Close calibration modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="thin-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Side-by-side live comparison */}
          <div className="space-y-2.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <SwatchCanvas
                params={DEFAULT_KNIT_SHADER_PARAMS}
                label="Built-in shader"
                badge={!isCalibrated && !paramsDirty ? 'Active' : undefined}
              />
              <SwatchCanvas
                params={draftParams}
                label="Calibrated shader"
                badge={
                  paramsDirty
                    ? 'Unsaved edits'
                    : isCalibrated
                      ? `Active · ${profile?.enabledSampleCount ?? 0} photo${profile?.enabledSampleCount === 1 ? '' : 's'}${avgQuality ? ` · ${avgQuality}% fit` : ''}`
                      : 'Not trained yet'
                }
              />
            </div>
            {(isCalibrated || paramsDirty) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[#e4e7ec] bg-[#fafbfc] px-3 py-2 text-[10.5px] text-[#475467] tabular-nums">
                <span className="font-semibold text-[#161e24]">vs built-in:</span>
                {DELTA_METRICS.map(({ key, label }) => {
                  const base = DEFAULT_KNIT_SHADER_PARAMS[key];
                  const next = draftParams[key];
                  if (key === 'stitchAspect') {
                    return (
                      <span key={key}>
                        {label}{' '}
                        <strong className="font-semibold text-[#161e24]">{next.toFixed(2)}</strong>
                      </span>
                    );
                  }
                  const pct = base > 0 ? Math.round(((next - base) / base) * 100) : 0;
                  const sign = pct > 0 ? '+' : '';
                  return (
                    <span key={key}>
                      {label}{' '}
                      <strong
                        className={cn(
                          'font-semibold',
                          Math.abs(pct) < 3 ? 'text-[#667085]' : pct > 0 ? 'text-[#1b5c56]' : 'text-[#8a5229]',
                        )}
                      >
                        {sign}
                        {pct}%
                      </strong>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dropzone upload */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
            }}
            className={cn(
              'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-center transition',
              dragOver
                ? 'border-[#22736c] bg-[#f0f7f6]'
                : 'border-[#cbd2dc] bg-[#fafbfc] hover:border-[#22736c]/60',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {uploadingCount > 0 ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1b5c56]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing {uploadingCount} photo{uploadingCount === 1 ? '' : 's'}…
              </div>
            ) : (
              <>
                <Upload className="h-5 w-5 text-[#22736c]" />
                <div className="text-xs font-semibold text-[#161e24]">
                  Drop stockinette close-up photos here, or{' '}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[#22736c] hover:underline"
                  >
                    browse files
                  </button>
                </div>
                <p className="max-w-md text-[11px] text-[#667085]">
                  Best results: a tight, straight-on close-up showing <strong>6–20 stitches across</strong> (~600–1600 px, JPEG/PNG/WebP, min 64×64, max 10 MB). Avoid full-sweater photos from far away.
                </p>
              </>
            )}
          </div>

          {uploadError && (
            <div className="rounded-lg border border-[#f2c6bc] bg-[#fef3f0] px-3 py-2 text-xs font-medium text-[#b43d22]">
              {uploadError}
            </div>
          )}

          {/* Training sample library */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[12px] font-semibold text-[#161e24]">
                Training photos ({samples.length})
              </h3>
              {samples.length > 0 && (
                <button
                  type="button"
                  disabled={saveProfileMut.isPending}
                  onClick={() => saveProfileMut.mutate({ retrain: true })}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#22736c] hover:underline disabled:opacity-40"
                >
                  <RefreshCw className="h-3 w-3" /> Retrain from photos
                </button>
              )}
            </div>

            {calQuery.isPending ? (
              <div className="flex items-center gap-2 py-3 text-xs text-[#667085]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading training library…
              </div>
            ) : samples.length === 0 ? (
              <p className="rounded-lg border border-[#e4e7ec] bg-[#fafbfc] px-3 py-3 text-xs text-[#667085]">
                No photos ingested yet. Upload 2–5 stockinette swatches (plain light yarn + colorwork close-ups) to automatically calibrate the shader.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {samples.map((s) => (
                  <div
                    key={s.id}
                    className={cn(
                      'flex items-center gap-2.5 rounded-xl border p-2 transition',
                      s.enabled ? 'border-[#e4e7ec] bg-white' : 'border-[#e4e7ec] bg-[#f4f5f7] opacity-65',
                    )}
                  >
                    <img
                      src={s.thumbnailDataUrl}
                      alt={s.label}
                      className="h-12 w-12 shrink-0 rounded-lg border border-black/10 object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#161e24]">{s.label}</div>
                      <div className="text-[10.5px] text-[#667085] tabular-nums">
                        {s.metrics.detectedCols && s.metrics.detectedRows
                          ? `${s.metrics.detectedCols}×${s.metrics.detectedRows} st · `
                          : ''}
                        {s.metrics.aspectRatio ? `aspect ${s.metrics.aspectRatio} · ` : ''}
                        {s.metrics.qualityScore}% fit
                        {!s.metrics.stitchPitchPxX && (
                          <span className="ml-1.5 font-medium text-[#b45309]">· crop closer</span>
                        )}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={(e) => toggleSampleMut.mutate({ id: s.id, enabled: e.target.checked })}
                      className="h-4 w-4 shrink-0 cursor-pointer accent-[#22736c]"
                      title="Include this photo in training"
                      aria-label={`Include ${s.label} in training`}
                    />
                    <button
                      type="button"
                      disabled={deleteSampleMut.isPending}
                      onClick={() => deleteSampleMut.mutate(s.id)}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#667085] transition hover:bg-[#fef3f0] hover:text-[#b43d22]"
                      title="Remove sample"
                      aria-label={`Remove ${s.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fine-tune extracted shader parameters */}
          <div className="border-t border-[#e4e7ec] pt-3">
            <button
              type="button"
              onClick={() => setShowSliders((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-[#161e24]"
              aria-expanded={showSliders}
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#22736c]" />
                Fine-tune shader parameters
              </span>
              {showSliders ? <ChevronUp className="h-4 w-4 text-[#667085]" /> : <ChevronDown className="h-4 w-4 text-[#667085]" />}
            </button>
            <SmoothCollapse open={showSliders}>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {PARAM_LABELS.map(({ key, label, step, hint }) => {
                  const { min, max } = KNIT_PARAM_BOUNDS[key];
                  const val = draftParams[key];
                  return (
                    <label key={key} className="block space-y-1" title={hint}>
                      <div className="flex items-baseline justify-between text-[11px]">
                        <span className="font-medium text-[#475467]">{label}</span>
                        <span className="font-semibold text-[#161e24] tabular-nums">
                          {key === 'fuzzCount' ? Math.round(val) : val.toFixed(3)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={val}
                        onChange={(e) => {
                          const nextVal = Number(e.target.value);
                          setDraftParams((prev) => ({ ...prev, [key]: nextVal }));
                          setParamsDirty(true);
                        }}
                        className="w-full cursor-pointer accent-[#22736c]"
                      />
                    </label>
                  );
                })}
              </div>
            </SmoothCollapse>
          </div>

          {/* API batch ingest hint */}
          <div className="border-t border-[#e4e7ec] pt-3">
            <button
              type="button"
              onClick={() => setShowApiHint((v) => !v)}
              className="flex w-full items-center justify-between text-[11px] font-semibold text-[#667085] hover:text-[#161e24]"
              aria-expanded={showApiHint}
            >
              <span>Batch upload via backend API</span>
              {showApiHint ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            <SmoothCollapse open={showApiHint}>
              <div className="mt-2 space-y-1 rounded-lg border border-[#e4e7ec] bg-[#fafbfc] p-3 text-[11px] text-[#475467]">
                <p>
                  Send photos directly to <code className="rounded bg-[#eef0f3] px-1 py-0.5 font-mono text-[10.5px]">POST /api/knit-calibration/samples</code> using multipart field <code className="font-mono text-[10.5px]">file</code> or JSON <code className="font-mono text-[10.5px]">&#123; image, label &#125;</code>.
                </p>
                <p className="text-[#667085]">
                  Reads are served from <code className="font-mono text-[10.5px]">GET /api/knit-calibration</code> and apply globally across the app.
                </p>
              </div>
            </SmoothCollapse>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e7ec] bg-[#fafbfc] px-5 py-3">
          <button
            type="button"
            disabled={resetMut.isPending || (!isCalibrated && !paramsDirty)}
            onClick={() => resetMut.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white px-3 py-1.5 text-xs font-semibold text-[#475467] transition hover:border-[#b8c0cc] hover:text-[#161e24] disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset to default
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#475467] transition hover:bg-[#eef0f3] hover:text-[#161e24]"
            >
              Close
            </button>
            {paramsDirty && (
              <button
                type="button"
                disabled={saveProfileMut.isPending}
                onClick={() =>
                  saveProfileMut.mutate({ mode: 'calibrated', params: draftParams })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#22736c] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1b5c56] disabled:opacity-50"
              >
                {saveProfileMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Apply to live preview
              </button>
            )}
          </div>
        </div>
    </AnimatedDialog>
  );
}
