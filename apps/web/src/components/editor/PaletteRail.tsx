import { useState } from 'react';
import { MousePointer2, Plus, Trash2 } from 'lucide-react';
import type { ChartOp, ChartRecord, computeStats } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

type ChartStats = ReturnType<typeof computeStats>;

export function PaletteRail({
  orientation,
  doc,
  stats,
  selectedColorId,
  onSelectColor,
  onOps,
  onSelectColorStitches,
}: {
  orientation: 'vertical' | 'horizontal';
  doc: ChartRecord;
  stats: ChartStats;
  selectedColorId: string;
  onSelectColor: (id: string) => void;
  onOps: (ops: ChartOp[], note: string) => void;
  onSelectColorStitches: (colorId: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [hex, setHex] = useState('#e76f51');

  const countById = new Map<string, number>();
  for (const p of stats.palette) countById.set(p.id, p.count);

  const addColor = () => {
    const cleanName = name.trim() || `Color ${doc.palette.length + 1}`;
    onOps([{ type: 'paletteAdd', color: { name: cleanName, hex } }], `Add color ${cleanName}`);
    setName('');
    setAdding(false);
  };

  if (orientation === 'horizontal') {
    return (
      <div className="thin-scroll flex items-center gap-1.5 overflow-x-auto px-2 py-1.5">
        {doc.palette.map((c) => {
          const active = c.id === selectedColorId;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectColor(c.id)}
              title={`${c.name} (${c.symbol})`}
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold transition cursor-pointer',
                active ? 'border-ink ring-2 ring-coral/50 scale-105' : 'border-line-strong',
              )}
              style={{ background: c.hex }}
            />
          );
        })}
      </div>
    );
  }

  return (
    <aside className="thin-scroll hidden w-[64px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-line bg-cream/90 px-1.5 py-2 md:flex">
      {doc.palette.map((c) => {
        const active = c.id === selectedColorId;
        const count = countById.get(c.id) ?? 0;
        return (
          <div key={c.id} className="group relative flex w-full flex-col items-center">
            <button
              type="button"
              onClick={() => onSelectColor(c.id)}
              title={`${c.name} (${c.symbol}) · ${count} stitches`}
              className={cn(
                'h-8 w-8 rounded-lg border transition cursor-pointer',
                active ? 'border-ink ring-2 ring-coral/60 scale-105' : 'border-line-strong hover:scale-105',
              )}
              style={{ background: c.hex }}
            />
            <span className="mt-0.5 text-[9px] font-medium text-ink-soft tabular-nums">{count}</span>
            {count > 0 && (
              <button
                type="button"
                onClick={() => onSelectColorStitches(c.id)}
                title={`Select all ${c.name} stitches`}
                className="absolute -top-1 -right-0.5 hidden h-4 w-4 items-center justify-center rounded-full border border-line bg-white text-ink shadow-xs group-hover:flex cursor-pointer"
              >
                <MousePointer2 className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => setAdding((v) => !v)}
        title="Add color"
        className="mt-1 flex h-8 w-8 items-center justify-center rounded-lg border border-dashed border-line-strong text-ink-soft transition hover:border-ink hover:text-ink cursor-pointer"
      >
        <Plus className="h-4 w-4" />
      </button>

      {adding && (
        <div className="fixed left-28 top-24 z-40 card w-52 space-y-2 p-3 shadow-pop">
          <div className="text-[11px] font-semibold text-ink">Add palette color</div>
          <input className="input px-2 py-1 text-xs" placeholder="Color name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="flex items-center gap-2">
            <input type="color" className="h-7 w-9 cursor-pointer rounded border border-line" value={hex} onChange={(e) => setHex(e.target.value)} />
            <input className="input flex-1 px-2 py-1 font-mono text-xs" value={hex} onChange={(e) => setHex(e.target.value)} />
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={addColor} className="btn btn-primary flex-1 py-1 text-xs">
              Add
            </button>
            <button type="button" onClick={() => setAdding(false)} className="btn btn-outline py-1 text-xs">
              Cancel
            </button>
          </div>
        </div>
      )}

      {doc.palette.length > 1 && (
        <button
          type="button"
          title="Remove unused colors"
          onClick={() => {
            const unused = doc.palette.filter((c) => (countById.get(c.id) ?? 0) === 0);
            if (unused.length === 0 || unused.length === doc.palette.length) return;
            onOps(
              unused.map((c) => ({ type: 'paletteRemove', id: c.id })),
              'Remove unused colors',
            );
          }}
          className="mt-1 flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft/70 transition hover:bg-coral-soft hover:text-coral-dark cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </aside>
  );
}
