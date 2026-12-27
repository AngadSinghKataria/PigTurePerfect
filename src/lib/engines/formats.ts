import UTIF from 'utif';
import { writePsd, readPsd, initializeCanvas } from 'ag-psd';
import * as gifencNs from 'gifenc';
const gifenc = typeof gifencNs.GIFEncoder === 'function'
  ? gifencNs
  : (gifencNs as unknown as { default: typeof gifencNs }).default;
import { jsPDF } from 'jspdf';
import type { RawBitmap } from './resample';
import { resampleBitmap } from './resample';
import { encodeQuantizedPng } from './compression';

export type SupportedExportFormat =
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'bmp'
  | 'ico'
  | 'gif'
  | 'tiff'
  | 'pdf'
  | 'psd'
  | 'svg';

/** Encodes RGBA bitmap to a valid uncompressed 32-bit BGRA Windows BMP file. */
export function encodeBmp(bitmap: RawBitmap): Uint8Array {
  const { width: w, height: h, data } = bitmap;
  const pixelDataSize = w * h * 4;
  const fileSize = 54 + pixelDataSize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, w, true);
  view.setInt32(22, -h, true); // top-down DIB
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelDataSize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  let p = 54;
  for (let i = 0; i < data.length; i += 4) {
    out[p++] = data[i + 2]; // B
    out[p++] = data[i + 1]; // G
    out[p++] = data[i];     // R
    out[p++] = data[i + 3]; // A
  }
  return out;
}

/** Encodes a multi-size PNG-in-ICO container (16, 32, 48, 64px by default). */
export function encodeIco(bitmap: RawBitmap, sizes = [16, 32, 48, 64]): Uint8Array {
  const entries = sizes.map((sz) => {
    const resized = resampleBitmap(bitmap, sz, sz, 'lanczos3');
    const png = encodeQuantizedPng(resized, 0).bytes;
    return { size: sz, png };
  });

  const headerSize = 6 + entries.length * 16;
  const totalSize = headerSize + entries.reduce((sum, e) => sum + e.png.byteLength, 0);
  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type 1 = ICO
  view.setUint16(4, entries.length, true);

  let offset = headerSize;
  entries.forEach((entry, idx) => {
    const dir = 6 + idx * 16;
    view.setUint8(dir, entry.size >= 256 ? 0 : entry.size);
    view.setUint8(dir + 1, entry.size >= 256 ? 0 : entry.size);
    view.setUint8(dir + 2, 0);
    view.setUint8(dir + 3, 0);
    view.setUint16(dir + 4, 1, true);
    view.setUint16(dir + 6, 32, true);
    view.setUint32(dir + 8, entry.png.byteLength, true);
    view.setUint32(dir + 12, offset, true);
    out.set(entry.png, offset);
    offset += entry.png.byteLength;
  });

  return out;
}

/** Encodes RGBA bitmap to a standard TIFF using UTIF. */
export function encodeTiff(bitmap: RawBitmap): Uint8Array {
  const tight = new Uint8Array(bitmap.data.byteLength);
  tight.set(bitmap.data);
  const ab = UTIF.encodeImage(tight, bitmap.width, bitmap.height);
  return new Uint8Array(ab);
}

/** Decodes a TIFF ArrayBuffer into a RawBitmap. */
export function decodeTiff(buffer: ArrayBuffer): RawBitmap {
  const ifds = UTIF.decode(buffer);
  if (!ifds.length) throw new Error('Invalid TIFF: no IFDs found');
  UTIF.decodeImage(buffer, ifds[0]);
  const rgba = UTIF.toRGBA8(ifds[0]);
  return {
    width: ifds[0].width,
    height: ifds[0].height,
    data: new Uint8ClampedArray(rgba),
  };
}

/** Encodes a single-frame GIF using gifenc. */
export function encodeSingleGif(bitmap: RawBitmap, maxColors = 256): Uint8Array {
  const gif = gifenc.GIFEncoder();
  const palette = gifenc.quantize(bitmap.data, Math.max(2, Math.min(256, maxColors)));
  const index = gifenc.applyPalette(bitmap.data, palette);
  gif.writeFrame(index, bitmap.width, bitmap.height, { palette });
  gif.finish();
  return gif.bytes();
}

export interface PsdLayerInput {
  name: string;
  bitmap: RawBitmap;
  left?: number;
  top?: number;
  opacity?: number; // 0..1
  hidden?: boolean;
  blendMode?: string;
}

function toPsdImageData(bmp: RawBitmap) {
  return {
    width: bmp.width,
    height: bmp.height,
    data: bmp.data,
  };
}

