import { useState } from 'react';
import { useHotkey } from '@tanstack/react-hotkeys';
import {
  AlertTriangle,
  BoxSelect,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Layers,
  ScanSearch,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { REPEAT_TRANSFORM_LABELS, type RepeatCopy, type RepeatDetectionResult } from '@stitchgrid/core';
import type { FindRepeatsReport, RepeatCandidate, RepeatCandidateKind, RepeatLayerSummary } from '@/lib/repeat-finder';
import { cn } from '@/lib/utils';

interface RepeatSplitDialogProps {
  open: boolean;
  detection: RepeatDetectionResult | null;
  onClose: () => void;
  onSplit: () => void;
  /** Enhanced multi-candidate report (optional for backward compatibility). */
  report?: FindRepeatsReport | null;
  selectedCandidateId?: string | null;
  onSelectCandidate?: (id: string) => void;
  layerSummaries?: RepeatLayerSummary[];
  targetLayerId?: string;
  onSelectLayer?: (layerId: string) => void;
  hasSelection?: boolean;
  scope?: 'layer' | 'selection';
  onScopeChange?: (scope: 'layer' | 'selection') => void;
  allowTransforms?: boolean;
  onAllowTransformsChange?: (v: boolean) => void;
  ignoreBackground?: boolean;
  onIgnoreBackgroundChange?: (v: boolean) => void;
  minPartialFraction?: number;
  onMinPartialFractionChange?: (v: number) => void;
  minSimilarity?: number;
  onMinSimilarityChange?: (v: number) => void;
  hoveredCopyIndex?: number | null;
  onHoverCopy?: (index: number | null) => void;
  onSelectMotif?: (copy: RepeatCopy) => void;
}

const KIND_BADGE: Record<RepeatCandidateKind, { label: string; className: string }> = {
  exact: { label: 'Exact', className: 'border-teal/30 bg-teal-soft text-teal-dark' },
  brick: { label: 'Brick', className: 'border-[#3a6ea5]/30 bg-[#eef4fb] text-[#284f79]' },
  'half-drop': { label: 'Half-drop', className: 'border-[#3a6ea5]/30 bg-[#eef4fb] text-[#284f79]' },
  band: { label: 'Band', className: 'border-teal/35 bg-[#e7f4f2] text-[#0f5c56]' },
  symmetry: { label: 'Mirror L↔R', className: 'border-[#6d5bd0]/30 bg-[#f3f1fc] text-[#4e3fa0]' },
  scattered: { label: 'Free-placed', className: 'border-[#6d5bd0]/30 bg-[#f3f1fc] text-[#4e3fa0]' },
  near: { label: 'Near match', className: 'border-coral/35 bg-coral-soft text-coral-dark' },
};

export function RepeatSplitDialog({
  open,
  detection,
  onClose,
  onSplit,
  report = null,
  selectedCandidateId = null,
  onSelectCandidate,
  layerSummaries = [],
  targetLayerId,
  onSelectLayer,
  hasSelection = false,
  scope = 'layer',
  onScopeChange,
  allowTransforms = true,
  onAllowTransformsChange,
  ignoreBackground = false,
  onIgnoreBackgroundChange,
  minPartialFraction = 0.5,
  onMinPartialFractionChange,
  minSimilarity = 1,
  onMinSimilarityChange,
  hoveredCopyIndex = null,
  onHoverCopy,
  onSelectMotif,
}: RepeatSplitDialogProps) {
  const [optionsOpen, setOptionsOpen] = useState(false);

  useHotkey('Escape', onClose, { enabled: open });

  if (!open) return null;

  const isEnhanced = Boolean(report);
  const candidates = report?.candidates ?? [];
  const activeCandidate: RepeatCandidate | null =
    candidates.find((c) => c.id === selectedCandidateId) ?? candidates[0] ?? null;

  // Fall back to legacy `detection` when no enhanced report is supplied.
  const m = activeCandidate?.match ?? detection?.match ?? null;
  const layerName = report?.layerName ?? detection?.layerName ?? 'Active layer';
  const splittable = activeCandidate ? activeCandidate.splittable : Boolean(detection?.splittable);
  const splitReason = activeCandidate ? activeCandidate.splitReason : (detection?.splitReason ?? null);
  const transformed = m ? m.copies.filter((c) => c.transform !== 'identity') : [];
  const clipped = m ? m.copies.filter((c) => c.clipped) : [];
  const visibleCopies = m ? m.copies.slice(0, 64) : [];
  const otherLayersWithRepeats = layerSummaries.filter((l) => l.hasRepeat && l.id !== (targetLayerId ?? report?.layerId));
  const bgAvailable = Boolean(report?.backgroundColorIndex != null);
  const hasCustomOptions = !allowTransforms || ignoreBackground || minPartialFraction !== 0.5 || minSimilarity < 1;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/15 backdrop-blur-[1px]" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Repeating pattern"
        className="animate-slide-in-right relative flex h-full w-full max-w-[500px] flex-col border-l border-line bg-cream shadow-pop"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <ScanSearch className="h-3.5 w-3.5" /> Repeating pattern
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">
              {m ? 'Review & split into layers' : 'Find repeating pattern'}
            </h2>
            <p className="mt-0.5 text-xs text-ink-soft">
              Layer “{layerName}”
              {m ? ` · ${m.copies.length} copies of a ${m.motifCols} × ${m.motifRows} motif` : ' · scan options & layer picker'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close repeating pattern dialog">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope, Layer & Options controls */}
        {isEnhanced && (
          <div className="space-y-2 border-b border-line bg-paper/45 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {layerSummaries.length > 1 && onSelectLayer && (
                <select
                  value={targetLayerId ?? report?.layerId ?? ''}
                  onChange={(e) => onSelectLayer(e.target.value)}
                  aria-label="Layer to scan"
                  className="min-w-0 flex-1 rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-xs font-semibold text-ink outline-none focus:border-teal focus:ring-2 focus:ring-teal/20 cursor-pointer"
                >
                  {layerSummaries.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.hasRepeat
                        ? ` · ${l.copyCount} ${l.bestKind === 'band' ? (l.copyCount === 1 ? 'band' : 'bands') : 'copies'}`
                        : ''}
                      {l.locked ? ' (locked)' : !l.visible ? ' (hidden)' : ''}
                    </option>
                  ))}
                </select>
              )}

              {hasSelection && onScopeChange && (
                <div className="inline-flex rounded-lg border border-line bg-white p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => onScopeChange('layer')}
                    className={cn(
                      'rounded-md px-2 py-1 transition cursor-pointer',
                      scope === 'layer' ? 'bg-forest text-cream' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    Whole layer
                  </button>
                  <button
                    type="button"
                    onClick={() => onScopeChange('selection')}
                    className={cn(
                      'rounded-md px-2 py-1 transition cursor-pointer',
                      scope === 'selection' ? 'bg-forest text-cream' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    Selection
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setOptionsOpen((v) => !v)}
                aria-expanded={optionsOpen}
                className={cn(
                  'ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition cursor-pointer',
                  optionsOpen || hasCustomOptions
                    ? 'border-teal/40 bg-teal-soft text-teal-dark'
                    : 'border-line bg-white text-ink-soft hover:border-line-strong hover:text-ink',
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Options
                {optionsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>

            {optionsOpen && (
              <div className="space-y-2.5 rounded-xl border border-line bg-white/85 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {onAllowTransformsChange && (
                    <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={allowTransforms}
                        onChange={(e) => onAllowTransformsChange(e.target.checked)}
                        className="h-3.5 w-3.5 accent-teal"
                      />
                      Allow mirrored &amp; rotated
                    </label>
                  )}

                  {onIgnoreBackgroundChange && (
                    <label
                      className={cn(
                        'inline-flex items-center gap-2 font-medium',
                        bgAvailable ? 'cursor-pointer text-ink' : 'text-ink-soft/60',
                      )}
                      title={
                        bgAvailable
                          ? `Mask out dominant color “${report?.backgroundColorName ?? 'background'}”`
                          : 'No dominant solid background color detected'
                      }
                    >
                      <input
                        type="checkbox"
                        disabled={!bgAvailable && !ignoreBackground}
                        checked={ignoreBackground}
                        onChange={(e) => onIgnoreBackgroundChange(e.target.checked)}
                        className="h-3.5 w-3.5 accent-teal disabled:cursor-not-allowed"
                      />
                      <span>Ignore background</span>
                      {bgAvailable && report?.backgroundColorHex && (
                        <span
                          className="inline-block h-3 w-3 rounded-[3px] border border-black/20"
                          style={{ backgroundColor: report.backgroundColorHex }}
                          title={report.backgroundColorName ?? ''}
                        />
                      )}
                    </label>
                  )}
                </div>

                {onMinSimilarityChange && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink-soft">Match strictness</span>
                    <div className="inline-flex rounded-lg border border-line bg-cream p-0.5 text-[11px] font-semibold">
                      {[
                        { label: 'Exact', val: 1 },
                        { label: '95%', val: 0.95 },
                        { label: '90%', val: 0.9 },
                        { label: '85%', val: 0.85 },
                      ].map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => onMinSimilarityChange(opt.val)}
                          className={cn(
                            'rounded-md px-2 py-0.5 transition cursor-pointer tabular-nums',
                            minSimilarity === opt.val ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onMinPartialFractionChange && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink-soft">Clipped edge copy</span>
                    <div className="inline-flex rounded-lg border border-line bg-cream p-0.5 text-[11px] font-semibold">
                      {[
                        { label: '25%+', val: 0.25 },
                        { label: '50%+', val: 0.5 },
                        { label: '75%+', val: 0.75 },
                        { label: 'Full', val: 1 },
                      ].map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => onMinPartialFractionChange(opt.val)}
                          className={cn(
                            'rounded-md px-2 py-0.5 transition cursor-pointer tabular-nums',
                            minPartialFraction === opt.val ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="thin-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!m ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-dashed border-line-strong bg-white/70 p-5 text-center">
                <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-paper text-ink-soft">
                  <ScanSearch className="h-5 w-5" />
                </span>
                <p className="mt-2.5 font-display text-lg font-semibold text-ink">No repeating pattern found</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                  We checked exact grids, mirrored/rotated repeats, staggered brick &amp; half-drop layouts, horizontal bands, mirror symmetry, and free-placed motifs on “{layerName}”.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {bgAvailable && !ignoreBackground && onIgnoreBackgroundChange && (
                    <button
                      type="button"
                      onClick={() => onIgnoreBackgroundChange(true)}
                      className="btn btn-outline px-3 py-1.5 text-xs"
                    >
                      Ignore background
                      {report?.backgroundColorHex && (
                        <span
                          className="inline-block h-3 w-3 rounded-[3px] border border-black/20"
                          style={{ backgroundColor: report.backgroundColorHex }}
                        />
                      )}
                    </button>
                  )}
                  {minSimilarity === 1 && onMinSimilarityChange && (
                    <button
                      type="button"
                      onClick={() => {
                        setOptionsOpen(true);
                        onMinSimilarityChange(0.9);
                      }}
                      className="btn btn-outline px-3 py-1.5 text-xs"
                    >
                      Find near matches (90%)
                    </button>
                  )}
                  {!allowTransforms && onAllowTransformsChange && (
                    <button
                      type="button"
                      onClick={() => onAllowTransformsChange(true)}
                      className="btn btn-outline px-3 py-1.5 text-xs"
                    >
                      Allow mirrored &amp; rotated
                    </button>
                  )}
                </div>
              </div>

              {otherLayersWithRepeats.length > 0 && onSelectLayer && (
                <div className="rounded-xl border border-teal/25 bg-teal-soft/50 p-3.5 text-xs">
                  <div className="font-semibold text-teal-dark">Repeating patterns found on other layers</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {otherLayersWithRepeats.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => onSelectLayer(l.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal/30 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-teal-dark transition hover:bg-teal hover:text-white cursor-pointer"
                      >
                        <Layers className="h-3 w-3" />
                        {l.name}
                        <span className="opacity-75 tabular-nums">({l.copyCount})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Ranked candidate picker when multiple interpretations exist */}
              {candidates.length > 1 && onSelectCandidate && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-ink-soft">
                    <span>Detected interpretations</span>
                    <span className="tabular-nums">{candidates.length} options</span>
                  </div>
                  <div className="space-y-1.5">
                    {candidates.map((cand) => {
                      const active = cand.id === activeCandidate?.id;
                      const badge = KIND_BADGE[cand.kind];
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => onSelectCandidate(cand.id)}
                          aria-pressed={active}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer',
                            active
                              ? 'border-teal bg-teal-soft/75 text-forest shadow-xs'
                              : 'border-line bg-white/80 text-ink hover:border-line-strong hover:bg-white',
                          )}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <span className="truncate">{cand.label}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-ink-soft tabular-nums">
                              {cand.summary}
                              {cand.mismatches.length > 0 ? ` · ${cand.mismatches.length} cells differ` : ''}
                            </div>
                          </div>
                          <span className={cn('shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', badge.className)}>
                            {cand.kind === 'near' ? `${Math.round(cand.similarity * 100)}%` : badge.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {[
                  ['Motif', `${m.motifCols} cols × ${m.motifRows} rows`],
                  [
                    activeCandidate?.kind === 'scattered' ? 'Matches' : 'Copies',
                    activeCandidate?.kind === 'scattered'
                      ? `${m.copies.length} free-placed`
                      : `${m.repeatCols} across × ${m.repeatRows} down`,
                  ],
                  [
                    activeCandidate?.kind === 'brick' || activeCandidate?.kind === 'half-drop'
                      ? 'Offset'
                      : activeCandidate?.kind === 'symmetry'
                        ? 'Mirror axis'
                        : activeCandidate?.kind === 'band'
                          ? 'Alignment'
                          : 'Gap',
                    activeCandidate?.kind === 'brick'
                      ? `shift ${activeCandidate.shiftCols} col`
                      : activeCandidate?.kind === 'half-drop'
                        ? `drop ${activeCandidate.shiftRows} row`
                        : activeCandidate?.kind === 'symmetry'
                          ? `column ${activeCandidate.phaseCol}`
                          : activeCandidate?.kind === 'band'
                            ? activeCandidate.phaseCol > 0
                              ? `shifted ${activeCandidate.phaseCol} col`
                              : 'left-aligned'
                            : m.gapCols || m.gapRows
                              ? `${m.gapCols} col / ${m.gapRows} row`
                              : 'none',
                  ],
                  ['Region', `r${m.row1}–${m.row2} · c${m.col1}–${m.col2}`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-line bg-white/70 px-3 py-2">
                    <div className="text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">{label}</div>
                    <div className="mt-0.5 text-[12.5px] font-semibold text-ink tabular-nums">{value}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-line bg-paper/70 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-ink">Canvas preview:</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-teal bg-teal/15" /> original
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-[#6d5bd0] bg-[#6d5bd0]/15" /> mirrored/rotated
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-dashed border-[#c98a12] bg-[#c98a12]/15" /> clipped
                  </span>
                  {activeCandidate && activeCandidate.mismatches.length > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-[#c83e2b] bg-[#d94f3b]/25" /> mismatch
                    </span>
                  )}
                </span>
              </div>

              {activeCandidate && activeCandidate.mismatches.length > 0 && (
                <div className="rounded-xl border border-coral/35 bg-coral-soft/75 p-3 text-[11.5px] leading-relaxed text-coral-dark">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {Math.round(activeCandidate.similarity * 100)}% match · {activeCandidate.mismatches.length} differing{' '}
                    {activeCandidate.mismatches.length === 1 ? 'cell' : 'cells'} highlighted in red
                  </div>
                  <p className="mt-1 opacity-90">
                    Cells that don’t match Copy 1:{' '}
                    {activeCandidate.mismatches
                      .slice(0, 12)
                      .map((mm) => `r${mm.row} c${mm.col}`)
                      .join(', ')}
                    {activeCandidate.mismatches.length > 12 ? ` (+${activeCandidate.mismatches.length - 12} more)` : ''}.
                  </p>
                </div>
              )}

              {transformed.length > 0 && (
                <div className="rounded-xl border border-[#6d5bd0]/25 bg-[#6d5bd0]/8 p-3 text-[11.5px] leading-relaxed">
                  <div className="flex items-center gap-1.5 font-semibold text-[#4e3fa0]">
                    <Info className="h-3.5 w-3.5 shrink-0" /> Some copies are mirrored or rotated
                  </div>
                  <p className="mt-1 text-ink-soft">
                    Hover any chip to spotlight it on the canvas:
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {transformed.slice(0, 24).map((c) => (
                      <span
                        key={c.index}
                        onMouseEnter={() => onHoverCopy?.(c.index)}
                        onMouseLeave={() => onHoverCopy?.(null)}
                        title={REPEAT_TRANSFORM_LABELS[c.transform]}
                        className={cn(
                          'inline-flex items-center rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition',
                          hoveredCopyIndex === c.index
                            ? 'border-[#6d5bd0] bg-[#6d5bd0] text-white'
                            : 'border-[#6d5bd0]/25 bg-white/75 text-[#4e3fa0]',
                        )}
                      >
                        Copy {c.index} · {REPEAT_TRANSFORM_LABELS[c.transform]}
                      </span>
                    ))}
                    {transformed.length > 24 && (
                      <span className="text-[10.5px] font-semibold text-ink-soft">+{transformed.length - 24} more</span>
                    )}
                  </div>
                </div>
              )}

              {clipped.length > 0 && (
                <div className="rounded-xl border border-[#c98a12]/30 bg-[#fff8e6] p-3 text-[11.5px] leading-relaxed text-[#6d520f]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <Info className="h-3.5 w-3.5 shrink-0" /> Partially clipped {clipped.length === 1 ? 'copy' : 'copies'} at the chart edge
                  </div>
                  <p className="mt-1">
                    {clipped
                      .slice(0, 12)
                      .map((c) => `Copy ${c.index} (${c.cols}×${c.rows} visible)`)
                      .join(', ')}
                    {clipped.length > 12 ? ` and ${clipped.length - 12} more` : ''}. Only the visible cells are moved to
                    {clipped.length === 1 ? ' that layer' : ' those layers'}.
                  </p>
                </div>
              )}

              {!splittable ? (
                <div className="flex items-start gap-2 rounded-xl border border-coral/30 bg-coral-soft p-3 text-[11.5px] leading-relaxed text-coral-dark">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    <span className="block font-semibold">This repeat can’t be split right now.</span>
                    {splitReason ?? 'The chart does not have enough free layers.'}
                  </span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-xl border border-teal/25 bg-teal-soft/55 p-3 text-[11.5px] leading-relaxed text-teal-dark">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {activeCandidate?.preservesOutsideCells ? (
                      <>
                        Splitting keeps everything outside this band intact on <span className="font-semibold">“{layerName}”</span> and creates{' '}
                        <span className="font-semibold">{m.copies.length} copy layers</span> above it.
                      </>
                    ) : activeCandidate?.preservesBackgroundLayer ? (
                      <>
                        Splitting keeps the background intact on <span className="font-semibold">“{layerName} (bg)”</span> and creates{' '}
                        <span className="font-semibold">{m.copies.length} motif layers</span> above it.
                      </>
                    ) : (
                      <>
                        Splitting creates <span className="font-semibold">{m.copies.length} layers</span>: Copy 1 reuses “
                        {layerName}”, and copies 2–{m.copies.length} become new layers above it.
                      </>
                    )}{' '}
                    The visible chart stays identical, and one Undo restores the single-layer pattern.
                  </span>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-ink-soft">
                  <span>Copies (hover to spotlight · click to select)</span>
                  <span className="tabular-nums">{m.copies.length} total</span>
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {visibleCopies.map((c) => {
                    const isHovered = hoveredCopyIndex === c.index;
                    return (
                      <button
                        key={c.index}
                        type="button"
                        onMouseEnter={() => onHoverCopy?.(c.index)}
                        onMouseLeave={() => onHoverCopy?.(null)}
                        onClick={() => onSelectMotif?.(c)}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left text-[10.5px] transition cursor-pointer',
                          isHovered
                            ? 'border-teal bg-teal-soft text-forest shadow-xs'
                            : c.transform !== 'identity'
                              ? 'border-[#6d5bd0]/25 bg-[#6d5bd0]/6 text-[#4e3fa0] hover:border-[#6d5bd0]/50'
                              : c.clipped
                                ? 'border-[#c98a12]/30 bg-[#fff8e6] text-[#6d520f] hover:border-[#c98a12]/60'
                                : 'border-line bg-white/70 text-ink-soft hover:border-line-strong hover:bg-white',
                        )}
                      >
                        <span className="font-semibold text-ink">Copy {c.index}</span>
                        <span className="truncate tabular-nums">
                          r{c.row1}–{c.row2} c{c.col1}–{c.col2}
                        </span>
                        <span className="shrink-0 font-semibold">
                          {c.transform === 'identity' ? (c.clipped ? 'clipped' : 'original') : REPEAT_TRANSFORM_LABELS[c.transform]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {m.copies.length > visibleCopies.length && (
                  <p className="mt-1.5 text-[10.5px] text-ink-soft">
                    Showing the first {visibleCopies.length} of {m.copies.length} copies.
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3.5">
          <div>
            {m && m.copies[0] && onSelectMotif && (
              <button
                type="button"
                onClick={() => onSelectMotif(m.copies[0]!)}
                className="btn btn-outline px-3 py-2 text-xs"
                title="Select Copy 1 on the canvas so you can copy, paste, or edit it"
              >
                <BoxSelect className="h-3.5 w-3.5" /> Select Copy 1
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-outline px-3.5 py-2 text-xs">
              Cancel
            </button>
            {m && (
              <button
                type="button"
                disabled={!splittable}
                onClick={onSplit}
                title={splittable ? `Create ${m.copies.length} layers` : splitReason ?? 'Cannot split'}
                className="btn btn-primary px-4 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Layers className="h-3.5 w-3.5" /> Split into {m.copies.length} {m.copies.length === 1 ? 'layer' : 'layers'}
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
