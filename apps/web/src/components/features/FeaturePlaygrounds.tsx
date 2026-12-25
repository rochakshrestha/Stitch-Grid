import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ClipboardPlus,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Layers2,
  Lock,
  Merge,
  MousePointerClick,
  PaintBucket,
  Pencil,
  Pipette,
  Plus,
  RotateCcw,
  SquareStack,
  Trash2,
  Undo2,
  Unlock,
} from 'lucide-react';
import { colorDistance } from '@/lib/selection';
import { cn, contrastText } from '@/lib/utils';

const GRID_SIZE = 8;

const DEMO_COLORS = [
  { id: 'teal', name: 'Teal', hex: '#22736c', symbol: 'T' },
  { id: 'coral', name: 'Coral', hex: '#e0603c', symbol: 'C' },
  { id: 'butter', name: 'Butter', hex: '#f5c95b', symbol: 'B' },
  { id: 'ink', name: 'Slate', hex: '#1d2b2f', symbol: 'S' },
] as const;

type DemoGrid = (string | null)[][];

function emptyGrid(): DemoGrid {
  return Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => null),
  );
}

function cloneGrid(g: DemoGrid): DemoGrid {
  return g.map((r) => [...r]);
}

function presetMotif(kind: 'bird' | 'heart' | 'star'): DemoGrid {
  const g = emptyGrid();
  const pts: Array<[number, number, string]> =
    kind === 'heart'
      ? [
          [2, 1, 'coral'], [2, 2, 'coral'], [2, 5, 'coral'], [2, 6, 'coral'],
          [3, 1, 'coral'], [3, 2, 'butter'], [3, 3, 'coral'], [3, 4, 'coral'], [3, 5, 'coral'], [3, 6, 'coral'],
          [4, 2, 'coral'], [4, 3, 'coral'], [4, 4, 'coral'], [4, 5, 'coral'],
          [5, 3, 'coral'], [5, 4, 'coral'],
        ]
      : kind === 'star'
        ? [
            [1, 3, 'butter'], [1, 4, 'butter'],
            [2, 2, 'teal'], [2, 3, 'butter'], [2, 4, 'butter'], [2, 5, 'teal'],
            [3, 1, 'butter'], [3, 2, 'butter'], [3, 3, 'coral'], [3, 4, 'coral'], [3, 5, 'butter'], [3, 6, 'butter'],
            [4, 1, 'butter'], [4, 2, 'butter'], [4, 3, 'coral'], [4, 4, 'coral'], [4, 5, 'butter'], [4, 6, 'butter'],
            [5, 2, 'teal'], [5, 3, 'butter'], [5, 4, 'butter'], [5, 5, 'teal'],
            [6, 3, 'butter'], [6, 4, 'butter'],
          ]
        : [
            [1, 3, 'teal'], [1, 4, 'teal'],
            [2, 2, 'teal'], [2, 5, 'teal'],
            [3, 1, 'coral'], [3, 3, 'butter'], [3, 4, 'butter'], [3, 6, 'coral'],
            [4, 2, 'teal'], [4, 5, 'teal'],
            [5, 3, 'ink'], [5, 4, 'ink'],
          ];
  for (const [r, c, color] of pts) g[r]![c] = color;
  return g;
}

