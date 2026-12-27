import type { RawBitmap } from './resample';
import { warpPerspective, type Point2D } from './homography';
import { boxFilterFloat } from './matting';
import { jsPDF } from 'jspdf';

export type DocumentAspectPreset =
  | 'auto'
  | 'a4'
  | 'us-letter'
  | 'receipt'
  | 'whiteboard'
  | 'business-card';

export type DocumentScanMode =
  | 'original'
  | 'whiteboard'
  | 'receipt-bw'
  | 'magic-color';

export interface AspectPresetInfo {
  id: DocumentAspectPreset;
  label: string;
  shortLabel: string;
  aspectRatio: number | null; // width / height in natural orientation
}

export const DOCUMENT_ASPECT_PRESETS: AspectPresetInfo[] = [
  { id: 'auto', label: 'Auto (True Shape)', shortLabel: 'Auto', aspectRatio: null },
  { id: 'a4', label: 'A4 Page', shortLabel: 'A4', aspectRatio: 210 / 297 },
  { id: 'us-letter', label: 'US Letter', shortLabel: 'US Letter', aspectRatio: 8.5 / 11 },
  { id: 'receipt', label: 'Long Receipt', shortLabel: 'Receipt', aspectRatio: 0.44 },
  { id: 'whiteboard', label: 'Whiteboard 16:9', shortLabel: '16:9 Board', aspectRatio: 16 / 9 },
  { id: 'business-card', label: 'Business Card', shortLabel: 'Card', aspectRatio: 3.5 / 2 },
];

export interface QuadEstimate {
  width: number;
  height: number;
  aspectRatio: number;
}

export interface DetectedQuadResult {
  corners: [Point2D, Point2D, Point2D, Point2D]; // normalized [TL, TR, BR, BL] in 0..1
  confidence: 'high' | 'medium' | 'low';
}

export interface FlattenOptions {
  preset: DocumentAspectPreset;
  mode: DocumentScanMode;
  /** 0..1 cleanup intensity (default 0.65). */
  strength?: number;
  /** Maximum output dimension in pixels (default 1400). */
  maxSide?: number;
  sampling?: 'bicubic' | 'bilinear';
}

export interface FlattenedDocumentResult {
  bitmap: RawBitmap;
  width: number;
  height: number;
  aspectRatio: number;
}

