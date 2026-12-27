import type { RawBitmap } from '../../engines/resample';
import {
  flattenLayerIdsBottomToTop,
  makeStudioId,
  type ColorProofingMode,
  type ColorReplacementRule,
  type Rect,
  type StudioDocument,
  type StudioLayerNode,
} from '../types';
import { registerWorkerTaskHandler } from '../worker/taskRunner';

export interface WcagContrastSummary {
  ratio: number;
  ratioLabel: string;
  fgLuminance: number;
  bgLuminance: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  aaaLarge: boolean;
  grade: 'AAA' | 'AA' | 'AA Large' | 'Fail';
  friendlySummary: string;
}

function rgbToHexLocal(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function relativeLuminanceLocal(r255: number, g255: number, b255: number): number {
  const chan = (v: number) => {
    const s = Math.max(0, Math.min(1, v / 255));
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(r255) + 0.7152 * chan(g255) + 0.0722 * chan(b255);
}

export function computeWcagContrastRatio(
  fgHex: string,
  bgHex: string,
  isLargeText = false
): WcagContrastSummary {
  const [fr, fg, fb] = parseHexRgb(fgHex);
  const [br, bg, bb] = parseHexRgb(bgHex);
  const fgLuminance = relativeLuminanceLocal(fr, fg, fb);
  const bgLuminance = relativeLuminanceLocal(br, bg, bb);
  const lighter = Math.max(fgLuminance, bgLuminance);
  const darker = Math.min(fgLuminance, bgLuminance);
  const ratio = (lighter + 0.05) / (darker + 0.05);

  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3.0;
  const aaaNormal = ratio >= 7.0;
  const aaaLarge = ratio >= 4.5;

  let grade: WcagContrastSummary['grade'];
  let friendlySummary: string;
  if (aaaNormal || (isLargeText && aaaLarge)) {
    grade = 'AAA';
    friendlySummary = 'Super crisp & easy to read!';
  } else if (aaNormal) {
    grade = 'AA';
    friendlySummary = 'Passes WCAG AA readability!';
  } else if (aaLarge) {
    grade = 'AA Large';
    friendlySummary = 'Good for big bold titles (AA Large)';
  } else {
    grade = 'Fail';
    friendlySummary = 'Hard to read — try higher contrast or an outline!';
  }

  return {
    ratio: Math.round(ratio * 100) / 100,
    ratioLabel: `${ratio.toFixed(2)}:1`,
    fgLuminance,
    bgLuminance,
    aaNormal,
    aaLarge,
    aaaNormal,
    aaaLarge,
    grade,
    friendlySummary,
  };
}

export function suggestAccessibleColor(bgHex: string): string {
  const darkInk = '#2B140E';
  const brightWhite = '#FFFFFF';
  const darkScore = computeWcagContrastRatio(darkInk, bgHex).ratio;
  const lightScore = computeWcagContrastRatio(brightWhite, bgHex).ratio;
  return darkScore >= lightScore ? darkInk : brightWhite;
}

export interface ExtractedSwatch {
  hex: string;
  rgb: [number, number, number];
  hsl: [number, number, number];
  percentage: number;
  name: string;
  cssVarName: string;
}

export interface CvdProfileMeta {
  id: ColorProofingMode;
  label: string;
  shortLabel: string;
  plainHint: string;
  prevalence: string;
}

export const CVD_PROFILES: ReadonlyArray<CvdProfileMeta> = [
  {
    id: 'none',
    label: 'Normal Vision',
    shortLabel: 'Normal',
    plainHint: 'Full original colors (no simulation)',
    prevalence: 'Standard',
  },
  {
    id: 'protanopia',
    label: 'Protanopia (Red-Blind)',
    shortLabel: 'Red-Blind',
    plainHint: 'Reds look darker and blend toward warm yellows/greens',
    prevalence: '~1% of men',
  },
  {
    id: 'deuteranopia',
    label: 'Deuteranopia (Green-Blind)',
    shortLabel: 'Green-Blind',
    plainHint: 'Most common red/green colorblindness — reds and greens merge',
    prevalence: '~1.1% of men',
  },
  {
    id: 'tritanopia',
    label: 'Tritanopia (Blue-Yellow)',
    shortLabel: 'Blue-Yellow',
    plainHint: 'Blues shift teal and yellows shift pink/neutral',
    prevalence: 'Rare (<0.01%)',
  },
  {
    id: 'achromatopsia',
    label: 'Achromatopsia (Monochrome)',
    shortLabel: 'Mono B&W',
    plainHint: 'Grayscale luminance-only check — great for checking contrast',
    prevalence: 'Very rare',
  },
];

// Linear-sRGB 3×3 row-major simulation matrices (Viénot 1999 / Brettel / Rec.709)
const CVD_MATRICES: Record<ColorProofingMode, readonly [
  number, number, number,
  number, number, number,
  number, number, number
]> = {
  none: [
    1, 0, 0,
    0, 1, 0,
    0, 0, 1,
  ],
  protanopia: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.011820, 0.042940, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.303900,
  ],
  achromatopsia: [
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
  ],
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const cl = clamp01(c);
  return cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
}

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [255, 255, 255];
}

