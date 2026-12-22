import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  SquareStack,
  Trash2,
  X,
} from 'lucide-react';
import { resolveChartLayers, type ChartOp, type ChartRecord } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

interface LayersPanelProps {
  doc: ChartRecord;
  activeLayerId: string;
  onSelectLayer: (id: string) => void;
  onOps: (ops: ChartOp[], label: string) => void;
  /** Hide the panel title when rendered inside a SidebarAccordion header. */
  embedded?: boolean;
  /** Show the layer-from-selection actions when the chart has an active selection. */
  hasSelection?: boolean;
  selectionLabel?: string;
  onMoveSelectionToLayer?: () => void;
  onCopySelectionToLayer?: () => void;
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
}: LayersPanelProps) {
  const { layers } = resolveChartLayers(doc);
  const active = layers.find((l) => l.id === activeLayerId) ?? layers[layers.length - 1]!;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const startRename = (id: string, name: string) => {
    setEditingId(id);
    setDraftName(name);
  };

  const commitRename = () => {
    if (!editingId) return;
    const name = draftName.trim().slice(0, 60);
    if (name) onOps([{ type: 'layerRename', id: editingId, name }], 'Rename layer');
    setEditingId(null);
  };

  // Display top-to-bottom; the model stores layers bottom-to-top.
  const display = [...layers].reverse().map((layer, idx) => ({
    layer,
    index: layers.length - 1 - idx,
  }));

  return (
    <div className="space-y-2.5">
      <div className={cn('flex items-center gap-2', embedded ? 'justify-end' : 'justify-between')}>
        {!embedded && (
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
            <Layers className="h-3.5 w-3.5" /> Layers
            <span className="rounded-full bg-ink/6 px-1.5 text-[10px] font-bold text-ink-soft">{layers.length}</span>
          </div>
        )}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onOps([{ type: 'layerAdd' }], 'Add layer')}
            title="Add a blank layer on top"
            aria-label="Add layer"
            className="icon-btn h-7 w-7"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOps([{ type: 'layerDuplicate', id: active.id }], 'Duplicate layer')}
            title="Duplicate active layer"
            aria-label="Duplicate active layer"
            className="icon-btn h-7 w-7"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOps([{ type: 'layerRemove', id: active.id }], 'Remove layer')}
            disabled={layers.length <= 1}
            title={layers.length <= 1 ? 'A chart needs at least one layer' : 'Remove active layer'}
            aria-label="Remove active layer"
            className="icon-btn h-7 w-7 text-coral-dark disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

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
        {display.map(({ layer, index }) => {
          const isActive = layer.id === active.id;
          const isEditing = editingId === layer.id;
          return (
            <div
              key={layer.id}
              onClick={() => onSelectLayer(layer.id)}
              className={cn(
                'group flex cursor-pointer items-center gap-1 rounded-xl border px-1.5 py-1 transition',
                isActive ? 'border-ink/25 bg-white shadow-soft' : 'border-transparent bg-white/40 hover:border-line hover:bg-white/70',
              )}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOps([{ type: 'layerUpdate', id: layer.id, visible: !layer.visible }], layer.visible ? 'Hide layer' : 'Show layer');
                }}
                title={layer.visible ? 'Hide layer' : 'Show layer'}
                aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                aria-pressed={layer.visible}
                className={cn('icon-btn h-7 w-7 shrink-0', layer.visible ? 'text-ink-soft' : 'text-ink-soft/35')}
              >
                {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOps([{ type: 'layerUpdate', id: layer.id, locked: !layer.locked }], layer.locked ? 'Unlock layer' : 'Lock layer');
                }}
                title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                aria-pressed={layer.locked}
                className={cn('icon-btn h-7 w-7 shrink-0', layer.locked ? 'text-coral-dark' : 'text-ink-soft')}
              >
                {layer.locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
              </button>

              {isEditing ? (
                <div className="flex min-w-0 flex-1 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <input
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="input min-w-0 flex-1 px-1.5 py-1 text-[12px]"
                    maxLength={60}
                    aria-label="Layer name"
                  />
                  <button type="button" onClick={commitRename} className="icon-btn h-7 w-7 text-teal" aria-label="Save layer name">
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => setEditingId(null)} className="icon-btn h-7 w-7" aria-label="Cancel rename">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startRename(layer.id, layer.name);
                  }}
                  className="min-w-0 flex-1 truncate text-left text-[12px] font-semibold text-ink"
                  title="Double-click to rename"
                >
                  {layer.name}
                  {!layer.visible && <span className="ml-1.5 text-[10px] font-medium text-ink-soft">(hidden)</span>}
                </button>
              )}

              {!isEditing && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      startRename(layer.id, layer.name);
                    }}
                    title="Rename layer"
                    aria-label={`Rename ${layer.name}`}
                    className="icon-btn h-7 w-7 shrink-0 opacity-60 group-hover:opacity-100"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={index >= layers.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOps([{ type: 'layerReorder', id: layer.id, toIndex: index + 1 }], 'Move layer up');
                    }}
                    title="Move layer up"
                    aria-label={`Move ${layer.name} up`}
                    className="icon-btn h-7 w-6 shrink-0 disabled:opacity-25"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index <= 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOps([{ type: 'layerReorder', id: layer.id, toIndex: index - 1 }], 'Move layer down');
                    }}
                    title="Move layer down"
                    aria-label={`Move ${layer.name} down`}
                    className="icon-btn h-7 w-6 shrink-0 disabled:opacity-25"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[10.5px] leading-relaxed text-ink-soft">
        Drawing edits the active layer; empty cells stay transparent so lower layers show through. Hidden layers are skipped in renders and exports.
      </p>
    </div>
  );
}