export interface PdfPageInput {
  dataUrl: string;
  width: number;
  height: number;
  imageType?: 'PNG' | 'JPEG';
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Estimates the true flattened rectangle aspect ratio and output dimensions from
 * 4 perspective corner pins [TL, TR, BR, BL] in source pixel coordinates.
 * Uses projective camera-plane aspect ratio estimation (Zhang & He 2007) when
 * well-conditioned, with a safe geometric edge-length blend so near-rectangles
 * and extreme angles never diverge.
 */
export function estimateQuadOutputSize(
  srcWidth: number,
  srcHeight: number,
  pixelQuad: [Point2D, Point2D, Point2D, Point2D],
  preset: DocumentAspectPreset = 'auto',
  maxSide = 1400
): QuadEstimate {
  const [tl, tr, br, bl] = pixelQuad;
  const topLen = dist(tl, tr);
  const botLen = dist(bl, br);
  const leftLen = dist(tl, bl);
  const rightLen = dist(tr, br);

  const maxW = Math.max(16, topLen, botLen);
  const maxH = Math.max(16, leftLen, rightLen);
  const edgeAspect = clamp(maxW / maxH, 0.22, 4.5);

  let estimatedAspect = edgeAspect;

  if (preset === 'auto') {
    // Projective aspect ratio refinement using principal point at image center
    const u0 = srcWidth * 0.5;
    const v0 = srcHeight * 0.5;
    const m1x = tl.x - u0;
    const m1y = tl.y - v0;
    const m2x = tr.x - u0;
    const m2y = tr.y - v0;
    const m3x = bl.x - u0;
    const m3y = bl.y - v0;
    const m4x = br.x - u0;
    const m4y = br.y - v0;

    // Cross-product projective ratios k2, k3 (Zhang & He, "Whiteboard It!")
    const denom = (m2x - m4x) * (m3y - m4y) - (m2y - m4y) * (m3x - m4x);
    if (Math.abs(denom) > 1e-3) {
      const k2 = ((m1x - m4x) * (m3y - m4y) - (m1y - m4y) * (m3x - m4x)) / denom;
      const k3 = ((m2x - m4x) * (m1y - m4y) - (m2y - m4y) * (m1x - m4x)) / denom;
      const d23 = (k2 - 1) * (k3 - 1);
      if (Math.abs(d23) > 1e-3) {
        const f2Num =
          -((k2 * m2x - m1x) * (k3 * m3x - m1x) + (k2 * m2y - m1y) * (k3 * m3y - m1y));
        const f2 = f2Num / d23;
        if (Number.isFinite(f2) && f2 > 100 && f2 < (srcWidth + srcHeight) * (srcWidth + srcHeight) * 20) {
          const wSq =
            (k2 * m2x - m1x) ** 2 + (k2 * m2y - m1y) ** 2 + (k2 - 1) ** 2 * f2;
          const hSq =
            (k3 * m3x - m1x) ** 2 + (k3 * m3y - m1y) ** 2 + (k3 - 1) ** 2 * f2;
          if (wSq > 1e-3 && hSq > 1e-3) {
            const projAr = Math.sqrt(wSq / hSq);
            if (Number.isFinite(projAr) && projAr > 0.2 && projAr < 5) {
              // Keep within reasonable bounds around edge-length aspect ratio
              estimatedAspect = clamp(projAr, edgeAspect * 0.65, edgeAspect * 1.55);
            }
          }
        }
      }
    }
  } else {
    const info = DOCUMENT_ASPECT_PRESETS.find((p) => p.id === preset);
    if (info && info.aspectRatio !== null) {
      let ar = info.aspectRatio;
      // Auto-orient A4 / US Letter / Business Card if the quad is clearly rotated 90°
      if (preset === 'a4' || preset === 'us-letter') {
        ar = edgeAspect > 1.08 ? 1 / ar : ar;
      } else if (preset === 'business-card') {
        ar = edgeAspect < 0.85 ? 1 / ar : ar;
      }
      estimatedAspect = ar;
    }
  }

  // Choose natural pixel resolution scaled to maxSide without inflating tiny crops excessively
  const targetMax = Math.max(64, Math.min(maxSide, Math.round(Math.max(maxW, maxH) * 1.15)));
  const clampedMax = Math.max(240, targetMax);

  let width: number;
  let height: number;
  if (estimatedAspect >= 1) {
    width = Math.min(maxSide, clampedMax);
    height = Math.max(64, Math.round(width / estimatedAspect));
  } else {
    height = Math.min(maxSide, clampedMax);
    width = Math.max(64, Math.round(height * estimatedAspect));
  }

  return {
    width,
    height,
    aspectRatio: width / height,
  };
}

// ============================================================================
// 1-Click Auto-Find Corners (Downscaled Sobel + Otsu + Border-Contrast Quad)
// ============================================================================

function computeOtsuThreshold(values: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) hist[values[i]]++;
  const total = values.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let bestT = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      bestT = t;
    }
  }
  return bestT;
}

function quadArea(q: [Point2D, Point2D, Point2D, Point2D]): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function isConvexQuad(q: [Point2D, Point2D, Point2D, Point2D]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

function extractQuadFromMask(mask: Uint8Array, w: number, h: number): [Point2D, Point2D, Point2D, Point2D] | null {
  // Find largest 4-connected foreground component so stray noise pixels don't hijack corners
  const visited = new Uint8Array(w * h);
  let bestPixels: number[] = [];
  const queue = new Int32Array(w * h);

  for (let idx = 0; idx < w * h; idx++) {
    if (mask[idx] === 0 || visited[idx]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    visited[idx] = 1;
    const comp: number[] = [];

    while (head < tail) {
      const cur = queue[head++];
      comp.push(cur);
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (cx > 0 && mask[cur - 1] && !visited[cur - 1]) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (cx + 1 < w && mask[cur + 1] && !visited[cur + 1]) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (cy > 0 && mask[cur - w] && !visited[cur - w]) {
        visited[cur - w] = 1;
        queue[tail++] = cur - w;
      }
      if (cy + 1 < h && mask[cur + w] && !visited[cur + w]) {
        visited[cur + w] = 1;
        queue[tail++] = cur + w;
      }
    }

    if (comp.length > bestPixels.length) {
      bestPixels = comp;
    }
  }

  if (bestPixels.length < w * h * 0.04) return null;

  // Compute extreme corners on the dominant component:
  // TL minimizes x + y, BR maximizes x + y, TR maximizes x - y, BL minimizes x - y
  let tlX = 0, tlY = 0, tlScore = Infinity;
  let brX = 0, brY = 0, brScore = -Infinity;
  let trX = 0, trY = 0, trScore = -Infinity;
  let blX = 0, blY = 0, blScore = Infinity;

  for (let i = 0; i < bestPixels.length; i++) {
    const p = bestPixels[i];
    const x = p % w;
    const y = (p - x) / w;
    const sum = x + y;
    const diff = x - y;
    if (sum < tlScore) {
      tlScore = sum;
      tlX = x;
      tlY = y;
    }
    if (sum > brScore) {
      brScore = sum;
      brX = x;
      brY = y;
    }
    if (diff > trScore) {
      trScore = diff;
      trX = x;
      trY = y;
    }
    if (diff < blScore) {
      blScore = diff;
      blX = x;
      blY = y;
    }
  }

  const quad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: tlX / (w - 1), y: tlY / (h - 1) },
    { x: trX / (w - 1), y: trY / (h - 1) },
    { x: brX / (w - 1), y: brY / (h - 1) },
    { x: blX / (w - 1), y: blY / (h - 1) },
  ];

  const area = quadArea(quad);
  if (area < 0.08 || area > 0.97 || !isConvexQuad(quad)) return null;
  return quad;
}