export function rgbToHsl(r255: number, g255: number, b255: number): [number, number, number] {
  const r = clamp01(r255 / 255);
  const g = clamp01(g255 / 255);
  const b = clamp01(b255 / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  let h = 0;
  let s = 0;
  const d = max - min;
  if (d > 1e-6) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

export function hslToRgb(hDeg: number, sPct: number, lPct: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = clamp01(sPct / 100);
  const l = clamp01(lPct / 100);
  if (s <= 1e-6) {
    const v = clamp255(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    clamp255(hue2rgb(h + 1 / 3) * 255),
    clamp255(hue2rgb(h) * 255),
    clamp255(hue2rgb(h - 1 / 3) * 255),
  ];
}

/**
 * Generates a warm, plain-English color nickname for any RGB swatch.
 */
export function describeSwatchName(r: number, g: number, b: number): string {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (l >= 93 && s < 20) return 'Cream White';
  if (l <= 13) return 'Deep Espresso';
  if (s < 12) {
    if (l < 35) return 'Charcoal Slate';
    if (l < 65) return 'Warm Stone';
    return 'Soft Mist';
  }
  const tone = l < 32 ? 'Deep ' : l > 75 ? 'Pastel ' : '';
  if (h < 14 || h >= 345) return `${tone}Coral Red`;
  if (h < 38) return `${tone}Peach Orange`;
  if (h < 62) return `${tone}Buttercup Gold`;
  if (h < 95) return `${tone}Meadow Lime`;
  if (h < 155) return `${tone}Mint Green`;
  if (h < 192) return `${tone}Lagoon Teal`;
  if (h < 228) return `${tone}Sky Blue`;
  if (h < 262) return `${tone}Cobalt Blue`;
  if (h < 296) return `${tone}Lavender Purple`;
  return `${tone}Bubblegum Pink`;
}

/**
 * Perceptual Redmean RGB distance normalized to 0..1.
 */
export function perceptualRgbDistance01(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const d2 = (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
  // Max possible sqrt(d2) is ~764.83 for black vs white
  return Math.sqrt(d2) / 765;
}

/**
 * 1-Click Dominant Color Palette Extractor using deterministic k-means++ over
 * non-transparent pixels. Automatically subsamples large 4K canvases so it runs
 * in <15ms on-device or in the Transferable Web Worker.
 */
export function extractDominantPalette(
  bitmap: RawBitmap,
  colorCount = 6,
  maxSamples = 14000
): ExtractedSwatch[] {
  const kTarget = Math.max(2, Math.min(12, Math.round(colorCount)));
  const totalPixels = bitmap.width * bitmap.height;
  if (totalPixels === 0 || bitmap.data.length < 4) return [];

  const stride = Math.max(1, Math.floor(totalPixels / Math.max(1000, maxSamples)));
  const samplesR: number[] = [];
  const samplesG: number[] = [];
  const samplesB: number[] = [];

  for (let p = 0; p < totalPixels; p += stride) {
    const i = p * 4;
    if (bitmap.data[i + 3] < 24) continue;
    samplesR.push(bitmap.data[i]);
    samplesG.push(bitmap.data[i + 1]);
    samplesB.push(bitmap.data[i + 2]);
  }

  const n = samplesR.length;
  if (n === 0) return [];

  // Deterministic k-means++ initialization (farthest-point seeding for crisp separation)
  // First seed: median luminance pixel (deterministic, stable across runs)
  let firstIdx = 0;
  let bestSat = -1;
  for (let i = 0; i < n; i++) {
    const mx = Math.max(samplesR[i], samplesG[i], samplesB[i]);
    const mn = Math.min(samplesR[i], samplesG[i], samplesB[i]);
    const chroma = mx - mn;
    if (chroma > bestSat) {
      bestSat = chroma;
      firstIdx = i;
    }
  }

  const centers: Array<[number, number, number]> = [
    [samplesR[firstIdx], samplesG[firstIdx], samplesB[firstIdx]],
  ];

  const minDistSq = new Float32Array(n);
  minDistSq.fill(Infinity);

  while (centers.length < kTarget) {
    const last = centers[centers.length - 1];
    let farthestIdx = -1;
    let farthestDist = -1;
    for (let i = 0; i < n; i++) {
      const dr = samplesR[i] - last[0];
      const dg = samplesG[i] - last[1];
      const db = samplesB[i] - last[2];
      const d2 = dr * dr + dg * dg + db * db;
      if (d2 < minDistSq[i]) minDistSq[i] = d2;
      if (minDistSq[i] > farthestDist) {
        farthestDist = minDistSq[i];
        farthestIdx = i;
      }
    }
    if (farthestIdx < 0 || farthestDist < 12) break;
    centers.push([samplesR[farthestIdx], samplesG[farthestIdx], samplesB[farthestIdx]]);
  }

  const k = centers.length;
  const assignments = new Int32Array(n);
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);
  const counts = new Int32Array(k);

  for (let iter = 0; iter < 12; iter++) {
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    counts.fill(0);
    let changed = false;

    for (let i = 0; i < n; i++) {
      const r = samplesR[i];
      const g = samplesG[i];
      const b = samplesB[i];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const dr = r - centers[c][0];
        const dg = g - centers[c][1];
        const db = b - centers[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      if (assignments[i] !== bestC) {
        assignments[i] = bestC;
        changed = true;
      }
      sumR[bestC] += r;
      sumG[bestC] += g;
      sumB[bestC] += b;
      counts[bestC] += 1;
    }

    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        centers[c][0] = sumR[c] / counts[c];
        centers[c][1] = sumG[c] / counts[c];
        centers[c][2] = sumB[c] / counts[c];
      }
    }
    if (!changed && iter >= 2) break;
  }

  // Merge near-identical clusters (< 3% perceptual distance) and sort by dominance
  const rawClusters: Array<{ rgb: [number, number, number]; count: number }> = [];
  for (let c = 0; c < k; c++) {
    if (counts[c] === 0) continue;
    rawClusters.push({
      rgb: [clamp255(centers[c][0]), clamp255(centers[c][1]), clamp255(centers[c][2])],
      count: counts[c],
    });
  }
  rawClusters.sort((a, b) => b.count - a.count);

  const merged: Array<{ rgb: [number, number, number]; count: number }> = [];
  for (const cl of rawClusters) {
    const existing = merged.find(
      (m) =>
        perceptualRgbDistance01(m.rgb[0], m.rgb[1], m.rgb[2], cl.rgb[0], cl.rgb[1], cl.rgb[2]) <
        0.035
    );
    if (existing) {
      const tot = existing.count + cl.count;
      existing.rgb = [
        clamp255((existing.rgb[0] * existing.count + cl.rgb[0] * cl.count) / tot),
        clamp255((existing.rgb[1] * existing.count + cl.rgb[1] * cl.count) / tot),
        clamp255((existing.rgb[2] * existing.count + cl.rgb[2] * cl.count) / tot),
      ];
      existing.count = tot;
    } else {
      merged.push({ rgb: [...cl.rgb], count: cl.count });
    }
  }
  merged.sort((a, b) => b.count - a.count);

  const totalCount = merged.reduce((acc, m) => acc + m.count, 0) || 1;
  return merged.map((m, idx) => {
    const [r, g, b] = m.rgb;
    const hex = rgbToHexLocal(r, g, b);
    const hsl = rgbToHsl(r, g, b);
    const pct = Math.round((m.count / totalCount) * 1000) / 10;
    return {
      hex,
      rgb: [r, g, b],
      hsl,
      percentage: pct,
      name: describeSwatchName(r, g, b),
      cssVarName: `--pigture-color-${idx + 1}`,
    };
  });
}

export function formatPaletteCssVariables(
  swatches: ReadonlyArray<ExtractedSwatch>,
  prefix = 'pigture-color'
): string {
  const lines = swatches.map(
    (s, i) => `  --${prefix}-${i + 1}: ${s.hex}; /* ${s.name} (${s.percentage}%) */`
  );
  return `:root {\n${lines.join('\n')}\n}`;
}

export function formatPaletteHexList(swatches: ReadonlyArray<ExtractedSwatch>): string {
  return swatches.map((s) => s.hex).join(', ');
}

// =========================================================================
// Live Non-Destructive Color Replacement (CPU Reference + WebGL2 GPU Shader)
// =========================================================================

export function createColorReplacementRule(
  sourceHex: string,
  targetHex = '#38BDF8',
  tolerance = 28,
  softness = 22
): ColorReplacementRule {
  return {
    id: makeStudioId('cswap'),
    enabled: true,
    sourceHex: sourceHex.toUpperCase(),
    targetHex: targetHex.toUpperCase(),
    tolerance: Math.max(1, Math.min(100, Math.round(tolerance))),
    softness: Math.max(0, Math.min(100, Math.round(softness))),
    preserveLuminance: true,
  };
}

export function hasActiveColorReplacements(rules?: ReadonlyArray<ColorReplacementRule>): boolean {
  return Boolean(rules && rules.some((r) => r.enabled));
}

/**
 * Applies all enabled Live Non-Destructive Color Replacement rules to an RGBA
 * pixel buffer in-place. Preserves alpha and optionally preserves original
 * shading luminance for natural photo color swaps.
 */
export function applyColorReplacementsToRgba(
  data: Uint8ClampedArray,
  rules?: ReadonlyArray<ColorReplacementRule>
): void {
  if (!rules || rules.length === 0) return;
  const active = rules.filter((r) => r.enabled);
  if (active.length === 0) return;

  const prepared = active.map((rule) => {
    const src = parseHexRgb(rule.sourceHex);
    const dst = parseHexRgb(rule.targetHex);
    const srcHsl = rgbToHsl(src[0], src[1], src[2]);
    const dstHsl = rgbToHsl(dst[0], dst[1], dst[2]);
    const tol = (Math.max(1, Math.min(100, rule.tolerance)) / 100) * 0.68;
    const soft = (Math.max(0, Math.min(100, rule.softness)) / 100) * 0.42;
    return {
      src,
      dst,
      srcL: srcHsl[2],
      dstH: dstHsl[0],
      dstS: dstHsl[1],
      dstL: dstHsl[2],
      tol,
      soft,
      preserveLuminance: rule.preserveLuminance !== false,
    };
  });

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    for (let ri = 0; ri < prepared.length; ri++) {
      const rule = prepared[ri];
      const dist = perceptualRgbDistance01(r, g, b, rule.src[0], rule.src[1], rule.src[2]);
      let weight = 0;
      if (dist <= rule.tol) {
        weight = 1;
      } else if (rule.soft > 1e-5 && dist < rule.tol + rule.soft) {
        const t = 1 - (dist - rule.tol) / rule.soft;
        weight = t * t * (3 - 2 * t);
      }
      if (weight <= 0.0001) continue;

      let tr = rule.dst[0];
      let tg = rule.dst[1];
      let tb = rule.dst[2];
      if (rule.preserveLuminance) {
        const [, , pixL] = rgbToHsl(r, g, b);
        const lumaShift = (rule.dstL - rule.srcL) * 0.45;
        const nextL = Math.max(4, Math.min(96, pixL + lumaShift));
        [tr, tg, tb] = hslToRgb(rule.dstH, rule.dstS, nextL);
      }

      const inv = 1 - weight;
      r = clamp255(r * inv + tr * weight);
      g = clamp255(g * inv + tg * weight);
      b = clamp255(b * inv + tb * weight);
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

// =========================================================================
// Live Colorblindness (CVD) Simulator (Viewport-Only; Never Alters Exports)
// =========================================================================

export function getCvdMatrix(
  mode: ColorProofingMode
): readonly [number, number, number, number, number, number, number, number, number] {
  return CVD_MATRICES[mode] ?? CVD_MATRICES.none;
}

export function applyCvdMatrixToRgb(
  r255: number,
  g255: number,
  b255: number,
  mode: ColorProofingMode
): [number, number, number] {
  if (mode === 'none') return [clamp255(r255), clamp255(g255), clamp255(b255)];
  const m = getCvdMatrix(mode);
  const lr = srgbToLinear(clamp01(r255 / 255));
  const lg = srgbToLinear(clamp01(g255 / 255));
  const lb = srgbToLinear(clamp01(b255 / 255));
  const nr = m[0] * lr + m[1] * lg + m[2] * lb;
  const ng = m[3] * lr + m[4] * lg + m[5] * lb;
  const nb = m[6] * lr + m[7] * lg + m[8] * lb;
  return [
    clamp255(linearToSrgb(nr) * 255),
    clamp255(linearToSrgb(ng) * 255),
    clamp255(linearToSrgb(nb) * 255),
  ];
}

export function applyCvdToRgba(data: Uint8ClampedArray, mode: ColorProofingMode): void {
  if (mode === 'none') return;
  const m = getCvdMatrix(mode);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const lr = srgbToLinear(data[i] / 255);
    const lg = srgbToLinear(data[i + 1] / 255);
    const lb = srgbToLinear(data[i + 2] / 255);
    data[i] = clamp255(linearToSrgb(m[0] * lr + m[1] * lg + m[2] * lb) * 255);
    data[i + 1] = clamp255(linearToSrgb(m[3] * lr + m[4] * lg + m[5] * lb) * 255);
    data[i + 2] = clamp255(linearToSrgb(m[6] * lr + m[7] * lg + m[8] * lb) * 255);
  }
}

// =========================================================================
// WebGL2 GLSL ES 3.00 Shader: Live Color Replacement + Viewport CVD Proofing
// =========================================================================

export const MAX_GPU_COLOR_SWAPS = 8;

export const COLOR_INTEL_POST_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_srcTex;
uniform int u_swapCount;
uniform vec3 u_swapSrc[${MAX_GPU_COLOR_SWAPS}];
uniform vec3 u_swapDst[${MAX_GPU_COLOR_SWAPS}];
uniform vec3 u_swapParams[${MAX_GPU_COLOR_SWAPS}]; // x=tol, y=soft, z=preserveLuma(0|1)
uniform int u_cvdEnabled;
uniform mat3 u_cvdMat; // column-major mat3 in GLSL
out vec4 outColor;

vec3 rgbToHsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float l = 0.5 * (mx + mn);
  float d = mx - mn;
  float h = 0.0;
  float s = 0.0;
  if (d > 0.00001) {
    s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
    if (mx == c.r) h = mod((c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0), 6.0) / 6.0;
    else if (mx == c.g) h = ((c.b - c.r) / d + 2.0) / 6.0;
    else h = ((c.r - c.g) / d + 4.0) / 6.0;
  }
  return vec3(h, s, l);
}

float hue2rgb(float p, float q, float t) {
  float tt = fract(t);
  if (tt < 1.0 / 6.0) return p + (q - p) * 6.0 * tt;
  if (tt < 0.5) return q;
  if (tt < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - tt) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  if (hsl.y <= 0.00001) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(
    hue2rgb(p, q, hsl.x + 1.0 / 3.0),
    hue2rgb(p, q, hsl.x),
    hue2rgb(p, q, hsl.x - 1.0 / 3.0)
  );
}

float perceptualDist(vec3 a, vec3 b) {
  vec3 a255 = a * 255.0;
  vec3 b255 = b * 255.0;
  float rMean = 0.5 * (a255.r + b255.r);
  vec3 d = a255 - b255;
  float d2 = (2.0 + rMean / 256.0) * d.r * d.r + 4.0 * d.g * d.g + (2.0 + (255.0 - rMean) / 256.0) * d.b * d.b;
  return sqrt(d2) / 765.0;
}

vec3 srgbToLin(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(hi, lo, step(c, vec3(0.04045)));
}

vec3 linToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 lo = cl * 12.92;
  vec3 hi = 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, step(cl, vec3(0.0031308)));
}

