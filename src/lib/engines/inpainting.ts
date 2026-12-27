import type { RawBitmap } from './resample';

const KNOWN = 0;
const BAND = 1;
const INSIDE = 2;

interface HeapItem {
  idx: number;
  dist: number;
}

class MinHeap {
  private items: HeapItem[] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: HeapItem): void {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].dist <= this.items[i].dist) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }
  pop(): HeapItem | undefined {
    const n = this.items.length;
    if (n === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (n > 1) {
      this.items[0] = last;
      let i = 0;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < this.items.length && this.items[l].dist < this.items[smallest].dist) smallest = l;
        if (r < this.items.length && this.items[r].dist < this.items[smallest].dist) smallest = r;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

function solveEikonal(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  h: number,
  flags: Uint8Array,
  dist: Float32Array
): number {
  const inf = 1e6;
  const f1 = x1 >= 0 && x1 < w && y1 >= 0 && y1 < h ? flags[y1 * w + x1] : INSIDE;
  const f2 = x2 >= 0 && x2 < w && y2 >= 0 && y2 < h ? flags[y2 * w + x2] : INSIDE;
  const d1 = f1 === KNOWN ? dist[y1 * w + x1] : inf;
  const d2 = f2 === KNOWN ? dist[y2 * w + x2] : inf;

  if (f1 === KNOWN && f2 === KNOWN) {
    const diff = d1 - d2;
    const r = 2 - diff * diff;
    if (r >= 0) {
      const s = 0.5 * (d1 + d2 + Math.sqrt(r));
      if (s >= d1 && s >= d2) return s;
    }
  }
  if (f1 === KNOWN) return 1 + d1;
  if (f2 === KNOWN) return 1 + d2;
  return inf;
}

/**
 * Fast Marching Method (Telea, 2004) content-aware inpainting.
 * `mask` has length width*height, where non-zero pixels are filled from surrounding known pixels.
 */
export function inpaintTelea(src: RawBitmap, mask: Uint8Array, radius = 5): RawBitmap {
  const { width: w, height: h } = src;
  const out = new Uint8ClampedArray(src.data);
  const n = w * h;
  const flags = new Uint8Array(n);
  const dist = new Float32Array(n);
  const heap = new MinHeap();

  for (let i = 0; i < n; i++) {
    if (mask[i] > 0) {
      flags[i] = INSIDE;
      dist[i] = 1e6;
    } else {
      flags[i] = KNOWN;
      dist[i] = 0;
    }
  }

  // Initialize narrow band around mask boundary
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (flags[idx] !== INSIDE) continue;
      let touchesKnown = false;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && flags[ny * w + nx] === KNOWN) {
          touchesKnown = true;
          break;
        }
      }
      if (touchesKnown) {
        flags[idx] = BAND;
        dist[idx] = 1;
        heap.push({ idx, dist: 1 });
      }
    }
  }

  const r = Math.max(2, Math.min(12, Math.round(radius)));
  const r2 = r * r;

  const inpaintPixel = (px: number, py: number) => {
    // Estimate distance gradient at (px, py)
    const idx = py * w + px;
    const gx =
      px > 0 && px < w - 1 && flags[idx - 1] === KNOWN && flags[idx + 1] === KNOWN
        ? 0.5 * (dist[idx + 1] - dist[idx - 1])
        : px > 0 && flags[idx - 1] === KNOWN
          ? dist[idx] - dist[idx - 1]
          : px < w - 1 && flags[idx + 1] === KNOWN
            ? dist[idx + 1] - dist[idx]
            : 0;
    const gy =
      py > 0 && py < h - 1 && flags[idx - w] === KNOWN && flags[idx + w] === KNOWN
        ? 0.5 * (dist[idx + w] - dist[idx - w])
        : py > 0 && flags[idx - w] === KNOWN
          ? dist[idx] - dist[idx - w]
          : py < h - 1 && flags[idx + w] === KNOWN
            ? dist[idx + w] - dist[idx]
            : 0;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumA = 0;
    let sumW = 0;

    const yMin = Math.max(0, py - r);
    const yMax = Math.min(h - 1, py + r);
    const xMin = Math.max(0, px - r);
    const xMax = Math.min(w - 1, px + r);

    for (let ny = yMin; ny <= yMax; ny++) {
      for (let nx = xMin; nx <= xMax; nx++) {
        const nIdx = ny * w + nx;
        if (flags[nIdx] !== KNOWN) continue;
        const rx = px - nx;
        const ry = py - ny;
        const d2 = rx * rx + ry * ry;
        if (d2 === 0 || d2 > r2) continue;

        const len = Math.sqrt(d2);
        const dirW = Math.abs(rx * gx + ry * gy) / len + 1e-3;
        const dstW = 1 / (d2 * len);
        const levW = 1 / (1 + Math.abs(dist[idx] - dist[nIdx]));
        const weight = dirW * dstW * levW;

        const cIdx = nIdx * 4;
        sumR += out[cIdx] * weight;
        sumG += out[cIdx + 1] * weight;
        sumB += out[cIdx + 2] * weight;
        sumA += out[cIdx + 3] * weight;
        sumW += weight;
      }
    }

    if (sumW > 0) {
      const oIdx = idx * 4;
      out[oIdx] = Math.round(sumR / sumW);
      out[oIdx + 1] = Math.round(sumG / sumW);
      out[oIdx + 2] = Math.round(sumB / sumW);
      out[oIdx + 3] = Math.round(sumA / sumW);
    }
  };

  while (heap.size > 0) {
    const item = heap.pop()!;
    const idx = item.idx;
    if (flags[idx] === KNOWN) continue;
    flags[idx] = KNOWN;
    const x = idx % w;
    const y = (idx - x) / w;
    inpaintPixel(x, y);

    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const nIdx = ny * w + nx;
      if (flags[nIdx] === KNOWN) continue;

      const d = Math.min(
        solveEikonal(nx - 1, ny, nx, ny - 1, w, h, flags, dist),
        solveEikonal(nx + 1, ny, nx, ny - 1, w, h, flags, dist),
        solveEikonal(nx - 1, ny, nx, ny + 1, w, h, flags, dist),
        solveEikonal(nx + 1, ny, nx, ny + 1, w, h, flags, dist)
      );
      if (d < dist[nIdx]) {
        dist[nIdx] = d;
        flags[nIdx] = BAND;
        heap.push({ idx: nIdx, dist: d });
      }
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Patch-based exemplar inpainting: starts from Telea smooth fill, then synthesizes
 * matching texture patches from a local ring outside the mask for realistic grain/texture.
 */
export function inpaintPatchExemplar(src: RawBitmap, mask: Uint8Array, patchRadius = 4): RawBitmap {
  const base = inpaintTelea(src, mask, Math.max(4, patchRadius + 1));
  const { width: w, height: h, data: out } = base;
  const pr = Math.max(2, Math.min(6, Math.round(patchRadius)));
  const searchRadius = pr * 7;

  // Find bounding box of masked region
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return base;

  // Collect candidate clean patch centers around the bounding box
  const candidates: Array<{ x: number; y: number }> = [];
  const step = Math.max(2, pr);
  const sMinX = Math.max(pr, minX - searchRadius);
  const sMaxX = Math.min(w - 1 - pr, maxX + searchRadius);
  const sMinY = Math.max(pr, minY - searchRadius);
  const sMaxY = Math.min(h - 1 - pr, maxY + searchRadius);

  for (let cy = sMinY; cy <= sMaxY; cy += step) {
    for (let cx = sMinX; cx <= sMaxX; cx += step) {
      let clean = true;
      for (let dy = -pr; dy <= pr && clean; dy += 2) {
        for (let dx = -pr; dx <= pr; dx += 2) {
          if (mask[(cy + dy) * w + (cx + dx)] > 0) {
            clean = false;
            break;
          }
        }
      }
      if (clean) candidates.push({ x: cx, y: cy });
    }
  }
  if (candidates.length === 0) return base;

  const result = new Uint8ClampedArray(out);
  const stride = Math.max(2, Math.floor(pr * 1.2));

  for (let y = minY; y <= maxY; y += stride) {
    for (let x = minX; x <= maxX; x += stride) {
      if (mask[y * w + x] === 0) continue;

      let bestCand = candidates[0];
      let bestCost = Infinity;

      // Compare patch against base Telea estimate to pick the closest matching clean texture
      for (let c = 0; c < candidates.length; c++) {
        const cand = candidates[c];
        let cost = 0;
        for (let dy = -pr; dy <= pr; dy += 2) {
          const ty = Math.max(0, Math.min(h - 1, y + dy));
          const sy = cand.y + dy;
          for (let dx = -pr; dx <= pr; dx += 2) {
            const tx = Math.max(0, Math.min(w - 1, x + dx));
            const sx = cand.x + dx;
            const ti = (ty * w + tx) * 4;
            const si = (sy * w + sx) * 4;
            const dr = out[ti] - src.data[si];
            const dg = out[ti + 1] - src.data[si + 1];
            const db = out[ti + 2] - src.data[si + 2];
            cost += dr * dr + dg * dg + db * db;
          }
        }
        if (cost < bestCost) {
          bestCost = cost;
          bestCand = cand;
        }
      }

      // Blend matching patch smoothly with feathered radial weight
      for (let dy = -pr; dy <= pr; dy++) {
        const ty = y + dy;
        if (ty < 0 || ty >= h) continue;
        for (let dx = -pr; dx <= pr; dx++) {
          const tx = x + dx;
          if (tx < 0 || tx >= w) continue;
          if (mask[ty * w + tx] === 0) continue;
          const distNorm = Math.sqrt(dx * dx + dy * dy) / (pr + 0.5);
          if (distNorm >= 1) continue;
          const alpha = 0.72 * (1 - distNorm * distNorm);
          const ti = (ty * w + tx) * 4;
          const si = ((bestCand.y + dy) * w + (bestCand.x + dx)) * 4;
          result[ti] = Math.round(result[ti] * (1 - alpha) + src.data[si] * alpha);
          result[ti + 1] = Math.round(result[ti + 1] * (1 - alpha) + src.data[si + 1] * alpha);
          result[ti + 2] = Math.round(result[ti + 2] * (1 - alpha) + src.data[si + 2] * alpha);
        }
      }
    }
  }

  return { width: w, height: h, data: result };
}

/**
 * Spot Healing Brush: automatically samples a nearby clean ring around (cx, cy),
 * transfers high-frequency texture, and matches target boundary mean luminance/color.
 */
export function applySpotHeal(src: RawBitmap, cx: number, cy: number, radius: number): RawBitmap {
  const { width: w, height: h } = src;
  const r = Math.max(4, Math.round(radius));
  const out = new Uint8ClampedArray(src.data);

  // Measure average ring color around destination boundary
  let dstR = 0, dstG = 0, dstB = 0, dstCount = 0;
  for (let dy = -r - 4; dy <= r + 4; dy++) {
    const y = Math.round(cy + dy);
    if (y < 0 || y >= h) continue;
    for (let dx = -r - 4; dx <= r + 4; dx++) {
      const x = Math.round(cx + dx);
      if (x < 0 || x >= w) continue;
      const d = Math.hypot(dx, dy);
      if (d >= r && d <= r + 4) {
        const i = (y * w + x) * 4;
        dstR += src.data[i];
        dstG += src.data[i + 1];
        dstB += src.data[i + 2];
        dstCount++;
      }
    }
  }
  if (dstCount === 0) return { width: w, height: h, data: out };
  dstR /= dstCount;
  dstG /= dstCount;
  dstB /= dstCount;

  // Test 8 offsets around the spot to pick the cleanest matching donor patch
  const offsetDist = Math.round(r * 2.1) + 4;
  let bestOx = 0;
  let bestOy = 0;
  let bestScore = Infinity;

  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    const ox = Math.round(Math.cos(ang) * offsetDist);
    const oy = Math.round(Math.sin(ang) * offsetDist);
    const sx = Math.round(cx + ox);
    const sy = Math.round(cy + oy);
    if (sx - r < 0 || sx + r >= w || sy - r < 0 || sy + r >= h) continue;

    let sr = 0, sg = 0, sb = 0, cnt = 0;
    for (let dy = -r; dy <= r; dy += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        if (dx * dx + dy * dy > r * r) continue;
        const i = ((sy + dy) * w + (sx + dx)) * 4;
        sr += src.data[i];
        sg += src.data[i + 1];
        sb += src.data[i + 2];
        cnt++;
      }
    }
    if (cnt === 0) continue;
    sr /= cnt;
    sg /= cnt;
    sb /= cnt;
    const diff = (sr - dstR) ** 2 + (sg - dstG) ** 2 + (sb - dstB) ** 2;
    if (diff < bestScore) {
      bestScore = diff;
      bestOx = ox;
      bestOy = oy;
    }
  }

  // Compute donor mean so we shift donor lighting seamlessly to destination boundary mean
  let srcR = 0, srcG = 0, srcB = 0, srcCount = 0;
  for (let dy = -r; dy <= r; dy++) {
    const sy = Math.round(cy + bestOy + dy);
    if (sy < 0 || sy >= h) continue;
    for (let dx = -r; dx <= r; dx++) {
      const sx = Math.round(cx + bestOx + dx);
      if (sx < 0 || sx >= w) continue;
      if (dx * dx + dy * dy > r * r) continue;
      const i = (sy * w + sx) * 4;
      srcR += src.data[i];
      srcG += src.data[i + 1];
      srcB += src.data[i + 2];
      srcCount++;
    }
  }
  const shiftR = srcCount > 0 ? dstR - srcR / srcCount : 0;
  const shiftG = srcCount > 0 ? dstG - srcG / srcCount : 0;
  const shiftB = srcCount > 0 ? dstB - srcB / srcCount : 0;

  for (let dy = -r; dy <= r; dy++) {
    const y = Math.round(cy + dy);
    const sy = Math.round(cy + bestOy + dy);
    if (y < 0 || y >= h || sy < 0 || sy >= h) continue;
    for (let dx = -r; dx <= r; dx++) {
      const x = Math.round(cx + dx);
      const sx = Math.round(cx + bestOx + dx);
      if (x < 0 || x >= w || sx < 0 || sx >= w) continue;
      const dist = Math.hypot(dx, dy) / r;
      if (dist >= 1) continue;
      // Smooth Hermite feather
      const alpha = 1 - dist * dist * (3 - 2 * dist);
      const di = (y * w + x) * 4;
      const si = (sy * w + sx) * 4;
      const hr = Math.max(0, Math.min(255, src.data[si] + shiftR));
      const hg = Math.max(0, Math.min(255, src.data[si + 1] + shiftG));
      const hb = Math.max(0, Math.min(255, src.data[si + 2] + shiftB));
      out[di] = Math.round(out[di] * (1 - alpha) + hr * alpha);
      out[di + 1] = Math.round(out[di + 1] * (1 - alpha) + hg * alpha);
      out[di + 2] = Math.round(out[di + 2] * (1 - alpha) + hb * alpha);
    }
  }

  return { width: w, height: h, data: out };
}
