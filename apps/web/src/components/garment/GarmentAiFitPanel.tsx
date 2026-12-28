import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { ChartRecord, GarmentLayoutState } from '@stitchgrid/core';
import { api } from '@/lib/api';
import {
  composeGarmentStudio,
  ribStitchMultiple,
  type ComposedGarmentResult,
} from '@/lib/garmentStudio';
import { cn } from '@/lib/utils';

export interface AiFitProposal {
  summary: string;
  changes: string[];
  layout: GarmentLayoutState;
  skippedLockedIds: string[];
}

interface GarmentAiFitPanelProps {
  layout: GarmentLayoutState;
  composed: ComposedGarmentResult;
  primaryDoc: ChartRecord;
  sourcesById: Record<string, ChartRecord>;
  isPreviewing: boolean;
  onSetPreviewLayout: (next: GarmentLayoutState | null) => void;
  onApplyLayout: (next: GarmentLayoutState) => void;
}

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Fix warnings',
    prompt:
      'Fix all active warnings (clipping, crown/shaping overlaps, and ribbing multiple) while keeping motif proportions natural and minimal changes.',
  },
  {
    label: 'Yoke band',
    prompt:
      'Arrange the visible motif as a balanced horizontal yoke band across the upper chest/body, choosing clean repeat spacing and staying clear of shaping and ribbing.',
  },
  {
    label: 'Center & balance',
    prompt:
      'Center and proportionally size the visible motifs inside the main body area with comfortable margins away from the ribbing and top edge.',
  },
];