function getMirroredCoords(
  row: number,
  col: number,
  mirrorH: boolean,
  mirrorV: boolean,
): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  const push = (r: number, c: number) => {
    const key = `${r}:${c}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([r, c]);
    }
  };
  push(row, col);
  if (mirrorH) push(row, GRID_SIZE - 1 - col);
  if (mirrorV) push(GRID_SIZE - 1 - row, col);
  if (mirrorH && mirrorV) push(GRID_SIZE - 1 - row, GRID_SIZE - 1 - col);
  return out;
}

function countStitches(g: DemoGrid): number {
  let n = 0;
  for (const row of g) {
    for (const c of row) if (c) n++;
  }
  return n;
}

export function SymmetryAndCrosshairPlayground() {
  const [grid, setGrid] = useState<DemoGrid>(() => presetMotif('bird'));
  const [history, setHistory] = useState<DemoGrid[]>([]);
  const [activeColor, setActiveColor] = useState<string>('coral');
  const [mirrorH, setMirrorH] = useState(true);
  const [mirrorV, setMirrorV] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);
  const [painting, setPainting] = useState(false);
  const strokeSnapRef = useRef<DemoGrid | null>(null);

  const colorMap = useMemo(() => {
    const m = new Map<string, (typeof DEMO_COLORS)[number]>();
    for (const c of DEMO_COLORS) m.set(c.id, c);
    return m;
  }, []);

  const ghostKeys = useMemo(() => {
    if (!hover || (!mirrorH && !mirrorV)) return new Set<string>();
    return new Set(
      getMirroredCoords(hover.row, hover.col, mirrorH, mirrorV)
        .slice(1)
        .map(([r, c]) => `${r}:${c}`),
    );
  }, [hover, mirrorH, mirrorV]);

  const applyAt = (row: number, col: number) => {
    const value = activeColor === 'erase' ? null : activeColor;
    const targets = getMirroredCoords(row, col, mirrorH, mirrorV);
    setGrid((prev) => {
      const next = cloneGrid(prev);
      for (const [r, c] of targets) next[r]![c] = value;
      return next;
    });
  };

  const commitStrokeSnapshot = () => {
    if (strokeSnapRef.current) {
      const snap = strokeSnapRef.current;
      strokeSnapRef.current = null;
      setHistory((h) => [...h.slice(-14), snap]);
    }
    setPainting(false);
  };

  const handleUndo = () => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1]!;
      setGrid(prev);
      return h.slice(0, -1);
    });
  };

  const loadPreset = (kind: 'bird' | 'heart' | 'star') => {
    setHistory((h) => [...h.slice(-14), cloneGrid(grid)]);
    setGrid(presetMotif(kind));
  };

  const modeLabel =
    mirrorH && mirrorV ? '4-way mirror' : mirrorH ? 'Mirror L↔R' : mirrorV ? 'Mirror T↕B' : 'Mirror off';
  const totalStitches = countStitches(grid);

  return (
    <div
      className="space-y-4"
      onPointerUp={commitStrokeSnapshot}
      onPointerLeave={() => {
        commitStrokeSnapshot();
        setHover(null);
      }}
    >
      {/* Top control strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setMirrorH((v) => !v)}
          aria-pressed={mirrorH}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
            mirrorH ? 'border-teal bg-teal text-white shadow-xs' : 'border-line-strong bg-white text-ink hover:border-teal/60',
          )}
        >
          <FlipHorizontal2 className="h-3.5 w-3.5" /> L↔R
        </button>
        <button
          type="button"
          onClick={() => setMirrorV((v) => !v)}
          aria-pressed={mirrorV}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
            mirrorV ? 'border-teal bg-teal text-white shadow-xs' : 'border-line-strong bg-white text-ink hover:border-teal/60',
          )}
        >
          <FlipVertical2 className="h-3.5 w-3.5" /> T↕B
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={showGuide}
          onClick={() => setShowGuide((v) => !v)}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
            showGuide ? 'border-ink bg-ink text-butter shadow-xs' : 'border-line-strong bg-white text-ink hover:border-ink/50',
          )}
        >
          Guide {showGuide ? 'on' : 'off'}
        </button>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="Undo last stroke"
            aria-label="Undo last stroke"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-paper/60 text-ink-soft transition hover:text-ink cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setHistory((h) => [...h.slice(-14), cloneGrid(grid)]);
              setGrid(emptyGrid());
            }}
            title="Clear grid"
            aria-label="Clear grid"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-paper/60 text-ink-soft transition hover:bg-coral-soft hover:text-coral-dark cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Grid */}
      <div className="mx-auto w-fit select-none">
        <div className="flex">
          <div className="w-6 shrink-0" aria-hidden="true" />
          <div className="grid grid-cols-8">
            {Array.from({ length: GRID_SIZE }, (_, c) => (
              <div
                key={c}
                className={cn(
                  'flex h-5 w-8 items-center justify-center rounded-t text-[10.5px] font-semibold tabular-nums transition-colors sm:w-9',
                  showGuide && hover?.col === c ? 'bg-teal-soft text-teal-dark' : 'text-ink-soft',
                )}
              >
                {GRID_SIZE - c}
              </div>
            ))}
          </div>
        </div>

        <div className="flex">
          <div className="flex flex-col">
            {Array.from({ length: GRID_SIZE }, (_, r) => (
              <div
                key={r}
                className={cn(
                  'flex h-8 w-6 items-center justify-center rounded-l text-[10.5px] font-semibold tabular-nums transition-colors sm:h-9',
                  showGuide && hover?.row === r ? 'bg-teal-soft text-teal-dark' : 'text-ink-soft',
                )}
              >
                {GRID_SIZE - r}
              </div>
            ))}
          </div>

          <div className="relative grid grid-cols-8 overflow-hidden rounded-lg border border-line-strong bg-white">
            {grid.map((rowArr, r) =>
              rowArr.map((cellColor, c) => {
                const color = cellColor ? colorMap.get(cellColor) : null;
                const key = `${r}:${c}`;
                const inCrosshair = Boolean(showGuide && hover && (hover.row === r || hover.col === c));
                const isDirectHover = hover?.row === r && hover?.col === c;
                const isGhost = ghostKeys.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={`Row ${GRID_SIZE - r}, column ${GRID_SIZE - c}${color ? `, ${color.name}` : ', empty'}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      strokeSnapRef.current = cloneGrid(grid);
                      setPainting(true);
                      applyAt(r, c);
                    }}
                    onPointerEnter={() => {
                      setHover({ row: r, col: c });
                      if (painting) applyAt(r, c);
                    }}
                    className={cn(
                      'relative flex h-8 w-8 items-center justify-center border-r border-b border-line/70 text-[10px] font-bold transition-colors cursor-crosshair touch-none sm:h-9 sm:w-9',
                      c === GRID_SIZE - 1 && 'border-r-0',
                      r === GRID_SIZE - 1 && 'border-b-0',
                    )}
                    style={{
                      backgroundColor: color ? color.hex : inCrosshair ? 'rgba(34,115,108,0.08)' : undefined,
                      color: color ? contrastText(color.hex) : undefined,
                    }}
                  >
                    {color && <span className="opacity-75">{color.symbol}</span>}
                    {inCrosshair && color && (
                      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[#22736c]/14" />
                    )}
                    {isDirectHover && (
                      <span aria-hidden="true" className="pointer-events-none absolute inset-[1px] rounded-[2px] border-2 border-ink/80" />
                    )}
                    {isGhost && (
                      <span aria-hidden="true" className="pointer-events-none absolute inset-[1px] rounded-[2px] border-2 border-dashed border-teal" />
                    )}
                  </button>
                );
              }),
            )}
            {mirrorH && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-0 -translate-x-px border-l-2 border-dashed border-teal/80" />
            )}
            {mirrorV && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-0 -translate-y-px border-t-2 border-dashed border-teal/80" />
            )}
          </div>
        </div>
      </div>

      {/* Swatches & presets */}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {DEMO_COLORS.map((c) => {
          const active = activeColor === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveColor(c.id)}
              aria-pressed={active}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-bold transition cursor-pointer',
                active ? 'border-ink bg-ink text-cream shadow-xs' : 'border-line-strong bg-white text-ink hover:border-ink/45',
              )}
            >
              <span className="h-3.5 w-3.5 rounded-[4px] border border-white/40 ring-1 ring-ink/15" style={{ backgroundColor: c.hex }} />
              {c.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setActiveColor('erase')}
          aria-pressed={activeColor === 'erase'}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-bold transition cursor-pointer',
            activeColor === 'erase' ? 'border-coral bg-coral text-white shadow-xs' : 'border-line-strong bg-white text-ink hover:border-coral/60',
          )}
        >
          <Eraser className="h-3.5 w-3.5" /> Erase
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11.5px] text-ink-soft">
        <div className="flex items-center gap-1">
          <span>Presets:</span>
          {(['bird', 'heart', 'star'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => loadPreset(p)}
              className="rounded-md px-2 py-1 text-[11.5px] font-semibold capitalize text-ink transition hover:bg-ink/6 cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>
        <span className="tabular-nums">
          {modeLabel} · {totalStitches} stitches
        </span>
      </div>
    </div>
  );
}