/**
 * Automatically locates the 4 corners [TL, TR, BR, BL] (normalized 0..1) of a whiteboard,
 * receipt, or paper page on a contrasting backdrop using downscaled border-contrast Otsu
 * segmentation + Sobel edge verification.
 */
export function detectDocumentQuad(src: RawBitmap): DetectedQuadResult {
  const fallback: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0.1, y: 0.1 },
    { x: 0.9, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ];

  const maxSide = 180;
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const w = Math.max(24, Math.round(src.width * scale));
  const h = Math.max(24, Math.round(src.height * scale));
  const len = w * h;

  const rCh = new Float32Array(len);
  const gCh = new Float32Array(len);
  const bCh = new Float32Array(len);
  const gray = new Float32Array(len);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y + 0.5) * (src.height / h)));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x + 0.5) * (src.width / w)));
      const p = (sy * src.width + sx) * 4;
      const idx = y * w + x;
      const r = src.data[p];
      const g = src.data[p + 1];
      const b = src.data[p + 2];
      rCh[idx] = r;
      gCh[idx] = g;
      bCh[idx] = b;
      gray[idx] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }

  // Smooth slightly to reduce desk/paper grain noise
  const smoothR = boxFilterFloat(rCh, w, h, 2);
  const smoothG = boxFilterFloat(gCh, w, h, 2);
  const smoothB = boxFilterFloat(bCh, w, h, 2);
  const smoothGray = boxFilterFloat(gray, w, h, 1);

  // Estimate exterior backdrop color from outer 2px border ring
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < 2 || x >= w - 2 || y < 2 || y >= h - 2) {
        const idx = y * w + x;
        bgR += smoothR[idx];
        bgG += smoothG[idx];
        bgB += smoothB[idx];
        bgCount++;
      }
    }
  }
  bgR /= Math.max(1, bgCount);
  bgG /= Math.max(1, bgCount);
  bgB /= Math.max(1, bgCount);

  // Strategy 1: Color-distance from border backdrop + Otsu threshold (ideal for white pages/boards on desks/walls)
  const distVals = new Uint8Array(len);
  let maxDist = 1;
  const rawDist = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const d = Math.hypot(smoothR[i] - bgR, smoothG[i] - bgG, smoothB[i] - bgB);
    rawDist[i] = d;
    if (d > maxDist) maxDist = d;
  }
  for (let i = 0; i < len; i++) {
    distVals[i] = Math.min(255, Math.round((rawDist[i] / maxDist) * 255));
  }

  if (maxDist > 30) {
    const otsuT = Math.max(24, computeOtsuThreshold(distVals));
    const mask = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      // Keep interior pixels that stand out from the backdrop
      mask[i] = distVals[i] >= otsuT ? 1 : 0;
    }
    const quad = extractQuadFromMask(mask, w, h);
    if (quad) {
      return { corners: quad, confidence: 'high' };
    }
  }

  // Strategy 2: Sobel edge magnitude + Otsu threshold (catches framed whiteboards on light walls)
  const edgeVals = new Uint8Array(len);
  let maxEdge = 1;
  const rawEdge = new Float32Array(len);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -smoothGray[i - w - 1] + smoothGray[i - w + 1] -
        2 * smoothGray[i - 1] + 2 * smoothGray[i + 1] -
        smoothGray[i + w - 1] + smoothGray[i + w + 1];
      const gy =
        -smoothGray[i - w - 1] - 2 * smoothGray[i - w] - smoothGray[i - w + 1] +
        smoothGray[i + w - 1] + 2 * smoothGray[i + w] + smoothGray[i + w + 1];
      const mag = Math.hypot(gx, gy);
      rawEdge[i] = mag;
      if (mag > maxEdge) maxEdge = mag;
    }
  }
  for (let i = 0; i < len; i++) {
    edgeVals[i] = Math.min(255, Math.round((rawEdge[i] / maxEdge) * 255));
  }
  const edgeT = Math.max(36, computeOtsuThreshold(edgeVals));
  const edgeMask = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    edgeMask[i] = edgeVals[i] >= edgeT ? 1 : 0;
  }
  // Dilate edges by 1px to connect perimeter contour
  const dilated = new Uint8Array(len);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (
        edgeMask[i] ||
        edgeMask[i - 1] ||
        edgeMask[i + 1] ||
        edgeMask[i - w] ||
        edgeMask[i + w]
      ) {
        dilated[i] = 1;
      }
    }
  }
  const edgeQuad = extractQuadFromMask(dilated, w, h);
  if (edgeQuad) {
    return { corners: edgeQuad, confidence: 'medium' };
  }

  return { corners: fallback, confidence: 'low' };
}

