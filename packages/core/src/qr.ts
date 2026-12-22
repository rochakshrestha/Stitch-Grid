import qrcode from 'qrcode-generator';
import { normalizeHex } from './chart.ts';
import { isCraftId } from './presets.ts';
import { ChartError, LIMITS, type ChartDoc, type CraftId } from './types.ts';

export type QrContentType = 'text' | 'url' | 'email' | 'phone';
export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  version: number;
  size: number;
  errorCorrection: QrErrorCorrection;
  modules: boolean[][];
}

export interface CreateQrChartOptions {
  title?: string;
  text: string;
  contentType?: QrContentType;
  errorCorrection?: QrErrorCorrection;
  moduleSize?: number;
  quietZone?: number;
  craft?: CraftId;
  leaveLightEmpty?: boolean;
  darkHex?: string;
  lightHex?: string;
}

export function formatQrContent(rawText: string, contentType: QrContentType = 'text'): string {
  const text = rawText.trim();
  if (!text) throw new ChartError('QR content cannot be empty.');
  if (contentType === 'url') {
    return /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
  }
  if (contentType === 'email') {
    return /^mailto:/i.test(text) ? text : `mailto:${text}`;
  }
  if (contentType === 'phone') {
    return /^tel:/i.test(text) ? text : `tel:${text}`;
  }
  return text;
}

export function generateQrMatrix(
  rawText: string,
  opts: { contentType?: QrContentType; errorCorrection?: QrErrorCorrection } = {},
): QrMatrix {
  const content = formatQrContent(rawText, opts.contentType ?? 'text');
  const ec: QrErrorCorrection = opts.errorCorrection ?? 'M';
  const qr = qrcode(0, ec);
  qr.addData(content);
  qr.make();
  const size = qr.getModuleCount();
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) row.push(qr.isDark(r, c));
    modules.push(row);
  }
  const version = Math.max(1, Math.round((size - 17) / 4));
  return { version, size, errorCorrection: ec, modules };
}

export function createQrChartDoc(opts: CreateQrChartOptions): {
  doc: ChartDoc;
  content: string;
  width: number;
  height: number;
  matrix: QrMatrix;
} {
  const craft: CraftId = opts.craft && isCraftId(opts.craft) ? opts.craft : 'pixel';
  const moduleSize = Math.max(1, Math.min(12, Math.round(opts.moduleSize ?? 1)));
  const quietZone = Math.max(0, Math.min(16, Math.round(opts.quietZone ?? 4)));
  const darkHex = normalizeHex(opts.darkHex ?? '#111111');
  const lightHex = normalizeHex(opts.lightHex ?? '#ffffff');
  const content = formatQrContent(opts.text, opts.contentType ?? 'text');
  const matrix = generateQrMatrix(opts.text, { contentType: opts.contentType, errorCorrection: opts.errorCorrection });

  const side = (matrix.size + quietZone * 2) * moduleSize;
  if (side > LIMITS.maxSide) {
    throw new ChartError(
      `QR chart is ${side}×${side}, which exceeds the ${LIMITS.maxSide}×${LIMITS.maxSide} limit. Shorten the content, lower error correction, or reduce module size / quiet zone.`,
    );
  }

  const leaveLightEmpty = Boolean(opts.leaveLightEmpty);
  const palette = leaveLightEmpty
    ? [{ id: 'qr-dark', name: 'QR Dark', hex: darkHex, symbol: '■' }]
    : [
        { id: 'qr-light', name: 'QR Light', hex: lightHex, symbol: '·' },
        { id: 'qr-dark', name: 'QR Dark', hex: darkHex, symbol: '■' },
      ];
  const darkIdx = leaveLightEmpty ? 0 : 1;
  const lightIdx = leaveLightEmpty ? -1 : 0;

  const cells: number[][] = Array.from({ length: side }, () => Array<number>(side).fill(lightIdx));
  for (let mr = 0; mr < matrix.size; mr++) {
    for (let mc = 0; mc < matrix.size; mc++) {
      if (!matrix.modules[mr]![mc]) continue;
      const baseR = (mr + quietZone) * moduleSize;
      const baseC = (mc + quietZone) * moduleSize;
      for (let dr = 0; dr < moduleSize; dr++) {
        for (let dc = 0; dc < moduleSize; dc++) {
          cells[baseR + dr]![baseC + dc] = darkIdx;
        }
      }
    }
  }

  const title = (opts.title?.trim() || `QR: ${content.replace(/^https?:\/\//i, '').slice(0, 40)}`).slice(0, 90);
  const doc: ChartDoc = {
    id: 'qr-preview',
    title,
    craft,
    width: side,
    height: side,
    palette,
    cells,
    version: 1,
  };
  return { doc, content, width: side, height: side, matrix };
}
