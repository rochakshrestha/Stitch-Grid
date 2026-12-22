import { Copy, Eye, EyeOff, Layers, Lock, Plus, SquareStack, Trash2, Unlock } from 'lucide-react';
import { resolveChartLayers, type ChartOp, type ChartRecord } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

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
}) {
  const { layers } = resolveChartLayers(doc);
  const display = [...layers].reverse();

  return (
    <div className={embedded ? 'space-y-2 p-2.5' : 'card space-y-2 p-3'}>
      <button
        type="button"
        onClick={() => onOps([{ type: 'layerAdd', name: `Layer ${layers.length + 1}` }], 'Add layer')}
        className="btn btn-outline w-full py-1.5 text-xs"
      >
        <Plus className="h-3.5 w-3.5" /> Add blank layer
      </button>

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
          return (
            <div
              key={layer.id}
              className={cn(
                'flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs transition',
                active ? 'border-ink bg-white shadow-xs' : 'border-line bg-paper/60 hover:bg-white/70',
              )}
            >
              <button
                type="button"
                onClick={() => onOps([{ type: 'layerUpdate', id: layer.id, visible: !layer.visible }], 'Toggle layer visibility')}
                className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                title={layer.visible ? 'Hide layer' : 'Show layer'}
                aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              >
                {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
              </button>
              <button
                type="button"
                onClick={() => onSelectLayer(layer.id)}
                className="min-w-0 flex-1 truncate text-left font-medium text-ink cursor-pointer"
              >
                {layer.name}
              </button>
              <button
                type="button"
                onClick={() => onOps([{ type: 'layerUpdate', id: layer.id, locked: !layer.locked }], 'Toggle layer lock')}
                className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
              >
                {layer.locked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3 opacity-50" />}
              </button>
              <button
                type="button"
                onClick={() => onOps([{ type: 'layerDuplicate', id: layer.id }], 'Duplicate layer')}
                className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                title="Duplicate layer"
                aria-label={`Duplicate ${layer.name}`}
              >
                <Copy className="h-3 w-3" />
              </button>
              {layers.length > 1 && (
                <button
                  type="button"
                  onClick={() => onOps([{ type: 'layerRemove', id: layer.id }], 'Delete layer')}
                  className="p-0.5 text-ink-soft hover:text-coral-dark cursor-pointer"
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
    </div>
  );
}
