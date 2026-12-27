import type { RawBitmap } from '../../engines/resample';

export interface MagneticEdgeMap {
  width: number;
  height: number;
  /** Edge traversal cost in [0.02..1.0], where 0.02 = sharpest edge and 1.0 = flat region */
  cost: Float32Array;
  /** Normalized Sobel gradient magnitude in [0..1] */
  gradMag: Float32Array;
}

export interface MagneticSnapOptions {
  /** Corridor half-width in pixels around the chord from -> to (default 22) */
  searchWidth?: number;
  /** Relative preference for strong edges vs shortest path (0..1, default 0.85) */
  edgeWeight?: number;
}

/**
 * Computes a Sobel edge magnitude & traversal-cost field over an RGBA bitmap.
 * Uses the maximum of luminance gradient and max-channel RGB gradient so
 * isoluminant color edges (e.g. red on green) snap just as cleanly as light/dark edges.
 */
export function computeSobelEdgeCost(src: RawBitmap): MagneticEdgeMap {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const gradMag = new Float32Array(len);
  const cost = new Float32Array(len);
  cost.fill(1);

  if (w < 3 || h < 3) {
    return { width: w, height: h, cost, gradMag };
  }

  let maxMag = 1e-4;

  for (let y = 1; y < h - 1; y++) {
    const rowPrev = (y - 1) * w;
    const rowCur = y * w;
    const rowNext = (y + 1) * w;

    for (let x = 1; x < w - 1; x++) {
      const i00 = (rowPrev + x - 1) * 4;
      const i01 = (rowPrev + x) * 4;
      const i02 = (rowPrev + x + 1) * 4;
      const i10 = (rowCur + x - 1) * 4;
      const i12 = (rowCur + x + 1) * 4;
      const i20 = (rowNext + x - 1) * 4;
      const i21 = (rowNext + x) * 4;
      const i22 = (rowNext + x + 1) * 4;

      // Compute Sobel gradient across R, G, B channels and take max Euclidean magnitude
      const gxR = -data[i00] + data[i02] - 2 * data[i10] + 2 * data[i12] - data[i20] + data[i22];
      const gyR = -data[i00] - 2 * data[i01] - data[i02] + data[i20] + 2 * data[i21] + data[i22];

      const gxG = -data[i00 + 1] + data[i02 + 1] - 2 * data[i10 + 1] + 2 * data[i12 + 1] - data[i20 + 1] + data[i22 + 1];
      const gyG = -data[i00 + 1] - 2 * data[i01 + 1] - data[i02 + 1] + data[i20 + 1] + 2 * data[i21 + 1] + data[i22 + 1];

      const gxB = -data[i00 + 2] + data[i02 + 2] - 2 * data[i10 + 2] + 2 * data[i12 + 2] - data[i20 + 2] + data[i22 + 2];
      const gyB = -data[i00 + 2] - 2 * data[i01 + 2] - data[i02 + 2] + data[i20 + 2] + 2 * data[i21 + 2] + data[i22 + 2];

      const mag = Math.sqrt(
        Math.max(gxR * gxR + gyR * gyR, gxG * gxG + gyG * gyG, gxB * gxB + gyB * gyB)
      );
      gradMag[rowCur + x] = mag;
      if (mag > maxMag) maxMag = mag;
    }
  }

  const invMax = 1 / maxMag;
  for (let i = 0; i < len; i++) {
    const norm = Math.min(1, gradMag[i] * invMax);
    gradMag[i] = norm;
    // Sharpened cost curve: strong edges approach 0.02, flat regions stay near 1.0
    const inv = 1 - norm;
    cost[i] = 0.02 + 0.98 * inv * inv;
  }

  return { width: w, height: h, cost, gradMag };
}

// Compact binary min-heap keyed by float priority for fast bounded Dijkstra
class MinHeap {
  private nodes: Int32Array;
  private dists: Float32Array;
  public size = 0;

  constructor(capacity: number) {
    this.nodes = new Int32Array(Math.max(64, capacity));
    this.dists = new Float32Array(Math.max(64, capacity));
  }

