import { Bot } from 'lucide-react';
import { CRAFTS, type ChartRecord, type computeStats } from '@stitchgrid/core';

type ChartStats = ReturnType<typeof computeStats>;

export function InspectorPanel({
  doc,
  stats,
  onCopyAgentPrompt,
  embedded = false,
}: {
  doc: ChartRecord;
  stats: ChartStats;
  onCopyAgentPrompt: () => void;
  embedded?: boolean;
}) {
  return (
    <div className={embedded ? 'space-y-3 p-3' : 'card space-y-3 p-4'}>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-paper px-2.5 py-2">
          <div className="text-[10px] text-ink-soft uppercase">Grid</div>
          <div className="font-semibold text-ink">
            {doc.width} × {doc.height}
          </div>
        </div>
        <div className="rounded-lg bg-paper px-2.5 py-2">
          <div className="text-[10px] text-ink-soft uppercase">Craft</div>
          <div className="truncate font-semibold text-ink">{CRAFTS[doc.craft]?.name ?? doc.craft}</div>
        </div>
        <div className="rounded-lg bg-paper px-2.5 py-2">
          <div className="text-[10px] text-ink-soft uppercase">Stitches</div>
          <div className="font-semibold text-ink">{stats.totalStitches.toLocaleString()}</div>
        </div>
        <div className="rounded-lg bg-paper px-2.5 py-2">
          <div className="text-[10px] text-ink-soft uppercase">Colors used</div>
          <div className="font-semibold text-ink">{stats.colorsUsed}</div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-white/70 p-3 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-ink">
          <Bot className="h-3.5 w-3.5 text-coral" /> Agent-ready chart
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
          Copy a ready-made prompt with this chart id so any MCP agent can inspect and refine it.
        </p>
        <button type="button" onClick={onCopyAgentPrompt} className="btn btn-outline mt-2.5 w-full py-1.5 text-xs">
          Copy agent prompt
        </button>
      </div>
    </div>
  );
}
