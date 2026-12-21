import qrcode from 'qrcode-generator';
import { createChartDoc, type CreateChartInput } from './chart.ts';
import { ChartError, LIMITS, type ChartDoc, type CraftId } from './types.ts';

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';
export type QrContentType = 'text' | 'url' | 'email' | 'phone';

export interface QrMatrix {
  /** Number of modules per side (excluding quiet zone). */
  size: number;
  /** QR version 1–40 derived from module count. */
  version: number;
  errorCorrection: QrErrorCorrection;
  /** Row-major boolean matrix; true = dark module. */
  modules: boolean[][];
}

export interface QrChartOptions {
  title?: string;
  /** Raw value entered by the user: text, URL, email address or phone number. */
  text: string;
  contentType?: QrContentType;
  errorCorrection?: QrErrorCorrection;
  /** Number of stitches per QR module (1–12, default 1). */
  moduleSize?: number;
  /** Quiet-zone width in modules (0–16, default 4). */
  quietZone?: number;
  craft?: CraftId;
  /** Leave light modules as empty cells (-1) instead of white stitches. */
  leaveLightEmpty?: boolean;
  darkHex?: string;
  lightHex?: string;
  note?: string;
}

/** Format user content for the QR encoder (adds mailto:/tel:/https:// prefixes). */
export function qrContentFor(text: string, contentType: QrContentType = 'text'): string {
  const raw = String(text ?? '').trim();
  if (!raw) throw new ChartError('QR content cannot be empty.');
  if (contentType === 'url') {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || raw.startsWith('mailto:') || raw.startsWith('tel:')) return raw;
    return `https://${raw}`;
  }
  if (contentType === 'email') {
    if (raw.startsWith('mailto:')) return raw;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) throw new ChartError('Enter a valid email address, e.g. hello@example.com.');
    return `mailto:${raw}`;
  }
  if (contentType === 'phone') {
    if (raw.startsWith('tel:')) return raw;
    const number = raw.replace(/[^\d+]/g, '');
    if (number.length < 3) throw new ChartError('Enter a valid phone number with at least 3 digits.');
    return `tel:${number}`;
  }
  return raw;
}

/** Encode text/content into a QR module matrix. */
export function generateQrMatrix(text: string, opts: { contentType?: QrContentType; errorCorrection?: QrErrorCorrection } = {}): QrMatrix {
  const content = qrContentFor(text, opts.contentType ?? 'text');
  const errorCorrection = opts.errorCorrection ?? 'M';
  if (!['L', 'M', 'Q', 'H'].includes(errorCorrection)) {
    throw new ChartError('errorCorrection must be "L", "M", "Q" or "H".');
  }
  if (content.length > 2500) {
    throw new ChartError('QR content is too long (max about 2,500 characters). Shorten the text or use a shorter URL.');
  }
  let qr: ReturnType<typeof qrcode>;
  try {
    qr = qrcode(0, errorCorrection);
    qr.addData(content);
    qr.make();
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ChartError(`Could not encode this QR content (${detail}). Shorten the text or lower the error correction level.`);
  }
  const size = qr.getModuleCount();
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) row.push(qr.isDark(r, c));
    modules.push(row);
  }
  const version = Math.round((size - 17) / 4);
  return { size, version, errorCorrection, modules };
}

export interface QrChartResult {
  doc: ChartDoc;
  matrix: QrMatrix;
  content: string;
  width: number;
  height: number;
}

/** Build a ChartDoc whose cells render a scannable QR code (with quiet zone). */
export function createQrChartDoc(opts: QrChartOptions): QrChartResult {
  const contentType = opts.contentType ?? 'text';
  const content = qrContentFor(opts.text, contentType);
  const matrix = generateQrMatrix(opts.text, { contentType, errorCorrection: opts.errorCorrection ?? 'M' });
  const moduleSize = Math.max(1, Math.min(12, Math.floor(opts.moduleSize ?? 1)));
  const quietZone = Math.max(0, Math.min(16, Math.floor(opts.quietZone ?? 4)));
  const sideModules = matrix.size + quietZone * 2;
  const sideCells = sideModules * moduleSize;
  if (sideCells > LIMITS.maxSide) {
    throw new ChartError(
      `This QR chart would be ${sideCells} × ${sideCells} cells, above the ${LIMITS.maxSide} × ${LIMITS.maxSide} chart limit. ` +
        'Use a shorter value, a smaller error-correction level (L), fewer stitches per module, or a smaller quiet zone.',
    );
  }
  const craft = opts.craft ?? 'pixel';
  const leaveLightEmpty = opts.leaveLightEmpty === true;
  const palette = [
    { id: 'qr-light', name: 'QR Light', hex: opts.lightHex ?? '#ffffff', symbol: '.' },
    { id: 'qr-dark', name: 'QR Dark', hex: opts.darkHex ?? '#111111', symbol: '#' },
  ];
  const cells: number[][] = [];
  for (let r = 0; r < sideCells; r++) {
    const row: number[] = [];
    const mr = Math.floor(r / moduleSize) - quietZone;
    for (let c = 0; c < sideCells; c++) {
      const mc = Math.floor(c / moduleSize) - quietZone;
      const dark = mr >= 0 && mc >= 0 && mr < matrix.size && mc < matrix.size ? matrix.modules[mr]![mc]! : false;
      row.push(dark ? 1 : leaveLightEmpty ? -1 : 0);
    }
    cells.push(row);
  }
  const input: CreateChartInput = {
    title: opts.title?.trim() || `QR · ${truncate(content, 44)}`,
    craft,
    width: sideCells,
    height: sideCells,
    palette,
    cells,
  };
  const doc = createChartDoc(input);
  return { doc, matrix, content, width: sideCells, height: sideCells };
}

/** One-shot chart input for POST /api/charts (when the caller already has QR chart cells). */
export function qrChartCreateInput(opts: QrChartOptions): CreateChartInput {
  const result = createQrChartDoc(opts);
  return {
    title: result.doc.title,
    craft: result.doc.craft,
    width: result.doc.width,
    height: result.doc.height,
    palette: result.doc.palette.map((c) => ({ ...c })),
    cells: result.doc.cells,
  };
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
