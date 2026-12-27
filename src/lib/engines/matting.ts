import type { RawBitmap } from './resample';

/**
 * Exact O(N) separable sliding-window box filter over a single-channel Float32Array
 * using Float64 prefix sums to prevent floating-point drift at any radius.
 */
export function boxFilterFloat(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
  out?: Float32Array
): Float32Array {
  const r = Math.max(0, Math.round(radius));
  const len = width * height;
  const dst = out && out.length === len ? out : new Float32Array(len);
  if (r === 0 || width <= 0 || height <= 0) {
    dst.set(src);
    return dst;
  }

  const tmp = new Float32Array(len);
  const rowPrefix = new Float64Array(width + 1);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    rowPrefix[0] = 0;
    for (let x = 0; x < width; x++) {
      rowPrefix[x + 1] = rowPrefix[x] + src[rowOff + x];
    }
    for (let x = 0; x < width; x++) {
      const x0 = x - r > 0 ? x - r : 0;
      const x1 = x + r < width - 1 ? x + r : width - 1;
      tmp[rowOff + x] = (rowPrefix[x1 + 1] - rowPrefix[x0]) / (x1 - x0 + 1);
    }
  }

  // Vertical pass
  const colPrefix = new Float64Array(height + 1);
  for (let x = 0; x < width; x++) {
    colPrefix[0] = 0;
    for (let y = 0; y < height; y++) {
      colPrefix[y + 1] = colPrefix[y] + tmp[y * width + x];
    }
    for (let y = 0; y < height; y++) {
      const y0 = y - r > 0 ? y - r : 0;
      const y1 = y + r < height - 1 ? y + r : height - 1;
      dst[y * width + x] = (colPrefix[y1 + 1] - colPrefix[y0]) / (y1 - y0 + 1);
    }
  }

  return dst;
}

/**
 * Bilinearly resamples a single-channel Float32Array mask from (srcW, srcH) to (dstW, dstH).
 */
export function resampleFloatChannelBilinear(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  if (srcW === dstW && srcH === dstH) {
    return new Float32Array(src);
  }
  const dst = new Float32Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, sy - y0));
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const dstRow = y * dstW;

    for (let x = 0; x < dstW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));

      const v00 = src[row0 + x0];
      const v10 = src[row0 + x1];
      const v01 = src[row1 + x0];
      const v11 = src[row1 + x1];

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      dst[dstRow + x] = top + (bot - top) * fy;
    }
  }
  return dst;
}

function downsampleRgbChannels(
  src: RawBitmap,
  dstW: number,
  dstH: number
): { r: Float32Array; g: Float32Array; b: Float32Array } {
  const { width: srcW, height: srcH, data } = src;
  const len = dstW * dstH;
  const r = new Float32Array(len);
  const g = new Float32Array(len);
  const b = new Float32Array(len);

  if (srcW === dstW && srcH === dstH) {
    const inv = 1 / 255;
    for (let i = 0; i < len; i++) {
      const p = i * 4;
      r[i] = data[p] * inv;
      g[i] = data[p + 1] * inv;
      b[i] = data[p + 2] * inv;
    }
    return { r, g, b };
  }

  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  const inv = 1 / 255;

  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, sy - y0));

    for (let x = 0; x < dstW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));

      const p00 = (y0 * srcW + x0) * 4;
      const p10 = (y0 * srcW + x1) * 4;
      const p01 = (y1 * srcW + x0) * 4;
      const p11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const idx = y * dstW + x;
      r[idx] = (data[p00] * w00 + data[p10] * w10 + data[p01] * w01 + data[p11] * w11) * inv;
      g[idx] = (data[p00 + 1] * w00 + data[p10 + 1] * w10 + data[p01 + 1] * w01 + data[p11 + 1] * w11) * inv;
      b[idx] = (data[p00 + 2] * w00 + data[p10 + 2] * w10 + data[p01 + 2] * w01 + data[p11 + 2] * w11) * inv;
    }
  }
  return { r, g, b };
}