// ============================================================================
// 4 Deterministic Scan Cleanup Modes
// ============================================================================

/**
 * Whiteboard Clean:
 * Large-radius illumination division (`I / bg * 255`) using separable `boxFilterFloat`
 * to erase room shadows, warm lighting casts, and glare while keeping dry-erase
 * marker colors crisp and vivid on a clean white board.
 */
export function applyWhiteboardClean(src: RawBitmap, strength = 0.7): RawBitmap {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const s = clamp(strength, 0, 1);

  const rIn = new Float32Array(len);
  const gIn = new Float32Array(len);
  const bIn = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    rIn[i] = data[p];
    gIn[i] = data[p + 1];
    bIn[i] = data[p + 2];
  }

  // Two-pass large-radius separable box filter approximates a smooth Gaussian background illumination field
  const radius = Math.max(10, Math.round(Math.min(w, h) * 0.06));
  const bgR1 = boxFilterFloat(rIn, w, h, radius);
  const bgG1 = boxFilterFloat(gIn, w, h, radius);
  const bgB1 = boxFilterFloat(bIn, w, h, radius);

  // Suppress dark marker ink influence on the background estimate by replacing pixels
  // significantly darker than local mean with the local mean, then re-smoothing once.
  const liftR = new Float32Array(len);
  const liftG = new Float32Array(len);
  const liftB = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    liftR[i] = Math.max(rIn[i], bgR1[i]);
    liftG[i] = Math.max(gIn[i], bgG1[i]);
    liftB[i] = Math.max(bIn[i], bgB1[i]);
  }
  const bgR = boxFilterFloat(liftR, w, h, radius);
  const bgG = boxFilterFloat(liftG, w, h, radius);
  const bgB = boxFilterFloat(liftB, w, h, radius);

  const out = new Uint8ClampedArray(data.length);
  // White snap threshold scales with strength (higher strength -> whiter board)
  const whiteSnap = 250 - s * 28; // e.g. ~230 at strength 0.7
  const satBoost = 1 + s * 0.35;
  const inkDarken = 1 + s * 0.25;

  for (let i = 0; i < len; i++) {
    const p = i * 4;
    // Illumination division removes shadow ramps and color temperature casts
    let nr = (rIn[i] / Math.max(24, bgR[i])) * 255;
    let ng = (gIn[i] / Math.max(24, bgG[i])) * 255;
    let nb = (bIn[i] / Math.max(24, bgB[i])) * 255;

    // Stretch white-point gently so near-white board surfaces snap cleanly to #FFFFFF
    nr = clamp((nr / whiteSnap) * 255, 0, 255);
    ng = clamp((ng / whiteSnap) * 255, 0, 255);
    nb = clamp((nb / whiteSnap) * 255, 0, 255);

    // Boost marker ink contrast & vividness while keeping #FFFFFF untouched
    const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb;
    if (luma < 248) {
      // Deepen marker strokes slightly for crisp readability
      const darkFactor = 1 - ((248 - luma) / 248) * (inkDarken - 1) * 0.45;
      nr *= darkFactor;
      ng *= darkFactor;
      nb *= darkFactor;

      // Boost chroma so red/blue/green dry-erase markers pop!
      const newLuma = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      nr = newLuma + (nr - newLuma) * satBoost;
      ng = newLuma + (ng - newLuma) * satBoost;
      nb = newLuma + (nb - newLuma) * satBoost;
    }

    out[p] = clamp(Math.round(nr), 0, 255);
    out[p + 1] = clamp(Math.round(ng), 0, 255);
    out[p + 2] = clamp(Math.round(nb), 0, 255);
    out[p + 3] = data[p + 3];
  }

  return { width: w, height: h, data: out };
}

