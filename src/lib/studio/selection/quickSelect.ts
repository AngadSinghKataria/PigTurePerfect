import type { RawBitmap } from '../../engines/resample';
import type { SelectionMask } from '../../engines/selection';

export interface QuickSelectOptions {
  /** Brush radius in document pixels (default 24) */
  brushRadius: number;
  /** Local color/gradient sensitivity 5..100 (higher = grows further, default 36) */
  sensitivity?: number;
  /** 'add' paints to grow selection; 'subtract' paints to shrink/cut out matching region */
  mode?: 'add' | 'subtract';
}

function perceptualDistSq(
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
  // Perceptual weighted squared distance normalized so max (black vs white) is ~65025
  return (2 * dr * dr + 4 * dg * dg + 3 * db * db) / 9;
}

/**
 * Paint-to-select Quick Select Brush using local color statistics + gradient-gated
 * region growing. Runs cleanly in Web Workers and Node tests with zero DOM access.
 */
export function applyQuickSelectBrush(
  src: RawBitmap,
  currentMask: Uint8Array | null,
  strokePoints: ReadonlyArray<{ x: number; y: number }>,
  options: QuickSelectOptions
): SelectionMask {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const out = currentMask && currentMask.length === len ? new Uint8Array(currentMask) : new Uint8Array(len);

  if (strokePoints.length === 0 || w <= 0 || h <= 0) {
    return { width: w, height: h, data: out };
  }

  const radius = Math.max(2, Math.round(options.brushRadius));
  const sensitivity = Math.max(5, Math.min(100, options.sensitivity ?? 36));
  const mode = options.mode ?? 'add';

  // Compute stroke bounding box and interpolated seed centers
  const centers: Array<{ x: number; y: number }> = [];
  let sMinX = w;
  let sMinY = h;
  let sMaxX = 0;
  let sMaxY = 0;

  for (let i = 0; i < strokePoints.length; i++) {
    const p = strokePoints[i];
    if (i === 0) {
      centers.push({ x: p.x, y: p.y });
    } else {
      const prev = strokePoints[i - 1];
      const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
      const step = Math.max(1, radius * 0.45);
      const count = Math.max(1, Math.ceil(dist / step));
      for (let s = 1; s <= count; s++) {
        const t = s / count;
        centers.push({
          x: prev.x + (p.x - prev.x) * t,
          y: prev.y + (p.y - prev.y) * t,
        });
      }
    }
    if (p.x < sMinX) sMinX = p.x;
    if (p.x > sMaxX) sMaxX = p.x;
    if (p.y < sMinY) sMinY = p.y;
    if (p.y > sMaxY) sMaxY = p.y;
  }

  // Local region-growing bounding window (keeps 4K strokes fast & localized)
  const growPad = Math.max(radius * 5, 110);
  const bx0 = Math.max(0, Math.floor(sMinX - growPad));
  const by0 = Math.max(0, Math.floor(sMinY - growPad));
  const bx1 = Math.min(w - 1, Math.ceil(sMaxX + growPad));
  const by1 = Math.min(h - 1, Math.ceil(sMaxY + growPad));
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;

  const visited = new Uint8Array(bw * bh);
  const queue = new Int32Array(bw * bh);
  let qHead = 0;
  let qTail = 0;

  // Sample seed pixels directly under the painted brush dabs
  const rSq = radius * radius;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let seedCount = 0;

  for (let c = 0; c < centers.length; c++) {
    const cx = Math.round(centers[c].x);
    const cy = Math.round(centers[c].y);
    const y0 = Math.max(by0, cy - radius);
    const y1 = Math.min(by1, cy + radius);
    const x0 = Math.max(bx0, cx - radius);
    const x1 = Math.min(bx1, cx + radius);

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const dySq = dy * dy;
      const localRow = (y - by0) * bw;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dySq > rSq) continue;
        const localIdx = localRow + (x - bx0);
        if (visited[localIdx]) continue;
        visited[localIdx] = 1;
        queue[qTail++] = localIdx;

        const p = (y * w + x) * 4;
        sumR += data[p];
        sumG += data[p + 1];
        sumB += data[p + 2];
        seedCount++;
      }
    }
  }

  if (seedCount === 0) {
    return { width: w, height: h, data: out };
  }

  const meanR = sumR / seedCount;
  const meanG = sumG / seedCount;
  const meanB = sumB / seedCount;

  // Measure internal color variation of the painted seed area so textured regions grow naturally
  let varSum = 0;
  for (let i = 0; i < qTail; i++) {
    const localIdx = queue[i];
    const lx = localIdx % bw;
    const ly = (localIdx - lx) / bw;
    const p = ((by0 + ly) * w + (bx0 + lx)) * 4;
    varSum += perceptualDistSq(data[p], data[p + 1], data[p + 2], meanR, meanG, meanB);
  }
  const seedStd = Math.sqrt(varSum / seedCount);

  // Adaptive color threshold (matches seed color) and edge barrier (stops at crisp boundaries)
  const baseThresh = (sensitivity / 100) * 145;
  const colorThresh = Math.min(185, baseThresh + Math.min(28, seedStd * 0.65));
  const colorThreshSq = colorThresh * colorThresh;
  const stepEdgeThresh = Math.max(14, baseThresh * 0.55);
  const stepEdgeThreshSq = stepEdgeThresh * stepEdgeThresh;

  const targetVal = mode === 'subtract' ? 0 : 255;

  // Mark direct brush seeds immediately
  for (let i = 0; i < qTail; i++) {
    const localIdx = queue[i];
    const lx = localIdx % bw;
    const ly = (localIdx - lx) / bw;
    out[(by0 + ly) * w + (bx0 + lx)] = targetVal;
  }

  // Gradient-gated BFS region growing
  while (qHead < qTail) {
    const localIdx = queue[qHead++];
    const lx = localIdx % bw;
    const ly = (localIdx - lx) / bw;
    const gx = bx0 + lx;
    const gy = by0 + ly;
    const pCur = (gy * w + gx) * 4;
    const cr = data[pCur];
    const cg = data[pCur + 1];
    const cb = data[pCur + 2];

    // Check 4-connected neighbors
    if (lx > 0) {
      const nLocal = localIdx - 1;
      if (!visited[nLocal]) {
        const pN = pCur - 4;
        const nr = data[pN];
        const ng = data[pN + 1];
        const nb = data[pN + 2];
        if (
          perceptualDistSq(nr, ng, nb, meanR, meanG, meanB) <= colorThreshSq &&
          perceptualDistSq(nr, ng, nb, cr, cg, cb) <= stepEdgeThreshSq
        ) {
          visited[nLocal] = 1;
          out[gy * w + gx - 1] = targetVal;
          queue[qTail++] = nLocal;
        }
      }
    }
    if (lx + 1 < bw) {
      const nLocal = localIdx + 1;
      if (!visited[nLocal]) {
        const pN = pCur + 4;
        const nr = data[pN];
        const ng = data[pN + 1];
        const nb = data[pN + 2];
        if (
          perceptualDistSq(nr, ng, nb, meanR, meanG, meanB) <= colorThreshSq &&
          perceptualDistSq(nr, ng, nb, cr, cg, cb) <= stepEdgeThreshSq
        ) {
          visited[nLocal] = 1;
          out[gy * w + gx + 1] = targetVal;
          queue[qTail++] = nLocal;
        }
      }
    }
    if (ly > 0) {
      const nLocal = localIdx - bw;
      if (!visited[nLocal]) {
        const pN = ((gy - 1) * w + gx) * 4;
        const nr = data[pN];
        const ng = data[pN + 1];
        const nb = data[pN + 2];
        if (
          perceptualDistSq(nr, ng, nb, meanR, meanG, meanB) <= colorThreshSq &&
          perceptualDistSq(nr, ng, nb, cr, cg, cb) <= stepEdgeThreshSq
        ) {
          visited[nLocal] = 1;
          out[(gy - 1) * w + gx] = targetVal;
          queue[qTail++] = nLocal;
        }
      }
    }
    if (ly + 1 < bh) {
      const nLocal = localIdx + bw;
      if (!visited[nLocal]) {
        const pN = ((gy + 1) * w + gx) * 4;
        const nr = data[pN];
        const ng = data[pN + 1];
        const nb = data[pN + 2];
        if (
          perceptualDistSq(nr, ng, nb, meanR, meanG, meanB) <= colorThreshSq &&
          perceptualDistSq(nr, ng, nb, cr, cg, cb) <= stepEdgeThreshSq
        ) {
          visited[nLocal] = 1;
          out[(gy + 1) * w + gx] = targetVal;
          queue[qTail++] = nLocal;
        }
      }
    }
  }

  return { width: w, height: h, data: out };
}
