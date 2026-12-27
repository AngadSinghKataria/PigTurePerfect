import type { RawBitmap } from './resample';
import {
  colorDistance,
  runLocalAiBackgroundRemoval,
  smartBorderFallbackMask,
  type AiModelQuality,
  type RunAiOptions,
} from './backgroundRemoval';

export type SelectionCombineMode = 'replace' | 'add' | 'subtract' | 'intersect';

export interface SelectionMask {
  width: number;
  height: number;
  /** 0 = unselected, 255 = fully selected */
  data: Uint8Array;
}

export function createEmptySelection(width: number, height: number): SelectionMask {
  return { width, height, data: new Uint8Array(width * height) };
}

export function createFullSelection(width: number, height: number): SelectionMask {
  return { width, height, data: new Uint8Array(width * height).fill(255) };
}

export function combineSelections(
  current: SelectionMask | null,
  incoming: SelectionMask,
  mode: SelectionCombineMode
): SelectionMask {
  if (!current || mode === 'replace' || current.width !== incoming.width || current.height !== incoming.height) {
    return { width: incoming.width, height: incoming.height, data: new Uint8Array(incoming.data) };
  }
  const out = new Uint8Array(current.data);
  if (mode === 'add') {
    for (let i = 0; i < out.length; i++) {
      if (incoming.data[i] > out[i]) out[i] = incoming.data[i];
    }
  } else if (mode === 'subtract') {
    for (let i = 0; i < out.length; i++) {
      out[i] = Math.max(0, out[i] - incoming.data[i]);
    }
  } else if (mode === 'intersect') {
    for (let i = 0; i < out.length; i++) {
      if (incoming.data[i] < out[i]) out[i] = incoming.data[i];
    }
  }
  return { width: incoming.width, height: incoming.height, data: out };
}

export function invertSelection(sel: SelectionMask): SelectionMask {
  const out = new Uint8Array(sel.data.length);
  for (let i = 0; i < out.length; i++) out[i] = 255 - sel.data[i];
  return { width: sel.width, height: sel.height, data: out };
}

export function featherSelection(sel: SelectionMask, radius: number): SelectionMask {
  const r = Math.max(0, Math.min(24, Math.round(radius)));
  if (r === 0) return sel;
  const { width: w, height: h, data } = sel;
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < w) { sum += data[y * w + nx]; cnt++; }
      }
      tmp[y * w + x] = Math.round(sum / cnt);
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let dy = -r; dy <= r; dy++) {
        const ny = y + dy;
        if (ny >= 0 && ny < h) { sum += tmp[ny * w + x]; cnt++; }
      }
      out[y * w + x] = Math.round(sum / cnt);
    }
  }
  return { width: w, height: h, data: out };
}

export function buildRectSelection(width: number, height: number, x: number, y: number, w: number, h: number): SelectionMask {
  const data = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.floor(Math.min(x, x + w)));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(x, x + w)));
  const y0 = Math.max(0, Math.floor(Math.min(y, y + h)));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(y, y + h)));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      data[py * width + px] = 255;
    }
  }
  return { width, height, data };
}

export function buildEllipseSelection(width: number, height: number, x: number, y: number, w: number, h: number): SelectionMask {
  const data = new Uint8Array(width * height);
  const rx = Math.abs(w) * 0.5;
  const ry = Math.abs(h) * 0.5;
  if (rx < 1 || ry < 1) return { width, height, data };
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(width - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(height - 1, Math.ceil(cy + ry));
  for (let py = y0; py <= y1; py++) {
    const dy = (py - cy) / ry;
    for (let px = x0; px <= x1; px++) {
      const dx = (px - cx) / rx;
      if (dx * dx + dy * dy <= 1) data[py * width + px] = 255;
    }
  }
  return { width, height, data };
}

export function buildPolygonSelection(
  width: number,
  height: number,
  points: Array<{ x: number; y: number }>
): SelectionMask {
  const data = new Uint8Array(width * height);
  if (points.length < 3) return { width, height, data };
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fill();
  const img = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < data.length; i++) data[i] = img[i * 4 + 3];
  return { width, height, data };
}