  push(node: number, dist: number): void {
    if (this.size >= this.nodes.length) {
      const nextCap = this.nodes.length * 2;
      const nextN = new Int32Array(nextCap);
      const nextD = new Float32Array(nextCap);
      nextN.set(this.nodes);
      nextD.set(this.dists);
      this.nodes = nextN;
      this.dists = nextD;
    }
    let idx = this.size++;
    this.nodes[idx] = node;
    this.dists[idx] = dist;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.dists[parent] <= dist) break;
      this.nodes[idx] = this.nodes[parent];
      this.dists[idx] = this.dists[parent];
      idx = parent;
    }
    this.nodes[idx] = node;
    this.dists[idx] = dist;
  }

  pop(): { node: number; dist: number } {
    const topNode = this.nodes[0];
    const topDist = this.dists[0];
    const lastIdx = --this.size;
    if (lastIdx > 0) {
      const lastNode = this.nodes[lastIdx];
      const lastDist = this.dists[lastIdx];
      let idx = 0;
      const half = lastIdx >> 1;
      while (idx < half) {
        let child = (idx << 1) + 1;
        const right = child + 1;
        if (right < lastIdx && this.dists[right] < this.dists[child]) {
          child = right;
        }
        if (lastDist <= this.dists[child]) break;
        this.nodes[idx] = this.nodes[child];
        this.dists[idx] = this.dists[child];
        idx = child;
      }
      this.nodes[idx] = lastNode;
      this.dists[idx] = lastDist;
    }
    return { node: topNode, dist: topDist };
  }
}

const NEIGHBORS: ReadonlyArray<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.41421356],
  [-1, 1, 1.41421356],
  [1, -1, 1.41421356],
  [-1, -1, 1.41421356],
];

/**
 * Finds the lowest-cost edge-snapped path from `from` to `to` using bounded Dijkstra
 * over a local corridor around the segment so live pointermove previews stay <5ms even at 4K.
 */