/** Encodes a valid single or multi-layer Adobe PSD using ag-psd (works in both Browser and Node). */
export function encodePsd(width: number, height: number, composite: RawBitmap, layers?: PsdLayerInput[]): Uint8Array {
  const children = layers?.map((l) => ({
    name: l.name,
    left: Math.round(l.left ?? 0),
    top: Math.round(l.top ?? 0),
    right: Math.round((l.left ?? 0) + l.bitmap.width),
    bottom: Math.round((l.top ?? 0) + l.bitmap.height),
    opacity: l.opacity ?? 1,
    hidden: Boolean(l.hidden),
    blendMode: (l.blendMode ?? 'normal') as never,
    imageData: toPsdImageData(l.bitmap),
  }));

  const buffer = writePsd({
    width,
    height,
    channels: 4,
    bitsPerChannel: 8,
    imageData: toPsdImageData(composite),
    children,
  });
  return new Uint8Array(buffer);
}

export function decodePsdComposite(buffer: ArrayBuffer): RawBitmap {
  if (typeof document === 'undefined') {
    initializeCanvas((width, height) => ({
      width,
      height,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
      }),
    }) as unknown as HTMLCanvasElement);
  }
  const psd = readPsd(buffer, { useImageData: true, skipLayerImageData: true });
  if (!psd.imageData) {
    throw new Error('PSD file does not contain composite pixel data');
  }
  return {
    width: psd.width,
    height: psd.height,
    data: new Uint8ClampedArray(psd.imageData.data),
  };
}

/** Encodes a bitmap into a crisp PDF page using jsPDF (works in Browser and Node). */
export function encodePdfFromDataUrl(
  dataUrl: string,
  widthPx: number,
  heightPx: number,
  imageType: 'PNG' | 'JPEG' = 'PNG'
): Uint8Array {
  const orientation = widthPx >= heightPx ? 'landscape' : 'portrait';
  const ptW = Math.max(72, (widthPx * 72) / 96);
  const ptH = Math.max(72, (heightPx * 72) / 96);
  const doc = new jsPDF({
    orientation,
    unit: 'pt',
    format: [ptW, ptH],
  });
  doc.addImage(dataUrl, imageType, 0, 0, ptW, ptH);
  return new Uint8Array(doc.output('arraybuffer'));
}

/**
 * Generates either a clean posterized vector SVG (quantized horizontal run-length vector paths)
 * or a crisp embedded PNG-in-SVG container.
 */
export function encodePosterizedSvg(bitmap: RawBitmap, levels = 6, maxGrid = 96): string {
  const scale = Math.min(1, maxGrid / Math.max(bitmap.width, bitmap.height));
  const gw = Math.max(8, Math.round(bitmap.width * scale));
  const gh = Math.max(8, Math.round(bitmap.height * scale));
  const small = resampleBitmap(bitmap, gw, gh, 'bilinear');
  const q = Math.max(2, Math.min(16, Math.round(levels)));
  const step = 255 / (q - 1);

  const cellW = bitmap.width / gw;
  const cellH = bitmap.height / gh;
  const colorRuns = new Map<string, string[]>();

  for (let y = 0; y < gh; y++) {
    let x = 0;
    while (x < gw) {
      const idx = (y * gw + x) * 4;
      const a = small.data[idx + 3];
      if (a < 24) {
        x++;
        continue;
      }
      const r = Math.round(Math.round(small.data[idx] / step) * step);
      const g = Math.round(Math.round(small.data[idx + 1] / step) * step);
      const b = Math.round(Math.round(small.data[idx + 2] / step) * step);
      const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;

      let run = 1;
      while (x + run < gw) {
        const nIdx = (y * gw + x + run) * 4;
        if (small.data[nIdx + 3] < 24) break;
        const nr = Math.round(Math.round(small.data[nIdx] / step) * step);
        const ng = Math.round(Math.round(small.data[nIdx + 1] / step) * step);
        const nb = Math.round(Math.round(small.data[nIdx + 2] / step) * step);
        if (nr !== r || ng !== g || nb !== b) break;
        run++;
      }

      const rx = +(x * cellW).toFixed(2);
      const ry = +(y * cellH).toFixed(2);
      const rw = +(run * cellW + 0.35).toFixed(2);
      const rh = +(cellH + 0.35).toFixed(2);
      const arr = colorRuns.get(hex) ?? [];
      arr.push(`M${rx} ${ry}h${rw}v${rh}h-${rw}z`);
      colorRuns.set(hex, arr);
      x += run;
    }
  }

  const paths: string[] = [];
  for (const [hex, cmds] of colorRuns.entries()) {
    paths.push(`  <path fill="${hex}" d="${cmds.join('')}"/>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bitmap.width} ${bitmap.height}" width="${bitmap.width}" height="${bitmap.height}" shape-rendering="crispEdges">\n${paths.join('\n')}\n</svg>`;
}

export function encodeEmbeddedSvg(pngDataUrl: string, width: number, height: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">\n  <image href="${pngDataUrl}" width="${width}" height="${height}" preserveAspectRatio="none"/>\n</svg>`;
}

export function canvasToBitmap(canvas: HTMLCanvasElement): RawBitmap {
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: img.width, height: img.height, data: img.data };
}

export function bitmapToCanvas(bmp: RawBitmap): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(bmp.data), bmp.width, bmp.height);
  ctx.putImageData(imgData, 0, 0);
  return c;
}
