import type { RawBitmap } from '../../engines/resample';
import type { SelectionMask } from '../../engines/selection';
import {
  makeStudioId,
  type BrushSettings,
  type GradientStop,
  type GradientToolConfig,
  type SerializedBrushPreset,
  type SerializedCustomBrushTip,
  type SymmetryConfig,
} from '../types';

export interface CustomBrushTipData {
  id: string;
  name: string;
  width: number;
  height: number;
  alpha: Uint8Array;
}

export const DEFAULT_COLOR_SWATCHES: string[] = [
  '#FF5470',
  '#FFD23F',
  '#57CC99',
  '#38BDF8',
  '#A855F7',
  '#3B1F16',
  '#FFFFFF',
  '#FF85B3',
  '#FB923C',
  '#22C55E',
];

export const DEFAULT_SYMMETRY_CONFIG: SymmetryConfig = {
  mode: 'off',
  spokes: 6,
  centerX: 0.5,
  centerY: 0.5,
  showGuides: true,
};

export const DEFAULT_BRUSH_SETTINGS: BrushSettings = {
  presetId: 'hard-round',
  color: '#FF5470',
  secondaryColor: '#FFD23F',
  size: 28,
  hardness: 0.9,
  opacity: 1,
  flow: 1,
  buildup: false,
  spacing: 0.14,
  smoothing: 0.25,
  scatter: 0,
  scatterCount: 1,
  sizeJitter: 0,
  angleJitter: 0,
  hueJitter: 0,
  pressureSize: true,
  pressureOpacity: false,
  tiltShading: false,
  tipKind: 'round',
};

export const BUILTIN_BRUSH_PRESETS: SerializedBrushPreset[] = [
  {
    id: 'hard-round',
    name: 'Hard Round',
    plainHint: 'Crisp smooth ink & bold outlines',
    badge: 'Classic',
    settings: {
      presetId: 'hard-round',
      tipKind: 'round',
      size: 26,
      hardness: 0.92,
      opacity: 1,
      flow: 1,
      buildup: false,
      spacing: 0.14,
      smoothing: 0.25,
      scatter: 0,
      scatterCount: 1,
      sizeJitter: 0,
      angleJitter: 0,
      hueJitter: 0,
      pressureSize: true,
      pressureOpacity: false,
      tiltShading: false,
    },
  },
  {
    id: 'soft-airbrush',
    name: 'Soft Airbrush',
    plainHint: 'Cloudy velvety spray that builds up gently',
    badge: 'Glow',
    settings: {
      presetId: 'soft-airbrush',
      tipKind: 'soft-airbrush',
      size: 64,
      hardness: 0.05,
      opacity: 0.85,
      flow: 0.22,
      buildup: true,
      spacing: 0.12,
      smoothing: 0.2,
      scatter: 0,
      scatterCount: 1,
      sizeJitter: 0,
      angleJitter: 0,
      hueJitter: 0,
      pressureSize: false,
      pressureOpacity: true,
      tiltShading: false,
    },
  },
  {
    id: 'pencil-chalk',
    name: 'Pencil & Chalk',
    plainHint: 'Sketchy paper-grain tooth with tilt shading',
    badge: 'Sketch',
    settings: {
      presetId: 'pencil-chalk',
      tipKind: 'chalk',
      size: 18,
      hardness: 0.65,
      opacity: 0.92,
      flow: 0.72,
      buildup: true,
      spacing: 0.16,
      smoothing: 0.18,
      scatter: 0.12,
      scatterCount: 2,
      sizeJitter: 0.12,
      angleJitter: 0.35,
      hueJitter: 0,
      pressureSize: true,
      pressureOpacity: true,
      tiltShading: true,
    },
  },
  {
    id: 'watercolor',
    name: 'Watercolor',
    plainHint: 'Wet translucent wash with soft pigment bloom',
    badge: 'Wash',
    settings: {
      presetId: 'watercolor',
      tipKind: 'watercolor',
      size: 48,
      hardness: 0.25,
      opacity: 0.68,
      flow: 0.28,
      buildup: true,
      spacing: 0.15,
      smoothing: 0.35,
      scatter: 0.08,
      scatterCount: 1,
      sizeJitter: 0.14,
      angleJitter: 0.4,
      hueJitter: 0.06,
      pressureSize: true,
      pressureOpacity: true,
      tiltShading: false,
    },
  },
  {
    id: 'ink-pen',
    name: 'Ink Pen',
    plainHint: 'Silky tapered calligraphy nib with pull-string steady hand',
    badge: 'Steady',
    settings: {
      presetId: 'ink-pen',
      tipKind: 'ink',
      size: 16,
      hardness: 0.98,
      opacity: 1,
      flow: 1,
      buildup: false,
      spacing: 0.1,
      smoothing: 0.65,
      scatter: 0,
      scatterCount: 1,
      sizeJitter: 0,
      angleJitter: 0,
      hueJitter: 0,
      pressureSize: true,
      pressureOpacity: false,
      tiltShading: true,
    },
  },
  {
    id: 'pixel-art',
    name: 'Pixel Art',
    plainHint: 'Razor-sharp 1:1 retro square pixels with zero blur',
    badge: '8-Bit',
    settings: {
      presetId: 'pixel-art',
      tipKind: 'pixel',
      size: 10,
      hardness: 1,
      opacity: 1,
      flow: 1,
      buildup: false,
      spacing: 0.08,
      smoothing: 0,
      scatter: 0,
      scatterCount: 1,
      sizeJitter: 0,
      angleJitter: 0,
      hueJitter: 0,
      pressureSize: false,
      pressureOpacity: false,
      tiltShading: false,
    },
  },
  {
    id: 'splatter',
    name: 'Splatter',
    plainHint: 'Playful scattered paint drops & confetti bursts',
    badge: 'Fun',
    settings: {
      presetId: 'splatter',
      tipKind: 'splatter',
      size: 34,
      hardness: 0.85,
      opacity: 0.95,
      flow: 0.9,
      buildup: true,
      spacing: 0.42,
      smoothing: 0.1,
      scatter: 1.1,
      scatterCount: 4,
      sizeJitter: 0.65,
      angleJitter: 1,
      hueJitter: 0.08,
      pressureSize: true,
      pressureOpacity: false,
      tiltShading: false,
    },
  },
  {
    id: 'piggy-stamp',
    name: 'Piggy Stamp',
    plainHint: 'Stamp cute Frolicking Piggy snouts along any path!',
    badge: 'Oink!',
    settings: {
      presetId: 'piggy-stamp',
      tipKind: 'piggy',
      size: 46,
      hardness: 0.92,
      opacity: 1,
      flow: 1,
      buildup: false,
      spacing: 0.88,
      smoothing: 0.15,
      scatter: 0.1,
      scatterCount: 1,
      sizeJitter: 0.2,
      angleJitter: 0.16,
      hueJitter: 0.04,
      pressureSize: true,
      pressureOpacity: false,
      tiltShading: false,
    },
  },
];

