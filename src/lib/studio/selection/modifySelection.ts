import {
  boxFilterFloat,
  decontaminateForeground,
  floatAlphaToUint8,
  guidedFilterAlpha,
  uint8AlphaToFloat,
} from '../../engines/matting';
import type { RawBitmap } from '../../engines/resample';
import type { SelectionMask } from '../../engines/selection';
import { computeSelectionBounds } from './contourAnts';

const INF = 1e15;

/**
 * Felzenszwalb & Huttenlocher (2012) exact O(N) 1D squared Euclidean distance transform.
 */
function edt1d(
  f: Float64Array,
  n: number,
  out: Float64Array,
  v: Int32Array,
  z: Float64Array
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;

  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    out[q] = dq * dq + f[v[k]];
  }
}

/**
 * Exact O(W * H) 2D Euclidean Distance Transform to pixels where `isSeed(mask[i])` is true.
 * Returns Float32Array of Euclidean distances in pixels.
 */
function computeEuclideanDistanceField(
  mask: Uint8Array,
  width: number,
  height: number,
  seedForeground: boolean,
  threshold = 128
): Float32Array {
  const len = width * height;
  const grid = new Float64Array(len);
  let hasSeed = false;

  for (let i = 0; i < len; i++) {
    const isSeed = seedForeground ? mask[i] >= threshold : mask[i] < threshold;
    if (isSeed) {
      grid[i] = 0;
      hasSeed = true;
    } else {
      grid[i] = INF;
    }
  }

  const dists = new Float32Array(len);
  if (!hasSeed) {
    dists.fill(1e6);
    return dists;
  }

  const maxDim = Math.max(width, height);
  const f = new Float64Array(maxDim);
  const d = new Float64Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);

  // Vertical pass
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    edt1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
  }

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) f[x] = grid[rowOff + x];
    edt1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) {
      dists[rowOff + x] = Math.sqrt(d[x]);
    }
  }

  return dists;
}

/**
 * Exact O(N) circular Expand (dilation) of a selection mask by `radiusPx`.
 */
