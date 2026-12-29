import { useState } from 'react';
import { Loader2, Sparkles, Wand2 } from 'lucide-react';
import type { ChartOp, ChartRecord, PaletteColor } from '@stitchgrid/core';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

interface ChartPromptPanelProps {
  doc: ChartRecord;
  activeColor: PaletteColor;
  onOps: (ops: ChartOp[]) => Promise<void> | void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const NAMED_COLORS: Record<string, string> = {
  black: '#111111',
  white: '#ffffff',
  red: '#dc2626',
  coral: '#e0603c',
  orange: '#ea580c',
  yellow: '#eab308',
  gold: '#ca8a04',
  green: '#16a34a',
  teal: '#0f766e',
  mint: '#5eead4',
  blue: '#2563eb',
  navy: '#1e3a5f',
  sky: '#38bdf8',
  purple: '#7c3aed',
  violet: '#6d28d9',
  pink: '#ec4899',
  brown: '#78350f',
  gray: '#6b7280',
  grey: '#6b7280',
  cream: '#f5f0e1',
  beige: '#d6c7a9',
};

const EXAMPLE_PROMPTS = [
  'Add border',
  'Flip horizontal',
  'Rotate 90',
  'Horizontal stripes every 4 rows',
  'Checkerboard',
  'Draw heart',
];

function resolveColorToken(
  token: string | undefined,
  palette: PaletteColor[],
  fallbackHex: string,
): { colorId: string; addOp?: ChartOp; label: string } {
  const raw = (token ?? '').trim().toLowerCase();
  if (!raw) {
    const existing = palette.find((c) => c.hex.toLowerCase() === fallbackHex.toLowerCase());
    return existing ? { colorId: existing.id, label: existing.name } : { colorId: palette[0]?.id ?? 'c1', label: palette[0]?.name ?? 'Active' };
  }

  const byExact = palette.find(
    (c) => c.id.toLowerCase() === raw || c.name.toLowerCase() === raw || c.hex.toLowerCase() === raw,
  );
  if (byExact) return { colorId: byExact.id, label: byExact.name };

  const hex = /^#[0-9a-f]{6}$/.test(raw) ? raw : NAMED_COLORS[raw];
  if (hex) {
    const byHex = palette.find((c) => c.hex.toLowerCase() === hex);
    if (byHex) return { colorId: byHex.id, label: byHex.name };
    const safeId = `p_${hex.slice(1)}`;
    const name = raw.startsWith('#') ? hex.toUpperCase() : raw[0]!.toUpperCase() + raw.slice(1);
    return {
      colorId: safeId,
      addOp: { type: 'paletteAdd', color: { id: safeId, name, hex } },
      label: name,
    };
  }

  const partial = palette.find((c) => c.name.toLowerCase().includes(raw));
  if (partial) return { colorId: partial.id, label: partial.name };

  const fallback = palette.find((c) => c.hex.toLowerCase() === fallbackHex.toLowerCase()) ?? palette[0]!;
  return { colorId: fallback.id, label: fallback.name };
}

function parsePromptToOps(
  prompt: string,
  doc: ChartRecord,
  activeColor: PaletteColor,
): { ops: ChartOp[]; summary: string } | null {
  const text = prompt.trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  const { width: w, height: h, palette } = doc;
  const ops: ChartOp[] = [];

  const ensureColor = (token?: string) => {
    const resolved = resolveColorToken(token, palette, activeColor.hex);
    if (resolved.addOp && !ops.some((o) => o.type === 'paletteAdd' && o.color.id === resolved.colorId)) {
      ops.push(resolved.addOp);
    }
    return resolved;
  };

  if (/^(clear|empty|erase all|reset canvas|blank)$/.test(lower)) {
    return {
      ops: [{ type: 'clear', row1: 1, col1: 1, row2: h, col2: w }],
      summary: `Cleared ${w}×${h} chart.`,
    };
  }

  if (/^(flip|mirror)(\s+(horizontal|horiz|vertical|vert|left|right|top|bottom|l↔r|t↕b))?$/.test(lower)) {
    const isVert = /(vert|top|bottom|t↕b)/.test(lower);
    const axis = isVert ? 'vertical' : 'horizontal';
    return {
      ops: [{ type: 'flip', axis }],
      summary: `Flipped chart ${axis === 'horizontal' ? 'horizontally (L↔R)' : 'vertically (T↕B)'}.`,
    };
  }

  if (/^rotate\s*(90|180|270|-90|cw|ccw|clockwise|counter-?clockwise)?$/.test(lower)) {
    if (/180/.test(lower)) {
      return {
        ops: [
          { type: 'flip', axis: 'horizontal' },
          { type: 'flip', axis: 'vertical' },
        ],
        summary: 'Rotated chart 180°.',
      };
    }
    const ccw = /(ccw|counter|-90|270)/.test(lower);
    return {
      ops: [{ type: 'rotateRegion', row1: 1, col1: 1, row2: h, col2: w, direction: ccw ? 'ccw' : 'cw' }],
      summary: `Rotated chart 90° ${ccw ? 'counter-clockwise' : 'clockwise'}.`,
    };
  }

  const shiftMatch = lower.match(/^(?:shift|move|nudge)\s+(up|down|left|right)(?:\s+(?:by\s+)?(\d+))?$/);
  if (shiftMatch) {
    const dir = shiftMatch[1]!;
    const amt = Math.max(1, Math.min(200, Number(shiftMatch[2] ?? 1)));
    const dRow = dir === 'up' ? -amt : dir === 'down' ? amt : 0;
    const dCol = dir === 'left' ? -amt : dir === 'right' ? amt : 0;
    return {
      ops: [{ type: 'shift', dRow, dCol }],
      summary: `Shifted chart ${dir} by ${amt}.`,
    };
  }

  const resizeMatch = lower.match(/^resize(?:\s+to)?\s+(\d+)\s*[x×by ]+\s*(\d+)$/);
  if (resizeMatch) {
    const nw = Math.max(1, Math.min(200, Number(resizeMatch[1])));
    const nh = Math.max(1, Math.min(200, Number(resizeMatch[2])));
    return {
      ops: [{ type: 'resize', width: nw, height: nh }],
      summary: `Resized chart to ${nw}×${nh}.`,
    };
  }

  const replaceMatch = lower.match(/^(?:replace|change)\s+(#[0-9a-f]{6}|[a-z]+)\s+(?:with|to)\s+(#[0-9a-f]{6}|[a-z]+)$/);
  if (replaceMatch) {
    const fromRes = resolveColorToken(replaceMatch[1], palette, activeColor.hex);
    const toRes = ensureColor(replaceMatch[2]);
    ops.push({ type: 'replaceColor', from: fromRes.colorId, to: toRes.colorId });
    return { ops, summary: `Replaced ${fromRes.label} with ${toRes.label}.` };
  }

  const swapMatch = lower.match(/^swap\s+(#[0-9a-f]{6}|[a-z]+)\s+(?:and|with|to)\s+(#[0-9a-f]{6}|[a-z]+)$/);
  if (swapMatch) {
    const aRes = ensureColor(swapMatch[1]);
    const bRes = ensureColor(swapMatch[2]);
    ops.push({ type: 'swapColors', a: aRes.colorId, b: bRes.colorId });
    return { ops, summary: `Swapped ${aRes.label} and ${bRes.label}.` };
  }

  const borderMatch = lower.match(/^(?:add\s+)?(?:(\d+)\s*(?:px|st|cell|row)?\s+)?(?:border|frame|outline)(?:\s+(?:in|with|color)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (borderMatch) {
    const thickness = Math.max(1, Math.min(Math.floor(Math.min(w, h) / 2), Number(borderMatch[1] ?? 1)));
    const col = ensureColor(borderMatch[2]);
    for (let t = 0; t < thickness; t++) {
      ops.push({
        type: 'rect',
        row1: 1 + t,
        col1: 1 + t,
        row2: h - t,
        col2: w - t,
        color: col.colorId,
        outline: true,
      });
    }
    return { ops, summary: `Added ${thickness}-cell border in ${col.label}.` };
  }

  const stripeEveryMatch = lower.match(/^(?:add\s+)?(horizontal|vertical)?\s*stripes?\s+every\s+(\d+)(?:\s*(?:rows?|cols?))?(?:\s+(?:in|with)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (stripeEveryMatch) {
    const isVert = stripeEveryMatch[1] === 'vertical';
    const step = Math.max(2, Math.min(20, Number(stripeEveryMatch[2] ?? 4)));
    const col = ensureColor(stripeEveryMatch[3]);
    if (isVert) {
      for (let c = 1; c <= w; c += step) {
        ops.push({ type: 'rect', row1: 1, col1: c, row2: h, col2: c, color: col.colorId });
      }
    } else {
      for (let r = h; r >= 1; r -= step) {
        ops.push({ type: 'rect', row1: r, col1: 1, row2: r, col2: w, color: col.colorId });
      }
    }
    return { ops, summary: `Added ${isVert ? 'vertical' : 'horizontal'} stripes every ${step} in ${col.label}.` };
  }

  const stripeBandMatch = lower.match(/^(?:add\s+)?stripes?\s+(rows?|cols?)\s+(\d+)\s*(?:to|-|–)\s*(\d+)(?:\s+(?:in|with)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (stripeBandMatch) {
    const isVert = stripeBandMatch[1]!.startsWith('col');
    const a = Math.max(1, Math.min(isVert ? w : h, Number(stripeBandMatch[2])));
    const b = Math.max(1, Math.min(isVert ? w : h, Number(stripeBandMatch[3])));
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const col = ensureColor(stripeBandMatch[4]);
    if (isVert) {
      ops.push({ type: 'rect', row1: 1, col1: lo, row2: h, col2: hi, color: col.colorId });
    } else {
      ops.push({ type: 'rect', row1: h - hi + 1, col1: 1, row2: h - lo + 1, col2: w, color: col.colorId });
    }
    return { ops, summary: `Added ${isVert ? 'vertical' : 'horizontal'} stripe (${lo}–${hi}) in ${col.label}.` };
  }

  const checkerMatch = lower.match(/^(?:add\s+|draw\s+)?checker(?:board)?(?:\s+(\d+)\s*[x×]\s*\d+)?(?:\s+(?:in|with)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (checkerMatch) {
    const block = Math.max(1, Math.min(8, Number(checkerMatch[1] ?? 1)));
    const col = ensureColor(checkerMatch[2]);
    const cells: Array<[number, number, string | null]> = [];
    for (let r = 1; r <= h; r++) {
      for (let c = 1; c <= w; c++) {
        if ((Math.floor((r - 1) / block) + Math.floor((c - 1) / block)) % 2 === 0) {
          cells.push([r, c, col.colorId]);
        }
      }
    }
    ops.push({ type: 'set', cells });
    return { ops, summary: `Drew ${block}×${block} checkerboard in ${col.label}.` };
  }

  const heartMatch = lower.match(/^(?:draw\s+|add\s+)?(?:center\s+)?heart(?:\s+(?:in|with)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (heartMatch) {
    const col = ensureColor(heartMatch[1] ?? 'coral');
    const heart = [
      '.##.##.',
      '#######',
      '#######',
      '.#####.',
      '..###..',
      '...#...',
    ];
    const startR = Math.max(1, Math.floor((h - heart.length) / 2) + 1);
    const startC = Math.max(1, Math.floor((w - heart[0]!.length) / 2) + 1);
    ops.push({ type: 'stamp', row: startR, col: startC, pattern: heart, mapping: { '#': col.colorId, '.': null } });
    return { ops, summary: `Stamped a heart motif in ${col.label}.` };
  }

  const diamondMatch = lower.match(/^(?:draw\s+|add\s+)?(?:center\s+)?diamond(?:\s+(?:in|with)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (diamondMatch) {
    const col = ensureColor(diamondMatch[1]);
    const cx = Math.ceil(w / 2);
    const cy = Math.ceil(h / 2);
    const rad = Math.max(2, Math.floor(Math.min(w, h) / 3));
    const cells: Array<[number, number, string | null]> = [];
    for (let r = 1; r <= h; r++) {
      for (let c = 1; c <= w; c++) {
        if (Math.abs(r - cy) + Math.abs(c - cx) <= rad) {
          cells.push([r, c, col.colorId]);
        }
      }
    }
    ops.push({ type: 'set', cells });
    return { ops, summary: `Drew a centered diamond in ${col.label}.` };
  }

  const crossMatch = lower.match(/^(?:draw\s+|add\s+)?(?:center\s+)?(?:cross|plus)(?:\s+(?:in|with)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (crossMatch) {
    const col = ensureColor(crossMatch[1]);
    const cx = Math.ceil(w / 2);
    const cy = Math.ceil(h / 2);
    ops.push({ type: 'line', row1: 1, col1: cx, row2: h, col2: cx, color: col.colorId });
    ops.push({ type: 'line', row1: cy, col1: 1, row2: cy, col2: w, color: col.colorId });
    return { ops, summary: `Drew a centered cross in ${col.label}.` };
  }

  const fillMatch = lower.match(/^fill(?:\s+all|\s+canvas|\s+chart)?(?:\s+(?:with|in)\s+(#[0-9a-f]{6}|[a-z]+))?$/);
  if (fillMatch) {
    const col = ensureColor(fillMatch[1]);
    ops.push({ type: 'rect', row1: 1, col1: 1, row2: h, col2: w, color: col.colorId });
    return { ops, summary: `Filled chart with ${col.label}.` };
  }

  return null;
}

export function ChartPromptPanel({ doc, activeColor, onOps, onNotify }: ChartPromptPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'auto' | 'ai'>('auto');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string; changes?: string[] } | null>(null);
  const [proposal, setProposal] = useState<{
    summary: string;
    changes: string[];
    ops: ChartOp[];
    baseVersion?: number;
    stale: boolean;
  } | null>(null);

  const runPrompt = async (input?: string) => {
    const text = (input ?? prompt).trim();
    if (!text) return;

    setPending(true);
    setStatus(null);
    try {
      // Fast path: execute exact local geometric/edit shortcuts instantly in 0ms.
      if (mode === 'auto') {
        const local = parsePromptToOps(text, doc, activeColor);
        if (local) {
          await onOps(local.ops);
          setStatus({ tone: 'ok', text: local.summary });
          onNotify?.(local.summary, 'success');
          if (!input) setPrompt('');
          return;
        }
      }

      // General prompts: use server-side Gemini chart edit endpoint returning validated ChartOps.
      const aiRes = await api.chartAiEdit(doc.id, {
        prompt: text,
        activeColorId: activeColor.id,
      });
      setProposal({
        summary: aiRes.summary,
        changes: aiRes.changes,
        ops: aiRes.ops,
        baseVersion: aiRes.baseVersion,
        stale: aiRes.baseVersion !== undefined && aiRes.baseVersion !== doc.version,
      });
      setStatus(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not apply chart change.';
      setStatus({ tone: 'error', text: msg });
    } finally {
      setPending(false);
    }
  };

  const applyProposal = async () => {
    if (!proposal) return;
    setPending(true);
    try {
      await onOps(proposal.ops);
      setStatus({ tone: 'ok', text: proposal.summary, changes: proposal.changes });
      onNotify?.(proposal.summary, 'success');
      setProposal(null);
      setPrompt('');
    } catch (err) {
      setStatus({ tone: 'error', text: err instanceof Error ? err.message : 'Could not apply AI suggestion.' });
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-medium text-ink-soft">Mode</span>
        <div className="inline-flex rounded-lg border border-line bg-white p-0.5 text-[10.5px] font-semibold">
          <button
            type="button"
            onClick={() => setMode('auto')}
            className={cn(
              'rounded-md px-2 py-0.5 transition cursor-pointer',
              mode === 'auto' ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
            )}
            title="Instant local shortcuts + AI for creative prompts"
          >
            Auto
          </button>
          <button
            type="button"
            onClick={() => setMode('ai')}
            className={cn(
              'rounded-md px-2 py-0.5 transition cursor-pointer',
              mode === 'ai' ? 'bg-teal text-white' : 'text-ink-soft hover:text-ink',
            )}
            title="Always send prompt to server AI"
          >
            AI
          </button>
        </div>
      </div>

      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
            e.preventDefault();
            void runPrompt();
          }
        }}
        rows={2}
        placeholder="e.g. Draw a cute snowflake, add border in teal, flip horizontal…"
        aria-label="Prompt to edit chart"
        className="w-full resize-y rounded-xl border border-line bg-white px-2.5 py-2 text-[12px] text-ink outline-none transition placeholder:text-ink-soft/75 focus:border-teal focus:ring-2 focus:ring-teal/20"
      />

      <button
        type="button"
        disabled={pending || !prompt.trim()}
        onClick={() => void runPrompt()}
        className="btn btn-primary w-full py-2 text-[12px] disabled:opacity-45"
        title="Apply prompt changes to the chart (undoable)"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
        {pending ? 'Applying…' : 'Apply change'}
      </button>

      <div className="flex flex-wrap gap-1">
        {EXAMPLE_PROMPTS.map((example) => (
          <button
            key={example}
            type="button"
            disabled={pending}
            onClick={() => void runPrompt(example)}
            className="rounded-md border border-line bg-white px-2 py-0.5 text-[10.5px] font-medium text-ink-soft transition hover:border-teal/50 hover:text-teal-dark cursor-pointer disabled:opacity-45"
            title={`Run: ${example}`}
          >
            {example}
          </button>
        ))}
      </div>

      {proposal && (
        <div className="rounded-xl border border-teal/30 bg-teal-soft/60 p-2.5 text-[11.5px] leading-snug">
          <p className="font-semibold text-teal-dark">AI suggestion — review before applying</p>
          {proposal.stale && (
            <p className="mt-1 rounded-md bg-[#fff8e6] px-2 py-1 text-[10.5px] font-medium text-[#5c4300]">
              The chart changed since this suggestion was generated (suggested from v{proposal.baseVersion}, current v{doc.version}). Applying will be conflict-checked.
            </p>
          )}
          <p className="mt-1 text-ink">{proposal.summary}</p>
          {proposal.changes.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px] text-ink-soft">
              {proposal.changes.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex gap-1.5">
            <button type="button" onClick={() => void applyProposal()} disabled={pending} className="btn btn-primary px-2.5 py-1 text-[11px]">
              {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
              Apply {proposal.ops.length} op{proposal.ops.length === 1 ? '' : 's'}
            </button>
            <button type="button" onClick={() => setProposal(null)} disabled={pending} className="btn btn-outline px-2.5 py-1 text-[11px]">
              Discard
            </button>
          </div>
        </div>
      )}

      {status && (
        <div
          className={cn(
            'rounded-lg px-2.5 py-1.5 text-[11px] leading-snug font-medium',
            status.tone === 'ok' ? 'bg-teal-soft text-teal-dark' : 'bg-coral-soft text-coral-dark',
          )}
        >
          <p>{status.text}</p>
          {status.changes && status.changes.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px] font-normal opacity-90">
              {status.changes.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="flex items-start gap-1.5 text-[10px] leading-snug text-ink-soft/80">
        <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-teal" />
        <span>Quick commands run locally in 0ms; creative prompts use the AI chart API. Every edit is undoable.</span>
      </p>
    </div>
  );
}
