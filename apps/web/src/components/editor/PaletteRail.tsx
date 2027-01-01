import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowLeftRight,
  Check,
  GripVertical,
  Merge,
  MousePointer2,
  Pencil,
  Plus,
  Replace,
  Trash2,
  X,
} from 'lucide-react';
import {
  LIMITS,
  type ChartOp,
  type ChartRecord,
  type PaletteColor,
  type StitchSpec,
  type computeStats,
} from '@stitchgrid/core';
import { perceptualColorDistance } from '@/lib/selection';
import { cn, contrastText } from '@/lib/utils';

type ChartStats = ReturnType<typeof computeStats>;

interface PopoverAnchor {
  x: number;
  y: number;
}

type ActivePopover =
  | { kind: 'edit'; colorId: string; anchor: PopoverAnchor }
  | { kind: 'add'; anchor: PopoverAnchor }
  | { kind: 'dedupe'; anchor: PopoverAnchor }
  | null;

interface DuplicateGroup {
  keep: PaletteColor;
  remove: PaletteColor[];
  totalStitches: number;
}

/** Group near-duplicate shades greedily, keeping the most-used color in each cluster. */
function findDuplicateGroups(
  palette: PaletteColor[],
  visibleCounts: Map<string, number>,
  threshold: number,
): DuplicateGroup[] {
  if (palette.length < 2 || threshold <= 0) return [];
  // Highest stitch count first, preserving palette order on ties.
  const order = palette
    .map((c, idx) => ({ c, idx, count: visibleCounts.get(c.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.idx - b.idx);

  const claimed = new Set<string>();
  const groups: DuplicateGroup[] = [];

  for (const anchor of order) {
    if (claimed.has(anchor.c.id)) continue;
    claimed.add(anchor.c.id);
    const members: PaletteColor[] = [];
    for (const candidate of order) {
      if (claimed.has(candidate.c.id)) continue;
      if (perceptualColorDistance(anchor.c.hex, candidate.c.hex) <= threshold) {
        claimed.add(candidate.c.id);
        members.push(candidate.c);
      }
    }
    if (members.length > 0) {
      const totalStitches =
        anchor.count + members.reduce((sum, m) => sum + (visibleCounts.get(m.id) ?? 0), 0);
      groups.push({ keep: anchor.c, remove: members, totalStitches });
    }
  }
  return groups;
}

function normalizeHexDraft(raw: string): string | null {
  const trimmed = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }
  return null;
}

interface StitchPreset {
  code: string;
  label: string;
  consumes: number;
  produces: number;
  noStitch?: boolean;
}

const KNITTING_STITCH_PRESETS: StitchPreset[] = [
  { code: 'k', label: 'k', consumes: 1, produces: 1 },
  { code: 'p', label: 'p', consumes: 1, produces: 1 },
  { code: 'yo', label: 'yo', consumes: 0, produces: 1 },
  { code: 'k2tog', label: 'k2tog', consumes: 2, produces: 1 },
  { code: 'ssk', label: 'ssk', consumes: 2, produces: 1 },
  { code: 'sl', label: 'sl', consumes: 1, produces: 1 },
  { code: '-', label: 'no stitch', consumes: 0, produces: 0, noStitch: true },
];

const CROCHET_STITCH_PRESETS: StitchPreset[] = [
  { code: 'sc', label: 'sc', consumes: 1, produces: 1 },
  { code: 'dc', label: 'dc', consumes: 1, produces: 1 },
  { code: 'ch', label: 'ch', consumes: 1, produces: 1 },
  { code: 'inc', label: 'inc', consumes: 1, produces: 2 },
  { code: 'dec', label: 'dec', consumes: 2, produces: 1 },
  { code: 'sl st', label: 'sl st', consumes: 1, produces: 1 },
  { code: '-', label: 'no stitch', consumes: 0, produces: 0, noStitch: true },
];

const YARN_COLOR_PRESETS: Array<{ name: string; hex: string }> = [
  { name: 'Cream', hex: '#f6eedc' },
  { name: 'Charcoal', hex: '#2a3337' },
  { name: 'Teal', hex: '#22736c' },
  { name: 'Coral', hex: '#e0603c' },
  { name: 'Mustard', hex: '#e2aa2b' },
  { name: 'Sage', hex: '#7ea18b' },
];

function stitchEqual(a?: StitchSpec | null, b?: StitchSpec | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.code === b.code &&
    (a.consumes ?? 1) === (b.consumes ?? 1) &&
    (a.produces ?? 1) === (b.produces ?? 1) &&
    Boolean(a.noStitch) === Boolean(b.noStitch)
  );
}

function FloatingCard({
  anchor,
  preferAbove = false,
  onClose,
  title,
  widthClass = 'w-[272px]',
  children,
}: {
  anchor: PopoverAnchor;
  preferAbove?: boolean;
  onClose: () => void;
  title: string;
  widthClass?: string;
  children: React.ReactNode;
}) {
  return (
    <Popover.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Popover.Anchor asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: anchor.x, top: anchor.y, width: 1, height: 1, pointerEvents: 'none' }}
        />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side={preferAbove ? 'top' : 'right'}
          align={preferAbove ? 'center' : 'start'}
          sideOffset={10}
          collisionPadding={10}
          aria-label={title}
          className={cn(
            'card z-[66] max-h-[calc(100dvh-20px)] overflow-y-auto rounded-2xl border-line bg-cream p-3 shadow-pop outline-none',
            widthClass,
          )}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="truncate text-[12px] font-semibold text-ink">{title}</span>
            <Popover.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-soft transition hover:bg-ink/7 hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </Popover.Close>
          </div>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

type SortableHandle = Pick<ReturnType<typeof useSortable>, 'setActivatorNodeRef' | 'attributes' | 'listeners'>;

function SortablePaletteItem({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: (handle: SortableHandle) => ReactNode;
}) {
  const { setNodeRef, transform, transition, isDragging, setActivatorNodeRef, attributes, listeners } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      className={cn(className, isDragging && 'relative z-20 opacity-70')}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {children({ setActivatorNodeRef, attributes, listeners })}
    </div>
  );
}