export function ContextMenuPlayground() {
  const [grid, setGrid] = useState<DemoGrid>(() => presetMotif('heart'));
  const [activeColor, setActiveColor] = useState<string>('teal');
  const [menu, setMenu] = useState<{ x: number; y: number; row: number; col: number } | null>(null);
  const [feedback, setFeedback] = useState('Right-click any square (or tap Open menu) to test live actions.');
  const boxRef = useRef<HTMLDivElement | null>(null);

  const colorMap = useMemo(() => {
    const m = new Map<string, (typeof DEMO_COLORS)[number]>();
    for (const c of DEMO_COLORS) m.set(c.id, c);
    return m;
  }, []);

  const openMenuAt = (row: number, col: number, clientX?: number, clientY?: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    const relX = box && clientX !== undefined ? clientX - box.left : (col + 1) * 32;
    const relY = box && clientY !== undefined ? clientY - box.top : (row + 1) * 32;
    const maxW = box ? box.width - 208 : 220;
    const maxH = box ? box.height - 230 : 120;
    setMenu({
      x: Math.min(Math.max(8, relX), Math.max(8, maxW)),
      y: Math.min(Math.max(8, relY), Math.max(8, maxH)),
      row,
      col,
    });
  };

  const clickedColor = menu ? grid[menu.row]?.[menu.col] : null;
  const activeObj = colorMap.get(activeColor) ?? DEMO_COLORS[0];

  const runAction = (label: string, fn: () => void) => {
    fn();
    setMenu(null);
    setFeedback(label);
  };

  return (
    <div ref={boxRef} className="relative space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-bold text-coral-dark">
          <MousePointerClick className="h-4 w-4 text-coral" />
          Right-click any square
        </span>
        <button
          type="button"
          onClick={() => openMenuAt(3, 3)}
          className="btn btn-primary h-8 px-3 py-0 text-xs shadow-[0_2px_0_#a53f23]"
        >
          Open menu preview
        </button>
      </div>

      {/* Mini canvas */}
      <div className="mx-auto w-fit select-none">
        <div className="relative grid grid-cols-8 overflow-hidden rounded-lg border border-line-strong bg-white">
          {grid.map((rowArr, r) =>
            rowArr.map((cellColor, c) => {
              const color = cellColor ? colorMap.get(cellColor) : null;
              const isTarget = menu?.row === r && menu?.col === c;
              return (
                <button
                  key={`${r}:${c}`}
                  type="button"
                  onClick={() => setMenu(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenuAt(r, c, e.clientX, e.clientY);
                  }}
                  aria-label={`Row ${GRID_SIZE - r}, column ${GRID_SIZE - c}. Right-click for menu.`}
                  className={cn(
                    'relative flex h-8 w-8 items-center justify-center border-r border-b border-line/70 text-[10px] font-bold cursor-context-menu sm:h-9 sm:w-9',
                    c === GRID_SIZE - 1 && 'border-r-0',
                    r === GRID_SIZE - 1 && 'border-b-0',
                    isTarget && 'ring-2 ring-inset ring-teal',
                  )}
                  style={{
                    backgroundColor: color ? color.hex : undefined,
                    color: color ? contrastText(color.hex) : undefined,
                  }}
                >
                  {color && <span className="opacity-75">{color.symbol}</span>}
                </button>
              );
            }),
          )}
        </div>
      </div>

      {/* Floating simulated StitchGrid context menu */}
      {menu && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setMenu(null)} />
          <div
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            className="animate-pop absolute z-30 w-[204px] rounded-2xl border border-line bg-cream p-1.5 shadow-pop"
          >
            <div className="mb-1 flex items-center justify-between border-b border-line/80 px-2 pt-0.5 pb-1.5 text-[11px]">
              <span className="font-semibold text-ink tabular-nums">
                R{GRID_SIZE - menu.row} · C{GRID_SIZE - menu.col}
              </span>
              <span className="text-ink-soft">
                {clickedColor ? colorMap.get(clickedColor)?.name : 'Empty'}
              </span>
            </div>
            <div className="space-y-0.5 text-[12px] font-medium">
              {clickedColor && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    runAction(`Picked ${colorMap.get(clickedColor)?.name} as active color.`, () =>
                      setActiveColor(clickedColor),
                    )
                  }
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition hover:bg-paper cursor-pointer"
                >
                  <Pipette className="h-3.5 w-3.5 text-ink-soft" />
                  <span className="flex-1">Pick {colorMap.get(clickedColor)?.name}</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  runAction(`Filled connected area with ${activeObj.name}.`, () => {
                    const target = grid[menu.row]![menu.col]!;
                    if (target === activeColor) return;
                    const next = cloneGrid(grid);
                    const queue: Array<[number, number]> = [[menu.row, menu.col]];
                    const seen = new Set<string>();
                    while (queue.length > 0) {
                      const [cr, cc] = queue.pop()!;
                      const key = `${cr}:${cc}`;
                      if (seen.has(key) || cr < 0 || cc < 0 || cr >= GRID_SIZE || cc >= GRID_SIZE) continue;
                      if (next[cr]![cc] !== target) continue;
                      seen.add(key);
                      next[cr]![cc] = activeColor;
                      queue.push([cr + 1, cc], [cr - 1, cc], [cr, cc + 1], [cr, cc - 1]);
                    }
                    setGrid(next);
                  })
                }
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition hover:bg-paper cursor-pointer"
              >
                <PaintBucket className="h-3.5 w-3.5 text-ink-soft" />
                <span className="flex-1">Fill with {activeObj.name}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  runAction('Mirrored motif horizontally.', () =>
                    setGrid((prev) => prev.map((r) => [...r].reverse())),
                  )
                }
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition hover:bg-paper cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FlipHorizontal2 className="h-3.5 w-3.5 text-ink-soft" /> Mirror H
                </span>
                <span className="text-[10.5px] text-ink-soft">H</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  runAction('Sent motif to a new layer (simulated).', () => {})
                }
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition hover:bg-paper cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 text-teal-dark" />
                <span className="flex-1">Move to new layer</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  runAction('Copied selection to new layer (simulated).', () => {})
                }
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition hover:bg-paper cursor-pointer"
              >
                <SquareStack className="h-3.5 w-3.5 text-teal-dark" />
                <span className="flex-1">Copy to new layer</span>
              </button>
              <div className="my-1 h-px bg-line" />
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  runAction('Cleared clicked stitch.', () =>
                    setGrid((prev) => {
                      const next = cloneGrid(prev);
                      next[menu.row]![menu.col] = null;
                      return next;
                    }),
                  )
                }
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-coral-dark transition hover:bg-coral-soft cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Trash2 className="h-3.5 w-3.5" /> Clear stitch
                </span>
                <span className="text-[10.5px]">⌫</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  runAction('Pasted clipboard motif (demo).', () => setGrid(presetMotif('heart')))
                }
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition hover:bg-paper cursor-pointer"
              >
                <ClipboardPlus className="h-3.5 w-3.5 text-ink-soft" /> Reset motif
              </button>
            </div>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11.5px] text-ink-soft">
        <span className="min-w-0 truncate">{feedback}</span>
        <span className="shrink-0 font-semibold text-ink">
          Active: {activeObj.name}
        </span>
      </div>
    </div>
  );
}