export interface GradientPreset {
  id: string;
  name: string;
  stops: GradientStop[];
}

export const BUILTIN_GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'sunset-piggy',
    name: 'Sunset Piggy',
    stops: [
      { offset: 0, color: '#FF5470', opacity: 1 },
      { offset: 0.52, color: '#FF85B3', opacity: 1 },
      { offset: 1, color: '#FFD23F', opacity: 1 },
    ],
  },
  {
    id: 'mint-sky',
    name: 'Mint Sky',
    stops: [
      { offset: 0, color: '#38BDF8', opacity: 1 },
      { offset: 1, color: '#57CC99', opacity: 1 },
    ],
  },
  {
    id: 'cotton-candy',
    name: 'Cotton Candy',
    stops: [
      { offset: 0, color: '#FF85B3', opacity: 1 },
      { offset: 0.5, color: '#C084FC', opacity: 1 },
      { offset: 1, color: '#7DD3FC', opacity: 1 },
    ],
  },
  {
    id: 'rainbow-pop',
    name: 'Rainbow Pop',
    stops: [
      { offset: 0, color: '#FF5470', opacity: 1 },
      { offset: 0.25, color: '#FFD23F', opacity: 1 },
      { offset: 0.5, color: '#57CC99', opacity: 1 },
      { offset: 0.75, color: '#38BDF8', opacity: 1 },
      { offset: 1, color: '#A855F7', opacity: 1 },
    ],
  },
  {
    id: 'fade-to-clear',
    name: 'Color → Clear',
    stops: [
      { offset: 0, color: '#FF5470', opacity: 1 },
      { offset: 1, color: '#FF5470', opacity: 0 },
    ],
  },
  {
    id: 'midnight-glow',
    name: 'Midnight Glow',
    stops: [
      { offset: 0, color: '#1E1B4B', opacity: 1 },
      { offset: 0.55, color: '#6D28D9', opacity: 1 },
      { offset: 1, color: '#F472B6', opacity: 1 },
    ],
  },
];

export const DEFAULT_GRADIENT_CONFIG: GradientToolConfig = {
  type: 'linear',
  stops: BUILTIN_GRADIENT_PRESETS[0].stops.map((s) => ({ ...s })),
  reverse: false,
  opacity: 100,
};

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += has1 ? BASE64_CHARS[(triplet >> 6) & 63] : '=';
    out += has2 ? BASE64_CHARS[triplet & 63] : '=';
  }
  return out;
}