export interface GuidedFilterOptions {
  /** Filter window radius in source pixels (default scales with image resolution, ~4..12px). */
  radius?: number;
  /** Regularization epsilon (default 1e-4 for crisp hair/edge locking). */
  eps?: number;
  /** Working resolution cap for Fast Guided Filter coefficient estimation (default 1024px). */
  maxWorkSide?: number;
  /** Keep deep confident interior foreground and exterior background strictly intact (default true). */
  preserveInteriors?: boolean;
}

/**
 * Full-Resolution Fast Color Guided Filter (He et al. 2013; He & Sun 2015).
 * Refines a neural alpha matte using the full-resolution RGB source image as guidance
 * so hair strands, fur, glass, and sharp object boundaries lock cleanly to true image edges.
 */
export function guidedFilterAlpha(
  src: RawBitmap,
  rawAlpha: Float32Array,
  options: GuidedFilterOptions = {}
): Float32Array {
  const { width: w, height: h, data } = src;
  const fullLen = w * h;
  if (rawAlpha.length !== fullLen) {
    throw new Error(`guidedFilterAlpha: mask length (${rawAlpha.length}) !== width*height (${fullLen})`);
  }

  const maxSide = Math.max(w, h);
  const defaultRadius = Math.max(4, Math.min(12, Math.round(maxSide / 140)));
  const fullRadius = Math.max(1, Math.round(options.radius ?? defaultRadius));
  const eps = options.eps ?? 1e-4;
  const maxWorkSide = options.maxWorkSide ?? 1024;
  const preserveInteriors = options.preserveInteriors ?? true;

  const scale = maxSide > maxWorkSide ? maxWorkSide / maxSide : 1;
  const sw = Math.max(1, Math.round(w * scale));
  const sh = Math.max(1, Math.round(h * scale));
  const r = Math.max(1, Math.round(fullRadius * scale));
  const slen = sw * sh;

  const { r: Ir, g: Ig, b: Ib } = downsampleRgbChannels(src, sw, sh);
  const p = scale < 1 ? resampleFloatChannelBilinear(rawAlpha, w, h, sw, sh) : rawAlpha;

  const meanR = boxFilterFloat(Ir, sw, sh, r);
  const meanG = boxFilterFloat(Ig, sw, sh, r);
  const meanB = boxFilterFloat(Ib, sw, sh, r);
  const meanP = boxFilterFloat(p, sw, sh, r);

  const prod = new Float32Array(slen);

  // Cov(I, p)
  for (let i = 0; i < slen; i++) prod[i] = Ir[i] * p[i];
  const covRP = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) covRP[i] -= meanR[i] * meanP[i];

  for (let i = 0; i < slen; i++) prod[i] = Ig[i] * p[i];
  const covGP = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) covGP[i] -= meanG[i] * meanP[i];

  for (let i = 0; i < slen; i++) prod[i] = Ib[i] * p[i];
  const covBP = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) covBP[i] -= meanB[i] * meanP[i];

  // Symmetric 3x3 covariance Sigma + eps * I
  for (let i = 0; i < slen; i++) prod[i] = Ir[i] * Ir[i];
  const varRR = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) varRR[i] = varRR[i] - meanR[i] * meanR[i] + eps;

  for (let i = 0; i < slen; i++) prod[i] = Ir[i] * Ig[i];
  const varRG = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) varRG[i] -= meanR[i] * meanG[i];

  for (let i = 0; i < slen; i++) prod[i] = Ir[i] * Ib[i];
  const varRB = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) varRB[i] -= meanR[i] * meanB[i];

  for (let i = 0; i < slen; i++) prod[i] = Ig[i] * Ig[i];
  const varGG = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) varGG[i] = varGG[i] - meanG[i] * meanG[i] + eps;

  for (let i = 0; i < slen; i++) prod[i] = Ig[i] * Ib[i];
  const varGB = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) varGB[i] -= meanG[i] * meanB[i];

  for (let i = 0; i < slen; i++) prod[i] = Ib[i] * Ib[i];
  const varBB = boxFilterFloat(prod, sw, sh, r);
  for (let i = 0; i < slen; i++) varBB[i] = varBB[i] - meanB[i] * meanB[i] + eps;

  const aR = new Float32Array(slen);
  const aG = new Float32Array(slen);
  const aB = new Float32Array(slen);
  const bCoef = new Float32Array(slen);

  for (let i = 0; i < slen; i++) {
    const srr = varRR[i];
    const srg = varRG[i];
    const srb = varRB[i];
    const sgg = varGG[i];
    const sgb = varGB[i];
    const sbb = varBB[i];

    const c00 = sgg * sbb - sgb * sgb;
    const c01 = sgb * srb - srg * sbb;
    const c02 = srg * sgb - sgg * srb;
    const c11 = srr * sbb - srb * srb;
    const c12 = srb * srg - srr * sgb;
    const c22 = srr * sgg - srg * srg;

    const det = srr * c00 + srg * c01 + srb * c02;
    const invDet = det > 1e-12 ? 1 / det : 0;

    const cr = covRP[i];
    const cg = covGP[i];
    const cb = covBP[i];

    const ar = (c00 * cr + c01 * cg + c02 * cb) * invDet;
    const ag = (c01 * cr + c11 * cg + c12 * cb) * invDet;
    const ab = (c02 * cr + c12 * cg + c22 * cb) * invDet;

    aR[i] = ar;
    aG[i] = ag;
    aB[i] = ab;
    bCoef[i] = meanP[i] - ar * meanR[i] - ag * meanG[i] - ab * meanB[i];
  }

  let meanAR = boxFilterFloat(aR, sw, sh, r);
  let meanAG = boxFilterFloat(aG, sw, sh, r);
  let meanAB = boxFilterFloat(aB, sw, sh, r);
  let meanBCoef = boxFilterFloat(bCoef, sw, sh, r);

  if (scale < 1) {
    meanAR = resampleFloatChannelBilinear(meanAR, sw, sh, w, h);
    meanAG = resampleFloatChannelBilinear(meanAG, sw, sh, w, h);
    meanAB = resampleFloatChannelBilinear(meanAB, sw, sh, w, h);
    meanBCoef = resampleFloatChannelBilinear(meanBCoef, sw, sh, w, h);
  }

  // Evaluate linear model against FULL-RESOLUTION RGB pixels
  const q = new Float32Array(fullLen);
  const inv255 = 1 / 255;
  for (let i = 0; i < fullLen; i++) {
    const p4 = i * 4;
    const val =
      meanAR[i] * (data[p4] * inv255) +
      meanAG[i] * (data[p4 + 1] * inv255) +
      meanAB[i] * (data[p4 + 2] * inv255) +
      meanBCoef[i];
    q[i] = val < 0 ? 0 : val > 1 ? 1 : val;
  }

  if (!preserveInteriors) {
    return q;
  }

  // Trimap-aware blending: apply guided refinement along boundary/hair transition band,
  // preserving deep confident interior foreground and exterior background cleanly.
  const bandR = Math.max(4, Math.round(fullRadius * 1.4));
  const localAlphaMean = boxFilterFloat(rawAlpha, w, h, bandR);
  for (let i = 0; i < fullLen; i++) {
    const raw = rawAlpha[i];
    const lm = localAlphaMean[i];
    if (raw > 0.992 && lm > 0.985) {
      q[i] = raw;
    } else if (raw < 0.008 && lm < 0.015) {
      q[i] = raw;
    }
  }

  return q;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Multi-scale premultiplied color diffusion over a confidence weight field.
 * Estimates clean foreground (or background) colors across both fine edges (2px)
 * and wide wispy hair/fur regions (up to ~40px) in O(N) time.
 */
