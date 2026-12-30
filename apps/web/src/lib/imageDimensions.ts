export interface ImageDimensions {
  width: number;
  height: number;
}

const MAX_HEADER_BYTES = 512 * 1024;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[start + i] ?? 0);
  return out;
}

/** Best-effort dimension read from common image headers (PNG/GIF/JPEG/WebP). */
export async function readImageDimensions(file: File): Promise<ImageDimensions | null> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, MAX_HEADER_BYTES).arrayBuffer());
  } catch {
    return null;
  }
  if (head.length < 10) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);

  // PNG: signature + IHDR width/height at offsets 16/20.
  if (
    head.length >= 24 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47
  ) {
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // GIF: logical screen descriptor at offsets 6/8 (little-endian).
  if (ascii(head, 0, 4) === 'GIF8') {
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // JPEG: scan for a Start-Of-Frame marker.
  if (head[0] === 0xff && head[1] === 0xd8) {
    let i = 2;
    while (i + 9 < head.length) {
      if (head[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = head[i + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = (head[i + 2]! << 8) | head[i + 3]!;
      if (len < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && i + 9 <= head.length) {
        const height = (head[i + 5]! << 8) | head[i + 6]!;
        const width = (head[i + 7]! << 8) | head[i + 8]!;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      i += 2 + len;
    }
    return null;
  }

  // WebP: RIFF container with VP8X/VP8/VP8L chunk.
  if (head.length >= 30 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') {
    const chunk = ascii(head, 12, 4);
    if (chunk === 'VP8X') {
      const width = 1 + (head[24]! | (head[25]! << 8) | (head[26]! << 16));
      const height = 1 + (head[27]! | (head[28]! << 8) | (head[29]! << 16));
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === 'VP8 ' && head.length >= 30 && head[23] === 0x9d && head[24] === 0x01 && head[25] === 0x2a) {
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === 'VP8L' && head.length >= 25 && head[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }

  return null;
}
