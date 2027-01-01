import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderInput,
  FolderMinus,
  FolderPlus,
  GripVertical,
  Layers,
  Layers2,
  Lock,
  Pencil,
  Plus,
  ScanSearch,
  SquareStack,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  flattenLayers,
  generateLayerGroupId,
  generateLayerId,
  resolveChartLayers,
  type ChartLayer,
  type ChartOp,
  type ChartRecord,
} from '@stitchgrid/core';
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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { SpringPopover } from '@/components/SpringPopover';
import { cn } from '@/lib/utils';

type SortableHandleApi = Pick<ReturnType<typeof useSortable>, 'setActivatorNodeRef' | 'attributes' | 'listeners'>;

function SortableLayerRow({
  id,
  children,
}: {
  id: string;
  children: (handle: SortableHandleApi) => ReactNode;
}) {
  const { setNodeRef, transform, transition, isDragging, setActivatorNodeRef, attributes, listeners } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? 'relative z-10 opacity-75' : undefined}
    >
      {children({ setActivatorNodeRef, attributes, listeners })}
    </div>
  );
}

function countLayerStitches(layer: ChartLayer): number {
  let count = 0;
  for (const row of layer.cells) {
    for (const v of row) {
      if (v >= 0) count++;
    }
  }
  return count;
}