function diffuseColorField(
  data: Uint8ClampedArray,
  weights: Float32Array,
  width: number,
  height: number,
  radii: readonly number[]
): { r: Float32Array; g: Float32Array; b: Float32Array; conf: Float32Array } {
  const len = width * height;
  const wr = new Float32Array(len);
  const wg = new Float32Array(len);
  const wb = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const w = weights[i];
    if (w > 0) {
      const p = i * 4;
      wr[i] = data[p] * w;
      wg[i] = data[p + 1] * w;
      wb[i] = data[p + 2] * w;
    }
  }

  const outR = new Float32Array(len);
  const outG = new Float32Array(len);
  const outB = new Float32Array(len);
  const outConf = new Float32Array(len);

  const blurW = new Float32Array(len);
  const blurR = new Float32Array(len);
  const blurG = new Float32Array(len);
  const blurB = new Float32Array(len);

  for (const radius of radii) {
    boxFilterFloat(weights, width, height, radius, blurW);
    boxFilterFloat(wr, width, height, radius, blurR);
    boxFilterFloat(wg, width, height, radius, blurG);
    boxFilterFloat(wb, width, height, radius, blurB);

    for (let i = 0; i < len; i++) {
      // Fill pixels that do not yet have reliable support from a finer scale
      if (outConf[i] < 0.08 && blurW[i] > 1e-4) {
        const invW = 1 / blurW[i];
        const newConf = Math.min(1, blurW[i] * 6);
        const take = outConf[i] <= 1e-5 ? 1 : (newConf - outConf[i]) / Math.max(newConf, 1e-5);
        const blend = Math.max(0, Math.min(1, take));
        const rr = blurR[i] * invW;
        const gg = blurG[i] * invW;
        const bb = blurB[i] * invW;
        outR[i] = outR[i] * (1 - blend) + rr * blend;
        outG[i] = outG[i] * (1 - blend) + gg * blend;
        outB[i] = outB[i] * (1 - blend) + bb * blend;
        outConf[i] = Math.max(outConf[i], newConf);
      }
    }
  }

  return { r: outR, g: outG, b: outB, conf: outConf };
}