export function buildBezierSelection(
  width: number,
  height: number,
  anchors: Array<{ x: number; y: number; cx?: number; cy?: number }>
): SelectionMask {
  const data = new Uint8Array(width * height);
  if (anchors.length < 3) return { width, height, data };
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(anchors[0].x, anchors[0].y);
  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const cur = anchors[i];
    const mx = (prev.x + cur.x) * 0.5;
    const my = (prev.y + cur.y) * 0.5;
    ctx.quadraticCurveTo(prev.cx ?? prev.x, prev.cy ?? prev.y, mx, my);
  }
  const last = anchors[anchors.length - 1];
  const first = anchors[0];
  ctx.quadraticCurveTo(last.cx ?? last.x, last.cy ?? last.y, first.x, first.y);
  ctx.closePath();
  ctx.fill();
  const img = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < data.length; i++) data[i] = img[i * 4 + 3];
  return { width, height, data };
}

export function buildMagicWandSelection(
  src: RawBitmap,
  startX: number,
  startY: number,
  tolerance = 32,
  contiguous = true
): SelectionMask {
  const { width: w, height: h, data } = src;
  const out = new Uint8Array(w * h);
  const sx = Math.max(0, Math.min(w - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(startY)));
  const p0 = (sy * w + sx) * 4;
  const tr = data[p0], tg = data[p0 + 1], tb = data[p0 + 2];
  const maxDist = (tolerance / 100) * 442;

  if (!contiguous) {
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      if (colorDistance(data[p], data[p + 1], data[p + 2], tr, tg, tb) <= maxDist) {
        out[i] = 255;
      }
    }
    return { width: w, height: h, data: out };
  }

  const visited = new Uint8Array(w * h);
  const stack = [sy * w + sx];
  visited[sy * w + sx] = 1;
  while (stack.length > 0) {
    const idx = stack.pop()!;
    const p = idx * 4;
    if (colorDistance(data[p], data[p + 1], data[p + 2], tr, tg, tb) > maxDist) continue;
    out[idx] = 255;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
    if (x < w - 1 && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
    if (y > 0 && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
    if (y < h - 1 && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
  }
  return { width: w, height: h, data: out };
}

export function buildSubjectSelection(src: RawBitmap, tolerance = 35): SelectionMask {
  const mask = smartBorderFallbackMask(src, tolerance);
  return { width: src.width, height: src.height, data: mask };
}

/**
 * High-accuracy client-side neural AI Subject Selection (RMBG-1.4 FP16 + Full-Resolution
 * Color Guided Filter) shared with the dedicated Remove Background studio tool.
 */
export async function buildAiSubjectSelection(
  sourceCanvas: HTMLCanvasElement,
  srcBitmap: RawBitmap,
  options: RunAiOptions & { quality?: AiModelQuality } = {}
): Promise<{ selection: SelectionMask; note: string }> {
  const result = await runLocalAiBackgroundRemoval(sourceCanvas, srcBitmap, options);
  return {
    selection: { width: srcBitmap.width, height: srcBitmap.height, data: result.mask },
    note: result.note,
  };
}

export function hasActiveSelection(sel: SelectionMask | null): boolean {
  if (!sel) return false;
  for (let i = 0; i < sel.data.length; i++) {
    if (sel.data[i] > 0) return true;
  }
  return false;
}

/**
 * Draws an animated marching-ants boundary overlay directly onto a 2D canvas context
 * for any arbitrary pixel SelectionMask.
 */
export function drawMarchingAnts(
  ctx: CanvasRenderingContext2D,
  sel: SelectionMask,
  phase: number
): void {
  const { width: w, height: h, data } = sel;
  const img = ctx.createImageData(w, h);
  const out = img.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (data[idx] < 128) continue;
      const onEdge =
        x === 0 ||
        x === w - 1 ||
        y === 0 ||
        y === h - 1 ||
        data[idx - 1] < 128 ||
        data[idx + 1] < 128 ||
        data[idx - w] < 128 ||
        data[idx + w] < 128;
      if (!onEdge) continue;
      const dash = (((x + y + phase) >> 2) & 1) === 0;
      const p = idx * 4;
      out[p] = dash ? 255 : 59;
      out[p + 1] = dash ? 255 : 31;
      out[p + 2] = dash ? 255 : 22;
      out[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
