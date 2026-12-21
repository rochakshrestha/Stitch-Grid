import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHotkey } from '@tanstack/react-hotkeys';
import { ArrowLeftRight, Check, Eraser, MousePointer2, Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  normalizeHex,
  usesStitchSemantics,
  type ChartOp,
  type ChartRecord,
  type ChartStats,
  type PaletteColor,
  type StitchSpec,
} from '@stitchgrid/core';
import { cn, contrastText } from '@/lib/utils';

interface PaletteRailProps {
  doc: ChartRecord;
  stats: ChartStats;
  selectedColorId: string;
  orientation?: 'vertical' | 'horizontal';
  onSelectColor: (id: string) => void;
  onOps: (ops: ChartOp[], label: string) => void;
  /** Select every stitch of a palette color on the chart (switches to the Select tool). */
  onSelectColorStitches: (colorId: string) => void;
}

interface AnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface HoverState {
  id: string;
  rect: AnchorRect;
}

export function PaletteRail({
  doc,
  stats,
  selectedColorId,
  orientation = 'vertical',
  onSelectColor,
  onOps,
  onSelectColorStitches,
}: PaletteRailProps) {
  const vertical = orientation === 'vertical';
  const supportsStitches = usesStitchSemantics(doc.craft) || doc.palette.some((c) => c.stitch !== undefined);

  const [hover, setHover] = useState<HoverState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addingOpen, setAddingOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const hideTimer = useRef<number | null>(null);
  const prevPaletteLen = useRef(doc.palette.length);

  const cancelHide = () => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  const scheduleHide = () => {
    cancelHide();
    hideTimer.current = window.setTimeout(() => setHover(null), 200);
  };

  function showHover(colorId: string, el: HTMLElement) {
    if (!vertical) return;
    cancelHide();
    const r = el.getBoundingClientRect();
    setHover({ id: colorId, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } });
  }

  // Select freshly added color.
  useEffect(() => {
    if (doc.palette.length > prevPaletteLen.current) {
      const last = doc.palette[doc.palette.length - 1];
      if (last) onSelectColor(last.id);
    }
    prevPaletteLen.current = doc.palette.length;
    if (editingId && !doc.palette.some((c) => c.id === editingId)) setEditingId(null);
  }, [doc.palette, editingId, onSelectColor]);

  useEffect(() => () => cancelHide(), []);

  useEffect(() => {
    if (!hover) return;
    const close = () => setHover(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [hover]);

  const hoveredColor = hover ? doc.palette.find((c) => c.id === hover.id) : null;
  const hoveredCount = hoveredColor ? (stats.palette.find((p) => p.id === hoveredColor.id)?.count ?? 0) : 0;
  const editingColor = editingId ? (doc.palette.find((c) => c.id === editingId) ?? null) : null;

  const addButtonCls = vertical
    ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-dashed border-line-strong text-ink-soft transition hover:border-ink/40 hover:bg-white hover:text-ink cursor-pointer'
    : 'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-dashed border-line-strong text-ink-soft transition hover:border-ink/40 hover:bg-white hover:text-ink cursor-pointer';
  const manageButtonCls = vertical
    ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-transparent text-ink-soft transition hover:border-line hover:bg-white hover:text-ink cursor-pointer'
    : 'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-ink-soft transition hover:bg-white hover:text-ink cursor-pointer';

  const swatches = doc.palette.map((color) => {
    const selected = color.id === selectedColorId;
    return (
      <button
        key={color.id}
        type="button"
        onClick={() => onSelectColor(color.id)}
        onMouseEnter={(e) => showHover(color.id, e.currentTarget)}
        onMouseLeave={vertical ? scheduleHide : undefined}
        onFocus={vertical ? (e) => showHover(color.id, e.currentTarget) : undefined}
        onBlur={vertical ? scheduleHide : undefined}
        title={`${color.name} (${color.symbol})${vertical ? ' — hover for settings' : ''}`}
        aria-label={`Select ${color.name}`}
        aria-pressed={selected}
        className={cn(
          'flex items-center justify-center font-bold ring-1 ring-black/10 transition-all cursor-pointer',
          vertical
            ? 'h-9 w-9 shrink-0 rounded-xl text-[11px] hover:scale-105'
            : 'h-7 min-w-0 max-w-7 flex-1 basis-0 rounded-lg text-[10px]',
          selected && (vertical ? 'scale-105 shadow-soft ring-2 ring-ink ring-offset-2 ring-offset-cream' : 'shadow-soft ring-2 ring-ink ring-offset-1 ring-offset-cream'),
        )}
        style={{ background: color.hex, color: contrastText(color.hex) }}
      >
        {color.symbol}
      </button>
    );
  });

  const rail =
    vertical ? (
      <div className="hidden w-[56px] shrink-0 flex-col items-center border-r border-line bg-cream/70 py-3 sm:flex">
        <div className="thin-scroll flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto px-1">
          {swatches}
        </div>
        <div className="mt-2 flex shrink-0 flex-col items-center gap-1.5 border-t border-line/70 pt-2">
          <button type="button" onClick={() => setAddingOpen(true)} title="Add a color" aria-label="Add a color" className={addButtonCls}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setManagerOpen(true)} title="Manage palette" aria-label="Manage palette" className={manageButtonCls}>
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>
    ) : (
      <div className="flex w-full min-w-0 items-center gap-1 overflow-hidden">
        {swatches}
        <span className="mx-0.5 h-5 w-px shrink-0 bg-line" />
        <button type="button" onClick={() => setAddingOpen(true)} title="Add a color" aria-label="Add a color" className={addButtonCls}>
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={() => setManagerOpen(true)} title="Manage palette" aria-label="Manage palette" className={manageButtonCls}>
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>
    );

  return (
    <>
      {rail}

      {hover && hoveredColor && vertical && (
        <ColorHoverCard
          key={`${hoveredColor.id}-${hover.rect.left}-${hover.rect.top}`}
          color={hoveredColor}
          count={hoveredCount}
          canDelete={doc.palette.length > 1}
          supportsStitches={supportsStitches}
          anchor={hover.rect}
          onPointerEnter={cancelHide}
          onPointerLeave={scheduleHide}
          onSelectStitches={() => {
            cancelHide();
            setHover(null);
            onSelectColorStitches(hoveredColor.id);
          }}
          onEdit={() => {
            cancelHide();
            setHover(null);
            setEditingId(hoveredColor.id);
          }}
          onRemove={() => {
            cancelHide();
            setHover(null);
            onOps([{ type: 'paletteRemove', id: hoveredColor.id }], 'Remove color');
          }}
        />
      )}

      {addingOpen &&
        createPortal(
          <AddColorDialog
            supportsStitches={supportsStitches}
            onClose={() => setAddingOpen(false)}
            onAdd={(op) => {
              onOps([op], 'Add color');
              setAddingOpen(false);
            }}
          />,
          document.body,
        )}

      {editingColor &&
        createPortal(
          <EditColorDialog
            key={editingColor.id}
            color={editingColor}
            supportsStitches={supportsStitches}
            onClose={() => setEditingId(null)}
            onSave={(op) => {
              onOps([op], 'Edit color');
              setEditingId(null);
            }}
          />,
          document.body,
        )}

      {managerOpen &&
        createPortal(
          <PaletteManagerDialog
            doc={doc}
            stats={stats}
            selectedColorId={selectedColorId}
            onClose={() => setManagerOpen(false)}
            onSelectColor={(id) => {
              onSelectColor(id);
              setManagerOpen(false);
            }}
            onSelectStitches={(id) => {
              setManagerOpen(false);
              onSelectColorStitches(id);
            }}
            onEdit={(id) => setEditingId(id)}
            onAdd={() => setAddingOpen(true)}
            onOps={onOps}
          />,
          document.body,
        )}
    </>
  );
}