void main() {
  vec4 px = texture(u_srcTex, v_uv);
  if (px.a <= 0.0001) {
    outColor = px;
    return;
  }
  vec3 col = px.rgb;

  for (int i = 0; i < ${MAX_GPU_COLOR_SWAPS}; i++) {
    if (i >= u_swapCount) break;
    vec3 src = u_swapSrc[i];
    vec3 dst = u_swapDst[i];
    float tol = u_swapParams[i].x;
    float soft = u_swapParams[i].y;
    float keepL = u_swapParams[i].z;

    float dist = perceptualDist(col, src);
    float w = 0.0;
    if (dist <= tol) {
      w = 1.0;
    } else if (soft > 0.00001 && dist < tol + soft) {
      float t = 1.0 - (dist - tol) / soft;
      w = t * t * (3.0 - 2.0 * t);
    }
    if (w > 0.0001) {
      vec3 target = dst;
      if (keepL > 0.5) {
        vec3 pixHsl = rgbToHsl(col);
        vec3 srcHsl = rgbToHsl(src);
        vec3 dstHsl = rgbToHsl(dst);
        float nextL = clamp(pixHsl.z + (dstHsl.z - srcHsl.z) * 0.45, 0.04, 0.96);
        target = hslToRgb(vec3(dstHsl.x, dstHsl.y, nextL));
      }
      col = mix(col, target, w);
    }
  }

  if (u_cvdEnabled == 1) {
    vec3 lin = srgbToLin(col);
    col = linToSrgb(u_cvdMat * lin);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), px.a);
}
`;

/**
 * Binds Color Intelligence post-process shader uniforms on WebGL2.
 */
export function bindColorIntelPostUniforms(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  rules: ReadonlyArray<ColorReplacementRule> | undefined,
  cvdMode: ColorProofingMode
): void {
  const active = (rules ?? []).filter((r) => r.enabled).slice(0, MAX_GPU_COLOR_SWAPS);
  const srcArr = new Float32Array(MAX_GPU_COLOR_SWAPS * 3);
  const dstArr = new Float32Array(MAX_GPU_COLOR_SWAPS * 3);
  const paramArr = new Float32Array(MAX_GPU_COLOR_SWAPS * 3);

  for (let i = 0; i < active.length; i++) {
    const r = active[i];
    const [sr, sg, sb] = parseHexRgb(r.sourceHex);
    const [dr, dg, db] = parseHexRgb(r.targetHex);
    srcArr[i * 3] = sr / 255;
    srcArr[i * 3 + 1] = sg / 255;
    srcArr[i * 3 + 2] = sb / 255;
    dstArr[i * 3] = dr / 255;
    dstArr[i * 3 + 1] = dg / 255;
    dstArr[i * 3 + 2] = db / 255;
    paramArr[i * 3] = (Math.max(1, Math.min(100, r.tolerance)) / 100) * 0.68;
    paramArr[i * 3 + 1] = (Math.max(0, Math.min(100, r.softness)) / 100) * 0.42;
    paramArr[i * 3 + 2] = r.preserveLuminance !== false ? 1 : 0;
  }

  gl.uniform1i(gl.getUniformLocation(prog, 'u_swapCount'), active.length);
  gl.uniform3fv(gl.getUniformLocation(prog, 'u_swapSrc'), srcArr);
  gl.uniform3fv(gl.getUniformLocation(prog, 'u_swapDst'), dstArr);
  gl.uniform3fv(gl.getUniformLocation(prog, 'u_swapParams'), paramArr);
  gl.uniform1i(gl.getUniformLocation(prog, 'u_cvdEnabled'), cvdMode !== 'none' ? 1 : 0);

  // Convert row-major 3×3 matrix into column-major Float32Array for GLSL mat3
  const m = getCvdMatrix(cvdMode);
  const colMajor = new Float32Array([
    m[0], m[3], m[6],
    m[1], m[4], m[7],
    m[2], m[5], m[8],
  ]);
  gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'u_cvdMat'), false, colMajor);
}

// =========================================================================
// Live Text WCAG AA / AAA Contrast Audit Across All Visible Text Layers
// =========================================================================

export interface TextContrastAuditItem {
  layerId: string;
  layerName: string;
  textPreview: string;
  fontSize: number;
  isLargeText: boolean;
  textHex: string;
  backdropHex: string;
  wcag: WcagContrastSummary;
  plainBadge: 'AAA Crisp' | 'AA Good' | 'AA Big Text' | 'Low Contrast';
  suggestedFillColor: string;
  suggestedStrokeColor: string;
  suggestedRatio: number;
}

/**
 * Samples the average composited pixel color inside a bounding box on a RawBitmap.
 * Transparent pixels are composited over white for accurate visual readability.
 */
export function sampleBackdropHexFromBitmap(bitmap: RawBitmap, bounds: Rect): string {
  const x0 = Math.max(0, Math.min(bitmap.width - 1, Math.floor(bounds.x)));
  const y0 = Math.max(0, Math.min(bitmap.height - 1, Math.floor(bounds.y)));
  const x1 = Math.max(x0 + 1, Math.min(bitmap.width, Math.ceil(bounds.x + bounds.w)));
  const y1 = Math.max(y0 + 1, Math.min(bitmap.height, Math.ceil(bounds.y + bounds.h)));

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 48));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 32));

  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const i = (y * bitmap.width + x) * 4;
      const a = bitmap.data[i + 3] / 255;
      rSum += bitmap.data[i] * a + 255 * (1 - a);
      gSum += bitmap.data[i + 1] * a + 255 * (1 - a);
      bSum += bitmap.data[i + 2] * a + 255 * (1 - a);
      count++;
    }
  }
  if (count === 0) return '#FFFFFF';
  return rgbToHexLocal(rSum / count, gSum / count, bSum / count);
}

export function evaluateTextLayerContrast(
  layer: StudioLayerNode,
  backdropHex: string
): TextContrastAuditItem | null {
  if (layer.kind !== 'text' || !layer.text) return null;
  const t = layer.text;
  const isLargeText = t.fontSize >= 24 || (t.fontSize >= 19 && (t.fontWeight ?? 800) >= 700);
  const wcag = computeWcagContrastRatio(t.fillColor, backdropHex, isLargeText);
  const suggestedFillColor = suggestAccessibleColor(backdropHex);
  const suggestedStrokeColor = suggestedFillColor === '#FFFFFF' ? '#2B140E' : '#FFFFFF';
  const suggestedRatio = computeWcagContrastRatio(suggestedFillColor, backdropHex, isLargeText).ratio;

  const plainBadge: TextContrastAuditItem['plainBadge'] =
    wcag.grade === 'AAA'
      ? 'AAA Crisp'
      : wcag.grade === 'AA'
        ? 'AA Good'
        : wcag.grade === 'AA Large'
          ? 'AA Big Text'
          : 'Low Contrast';

  const cleanText = (t.text || '').replace(/\s+/g, ' ').trim();
  return {
    layerId: layer.id,
    layerName: layer.name,
    textPreview: cleanText.length > 28 ? `${cleanText.slice(0, 27)}…` : cleanText || '(Empty text)',
    fontSize: t.fontSize,
    isLargeText,
    textHex: t.fillColor.toUpperCase(),
    backdropHex: backdropHex.toUpperCase(),
    wcag,
    plainBadge,
    suggestedFillColor,
    suggestedStrokeColor,
    suggestedRatio,
  };
}

export function listVisibleTextLayers(doc: StudioDocument): StudioLayerNode[] {
  const result: StudioLayerNode[] = [];
  const isEffectivelyVisible = (node: StudioLayerNode): boolean => {
    let cur: StudioLayerNode | undefined = node;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parentId ? doc.layersById[cur.parentId] : undefined;
    }
    return true;
  };
  for (const id of flattenLayerIdsBottomToTop(doc)) {
    const node = doc.layersById[id];
    if (node && node.kind === 'text' && node.text && isEffectivelyVisible(node)) {
      result.push(node);
    }
  }
  return result.reverse(); // Topmost text layer first
}

// =========================================================================
// Transferable Web Worker Registration for 'extract-palette'
// =========================================================================

let phase8WorkerRegistered = false;

export function registerPhase8WorkerHandlers(): void {
  if (phase8WorkerRegistered) return;
  phase8WorkerRegistered = true;

  registerWorkerTaskHandler('extract-palette', (payload) => {
    const bmp: RawBitmap = {
      width: payload.width,
      height: payload.height,
      data: new Uint8ClampedArray(payload.srcBuffer),
    };
    const count = Number(payload.params?.count ?? 6);
    const swatches = extractDominantPalette(bmp, count);
    return {
      kind: 'generic',
      meta: { swatches },
    };
  });
}
