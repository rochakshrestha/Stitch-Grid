import { useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import type { ChartRecord, ChartStats } from '@stitchgrid/core';
import { copyText } from '@/lib/utils';

interface InspectorPanelProps {
  doc: ChartRecord;
  stats: ChartStats;
  onCopyAgentPrompt: () => void;
  /** Remove outer padding when nested inside an accordion section. */
  embedded?: boolean;
}

export function InspectorPanel({ doc, stats, onCopyAgentPrompt, embedded = false }: InspectorPanelProps) {
  const [copiedId, setCopiedId] = useState(false);

  async function copyId() {
    const ok = await copyText(doc.id);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1500);
    }
  }

  return (
    <div className={embedded ? 'flex flex-col gap-4' : 'flex flex-col gap-4 p-4'}>
      {/* Stats */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Stitches', value: stats.totalStitches.toLocaleString() },
          { label: 'Colors used', value: `${stats.colorsUsed}/${doc.palette.length}` },
          { label: 'Empty cells', value: stats.emptyCells.toLocaleString() },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-line bg-white/60 px-2.5 py-2">
            <div className="text-[15px] leading-tight font-bold text-ink">{s.value}</div>
            <div className="mt-0.5 text-[10px] font-medium tracking-wide text-ink-soft uppercase">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Agent card */}
      <div className="rounded-2xl bg-forest p-4 text-[#eef4f1]">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-butter">
          <Sparkles className="h-4 w-4" /> Agent-ready chart
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[#c4d3cd]">
          Any MCP-connected agent can read, edit and render this chart by its id:
        </p>
        <div className="mt-2.5 flex items-center gap-1.5">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-white/10 px-2.5 py-1.5 font-mono text-[11.5px] text-[#eef4f1]">{doc.id}</code>
          <button
            type="button"
            onClick={copyId}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
            aria-label="Copy chart id"
            title="Copy chart id"
          >
            {copiedId ? <Check className="h-3.5 w-3.5 text-butter" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
        <button
          type="button"
          onClick={onCopyAgentPrompt}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-butter px-3 py-2 text-[12px] font-bold text-ink transition hover:bg-[#ffd978] cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" /> Copy agent prompt
        </button>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[#9fb5ad]">Paste it into Claude, Cursor or any MCP client with the StitchGrid server connected.</p>
      </div>
    </div>
  );
}
