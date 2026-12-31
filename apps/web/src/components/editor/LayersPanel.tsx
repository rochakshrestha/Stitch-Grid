import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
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
  generateLayerId,
  resolveChartLayers,
  type ChartLayer,
  type ChartOp,
  type ChartRecord,
} from '@stitchgrid/core';
import { cn } from '@/lib/utils';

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
  onSelectLayer,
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
  onSelectLayer: (id: string) => void;
  onOps: (ops: ChartOp[], note: string) => void;
  embedded?: boolean;
  hasSelection?: boolean;
  selectionLabel?: string;
  onMoveSelectionToLayer?: () => void;
  onCopySelectionToLayer?: () => void;
  onFindRepeats?: () => void;
  onNotify?: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const { layers } = resolveChartLayers(doc);
  // Display top-most layer first (layers[layers.length - 1] is drawn on top).
  const display = [...layers].reverse();

  const stitchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const layer of layers) map.set(layer.id, countLayerStitches(layer));
    return map;
  }, [layers]);

  const hiddenCount = layers.filter((l) => !l.visible).length;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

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

      <div className="space-y-1">
        {display.map((layer) => {
          const active = layer.id === activeLayerId;
          const actualIndex = layers.findIndex((l) => l.id === layer.id);
          const isTop = actualIndex >= layers.length - 1;
          const isBottom = actualIndex <= 0;
          const isEditing = editingId === layer.id;
          const count = stitchCounts.get(layer.id) ?? 0;

          return (
            <div
              key={layer.id}
              className={cn(
                'group flex items-center gap-1 rounded-lg border px-1.5 py-1 text-xs transition',
                active ? 'border-ink bg-white shadow-xs' : 'border-line bg-paper/60 hover:bg-white/70',
              )}
            >
              {/* Up / down reorder buttons */}
              {layers.length > 1 && (
                <div className="flex shrink-0 flex-col">
                  <button
                    type="button"
                    disabled={isTop}
                    onClick={() =>
                      onOps(
                        [{ type: 'layerReorder', id: layer.id, toIndex: actualIndex + 1 }],
                        `Move ${layer.name} up`,
                      )
                    }
                    title="Move layer up (in front)"
                    aria-label={`Move ${layer.name} up`}
                    className="flex h-3.5 w-4 items-center justify-center rounded text-ink-soft/70 transition hover:bg-ink/8 hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-20"
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={isBottom}
                    onClick={() =>
                      onOps(
                        [{ type: 'layerReorder', id: layer.id, toIndex: actualIndex - 1 }],
                        `Move ${layer.name} down`,
                      )
                    }
                    title="Move layer down (behind)"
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
          );
        })}
      </div>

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
    </div>
  );
}
