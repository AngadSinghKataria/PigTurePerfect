import type { RawBitmap } from '../../engines/resample';
import type { SelectionMask } from '../../engines/selection';

export interface RgbColorSample {
  r: number;
  g: number;
  b: number;
}

export interface ColorRangeOptions {
  /** Positive colors to select (picked with main or '+' eyedropper) */
  samples: ReadonlyArray<RgbColorSample>;
  /** Optional negative colors to exclude (picked with '-' eyedropper) */
  excludeSamples?: ReadonlyArray<RgbColorSample>;
  /** Color spread fuzziness 0..200 (default 45) */
  fuzziness: number;
  /** Invert resulting mask */
  invert?: boolean;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Samples the average RGB color in a small square patch around (x, y)
 * so noisy photo pixels give a clean eyedropper swatch.
 */
export function sampleAverageColor(
  src: RawBitmap,
  x: number,
  y: number,
  sampleRadius = 2
): RgbColorSample {
  const { width: w, height: h, data } = src;
  const cx = Math.max(0, Math.min(w - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(h - 1, Math.round(y)));
  const r = Math.max(0, Math.round(sampleRadius));

  const x0 = Math.max(0, cx - r);
  const x1 = Math.min(w - 1, cx + r);
  const y0 = Math.max(0, cy - r);
  const y1 = Math.min(h - 1, cy + r);

  let sr = 0;
  let sg = 0;
  let sb = 0;
  let cnt = 0;

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const p = (py * w + px) * 4;
      sr += data[p];
      sg += data[p + 1];
      sb += data[p + 2];
      cnt++;
    }
  }

  return {
    r: Math.round(sr / Math.max(1, cnt)),
    g: Math.round(sg / Math.max(1, cnt)),
    b: Math.round(sb / Math.max(1, cnt)),
  };
}

/**
 * Builds a smooth anti-aliased selection mask matching one or more sampled colors
 * with Photoshop-style Fuzziness falloff and optional negative '-' eyedropper exclusions.
 */
export function buildColorRangeSelection(
  src: RawBitmap,
  options: ColorRangeOptions
): SelectionMask {
  const { width: w, height: h, data } = src;
  const len = w * h;
  const out = new Uint8Array(len);

  const samples = options.samples;
  if (samples.length === 0) {
    if (options.invert) out.fill(255);
    return { width: w, height: h, data: out };
  }

  const exclude = options.excludeSamples ?? [];
  const fuzz = Math.max(0, Math.min(200, options.fuzziness));
  const invert = Boolean(options.invert);

  // Perceptual RGB distance in [0..255]:
  // coreRadius = fully selected (255), outerRadius = fades smoothly to 0
  const coreRadius = fuzz * 0.62;
  const outerRadius = fuzz === 0 ? 1.5 : Math.max(coreRadius + 6, fuzz * 1.45);
  const exclCore = Math.max(4, fuzz * 0.45);
  const exclOuter = Math.max(exclCore + 8, fuzz * 1.15);

  const posCount = samples.length;
  const negCount = exclude.length;

  for (let i = 0; i < len; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];

    let minPosSq = Infinity;
    for (let s = 0; s < posCount; s++) {
      const dr = r - samples[s].r;
      const dg = g - samples[s].g;
      const db = b - samples[s].b;
      const dSq = (2 * dr * dr + 4 * dg * dg + 3 * db * db) / 9;
      if (dSq < minPosSq) minPosSq = dSq;
    }

    const distPos = Math.sqrt(minPosSq);
    let alpha = 0;
    if (distPos <= coreRadius) {
      alpha = 1;
    } else if (distPos < outerRadius) {
      alpha = 1 - smoothstep(coreRadius, outerRadius, distPos);
    }

    if (alpha > 0 && negCount > 0) {
      let minNegSq = Infinity;
      for (let e = 0; e < negCount; e++) {
        const dr = r - exclude[e].r;
        const dg = g - exclude[e].g;
        const db = b - exclude[e].b;
        const dSq = (2 * dr * dr + 4 * dg * dg + 3 * db * db) / 9;
        if (dSq < minNegSq) minNegSq = dSq;
      }
      const distNeg = Math.sqrt(minNegSq);
      if (distNeg < exclOuter) {
        // Relative competition ensures '-' exclude samples carve out unwanted shades
        // without wiping out pixels closer to a positively picked sample.
        const dominance = distNeg / (distPos + distNeg + 1e-4);
        const keepFactor = smoothstep(0.32, 0.62, dominance);
        const distFade = distNeg <= exclCore ? 0 : smoothstep(exclCore, exclOuter, distNeg);
        alpha *= Math.max(keepFactor, distFade);
      }
    }

    if (invert) alpha = 1 - alpha;
    out[i] = alpha <= 0 ? 0 : alpha >= 1 ? 255 : Math.round(alpha * 255);
  }

  return { width: w, height: h, data: out };
}