export function LayersPanel({
  doc,
  activeLayerId,
  selectedGroupId = null,
  onSelectLayer,
  onSelectGroup,
  onOps,
  embedded = false,
  hasSelection = false,
  selectionLabel,
  onMoveSelectionToLayer,
  onCopySelectionToLayer,
  onFindRepeats,
  onNotify,
}: {
  doc: ChartRecord;
  activeLayerId: string;
  selectedGroupId?: string | null;
  onSelectLayer: (id: string) => void;
  onSelectGroup?: (id: string) => void;
  onOps: (ops: ChartOp[], note: string) => void;
  embedded?: boolean;
  hasSelection?: boolean;
  selectionLabel?: string;
  onMoveSelectionToLayer?: () => void;
  onCopySelectionToLayer?: () => void;
  onFindRepeats?: () => void;
  onNotify?: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const { layers, layerGroups } = resolveChartLayers(doc);
  // Display top-most layer first (layers[layers.length - 1] is drawn on top).
  const display = [...layers].reverse();

  const stitchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const layer of layers) map.set(layer.id, countLayerStitches(layer));
    return map;
  }, [layers]);

  const hiddenCount = layers.filter((l) => !l.visible).length;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const sortableIds = useMemo(() => display.map((l) => l.id), [display]);

  const [draggingLayerId, setDraggingLayerId] = useState<string | null>(null);
  const draggingLayer = draggingLayerId ? layers.find((l) => l.id === draggingLayerId) ?? null : null;

  const handleDragStart = (event: DragStartEvent) => {
    setDraggingLayerId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setDraggingLayerId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const source = layers.find((l) => l.id === active.id);
    const target = layers.find((l) => l.id === over.id);
    if (!source || !target) return;
    const targetIndex = layers.findIndex((l) => l.id === target.id);
    if (targetIndex < 0) return;

    const ops: ChartOp[] = [];
    const targetGroupId = target.groupId ?? null;
    if ((source.groupId ?? null) !== targetGroupId) {
      if (targetGroupId) {
        ops.push({ type: 'layerGroupAssign', id: targetGroupId, layerIds: [source.id] });
      } else {
        ops.push({ type: 'layerGroupUnassign', layerIds: [source.id] });
      }
    }
    ops.push({ type: 'layerReorder', id: source.id, toIndex: targetIndex });
    onOps(ops, `Reorder ${source.name}`);
  };

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupDraftName, setGroupDraftName] = useState('');
  const groupInputRef = useRef<HTMLInputElement | null>(null);

  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [groupMenu, setGroupMenu] = useState<
    { layerId: string; left: number; top?: number; bottom?: number; up: boolean } | null
  >(null);

  useEffect(() => {
    if (!editingId) return;
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (editingId && !layers.some((l) => l.id === editingId)) {
      setEditingId(null);
    }
  }, [editingId, layers]);

  useEffect(() => {
    if (!editingGroupId) return;
    const el = groupInputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editingGroupId]);

  useEffect(() => {
    if (editingGroupId && !layerGroups.some((g) => g.id === editingGroupId)) {
      setEditingGroupId(null);
    }
  }, [editingGroupId, layerGroups]);

  const startRename = (id: string, currentName: string) => {
    setEditingId(id);
    setDraftName(currentName);
  };

  const commitRename = (id: string, originalName: string) => {
    const clean = draftName.trim().slice(0, 60);
    setEditingId(null);
    if (!clean || clean === originalName) return;
    onOps([{ type: 'layerRename', id, name: clean }], `Rename layer to ${clean}`);
  };

  const cancelRename = () => {
    setEditingId(null);
    setDraftName('');
  };

  const startGroupRename = (id: string, currentName: string) => {
    setEditingGroupId(id);
    setGroupDraftName(currentName);
  };

  const commitGroupRename = (id: string, originalName: string) => {
    const clean = groupDraftName.trim().slice(0, 60);
    setEditingGroupId(null);
    if (!clean || clean === originalName) return;
    onOps([{ type: 'layerGroupRename', id, name: clean }], `Rename group to ${clean}`);
  };

  const cancelGroupRename = () => {
    setEditingGroupId(null);
    setGroupDraftName('');
  };

  const toggleGroupCollapsed = (id: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openGroupMenu = (layerId: string, e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const width = 208;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const up = rect.bottom + 240 > window.innerHeight;
    setGroupMenu({
      layerId,
      left,
      up,
      ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
    });
  };

  const handleMergeDown = (layer: ChartLayer, actualIndex: number) => {
    if (actualIndex <= 0) return;
    const below = layers[actualIndex - 1]!;
    if (below.locked) {
      onNotify?.(`Unlock "${below.name}" before merging "${layer.name}" into it.`, 'error');
      return;
    }
    if (!below.visible) {
      onNotify?.(`Show "${below.name}" before merging "${layer.name}" into it.`, 'error');
      return;
    }
    const updates: Array<[number, number, string]> = [];
    if (layer.visible) {
      for (let r = 0; r < doc.height; r++) {
        for (let c = 0; c < doc.width; c++) {
          const idx = layer.cells[r]?.[c] ?? -1;
          if (idx >= 0) {
            const colorId = doc.palette[idx]?.id;
            if (colorId) updates.push([r + 1, c + 1, colorId]);
          }
        }
      }
    }
    const ops: ChartOp[] = [];
    if (updates.length > 0) ops.push({ type: 'set', layerId: below.id, cells: updates });
    ops.push({ type: 'layerRemove', id: layer.id });
    ops.push({ type: 'layerActivate', id: below.id });
    onOps(ops, `Merge ${layer.name} into ${below.name}`);
    onNotify?.(`Merged "${layer.name}" into "${below.name}".`, 'success');
  };

  const handleFlatten = () => {
    if (layers.length <= 1) return;
    const flat = flattenLayers(layers, doc.width, doc.height);
    const cells: Array<[number, number, string]> = [];
    for (let r = 0; r < doc.height; r++) {
      for (let c = 0; c < doc.width; c++) {
        const idx = flat[r]?.[c] ?? -1;
        if (idx >= 0) {
          const colorId = doc.palette[idx]?.id;
          if (colorId) cells.push([r + 1, c + 1, colorId]);
        }
      }
    }
    // Create a fresh unlocked, visible layer first so locked/hidden old layers never block flattening.
    const newId = generateLayerId(layers.map((l) => l.id));
    const ops: ChartOp[] = [{ type: 'layerAdd', id: newId, name: 'Base' }];
    if (cells.length > 0) ops.push({ type: 'set', layerId: newId, cells });
    for (const old of layers) ops.push({ type: 'layerRemove', id: old.id });
    ops.push({ type: 'layerActivate', id: newId });
    onOps(ops, hiddenCount > 0 ? 'Flatten visible layers' : 'Flatten all layers');
    onNotify?.(
      hiddenCount > 0
        ? `Flattened visible layers into Base (${hiddenCount} hidden dropped · ⌘Z to undo).`
        : 'Flattened all layers into Base.',
      'success',
    );
  };

  // Build top-to-bottom panel items: group folders sit at the position of their topmost member.
  type PanelItem =
    | { kind: 'layer'; layer: ChartLayer }
    | { kind: 'group'; group: { id: string; name: string }; members: ChartLayer[] };
  const items: PanelItem[] = [];
  const emittedGroups = new Set<string>();
  for (const layer of display) {
    if (layer.groupId) {
      const group = layerGroups.find((g) => g.id === layer.groupId);
      if (group) {
        if (!emittedGroups.has(group.id)) {
          emittedGroups.add(group.id);
          items.push({
            kind: 'group',
            group,
            members: display.filter((l) => l.groupId === group.id),
          });
        }
        continue;
      }
    }
    items.push({ kind: 'layer', layer });
  }

  const renderLayerRow = (layer: ChartLayer) => {
    const active = layer.id === activeLayerId;
    const actualIndex = layers.findIndex((l) => l.id === layer.id);
    const isTop = actualIndex >= layers.length - 1;
    const isBottom = actualIndex <= 0;
    const nextLayer = actualIndex >= 0 ? layers[actualIndex + 1] : undefined;
    const prevLayer = actualIndex > 0 ? layers[actualIndex - 1] : undefined;
    const sameGroup = (a: ChartLayer | undefined, b: ChartLayer) => Boolean(a) && (a!.groupId ?? null) === (b.groupId ?? null);
    const canMoveUp = !isTop && sameGroup(nextLayer, layer);
    const canMoveDown = !isBottom && sameGroup(prevLayer, layer);
    const isEditing = editingId === layer.id;
    const count = stitchCounts.get(layer.id) ?? 0;

    return (
      <SortableLayerRow key={layer.id} id={layer.id}>
        {(handle) => (
      <div
        className={cn(
          'group flex items-center gap-1 rounded-lg border px-1.5 py-1 text-xs transition',
          active ? 'border-ink bg-white shadow-xs' : 'border-line bg-paper/60 hover:bg-white/70',
          layer.groupId && !active && 'bg-white/50',
        )}
      >
        {layers.length > 1 && (
          <button
            type="button"
            ref={handle.setActivatorNodeRef}
            {...handle.attributes}
            {...handle.listeners}
            title={`Drag to reorder ${layer.name}`}
            aria-label={`Drag to reorder ${layer.name}`}
            className="shrink-0 cursor-grab touch-none rounded p-0.5 text-ink-soft/60 hover:bg-ink/6 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40 active:cursor-grabbing"
          >
            <GripVertical className="h-3 w-3" />
          </button>
        )}
        {/* Up / down reorder buttons (kept inside group boundaries when grouped) */}
        {layers.length > 1 && (
          <div className="flex shrink-0 flex-col">
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={() =>
                onOps(
                  [{ type: 'layerReorder', id: layer.id, toIndex: actualIndex + 1 }],
                  `Move ${layer.name} up`,
                )
              }
              title={
                isTop
                  ? 'Already the top layer'
                  : canMoveUp
                    ? 'Move layer up (in front)'
                    : 'Ungroup the layer before moving it past its group'
              }
              aria-label={`Move ${layer.name} up`}
              className="flex h-3.5 w-4 items-center justify-center rounded text-ink-soft/70 transition hover:bg-ink/8 hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-20"
            >
              <ChevronUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={() =>
                onOps(
                  [{ type: 'layerReorder', id: layer.id, toIndex: actualIndex - 1 }],
                  `Move ${layer.name} down`,
                )
              }
              title={
                isBottom
                  ? 'Already the bottom layer'
                  : canMoveDown
                    ? 'Move layer down (behind)'
                    : 'Ungroup the layer before moving it past its group'
              }
              aria-label={`Move ${layer.name} down`}
              className="flex h-3.5 w-4 items-center justify-center rounded text-ink-soft/70 transition hover:bg-ink/8 hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-20"
            >
              <ChevronDown className="h-3 w-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onOps([{ type: 'layerUpdate', id: layer.id, visible: !layer.visible }], 'Toggle layer visibility')}
          className="shrink-0 rounded p-0.5 text-ink-soft hover:bg-ink/6 hover:text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
          title={layer.visible ? 'Hide layer' : 'Show layer'}
          aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
        >
          {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
        </button>

        {isEditing ? (
          <input
            ref={inputRef}
            value={draftName}
            maxLength={60}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={() => commitRename(layer.id, layer.name)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename(layer.id, layer.name);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cancelRename();
              }
            }}
            aria-label="Layer name"
            className="min-w-0 flex-1 rounded-md border border-teal/50 bg-cream px-1.5 py-0.5 text-xs font-medium text-ink outline-none focus:ring-2 focus:ring-teal/25"
          />
        ) : (
          <button
            type="button"
            onClick={() => onSelectLayer(layer.id)}
            onDoubleClick={() => startRename(layer.id, layer.name)}
            title={`${layer.name} · ${count} ${count === 1 ? 'stitch' : 'stitches'} · double-click to rename`}
            className="flex min-w-0 flex-1 items-baseline gap-1.5 rounded px-0.5 py-0.5 text-left cursor-pointer"
          >
            <span className="truncate font-medium text-ink">{layer.name}</span>
            <span className={cn('shrink-0 text-[10px] font-medium tabular-nums', count === 0 ? 'text-ink-soft/45' : 'text-ink-soft/75')}>
              {count === 0 ? 'empty' : count}
            </span>
          </button>
        )}

        {!isEditing && (
          <button
            type="button"
            onClick={() => startRename(layer.id, layer.name)}
            className="shrink-0 rounded p-0.5 text-ink-soft/60 opacity-100 transition hover:bg-ink/6 hover:text-ink sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
            title={`Rename ${layer.name}`}
            aria-label={`Rename ${layer.name}`}
          >
            <Pencil className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => openGroupMenu(layer.id, e)}
          className={cn(
            'shrink-0 rounded p-0.5 transition hover:bg-[#ece7f8] hover:text-[#5b478f] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
            layer.groupId ? 'text-[#6d59b0]' : 'text-ink-soft/60',
          )}
          title={layer.groupId ? `Layer is in ${layerGroups.find((g) => g.id === layer.groupId)?.name ?? 'a group'} — move or ungroup` : 'Group this layer'}
          aria-label={`Layer group options for ${layer.name}`}
          aria-haspopup="menu"
          aria-expanded={groupMenu?.layerId === layer.id}
        >
          {layer.groupId ? <FolderInput className="h-3 w-3" /> : <FolderPlus className="h-3 w-3" />}
        </button>

        {!isBottom && (
          <button
            type="button"
            onClick={() => handleMergeDown(layer, actualIndex)}
            className="shrink-0 rounded p-0.5 text-ink-soft/70 transition hover:bg-teal-soft hover:text-teal-dark cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
            title={`Merge ${layer.name} down into ${layers[actualIndex - 1]!.name}`}
            aria-label={`Merge ${layer.name} down`}
          >
            <ArrowDownToLine className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onOps([{ type: 'layerUpdate', id: layer.id, locked: !layer.locked }], 'Toggle layer lock')}
          className="shrink-0 rounded p-0.5 text-ink-soft hover:bg-ink/6 hover:text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
          title={layer.locked ? 'Unlock layer' : 'Lock layer'}
          aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
        >
          {layer.locked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3 opacity-50" />}
        </button>
        <button
          type="button"
          onClick={() => onOps([{ type: 'layerDuplicate', id: layer.id }], 'Duplicate layer')}
          className="shrink-0 rounded p-0.5 text-ink-soft hover:bg-ink/6 hover:text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
          title="Duplicate layer"
          aria-label={`Duplicate ${layer.name}`}
        >
          <Copy className="h-3 w-3" />
        </button>
        {layers.length > 1 && (
          <button
            type="button"
            onClick={() => onOps([{ type: 'layerRemove', id: layer.id }], 'Delete layer')}
            className="shrink-0 rounded p-0.5 text-ink-soft hover:bg-coral-soft hover:text-coral-dark cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
            title="Delete layer"
            aria-label={`Delete ${layer.name}`}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
        )}
      </SortableLayerRow>
    );
  };

  const menuLayer = groupMenu ? layers.find((l) => l.id === groupMenu.layerId) : undefined;
  const menuLayerIndex = menuLayer ? layers.findIndex((l) => l.id === menuLayer.id) : -1;
  const menuBelow = menuLayer && menuLayerIndex > 0 ? layers[menuLayerIndex - 1] : undefined;

  return (
    <div className={embedded ? 'space-y-2 p-2.5' : 'card space-y-2 p-3'}>
      <button
        type="button"
        onClick={() => onOps([{ type: 'layerAdd', name: `Layer ${layers.length + 1}` }], 'Add layer')}
        className="btn btn-outline w-full py-1.5 text-xs"
      >
        <Plus className="h-3.5 w-3.5" /> Add blank layer
      </button>

      {onFindRepeats && (
        <button
          type="button"
          onClick={onFindRepeats}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-teal/30 bg-teal-soft/45 px-2 text-[11.5px] font-semibold text-teal-dark transition hover:bg-teal-soft cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
          title="Detect a repeating pattern on the active layer and offer to split it into one layer per copy"
        >
          <ScanSearch className="h-3.5 w-3.5" /> Find repeating pattern
        </button>
      )}

      {hasSelection && (onMoveSelectionToLayer || onCopySelectionToLayer) && (
        <div className="space-y-1.5 rounded-xl border border-teal/25 bg-teal-soft/55 p-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-teal-dark">
            <span>New layer from selection</span>
            {selectionLabel && <span className="font-medium opacity-80 tabular-nums">{selectionLabel}</span>}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {onMoveSelectionToLayer && (
              <button
                type="button"
                onClick={onMoveSelectionToLayer}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-teal px-2 text-[11.5px] font-semibold text-white transition hover:bg-teal-dark cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50"
                title="Move selected stitches onto a new layer above"
              >
                <Layers className="h-3.5 w-3.5 shrink-0" /> Move
              </button>
            )}
            {onCopySelectionToLayer && (
              <button
                type="button"
                onClick={onCopySelectionToLayer}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-teal/35 bg-cream px-2 text-[11.5px] font-semibold text-teal-dark transition hover:bg-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50"
                title="Copy selected stitches onto a new layer above"
              >
                <SquareStack className="h-3.5 w-3.5 shrink-0" /> Copy
              </button>
            )}
          </div>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragCancel={() => setDraggingLayerId(null)}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
      <div className="space-y-1">
        {items.map((item) => {
          if (item.kind === 'layer') return renderLayerRow(item.layer);
          const { group, members } = item;
          const selected = selectedGroupId === group.id;
          const collapsed = collapsedGroups.has(group.id);
          const total = members.reduce((sum, l) => sum + (stitchCounts.get(l.id) ?? 0), 0);
          const allVisible = members.every((l) => l.visible);
          const allLocked = members.every((l) => l.locked);
          const isEditing = editingGroupId === group.id;
          return (
            <div key={`group-${group.id}`} className="space-y-1">
              <div
                className={cn(
                  'group flex items-center gap-1 rounded-lg border px-1.5 py-1 text-xs transition',
                  selected
                    ? 'border-[#6d59b0] bg-[#ece7f8] shadow-xs'
                    : 'border-line bg-paper/85 hover:bg-white/80',
                )}
              >
                <button
                  type="button"
                  onClick={() => toggleGroupCollapsed(group.id)}
                  aria-label={collapsed ? `Expand group ${group.name}` : `Collapse group ${group.name}`}
                  aria-expanded={!collapsed}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-soft/75 transition hover:bg-ink/8 hover:text-ink cursor-pointer"
                >
                  {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
                <Folder className="h-3.5 w-3.5 shrink-0 text-[#6d59b0]" />

                {isEditing ? (
                  <input
                    ref={groupInputRef}
                    value={groupDraftName}
                    maxLength={60}
                    onChange={(e) => setGroupDraftName(e.target.value)}
                    onBlur={() => commitGroupRename(group.id, group.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitGroupRename(group.id, group.name);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelGroupRename();
                      }
                    }}
                    aria-label="Group name"
                    className="min-w-0 flex-1 rounded-md border border-[#6d59b0]/50 bg-cream px-1.5 py-0.5 text-xs font-medium text-ink outline-none focus:ring-2 focus:ring-[#6d59b0]/20"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectGroup?.(group.id)}
                    onDoubleClick={() => startGroupRename(group.id, group.name)}
                    aria-pressed={selected}
                    title={`Group ${group.name} · ${members.length} ${members.length === 1 ? 'layer' : 'layers'} · ${total} ${total === 1 ? 'stitch' : 'stitches'} · click to highlight its squares`}
                    className="flex min-w-0 flex-1 items-baseline gap-1.5 rounded px-0.5 py-0.5 text-left cursor-pointer"
                  >
                    <span className="truncate font-semibold text-ink">{group.name}</span>
                    <span className={cn('shrink-0 text-[10px] font-medium tabular-nums', total === 0 ? 'text-ink-soft/45' : 'text-ink-soft/75')}>
                      {members.length}L · {total === 0 ? 'empty' : total}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onOps(
                      members.map((l) => ({ type: 'layerUpdate' as const, id: l.id, visible: !allVisible })),
                      `${allVisible ? 'Hide' : 'Show'} group ${group.name}`,
                    )
                  }
                  className="shrink-0 rounded p-0.5 text-ink-soft hover:bg-ink/6 hover:text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
                  title={allVisible ? `Hide group ${group.name}` : `Show all layers in ${group.name}`}
                  aria-label={allVisible ? `Hide group ${group.name}` : `Show group ${group.name}`}
                >
                  {allVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-60" />}
                </button>

                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => startGroupRename(group.id, group.name)}
                    className="shrink-0 rounded p-0.5 text-ink-soft/60 opacity-100 transition hover:bg-ink/6 hover:text-ink sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
                    title={`Rename group ${group.name}`}
                    aria-label={`Rename group ${group.name}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onOps(
                      members.map((l) => ({ type: 'layerUpdate' as const, id: l.id, locked: !allLocked })),
                      `${allLocked ? 'Unlock' : 'Lock'} group ${group.name}`,
                    )
                  }
                  className="shrink-0 rounded p-0.5 text-ink-soft hover:bg-ink/6 hover:text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
                  title={allLocked ? `Unlock all layers in ${group.name}` : `Lock all layers in ${group.name}`}
                  aria-label={allLocked ? `Unlock group ${group.name}` : `Lock group ${group.name}`}
                >
                  {allLocked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3 opacity-50" />}
                </button>

                <button
                  type="button"
                  onClick={() => onOps([{ type: 'layerGroupRemove', id: group.id }], `Ungroup ${group.name}`)}
                  className="shrink-0 rounded p-0.5 text-ink-soft/70 transition hover:bg-coral-soft hover:text-coral-dark cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
                  title={`Ungroup ${group.name} (keep layers)`}
                  aria-label={`Ungroup ${group.name}`}
                >
                  <FolderMinus className="h-3 w-3" />
                </button>
              </div>

              {!collapsed && (
                <div className="ml-2 space-y-1 border-l-2 border-[#6d59b0]/25 pl-1.5">
                  {members.map((member) => renderLayerRow(member))}
                </div>
              )}
            </div>
          );
        })}
      </div>
        </SortableContext>
        <DragOverlay dropAnimation={null}>
          {draggingLayer ? (
            <div className="flex items-center gap-1.5 rounded-lg border-2 border-teal bg-white px-2 py-1.5 text-xs shadow-pop">
              <GripVertical className="h-3 w-3 shrink-0 text-teal" />
              {draggingLayer.visible ? (
                <Eye className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 shrink-0 text-ink-soft/50" />
              )}
              <span className="truncate font-semibold text-ink">{draggingLayer.name}</span>
              <span className="ml-auto shrink-0 text-[10px] font-medium text-ink-soft tabular-nums">
                {stitchCounts.get(draggingLayer.id) ?? 0}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {layers.length > 1 && (
        <button
          type="button"
          onClick={handleFlatten}
          className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-paper/70 px-2 text-[11px] font-semibold text-ink-soft transition hover:border-ink/30 hover:bg-white hover:text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40"
          title={
            hiddenCount > 0
              ? `Combine all visible layers into one Base layer (${hiddenCount} hidden dropped, undoable)`
              : 'Combine all layers into one Base layer (undoable)'
          }
        >
          <Layers2 className="h-3.5 w-3.5" />
          {hiddenCount > 0 ? `Flatten visible (${hiddenCount} hidden)` : 'Flatten all layers'}
        </button>
      )}

      {groupMenu && menuLayer && (
        <SpringPopover
          open
          onClose={() => setGroupMenu(null)}
          placement={groupMenu.up ? 'up' : 'down'}
          role="menu"
          aria-label={`Layer group options for ${menuLayer.name}`}
          className="fixed z-40 w-52 rounded-xl border border-line bg-cream p-1.5 text-xs shadow-pop"
          style={{ left: groupMenu.left, ...(groupMenu.up ? { bottom: groupMenu.bottom } : { top: groupMenu.top }) }}
        >
          <div className="px-1.5 pt-0.5 pb-1 text-[10px] font-bold tracking-[0.08em] text-ink-soft uppercase">
            Layer groups
          </div>
          {menuLayer.groupId && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const name = layerGroups.find((g) => g.id === menuLayer.groupId)?.name ?? 'group';
                setGroupMenu(null);
                onOps([{ type: 'layerGroupUnassign', layerIds: [menuLayer.id] }], `Remove ${menuLayer.name} from ${name}`);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left font-medium text-ink transition hover:bg-paper cursor-pointer"
            >
              <FolderMinus className="h-3.5 w-3.5 shrink-0 text-coral" /> Remove from group
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const id = generateLayerGroupId(layerGroups.map((g) => g.id));
              const name = `Group ${layerGroups.length + 1}`;
              setGroupMenu(null);
              onOps([{ type: 'layerGroupCreate', id, name, layerIds: [menuLayer.id] }], `Group ${menuLayer.name}`);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left font-medium text-ink transition hover:bg-paper cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[#6d59b0]" /> New group with this layer
          </button>
          {menuLayerIndex > 0 && !menuLayer.groupId && menuBelow && !menuBelow.groupId && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const id = generateLayerGroupId(layerGroups.map((g) => g.id));
                const name = `Group ${layerGroups.length + 1}`;
                setGroupMenu(null);
                onOps(
                  [{ type: 'layerGroupCreate', id, name, layerIds: [menuLayer.id, menuBelow.id] }],
                  `Group ${menuLayer.name} and ${menuBelow.name}`,
                );
              }}
              className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left font-medium text-ink transition hover:bg-paper cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[#6d59b0]" /> New group with layer below
            </button>
          )}
          {layerGroups.some((g) => g.id !== menuLayer.groupId) && (
            <div className="my-1 h-px bg-line" aria-hidden="true" />
          )}
          {layerGroups
            .filter((g) => g.id !== menuLayer.groupId)
            .map((g) => (
              <button
                key={g.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setGroupMenu(null);
                  onOps([{ type: 'layerGroupAssign', id: g.id, layerIds: [menuLayer.id] }], `Move ${menuLayer.name} to ${g.name}`);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left font-medium text-ink transition hover:bg-paper cursor-pointer"
              >
                <FolderInput className="h-3.5 w-3.5 shrink-0 text-[#6d59b0]" /> Move to {g.name}
              </button>
            ))}
        </SpringPopover>
      )}
    </div>
  );
}