export function PaletteRail({
  orientation,
  doc,
  stats,
  selectedColorId,
  onSelectColor,
  onOps,
  onSelectColorStitches,
  onNotify,
  hasSelection,
  onSwapInSelection,
}: {
  orientation: 'vertical' | 'horizontal';
  doc: ChartRecord;
  stats: ChartStats;
  selectedColorId: string;
  onSelectColor: (id: string, options?: { activateTool?: boolean }) => void;
  onOps: (ops: ChartOp[], note: string) => void;
  onSelectColorStitches: (colorId: string) => void;
  onNotify?: (text: string, kind?: 'info' | 'success' | 'error') => void;
  hasSelection: boolean;
  onSwapInSelection: (aId: string, bId: string) => boolean;
}) {
  const [popover, setPopover] = useState<ActivePopover>(null);
  const lastSwatchClickRef = useRef<{ id: string; time: number } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const paletteIds = useMemo(() => doc.palette.map((c) => c.id), [doc.palette]);
  const [draggingColorId, setDraggingColorId] = useState<string | null>(null);
  const draggingColor = draggingColorId ? doc.palette.find((c) => c.id === draggingColorId) ?? null : null;
  const handlePaletteDragStart = (event: DragStartEvent) => {
    setDraggingColorId(String(event.active.id));
  };
  const handlePaletteDragEnd = (event: DragEndEvent) => {
    setDraggingColorId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = doc.palette.findIndex((c) => c.id === active.id);
    const to = doc.palette.findIndex((c) => c.id === over.id);
    if (from < 0 || to < 0) return;
    onOps([{ type: 'paletteReorder', id: String(active.id), toIndex: to }], `Reorder palette color ${doc.palette[from]!.name}`);
  };

  // Add color form
  const [newName, setNewName] = useState('');
  const [newHex, setNewHex] = useState('#e76f51');

  // Edit / merge / swap form
  const [editName, setEditName] = useState('');
  const [editHex, setEditHex] = useState('#000000');
  const [editSymbol, setEditSymbol] = useState('');
  const [editStitchOpen, setEditStitchOpen] = useState(false);
  const [editStitchCode, setEditStitchCode] = useState('');
  const [editStitchConsumes, setEditStitchConsumes] = useState('1');
  const [editStitchProduces, setEditStitchProduces] = useState('1');
  const [editStitchNoStitch, setEditStitchNoStitch] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [targetId, setTargetId] = useState('');
  const [swapId, setSwapId] = useState('');

  const isStitchCraft = doc.craft === 'knitting' || doc.craft === 'crochet';
  const stitchPresets = doc.craft === 'crochet' ? CROCHET_STITCH_PRESETS : KNITTING_STITCH_PRESETS;

  // Auto-merge near-duplicates slider
  const [threshold, setThreshold] = useState(10);

  const visibleCountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of stats.palette) map.set(p.id, p.count);
    return map;
  }, [stats.palette]);

  const unusedColors = useMemo(
    () => doc.palette.filter((c) => (visibleCountById.get(c.id) ?? 0) === 0),
    [doc.palette, visibleCountById],
  );
  // Always keep at least one color in the palette.
  const removableUnusedCount =
    unusedColors.length >= doc.palette.length
      ? Math.max(0, doc.palette.length - 1)
      : unusedColors.length;

  const duplicateGroups = useMemo(
    () => findDuplicateGroups(doc.palette, visibleCountById, threshold),
    [doc.palette, visibleCountById, threshold],
  );
  const duplicateRemoveCount = duplicateGroups.reduce((sum, g) => sum + g.remove.length, 0);

  const editingColor =
    popover?.kind === 'edit' ? doc.palette.find((c) => c.id === popover.colorId) ?? null : null;

  // Close edit popover if the color was removed externally (undo, etc.)
  useEffect(() => {
    if (popover?.kind === 'edit' && !editingColor) setPopover(null);
  }, [popover, editingColor]);

  const openEditPopover = (color: PaletteColor, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const anchor =
      orientation === 'horizontal'
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : { x: rect.right + 10, y: rect.top - 6 };
    const others = doc.palette.filter((c) => c.id !== color.id);
    setEditName(color.name);
    setEditHex(color.hex);
    setEditSymbol(color.symbol);
    setEditStitchOpen(isStitchCraft || Boolean(color.stitch));
    setEditStitchCode(color.stitch?.code ?? '');
    setEditStitchConsumes(String(color.stitch?.noStitch ? 0 : (color.stitch?.consumes ?? 1)));
    setEditStitchProduces(String(color.stitch?.noStitch ? 0 : (color.stitch?.produces ?? 1)));
    setEditStitchNoStitch(Boolean(color.stitch?.noStitch));
    setEditError(null);
    setTargetId(others[0]?.id ?? '');
    setSwapId(others[0]?.id ?? '');
    setPopover({ kind: 'edit', colorId: color.id, anchor });
  };

  const openAddPopover = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const anchor =
      orientation === 'horizontal'
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : { x: rect.right + 10, y: rect.top - 6 };
    setNewName('');
    setNewHex('#e0603c');
    setPopover({ kind: 'add', anchor });
  };

  const openDedupePopover = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const anchor =
      orientation === 'horizontal'
        ? { x: rect.left + rect.width / 2, y: rect.top }
        : { x: rect.right + 10, y: rect.top - 40 };
    setPopover({ kind: 'dedupe', anchor });
  };

  const handleSwatchClick = (color: PaletteColor, el: HTMLElement) => {
    const now = Date.now();
    const last = lastSwatchClickRef.current;
    // Detect double activation ourselves so it works for mouse, keyboard and touch double-tap.
    if (last && last.id === color.id && now - last.time < 500) {
      lastSwatchClickRef.current = null;
      if (popover?.kind === 'edit' && popover.colorId === color.id) setPopover(null);
      else openEditPopover(color, el);
      return;
    }
    lastSwatchClickRef.current = { id: color.id, time: now };
    if (popover?.kind === 'edit') setPopover(null);
    onSelectColor(color.id, { activateTool: true });
  };

  const handleAddColor = () => {
    const normalized = normalizeHexDraft(newHex);
    if (!normalized) {
      onNotify?.('Enter a valid hex color like #e0603c.', 'error');
      return;
    }
    const cleanName = newName.trim() || `Color ${doc.palette.length + 1}`;
    onOps([{ type: 'paletteAdd', color: { name: cleanName, hex: normalized } }], `Add color ${cleanName}`);
    setPopover(null);
  };

  const handleSaveEdit = () => {
    if (!editingColor) return;
    const cleanName = editName.trim();
    if (!cleanName) {
      setEditError('Name cannot be empty.');
      return;
    }
    const normalizedHex = normalizeHexDraft(editHex);
    if (!normalizedHex) {
      setEditError('Use a valid hex code (e.g. #22736c).');
      return;
    }
    const sym = [...editSymbol.trim()][0] ?? '';
    if (!sym) {
      setEditError('Enter a 1-character symbol.');
      return;
    }
    const clash = doc.palette.find((c) => c.id !== editingColor.id && c.symbol === sym);
    if (clash) {
      setEditError(`"${sym}" is already used by ${clash.name}.`);
      return;
    }
    // Validate optional stitch metadata to match core normalizeStitch.
    const rawCode = editStitchCode.trim();
    let nextStitch: StitchSpec | null = null;
    if (editStitchNoStitch || rawCode.length > 0) {
      const code = rawCode || '-';
      if (code.length > 16) {
        setEditError('Stitch code must be 16 characters or fewer.');
        return;
      }
      const parseCount = (raw: string, label: string): number | null => {
        if (editStitchNoStitch) return 0;
        const n = raw.trim() === '' ? 1 : Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 999) {
          setEditError(`${label} must be between 0 and 999.`);
          return null;
        }
        return Math.round(n * 100) / 100;
      };
      const consumes = parseCount(editStitchConsumes, 'Uses');
      if (consumes === null) return;
      const produces = parseCount(editStitchProduces, 'Makes');
      if (produces === null) return;
      nextStitch = {
        code,
        consumes,
        produces,
        ...(editStitchNoStitch ? { noStitch: true } : {}),
      };
      if (editingColor.stitch?.label) nextStitch.label = editingColor.stitch.label;
    }

    setEditError(null);
    const patch: { name?: string; hex?: string; symbol?: string; stitch?: StitchSpec | null } = {};
    if (cleanName !== editingColor.name) patch.name = cleanName;
    if (normalizedHex !== editingColor.hex.toLowerCase()) patch.hex = normalizedHex;
    if (sym !== editingColor.symbol) patch.symbol = sym;
    if (!stitchEqual(editingColor.stitch ?? null, nextStitch)) patch.stitch = nextStitch;
    if (Object.keys(patch).length > 0) {
      onOps([{ type: 'paletteUpdate', id: editingColor.id, ...patch }], `Edit color ${cleanName}`);
      onNotify?.(`Updated ${cleanName}.`, 'success');
    }
    setPopover(null);
  };

  const handleReplace = (removeSource: boolean) => {
    if (!editingColor || !targetId || targetId === editingColor.id) return;
    const target = doc.palette.find((c) => c.id === targetId);
    if (!target) return;
    const ops: ChartOp[] = [
      { type: 'replaceColor', from: editingColor.id, to: target.id, allLayers: true },
    ];
    if (removeSource && doc.palette.length > 1) {
      ops.push({ type: 'paletteRemove', id: editingColor.id });
    }
    onOps(ops, removeSource ? `Merge ${editingColor.name} into ${target.name}` : `Replace ${editingColor.name} with ${target.name}`);
    if (removeSource && selectedColorId === editingColor.id) {
      onSelectColor(target.id);
    }
    onNotify?.(
      removeSource
        ? `Merged ${editingColor.name} into ${target.name} across all layers.`
        : `Replaced ${editingColor.name} with ${target.name} across all layers.`,
      'success',
    );
    setPopover(null);
  };

  const handleSwap = () => {
    if (!editingColor || !swapId || swapId === editingColor.id) return;
    const other = doc.palette.find((c) => c.id === swapId);
    if (!other) return;
    onOps(
      [{ type: 'swapColors', a: editingColor.id, b: other.id, allLayers: true }],
      `Swap ${editingColor.name} & ${other.name}`,
    );
    onNotify?.(`Swapped ${editingColor.name} and ${other.name} across all layers.`, 'success');
    setPopover(null);
  };

  const handleSwapInSelection = () => {
    if (!editingColor || !swapId || swapId === editingColor.id) return;
    const other = doc.palette.find((c) => c.id === swapId);
    if (!other) return;
    if (onSwapInSelection(editingColor.id, other.id)) setPopover(null);
  };

  const handleRemoveSingle = () => {
    if (!editingColor || doc.palette.length <= 1) return;
    const fallback = doc.palette.find((c) => c.id !== editingColor.id);
    const totalUsed = visibleCountById.get(editingColor.id) ?? 0;
    onOps([{ type: 'paletteRemove', id: editingColor.id }], `Remove color ${editingColor.name}`);
    if (selectedColorId === editingColor.id && fallback) onSelectColor(fallback.id);
    onNotify?.(
      totalUsed > 0
        ? `Removed ${editingColor.name} and cleared ${totalUsed} ${totalUsed === 1 ? 'stitch' : 'stitches'}.`
        : `Removed unused color ${editingColor.name}.`,
      'success',
    );
    setPopover(null);
  };

  const handleRemoveUnused = () => {
    if (removableUnusedCount === 0) {
      onNotify?.('Every color in the palette is currently used.', 'info');
      return;
    }
    const toRemove =
      unusedColors.length >= doc.palette.length
        ? unusedColors.slice(1)
        : unusedColors;
    const removeIds = new Set(toRemove.map((c) => c.id));
    onOps(
      toRemove.map((c) => ({ type: 'paletteRemove', id: c.id })),
      `Remove ${toRemove.length} unused ${toRemove.length === 1 ? 'color' : 'colors'}`,
    );
    if (removeIds.has(selectedColorId)) {
      const keep = doc.palette.find((c) => !removeIds.has(c.id));
      if (keep) onSelectColor(keep.id);
    }
    onNotify?.(
      `Removed ${toRemove.length} unused ${toRemove.length === 1 ? 'color' : 'colors'}.`,
      'success',
    );
  };

  const handleMergeDuplicates = () => {
    if (duplicateGroups.length === 0) return;
    const ops: ChartOp[] = [];
    const removedIds = new Set<string>();
    const redirectById = new Map<string, string>();
    for (const g of duplicateGroups) {
      for (const rem of g.remove) {
        ops.push({ type: 'replaceColor', from: rem.id, to: g.keep.id, allLayers: true });
        ops.push({ type: 'paletteRemove', id: rem.id });
        removedIds.add(rem.id);
        redirectById.set(rem.id, g.keep.id);
      }
    }
    onOps(
      ops,
      `Merge ${duplicateRemoveCount} similar ${duplicateRemoveCount === 1 ? 'shade' : 'shades'}`,
    );
    const redirected = redirectById.get(selectedColorId);
    if (redirected) onSelectColor(redirected);
    else if (removedIds.has(selectedColorId) && doc.palette[0]) onSelectColor(doc.palette[0].id);
    onNotify?.(
      `Merged ${duplicateRemoveCount} near-duplicate ${duplicateRemoveCount === 1 ? 'shade' : 'shades'} into ${duplicateGroups.length} ${duplicateGroups.length === 1 ? 'color' : 'colors'}.`,
      'success',
    );
    setPopover(null);
  };

  const renderPopovers = () => {
    if (!popover) return null;
    const preferAbove = orientation === 'horizontal';

    if (popover.kind === 'add') {
      return (
        <FloatingCard anchor={popover.anchor} preferAbove={preferAbove} onClose={() => setPopover(null)} title="Add palette color" widthClass="w-[244px]">
          <form
            className="space-y-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              handleAddColor();
            }}
          >
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-ink-soft">Color name</label>
              <input
                autoFocus
                className="input rounded-lg px-2.5 py-1.5 text-xs"
                placeholder={`Color ${doc.palette.length + 1}`}
                maxLength={40}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-ink-soft">Hex color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-line bg-white p-0.5"
                  value={normalizeHexDraft(newHex) ?? '#e0603c'}
                  onChange={(e) => setNewHex(e.target.value)}
                />
                <input
                  className="input flex-1 rounded-lg px-2.5 py-1.5 font-mono text-xs"
                  value={newHex}
                  onChange={(e) => setNewHex(e.target.value)}
                />
              </div>
            </div>
            <div>
              <div className="mb-1 text-[10.5px] font-semibold text-ink-soft">Quick yarn presets</div>
              <div className="grid grid-cols-6 gap-1">
                {YARN_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    title={`${preset.name} (${preset.hex})`}
                    aria-label={`Preset ${preset.name}`}
                    onClick={() => {
                      setNewName(preset.name);
                      setNewHex(preset.hex);
                    }}
                    className={cn(
                      'h-6 w-full rounded-md border transition hover:scale-105 cursor-pointer',
                      normalizeHexDraft(newHex) === preset.hex ? 'border-ink ring-2 ring-teal/50' : 'border-black/15',
                    )}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
              </div>
            </div>
            <div className="flex gap-1.5 pt-0.5">
              <button type="submit" className="btn btn-primary h-8 flex-1 py-0 text-xs shadow-[0_2px_0_#a53f23]">
                Add color
              </button>
              <button type="button" onClick={() => setPopover(null)} className="btn btn-outline h-8 px-3 py-0 text-xs">
                Cancel
              </button>
            </div>
          </form>
        </FloatingCard>
      );
    }

    if (popover.kind === 'dedupe') {
      return (
        <FloatingCard
          anchor={popover.anchor}
          preferAbove={preferAbove}
          onClose={() => setPopover(null)}
          title="Merge similar shades"
          widthClass="w-[288px]"
        >
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-ink-soft">
                <span>Similarity threshold</span>
                <span className="font-semibold text-ink tabular-nums">{threshold}</span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                step={1}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                aria-label="Color similarity threshold"
                className="h-1.5 w-full cursor-pointer accent-[#22736c]"
              />
              <div className="mt-1 flex justify-between text-[10px] text-ink-soft/75">
                <span>Strict</span>
                <span>Broad</span>
              </div>
            </div>

            {duplicateGroups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line-strong bg-paper/50 px-3 py-3 text-center text-[11.5px] text-ink-soft">
                No near-duplicate colors at this threshold. Raise the slider to group wider shades.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5 thin-scroll">
                  {duplicateGroups.map((g) => (
                    <div key={g.keep.id} className="rounded-xl border border-line bg-paper/60 p-2">
                      <div className="flex items-center gap-1.5">
                        <div className="flex -space-x-1">
                          {g.remove.map((rem) => (
                            <span
                              key={rem.id}
                              title={`${rem.name} (${rem.hex})`}
                              className="inline-block h-5 w-5 rounded-md border border-cream ring-1 ring-ink/15"
                              style={{ background: rem.hex }}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] text-ink-soft">→</span>
                        <span
                          className="inline-block h-5 w-5 shrink-0 rounded-md border border-ink/30"
                          style={{ background: g.keep.hex }}
                        />
                        <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-ink">{g.keep.name}</span>
                        <span className="shrink-0 text-[10px] font-medium text-ink-soft tabular-nums">
                          {g.totalStitches}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[10.5px] text-ink-soft">
                        Merges {g.remove.map((r) => r.name).join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleMergeDuplicates}
                  className="btn btn-dark h-8 w-full py-0 text-xs shadow-[0_2px_0_#0a1517]"
                >
                  <Merge className="h-3.5 w-3.5" />
                  Merge {duplicateRemoveCount} {duplicateRemoveCount === 1 ? 'shade' : 'shades'} across all layers
                </button>
              </div>
            )}
          </div>
        </FloatingCard>
      );
    }

    if (!editingColor) return null;
    const otherColors = doc.palette.filter((c) => c.id !== editingColor.id);
    const totalUsed = visibleCountById.get(editingColor.id) ?? 0;
    const visibleUsed = totalUsed;

    return (
      <FloatingCard
        anchor={popover.anchor}
        preferAbove={preferAbove}
        onClose={() => setPopover(null)}
        title={`Edit · ${editingColor.name}`}
        widthClass="w-[280px]"
      >
        <div className="space-y-3">
          {/* Edit name / hex / symbol */}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveEdit();
            }}
          >
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <label className="mb-0.5 block text-[10.5px] font-semibold text-ink-soft">Name</label>
                <input
                  className="input rounded-lg px-2 py-1 text-xs"
                  maxLength={40}
                  value={editName}
                  onChange={(e) => {
                    setEditName(e.target.value);
                    setEditError(null);
                  }}
                />
              </div>
              <div className="w-14 shrink-0">
                <label className="mb-0.5 block text-[10.5px] font-semibold text-ink-soft">Symbol</label>
                <input
                  className="input rounded-lg px-2 py-1 text-center text-xs font-bold"
                  value={editSymbol}
                  onChange={(e) => {
                    const chars = [...e.target.value];
                    setEditSymbol(chars[chars.length - 1] ?? '');
                    setEditError(null);
                  }}
                />
              </div>
            </div>
            <div>
              <label className="mb-0.5 block text-[10.5px] font-semibold text-ink-soft">Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-line bg-white p-0.5"
                  value={normalizeHexDraft(editHex) ?? editingColor.hex}
                  onChange={(e) => {
                    setEditHex(e.target.value);
                    setEditError(null);
                  }}
                />
                <input
                  className="input flex-1 rounded-lg px-2 py-1 font-mono text-xs"
                  value={editHex}
                  onChange={(e) => {
                    setEditHex(e.target.value);
                    setEditError(null);
                  }}
                />
                <button
                  type="submit"
                  className="btn btn-primary h-8 shrink-0 px-2.5 py-0 text-xs shadow-[0_2px_0_#a53f23]"
                >
                  <Check className="h-3.5 w-3.5" /> Save
                </button>
              </div>
            </div>

            {/* Stitch metadata for knitting / crochet (and available on demand for other crafts) */}
            <div className="rounded-xl border border-line bg-paper/60 p-2">
              <button
                type="button"
                onClick={() => setEditStitchOpen((v) => !v)}
                aria-expanded={editStitchOpen}
                className="flex w-full items-center justify-between gap-2 text-left text-[10.5px] font-semibold text-ink cursor-pointer"
              >
                <span>Stitch metadata</span>
                <span className="text-[10px] font-medium text-teal-dark tabular-nums">
                  {editStitchNoStitch
                    ? 'no stitch'
                    : editStitchCode.trim()
                      ? `${editStitchCode.trim()} · ${editStitchConsumes || 1}→${editStitchProduces || 1}`
                      : editStitchOpen
                        ? 'hide'
                        : 'add'}
                </span>
              </button>

              {editStitchOpen && (
                <div className="mt-2 space-y-2 border-t border-line/80 pt-2">
                  <div className="flex flex-wrap gap-1">
                    {stitchPresets.map((preset) => {
                      const active =
                        Boolean(preset.noStitch) === editStitchNoStitch &&
                        editStitchCode.trim().toLowerCase() === preset.code.toLowerCase();
                      return (
                        <button
                          key={preset.code}
                          type="button"
                          onClick={() => {
                            setEditStitchCode(preset.code);
                            setEditStitchConsumes(String(preset.consumes));
                            setEditStitchProduces(String(preset.produces));
                            setEditStitchNoStitch(Boolean(preset.noStitch));
                            setEditError(null);
                          }}
                          className={cn(
                            'rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer',
                            active
                              ? 'border-teal bg-teal text-white'
                              : 'border-line-strong bg-white text-ink hover:border-teal/50',
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-[1fr_52px_52px] gap-1.5">
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-ink-soft">Code</label>
                      <input
                        className="input h-7 rounded-lg px-2 py-0 font-mono text-[11px]"
                        placeholder={doc.craft === 'crochet' ? 'sc' : 'k'}
                        maxLength={16}
                        value={editStitchCode}
                        onChange={(e) => {
                          setEditStitchCode(e.target.value);
                          setEditError(null);
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-ink-soft">Uses</label>
                      <input
                        type="number"
                        min={0}
                        max={999}
                        step="any"
                        disabled={editStitchNoStitch}
                        className="input h-7 rounded-lg px-1.5 py-0 text-center text-[11px] tabular-nums disabled:opacity-45"
                        value={editStitchNoStitch ? '0' : editStitchConsumes}
                        onChange={(e) => {
                          setEditStitchConsumes(e.target.value);
                          setEditError(null);
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-ink-soft">Makes</label>
                      <input
                        type="number"
                        min={0}
                        max={999}
                        step="any"
                        disabled={editStitchNoStitch}
                        className="input h-7 rounded-lg px-1.5 py-0 text-center text-[11px] tabular-nums disabled:opacity-45"
                        value={editStitchNoStitch ? '0' : editStitchProduces}
                        onChange={(e) => {
                          setEditStitchProduces(e.target.value);
                          setEditError(null);
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <label className="inline-flex items-center gap-1.5 font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editStitchNoStitch}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEditStitchNoStitch(checked);
                          if (checked) {
                            if (!editStitchCode.trim()) setEditStitchCode('-');
                            setEditStitchConsumes('0');
                            setEditStitchProduces('0');
                          } else if (editStitchCode.trim() === '-') {
                            setEditStitchCode('');
                            setEditStitchConsumes('1');
                            setEditStitchProduces('1');
                          }
                          setEditError(null);
                        }}
                        className="h-3.5 w-3.5 accent-[#22736c]"
                      />
                      No stitch (spacer)
                    </label>
                    {(editStitchCode.trim() || editStitchNoStitch) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditStitchCode('');
                          setEditStitchConsumes('1');
                          setEditStitchProduces('1');
                          setEditStitchNoStitch(false);
                          setEditError(null);
                        }}
                        className="font-semibold text-ink-soft transition hover:text-coral-dark cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {editError && <div className="text-[11px] font-medium text-coral-dark">{editError}</div>}
          </form>

          <div className="flex items-center justify-between border-t border-line pt-2 text-[11px] text-ink-soft">
            <span className="tabular-nums">
              {totalUsed === 0
                ? 'Unused in grid'
                : totalUsed === visibleUsed
                  ? `${totalUsed} ${totalUsed === 1 ? 'stitch' : 'stitches'}`
                  : `${visibleUsed} visible · ${totalUsed} total`}
            </span>
            {visibleUsed > 0 && (
              <button
                type="button"
                onClick={() => {
                  onSelectColorStitches(editingColor.id);
                  setPopover(null);
                }}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-teal-dark transition hover:bg-teal-soft cursor-pointer"
              >
                <MousePointer2 className="h-3 w-3" /> Select all
              </button>
            )}
          </div>

          {otherColors.length > 0 && (
            <>
              {/* Merge / Replace into another color */}
              <div className="space-y-1.5 border-t border-line pt-2">
                <div className="text-[10.5px] font-semibold text-ink-soft">Replace or merge into</div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-6 w-6 shrink-0 rounded-md border border-line-strong"
                    style={{ background: otherColors.find((c) => c.id === targetId)?.hex }}
                  />
                  <select
                    className="input h-7 flex-1 rounded-lg px-2 py-0 text-xs"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    aria-label="Target color to merge or replace into"
                  >
                    {otherColors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({visibleCountById.get(c.id) ?? 0})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={totalUsed === 0}
                    onClick={() => handleReplace(false)}
                    className="btn btn-outline h-7 px-2 py-0 text-[11px]"
                    title="Recolor stitches without removing this swatch"
                  >
                    <Replace className="h-3 w-3" /> Replace
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReplace(true)}
                    className="btn btn-dark h-7 px-2 py-0 text-[11px] shadow-[0_2px_0_#0a1517]"
                    title="Recolor stitches across all layers and delete this swatch"
                  >
                    <Merge className="h-3 w-3" /> Merge &amp; drop
                  </button>
                </div>
              </div>

              {/* Swap with another color */}
              <div className="space-y-1.5 border-t border-line pt-2">
                <div className="text-[10.5px] font-semibold text-ink-soft">Swap stitches with</div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-6 w-6 shrink-0 rounded-md border border-line-strong"
                    style={{ background: otherColors.find((c) => c.id === swapId)?.hex }}
                  />
                  <select
                    className="input h-7 flex-1 rounded-lg px-2 py-0 text-xs"
                    value={swapId}
                    onChange={(e) => setSwapId(e.target.value)}
                    aria-label="Color to swap with"
                  >
                    {otherColors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({visibleCountById.get(c.id) ?? 0})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSwap}
                    className="btn btn-outline h-7 shrink-0 px-2.5 py-0 text-[11px]"
                  >
                    <ArrowLeftRight className="h-3 w-3" /> Swap
                  </button>
                </div>
                <button
                  type="button"
                  disabled={!hasSelection}
                  onClick={handleSwapInSelection}
                  title={
                    hasSelection
                      ? 'Swap these two colors only in the selected cells or area'
                      : 'Select an area or cells first to swap colors inside a selection'
                  }
                  className="btn btn-outline h-7 w-full px-2.5 py-0 text-[11px]"
                >
                  <ArrowLeftRight className="h-3 w-3" /> Swap in selection
                </button>
              </div>
            </>
          )}

          {doc.palette.length > 1 && (
            <div className="border-t border-line pt-2">
              <button
                type="button"
                onClick={handleRemoveSingle}
                className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg text-[11.5px] font-semibold text-coral-dark transition hover:bg-coral-soft cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {totalUsed > 0 ? `Remove & clear ${totalUsed} ${totalUsed === 1 ? 'stitch' : 'stitches'}` : 'Remove unused color'}
              </button>
            </div>
          )}
        </div>
      </FloatingCard>
    );
  };

  if (orientation === 'horizontal') {
    const activeColor = doc.palette.find((c) => c.id === selectedColorId) ?? doc.palette[0];
    return (
      <>
        <div className="flex items-center gap-1.5 px-1 py-1">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handlePaletteDragStart}
            onDragCancel={() => setDraggingColorId(null)}
            onDragEnd={handlePaletteDragEnd}
          >
            <SortableContext items={paletteIds} strategy={horizontalListSortingStrategy}>
              <div className="thin-scroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-1 py-0.5 [-webkit-overflow-scrolling:touch]">
                {doc.palette.map((c) => {
                  const active = c.id === selectedColorId;
                  const unused = (visibleCountById.get(c.id) ?? 0) === 0;
                  return (
                    <SortablePaletteItem key={c.id} id={c.id} className="relative shrink-0">
                      {(handle) => (
                        <>
                          <button
                            type="button"
                            onClick={(e) => handleSwatchClick(c, e.currentTarget)}
                            title={`${c.name} (${c.symbol}) · ${visibleCountById.get(c.id) ?? 0} ${(visibleCountById.get(c.id) ?? 0) === 1 ? 'stitch' : 'stitches'}${active ? ' · double-click to edit' : ''}`}
                            aria-label={`${c.name} (${c.symbol}), ${visibleCountById.get(c.id) ?? 0} stitches${active ? ', selected, double-click to edit' : ''}`}
                            aria-pressed={active}
                            className={cn(
                              'flex h-9 w-9 shrink-0 touch-manipulation items-center justify-center rounded-xl border text-[10px] font-bold transition active:scale-95 cursor-pointer',
                              active
                                ? 'border-ink ring-2 ring-coral/70 scale-105'
                                : unused
                                  ? 'border-dashed border-line-strong opacity-80'
                                  : 'border-line-strong',
                            )}
                            style={{ background: c.hex, color: contrastText(c.hex) }}
                          >
                            {active ? <Pencil className="h-3.5 w-3.5 opacity-90" /> : <span className="opacity-70">{c.symbol}</span>}
                          </button>
                          <button
                            ref={handle.setActivatorNodeRef}
                            {...handle.attributes}
                            {...handle.listeners}
                            type="button"
                            title={`Drag to reorder ${c.name}`}
                            aria-label={`Drag to reorder ${c.name}`}
                            className="absolute -top-1.5 -right-1.5 z-10 flex h-5 w-5 touch-none cursor-grab items-center justify-center rounded-full border border-line bg-cream text-ink-soft shadow-xs transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50 active:cursor-grabbing"
                          >
                            <GripVertical className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </SortablePaletteItem>
                  );
                })}
              </div>
            </SortableContext>
            <DragOverlay dropAnimation={null}>
              {draggingColor ? (
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-ink text-[10px] font-bold shadow-pop"
                  style={{ background: draggingColor.hex, color: contrastText(draggingColor.hex) }}
                >
                  {draggingColor.symbol}
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
          <div className="flex shrink-0 items-center gap-1.5 border-l border-line pl-1.5">
            {activeColor && (
              <button
                type="button"
                onClick={(e) => openEditPopover(activeColor, e.currentTarget)}
                title={`Edit ${activeColor.name}`}
                aria-label={`Edit ${activeColor.name}`}
                className="flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border border-line bg-paper text-ink-soft transition active:scale-95 hover:text-ink cursor-pointer"
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              disabled={doc.palette.length >= LIMITS.maxPalette}
              onClick={(e) => openAddPopover(e.currentTarget)}
              title="Add color"
              aria-label="Add color"
              className="flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border border-dashed border-line-strong text-ink-soft transition active:scale-95 hover:border-ink hover:text-ink cursor-pointer disabled:opacity-35"
            >
              <Plus className="h-4 w-4" />
            </button>
            {removableUnusedCount > 0 && (
              <button
                type="button"
                onClick={handleRemoveUnused}
                title={`Remove ${removableUnusedCount} unused ${removableUnusedCount === 1 ? 'color' : 'colors'}`}
                aria-label={`Remove ${removableUnusedCount} unused colors`}
                className="relative flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border border-coral/35 bg-coral-soft text-coral-dark transition active:scale-95 hover:bg-coral hover:text-white cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span className="absolute -top-1 -right-1 rounded-full bg-coral-dark px-1 text-[9px] leading-[13px] font-bold text-white tabular-nums">
                  {removableUnusedCount}
                </span>
              </button>
            )}
          </div>
        </div>
        {renderPopovers()}
      </>
    );
  }

  return (
    <>
      <aside className="hidden w-[62px] shrink-0 flex-col overflow-x-hidden border-r border-line bg-cream/90 sm:flex md:w-[68px] lg:w-[64px]">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handlePaletteDragStart}
          onDragCancel={() => setDraggingColorId(null)}
          onDragEnd={handlePaletteDragEnd}
        >
          <SortableContext items={paletteIds} strategy={verticalListSortingStrategy}>
        <div className="thin-scroll flex min-h-0 flex-1 flex-col items-center gap-2 overflow-x-hidden overflow-y-auto px-1.5 py-2.5 [-webkit-overflow-scrolling:touch]">
          {doc.palette.map((c) => {
            const active = c.id === selectedColorId;
            const visibleCount = visibleCountById.get(c.id) ?? 0;
            const unused = visibleCount === 0;
            const compactCount =
              visibleCount >= 1000 ? `${(visibleCount / 1000).toFixed(visibleCount >= 10000 ? 0 : 1)}k` : String(visibleCount);
            return (
              <SortablePaletteItem key={c.id} id={c.id} className="w-full shrink-0">
                {(handle) => (
              <div className="group relative flex w-full shrink-0 items-center justify-center">
                <button
                  type="button"
                  onClick={(e) => handleSwatchClick(c, e.currentTarget)}
                  title={`${c.name} (${c.symbol})${c.stitch ? ` · ${c.stitch.noStitch ? 'no stitch' : `${c.stitch.code} ${c.stitch.consumes ?? 1}→${c.stitch.produces ?? 1}`}` : ''} · ${visibleCount} ${visibleCount === 1 ? 'stitch' : 'stitches'}${active ? ' · double-click to edit, merge, or swap' : ''}`}
                  aria-label={`${c.name} (${c.symbol}), ${visibleCount} ${visibleCount === 1 ? 'stitch' : 'stitches'}${active ? ', selected, double-click to edit' : ''}`}
                  aria-pressed={active}
                  className={cn(
                    'relative flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border text-[10.5px] font-bold transition-[transform,box-shadow,opacity,border-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/45 lg:h-8 lg:w-8 lg:rounded-lg lg:text-[10px]',
                    active
                      ? 'border-ink ring-2 ring-coral/65'
                      : unused
                        ? 'border-dashed border-line-strong opacity-80 hover:opacity-100 hover:scale-105'
                        : 'border-line-strong hover:scale-105',
                  )}
                  style={{ background: c.hex, color: contrastText(c.hex) }}
                >
                  <span className="opacity-75">{c.symbol}</span>
                </button>
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute -top-1.5 left-0 z-10 min-w-[15px] rounded-full border border-line bg-cream px-1 text-center text-[8.5px] leading-[12px] font-bold shadow-xs tabular-nums transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0',
                    unused ? 'text-ink-soft/60' : 'text-ink',
                  )}
                >
                  {compactCount}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const swatch = e.currentTarget.parentElement?.querySelector<HTMLElement>('button[aria-pressed]') ?? e.currentTarget;
                    openEditPopover(c, swatch);
                  }}
                  title={`Edit ${c.name}`}
                  aria-label={`Edit ${c.name}`}
                  className="absolute -top-1.5 left-0 z-20 hidden h-4 w-4 items-center justify-center rounded-full border border-line bg-cream text-ink shadow-xs transition-transform duration-150 hover:scale-105 group-hover:flex group-focus-within:flex cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
                {visibleCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectColorStitches(c.id);
                    }}
                    title={`Select all ${c.name} stitches`}
                    aria-label={`Select all ${c.name} stitches`}
                    className="absolute -top-1.5 right-0 z-20 hidden h-4 w-4 items-center justify-center rounded-full border border-line bg-cream text-ink shadow-xs transition-transform duration-150 hover:scale-105 group-hover:flex cursor-pointer"
                  >
                    <MousePointer2 className="h-2.5 w-2.5" />
                  </button>
                )}
                <button
                  ref={handle.setActivatorNodeRef}
                  {...handle.attributes}
                  {...handle.listeners}
                  type="button"
                  title={`Drag to reorder ${c.name}`}
                  aria-label={`Drag to reorder ${c.name}`}
                  className="absolute -bottom-1.5 -right-1.5 z-20 flex h-5 w-5 touch-none cursor-grab items-center justify-center rounded-full border border-line bg-cream text-ink-soft/80 opacity-70 shadow-xs transition hover:text-ink hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50 active:cursor-grabbing"
                >
                  <GripVertical className="h-3 w-3" />
                </button>
              </div>
                )}
              </SortablePaletteItem>
            );
          })}
        </div>
          </SortableContext>
          <DragOverlay dropAnimation={null}>
            {draggingColor ? (
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-ink text-[10.5px] font-bold shadow-pop lg:h-8 lg:w-8 lg:rounded-lg"
                style={{ background: draggingColor.hex, color: contrastText(draggingColor.hex) }}
              >
                {draggingColor.symbol}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>

        {/* Sticky palette actions footer */}
        <div className="flex shrink-0 flex-col items-center gap-1.5 border-t border-line bg-cream px-1.5 py-2">
          <button
            type="button"
            disabled={doc.palette.length >= LIMITS.maxPalette}
            onClick={(e) => openAddPopover(e.currentTarget)}
            title="Add color"
            aria-label="Add color"
            className="flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border border-dashed border-line-strong text-ink-soft transition active:scale-95 hover:border-ink hover:bg-white hover:text-ink cursor-pointer disabled:opacity-35 lg:h-8 lg:w-8 lg:rounded-lg"
          >
            <Plus className="h-4 w-4" />
          </button>

          {doc.palette.length >= 2 && (
            <button
              type="button"
              onClick={(e) => openDedupePopover(e.currentTarget)}
              title="Merge near-duplicate shades"
              aria-label="Merge near-duplicate shades"
              className={cn(
                'relative flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border transition active:scale-95 cursor-pointer lg:h-8 lg:w-8 lg:rounded-lg',
                popover?.kind === 'dedupe'
                  ? 'border-ink bg-ink text-cream'
                  : duplicateRemoveCount > 0
                    ? 'border-teal/35 bg-teal-soft text-teal-dark hover:bg-teal hover:text-white'
                    : 'border-transparent text-ink-soft hover:bg-ink/7 hover:text-ink',
              )}
            >
              <Merge className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
              {duplicateRemoveCount > 0 && (
                <span className="absolute -top-1 -right-1 rounded-full bg-teal-dark px-1 text-[9px] leading-[13px] font-bold text-white tabular-nums">
                  {duplicateRemoveCount}
                </span>
              )}
            </button>
          )}

          {doc.palette.length > 1 && (
            <button
              type="button"
              disabled={removableUnusedCount === 0}
              onClick={handleRemoveUnused}
              title={
                removableUnusedCount > 0
                  ? `Remove ${removableUnusedCount} unused ${removableUnusedCount === 1 ? 'color' : 'colors'}`
                  : 'No unused colors to remove'
              }
              aria-label={
                removableUnusedCount > 0
                  ? `Remove ${removableUnusedCount} unused colors`
                  : 'No unused colors'
              }
              className={cn(
                'relative flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border transition active:scale-95 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 lg:h-8 lg:w-8 lg:rounded-lg',
                removableUnusedCount > 0
                  ? 'border-coral/35 bg-coral-soft text-coral-dark hover:bg-coral hover:text-white'
                  : 'border-transparent text-ink-soft',
              )}
            >
              <Trash2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
              {removableUnusedCount > 0 && (
                <span className="absolute -top-1 -right-1 rounded-full bg-coral-dark px-1 text-[9px] leading-[13px] font-bold text-white tabular-nums">
                  {removableUnusedCount}
                </span>
              )}
            </button>
          )}
        </div>
      </aside>
      {renderPopovers()}
    </>
  );
}
