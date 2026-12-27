import * as gifencNs from 'gifenc';
import type { RawBitmap } from './resample';

const gifenc = typeof gifencNs.GIFEncoder === 'function'
  ? gifencNs
  : (gifencNs as unknown as { default: typeof gifencNs }).default;

export interface AnimatedGifFrame {
  bitmap: RawBitmap;
  delayMs: number;
}

/** Encodes a sequence of frames into a looping animated GIF using gifenc. */
export function encodeAnimatedGif(frames: AnimatedGifFrame[], maxColors = 192, repeat = 0): Uint8Array {
  if (frames.length === 0) throw new Error('At least one frame is required to encode an animated GIF');
  const gif = gifenc.GIFEncoder();
  for (const frame of frames) {
    const palette = gifenc.quantize(frame.bitmap.data, Math.max(8, Math.min(256, maxColors)));
    const index = gifenc.applyPalette(frame.bitmap.data, palette);
    gif.writeFrame(index, frame.bitmap.width, frame.bitmap.height, {
      palette,
      delay: Math.max(20, Math.round(frame.delayMs)),
      repeat,
    });
  }
  gif.finish();
  return gif.bytes();
}

export interface SpriteAtlasFrame {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetResult {
  canvas: HTMLCanvasElement;
  atlas: {
    meta: { app: string; frameWidth: number; frameHeight: number; columns: number; rows: number; count: number };
    frames: SpriteAtlasFrame[];
  };
}

export function buildSpriteSheet(
  frames: Array<{ name: string; canvas: HTMLCanvasElement }>,
  columns: number,
  frameWidth: number,
  frameHeight: number,
  padding = 0
): SpriteSheetResult {
  const cols = Math.max(1, Math.min(frames.length || 1, columns));
  const rows = Math.max(1, Math.ceil(frames.length / cols));
  const out = document.createElement('canvas');
  out.width = cols * frameWidth + Math.max(0, cols - 1) * padding;
  out.height = rows * frameHeight + Math.max(0, rows - 1) * padding;
  const ctx = out.getContext('2d')!;

  const atlasFrames: SpriteAtlasFrame[] = [];
  frames.forEach((f, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = col * (frameWidth + padding);
    const y = row * (frameHeight + padding);
    ctx.drawImage(f.canvas, 0, 0, f.canvas.width, f.canvas.height, x, y, frameWidth, frameHeight);
    atlasFrames.push({ name: f.name, x, y, w: frameWidth, h: frameHeight });
  });

  return {
    canvas: out,
    atlas: {
      meta: {
        app: 'PigTure Perfect',
        frameWidth,
        frameHeight,
        columns: cols,
        rows,
        count: frames.length,
      },
      frames: atlasFrames,
    },
  };
}

export function splitSpriteSheet(
  sheet: HTMLCanvasElement,
  columns: number,
  rows: number
): HTMLCanvasElement[] {
  const cols = Math.max(1, Math.round(columns));
  const rws = Math.max(1, Math.round(rows));
  const fw = Math.floor(sheet.width / cols);
  const fh = Math.floor(sheet.height / rws);
  const frames: HTMLCanvasElement[] = [];

  for (let r = 0; r < rws; r++) {
    for (let c = 0; c < cols; c++) {
      const fc = document.createElement('canvas');
      fc.width = fw;
      fc.height = fh;
      const ctx = fc.getContext('2d')!;
      ctx.drawImage(sheet, c * fw, r * fh, fw, fh, 0, 0, fw, fh);
      frames.push(fc);
    }
  }
  return frames;
}