/**
 * Crisp Receipt (B&W):
 * Integral-image Bradley local adaptive thresholding that wipes out crumpled paper
 * shadows and turns receipt text into sharp black ink on pure #FFFFFF paper.
 */
export function applyBradleyReceiptBw(src: RawBitmap, strength = 0.65): RawBitmap {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const s = clamp(strength, 0, 1);

  const gray = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  // 2D Float64 integral image (size (w+1) x (h+1)) for exact O(1) local sums
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const intRow = (y + 1) * stride;
    const prevIntRow = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += gray[rowOff + x];
      integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
    }
  }

  // Bradley adaptive window half-size (~1/16 of smaller dimension)
  const halfWin = Math.max(8, Math.round(Math.min(w, h) / 16));
  // Higher strength picks up fainter thermal receipt text (smaller t)
  const t = 0.20 - s * 0.11; // ~0.128 at strength 0.65 (range 0.09..0.20)
  const minDrop = 14 - s * 6; // avoids speckling on clean uniform paper

  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - halfWin);
    const y2 = Math.min(h - 1, y + halfWin);
    const r1 = y1 * stride;
    const r2 = (y2 + 1) * stride;

    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - halfWin);
      const x2 = Math.min(w - 1, x + halfWin);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[r2 + x2 + 1] -
        integral[r1 + x2 + 1] -
        integral[r2 + x1] +
        integral[r1 + x1];
      const localMean = sum / count;
      const val = gray[y * w + x];

      const thresh = Math.min(localMean * (1 - t), localMean - minDrop);
      const p = (y * w + x) * 4;
      // Crisp binary ink vs spotless white paper (with 3-level soft edge to avoid jaggedness)
      let outVal: number;
      if (val <= thresh - 2) {
        outVal = 14; // rich crisp print black
      } else if (val >= thresh + 2) {
        outVal = 255; // pure #FFFFFF paper
      } else {
        const frac = (val - (thresh - 2)) / 4;
        outVal = Math.round(14 + frac * (255 - 14));
      }

      out[p] = outVal;
      out[p + 1] = outVal;
      out[p + 2] = outVal;
      out[p + 3] = data[p + 3];
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Magic Document Color:
 * Illumination normalization + soft white-point paper clamp + unsharp-mask clarity boost
 * so color handouts, forms, stamps, and book pages look like a crisp flatbed color scan.
 */
export function applyMagicDocumentColor(src: RawBitmap, strength = 0.65): RawBitmap {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const s = clamp(strength, 0, 1);

  const rIn = new Float32Array(len);
  const gIn = new Float32Array(len);
  const bIn = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    rIn[i] = data[p];
    gIn[i] = data[p + 1];
    bIn[i] = data[p + 2];
  }

  const radius = Math.max(12, Math.round(Math.min(w, h) * 0.08));
  const bgR = boxFilterFloat(rIn, w, h, radius);
  const bgG = boxFilterFloat(gIn, w, h, radius);
  const bgB = boxFilterFloat(bIn, w, h, radius);

  // Subtle unsharp mask for crisp text clarity
  const blurR = boxFilterFloat(rIn, w, h, 2);
  const blurG = boxFilterFloat(gIn, w, h, 2);
  const blurB = boxFilterFloat(bIn, w, h, 2);

  const normMix = 0.55 + s * 0.35; // 55%..90% illumination flattening
  const whitePoint = 250 - s * 22;
  const blackPoint = s * 16;
  const clarity = 0.35 + s * 0.45;
  const range = Math.max(1, whitePoint - blackPoint);

  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    const divR = (rIn[i] / Math.max(28, bgR[i])) * 245;
    const divG = (gIn[i] / Math.max(28, bgG[i])) * 245;
    const divB = (bIn[i] / Math.max(28, bgB[i])) * 245;

    let r = rIn[i] * (1 - normMix) + divR * normMix + (rIn[i] - blurR[i]) * clarity;
    let g = gIn[i] * (1 - normMix) + divG * normMix + (gIn[i] - blurG[i]) * clarity;
    let b = bIn[i] * (1 - normMix) + divB * normMix + (bIn[i] - blurB[i]) * clarity;

    r = ((r - blackPoint) / range) * 255;
    g = ((g - blackPoint) / range) * 255;
    b = ((b - blackPoint) / range) * 255;

    out[p] = clamp(Math.round(r), 0, 255);
    out[p + 1] = clamp(Math.round(g), 0, 255);
    out[p + 2] = clamp(Math.round(b), 0, 255);
    out[p + 3] = data[p + 3];
  }

  return { width: w, height: h, data: out };
}