export function snapMagneticPath(
  edgeMap: MagneticEdgeMap,
  from: { x: number; y: number },
  to: { x: number; y: number },
  options: MagneticSnapOptions = {}
): Array<{ x: number; y: number }> {
  const { width: w, height: h, cost } = edgeMap;
  const x0 = Math.max(0, Math.min(w - 1, Math.round(from.x)));
  const y0 = Math.max(0, Math.min(h - 1, Math.round(from.y)));
  const x1 = Math.max(0, Math.min(w - 1, Math.round(to.x)));
  const y1 = Math.max(0, Math.min(h - 1, Math.round(to.y)));

  const chordDist = Math.hypot(x1 - x0, y1 - y0);
  if (chordDist < 2) {
    return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
  }

  const searchWidth = Math.max(6, Math.min(64, Math.round(options.searchWidth ?? 22)));
  const edgeWeight = Math.max(0.1, Math.min(1, options.edgeWeight ?? 0.85));
  const flatWeight = 1 - edgeWeight;

  // Auto-stride long chords on 4K canvases to keep local graph <= ~18,000 nodes
  const stride = Math.max(1, Math.ceil(chordDist / 180));
  const pad = searchWidth;

  const minX = Math.max(0, Math.min(x0, x1) - pad);
  const maxX = Math.min(w - 1, Math.max(x0, x1) + pad);
  const minY = Math.max(0, Math.min(y0, y1) - pad);
  const maxY = Math.min(h - 1, Math.max(y0, y1) + pad);

  const gw = Math.max(2, Math.floor((maxX - minX) / stride) + 1);
  const gh = Math.max(2, Math.floor((maxY - minY) / stride) + 1);
  const gLen = gw * gh;

  const sx = Math.max(0, Math.min(gw - 1, Math.round((x0 - minX) / stride)));
  const sy = Math.max(0, Math.min(gh - 1, Math.round((y0 - minY) / stride)));
  const tx = Math.max(0, Math.min(gw - 1, Math.round((x1 - minX) / stride)));
  const ty = Math.max(0, Math.min(gh - 1, Math.round((y1 - minY) / stride)));

  const startIdx = sy * gw + sx;
  const targetIdx = ty * gw + tx;
  if (startIdx === targetIdx) {
    return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
  }

  // Precompute chord normal to softly penalize straying far from the user's cursor corridor
  const segDx = x1 - x0;
  const segDy = y1 - y0;
  const invChord = 1 / Math.max(1, chordDist);

  const dists = new Float32Array(gLen);
  dists.fill(Infinity);
  const prev = new Int32Array(gLen);
  prev.fill(-1);
  const visited = new Uint8Array(gLen);

  const heap = new MinHeap(Math.min(gLen, 1024));
  dists[startIdx] = 0;
  heap.push(startIdx, 0);

  while (heap.size > 0) {
    const { node, dist } = heap.pop();
    if (visited[node]) continue;
    visited[node] = 1;
    if (node === targetIdx) break;

    const gx = node % gw;
    const gy = (node - gx) / gw;

    for (let k = 0; k < NEIGHBORS.length; k++) {
      const [dx, dy, stepLen] = NEIGHBORS[k];
      const ngx = gx + dx;
      const ngy = gy + dy;
      if (ngx < 0 || ngx >= gw || ngy < 0 || ngy >= gh) continue;
      const nextNode = ngy * gw + ngx;
      if (visited[nextNode]) continue;

      const px = Math.min(w - 1, minX + ngx * stride);
      const py = Math.min(h - 1, minY + ngy * stride);

      // Perpendicular distance to chord (keeps path inside corridor)
      const perpDist = Math.abs((px - x0) * segDy - (py - y0) * segDx) * invChord;
      if (perpDist > searchWidth + stride) continue;

      const pixelCost = cost[py * w + px];
      const corridorBias = (perpDist / (searchWidth + 1)) * 0.08;
      const edgeStepCost = stepLen * (edgeWeight * pixelCost + flatWeight * 0.35 + corridorBias);
      const cand = dist + edgeStepCost;

      if (cand < dists[nextNode]) {
        dists[nextNode] = cand;
        prev[nextNode] = node;
        heap.push(nextNode, cand);
      }
    }
  }

  // Fallback to straight segment if unreachable
  if (prev[targetIdx] === -1) {
    return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
  }

  const reversed: Array<{ x: number; y: number }> = [];
  let cur = targetIdx;
  let guard = gLen + 2;
  while (cur !== -1 && guard-- > 0) {
    const gx = cur % gw;
    const gy = (cur - gx) / gw;
    reversed.push({
      x: Math.min(w - 1, minX + gx * stride),
      y: Math.min(h - 1, minY + gy * stride),
    });
    if (cur === startIdx) break;
    cur = prev[cur];
  }

  reversed.reverse();
  // Pin exact endpoints so segments stitch seamlessly
  reversed[0] = { x: x0, y: y0 };
  reversed[reversed.length - 1] = { x: x1, y: y1 };
  return reversed;
}

/**
 * Pure Worker-safe & Node-safe scanline polygon rasterizer (even-odd fill rule).
 */
export function rasterizePolygonMask(
  width: number,
  height: number,
  points: ReadonlyArray<{ x: number; y: number }>
): Uint8Array {
  const out = new Uint8Array(width * height);
  const n = points.length;
  if (n < 3 || width <= 0 || height <= 0) return out;

  let minY = height;
  let maxY = -1;
  for (let i = 0; i < n; i++) {
    const py = points[i].y;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(height - 1, Math.ceil(maxY));
  const intersections: number[] = [];

  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    intersections.length = 0;

    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = points[i].y;
      const yj = points[j].y;
      if ((yi > sy) !== (yj > sy)) {
        const xi = points[i].x;
        const xj = points[j].x;
        const ix = xi + ((sy - yi) * (xj - xi)) / (yj - yi);
        intersections.push(ix);
      }
    }

    if (intersections.length < 2) continue;
    intersections.sort((a, b) => a - b);

    const rowOff = y * width;
    for (let k = 0; k + 1 < intersections.length; k += 2) {
      const x0 = Math.max(0, Math.floor(intersections[k]));
      const x1 = Math.min(width - 1, Math.ceil(intersections[k + 1]) - 1);
      for (let x = x0; x <= x1; x++) {
        out[rowOff + x] = 255;
      }
    }
  }

  return out;
}
