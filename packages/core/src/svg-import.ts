export interface ParsedSvgGrid {
  width: number;
  height: number;
  cells: number[][];
  palette: Array<{ id: string; name: string; hex: string; symbol: string }>;
}

export function isStitchFiddleSvg(svg: string): boolean {
  return /<svg[\s>]/i.test(svg) && /id=["']Grid["']/i.test(svg);
}

export function parseStitchFiddleSvg(_svg: string): ParsedSvgGrid | null {
  return null;
}
