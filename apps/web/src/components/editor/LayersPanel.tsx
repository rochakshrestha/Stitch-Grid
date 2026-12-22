import { Copy, Eye, EyeOff, Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { resolveChartLayers, type ChartOp, type ChartRecord } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

export function LayersPanel({
  doc,
  activeLayerId,
  onSelectLayer,
  onOps,
  embedded = false,
}: {
  doc: ChartRecord;
  activeLayerId: string;
  onSelectLayer: (id: string) => void;
  onOps: (ops: ChartOp[], note: string) => void;
  embedded?: boolean;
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
        <Plus className="h-3.5 w-3.5" /> Add layer
      </button>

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
              >
                {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
              </button>
              <button type="button" onClick={() => onSelectLayer(layer.id)} className="min-w-0 flex-1 truncate text-left font-medium text-ink cursor-pointer">
                {layer.name}
              </button>
              <button
                type="button"
                onClick={() => onOps([{ type: 'layerUpdate', id: layer.id, locked: !layer.locked }], 'Toggle layer lock')}
                className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                title={layer.locked ? 'Unlock layer' : 'Lock layer'}
              >
                {layer.locked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3 opacity-50" />}
              </button>
              <button
                type="button"
                onClick={() => onOps([{ type: 'layerDuplicate', id: layer.id }], 'Duplicate layer')}
                className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                title="Duplicate layer"
              >
                <Copy className="h-3 w-3" />
              </button>
              {layers.length > 1 && (
                <button
                  type="button"
                  onClick={() => onOps([{ type: 'layerRemove', id: layer.id }], 'Delete layer')}
                  className="p-0.5 text-ink-soft hover:text-coral-dark cursor-pointer"
                  title="Delete layer"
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
