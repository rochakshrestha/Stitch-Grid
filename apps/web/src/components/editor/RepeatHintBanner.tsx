import { Layers, ScanSearch, X } from 'lucide-react';
import type { RepeatDetectionResult } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

interface RepeatHintBannerProps {
  detection: RepeatDetectionResult;
  kindLabel?: string;
  alternateCount?: number;
  onReview: () => void;
  onDismiss: () => void;
}

function copySummary(detection: RepeatDetectionResult): string {
  const m = detection.match;
  if (!m) return '';
  const axes: string[] = [];
  if (m.repeatCols > 1) axes.push(`${m.repeatCols} across`);
  if (m.repeatRows > 1) axes.push(`${m.repeatRows} down`);
  return `${axes.join(' × ')} · ${m.copies.length} ${m.copies.length === 1 ? 'copy' : 'copies'} of a ${m.motifCols} × ${m.motifRows} motif`;
}

export function RepeatHintBanner({ detection, kindLabel, alternateCount = 0, onReview, onDismiss }: RepeatHintBannerProps) {
  const m = detection.match;
  if (!m) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2 text-[12px] shadow-xs sm:px-4',
        detection.splittable ? 'border-teal/25 bg-teal-soft/70 text-teal-dark' : 'border-butter bg-butter-soft text-[#6d520f]',
      )}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/75 shadow-xs">
        <ScanSearch className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1 leading-snug">
        <span className="font-semibold">
          {kindLabel ? `${kindLabel} detected` : 'Repeating pattern detected'} on “{detection.layerName}”
        </span>
        <span className="block text-[11.5px] opacity-85 sm:inline sm:before:content-['_·_']">
          {copySummary(detection)}
          {m.hasTransforms ? ' · some copies are mirrored/rotated' : ''}
          {m.hasClipped ? ' · includes a clipped edge copy' : ''}
          {alternateCount > 1 ? ` · ${alternateCount} options` : ''}
        </span>
        {!detection.splittable && detection.splitReason && (
          <span className="block text-[11px] opacity-85">{detection.splitReason}</span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onReview}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-bold shadow-xs transition active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/45',
            detection.splittable ? 'bg-teal text-white hover:bg-teal-dark' : 'bg-white text-[#6d520f] hover:bg-cream',
          )}
        >
          <Layers className="h-3.5 w-3.5" />
          {detection.splittable ? 'Review & split' : 'Details'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          title="Dismiss until this pattern changes"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-current/15 bg-white/65 px-2 text-[11.5px] font-semibold transition hover:bg-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/45"
        >
          <X className="h-3.5 w-3.5" /> Not now
        </button>
      </span>
    </div>
  );
}
