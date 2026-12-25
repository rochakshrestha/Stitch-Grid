import { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  FlipHorizontal2,
  Grid3x3,
  Layers,
  Monitor,
  MoreHorizontal,
  PaintBucket,
  PanelRight,
  RotateCcw,
  Smartphone,
  SquareStack,
  Tablet,
  Trash2,
  Type,
  Undo2,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import { colorDistance } from '@/lib/selection';
import { cn, contrastText } from '@/lib/utils';

const GRID_10 = 10;

const VIEW_PALETTE = [
  { id: 't', name: 'Teal', hex: '#22736c', symbol: 'T' },
  { id: 'c', name: 'Coral', hex: '#e0603c', symbol: 'C' },
  { id: 'b', name: 'Butter', hex: '#f5c95b', symbol: 'B' },
] as const;

const VIEW_GRID: (string | null)[][] = [
  [null, null, null, null, 't', 't', null, null, null, null],
  [null, null, null, 't', 'b', 'b', 't', null, null, null],
  [null, null, 't', 'b', 'c', 'c', 'b', 't', null, null],
  [null, 't', 'b', 'c', 'c', 'c', 'c', 'b', 't', null],
  ['t', 'b', 'c', 'c', 'b', 'b', 'c', 'c', 'b', 't'],
  ['t', 'b', 'c', 'c', 'b', 'b', 'c', 'c', 'b', 't'],
  [null, 't', 'b', 'c', 'c', 'c', 'c', 'b', 't', null],
  [null, null, 't', 'b', 'c', 'c', 'b', 't', null, null],
  [null, null, null, 't', 'b', 'b', 't', null, null, null],
  [null, null, null, null, 't', 't', null, null, null, null],
];

export function ViewOptionsPlayground() {
  const [showGrid, setShowGrid] = useState(true);
  const [contrast, setContrast] = useState<'subtle' | 'standard' | 'strong'>('standard');
  const [showSymbols, setShowSymbols] = useState(true);
  const [showRows, setShowRows] = useState(true);
  const [showCols, setShowCols] = useState(true);
  const [density, setDensity] = useState<'all' | 'fives' | 'tens'>('all');
  const [showCrosshair, setShowCrosshair] = useState(true);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);

  const colorMap = useMemo(
    () => new Map<string, (typeof VIEW_PALETTE)[number]>(VIEW_PALETTE.map((c) => [c.id, c])),
    [],
  );

  const borderColor =
    !showGrid
      ? 'transparent'
      : contrast === 'subtle'
        ? 'rgba(29,43,47,0.1)'
        : contrast === 'standard'
          ? 'rgba(29,43,47,0.22)'
          : 'rgba(29,43,47,0.5)';

  const showLabel = (num: number) =>
    density === 'all' || num === 1 || num === GRID_10 || (density === 'fives' ? num % 5 === 0 : num % 10 === 0);

  return (
    <div className="grid gap-5 sm:grid-cols-[1fr_auto] sm:items-start">
      {/* Live canvas preview */}
      <div
        className="mx-auto w-fit select-none"
        onPointerLeave={() => setHover(null)}
      >
        {showCols && (
          <div className="flex">
            {showRows && <div className="w-6 shrink-0" />}
            <div className="grid grid-cols-10">
              {Array.from({ length: GRID_10 }, (_, c) => {
                const label = GRID_10 - c;
                const active = showCrosshair && hover?.c === c;
                return (
                  <div
                    key={c}
                    className={cn(
                      'flex h-5 w-6 items-center justify-center rounded-t text-[10px] font-bold tabular-nums transition-colors sm:w-7',
                      active ? 'bg-forest text-butter' : 'text-ink-soft',
                    )}
                  >
                    {showLabel(label) ? label : ''}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex">
          {showRows && (
            <div className="flex flex-col">
              {Array.from({ length: GRID_10 }, (_, r) => {
                const label = GRID_10 - r;
                const active = showCrosshair && hover?.r === r;
                return (
                  <div
                    key={r}
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-l text-[10px] font-bold tabular-nums transition-colors sm:h-7',
                      active ? 'bg-forest text-butter' : 'text-ink-soft',
                    )}
                  >
                    {showLabel(label) ? label : ''}
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-10 overflow-hidden rounded-lg border border-ink/25 bg-white shadow-xs">
            {VIEW_GRID.map((row, r) =>
              row.map((cell, c) => {
                const color = cell ? colorMap.get(cell) : null;
                const cross = Boolean(showCrosshair && hover && (hover.r === r || hover.c === c));
                return (
                  <div
                    key={`${r}:${c}`}
                    onPointerEnter={() => setHover({ r, c })}
                    className="relative flex h-6 w-6 items-center justify-center text-[9.5px] font-bold sm:h-7 sm:w-7"
                    style={{
                      backgroundColor: color ? color.hex : cross ? 'rgba(20,55,51,0.08)' : undefined,
                      color: color ? contrastText(color.hex) : undefined,
                      borderRight: c < GRID_10 - 1 ? `1px solid ${borderColor}` : undefined,
                      borderBottom: r < GRID_10 - 1 ? `1px solid ${borderColor}` : undefined,
                    }}
                  >
                    {color && showSymbols ? <span className="opacity-80">{color.symbol}</span> : null}
                    {cross && color && (
                      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[#143733]/18" />
                    )}
                  </div>
                );
              }),
            )}
          </div>
        </div>
      </div>

      {/* Live View options panel */}
      <div className="w-full space-y-2.5 rounded-xl border border-line-strong bg-paper/60 p-3 text-xs sm:w-48">
        <div className="text-[11px] font-bold text-forest">View options</div>

        {(
          [
            ['Grid lines', showGrid, () => setShowGrid((v) => !v)],
            ['Crosshair guide', showCrosshair, () => setShowCrosshair((v) => !v)],
            ['Symbols', showSymbols, () => setShowSymbols((v) => !v)],
            ['Row numbers', showRows, () => setShowRows((v) => !v)],
            ['Col numbers', showCols, () => setShowCols((v) => !v)],
          ] as Array<[string, boolean, () => void]>
        ).map(([label, checked, toggle]) => (
          <button
            key={label}
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={toggle}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-left font-semibold text-ink cursor-pointer"
          >
            <span>{label}</span>
            <span
              className={cn(
                'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
                checked ? 'bg-forest' : 'bg-ink/20',
              )}
            >
              <span
                className={cn(
                  'inline-block h-3 w-3 rounded-full bg-white transition-transform',
                  checked ? 'translate-x-[14px]' : 'translate-x-[2px]',
                )}
              />
            </span>
          </button>
        ))}

        <div className="border-t border-line pt-2 space-y-1.5">
          <div className="text-[10.5px] font-bold text-ink-soft">Grid contrast</div>
          <div className="grid grid-cols-3 gap-1">
            {(['subtle', 'standard', 'strong'] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setContrast(level)}
                className={cn(
                  'rounded-md border px-1 py-1 text-[10px] font-bold capitalize transition cursor-pointer',
                  contrast === level ? 'border-forest bg-forest text-white' : 'border-line bg-white text-ink-soft hover:text-ink',
                )}
              >
                {level === 'standard' ? 'Med' : level}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-line pt-2 space-y-1.5">
          <div className="text-[10.5px] font-bold text-ink-soft">Number density</div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ['all', 'All'],
                ['fives', '5s'],
                ['tens', '10s'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDensity(val)}
                className={cn(
                  'rounded-md border px-1 py-1 text-[10px] font-bold transition cursor-pointer',
                  density === val ? 'border-forest bg-forest text-white' : 'border-line bg-white text-ink-soft hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface SelLayer {
  id: string;
  name: string;
  visible: boolean;
  cells: Record<string, string>;
}

const BASE_SEL_CELLS: Record<string, string> = {};
for (let r = 0; r < 8; r++) {
  for (let c = 0; c < 8; c++) {
    if (r === 0 || r === 7 || c === 0 || c === 7) BASE_SEL_CELLS[`${r}:${c}`] = '#22736c';
  }
}
for (const [r, c] of [
  [2, 2], [2, 3], [2, 4], [2, 5],
  [3, 2], [3, 3], [3, 4], [3, 5],
  [4, 2], [4, 5],
  [5, 3], [5, 4],
]) {
  BASE_SEL_CELLS[`${r}:${c}`] = '#e0603c';
}

export function SelectionToLayerPlayground() {
  const [layers, setLayers] = useState<SelLayer[]>([
    { id: 'base', name: 'Base', visible: true, cells: { ...BASE_SEL_CELLS } },
  ]);
  const [past, setPast] = useState<SelLayer[][]>([]);
  const [rect, setRect] = useState<{ r1: number; c1: number; r2: number; c2: number }>({
    r1: 2,
    c1: 2,
    r2: 5,
    c2: 5,
  });
  const [dragStart, setDragStart] = useState<{ r: number; c: number } | null>(null);
  const [note, setNote] = useState('Drag a selection box (or use presets), then Move or Copy to a new layer.');

  const inSel = (r: number, c: number) =>
    r >= Math.min(rect.r1, rect.r2) &&
    r <= Math.max(rect.r1, rect.r2) &&
    c >= Math.min(rect.c1, rect.c2) &&
    c <= Math.max(rect.c1, rect.c2);

  const flat = useMemo(() => {
    const out: Record<string, string> = {};
    for (const l of layers) {
      if (!l.visible) continue;
      Object.assign(out, l.cells);
    }
    return out;
  }, [layers]);

  const sendToNewLayer = (mode: 'move' | 'copy') => {
    const extracted: Record<string, string> = {};
    const base = layers[0]!;
    const activeCells = mode === 'move' ? base.cells : flat;
    for (let r = Math.min(rect.r1, rect.r2); r <= Math.max(rect.r1, rect.r2); r++) {
      for (let c = Math.min(rect.c1, rect.c2); c <= Math.max(rect.c1, rect.c2); c++) {
        const key = `${r}:${c}`;
        if (activeCells[key]) extracted[key] = activeCells[key]!;
      }
    }
    if (Object.keys(extracted).length === 0) {
      setNote(mode === 'move' ? 'Active Base layer is empty inside selection — try Copy.' : 'No stitches inside the selection box.');
      return;
    }
    setPast((p) => [...p.slice(-10), layers.map((l) => ({ ...l, cells: { ...l.cells } }))]);
    const nextName = `Layer ${layers.length + 1}`;
    setLayers((prev) => {
      const updated = prev.map((l, idx) => {
        if (idx === 0 && mode === 'move') {
          const remaining = { ...l.cells };
          for (const k of Object.keys(extracted)) delete remaining[k];
          return { ...l, cells: remaining };
        }
        return l;
      });
      return [...updated, { id: `l-${Date.now()}`, name: nextName, visible: true, cells: extracted }];
    });
    setNote(
      mode === 'move'
        ? `Moved ${Object.keys(extracted).length} stitches to ${nextName}. Toggle Base eye to see it lifted!`
        : `Copied ${Object.keys(extracted).length} stitches to ${nextName}. Base stays intact.`,
    );
  };

  const selW = Math.abs(rect.c2 - rect.c1) + 1;
  const selH = Math.abs(rect.r2 - rect.r1) + 1;

  return (
    <div className="space-y-4" onPointerUp={() => setDragStart(null)}>
      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
        {/* Interactive drag-select grid */}
        <div className="mx-auto select-none">
          <div className="grid grid-cols-8 overflow-hidden rounded-lg border border-ink/25 bg-white shadow-xs">
            {Array.from({ length: 8 }, (_, r) =>
              Array.from({ length: 8 }, (_, c) => {
                const hex = flat[`${r}:${c}`];
                const selected = inSel(r, c);
                return (
                  <div
                    key={`${r}:${c}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragStart({ r, c });
                      setRect({ r1: r, c1: c, r2: r, c2: c });
                    }}
                    onPointerEnter={() => {
                      if (dragStart) setRect({ r1: dragStart.r, c1: dragStart.c, r2: r, c2: c });
                    }}
                    className={cn(
                      'relative h-7 w-7 border-r border-b border-line/70 cursor-crosshair touch-none sm:h-8 sm:w-8',
                      c === 7 && 'border-r-0',
                      r === 7 && 'border-b-0',
                    )}
                    style={{ backgroundColor: hex }}
                  >
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 border border-[#6d59b0] bg-[#8d7bc6]/25"
                      />
                    )}
                  </div>
                );
              }),
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-ink-soft tabular-nums">
            <span>Selected: {selW}×{selH}</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setRect({ r1: 2, c1: 2, r2: 5, c2: 5 })}
                className="text-[#493782] hover:underline cursor-pointer"
              >
                Center
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => setRect({ r1: 0, c1: 0, r2: 0, c2: 7 })}
                className="text-[#493782] hover:underline cursor-pointer"
              >
                Top row
              </button>
            </div>
          </div>
        </div>

        {/* Actions & resulting layers */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => sendToNewLayer('move')}
              className="btn h-9 bg-[#6d59b0] px-2.5 py-0 text-xs text-white shadow-[0_2px_0_#493782] hover:brightness-95"
            >
              <Layers className="h-3.5 w-3.5" /> Move to layer
            </button>
            <button
              type="button"
              onClick={() => sendToNewLayer('copy')}
              className="btn btn-outline h-9 border-[#8d7bc6]/50 bg-[#f6f3fb] px-2.5 py-0 text-xs text-[#493782] hover:border-[#6d59b0]"
            >
              <SquareStack className="h-3.5 w-3.5" /> Copy to layer
            </button>
          </div>

          <div className="space-y-1.5">
            {[...layers].reverse().map((l) => (
              <div
                key={l.id}
                className="flex items-center gap-2 rounded-xl border border-line-strong/80 bg-[#f6f3fb] px-2.5 py-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() =>
                    setLayers((prev) => prev.map((x) => (x.id === l.id ? { ...x, visible: !x.visible } : x)))
                  }
                  aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`}
                  className="text-[#493782] cursor-pointer"
                >
                  {l.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-45" />}
                </button>
                <span className="flex-1 truncate font-bold text-ink">{l.name}</span>
                <span className="text-[10.5px] font-semibold text-ink-soft tabular-nums">
                  {Object.keys(l.cells).length} st
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={() =>
                setPast((p) => {
                  if (p.length === 0) return p;
                  setLayers(p[p.length - 1]!);
                  setNote('Undid layer extraction.');
                  return p.slice(0, -1);
                })
              }
              className="btn btn-outline h-8 px-2.5 py-0 text-xs"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
            <button
              type="button"
              onClick={() => {
                setLayers([{ id: 'base', name: 'Base', visible: true, cells: { ...BASE_SEL_CELLS } }]);
                setPast([]);
                setNote('Reset to single Base layer.');
              }}
              className="btn btn-ghost h-8 px-2.5 py-0 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          </div>
        </div>
      </div>

      <div className="border-t border-line pt-2.5 text-[11.5px] font-medium text-ink-soft">{note}</div>
    </div>
  );
}

const WAND_COLORS = [
  { id: 't1', name: 'Teal', hex: '#22736c' },
  { id: 't2', name: 'Light Teal', hex: '#2c8a81' },
  { id: 'c', name: 'Coral', hex: '#e0603c' },
  { id: 'b', name: 'Butter', hex: '#f5c95b' },
] as const;

const INITIAL_WAND_GRID: string[][] = [
  ['t1', 't1', 't2', 'c', 'c', 't2', 't1', 't1'],
  ['t1', 'b', 'b', 'c', 'c', 'b', 'b', 't1'],
  ['t2', 'b', 't1', 't2', 't2', 't1', 'b', 't2'],
  ['c', 'c', 't2', 't1', 't1', 't2', 'c', 'c'],
  ['c', 'c', 't2', 't1', 't1', 't2', 'c', 'c'],
  ['t2', 'b', 't1', 't2', 't2', 't1', 'b', 't2'],
  ['t1', 'b', 'b', 'c', 'c', 'b', 'b', 't1'],
  ['t1', 't1', 't2', 'c', 'c', 't2', 't1', 't1'],
];

export function WandAndFillPlayground() {
  const [grid, setGrid] = useState<string[][]>(() => INITIAL_WAND_GRID.map((r) => [...r]));
  const [past, setPast] = useState<string[][][]>([]);
  const [mode, setMode] = useState<'same' | 'similar' | 'connected' | 'fill'>('similar');
  const [paintColor, setPaintColor] = useState<string>('b');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState('Click any square to test wand selection or live flood fill.');

  const colorMap = useMemo(
    () => new Map<string, (typeof WAND_COLORS)[number]>(WAND_COLORS.map((c) => [c.id, c])),
    [],
  );

  const handleCellClick = (r: number, c: number) => {
    const clickedId = grid[r]![c]!;
    if (!clickedId) return;
    const clickedHex = colorMap.get(clickedId)?.hex ?? '';

    if (mode === 'fill') {
      if (clickedId === paintColor) return;
      setPast((p) => [...p.slice(-10), grid.map((row) => [...row])]);
      const next = grid.map((row) => [...row]);
      const queue: Array<[number, number]> = [[r, c]];
      const seen = new Set<string>();
      let count = 0;
      while (queue.length > 0) {
        const [cr, cc] = queue.pop()!;
        const key = `${cr}:${cc}`;
        if (seen.has(key) || cr < 0 || cc < 0 || cr >= 8 || cc >= 8) continue;
        if (next[cr]![cc] !== clickedId) continue;
        seen.add(key);
        next[cr]![cc] = paintColor;
        count++;
        queue.push([cr + 1, cc], [cr - 1, cc], [cr, cc + 1], [cr, cc - 1]);
      }
      setGrid(next);
      setSelected(new Set());
      setStatus(`Flood-filled ${count} connected stitches with ${colorMap.get(paintColor)?.name}.`);
      return;
    }

    const nextSel = new Set<string>();
    if (mode === 'same') {
      for (let rr = 0; rr < 8; rr++) {
        for (let cc = 0; cc < 8; cc++) if (grid[rr]![cc] === clickedId) nextSel.add(`${rr}:${cc}`);
      }
      setStatus(`Selected all ${nextSel.size} exact ${colorMap.get(clickedId)?.name} stitches.`);
    } else if (mode === 'similar') {
      for (let rr = 0; rr < 8; rr++) {
        for (let cc = 0; cc < 8; cc++) {
          const id = grid[rr]![cc]!;
          const hex = colorMap.get(id)?.hex ?? '';
          if (hex && colorDistance(clickedHex, hex) <= 45) nextSel.add(`${rr}:${cc}`);
        }
      }
      setStatus(`Selected ${nextSel.size} similar shades (including close Teal variants).`);
    } else {
      const queue: Array<[number, number]> = [[r, c]];
      while (queue.length > 0) {
        const [cr, cc] = queue.pop()!;
        const key = `${cr}:${cc}`;
        if (nextSel.has(key) || cr < 0 || cc < 0 || cr >= 8 || cc >= 8) continue;
        if (grid[cr]![cc] !== clickedId) continue;
        nextSel.add(key);
        queue.push([cr + 1, cc], [cr - 1, cc], [cr, cc + 1], [cr, cc - 1]);
      }
      setStatus(`Selected ${nextSel.size} connected stitches in that shape.`);
    }
    setSelected(nextSel);
  };

  const applyToSelected = (value: string) => {
    if (selected.size === 0) return;
    setPast((p) => [...p.slice(-10), grid.map((row) => [...row])]);
    setGrid((prev) =>
      prev.map((row, r) => row.map((cell, c) => (selected.has(`${r}:${c}`) ? value : cell))),
    );
    setStatus(value ? `Recolored ${selected.size} stitches.` : `Cleared ${selected.size} stitches.`);
    setSelected(new Set());
  };

  return (
    <div className="space-y-4">
      {/* Mode selector */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ['same', 'Same color', Wand2],
            ['similar', 'Similar shades', Wand2],
            ['connected', 'Connected', Wand2],
            ['fill', 'Flood fill', PaintBucket],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setMode(id);
              setSelected(new Set());
            }}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition cursor-pointer',
              mode === id
                ? 'border-coral bg-coral text-white shadow-xs'
                : 'border-line-strong bg-white text-ink hover:border-coral/60',
            )}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="mx-auto grid grid-cols-8 overflow-hidden rounded-lg border border-ink/25 bg-white shadow-xs select-none">
          {grid.map((row, r) =>
            row.map((cell, c) => {
              const key = `${r}:${c}`;
              const color = cell ? colorMap.get(cell) : null;
              const isSel = selected.has(key);
              const dim = selected.size > 0 && !isSel;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleCellClick(r, c)}
                  aria-label={`Row ${8 - r}, col ${8 - c}`}
                  className={cn(
                    'relative h-7 w-7 border-r border-b border-black/10 transition cursor-pointer sm:h-8 sm:w-8',
                    c === 7 && 'border-r-0',
                    r === 7 && 'border-b-0',
                    dim && 'opacity-30',
                  )}
                  style={{ backgroundColor: color?.hex }}
                >
                  {isSel && (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-[1px] rounded-[2px] border-2 border-white ring-1 ring-ink" />
                  )}
                </button>
              );
            }),
          )}
        </div>

        <div className="space-y-3">
          <div>
            <div className="mb-1.5 text-[11px] font-bold text-ink-soft">Target paint color</div>
            <div className="flex flex-wrap gap-1.5">
              {WAND_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setPaintColor(c.id)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-bold cursor-pointer',
                    paintColor === c.id ? 'border-ink bg-ink text-cream' : 'border-line-strong bg-white text-ink',
                  )}
                >
                  <span className="h-3.5 w-3.5 rounded-[4px] border border-white/40 ring-1 ring-ink/15" style={{ backgroundColor: c.hex }} />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={() => applyToSelected(paintColor)}
              className="btn btn-primary h-8 px-3 py-0 text-xs shadow-[0_2px_0_#a53f23]"
            >
              Fill selected{selected.size > 0 ? ` (${selected.size})` : ''}
            </button>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={() => applyToSelected('')}
              className="btn btn-outline h-8 px-2.5 py-0 text-xs"
            >
              <Trash2 className="h-3.5 w-3.5 text-coral-dark" /> Delete
            </button>
            <button
              type="button"
              disabled={past.length === 0}
              onClick={() =>
                setPast((p) => {
                  if (p.length === 0) return p;
                  setGrid(p[p.length - 1]!);
                  setStatus('Undid last change.');
                  return p.slice(0, -1);
                })
              }
              className="btn btn-ghost h-8 px-2 py-0 text-xs"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
          </div>
        </div>
      </div>

      <div className="border-t border-line pt-2.5 text-[11.5px] font-medium text-ink-soft">{status}</div>
    </div>
  );
}

export function ResponsivePreviewPlayground() {
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'phone'>('tablet');
  const [moreOpen, setMoreOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const switchViewport = (next: 'desktop' | 'tablet' | 'phone') => {
    setViewport(next);
    setMoreOpen(false);
    setDrawerOpen(next === 'desktop');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-line-strong bg-paper p-1">
          {(
            [
              ['desktop', 'Desktop', Monitor],
              ['tablet', 'Tablet (640+)', Tablet],
              ['phone', 'Phone', Smartphone],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchViewport(id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap',
                viewport === id ? 'bg-teal-dark text-white shadow-xs' : 'text-ink-soft hover:text-ink',
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Live miniature StitchGrid layout */}
      <div className="flex justify-center rounded-xl border border-line-strong bg-paper/75 p-4">
        <div
          className={cn(
            'relative flex h-[220px] flex-col overflow-hidden rounded-xl border-2 border-ink bg-white shadow-card transition-all duration-200',
            viewport === 'desktop' ? 'w-full' : viewport === 'tablet' ? 'w-[340px]' : 'w-[228px]',
          )}
        >
          {/* Mini Header */}
          <div className="flex h-8 shrink-0 items-center justify-between border-b border-line bg-cream px-2.5 text-[10px] font-bold text-ink">
            <span className="truncate">Sweet Berry</span>
            <div className="flex items-center gap-1">
              {viewport !== 'phone' && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen((v) => !v)}
                  className={cn(
                    'inline-flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] font-bold cursor-pointer',
                    drawerOpen ? 'bg-ink text-cream' : 'bg-ink/8 text-ink',
                  )}
                >
                  <PanelRight className="h-3 w-3" /> Details
                </button>
              )}
              {viewport === 'phone' && (
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  className={cn(
                    'inline-flex h-5 w-6 items-center justify-center rounded cursor-pointer',
                    moreOpen ? 'bg-ink text-cream' : 'bg-ink/8 text-ink',
                  )}
                  aria-label="Toggle mini More menu"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Mini Editor Body */}
          <div className="relative flex min-h-0 flex-1">
            {/* Left tool rail (tablet/desktop) */}
            {viewport !== 'phone' && (
              <div className="flex w-7 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-cream py-2">
                <span className="h-3.5 w-3.5 rounded bg-coral" />
                <span className="h-3.5 w-3.5 rounded bg-ink" />
                <span className="h-3.5 w-3.5 rounded bg-teal-soft" />
                <span className="mt-auto text-[7px] font-bold text-ink-soft">100%</span>
              </div>
            )}

            {/* Vertical palette rail (always visible on tablet & desktop!) */}
            {viewport !== 'phone' && (
              <div className="flex w-7 shrink-0 flex-col items-center gap-1 border-r border-line bg-paper/65 py-2">
                {['#22736c', '#e0603c', '#f5c95b', '#1d2b2f'].map((hex) => (
                  <span key={hex} className="h-3.5 w-3.5 rounded border border-black/15" style={{ backgroundColor: hex }} />
                ))}
              </div>
            )}

            {/* Mini canvas */}
            <div className="flex flex-1 items-center justify-center bg-[#efe8d8]/60 p-3">
              <div className="grid grid-cols-4 gap-0.5 rounded border border-ink/25 bg-white p-1 shadow-xs">
                {['#22736c', '#e0603c', '#e0603c', '#22736c', '#f5c95b', '#e0603c', '#e0603c', '#f5c95b', '#f5c95b', '#22736c', '#22736c', '#f5c95b', '#1d2b2f', '#f5c95b', '#f5c95b', '#1d2b2f'].map(
                  (hex, idx) => (
                    <span key={idx} className="h-5 w-5 rounded-[2px]" style={{ backgroundColor: hex }} />
                  ),
                )}
              </div>
            </div>

            {/* Right details panel / drawer */}
            {(viewport === 'desktop' || (viewport === 'tablet' && drawerOpen)) && (
              <>
                {viewport === 'tablet' && (
                  <button
                    type="button"
                    aria-label="Close drawer backdrop"
                    onClick={() => setDrawerOpen(false)}
                    className="absolute inset-0 bg-ink/25 cursor-pointer"
                  />
                )}
                <div
                  className={cn(
                    'flex w-28 flex-col border-l border-line bg-cream p-2 text-[9px]',
                    viewport === 'tablet' && 'absolute inset-y-0 right-0 z-10 shadow-pop',
                  )}
                >
                  <div className="mb-1.5 flex items-center justify-between font-bold text-ink">
                    <span>Details</span>
                    {viewport === 'tablet' && (
                      <button type="button" onClick={() => setDrawerOpen(false)} className="cursor-pointer">
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="rounded bg-teal-soft px-1.5 py-1 font-semibold text-teal-dark">Layer 2 · 12</div>
                  <div className="mt-1 rounded bg-paper px-1.5 py-1 font-semibold text-ink">Base · 4</div>
                </div>
              </>
            )}

            {/* Mobile More dropdown */}
            {viewport === 'phone' && moreOpen && (
              <div className="animate-pop absolute top-1 right-1 z-20 w-36 rounded-xl border border-line-strong bg-white p-1.5 text-[10px] font-semibold text-ink shadow-pop">
                <div className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-paper"><Grid3x3 className="h-3 w-3" /> Grid lines</div>
                <div className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-paper"><FlipHorizontal2 className="h-3 w-3" /> Mirror L↔R</div>
                <div className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-paper"><ZoomIn className="h-3 w-3" /> Zoom 100%</div>
                <div className="flex items-center gap-1.5 rounded px-1.5 py-1 text-teal-dark"><Type className="h-3 w-3" /> Feature guide</div>
              </div>
            )}
          </div>

          {/* Phone horizontal palette + 10-column bottom tool bar */}
          {viewport === 'phone' && (
            <>
              <div className="flex items-center gap-1 border-t border-line bg-cream px-2 py-1">
                {['#22736c', '#e0603c', '#f5c95b', '#1d2b2f'].map((hex) => (
                  <span key={hex} className="h-4 w-4 rounded border border-black/15" style={{ backgroundColor: hex }} />
                ))}
                <span className="ml-auto text-[8.5px] font-bold text-coral-dark">−2 unused</span>
              </div>
              <div className="grid grid-cols-10 gap-0.5 border-t border-line bg-white px-1 py-1">
                {Array.from({ length: 10 }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-4 rounded-[3px]',
                      i === 0 ? 'bg-ink' : i === 8 ? 'bg-teal-soft' : i === 9 ? 'bg-coral-soft' : 'bg-paper',
                    )}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="border-t border-line pt-2.5 text-[11.5px] font-medium text-ink-soft">
        {viewport === 'desktop'
          ? 'Desktop: Full header, tool rail, vertical palette rail, and pinned right Chart details panel.'
          : viewport === 'tablet'
            ? 'Tablet (640px+): Vertical palette rail stays visible beside the canvas; click Details above to test the slide-over drawer.'
            : 'Phone (< 640px): Roomy 10-column bottom toolbar, horizontal swatch strip, and tap ⋯ More above for mirror & zoom controls.'}
      </div>
    </div>
  );
}
