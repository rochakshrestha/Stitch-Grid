import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Copy, Eraser, MousePointer2, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { normalizeHex, usesStitchSemantics, type ChartOp, type ChartRecord, type ChartStats, type StitchSpec } from '@stitchgrid/core';
import { cn, contrastText, copyText } from '@/lib/utils';

interface PalettePanelProps {
  doc: ChartRecord;
  stats: ChartStats;
  selectedColorId: string;
  addingColor: boolean;
  onSelectColor: (id: string) => void;
  onOps: (ops: ChartOp[], label: string) => void;
  onAddingColorChange: (v: boolean) => void;
  onCopyAgentPrompt: () => void;
  /** Select every stitch of a palette color on the chart (switches to the Select tool). */
  onSelectColorStitches: (colorId: string) => void;
}

export function PalettePanel({
  doc,
  stats,
  selectedColorId,
  addingColor,
  onSelectColor,
  onOps,
  onAddingColorChange,
  onCopyAgentPrompt,
  onSelectColorStitches,
}: PalettePanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editHex, setEditHex] = useState('#000000');
  const [editSymbol, setEditSymbol] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editConsumes, setEditConsumes] = useState('1');
  const [editProduces, setEditProduces] = useState('1');
  const [editNoStitch, setEditNoStitch] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newHex, setNewHex] = useState('#22736c');
  const [newSymbol, setNewSymbol] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newConsumes, setNewConsumes] = useState('1');
  const [newProduces, setNewProduces] = useState('1');
  const [newNoStitch, setNewNoStitch] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [swapping, setSwapping] = useState(false);
  const [swapA, setSwapA] = useState('');
  const [swapB, setSwapB] = useState('');
  const [swapError, setSwapError] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState(false);
  const prevPaletteLen = useRef(doc.palette.length);
  const supportsStitches = usesStitchSemantics(doc.craft) || doc.palette.some((c) => c.stitch !== undefined);

  const unusedIds = doc.palette.filter((c) => (stats.palette.find((p) => p.id === c.id)?.count ?? 0) === 0).map((c) => c.id);
  const swapAValue = doc.palette.some((c) => c.id === swapA) ? swapA : (doc.palette[0]?.id ?? '');
  const swapBValue = doc.palette.some((c) => c.id === swapB) && swapB !== swapAValue ? swapB : (doc.palette.find((c) => c.id !== swapAValue)?.id ?? swapAValue);

  useEffect(() => {
    if (addingColor) setSwapping(false);
  }, [addingColor]);

  // Select freshly added color
  useEffect(() => {
    if (doc.palette.length > prevPaletteLen.current) {
      const last = doc.palette[doc.palette.length - 1];
      if (last) onSelectColor(last.id);
    }
    prevPaletteLen.current = doc.palette.length;
    if (editingId && !doc.palette.some((c) => c.id === editingId)) setEditingId(null);
  }, [doc.palette, editingId, onSelectColor]);

  function startEdit(id: string) {
    const c = doc.palette.find((p) => p.id === id);
    if (!c) return;
    setEditingId(id);
    setEditName(c.name);
    setEditHex(c.hex);
    setEditSymbol(c.symbol);
    setEditCode(c.stitch?.code ?? '');
    setEditConsumes(String(c.stitch?.consumes ?? 1));
    setEditProduces(String(c.stitch?.produces ?? 1));
    setEditNoStitch(Boolean(c.stitch?.noStitch));
    setEditError(null);
  }

  function saveEdit(id: string) {
    const name = editName.trim();
    if (!name) {
      setEditError('Name cannot be empty.');
      return;
    }
    let hex: string;
    try {
      hex = normalizeHex(editHex);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Invalid hex color.');
      return;
    }
    const symbol = editSymbol.trim();
    const patch: { type: 'paletteUpdate'; id: string; name: string; hex: string; symbol?: string; stitch?: StitchSpec | null } = {
      type: 'paletteUpdate',
      id,
      name,
      hex,
    };
    if (symbol) patch.symbol = symbol;
    if (supportsStitches) {
      try {
        patch.stitch = stitchFromFields(editCode, editConsumes, editProduces, editNoStitch);
      } catch (err) {
        setEditError(err instanceof Error ? err.message : 'Invalid stitch settings.');
        return;
      }
    }
    onOps([patch], 'Edit color');
    setEditingId(null);
  }

  function submitNewColor() {
    const name = newName.trim();
    if (!name) {
      setAddError('Give the color a name.');
      return;
    }
    let hex: string;
    try {
      hex = normalizeHex(newHex);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Invalid hex color.');
      return;
    }
    const symbol = newSymbol.trim();
    let stitch: StitchSpec | null = null;
    if (supportsStitches) {
      try {
        stitch = stitchFromFields(newCode, newConsumes, newProduces, newNoStitch);
      } catch (err) {
        setAddError(err instanceof Error ? err.message : 'Invalid stitch settings.');
        return;
      }
    }
    onOps(
      [{ type: 'paletteAdd', color: { name, hex, ...(symbol ? { symbol } : {}), ...(stitch ? { stitch } : {}) } }],
      'Add color',
    );
    setNewName('');
    setNewSymbol('');
    setNewHex('#22736c');
    setNewCode('');
    setNewConsumes('1');
    setNewProduces('1');
    setNewNoStitch(false);
    setAddError(null);
    onAddingColorChange(false);
  }

  function openSwap() {
    const a = doc.palette.some((c) => c.id === selectedColorId) ? selectedColorId : (doc.palette[0]?.id ?? '');
    const b = doc.palette.find((c) => c.id !== a)?.id ?? a;
    setSwapA(a);
    setSwapB(b);
    setSwapError(null);
    setSwapping(true);
    onAddingColorChange(false);
  }

  function submitSwap() {
    const a = swapAValue;
    const b = doc.palette.some((c) => c.id === swapB) && swapB !== a ? swapB : (doc.palette.find((c) => c.id !== a)?.id ?? '');
    if (!a || !b) {
      setSwapError('Pick two colors to swap.');
      return;
    }
    if (a === b) {
      setSwapError('Pick two different colors to swap.');
      return;
    }
    onOps([{ type: 'swapColors', a, b }], 'Swap colors');
    setSwapping(false);
    setSwapError(null);
  }

  function removeUnused() {
    if (unusedIds.length === 0) return;
    // Always keep at least one color in the palette.
    const keepOne = unusedIds.length >= doc.palette.length ? unusedIds.slice(0, -1) : unusedIds;
    const ops: ChartOp[] = keepOne.map((id) => ({ type: 'paletteRemove', id }));
    onOps(ops, 'Remove unused colors');
    setSwapping(false);
  }

  async function copyId() {
    const ok = await copyText(doc.id);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1500);
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      {/* Palette */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
            Palette
            <span className="rounded-full bg-ink/8 px-1.5 py-0.5 text-[10px] font-bold text-ink/70">{doc.palette.length}</span>
          </h3>
          <button
            type="button"
            onClick={() => {
              setSwapping(false);
              onAddingColorChange(true);
              setAddError(null);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-teal transition hover:bg-teal-soft cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.6} /> Add color
          </button>
        </div>

        <div className="flex flex-col gap-1">
          {doc.palette.map((color) => {
            const count = stats.palette.find((p) => p.id === color.id)?.count ?? 0;
            const selected = color.id === selectedColorId;
            if (editingId === color.id) {
              return (
                <div key={color.id} className="rounded-xl border border-ink bg-white p-2.5 shadow-soft">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ring-1 ring-black/10"
                      style={{ background: normalizeHexSafe(editHex) ?? color.hex, color: contrastText(normalizeHexSafe(editHex) ?? color.hex) }}
                    >
                      {(editSymbol.trim() || color.symbol).slice(0, 1)}
                    </span>
                    <input
                      className="input min-w-0 flex-1 px-2 py-1.5 text-xs"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Color name"
                      aria-label="Color name"
                    />
                    <input
                      className="input w-16 px-1.5 py-1.5 text-center text-xs"
                      value={editSymbol}
                      onChange={(e) => setEditSymbol(e.target.value.slice(0, 2))}
                      placeholder="Sym"
                      aria-label="Symbol"
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="color"
                      className="h-8 w-8 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                      value={normalizeHexSafe(editHex) ?? '#000000'}
                      onChange={(e) => setEditHex(e.target.value)}
                      aria-label="Pick color"
                    />
                    <input
                      className="input min-w-0 flex-1 px-2 py-1.5 font-mono text-xs"
                      value={editHex}
                      onChange={(e) => setEditHex(e.target.value)}
                      placeholder="#1e88e5"
                      aria-label="Hex color"
                    />
                    <button
                      type="button"
                      onClick={() => saveEdit(color.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-ink px-2.5 text-[11px] font-semibold text-cream hover:bg-forest cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" /> Save
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="icon-btn h-8 w-8" aria-label="Cancel edit">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {supportsStitches && (
                    <div className="mt-2 rounded-lg bg-paper/70 p-2">
                      <div className="mb-1.5 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Stitch settings</div>
                      <div className="flex items-center gap-1.5">
                        <input
                          className="input w-20 px-1.5 py-1.5 text-center font-mono text-xs"
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                          placeholder="code e.g. k"
                          aria-label="Stitch code"
                          maxLength={16}
                        />
                        <label className="flex items-center gap-1 text-[10px] text-ink-soft">
                          uses
                          <input
                            className="input w-12 px-1 py-1.5 text-center text-xs"
                            value={editConsumes}
                            onChange={(e) => setEditConsumes(e.target.value)}
                            inputMode="decimal"
                            aria-label="Stitches consumed"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-[10px] text-ink-soft">
                          makes
                          <input
                            className="input w-12 px-1 py-1.5 text-center text-xs"
                            value={editProduces}
                            onChange={(e) => setEditProduces(e.target.value)}
                            inputMode="decimal"
                            aria-label="Stitches produced"
                          />
                        </label>
                        <label className="ml-auto flex items-center gap-1 text-[10px] font-medium text-ink-soft">
                          <input
                            type="checkbox"
                            checked={editNoStitch}
                            onChange={(e) => setEditNoStitch(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[#0f766e]"
                          />
                          no stitch
                        </label>
                      </div>
                      <p className="mt-1.5 text-[10px] leading-snug text-ink-soft">Leave code blank for a plain color. “Uses” and “makes” power the pattern check.</p>
                    </div>
                  )}
                  {editError && <p className="mt-1.5 text-[11px] font-medium text-coral-dark">{editError}</p>}
                </div>
              );
            }
            return (
              <div
                key={color.id}
                className={cn(
                  'group flex items-center gap-1 rounded-xl border px-1.5 py-1 transition',
                  selected ? 'border-ink bg-white shadow-soft' : 'border-transparent hover:bg-white/70',
                )}
              >
                <button type="button" onClick={() => onSelectColor(color.id)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 text-left cursor-pointer">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ring-1 ring-black/10"
                    style={{ background: color.hex, color: contrastText(color.hex) }}
                  >
                    {color.symbol}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] leading-tight font-semibold text-ink">{color.name}</span>
                    <span className="block font-mono text-[10px] leading-tight text-ink-soft">
                      {color.hex}
                      {color.stitch ? ` · ${color.stitch.code}${color.stitch.noStitch ? ' (no stitch)' : color.stitch.consumes !== undefined || color.stitch.produces !== undefined ? ` ${color.stitch.consumes ?? 1}→${color.stitch.produces ?? 1}` : ''}` : ''}
                    </span>
                  </span>
                </button>
                <span className="w-8 text-right text-[11px] font-semibold tabular-nums text-ink-soft" title={`${count} stitches`}>
                  {count}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectColorStitches(color.id)}
                  disabled={count === 0}
                  className="icon-btn h-7 w-7 opacity-60 group-hover:opacity-100"
                  aria-label={`Select all ${color.name} stitches`}
                  title={count === 0 ? 'No stitches of this color yet' : `Select all ${count} ${count === 1 ? 'stitch' : 'stitches'} of ${color.name}`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(color.id)}
                  className="icon-btn h-7 w-7 opacity-60 group-hover:opacity-100"
                  aria-label={`Edit ${color.name}`}
                  title="Edit color"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOps([{ type: 'paletteRemove', id: color.id }], 'Remove color')}
                  disabled={doc.palette.length <= 1}
                  className="icon-btn h-7 w-7 opacity-60 hover:text-coral-dark group-hover:opacity-100"
                  aria-label={`Remove ${color.name}`}
                  title={doc.palette.length <= 1 ? 'A chart needs at least one color' : 'Remove color'}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={openSwap}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/60 px-2 py-1 text-[11px] font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink cursor-pointer"
            title="Swap all stitches of two colors with each other"
          >
            <ArrowLeftRight className="h-3 w-3" /> Swap colors
          </button>
          <button
            type="button"
            onClick={removeUnused}
            disabled={unusedIds.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/60 px-2 py-1 text-[11px] font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
            title={unusedIds.length === 0 ? 'Every palette color is used in the chart' : 'Remove palette colors with 0 stitches'}
          >
            <Eraser className="h-3 w-3" /> Remove unused{unusedIds.length > 0 ? ` (${unusedIds.length})` : ''}
          </button>
        </div>

        {swapping && (
          <div className="animate-pop mt-2 rounded-xl border border-ink/25 bg-white p-3 shadow-soft">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">Swap two colors</span>
              <button
                type="button"
                onClick={() => {
                  setSwapping(false);
                  setSwapError(null);
                }}
                className="icon-btn h-6 w-6"
                aria-label="Cancel swap"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                className="input min-w-0 flex-1 px-2 py-1.5 text-xs"
                value={swapAValue}
                onChange={(e) => {
                  setSwapA(e.target.value);
                  setSwapError(null);
                }}
                aria-label="First color to swap"
              >
                {doc.palette.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.symbol} · {c.name}
                  </option>
                ))}
              </select>
              <ArrowLeftRight className="h-4 w-4 shrink-0 text-ink-soft" />
              <select
                className="input min-w-0 flex-1 px-2 py-1.5 text-xs"
                value={swapBValue}
                onChange={(e) => {
                  setSwapB(e.target.value);
                  setSwapError(null);
                }}
                aria-label="Second color to swap"
              >
                {doc.palette.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.symbol} · {c.name}
                  </option>
                ))}
              </select>
            </div>
            {swapError && <p className="mt-1.5 text-[11px] font-medium text-coral-dark">{swapError}</p>}
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[10px] leading-snug text-ink-soft">Every stitch of one color becomes the other, and vice versa.</span>
              <button type="button" onClick={submitSwap} className="btn btn-dark shrink-0 px-3 py-1.5 text-[11px]">
                Swap
              </button>
            </div>
          </div>
        )}

        {addingColor && (
          <div className="animate-pop mt-2 rounded-xl border border-teal/40 bg-white p-3 shadow-soft">
            <div className="mb-2 text-xs font-semibold text-ink">New color</div>
            <div className="flex items-center gap-2">
              <input
                type="color"
                className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                value={normalizeHexSafe(newHex) ?? '#22736c'}
                onChange={(e) => setNewHex(e.target.value)}
                aria-label="New color picker"
              />
              <input
                className="input min-w-0 flex-1 px-2.5 py-1.5 text-xs"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name — e.g. Teal"
                aria-label="New color name"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitNewColor();
                  }
                }}
              />
              <input
                className="input w-[86px] px-2 py-1.5 font-mono text-xs"
                value={newHex}
                onChange={(e) => setNewHex(e.target.value)}
                placeholder="#22736c"
                aria-label="New color hex"
              />
              <input
                className="input w-12 px-1.5 py-1.5 text-center text-xs"
                value={newSymbol}
                onChange={(e) => setNewSymbol(e.target.value.slice(0, 2))}
                placeholder="Sym"
                aria-label="New color symbol"
              />
            </div>
            {supportsStitches && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-paper/70 p-2">
                <input
                  className="input w-20 px-1.5 py-1.5 text-center font-mono text-xs"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="stitch code"
                  aria-label="New stitch code"
                  maxLength={16}
                />
                <label className="flex items-center gap-1 text-[10px] text-ink-soft">
                  uses
                  <input
                    className="input w-11 px-1 py-1.5 text-center text-xs"
                    value={newConsumes}
                    onChange={(e) => setNewConsumes(e.target.value)}
                    inputMode="decimal"
                    aria-label="New stitches consumed"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] text-ink-soft">
                  makes
                  <input
                    className="input w-11 px-1 py-1.5 text-center text-xs"
                    value={newProduces}
                    onChange={(e) => setNewProduces(e.target.value)}
                    inputMode="decimal"
                    aria-label="New stitches produced"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] font-medium text-ink-soft">
                  <input type="checkbox" checked={newNoStitch} onChange={(e) => setNewNoStitch(e.target.checked)} className="h-3.5 w-3.5 accent-[#0f766e]" />
                  no stitch
                </label>
              </div>
            )}
            {addError && <p className="mt-1.5 text-[11px] font-medium text-coral-dark">{addError}</p>}
            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onAddingColorChange(false);
                  setAddError(null);
                }}
                className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-ink-soft hover:bg-ink/5 cursor-pointer"
              >
                Cancel
              </button>
              <button type="button" onClick={submitNewColor} className="btn btn-primary px-3 py-1.5 text-[11px]">
                Add to palette
              </button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-ink-soft">
              Symbol is auto-assigned if left blank. You can also use the new color as a pattern char (e.g. <span className="font-mono">T</span> for Teal).
            </p>
          </div>
        )}
      </div>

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

function normalizeHexSafe(input: string): string | null {
  try {
    return normalizeHex(input);
  } catch {
    return null;
  }
}

function stitchFromFields(code: string, consumes: string, produces: string, noStitch: boolean): StitchSpec | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  const parseCount = (value: string, label: string): number => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be zero or a positive number.`);
    return Math.round(n * 100) / 100;
  };
  const st: StitchSpec = { code: trimmed };
  const c = parseCount(consumes, 'Uses');
  const p = parseCount(produces, 'Makes');
  if (c !== 1) st.consumes = c;
  if (p !== 1) st.produces = p;
  if (noStitch) st.noStitch = true;
  return st;
}
