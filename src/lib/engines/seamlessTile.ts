import { boxFilterFloat } from './matting';
import { inpaintPatchExemplar, inpaintTelea } from './inpainting';
import { resampleBilinear, type RawBitmap } from './resample';

export type TilePreviewMode = 'grid' | 'half-drop' | 'half-brick' | 'mirror';

export type SeamRepairMode =
  | 'hermite-blend'
  | 'lighting-equalize'
  | 'seam-heal'
  | 'mirror-tile'
  | 'auto-fix';

export interface SeamAnalysis {
  /** Overall 0..100 seamless continuity score (100 = invisible seam). */
  score: number;
  /** Left-to-Right border continuity score (0..100). */
  horizontalScore: number;
  /** Top-to-Bottom border continuity score (0..100). */
  verticalScore: number;
  /** Mean RGB color difference across Left/Right edges (0..255). */
  meanHorizontalRgbJump: number;
  /** Mean RGB color difference across Top/Bottom edges (0..255). */
  meanVerticalRgbJump: number;
  /** Mean 1st-derivative gradient jump across Left/Right edges (0..255). */
  meanHorizontalGradJump: number;
  /** Mean 1st-derivative gradient jump across Top/Bottom edges (0..255). */
  meanVerticalGradJump: number;
  /** Per-row normalized mismatch intensity [0..1] along the Left/Right seam (length = height). */
  leftRightProfile: Float32Array;
  /** Per-column normalized mismatch intensity [0..1] along the Top/Bottom seam (length = width). */
  topBottomProfile: Float32Array;
  /** Visual RGBA mismatch heatmap matching tile dimensions. */
  heatmap: RawBitmap;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function positiveMod(value: number, mod: number): number {
  const m = value % mod;
  return m < 0 ? m + mod : m;
}

function smoothstep(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

/**
 * Wraps a tile toroidally so destination (x, y) reads from ((x + ox) % w, (y + oy) % h).
 * Defaults to an exact 50% toroidal wrap so outer seams move right to the center.
 */
export function toroidalOffset(
  src: RawBitmap,
  offsetX = Math.floor(src.width / 2),
  offsetY = Math.floor(src.height / 2)
): RawBitmap {
  const { width: w, height: h, data } = src;
  const out = new Uint8ClampedArray(data.length);
  if (w <= 0 || h <= 0) return { width: w, height: h, data: out };

  const ox = positiveMod(Math.round(offsetX), w);
  const oy = positiveMod(Math.round(offsetY), h);

  for (let y = 0; y < h; y++) {
    const sy = (y + oy) % h;
    const dstRow = y * w * 4;
    const srcRow = sy * w * 4;
    for (let x = 0; x < w; x++) {
      const sx = (x + ox) % w;
      const d = dstRow + x * 4;
      const s = srcRow + sx * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Exact inverse of default 50% toroidalOffset (handles both even and odd dimensions).
 */
export function toroidalUnshift(src: RawBitmap): RawBitmap {
  const ox = src.width - Math.floor(src.width / 2);
  const oy = src.height - Math.floor(src.height / 2);
  return toroidalOffset(src, ox, oy);
}

function diffToScore(effectiveDiff: number): number {
  if (effectiveDiff <= 0.001) return 100;
  const raw = 100 * Math.exp(-effectiveDiff / 40);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

function heatmapColor(intensity: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, intensity));
  if (t < 0.35) {
    const u = t / 0.35;
    // Mint green -> warm yellow
    return [
      Math.round(87 + (255 - 87) * u),
      Math.round(204 + (210 - 204) * u),
      Math.round(153 + (63 - 153) * u),
    ];
  }
  const u = (t - 0.35) / 0.65;
  // Warm yellow -> bright coral red
  return [
    255,
    Math.round(210 + (48 - 210) * u),
    Math.round(63 + (80 - 63) * u),
  ];
}

/**
 * Evaluates quantitative seam continuity (0..100) comparing RGB L2 jumps
 * and 1st-derivative gradient discontinuities across Left<->Right and Top<->Bottom edges.
 */
export function analyzeSeamContinuity(src: RawBitmap): SeamAnalysis {
  const { width: w, height: h, data } = src;
  const leftRightProfile = new Float32Array(h);
  const topBottomProfile = new Float32Array(w);
  const heatData = new Uint8ClampedArray(w * h * 4);

  if (w < 2 || h < 2) {
    return {
      score: 100,
      horizontalScore: 100,
      verticalScore: 100,
      meanHorizontalRgbJump: 0,
      meanVerticalRgbJump: 0,
      meanHorizontalGradJump: 0,
      meanVerticalGradJump: 0,
      leftRightProfile,
      topBottomProfile,
      heatmap: { width: w, height: h, data: heatData },
    };
  }

  const invSqrt3 = 1 / Math.sqrt(3);
  let sumHRgb = 0;
  let sumHGrad = 0;

  // Compare Left (x=0) <-> Right (x=w-1)
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    const iL = rowOff;
    const iR = rowOff + (w - 1) * 4;
    const dr = data[iL] - data[iR];
    const dg = data[iL + 1] - data[iR + 1];
    const db = data[iL + 2] - data[iR + 2];
    const rgbJump = Math.sqrt(dr * dr + dg * dg + db * db) * invSqrt3;

    let gradJump = rgbJump;
    if (w >= 4) {
      const iL1 = rowOff + 4;
      const iR1 = rowOff + (w - 2) * 4;
      // Expected slope across seam based on interior slopes on both sides
      const expR = 0.5 * (data[iL1] - data[iL] + (data[iR] - data[iR1]));
      const expG = 0.5 * (data[iL1 + 1] - data[iL + 1] + (data[iR + 1] - data[iR1 + 1]));
      const expB = 0.5 * (data[iL1 + 2] - data[iL + 2] + (data[iR + 2] - data[iR1 + 2]));
      const gdr = dr - expR;
      const gdg = dg - expG;
      const gdb = db - expB;
      gradJump = Math.sqrt(gdr * gdr + gdg * gdg + gdb * gdb) * invSqrt3;
    }

    sumHRgb += rgbJump;
    sumHGrad += gradJump;
    const combined = 0.68 * rgbJump + 0.32 * gradJump;
    leftRightProfile[y] = Math.min(1, combined / 80);
  }

  let sumVRgb = 0;
  let sumVGrad = 0;

  // Compare Top (y=0) <-> Bottom (y=h-1)
  for (let x = 0; x < w; x++) {
    const iT = x * 4;
    const iB = ((h - 1) * w + x) * 4;
    const dr = data[iT] - data[iB];
    const dg = data[iT + 1] - data[iB + 1];
    const db = data[iT + 2] - data[iB + 2];
    const rgbJump = Math.sqrt(dr * dr + dg * dg + db * db) * invSqrt3;

    let gradJump = rgbJump;
    if (h >= 4) {
      const iT1 = (w + x) * 4;
      const iB1 = ((h - 2) * w + x) * 4;
      const expR = 0.5 * (data[iT1] - data[iT] + (data[iB] - data[iB1]));
      const expG = 0.5 * (data[iT1 + 1] - data[iT + 1] + (data[iB + 1] - data[iB1 + 1]));
      const expB = 0.5 * (data[iT1 + 2] - data[iT + 2] + (data[iB + 2] - data[iB1 + 2]));
      const gdr = dr - expR;
      const gdg = dg - expG;
      const gdb = db - expB;
      gradJump = Math.sqrt(gdr * gdr + gdg * gdg + gdb * gdb) * invSqrt3;
    }

    sumVRgb += rgbJump;
    sumVGrad += gradJump;
    const combined = 0.68 * rgbJump + 0.32 * gradJump;
    topBottomProfile[x] = Math.min(1, combined / 80);
  }

  const meanHorizontalRgbJump = sumHRgb / h;
  const meanHorizontalGradJump = sumHGrad / h;
  const meanVerticalRgbJump = sumVRgb / w;
  const meanVerticalGradJump = sumVGrad / w;

  const hEffective = 0.68 * meanHorizontalRgbJump + 0.32 * meanHorizontalGradJump;
  const vEffective = 0.68 * meanVerticalRgbJump + 0.32 * meanVerticalGradJump;
  const combinedEffective =
    0.7 * (0.5 * (hEffective + vEffective)) + 0.3 * Math.max(hEffective, vEffective);

  const horizontalScore = diffToScore(hEffective);
  const verticalScore = diffToScore(vEffective);
  const score = diffToScore(combinedEffective);

  // Build border mismatch heatmap overlay
  const band = Math.max(4, Math.min(26, Math.round(Math.min(w, h) * 0.075)));
  for (let y = 0; y < h; y++) {
    const distY = Math.min(y, h - 1 - y);
    const falloffY = distY < band ? 1 - distY / band : 0;
    for (let x = 0; x < w; x++) {
      const distX = Math.min(x, w - 1 - x);
      const falloffX = distX < band ? 1 - distX / band : 0;
      if (falloffX <= 0 && falloffY <= 0) continue;

      const hInt = falloffX > 0 ? leftRightProfile[y] * falloffX : 0;
      const vInt = falloffY > 0 ? topBottomProfile[x] * falloffY : 0;
      const intensity = Math.max(hInt, vInt);
      if (intensity <= 0.015) continue;

      const [r, g, b] = heatmapColor(Math.max(leftRightProfile[y] * (falloffX > 0 ? 1 : 0), topBottomProfile[x] * (falloffY > 0 ? 1 : 0)));
      const idx = (y * w + x) * 4;
      heatData[idx] = r;
      heatData[idx + 1] = g;
      heatData[idx + 2] = b;
      heatData[idx + 3] = clampByte(Math.min(0.88, intensity * 1.15) * 255);
    }
  }

  return {
    score,
    horizontalScore,
    verticalScore,
    meanHorizontalRgbJump,
    meanVerticalRgbJump,
    meanHorizontalGradJump,
    meanVerticalGradJump,
    leftRightProfile,
    topBottomProfile,
    heatmap: { width: w, height: h, data: heatData },
  };
}

/**
 * Mode 1: Hermite Cross-Fade Overlap.
 * Expands the tile by the overlap margin and smoothly cross-fades opposite strips
 * with C1-continuous Hermite smoothstep weights so both the outer borders and inner
 * blend transitions remain seamless at exact original dimensions.
 */
export function repairHermiteCrossFade(src: RawBitmap, overlapPercent = 18): RawBitmap {
  const { width: w, height: h } = src;
  if (w < 4 || h < 4) {
    return { width: w, height: h, data: new Uint8ClampedArray(src.data) };
  }

  const pct = Math.max(5, Math.min(30, overlapPercent));
  const mx = Math.max(2, Math.min(Math.floor(w * 0.45), Math.round((w * pct) / 100)));
  const my = Math.max(2, Math.min(Math.floor(h * 0.45), Math.round((h * pct) / 100)));

  const expW = w + mx;
  const expH = h + my;
  const expanded = resampleBilinear(src, expW, expH);

  // Horizontal seamless overlap: expW x expH -> w x expH
  const horizData = new Uint8ClampedArray(w * expH * 4);
  for (let y = 0; y < expH; y++) {
    const srcRow = y * expW * 4;
    const dstRow = y * w * 4;
    for (let x = 0; x < w; x++) {
      const d = dstRow + x * 4;
      if (x < mx) {
        const alpha = smoothstep((x + 0.5) / mx);
        const sA = srcRow + (w + x) * 4;
        const sB = srcRow + x * 4;
        horizData[d] = clampByte(expanded.data[sA] * (1 - alpha) + expanded.data[sB] * alpha);
        horizData[d + 1] = clampByte(expanded.data[sA + 1] * (1 - alpha) + expanded.data[sB + 1] * alpha);
        horizData[d + 2] = clampByte(expanded.data[sA + 2] * (1 - alpha) + expanded.data[sB + 2] * alpha);
        horizData[d + 3] = clampByte(expanded.data[sA + 3] * (1 - alpha) + expanded.data[sB + 3] * alpha);
      } else {
        const s = srcRow + x * 4;
        horizData[d] = expanded.data[s];
        horizData[d + 1] = expanded.data[s + 1];
        horizData[d + 2] = expanded.data[s + 2];
        horizData[d + 3] = expanded.data[s + 3];
      }
    }
  }

  // Vertical seamless overlap: w x expH -> w x h
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const dstRow = y * w * 4;
    if (y < my) {
      const alpha = smoothstep((y + 0.5) / my);
      const rowA = (h + y) * w * 4;
      const rowB = y * w * 4;
      for (let x = 0; x < w; x++) {
        const off = x * 4;
        const d = dstRow + off;
        const sA = rowA + off;
        const sB = rowB + off;
        out[d] = clampByte(horizData[sA] * (1 - alpha) + horizData[sB] * alpha);
        out[d + 1] = clampByte(horizData[sA + 1] * (1 - alpha) + horizData[sB + 1] * alpha);
        out[d + 2] = clampByte(horizData[sA + 2] * (1 - alpha) + horizData[sB + 2] * alpha);
        out[d + 3] = clampByte(horizData[sA + 3] * (1 - alpha) + horizData[sB + 3] * alpha);
      }
    } else {
      const srcRow = y * w * 4;
      out.set(horizData.subarray(srcRow, srcRow + w * 4), dstRow);
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Mode 2: Lighting Equalizer.
 * Uses separable boxFilterFloat from matting.ts (2 passes for smooth Gaussian-like illumination)
 * to subtract uneven illumination gradients and restore uniform global channel means while
 * keeping crisp fine texture details intact.
 */
export function equalizeTileLighting(
  src: RawBitmap,
  strength = 0.85,
  radiusRatio = 0.16
): RawBitmap {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const clampedStrength = Math.max(0, Math.min(1, strength));
  if (len === 0 || clampedStrength <= 0) {
    return { width: w, height: h, data: new Uint8ClampedArray(data) };
  }

  const r = Math.max(2, Math.min(120, Math.round(Math.min(w, h) * radiusRatio)));
  const rChan = new Float32Array(len);
  const gChan = new Float32Array(len);
  const bChan = new Float32Array(len);

  let meanR = 0;
  let meanG = 0;
  let meanB = 0;
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    const rv = data[p];
    const gv = data[p + 1];
    const bv = data[p + 2];
    rChan[i] = rv;
    gChan[i] = gv;
    bChan[i] = bv;
    meanR += rv;
    meanG += gv;
    meanB += bv;
  }
  meanR /= len;
  meanG /= len;
  meanB /= len;

  const tmp = new Float32Array(len);
  const illumR = new Float32Array(len);
  const illumG = new Float32Array(len);
  const illumB = new Float32Array(len);

  // Two separable box-filter passes approximate a smooth wide Gaussian illumination map
  boxFilterFloat(rChan, w, h, r, tmp);
  boxFilterFloat(tmp, w, h, r, illumR);

  boxFilterFloat(gChan, w, h, r, tmp);
  boxFilterFloat(tmp, w, h, r, illumG);

  boxFilterFloat(bChan, w, h, r, tmp);
  boxFilterFloat(tmp, w, h, r, illumB);

  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    out[p] = clampByte(rChan[i] - clampedStrength * (illumR[i] - meanR));
    out[p + 1] = clampByte(gChan[i] - clampedStrength * (illumG[i] - meanG));
    out[p + 2] = clampByte(bChan[i] - clampedStrength * (illumB[i] - meanB));
    out[p + 3] = data[p + 3];
  }

  return { width: w, height: h, data: out };
}

function extractCrop(src: RawBitmap, x0: number, y0: number, cw: number, ch: number): RawBitmap {
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const sStart = ((y0 + y) * src.width + x0) * 4;
    out.set(src.data.subarray(sStart, sStart + cw * 4), y * cw * 4);
  }
  return { width: cw, height: ch, data: out };
}

function blitCrop(dst: RawBitmap, patch: RawBitmap, x0: number, y0: number): void {
  for (let y = 0; y < patch.height; y++) {
    const dStart = ((y0 + y) * dst.width + x0) * 4;
    const pStart = y * patch.width * 4;
    dst.data.set(patch.data.subarray(pStart, pStart + patch.width * 4), dStart);
  }
}

/**
 * Mode 3: Center-Seam Texture Heal.
 * Shifts tile by 50% so outer seams move to center, inpaints the cross seam band
 * using Telea Fast Marching or Patch Exemplar synthesis from inpainting.ts,
 * then unshifts back to original alignment.
 */
export function repairCenterSeamHeal(
  src: RawBitmap,
  bandWidthPx = 8,
  method: 'telea' | 'patch' = 'telea'
): RawBitmap {
  const { width: w, height: h } = src;
  if (w < 12 || h < 12) {
    return { width: w, height: h, data: new Uint8ClampedArray(src.data) };
  }

  const shifted = toroidalOffset(src);
  const cx = w - Math.floor(w / 2);
  const cy = h - Math.floor(h / 2);
  const halfBand = Math.max(2, Math.min(Math.floor(Math.min(w, h) * 0.12), Math.round(bandWidthPx / 2)));

  if (method === 'telea') {
    const mask = new Uint8Array(w * h);
    const xMin = Math.max(0, cx - halfBand);
    const xMax = Math.min(w - 1, cx + halfBand - 1);
    const yMin = Math.max(0, cy - halfBand);
    const yMax = Math.min(h - 1, cy + halfBand - 1);

    for (let y = 0; y < h; y++) {
      const row = y * w;
      if (y >= yMin && y <= yMax) {
        mask.fill(255, row, row + w);
      } else {
        for (let x = xMin; x <= xMax; x++) {
          mask[row + x] = 255;
        }
      }
    }

    const healed = inpaintTelea(shifted, mask, Math.min(9, halfBand + 3));
    return toroidalUnshift(healed);
  }

  // Patch Exemplar mode: run locally in focused strip windows along both seams
  // so exemplar search stays tightly matched to local texture and runs fast on any resolution.
  const work: RawBitmap = { width: w, height: h, data: new Uint8ClampedArray(shifted.data) };
  const patchRadius = Math.max(3, Math.min(5, Math.round(halfBand * 0.7)));
  const margin = Math.max(20, halfBand + patchRadius * 5);

  // Vertical seam strip in chunks
  const vX0 = Math.max(0, cx - margin);
  const vX1 = Math.min(w, cx + margin);
  const vW = vX1 - vX0;
  const chunkSpan = 160;
  for (let y0 = 0; y0 < h; y0 += chunkSpan) {
    const y1 = Math.min(h, y0 + chunkSpan);
    const ch = y1 - y0;
    const sub = extractCrop(work, vX0, y0, vW, ch);
    const subMask = new Uint8Array(vW * ch);
    const localCx = cx - vX0;
    const mx0 = Math.max(0, localCx - halfBand);
    const mx1 = Math.min(vW - 1, localCx + halfBand - 1);
    for (let y = 0; y < ch; y++) {
      for (let x = mx0; x <= mx1; x++) {
        subMask[y * vW + x] = 255;
      }
    }
    const healedSub = inpaintPatchExemplar(sub, subMask, patchRadius);
    blitCrop(work, healedSub, vX0, y0);
  }

  // Horizontal seam strip in chunks
  const hY0 = Math.max(0, cy - margin);
  const hY1 = Math.min(h, cy + margin);
  const hH = hY1 - hY0;
  for (let x0 = 0; x0 < w; x0 += chunkSpan) {
    const x1 = Math.min(w, x0 + chunkSpan);
    const cw = x1 - x0;
    const sub = extractCrop(work, x0, hY0, cw, hH);
    const subMask = new Uint8Array(cw * hH);
    const localCy = cy - hY0;
    const my0 = Math.max(0, localCy - halfBand);
    const my1 = Math.min(hH - 1, localCy + halfBand - 1);
    for (let y = my0; y <= my1; y++) {
      subMask.fill(255, y * cw, y * cw + cw);
    }
    const healedSub = inpaintPatchExemplar(sub, subMask, patchRadius);
    blitCrop(work, healedSub, x0, hY0);
  }

  return toroidalUnshift(work);
}

/**
 * Mode 4: 2x2 Mirror Tile.
 * Mirrors horizontally and vertically into a 4-quadrant symmetric tile guaranteed
 * to score 100/100 on seam continuity.
 */
export function makeMirrorTile(src: RawBitmap, preserveSize = false): RawBitmap {
  const quad = preserveSize
    ? resampleBilinear(src, Math.max(1, Math.floor(src.width / 2)), Math.max(1, Math.floor(src.height / 2)))
    : src;
  const qw = quad.width;
  const qh = quad.height;
  const outW = qw * 2;
  const outH = qh * 2;
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < qh; y++) {
    const mirY = outH - 1 - y;
    for (let x = 0; x < qw; x++) {
      const mirX = outW - 1 - x;
      const s = (y * qw + x) * 4;
      const r = quad.data[s];
      const g = quad.data[s + 1];
      const b = quad.data[s + 2];
      const a = quad.data[s + 3];

      const targets = [
        (y * outW + x) * 4,
        (y * outW + mirX) * 4,
        (mirY * outW + x) * 4,
        (mirY * outW + mirX) * 4,
      ];
      for (const t of targets) {
        out[t] = r;
        out[t + 1] = g;
        out[t + 2] = b;
        out[t + 3] = a;
      }
    }
  }

  return { width: outW, height: outH, data: out };
}

/**
 * Deterministic 1-click Auto Fix combining illumination flattening + Hermite cross-fade overlap.
 */
export function autoFixSeamlessTile(
  src: RawBitmap,
  options: { overlapPercent?: number; lightingStrength?: number } = {}
): RawBitmap {
  const { overlapPercent = 18, lightingStrength = 0.85 } = options;
  const leveled = equalizeTileLighting(src, lightingStrength);
  return repairHermiteCrossFade(leveled, overlapPercent);
}

/**
 * Generates a rich, realistic non-seamless textured tile sample with a clear diagonal
 * lighting gradient and non-wrapping edges so users immediately see the seam score
 * jump from low (~30-50) to ~95-100 when they apply a fix.
 */
export function createSampleNonSeamlessTile(size = 360): RawBitmap {
  const w = size;
  const h = size;
  const data = new Uint8ClampedArray(w * h * 4);

  // Deterministic pseudo-noise helper
  const hash2 = (ix: number, iy: number) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);

