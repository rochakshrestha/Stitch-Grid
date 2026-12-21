import type { CraftId } from '@stitchgrid/core';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const CRAFT_META: Record<CraftId, { short: string; chipClass: string; dotClass: string }> = {
  pixel: { short: 'Pixel art', chipClass: 'bg-coral-soft text-coral-dark', dotClass: 'bg-coral' },
  'cross-stitch': { short: 'Cross stitch', chipClass: 'bg-teal-soft text-teal-dark', dotClass: 'bg-teal' },
  'fuse-beads': { short: 'Fuse beads', chipClass: 'bg-butter-soft text-[#8a6410]', dotClass: 'bg-butter' },
  'diamond-painting': { short: 'Diamond painting', chipClass: 'bg-[#ece7f8] text-[#5b478f]', dotClass: 'bg-lilac' },
  knitting: { short: 'Knitting', chipClass: 'bg-[#fde8df] text-[#a13f24]', dotClass: 'bg-coral' },
  crochet: { short: 'Crochet', chipClass: 'bg-[#e7f0e6] text-[#2f6b3d]', dotClass: 'bg-teal' },
};

export function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#111827';
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.62 ? '#111827' : '#ffffff';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

/** Mirrors core linePoints (1-based, inclusive). */
export function linePoints(row1: number, col1: number, row2: number, col2: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let r = row1;
  let c = col1;
  const dr = Math.abs(row2 - row1);
  const dc = Math.abs(col2 - col1);
  const sr = row1 < row2 ? 1 : -1;
  const sc = col1 < col2 ? 1 : -1;
  let err = dc - dr;
  for (;;) {
    pts.push([r, c]);
    if (r === row2 && c === col2) break;
    const e2 = 2 * err;
    if (e2 > -dr) {
      err -= dr;
      c += sc;
    }
    if (e2 < dc) {
      err += dc;
      r += sr;
    }
  }
  return pts;
}