export function expandSelection(mask: SelectionMask, radiusPx: number): SelectionMask {
  const r = Math.max(0, Math.min(200, radiusPx));
  if (r <= 0) return { width: mask.width, height: mask.height, data: new Uint8Array(mask.data) };

  const { width: w, height: h, data } = mask;
  const dists = computeEuclideanDistanceField(data, w, h, true);
  const out = new Uint8Array(w * h);

  for (let i = 0; i < out.length; i++) {
    const dist = dists[i];
    if (dist <= r) {
      out[i] = 255;
    } else if (dist < r + 1) {
      // Smooth 1px anti-aliased boundary
      out[i] = Math.max(data[i], Math.round((1 - (dist - r)) * 255));
    } else {
      out[i] = data[i];
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Exact O(N) circular Contract (erosion) of a selection mask by `radiusPx`.
 */
export function contractSelection(mask: SelectionMask, radiusPx: number): SelectionMask {
  const r = Math.max(0, Math.min(200, radiusPx));
  if (r <= 0) return { width: mask.width, height: mask.height, data: new Uint8Array(mask.data) };

  const { width: w, height: h, data } = mask;
  const dists = computeEuclideanDistanceField(data, w, h, false);
  const out = new Uint8Array(w * h);

  for (let i = 0; i < out.length; i++) {
    const dist = dists[i];
    if (dist <= r) {
      out[i] = 0;
    } else if (dist < r + 1) {
      out[i] = Math.min(data[i], Math.round((dist - r) * 255));
    } else {
      out[i] = data[i];
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Exact O(N) Border selection: creates a band of width `widthPx` straddling the selection boundary.
 */
export function borderSelection(mask: SelectionMask, widthPx: number): SelectionMask {
  const wPx = Math.max(1, Math.min(200, Math.round(widthPx)));
  const halfOut = Math.ceil(wPx / 2);
  const halfIn = Math.max(1, Math.floor(wPx / 2));
  const outer = expandSelection(mask, halfOut);
  const inner = contractSelection(mask, halfIn);
  const out = new Uint8Array(mask.data.length);
  for (let i = 0; i < out.length; i++) {
    const v = outer.data[i] - inner.data[i];
    out[i] = v > 0 ? v : 0;
  }
  return { width: mask.width, height: mask.height, data: out };
}

/**
 * Fast O(N) Smooth selection: rounds jagged corners & removes small speckles via `boxFilterFloat`.
 */
export function smoothSelection(mask: SelectionMask, radiusPx: number): SelectionMask {
  const r = Math.max(1, Math.min(64, Math.round(radiusPx)));
  const { width: w, height: h, data } = mask;
  const f = uint8AlphaToFloat(data);
  const blurred = boxFilterFloat(f, w, h, r);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const v = blurred[i];
    // Crisp anti-aliased re-threshold centered at 0.5
    if (v <= 0.44) out[i] = 0;
    else if (v >= 0.56) out[i] = 255;
    else out[i] = Math.round(((v - 0.44) / 0.12) * 255);
  }
  return { width: w, height: h, data: out };
}

/**
 * Fast O(N) Gaussian-approximation Feather using 2 passes of prefix-sum `boxFilterFloat` from `matting.ts`.
 */
export function featherSelectionFast(mask: SelectionMask, radiusPx: number): SelectionMask {
  const r = Math.max(0, Math.min(100, Math.round(radiusPx)));
  if (r <= 0) return { width: mask.width, height: mask.height, data: new Uint8Array(mask.data) };
  const { width: w, height: h, data } = mask;
  const f = uint8AlphaToFloat(data);
  const pass1 = boxFilterFloat(f, w, h, r);
  const pass2 = boxFilterFloat(pass1, w, h, Math.max(1, Math.round(r * 0.75)));
  return { width: w, height: h, data: floatAlphaToUint8(pass2) };
}

function rgbDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export interface MagicWandProOptions {
  tolerance: number;
  contiguous: boolean;
  antiAlias: boolean;
}

/**
 * Pro Magic Wand selection with fast typed-array stack flood fill and optional
 * smooth anti-aliased boundary falloff.
 */
export function buildMagicWandSelectionPro(
  src: RawBitmap,
  startX: number,
  startY: number,
  options: MagicWandProOptions
): SelectionMask {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const out = new Uint8Array(len);
  const sx = Math.max(0, Math.min(w - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(startY)));

  const p0 = (sy * w + sx) * 4;
  const tr = data[p0];
  const tg = data[p0 + 1];
  const tb = data[p0 + 2];

  const tol = Math.max(0, Math.min(100, options.tolerance));
  const maxDist = (tol / 100) * 441.67;
  const aaOuter = options.antiAlias ? maxDist + Math.max(8, maxDist * 0.16) : maxDist;

  if (!options.contiguous) {
    for (let i = 0; i < len; i++) {
      const p = i * 4;
      const d = rgbDist(data[p], data[p + 1], data[p + 2], tr, tg, tb);
      if (d <= maxDist) {
        out[i] = 255;
      } else if (options.antiAlias && d < aaOuter) {
        out[i] = Math.round(((aaOuter - d) / (aaOuter - maxDist)) * 255);
      }
    }
    return { width: w, height: h, data: out };
  }

  const visited = new Uint8Array(len);
  const stack = new Int32Array(len);
  let sp = 0;
  const startIdx = sy * w + sx;
  visited[startIdx] = 1;
  stack[sp++] = startIdx;

  while (sp > 0) {
    const idx = stack[--sp];
    const p = idx * 4;
    const d = rgbDist(data[p], data[p + 1], data[p + 2], tr, tg, tb);
    if (d > maxDist) {
      if (options.antiAlias && d < aaOuter) {
        out[idx] = Math.max(out[idx], Math.round(((aaOuter - d) / (aaOuter - maxDist)) * 255));
      }
      continue;
    }

    out[idx] = 255;
    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0 && !visited[idx - 1]) {
      visited[idx - 1] = 1;
      stack[sp++] = idx - 1;
    }
    if (x + 1 < w && !visited[idx + 1]) {
      visited[idx + 1] = 1;
      stack[sp++] = idx + 1;
    }
    if (y > 0 && !visited[idx - w]) {
      visited[idx - w] = 1;
      stack[sp++] = idx - w;
    }
    if (y + 1 < h && !visited[idx + w]) {
      visited[idx + w] = 1;
      stack[sp++] = idx + w;
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Grow Selection: expands selection to adjacent (contiguous) pixels matching colors in the current selection.
 */
export function growSelection(
  src: RawBitmap,
  mask: SelectionMask,
  tolerance = 32
): SelectionMask {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const out = new Uint8Array(mask.data);
  const visited = new Uint8Array(len);
  const stack = new Int32Array(len);
  let sp = 0;

  // Compute mean color of currently selected pixels & seed boundary pixels
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let selCount = 0;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      if (mask.data[idx] < 128) continue;
      visited[idx] = 1;
      const p = idx * 4;
      sumR += data[p];
      sumG += data[p + 1];
      sumB += data[p + 2];
      selCount++;

      // Push unselected neighbors of selected pixels as flood seeds
      if (x > 0 && mask.data[idx - 1] < 128 && !visited[idx - 1]) {
        visited[idx - 1] = 1;
        stack[sp++] = idx - 1;
      }
      if (x + 1 < w && mask.data[idx + 1] < 128 && !visited[idx + 1]) {
        visited[idx + 1] = 1;
        stack[sp++] = idx + 1;
      }
      if (y > 0 && mask.data[idx - w] < 128 && !visited[idx - w]) {
        visited[idx - w] = 1;
        stack[sp++] = idx - w;
      }
      if (y + 1 < h && mask.data[idx + w] < 128 && !visited[idx + w]) {
        visited[idx + w] = 1;
        stack[sp++] = idx + w;
      }
    }
  }

  if (selCount === 0) return { width: w, height: h, data: out };

  const mr = sumR / selCount;
  const mg = sumG / selCount;
  const mb = sumB / selCount;
  const maxDist = (Math.max(1, Math.min(100, tolerance)) / 100) * 441.67;

  while (sp > 0) {
    const idx = stack[--sp];
    const p = idx * 4;
    if (rgbDist(data[p], data[p + 1], data[p + 2], mr, mg, mb) > maxDist) continue;
    out[idx] = 255;

    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !visited[idx - 1]) {
      visited[idx - 1] = 1;
      stack[sp++] = idx - 1;
    }
    if (x + 1 < w && !visited[idx + 1]) {
      visited[idx + 1] = 1;
      stack[sp++] = idx + 1;
    }
    if (y > 0 && !visited[idx - w]) {
      visited[idx - w] = 1;
      stack[sp++] = idx - w;
    }
    if (y + 1 < h && !visited[idx + w]) {
      visited[idx + w] = 1;
      stack[sp++] = idx + w;
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Similar Selection: selects all pixels image-wide matching the dominant color buckets
 * inside the current selection (non-contiguous).
 */
export function similarSelection(
  src: RawBitmap,
  mask: SelectionMask,
  tolerance = 28
): SelectionMask {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const out = new Uint8Array(mask.data);

  // Quantize selected colors into 16x16x16 buckets to capture multi-color selections cleanly
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>();
  for (let i = 0; i < len; i++) {
    if (mask.data[i] < 128) continue;
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const entry = buckets.get(key);
    if (entry) {
      entry.r += r;
      entry.g += g;
      entry.b += b;
      entry.count++;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }

  if (buckets.size === 0) return { width: w, height: h, data: out };

  // Keep up to top 12 representative color centroids
  const centroids = Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map((c) => ({ r: c.r / c.count, g: c.g / c.count, b: c.b / c.count }));

  const maxDist = (Math.max(1, Math.min(100, tolerance)) / 100) * 441.67;

  for (let i = 0; i < len; i++) {
    if (out[i] >= 255) continue;
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    for (let c = 0; c < centroids.length; c++) {
      if (rgbDist(r, g, b, centroids[c].r, centroids[c].g, centroids[c].b) <= maxDist) {
        out[i] = 255;
        break;
      }
    }
  }

  return { width: w, height: h, data: out };
}

export interface TransformSelectionParams {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
}

/**
 * Transforms a selection mask (translate, scale, rotate around its bounding-box center)
 * using smooth bilinear resampling.
 */
export function transformSelectionMask(
  mask: SelectionMask,
  params: TransformSelectionParams
): SelectionMask {
  const { width: w, height: h, data } = mask;
  const bounds = computeSelectionBounds(mask, 1);
  if (!bounds) return { width: w, height: h, data: new Uint8Array(w * h) };

  const cx = bounds.x + bounds.w * 0.5;
  const cy = bounds.y + bounds.h * 0.5;
  const sx = Math.abs(params.scaleX) < 0.05 ? 0.05 : params.scaleX;
  const sy = Math.abs(params.scaleY) < 0.05 ? 0.05 : params.scaleY;
  const rad = -(params.rotationDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const dy = y - (cy + params.offsetY);
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const dx = x - (cx + params.offsetX);
      const rx = (dx * cosA - dy * sinA) / sx + cx;
      const ry = (dx * sinA + dy * cosA) / sy + cy;

      if (rx < 0 || ry < 0 || rx >= w - 1 || ry >= h - 1) continue;
      const x0 = Math.floor(rx);
      const y0 = Math.floor(ry);
      const fx = rx - x0;
      const fy = ry - y0;
      const r0 = y0 * w + x0;
      const r1 = r0 + w;

      const v00 = data[r0];
      const v10 = data[r0 + 1];
      const v01 = data[r1];
      const v11 = data[r1 + 1];

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      out[rowOff + x] = Math.round(top + (bot - top) * fy);
    }
  }

  return { width: w, height: h, data: out };
}

export interface RefineEdgeOptions {
  /** Guided Filter edge lock radius (0 = skip guided filter, 1..24 = hair/edge snapping) */
  edgeRadius: number;
  /** Boundary smoothing radius 0..20 */
  smooth: number;
  /** Soft edge feather radius 0..32 */
  feather: number;
  /** Alpha contrast boost 0..100 */
  contrast: number;
  /** Expand (+) or contract (-) edge shift -100..100 */
  shiftEdge: number;
  /** Run foreground color decontamination (halo removal) */
  decontaminate: boolean;
  /** Decontamination strength 0..100 */
  decontaminateAmount: number;
}

export interface RefineEdgeResult {
  mask: SelectionMask;
  decontaminatedRgba?: Uint8ClampedArray;
}

/**
 * Select & Mask / Refine Hair & Edges pipeline powered by `src/lib/engines/matting.ts`
 * (`guidedFilterAlpha`, `boxFilterFloat`, `decontaminateForeground`).
 */
export function refineSelectionEdge(
  src: RawBitmap,
  mask: SelectionMask,
  options: RefineEdgeOptions
): RefineEdgeResult {
  const { width: w, height: h } = src;
  let workingMask: SelectionMask = { width: w, height: h, data: new Uint8Array(mask.data) };

  // 1. Pre-shift edge if user shifts strongly before guided lock, or apply smoothly in float space
  const edgeRadius = Math.max(0, Math.min(32, Math.round(options.edgeRadius)));
  const smoothR = Math.max(0, Math.min(24, Math.round(options.smooth)));
  const featherR = Math.max(0, Math.min(40, Math.round(options.feather)));
  const contrast = Math.max(0, Math.min(100, options.contrast));
  const shiftEdge = Math.max(-100, Math.min(100, options.shiftEdge));

  // Optional morphological shift for large edge nudges
  if (Math.abs(shiftEdge) >= 8) {
    const pxShift = (Math.abs(shiftEdge) / 100) * 12;
    workingMask =
      shiftEdge > 0
        ? expandSelection(workingMask, pxShift)
        : contractSelection(workingMask, pxShift);
  }

  let alpha = uint8AlphaToFloat(workingMask.data);

  // 2. Smooth boundary via O(N) box filter
  if (smoothR > 0) {
    alpha = boxFilterFloat(alpha, w, h, smoothR);
  }

  // 3. Full-Resolution Fast Color Guided Filter (He et al.) for hair/fur/object edge lock
  if (edgeRadius > 0) {
    alpha = guidedFilterAlpha(src, alpha, {
      radius: edgeRadius,
      eps: 1e-4,
      preserveInteriors: true,
    });
  }

  // 4. Soft Gaussian-approx Feather (2-pass O(N) box filter)
  if (featherR > 0) {
    const p1 = boxFilterFloat(alpha, w, h, featherR);
    alpha = boxFilterFloat(p1, w, h, Math.max(1, Math.round(featherR * 0.75)));
  }

  // 5. Fine Shift Edge + Contrast ramp around 0.5
  const fineShift = (shiftEdge / 100) * 0.25;
  const slope = 1 + (contrast / 100) * 5.5;
  if (contrast > 0 || Math.abs(fineShift) > 0.001) {
    for (let i = 0; i < alpha.length; i++) {
      const shifted = alpha[i] + fineShift;
      const v = (shifted - 0.5) * slope + 0.5;
      alpha[i] = v <= 0 ? 0 : v >= 1 ? 1 : v;
    }
  }

  const finalBytes = floatAlphaToUint8(alpha);
  const refinedMask: SelectionMask = { width: w, height: h, data: finalBytes };

  let decontaminatedRgba: Uint8ClampedArray | undefined;
  if (options.decontaminate && options.decontaminateAmount > 0) {
    decontaminatedRgba = decontaminateForeground(
      src,
      finalBytes,
      Math.max(0, Math.min(1, options.decontaminateAmount / 100))
    );
  }

  return { mask: refinedMask, decontaminatedRgba };
}