export function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outLen = Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
  const out = new Uint8Array(outLen);
  let oi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i]);
    const c1 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (oi < outLen) out[oi++] = (triplet >> 16) & 255;
    if (oi < outLen) out[oi++] = (triplet >> 8) & 255;
    if (oi < outLen) out[oi++] = triplet & 255;
  }
  return out;
}

export function serializeCustomBrushTip(tip: CustomBrushTipData): SerializedCustomBrushTip {
  return {
    id: tip.id,
    name: tip.name,
    width: tip.width,
    height: tip.height,
    alphaBase64: uint8ToBase64(tip.alpha),
  };
}

export function deserializeCustomBrushTip(raw: SerializedCustomBrushTip): CustomBrushTipData {
  const decoded = base64ToUint8(raw.alphaBase64);
  const expected = Math.max(1, raw.width * raw.height);
  const alpha = new Uint8Array(expected);
  alpha.set(decoded.subarray(0, expected));
  return {
    id: raw.id,
    name: raw.name,
    width: raw.width,
    height: raw.height,
    alpha,
  };
}

/**
 * Generates a custom stamp brush tip (up to 64x64 alpha map) from the active
 * selection on the document composite so any cutout shape or photo motif becomes
 * a reusable, serializable brush preset.
 */
export function createCustomBrushTipFromSelection(
  src: RawBitmap,
  selection: SelectionMask,
  name = 'Custom Cutout Stamp',
  maxDim = 64
): { tip: CustomBrushTipData; preset: SerializedBrushPreset } | null {
  const w = Math.min(src.width, selection.width);
  const h = Math.min(src.height, selection.height);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const row = y * selection.width;
    for (let x = 0; x < w; x++) {
      if (selection.data[row + x] > 16) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const side = Math.max(bw, bh);
  const outSize = Math.max(8, Math.min(maxDim, side));
  const alpha = new Uint8Array(outSize * outSize);

  const offsetX = Math.floor((side - bw) / 2);
  const offsetY = Math.floor((side - bh) / 2);

  let maxVal = 0;
  const rawVals = new Float32Array(outSize * outSize);
  for (let oy = 0; oy < outSize; oy++) {
    const sy = Math.floor((oy / outSize) * side) - offsetY + minY;
    for (let ox = 0; ox < outSize; ox++) {
      const sx = Math.floor((ox / outSize) * side) - offsetX + minX;
      if (sx < minX || sx > maxX || sy < minY || sy > maxY) continue;
      const sel = selection.data[sy * selection.width + sx] / 255;
      if (sel <= 0) continue;
      const p = (sy * src.width + sx) * 4;
      const srcA = src.data[p + 3] / 255;
      const luma = (0.299 * src.data[p] + 0.587 * src.data[p + 1] + 0.114 * src.data[p + 2]) / 255;
      // Combine selection shape + contrast silhouette so both cutouts and dark ink marks stamp crisply
      const inkWeight = 0.45 + 0.55 * (1 - luma * 0.65);
      const val = sel * srcA * inkWeight;
      rawVals[oy * outSize + ox] = val;
      if (val > maxVal) maxVal = val;
    }
  }

  const norm = maxVal > 0.01 ? 255 / maxVal : 255;
  for (let i = 0; i < rawVals.length; i++) {
    alpha[i] = Math.max(0, Math.min(255, Math.round(rawVals[i] * norm)));
  }

  const tipId = makeStudioId('tip');
  const tip: CustomBrushTipData = {
    id: tipId,
    name: name.trim() || 'Custom Cutout Stamp',
    width: outSize,
    height: outSize,
    alpha,
  };

  const preset: SerializedBrushPreset = {
    id: makeStudioId('preset'),
    name: tip.name,
    plainHint: 'Custom brush tip captured from your cutout selection',
    badge: 'Custom',
    isCustom: true,
    customTip: serializeCustomBrushTip(tip),
    settings: {
      tipKind: 'custom',
      customTipId: tip.id,
      size: Math.max(24, Math.min(120, Math.round(side * 0.6))),
      hardness: 0.9,
      opacity: 1,
      flow: 1,
      buildup: false,
      spacing: 0.55,
      smoothing: 0.2,
      scatter: 0,
      scatterCount: 1,
      sizeJitter: 0.1,
      angleJitter: 0.1,
      hueJitter: 0,
      pressureSize: true,
      pressureOpacity: false,
      tiltShading: false,
    },
  };

  return { tip, preset };
}
