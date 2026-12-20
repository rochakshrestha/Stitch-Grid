import { cn } from '@/lib/utils';

/** The demo bluebird pattern. */
export const BIRDBIRD_PATTERN = [
  '....................',
  '..........BBBBB.....',
  '.........BBBBBBB....',
  '.........BBBBBBB....',
  '.......BBBBBBWWBB...',
  '.....BBBBBBBBWKBYYY.',
  '....BBBPBBBBBBBBYYYY',
  '....BPPPPBBBBBBBBYY.',
  '.BBBBPPPPBBBBBBB....',
  'BBBBBPPPPBBBYYBB....',
  'BBBBBPPPPBBYYYYB....',
  '.BBBBPPPPBYOOYYB....',
  '..BBBBPPBBYOOOYB....',
  '....BBBBBBYOOOYB....',
  '.....BBBBBBOOYY.....',
  '...GG.BPBBBBPY......',
  '...GG.PPPBBPPP......',
  '.GGGGGGGGGGGGGGGGGGG',
  '.....GGG....GGGG....',
  '.............GG.....',
];

const COLORS: Record<string, string> = {
  B: '#1e88e5',
  P: '#8e24aa',
  Y: '#fdd835',
  O: '#ff950a',
  W: '#ffffff',
  K: '#111111',
  G: '#12de12',
};

export function PixelBirdArt({ className, showGrid = true }: { className?: string; showGrid?: boolean }) {
  const rows = BIRDBIRD_PATTERN;
  const h = rows.length;
  const w = rows[0]!.length;
  const rects: React.ReactNode[] = [];
  const lines: React.ReactNode[] = [];
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const ch = rows[r]![c]!;
      if (ch === '.') continue;
      rects.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill={COLORS[ch] ?? '#1e88e5'} />);
    }
  }
  if (showGrid) {
    for (let i = 1; i < w; i++) {
      lines.push(<line key={`v${i}`} x1={i} y1={0} x2={i} y2={h} stroke="#1d2b2f" strokeOpacity={i % 5 === 0 ? 0.18 : 0.07} strokeWidth={0.04} />);
    }
    for (let i = 1; i < h; i++) {
      lines.push(<line key={`h${i}`} x1={0} y1={i} x2={w} y2={i} stroke="#1d2b2f" strokeOpacity={i % 5 === 0 ? 0.18 : 0.07} strokeWidth={0.04} />);
    }
  }
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn('block', className)} shapeRendering="crispEdges" role="img" aria-label="Pixel-art bluebird on a branch">
      <rect width={w} height={h} fill="#fbfaf7" />
      {rects}
      {lines}
    </svg>
  );
}