/**
 * True Foreground Color Decontamination (Color Unmixing / Defringing).
 *
 * For semi-transparent boundary pixels (0 < alpha < 0.99), raw RGB obeys:
 *   C = alpha * F + (1 - alpha) * B
 * which leaves visible colored background halos when placed over dark or contrasting backdrops.
 *
 * Estimates clean nearby foreground F_diff and background B_diff via multi-scale O(N) diffusion,
 * then recovers unmixed foreground RGB without alpha-division noise blowup:
 *   F_unmix = clamp(C + (1 - alpha) * (F_diff - B_diff), 0, 255)
 * smoothly transitioning to F_diff for faint hair/fur wisps (alpha < 0.35).
 */
export function decontaminateForeground(
  src: RawBitmap,
  alphaMask: Uint8Array,
  strength: number
): Uint8ClampedArray {
  const { width: w, height: h, data } = src;
  const out = new Uint8ClampedArray(data);
  const clampedStrength = Math.max(0, Math.min(1, strength));
  if (clampedStrength <= 0) {
    return out;
  }

  const len = w * h;
  let hasTransition = false;
  const fgWeights = new Float32Array(len);
  const bgWeights = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const a = alphaMask[i] / 255;
    if (a > 0.004 && a < 0.992) {
      hasTransition = true;
    }
    // Confident foreground weight (strongly prefers solid interior pixels >= 0.88,
    // with small non-zero cubic support for thin strands >= 0.45)
    if (a >= 0.88) {
      fgWeights[i] = 1;
    } else if (a > 0.45) {
      const t = (a - 0.45) / 0.43;
      fgWeights[i] = t * t * t * 0.25;
    }

    // Confident background weight (pixels <= 0.08)
    if (a <= 0.08) {
      bgWeights[i] = 1;
    } else if (a < 0.25) {
      const t = (0.25 - a) / 0.17;
      bgWeights[i] = t * t * 0.2;
    }
  }

  if (!hasTransition) {
    return out;
  }

  const scaleFactor = Math.max(0.6, Math.min(2, Math.max(w, h) / 960));
  const fgRadii = [
    Math.max(2, Math.round(2 * scaleFactor)),
    Math.max(5, Math.round(6 * scaleFactor)),
    Math.max(12, Math.round(16 * scaleFactor)),
    Math.max(28, Math.round(38 * scaleFactor)),
  ];
  const bgRadii = [
    Math.max(2, Math.round(2 * scaleFactor)),
    Math.max(6, Math.round(7 * scaleFactor)),
    Math.max(16, Math.round(20 * scaleFactor)),
  ];

  const fg = diffuseColorField(data, fgWeights, w, h, fgRadii);
  const bg = diffuseColorField(data, bgWeights, w, h, bgRadii);

  for (let i = 0; i < len; i++) {
    const aByte = alphaMask[i];
    if (aByte === 0 || aByte >= 253) continue;
    if (fg.conf[i] < 1e-3) continue;

    const a = aByte / 255;
    const invA = 1 - a;
    const p = i * 4;
    const cr = data[p];
    const cg = data[p + 1];
    const cb = data[p + 2];

    const fr = fg.r[i];
    const fgG = fg.g[i];
    const fb = fg.b[i];

    let targetR: number;
    let targetG: number;
    let targetB: number;

    if (bg.conf[i] >= 0.05) {
      // Exact halo-free color unmixing: C + (1 - alpha) * (F_diff - B_diff)
      const unmixR = Math.max(0, Math.min(255, cr + invA * (fr - bg.r[i])));
      const unmixG = Math.max(0, Math.min(255, cg + invA * (fgG - bg.g[i])));
      const unmixB = Math.max(0, Math.min(255, cb + invA * (fb - bg.b[i])));

      // For very translucent hair/fur wisps (alpha < 0.35), smoothly pull toward clean F_diff
      // so busy background texture noise does not bleed through.
      const lowMix = 1 - smoothstep(0.05, 0.35, a);
      targetR = unmixR * (1 - lowMix) + fr * lowMix;
      targetG = unmixG * (1 - lowMix) + fgG * lowMix;
      targetB = unmixB * (1 - lowMix) + fb * lowMix;
    } else {
      // Fallback when local background sample is unavailable: blend toward confident foreground
      targetR = cr * a + fr * invA;
      targetG = cg * a + fgG * invA;
      targetB = cb * a + fb * invA;
    }

    const eff = clampedStrength * Math.min(1, fg.conf[i] * 2);
    out[p] = Math.max(0, Math.min(255, Math.round(cr + (targetR - cr) * eff)));
    out[p + 1] = Math.max(0, Math.min(255, Math.round(cg + (targetG - cg) * eff)));
    out[p + 2] = Math.max(0, Math.min(255, Math.round(cb + (targetB - cb) * eff)));
  }

  return out;
}

/**
 * Converts a Float32 [0..1] alpha matte into a Uint8Array [0..255] mask.
 */
export function floatAlphaToUint8(alpha: Float32Array): Uint8Array {
  const out = new Uint8Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) {
    const v = alpha[i];
    out[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
  }
  return out;
}

/**
 * Converts a Uint8Array [0..255] mask into a Float32 [0..1] alpha matte.
 */
export function uint8AlphaToFloat(mask: Uint8Array): Float32Array {
  const out = new Float32Array(mask.length);
  const inv = 1 / 255;
  for (let i = 0; i < mask.length; i++) {
    out[i] = mask[i] * inv;
  }
  return out;
}