interface DemoSwatch {
  id: string;
  name: string;
  hex: string;
  count: number;
  hiddenOnly?: boolean;
}

const INITIAL_PALETTE: DemoSwatch[] = [
  { id: 'teal-main', name: 'Deep Teal', hex: '#22736c', count: 48 },
  { id: 'teal-alt', name: 'Teal Shade', hex: '#277a72', count: 6 },
  { id: 'coral-main', name: 'Coral', hex: '#e0603c', count: 31 },
  { id: 'coral-alt', name: 'Brick Warm', hex: '#d85535', count: 5 },
  { id: 'butter', name: 'Butter', hex: '#f5c95b', count: 14 },
  { id: 'ghost', name: 'Unused Mist', hex: '#a5b5b2', count: 0 },
];

export function PaletteCleanupPlayground() {
  const [swatches, setSwatches] = useState<DemoSwatch[]>(INITIAL_PALETTE);
  const [selectedId, setSelectedId] = useState('coral-main');
  const [threshold, setThreshold] = useState(22);
  const [status, setStatus] = useState('Edit a swatch, swap two colors, or merge near-duplicates.');
  const [past, setPast] = useState<DemoSwatch[][]>([]);

  const pushHistory = () => setPast((p) => [...p.slice(-10), swatches.map((s) => ({ ...s }))]);

  const groups = useMemo(() => {
    const order = [...swatches].filter((s) => s.count > 0).sort((a, b) => b.count - a.count);
    const claimed = new Set<string>();
    const out: Array<{ keep: DemoSwatch; remove: DemoSwatch[]; total: number }> = [];
    for (const anchor of order) {
      if (claimed.has(anchor.id)) continue;
      claimed.add(anchor.id);
      const members: DemoSwatch[] = [];
      for (const candidate of order) {
        if (claimed.has(candidate.id)) continue;
        if (colorDistance(anchor.hex, candidate.hex) <= threshold) {
          claimed.add(candidate.id);
          members.push(candidate);
        }
      }
      if (members.length > 0) {
        out.push({
          keep: anchor,
          remove: members,
          total: anchor.count + members.reduce((s, m) => s + m.count, 0),
        });
      }
    }
    return out;
  }, [swatches, threshold]);

  const mergeIds = useMemo(() => {
    const s = new Set<string>();
    for (const g of groups) for (const r of g.remove) s.add(r.id);
    return s;
  }, [groups]);

  const unusedCount = swatches.filter((s) => s.count === 0).length;
  const activeSwatch = swatches.find((s) => s.id === selectedId) ?? swatches[0]!;

  const handleMerge = () => {
    if (mergeIds.size === 0) return;
    pushHistory();
    const removed = mergeIds.size;
    setSwatches((prev) =>
      prev
        .filter((s) => !mergeIds.has(s.id))
        .map((s) => {
          const g = groups.find((x) => x.keep.id === s.id);
          return g ? { ...s, count: g.total } : s;
        }),
    );
    setStatus(`Merged ${removed} near-duplicate ${removed === 1 ? 'shade' : 'shades'} across all layers.`);
  };

  const handleRemoveUnused = () => {
    if (unusedCount === 0) return;
    pushHistory();
    setSwatches((prev) => prev.filter((s) => s.count > 0));
    setStatus(`Removed ${unusedCount} unused ${unusedCount === 1 ? 'color' : 'colors'}.`);
  };

  const handleSwapWithTeal = () => {
    const partner = swatches.find((s) => s.id !== activeSwatch.id && s.count > 0);
    if (!partner) return;
    pushHistory();
    setSwatches((prev) =>
      prev.map((s) => {
        if (s.id === activeSwatch.id) return { ...s, hex: partner.hex };
        if (s.id === partner.id) return { ...s, hex: activeSwatch.hex };
        return s;
      }),
    );
    setStatus(`Swapped ${activeSwatch.name} and ${partner.name} across all layers.`);
  };

  const handleUndo = () => {
    setPast((p) => {
      if (p.length === 0) return p;
      setSwatches(p[p.length - 1]!);
      setStatus('Undid last palette action.');
      return p.slice(0, -1);
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {swatches.map((sw) => {
          const selected = sw.id === activeSwatch.id;
          const willMerge = mergeIds.has(sw.id);
          return (
            <button
              key={sw.id}
              type="button"
              onClick={() => setSelectedId(sw.id)}
              className={cn(
                'flex flex-col items-start rounded-xl border p-2 text-left transition cursor-pointer',
                selected
                  ? 'border-ink bg-ink text-cream shadow-xs'
                  : willMerge
                    ? 'border-dashed border-coral bg-coral-soft/65 text-ink'
                    : sw.count === 0
                      ? 'border-dashed border-line-strong bg-paper/70 text-ink opacity-85'
                      : 'border-line-strong/80 bg-white text-ink hover:border-ink/45',
              )}
            >
              <span className="h-7 w-full rounded-md border border-black/15" style={{ backgroundColor: sw.hex }} />
              <span className={cn('mt-1.5 w-full truncate text-[11px] font-bold', selected ? 'text-cream' : 'text-ink')}>{sw.name}</span>
              <span className={cn('text-[10px] font-medium tabular-nums', selected ? 'text-butter' : willMerge ? 'text-coral-dark' : 'text-ink-soft')}>
                {sw.count === 0 ? 'unused' : `${sw.count} st`}
                {willMerge ? ' · merge' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {/* Inline edit bar for selected swatch */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-paper/60 p-2.5">
        <input
          type="color"
          value={activeSwatch.hex}
          onChange={(e) => {
            const hex = e.target.value;
            setSwatches((prev) => prev.map((s) => (s.id === activeSwatch.id ? { ...s, hex } : s)));
          }}
          aria-label={`Pick color for ${activeSwatch.name}`}
          className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-line bg-white p-0.5"
        />
        <input
          value={activeSwatch.name}
          onChange={(e) => {
            const name = e.target.value;
            setSwatches((prev) => prev.map((s) => (s.id === activeSwatch.id ? { ...s, name } : s)));
          }}
          aria-label="Swatch name"
          className="input h-8 min-w-[110px] flex-1 rounded-lg px-2.5 py-0 text-xs"
        />
        <button
          type="button"
          onClick={handleSwapWithTeal}
          className="btn btn-outline h-8 px-2.5 py-0 text-[11.5px]"
          title="Swap with another color"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" /> Swap
        </button>
      </div>

      {/* Similarity slider */}
      <div>
        <div className="mb-1 flex items-center justify-between text-[11.5px] font-medium text-ink-soft">
          <span>Near-duplicate threshold</span>
          <span className="font-semibold text-ink tabular-nums">{threshold}</span>
        </div>
        <input
          type="range"
          min={5}
          max={60}
          step={1}
          value={threshold}
          onChange={(e) => setThreshold(Number(e.target.value))}
          aria-label="Demo similarity threshold"
          className="h-1.5 w-full cursor-pointer accent-[#22736c]"
        />
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={mergeIds.size === 0}
          onClick={handleMerge}
          className="btn btn-dark h-8 px-3 py-0 text-xs shadow-[0_2px_0_#0a1517]"
        >
          <Merge className="h-3.5 w-3.5" /> Merge {mergeIds.size > 0 ? mergeIds.size : ''}
        </button>
        <button
          type="button"
          disabled={unusedCount === 0}
          onClick={handleRemoveUnused}
          className="btn btn-outline h-8 px-3 py-0 text-xs"
        >
          <Trash2 className="h-3.5 w-3.5 text-coral-dark" /> Remove unused{unusedCount > 0 ? ` (${unusedCount})` : ''}
        </button>
        <button
          type="button"
          disabled={past.length === 0}
          onClick={handleUndo}
          className="btn btn-ghost h-8 px-2.5 py-0 text-xs ml-auto"
        >
          <Undo2 className="h-3.5 w-3.5" /> Undo
        </button>
      </div>

      <div className="border-t border-line pt-2.5 text-[11.5px] text-ink-soft">{status}</div>
    </div>
  );
}

interface DemoLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  color: string;
  cells: Array<[number, number]>;
}

const INITIAL_LAYERS: DemoLayer[] = [
  {
    id: 'base',
    name: 'Background',
    visible: true,
    locked: false,
    color: '#dcefe9',
    cells: [
      [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6],
      [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6],
      [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6],
      [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [4, 6],
    ],
  },
  {
    id: 'motif',
    name: 'Center motif',
    visible: true,
    locked: false,
    color: '#e0603c',
    cells: [
      [2, 2], [2, 3], [2, 4], [2, 5],
      [3, 2], [3, 5],
      [4, 3], [4, 4],
    ],
  },
  {
    id: 'trim',
    name: 'Top accents',
    visible: true,
    locked: false,
    color: '#1d2b2f',
    cells: [
      [0, 3], [0, 4], [1, 2], [1, 5],
    ],
  },
];

export function LayersStackPlayground() {
  const [layers, setLayers] = useState<DemoLayer[]>(INITIAL_LAYERS);
  const [past, setPast] = useState<DemoLayer[][]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('Double-click a layer name to rename, reorder ▲/▼, merge down, or flatten.');

  const pushPast = () => setPast((p) => [...p.slice(-10), layers.map((l) => ({ ...l, cells: [...l.cells] }))]);

  const flat = useMemo(() => {
    const map = new Map<string, string>();
    for (const layer of layers) {
      if (!layer.visible) continue;
      for (const [r, c] of layer.cells) map.set(`${r}:${c}`, layer.color);
    }
    return map;
  }, [layers]);

  const moveLayer = (index: number, delta: number) => {
    const to = index + delta;
    if (to < 0 || to >= layers.length) return;
    pushPast();
    setLayers((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(to, 0, moved!);
      return next;
    });
    setNote(`Reordered "${layers[index]!.name}".`);
  };

  const mergeDown = (index: number) => {
    if (index <= 0) return;
    const upper = layers[index]!;
    const below = layers[index - 1]!;
    if (below.locked) {
      setNote(`Blocked: unlock "${below.name}" before merging down.`);
      return;
    }
    if (!below.visible) {
      setNote(`Blocked: show "${below.name}" before merging down.`);
      return;
    }
    pushPast();
    const combined = new Map<string, [number, number]>();
    for (const p of below.cells) combined.set(`${p[0]}:${p[1]}`, p);
    if (upper.visible) for (const p of upper.cells) combined.set(`${p[0]}:${p[1]}`, p);
    setLayers((prev) => {
      const next = prev.filter((_, i) => i !== index);
      next[index - 1] = { ...below, cells: Array.from(combined.values()) };
      return next;
    });
    setNote(`Merged "${upper.name}" into "${below.name}".`);
  };

  const flattenAll = () => {
    if (layers.length <= 1) return;
    pushPast();
    const hidden = layers.filter((l) => !l.visible).length;
    const allCells: Array<[number, number]> = Array.from(flat.keys()).map((k) => {
      const [r, c] = k.split(':').map(Number);
      return [r!, c!];
    });
    setLayers([{ id: `base-${Date.now()}`, name: 'Base', visible: true, locked: false, color: '#22736c', cells: allCells }]);
    setNote(hidden > 0 ? `Flattened visible layers (${hidden} hidden dropped).` : 'Flattened all layers into Base.');
  };

  const hiddenCount = layers.filter((l) => !l.visible).length;
  const display = [...layers].reverse();

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
        {/* Live composite preview */}
        <div className="mx-auto grid w-fit grid-cols-8 overflow-hidden rounded-lg border border-line-strong bg-white">
          {Array.from({ length: 6 }, (_, r) =>
            Array.from({ length: 8 }, (_, c) => {
              const hex = flat.get(`${r}:${c}`);
              return (
                <div
                  key={`${r}:${c}`}
                  className={cn(
                    'h-6 w-6 border-r border-b border-line/60 transition-colors',
                    c === 7 && 'border-r-0',
                    r === 5 && 'border-b-0',
                  )}
                  style={{ backgroundColor: hex }}
                />
              );
            }),
          )}
        </div>

        {/* Interactive layer rows */}
        <div className="space-y-1.5">
          {display.map((layer) => {
            const actualIndex = layers.findIndex((l) => l.id === layer.id);
            const isTop = actualIndex === layers.length - 1;
            const isBottom = actualIndex === 0;
            const isEditing = editingId === layer.id;
            return (
              <div
                key={layer.id}
                className="flex items-center gap-1 rounded-xl border border-line-strong/80 bg-[#f6f3fb] px-2 py-1.5 text-xs shadow-[0_1px_0_rgba(73,55,130,0.06)]"
              >
                {layers.length > 1 && (
                  <div className="flex flex-col">
                    <button
                      type="button"
                      disabled={isTop}
                      onClick={() => moveLayer(actualIndex, 1)}
                      aria-label={`Move ${layer.name} up`}
                      className="flex h-3.5 w-4 items-center justify-center text-ink-soft hover:text-ink disabled:opacity-20 cursor-pointer"
                    >
                      <ChevronUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isBottom}
                      onClick={() => moveLayer(actualIndex, -1)}
                      aria-label={`Move ${layer.name} down`}
                      className="flex h-3.5 w-4 items-center justify-center text-ink-soft hover:text-ink disabled:opacity-20 cursor-pointer"
                    >
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setLayers((prev) =>
                      prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)),
                    )
                  }
                  aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                  className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                >
                  {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-45" />}
                </button>

                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px] border border-ink/20" style={{ backgroundColor: layer.color }} />

                {isEditing ? (
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                      const clean = draft.trim();
                      if (clean) setLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, name: clean } : l)));
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const clean = draft.trim();
                        if (clean) setLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, name: clean } : l)));
                        setEditingId(null);
                      } else if (e.key === 'Escape') {
                        setEditingId(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded border border-teal/50 bg-white px-1.5 py-0.5 text-xs outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onDoubleClick={() => {
                      setEditingId(layer.id);
                      setDraft(layer.name);
                    }}
                    className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left cursor-pointer"
                  >
                    <span className="truncate font-semibold text-ink">{layer.name}</span>
                    <span className="shrink-0 text-[10px] text-ink-soft tabular-nums">{layer.cells.length}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingId(layer.id);
                    setDraft(layer.name);
                  }}
                  aria-label={`Rename ${layer.name}`}
                  className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                {!isBottom && (
                  <button
                    type="button"
                    onClick={() => mergeDown(actualIndex)}
                    title={`Merge ${layer.name} down`}
                    aria-label={`Merge ${layer.name} down`}
                    className="p-0.5 text-ink-soft hover:text-teal-dark cursor-pointer"
                  >
                    <ArrowDownToLine className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setLayers((prev) =>
                      prev.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l)),
                    )
                  }
                  aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                  className="p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                >
                  {layer.locked ? <Lock className="h-3 w-3 text-coral" /> : <Unlock className="h-3 w-3 opacity-50" />}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom actions */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            pushPast();
            const n = layers.length + 1;
            setLayers((prev) => [
              ...prev,
              { id: `layer-${Date.now()}`, name: `Layer ${n}`, visible: true, locked: false, color: '#f5c95b', cells: [[5, 3], [5, 4]] },
            ]);
            setNote(`Added Layer ${n}.`);
          }}
          className="btn btn-outline h-8 px-2.5 py-0 text-xs"
        >
          <Plus className="h-3.5 w-3.5" /> Add layer
        </button>
        {layers.length > 1 && (
          <button
            type="button"
            onClick={flattenAll}
            className="btn btn-dark h-8 px-2.5 py-0 text-xs shadow-[0_2px_0_#0a1517]"
          >
            <Layers2 className="h-3.5 w-3.5" />
            {hiddenCount > 0 ? `Flatten visible (${hiddenCount} hidden)` : 'Flatten all'}
          </button>
        )}
        <button
          type="button"
          disabled={past.length === 0}
          onClick={() => {
            setPast((p) => {
              if (p.length === 0) return p;
              setLayers(p[p.length - 1]!);
              setNote('Undid last layer change.');
              return p.slice(0, -1);
            });
          }}
          className="btn btn-ghost ml-auto h-8 px-2.5 py-0 text-xs"
        >
          <Undo2 className="h-3.5 w-3.5" /> Undo
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5 text-[11.5px] text-ink-soft">
        <span className="truncate">{note}</span>
        {layers.length === 1 && (
          <button
            type="button"
            onClick={() => {
              pushPast();
              setLayers(INITIAL_LAYERS);
              setNote('Restored 3-layer sample.');
            }}
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-teal-dark hover:underline cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        )}
      </div>
    </div>
  );
}