      // Non-integer frequencies ensure clear edge phase mismatch
      const weaveX = Math.sin(nx * Math.PI * 17.3 + ny * 2.1) * 14;
      const weaveY = Math.cos(ny * Math.PI * 13.7 - nx * 1.8) * 12;
      const grain = (hash2(Math.floor(x / 2), Math.floor(y / 2)) - 0.5) * 16;

      // Pebble / stone-tile warmth with subtle color patches
      const patch = Math.sin(nx * 5.2 + 0.4) * Math.cos(ny * 4.7 + 0.9) * 18;

      // Strong directional studio lamp lighting gradient (bright top-left -> shaded bottom-right)
      const lighting = 52 * (1 - nx) + 44 * (1 - ny) - 48;

      // Extra visible right/bottom border shadow like a real cropped photo
      const borderShade =
        (nx > 0.88 ? -24 * ((nx - 0.88) / 0.12) : 0) +
        (ny > 0.88 ? -20 * ((ny - 0.88) / 0.12) : 0);

      // Decorative terracotta ceramic motif that doesn't wrap at edges
      const cx = (nx - 0.36) * 2.2;
      const cy = (ny - 0.42) * 2.2;
      const ring = Math.exp(-Math.pow(Math.hypot(cx, cy) - 0.48, 2) * 90) * 28;

      const baseR = 194 + lighting + borderShade + weaveX * 0.6 + patch + grain + ring * 0.9;
      const baseG = 132 + lighting * 0.92 + borderShade + weaveY * 0.6 + patch * 0.4 + grain - ring * 0.35;
      const baseB = 104 + lighting * 0.82 + borderShade - weaveX * 0.3 - patch * 0.5 + grain * 0.8 + ring * 0.5;

      const idx = (y * w + x) * 4;
      data[idx] = clampByte(baseR);
      data[idx + 1] = clampByte(baseG);
      data[idx + 2] = clampByte(baseB);
      data[idx + 3] = 255;
    }
  }

  return { width: w, height: h, data };
}