/* ---------------------------------- Hover card ---------------------------------- */

interface ColorHoverCardProps {
  color: PaletteColor;
  count: number;
  canDelete: boolean;
  supportsStitches: boolean;
  anchor: AnchorRect;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onSelectStitches: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

function ColorHoverCard({
  color,
  count,
  canDelete,
  supportsStitches,
  anchor,
  onPointerEnter,
  onPointerLeave,
  onSelectStitches,
  onEdit,
  onRemove,
}: ColorHoverCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.right + 10, top: anchor.top });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({
      left: Math.max(12, Math.min(anchor.right + 10, window.innerWidth - rect.width - 12)),
      top: Math.max(12, Math.min(anchor.top + anchor.height / 2 - rect.height / 2, window.innerHeight - rect.height - 12)),
    });
  }, [anchor]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${color.name} settings`}
      style={{ left: pos.left, top: pos.top }}
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
      onFocus={onPointerEnter}
      onBlur={onPointerLeave}
      className="animate-pop fixed z-[45] w-[248px] rounded-2xl border border-line bg-cream p-3 shadow-pop"
    >
      <div className="flex items-start gap-2.5">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[12px] font-bold ring-1 ring-black/10"
          style={{ background: color.hex, color: contrastText(color.hex) }}
        >
          {color.symbol}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] leading-tight font-semibold text-ink">{color.name}</div>
          <div className="mt-0.5 font-mono text-[10px] text-ink-soft">{color.hex}</div>
          <div className="mt-0.5 text-[10px] font-medium text-ink-soft">
            {count} {count === 1 ? 'stitch' : 'stitches'} on chart
          </div>
        </div>
      </div>

      {supportsStitches && color.stitch && (
        <div className="mt-2 rounded-lg bg-paper/70 px-2 py-1.5 text-[10px] leading-snug text-ink-soft">
          Stitch <span className="font-mono font-semibold text-ink">{color.stitch.code}</span>
          {color.stitch.noStitch
            ? ' · no stitch'
            : ` · uses ${color.stitch.consumes ?? 1}, makes ${color.stitch.produces ?? 1}`}
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-1 border-t border-line/70 pt-2.5">
        <button
          type="button"
          onClick={onSelectStitches}
          disabled={count === 0}
          title={count === 0 ? 'No stitches of this color yet' : `Select all ${count} ${count === 1 ? 'stitch' : 'stitches'}`}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
        >
          <MousePointer2 className="h-3.5 w-3.5" /> Select all
        </button>
        <button
          type="button"
          onClick={onEdit}
          title="Edit name, hex and stitch settings"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-teal transition hover:bg-teal-soft cursor-pointer"
        >
          <Pencil className="h-3.5 w-3.5" /> Edit
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={!canDelete}
          title={canDelete ? `Remove ${color.name}` : 'A chart needs at least one color'}
          aria-label={`Remove ${color.name}`}
          className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft transition hover:bg-coral-soft hover:text-coral-dark disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------- Dialogs ---------------------------------- */

interface DialogShellProps {
  title: string;
  subtitle?: string;
  maxWidth?: string;
  zClassName?: string;
  onClose: () => void;
  children: ReactNode;
}

function DialogShell({ title, subtitle, maxWidth = 'max-w-md', zClassName = 'z-50', onClose, children }: DialogShellProps) {
  useHotkey('Escape', onClose);

  return (
    <div className={cn('fixed inset-0 flex items-center justify-center p-2 sm:p-4', zClassName)}>
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'animate-pop relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop',
          maxWidth,
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-[19px] leading-tight font-semibold text-ink">{title}</h2>
            {subtitle && <p className="mt-1 text-[12px] leading-snug text-ink-soft">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="icon-btn -mt-1 -mr-1 h-8 w-8" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

interface EditColorDialogProps {
  color: PaletteColor;
  supportsStitches: boolean;
  onClose: () => void;
  onSave: (op: ChartOp) => void;
}

function EditColorDialog({ color, supportsStitches, onClose, onSave }: EditColorDialogProps) {
  const [name, setName] = useState(color.name);
  const [hex, setHex] = useState(color.hex);
  const [symbol, setSymbol] = useState(color.symbol);
  const [code, setCode] = useState(color.stitch?.code ?? '');
  const [consumes, setConsumes] = useState(String(color.stitch?.consumes ?? 1));
  const [produces, setProduces] = useState(String(color.stitch?.produces ?? 1));
  const [noStitch, setNoStitch] = useState(Boolean(color.stitch?.noStitch));
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Name cannot be empty.');
      return;
    }
    let normalizedHex: string;
    try {
      normalizedHex = normalizeHex(hex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid hex color.');
      return;
    }
    let stitch: StitchSpec | null = null;
    if (supportsStitches) {
      try {
        stitch = stitchFromFields(code, consumes, produces, noStitch);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid stitch settings.');
        return;
      }
    }
    const trimmedSymbol = symbol.trim();
    onSave({
      type: 'paletteUpdate',
      id: color.id,
      name: trimmedName,
      hex: normalizedHex,
      ...(trimmedSymbol ? { symbol: trimmedSymbol } : {}),
      ...(supportsStitches ? { stitch } : {}),
    });
  }

  return (
    <DialogShell title="Edit color" subtitle="Name, swatch color and stitch settings." zClassName="z-[55]" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <ColorFields
          name={name}
          onNameChange={setName}
          hex={hex}
          onHexChange={setHex}
          symbol={symbol}
          onSymbolChange={setSymbol}
          previewSymbol={symbol.trim() || color.symbol}
        />
        {supportsStitches && (
          <StitchFields
            code={code}
            onCodeChange={setCode}
            consumes={consumes}
            onConsumesChange={setConsumes}
            produces={produces}
            onProducesChange={setProduces}
            noStitch={noStitch}
            onNoStitchChange={setNoStitch}
          />
        )}
        {error && <p className="text-[11.5px] font-medium text-coral-dark">{error}</p>}
        <div className="flex items-center justify-end gap-1.5 pt-1">
          <button type="button" onClick={onClose} className="btn btn-ghost px-3 py-2 text-[12px]">
            Cancel
          </button>
          <button type="submit" className="btn btn-dark px-3.5 py-2 text-[12px]">
            <Check className="h-3.5 w-3.5" /> Save changes
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

interface AddColorDialogProps {
  supportsStitches: boolean;
  onClose: () => void;
  onAdd: (op: ChartOp) => void;
}

function AddColorDialog({ supportsStitches, onClose, onAdd }: AddColorDialogProps) {
  const [name, setName] = useState('');
  const [hex, setHex] = useState('#22736c');
  const [symbol, setSymbol] = useState('');
  const [code, setCode] = useState('');
  const [consumes, setConsumes] = useState('1');
  const [produces, setProduces] = useState('1');
  const [noStitch, setNoStitch] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Give the color a name.');
      return;
    }
    let normalizedHex: string;
    try {
      normalizedHex = normalizeHex(hex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid hex color.');
      return;
    }
    let stitch: StitchSpec | null = null;
    if (supportsStitches) {
      try {
        stitch = stitchFromFields(code, consumes, produces, noStitch);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid stitch settings.');
        return;
      }
    }
    const trimmedSymbol = symbol.trim();
    onAdd({
      type: 'paletteAdd',
      color: {
        name: trimmedName,
        hex: normalizedHex,
        ...(trimmedSymbol ? { symbol: trimmedSymbol } : {}),
        ...(stitch ? { stitch } : {}),
      },
    });
  }

  return (
    <DialogShell
      title="Add color"
      subtitle="Symbol is auto-assigned if left blank. You can also use the new color as a pattern char."
      zClassName="z-[55]"
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <ColorFields
          name={name}
          onNameChange={setName}
          hex={hex}
          onHexChange={setHex}
          symbol={symbol}
          onSymbolChange={setSymbol}
          previewSymbol={symbol.trim().slice(0, 1)}
          namePlaceholder="Name — e.g. Teal"
          autoFocusName
        />
        {supportsStitches && (
          <StitchFields
            code={code}
            onCodeChange={setCode}
            consumes={consumes}
            onConsumesChange={setConsumes}
            produces={produces}
            onProducesChange={setProduces}
            noStitch={noStitch}
            onNoStitchChange={setNoStitch}
          />
        )}
        {error && <p className="text-[11.5px] font-medium text-coral-dark">{error}</p>}
        <div className="flex items-center justify-end gap-1.5 pt-1">
          <button type="button" onClick={onClose} className="btn btn-ghost px-3 py-2 text-[12px]">
            Cancel
          </button>
          <button type="submit" className="btn btn-primary px-3.5 py-2 text-[12px]">
            Add to palette
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

interface ColorFieldsProps {
  name: string;
  onNameChange: (value: string) => void;
  hex: string;
  onHexChange: (value: string) => void;
  symbol: string;
  onSymbolChange: (value: string) => void;
  previewSymbol: string;
  namePlaceholder?: string;
  autoFocusName?: boolean;
}

function ColorFields({
  name,
  onNameChange,
  hex,
  onHexChange,
  symbol,
  onSymbolChange,
  previewSymbol,
  namePlaceholder = 'Color name',
  autoFocusName = false,
}: ColorFieldsProps) {
  const previewHex = normalizeHexSafe(hex) ?? '#000000';
  return (
    <>
      <div className="flex items-end gap-2">
        <span
          className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[12px] font-bold ring-1 ring-black/10"
          style={{ background: previewHex, color: contrastText(previewHex) }}
          aria-hidden="true"
        >
          {previewSymbol.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <label className="label" htmlFor="palette-color-name">
            Name
          </label>
          <input
            id="palette-color-name"
            className="input px-3 py-2 text-[13px]"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder={namePlaceholder}
            aria-label="Color name"
            autoFocus={autoFocusName}
          />
        </div>
      </div>
      <div className="grid grid-cols-[72px_minmax(0,1fr)_76px] gap-2">
        <div>
          <label className="label" htmlFor="palette-color-picker">
            Swatch
          </label>
          <input
            id="palette-color-picker"
            type="color"
            className="h-10 w-full cursor-pointer rounded-xl border border-line-strong bg-cream p-1"
            value={normalizeHexSafe(hex) ?? '#000000'}
            onChange={(e) => onHexChange(e.target.value)}
            aria-label="Pick color"
          />
        </div>
        <div>
          <label className="label" htmlFor="palette-color-hex">
            Hex
          </label>
          <input
            id="palette-color-hex"
            className="input px-3 py-2 font-mono text-[13px]"
            value={hex}
            onChange={(e) => onHexChange(e.target.value)}
            placeholder="#22736c"
            aria-label="Hex color"
          />
        </div>
        <div>
          <label className="label" htmlFor="palette-color-symbol">
            Symbol
          </label>
          <input
            id="palette-color-symbol"
            className="input px-2 py-2 text-center text-[13px]"
            value={symbol}
            onChange={(e) => onSymbolChange(e.target.value.slice(0, 2))}
            placeholder="Sym"
            aria-label="Symbol"
          />
        </div>
      </div>
    </>
  );
}

interface StitchFieldsProps {
  code: string;
  onCodeChange: (value: string) => void;
  consumes: string;
  onConsumesChange: (value: string) => void;
  produces: string;
  onProducesChange: (value: string) => void;
  noStitch: boolean;
  onNoStitchChange: (value: boolean) => void;
}

function StitchFields({
  code,
  onCodeChange,
  consumes,
  onConsumesChange,
  produces,
  onProducesChange,
  noStitch,
  onNoStitchChange,
}: StitchFieldsProps) {
  return (
    <div className="rounded-xl border border-line bg-white/60 p-3">
      <div className="mb-2 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Stitch settings</div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[92px] flex-1">
          <label className="label" htmlFor="palette-stitch-code">
            Code
          </label>
          <input
            id="palette-stitch-code"
            className="input px-2 py-2 text-center font-mono text-[12px]"
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            placeholder="e.g. k"
            aria-label="Stitch code"
            maxLength={16}
          />
        </div>
        <div>
          <label className="label" htmlFor="palette-stitch-uses">
            Uses
          </label>
          <input
            id="palette-stitch-uses"
            className="input w-16 px-1.5 py-2 text-center text-[12px]"
            value={consumes}
            onChange={(e) => onConsumesChange(e.target.value)}
            inputMode="decimal"
            aria-label="Stitches consumed"
          />
        </div>
        <div>
          <label className="label" htmlFor="palette-stitch-makes">
            Makes
          </label>
          <input
            id="palette-stitch-makes"
            className="input w-16 px-1.5 py-2 text-center text-[12px]"
            value={produces}
            onChange={(e) => onProducesChange(e.target.value)}
            inputMode="decimal"
            aria-label="Stitches produced"
          />
        </div>
      </div>
      <label className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-ink-soft">
        <input
          type="checkbox"
          checked={noStitch}
          onChange={(e) => onNoStitchChange(e.target.checked)}
          className="h-3.5 w-3.5 accent-[#0f766e]"
        />
        No stitch (spacer)
      </label>
      <p className="mt-1.5 text-[10.5px] leading-snug text-ink-soft">
        Leave code blank for a plain color. “Uses” and “makes” power the pattern check.
      </p>
    </div>
  );
}

interface PaletteManagerDialogProps {
  doc: ChartRecord;
  stats: ChartStats;
  selectedColorId: string;
  onClose: () => void;
  onSelectColor: (id: string) => void;
  onSelectStitches: (id: string) => void;
  onEdit: (id: string) => void;
  onAdd: () => void;
  onOps: (ops: ChartOp[], label: string) => void;
}

function PaletteManagerDialog({
  doc,
  stats,
  selectedColorId,
  onClose,
  onSelectColor,
  onSelectStitches,
  onEdit,
  onAdd,
  onOps,
}: PaletteManagerDialogProps) {
  const [swapping, setSwapping] = useState(false);
  const [swapA, setSwapA] = useState('');
  const [swapB, setSwapB] = useState('');
  const [swapError, setSwapError] = useState<string | null>(null);

  const unusedIds = doc.palette
    .filter((c) => (stats.palette.find((p) => p.id === c.id)?.count ?? 0) === 0)
    .map((c) => c.id);
  const swapAValue = doc.palette.some((c) => c.id === swapA) ? swapA : (doc.palette[0]?.id ?? '');
  const swapBValue =
    doc.palette.some((c) => c.id === swapB) && swapB !== swapAValue
      ? swapB
      : (doc.palette.find((c) => c.id !== swapAValue)?.id ?? swapAValue);

  function openSwap() {
    const a = doc.palette.some((c) => c.id === selectedColorId) ? selectedColorId : (doc.palette[0]?.id ?? '');
    const b = doc.palette.find((c) => c.id !== a)?.id ?? a;
    setSwapA(a);
    setSwapB(b);
    setSwapError(null);
    setSwapping(true);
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
    onOps(
      keepOne.map((id) => ({ type: 'paletteRemove', id })),
      'Remove unused colors',
    );
    setSwapping(false);
  }

  return (
    <DialogShell
      title="Palette"
      subtitle="Pick, edit or clean up colors. Hover a swatch in the left rail for quick actions."
      maxWidth="max-w-lg"
      onClose={onClose}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          {doc.palette.map((color) => {
            const count = stats.palette.find((p) => p.id === color.id)?.count ?? 0;
            return (
              <div
                key={color.id}
                className="flex items-center gap-1 rounded-xl border border-line/70 bg-white/55 px-1.5 py-1 transition hover:bg-white"
              >
                <button
                  type="button"
                  onClick={() => onSelectColor(color.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 text-left cursor-pointer"
                  title={`Use ${color.name}`}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ring-1 ring-black/10"
                    style={{ background: color.hex, color: contrastText(color.hex) }}
                  >
                    {color.symbol}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] leading-tight font-semibold text-ink">{color.name}</span>
                    <span className="block truncate font-mono text-[10px] leading-tight text-ink-soft">
                      {color.hex}
                      {color.stitch
                        ? ` · ${color.stitch.code}${color.stitch.noStitch ? ' (no stitch)' : color.stitch.consumes !== undefined || color.stitch.produces !== undefined ? ` ${color.stitch.consumes ?? 1}→${color.stitch.produces ?? 1}` : ''}`
                        : ''}
                    </span>
                  </span>
                </button>
                <span className="w-8 text-right text-[11px] font-semibold tabular-nums text-ink-soft" title={`${count} stitches`}>
                  {count}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectStitches(color.id)}
                  disabled={count === 0}
                  className="icon-btn h-7 w-7"
                  aria-label={`Select all ${color.name} stitches`}
                  title={count === 0 ? 'No stitches of this color yet' : `Select all ${count} ${count === 1 ? 'stitch' : 'stitches'} of ${color.name}`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(color.id)}
                  className="icon-btn h-7 w-7"
                  aria-label={`Edit ${color.name}`}
                  title="Edit color"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOps([{ type: 'paletteRemove', id: color.id }], 'Remove color')}
                  disabled={doc.palette.length <= 1}
                  className="icon-btn h-7 w-7 hover:text-coral-dark"
                  aria-label={`Remove ${color.name}`}
                  title={doc.palette.length <= 1 ? 'A chart needs at least one color' : 'Remove color'}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-ink transition hover:border-line-strong cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add color
          </button>
          <button
            type="button"
            onClick={openSwap}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink cursor-pointer"
            title="Swap all stitches of two colors with each other"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" /> Swap colors
          </button>
          <button
            type="button"
            onClick={removeUnused}
            disabled={unusedIds.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
            title={unusedIds.length === 0 ? 'Every palette color is used in the chart' : 'Remove palette colors with 0 stitches'}
          >
            <Eraser className="h-3.5 w-3.5" /> Remove unused{unusedIds.length > 0 ? ` (${unusedIds.length})` : ''}
          </button>
        </div>

        {swapping && (
          <div className="animate-pop rounded-xl border border-ink/25 bg-white p-3 shadow-soft">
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
      </div>
    </DialogShell>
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