export function applyScanMode(
  src: RawBitmap,
  mode: DocumentScanMode,
  strength = 0.65
): RawBitmap {
  if (mode === 'original') {
    return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  }
  if (mode === 'whiteboard') {
    return applyWhiteboardClean(src, strength);
  }
  if (mode === 'receipt-bw') {
    return applyBradleyReceiptBw(src, strength);
  }
  return applyMagicDocumentColor(src, strength);
}

/**
 * End-to-end document flatten & scan cleanup pipeline:
 * 1) Estimates natural output size (or applies preset ratio)
 * 2) Warps the 4-corner quad flat via bicubic projective homography
 * 3) Applies the selected scan enhancement mode
 */
export function flattenAndEnhanceDocument(
  src: RawBitmap,
  normalizedQuad: [Point2D, Point2D, Point2D, Point2D],
  options: FlattenOptions
): FlattenedDocumentResult {
  const pixelQuad = normalizedQuad.map((p) => ({
    x: clamp(p.x, 0, 1) * (src.width - 1),
    y: clamp(p.y, 0, 1) * (src.height - 1),
  })) as [Point2D, Point2D, Point2D, Point2D];

  const est = estimateQuadOutputSize(
    src.width,
    src.height,
    pixelQuad,
    options.preset,
    options.maxSide ?? 1400
  );

  const dstQuad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: est.width - 1, y: 0 },
    { x: est.width - 1, y: est.height - 1 },
    { x: 0, y: est.height - 1 },
  ];

  const warped = warpPerspective(
    src,
    pixelQuad,
    dstQuad,
    est.width,
    est.height,
    options.sampling ?? 'bicubic'
  );

  const enhanced = applyScanMode(warped, options.mode, options.strength ?? 0.65);

  return {
    bitmap: enhanced,
    width: est.width,
    height: est.height,
    aspectRatio: est.aspectRatio,
  };
}

/**
 * Combines 1 or more flattened scan pages into a single multi-page PDF using jsPDF.
 */
export function buildMultiPagePdf(pages: PdfPageInput[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build PDF with zero pages');
  }

  const pageSizePt = (w: number, h: number): { ptW: number; ptH: number; orientation: 'landscape' | 'portrait' } => {
    const orientation = w >= h ? 'landscape' : 'portrait';
    // Fit nicely inside Letter/A4 scale (~595pt short side) while preserving exact page aspect
    const scale = Math.min(72 / 96, 842 / Math.max(1, Math.max(w, h)));
    const ptW = Math.max(144, Math.round(w * scale));
    const ptH = Math.max(144, Math.round(h * scale));
    return { ptW, ptH, orientation };
  };

  const first = pageSizePt(pages[0].width, pages[0].height);
  const doc = new jsPDF({
    orientation: first.orientation,
    unit: 'pt',
    format: [first.ptW, first.ptH],
  });
  doc.addImage(pages[0].dataUrl, pages[0].imageType ?? 'PNG', 0, 0, first.ptW, first.ptH);

  for (let i = 1; i < pages.length; i++) {
    const sz = pageSizePt(pages[i].width, pages[i].height);
    doc.addPage([sz.ptW, sz.ptH], sz.orientation);
    doc.addImage(pages[i].dataUrl, pages[i].imageType ?? 'PNG', 0, 0, sz.ptW, sz.ptH);
  }

  return new Uint8Array(doc.output('arraybuffer'));
}