export function GarmentAiFitPanel({
  layout,
  composed,
  primaryDoc,
  sourcesById,
  isPreviewing,
  onSetPreviewLayout,
  onApplyLayout,
}: GarmentAiFitPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AiFitProposal | null>(null);

  const canRun = layout.motifs.length > 0 && !loading;

  const proposalComposed = useMemo(() => {
    if (!proposal) return null;
    return composeGarmentStudio(proposal.layout, primaryDoc, sourcesById);
  }, [proposal, primaryDoc, sourcesById]);

  const motifChanges = useMemo(() => {
    if (!proposal) return [];
    const diffs: Array<{ id: string; label: string; before: string; after: string }> = [];
    for (const nextM of proposal.layout.motifs) {
      const prevM = layout.motifs.find((m) => m.id === nextM.id);
      if (!prevM) continue;
      const changed =
        prevM.col !== nextM.col ||
        prevM.row !== nextM.row ||
        prevM.widthStitches !== nextM.widthStitches ||
        prevM.heightRounds !== nextM.heightRounds ||
        prevM.repeatX !== nextM.repeatX ||
        prevM.gapCols !== nextM.gapCols ||
        prevM.flipX !== nextM.flipX ||
        prevM.flipY !== nextM.flipY;
      if (!changed) continue;
      diffs.push({
        id: nextM.id,
        label: nextM.label,
        before: `c${prevM.col} r${prevM.row} · ${prevM.widthStitches}×${prevM.heightRounds}${prevM.repeatX > 1 ? ` ×${prevM.repeatX}` : ''}`,
        after: `c${nextM.col} r${nextM.row} · ${nextM.widthStitches}×${nextM.heightRounds}${nextM.repeatX > 1 ? ` ×${nextM.repeatX}` : ''}`,
      });
    }
    return diffs;
  }, [proposal, layout.motifs]);

  const runAiFit = async (overridePrompt?: string) => {
    const goal = (overridePrompt ?? prompt).trim();
    if (!goal) {
      setError('Describe how you want the pattern to fit, or pick a quick action.');
      return;
    }
    if (overridePrompt) setPrompt(overridePrompt);
    setLoading(true);
    setError(null);
    setProposal(null);
    onSetPreviewLayout(null);

    try {
      const { grid, warnings, maxFloat } = composed;
      const ribMultiple = ribStitchMultiple(layout.rib.type);
      const motifsMeta = layout.motifs.map((m) => {
        const src = sourcesById[m.sourceChartId] ?? (m.sourceChartId === primaryDoc.id ? primaryDoc : null);
        const sw = src?.width ?? m.widthStitches;
        const sh = src?.height ?? m.heightRounds;
        return {
          id: m.id,
          label: m.label,
          sourceWidth: sw,
          sourceHeight: sh,
          sourceAspect: Math.round((sw / Math.max(1, sh)) * 1000) / 1000,
        };
      });

      const result = await api.garmentAiFit({
        prompt: goal,
        layout,
        context: {
          cols: grid.cols,
          rows: grid.rows,
          plannedCols: grid.plannedCols,
          plannedRows: grid.plannedRows,
          actualWidthCm: grid.actualWidthCm,
          actualHeightCm: grid.actualHeightCm,
          targetWidthCm: grid.targetWidthCm,
          targetHeightCm: grid.targetHeightCm,
          cellAspect: grid.cellAspect,
          crownRounds: grid.crownRounds,
          ribMultiple,
          ribStartRow: Math.max(0, grid.rows - layout.rib.rows),
          maxFloat,
          floatThreshold: layout.floatThreshold,
          sweaterGuides: grid.sweaterGuides
            ? {
                construction: grid.sweaterGuides.construction,
                neckLeftCol: grid.sweaterGuides.neckLeftCol,
                neckRightCol: grid.sweaterGuides.neckRightCol,
                neckDepthRows: grid.sweaterGuides.neckDepthRows,
                armholeInsetCols: grid.sweaterGuides.armholeInsetCols,
                armholeBottomRow: grid.sweaterGuides.armholeBottomRow,
                yokeBottomRow: grid.sweaterGuides.yokeBottomRow,
                yokeDecreaseRows: grid.sweaterGuides.yokeDecreaseRows,
              }
            : null,
          warnings: warnings.map((w) => ({
            id: w.id,
            kind: w.kind,
            severity: w.severity,
            title: w.title,
            detail: w.detail,
            ...(w.motifId ? { motifId: w.motifId } : {}),
          })),
          motifsMeta,
        },
      });

      setProposal(result);
      onSetPreviewLayout(result.layout);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Fit failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = () => {
    if (!proposal) return;
    onApplyLayout(proposal.layout);
    onSetPreviewLayout(null);
    setProposal(null);
    setError(null);
  };

  const handleDiscard = () => {
    onSetPreviewLayout(null);
    setProposal(null);
  };

  const warnBefore = composed.warnings.filter((w) => w.severity === 'warn').length;
  const warnAfter = proposalComposed?.warnings.filter((w) => w.severity === 'warn').length ?? warnBefore;

  return (
    <div className="space-y-3 bg-[#f3f9f8] px-4 pb-4 pt-2">
      {layout.motifs.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-[#667085]">
          Add a motif on the left rail first, then describe how you want it fitted onto the garment.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.label}
                type="button"
                disabled={!canRun}
                onClick={() => void runAiFit(qp.prompt)}
                className="inline-flex items-center gap-1 rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[11px] font-medium text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56] disabled:opacity-50 whitespace-nowrap"
              >
                {qp.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void runAiFit();
                }
              }}
              rows={2}
              maxLength={600}
              placeholder="e.g. Fit neatly below the crown, or turn into a seamless band..."
              className="w-full resize-none rounded-lg border border-[#dce1e8] bg-white px-2.5 py-2 text-[11.5px] leading-relaxed text-[#161e24] placeholder:text-[#8c95a3] outline-none focus:border-[#22736c]"
              aria-label="Describe how to fit the pattern"
            />
            <button
              type="button"
              onClick={() => void runAiFit()}
              disabled={!canRun || !prompt.trim()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#22736c] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#1b5c56] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Fitting pattern…
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Suggest fit
                </>
              )}
            </button>
          </div>
        </>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#f0c7be] bg-[#fef3f0] px-2.5 py-2 text-[11px] leading-relaxed text-[#8f2d18]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#b43d22]" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[#8f2d18]/70 hover:text-[#8f2d18]"
            aria-label="Dismiss AI Fit error"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {proposal && proposalComposed && (
        <div className="space-y-2.5 rounded-lg border border-[#cbe3df] bg-white p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11.5px] font-medium leading-snug text-[#161e24]">{proposal.summary}</p>
            <button
              type="button"
              onClick={() => onSetPreviewLayout(isPreviewing ? null : proposal.layout)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold transition whitespace-nowrap',
                isPreviewing
                  ? 'border-[#22736c] bg-[#f0f7f6] text-[#1b5c56]'
                  : 'border-[#dce1e8] bg-white text-[#667085] hover:text-[#161e24]',
              )}
              title={isPreviewing ? 'Showing proposed layout on canvas' : 'Show proposed layout on canvas'}
            >
              {isPreviewing ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              {isPreviewing ? 'Previewing' : 'Preview'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-md bg-[#f6f7f9] px-2.5 py-1.5 text-[11px] tabular-nums">
            <span className="text-[#667085]">Warnings</span>
            <span className="font-semibold text-[#161e24]">
              {warnBefore} →{' '}
              <span className={warnAfter < warnBefore ? 'text-[#22736c]' : warnAfter > warnBefore ? 'text-[#b43d22]' : ''}>
                {warnAfter}
              </span>
            </span>
          </div>

          {proposal.changes.length > 0 && (
            <ul className="space-y-1 text-[11px] leading-snug text-[#475467]">
              {proposal.changes.map((c, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#22736c]" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          )}

          {motifChanges.length > 0 && (
            <div className="space-y-1 border-t border-[#e4e7ec] pt-2 text-[10.5px] tabular-nums">
              {motifChanges.map((d) => (
                <div key={d.id} className="flex flex-col gap-0.5">
                  <span className="truncate font-semibold text-[#161e24]">{d.label}</span>
                  <span className="text-[#667085]">
                    {d.before} → <span className="font-medium text-[#1b5c56]">{d.after}</span>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={handleDiscard}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[#dce1e8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#475467] transition hover:bg-[#f6f7f9] hover:text-[#161e24]"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-[#22736c] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#1b5c56]"
            >
              <Check className="h-3.5 w-3.5" />
              Apply fit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
