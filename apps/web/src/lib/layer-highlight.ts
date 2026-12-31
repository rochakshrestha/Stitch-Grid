import { resolveChartLayers, type ChartRecord, type ChartLayer } from '@stitchgrid/core';

export interface LayerHighlight {
  kind: 'layer' | 'group';
  /** Human-readable scope name shown in the Layers panel and status bar. */
  label: string;
  /** Layer ids included in the highlight scope. */
  layerIds: string[];
  /** 1-based "row,col" keys of coloured cells belonging to the selected visible layers. */
  cells: string[];
  /** Distinct highlighted squares. */
  count: number;
}

function collectCells(layers: ChartLayer[]): { cells: string[]; count: number } {
  const keys = new Set<string>();
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (let r = 0; r < layer.cells.length; r++) {
      const row = layer.cells[r]!;
      for (let c = 0; c < row.length; c++) {
        if ((row[c] ?? -1) >= 0) keys.add(`${r + 1},${c + 1}`);
      }
    }
  }
  const cells = [...keys];
  return { cells, count: cells.length };
}

/**
 * Resolve which coloured squares should be highlighted on the canvas for the selected
 * layer or layer group. Group selection wins when `selectedGroupId` matches a group;
 * otherwise the active layer is highlighted. Hidden layers contribute no highlighted cells.
 */
export function buildLayerHighlight(
  doc: ChartRecord,
  activeLayerId: string,
  selectedGroupId?: string | null,
): LayerHighlight | null {
  const { layers, activeLayerId: resolvedActive, layerGroups } = resolveChartLayers(doc);
  if (selectedGroupId) {
    const group = layerGroups.find((g) => g.id === selectedGroupId);
    if (group) {
      const scope = layers.filter((l) => l.groupId === group.id);
      if (scope.length > 0) {
        return {
          kind: 'group',
          label: group.name,
          layerIds: scope.map((l) => l.id),
          ...collectCells(scope),
        };
      }
    }
  }
  const active = layers.find((l) => l.id === activeLayerId) ?? layers.find((l) => l.id === resolvedActive);
  if (!active) return null;
  return {
    kind: 'layer',
    label: active.name,
    layerIds: [active.id],
    ...collectCells([active]),
  };
}
