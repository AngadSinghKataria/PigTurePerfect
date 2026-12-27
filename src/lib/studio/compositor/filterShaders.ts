import { boxFilterFloat } from '@/lib/engines/matting';
import type { RawBitmap } from '@/lib/engines/resample';
import { commandRegistry, filterRegistry } from '../registries';
import {
  makeStudioId,
  type BlendMode27,
  type SmartFilterKind,
  type SmartFilterMaskConfig,
  type SmartFilterMaskShape,
  type SmartFilterNode,
} from '../types';
import {
  BLEND_27_GLSL_HELPERS,
  blendModeToShaderInt,
  blendRgb27,
  dissolveHash,
} from './blendShaders';

// ============================================================================
// Smart Filter Metadata, Param Specs & Registry Registration (All 17 Kinds)
// ============================================================================

export type SmartFilterCategory = 'Blur' | 'Sharpen' | 'Noise' | 'Stylize' | 'Distort';

export interface SmartFilterParamSpec {
  key: string;
  label: string;
  type: 'range' | 'select' | 'boolean';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: ReadonlyArray<{ value: string; label: string }>;
}

export interface SmartFilterMetaEntry {
  kind: SmartFilterKind;
  label: string;
  shortLabel: string;
  description: string;
  category: SmartFilterCategory;
  order: number;
  defaultParams: Record<string, number | string | boolean>;
  defaultBlendMode?: BlendMode27;
  paramSpecs: readonly SmartFilterParamSpec[];
  keywords: string[];
}

export const SMART_FILTER_META: readonly SmartFilterMetaEntry[] = [
  {
    kind: 'gaussian-blur',
    label: 'Creamy Background Blur (Gaussian)',
    shortLabel: 'Gaussian Blur',
    description: 'Smooth, dreamy lens-style softening with zero harsh edges',
    category: 'Blur',
    order: 10,
    defaultParams: { radius: 6 },
    paramSpecs: [{ key: 'radius', label: 'Softness (Radius)', type: 'range', min: 0.5, max: 36, step: 0.5, unit: 'px' }],
    keywords: ['blur', 'gaussian', 'soft', 'bokeh', 'background', 'creamy'],
  },
  {
    kind: 'motion-blur',
    label: 'Speed Streak Blur (Motion Blur)',
    shortLabel: 'Motion Blur',
    description: 'Directional camera-pan speed lines at any angle',
    category: 'Blur',
    order: 11,
    defaultParams: { distance: 14, angle: 0 },
    paramSpecs: [
      { key: 'distance', label: 'Speed Length', type: 'range', min: 1, max: 50, step: 1, unit: 'px' },
      { key: 'angle', label: 'Direction Angle', type: 'range', min: -180, max: 180, step: 1, unit: '°' },
    ],
    keywords: ['motion', 'speed', 'streak', 'directional', 'blur'],
  },
  {
    kind: 'radial-blur',
    label: 'Action Zoom / Spin Blur (Radial)',
    shortLabel: 'Radial Blur',
    description: 'Dramatic comic-book zoom burst or spinning wheel motion',
    category: 'Blur',
    order: 12,
    defaultParams: { amount: 24, mode: 'zoom', centerX: 0.5, centerY: 0.5 },
    paramSpecs: [
      {
        key: 'mode',
        label: 'Blur Motion',
        type: 'select',
        options: [
          { value: 'zoom', label: 'Zoom Burst' },
          { value: 'spin', label: 'Spin Swirl' },
        ],
      },
      { key: 'amount', label: 'Strength', type: 'range', min: 1, max: 100, step: 1, unit: '%' },
      { key: 'centerX', label: 'Center X', type: 'range', min: 0, max: 1, step: 0.02 },
      { key: 'centerY', label: 'Center Y', type: 'range', min: 0, max: 1, step: 0.02 },
    ],
    keywords: ['radial', 'zoom', 'spin', 'action', 'burst', 'blur'],
  },
  {
    kind: 'surface-blur',
    label: 'Silky Skin & Edge-Safe Blur (Surface)',
    shortLabel: 'Surface Blur',
    description: 'Smooths flat areas & skin while keeping crisp outlines intact',
    category: 'Blur',
    order: 13,
    defaultParams: { radius: 4, threshold: 28 },
    paramSpecs: [
      { key: 'radius', label: 'Smooth Radius', type: 'range', min: 1, max: 12, step: 1, unit: 'px' },
      { key: 'threshold', label: 'Edge Protection', type: 'range', min: 5, max: 100, step: 1 },
    ],
    keywords: ['surface', 'bilateral', 'skin', 'smooth', 'edge preserving', 'blur'],
  },
  {
    kind: 'unsharp-mask',
    label: 'Crisp Detail Boost (Unsharp Mask)',
    shortLabel: 'Unsharp Mask',
    description: 'Pop fine fur, eyes, and textures without over-sharpening noise',
    category: 'Sharpen',
    order: 20,
    defaultParams: { amount: 110, radius: 2, threshold: 4 },
    paramSpecs: [
      { key: 'amount', label: 'Crispness', type: 'range', min: 0, max: 300, step: 5, unit: '%' },
      { key: 'radius', label: 'Detail Size', type: 'range', min: 0.5, max: 10, step: 0.5, unit: 'px' },
      { key: 'threshold', label: 'Noise Shield', type: 'range', min: 0, max: 50, step: 1 },
    ],
    keywords: ['unsharp', 'sharpen', 'crisp', 'detail', 'clarity', 'focus'],
  },
  {
    kind: 'high-pass',
    label: 'Fine Texture Extractor (High Pass)',
    shortLabel: 'High Pass',
    description: 'Isolates edges on 50% gray — pair with Overlay or Soft Light for pro sharpening',
    category: 'Sharpen',
    order: 21,
    defaultParams: { radius: 3 },
    defaultBlendMode: 'overlay',
    paramSpecs: [{ key: 'radius', label: 'Edge Width', type: 'range', min: 0.5, max: 20, step: 0.5, unit: 'px' }],
    keywords: ['high pass', 'sharpen', 'overlay', 'texture', 'edges'],
  },
  {
    kind: 'denoise',
    label: 'Grain & Speckle Smoother (Denoise)',
    shortLabel: 'Denoise',
    description: 'Calm down low-light camera noise while preserving real edges',
    category: 'Noise',
    order: 30,
    defaultParams: { strength: 50, preserveDetail: 65 },
    paramSpecs: [
      { key: 'strength', label: 'Noise Cleanup', type: 'range', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'preserveDetail', label: 'Keep Crisp Edges', type: 'range', min: 0, max: 100, step: 1, unit: '%' },
    ],
    keywords: ['denoise', 'reduce noise', 'smooth', 'speckle', 'clean'],
  },
  {
    kind: 'grain',
    label: 'Cozy Film Grain (Noise)',
    shortLabel: 'Film Grain',
    description: 'Add authentic analog 35mm film texture in mono or color',
    category: 'Noise',
    order: 31,
    defaultParams: { amount: 26, size: 1, monochrome: true, seed: 42 },
    paramSpecs: [
      { key: 'amount', label: 'Grain Amount', type: 'range', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'size', label: 'Grain Size', type: 'range', min: 1, max: 4, step: 1, unit: 'x' },
      { key: 'monochrome', label: 'Classic B&W Film Grain', type: 'boolean' },
    ],
    keywords: ['grain', 'film', 'noise', 'analog', 'retro', 'texture'],
  },
  {
    kind: 'halftone',
    label: 'Comic Book Dots (Halftone)',
    shortLabel: 'Halftone Dots',
    description: 'Classic newspaper & comic-strip screen dot pattern',
    category: 'Stylize',
    order: 40,
    defaultParams: { dotSize: 8, angle: 45, colorMode: 'color' },
    paramSpecs: [
      { key: 'dotSize', label: 'Dot Spacing', type: 'range', min: 3, max: 24, step: 1, unit: 'px' },
      { key: 'angle', label: 'Screen Angle', type: 'range', min: 0, max: 90, step: 1, unit: '°' },
      {
        key: 'colorMode',
        label: 'Ink Style',
        type: 'select',
        options: [
          { value: 'color', label: 'Full Color Comic' },
          { value: 'mono', label: 'Newsprint Ink' },
        ],
      },
    ],
    keywords: ['halftone', 'comic', 'dots', 'pop art', 'print', 'screen'],
  },
  {
    kind: 'pixelate',
    label: 'Retro Pixel Blocks (Mosaic)',
    shortLabel: 'Pixelate',
    description: 'Turn any layer into crisp 8-bit / 16-bit mosaic blocks',
    category: 'Stylize',
    order: 41,
    defaultParams: { cellSize: 10 },
    paramSpecs: [{ key: 'cellSize', label: 'Block Size', type: 'range', min: 2, max: 60, step: 1, unit: 'px' }],
    keywords: ['pixelate', 'mosaic', '8bit', 'retro', 'blocks', 'censor'],
  },
  {
    kind: 'oil-paint',
    label: 'Painterly Brushstrokes (Oil Paint)',
    shortLabel: 'Oil Paint',
    description: 'Transform photos into smooth, dreamy gallery canvas brushwork',
    category: 'Stylize',
    order: 42,
    defaultParams: { radius: 3, levels: 12 },
    paramSpecs: [
      { key: 'radius', label: 'Brush Size', type: 'range', min: 1, max: 5, step: 1, unit: 'px' },
      { key: 'levels', label: 'Paint Smoothness', type: 'range', min: 4, max: 24, step: 1 },
    ],
    keywords: ['oil paint', 'painterly', 'artistic', 'brush', 'kuwahara', 'canvas'],
  },
  {
    kind: 'emboss',
    label: '3D Raised Relief (Emboss)',
    shortLabel: 'Emboss',
    description: 'Stamp a raised metallic / paper relief edge along contours',
    category: 'Stylize',
    order: 43,
    defaultParams: { angle: 135, height: 2, amount: 110 },
    paramSpecs: [
      { key: 'angle', label: 'Light Angle', type: 'range', min: -180, max: 180, step: 5, unit: '°' },
      { key: 'height', label: 'Relief Depth', type: 'range', min: 1, max: 8, step: 1, unit: 'px' },
      { key: 'amount', label: 'Strength', type: 'range', min: 10, max: 200, step: 5, unit: '%' },
    ],
    keywords: ['emboss', 'relief', '3d', 'stamp', 'carve'],
  },
  {
    kind: 'chromatic-aberration',
    label: 'Retro RGB Prism Shift (Chromatic)',
    shortLabel: 'RGB Prism',
    description: 'Playful red/cyan lens color fringe like retro arcade & VHS lenses',
    category: 'Stylize',
    order: 44,
    defaultParams: { shift: 6, angle: 0, radial: true },
    paramSpecs: [
      { key: 'shift', label: 'Color Split', type: 'range', min: 0, max: 24, step: 0.5, unit: 'px' },
      { key: 'angle', label: 'Shift Angle', type: 'range', min: -180, max: 180, step: 5, unit: '°' },
      { key: 'radial', label: 'Radial Edge Fringe', type: 'boolean' },
    ],
    keywords: ['chromatic', 'aberration', 'rgb', 'prism', 'glitch', 'vhs', 'fringe'],
  },
  {
    kind: 'vignette',
    label: 'Cozy Spotlight Frame (Vignette)',
    shortLabel: 'Vignette',
    description: 'Darken or softly glow the corners to draw eyes right to the subject',
    category: 'Stylize',
    order: 45,
    defaultParams: { amount: 48, midpoint: 52, roundness: 60, feather: 55 },
    paramSpecs: [
      { key: 'amount', label: 'Darken / Brighten', type: 'range', min: -100, max: 100, step: 2, unit: '%' },
      { key: 'midpoint', label: 'Spotlight Size', type: 'range', min: 10, max: 90, step: 2, unit: '%' },
      { key: 'feather', label: 'Edge Softness', type: 'range', min: 10, max: 100, step: 2, unit: '%' },
    ],
    keywords: ['vignette', 'spotlight', 'frame', 'darken edges', 'corners'],
  },
  {
    kind: 'ripple',
    label: 'Water Wave Ripple (Distort)',
    shortLabel: 'Wave Ripple',
    description: 'Playful pond-wave sine distortion horizontally, vertically, or both',
    category: 'Distort',
    order: 50,
    defaultParams: { amplitude: 10, wavelength: 32, direction: 'both' },
    paramSpecs: [
      { key: 'amplitude', label: 'Wave Height', type: 'range', min: 0, max: 36, step: 1, unit: 'px' },
      { key: 'wavelength', label: 'Wave Spacing', type: 'range', min: 8, max: 120, step: 2, unit: 'px' },
      {
        key: 'direction',
        label: 'Wave Direction',
        type: 'select',
        options: [
          { value: 'both', label: 'Both Axes' },
          { value: 'horizontal', label: 'Horizontal Waves' },
          { value: 'vertical', label: 'Vertical Waves' },
        ],
      },
    ],
    keywords: ['ripple', 'wave', 'water', 'distort', 'wobble'],
  },
  {
    kind: 'swirl',
    label: 'Whirlpool Twirl (Distort)',
    shortLabel: 'Twirl Swirl',
    description: 'Twist the image around a center vortex with smooth falloff',
    category: 'Distort',
    order: 51,
    defaultParams: { angle: 90, radius: 60, centerX: 0.5, centerY: 0.5 },
    paramSpecs: [
      { key: 'angle', label: 'Twist Angle', type: 'range', min: -360, max: 360, step: 5, unit: '°' },
      { key: 'radius', label: 'Swirl Size', type: 'range', min: 10, max: 100, step: 2, unit: '%' },
      { key: 'centerX', label: 'Center X', type: 'range', min: 0, max: 1, step: 0.02 },
      { key: 'centerY', label: 'Center Y', type: 'range', min: 0, max: 1, step: 0.02 },
    ],
    keywords: ['swirl', 'twirl', 'vortex', 'whirlpool', 'spin', 'distort'],
  },
  {
    kind: 'pinch-spherize',
    label: 'Fish-Eye Bubble / Pinch (Distort)',
    shortLabel: 'Pinch / Bulge',
    description: 'Puff outward like a fun fish-eye bubble or pinch inward cleanly',
    category: 'Distort',
    order: 52,
    defaultParams: { amount: 52, radius: 65, centerX: 0.5, centerY: 0.5 },
    paramSpecs: [
      { key: 'amount', label: 'Pinch (-) / Bulge (+)', type: 'range', min: -100, max: 100, step: 2, unit: '%' },
      { key: 'radius', label: 'Lens Size', type: 'range', min: 10, max: 100, step: 2, unit: '%' },
      { key: 'centerX', label: 'Center X', type: 'range', min: 0, max: 1, step: 0.02 },
      { key: 'centerY', label: 'Center Y', type: 'range', min: 0, max: 1, step: 0.02 },
    ],
    keywords: ['pinch', 'spherize', 'bulge', 'fisheye', 'bubble', 'distort'],
  },
];

export const SMART_FILTER_MASK_SHAPES: ReadonlyArray<{
  value: SmartFilterMaskShape;
  label: string;
}> = [
  { value: 'none', label: 'Whole Layer (No Mask)' },
  { value: 'radial-center', label: 'Spotlight Center Only' },
  { value: 'radial-edge', label: 'Soft Edges Only (Keep Center Crisp)' },
  { value: 'linear-top', label: 'Top Half Fade' },
  { value: 'linear-bottom', label: 'Bottom Half Fade' },
  { value: 'linear-left', label: 'Left Side Fade' },
  { value: 'linear-right', label: 'Right Side Fade' },
];

export function createDefaultSmartFilterMask(): SmartFilterMaskConfig {
  return {
    enabled: false,
    shape: 'none',
    inverted: false,
    density: 100,
    feather: 35,
    centerX: 0.5,
    centerY: 0.5,
    radius: 0.45,
  };
}

export function getSmartFilterMeta(kind: SmartFilterKind): SmartFilterMetaEntry {
  return SMART_FILTER_META.find((m) => m.kind === kind) ?? SMART_FILTER_META[0];
}

export function createDefaultSmartFilterNode(kind: SmartFilterKind): SmartFilterNode {
  const meta = getSmartFilterMeta(kind);
  return {
    id: makeStudioId('flt'),
    kind,
    enabled: true,
    opacity: 100,
    blendMode: meta.defaultBlendMode ?? 'normal',
    params: { ...meta.defaultParams },
  };
}

export function hasActiveSmartFilters(filters?: SmartFilterNode[]): boolean {
  if (!filters || filters.length === 0) return false;
  return filters.some((f) => f.enabled && f.opacity > 0);
}

let phase3FiltersRegistered = false;

export function registerPhase3Filters(): void {
  if (phase3FiltersRegistered) return;
  phase3FiltersRegistered = true;

  for (const meta of SMART_FILTER_META) {
    filterRegistry.register({
      kind: meta.kind,
      label: meta.label,
      description: meta.description,
      category: meta.category,
      defaultParams: { ...meta.defaultParams },
      order: meta.order,
    });

    commandRegistry.register({
      id: `filter.add.${meta.kind}`,
      label: `Add Smart Filter: ${meta.label}`,
      subtitle: `${meta.category} — ${meta.description}`,
      category: 'Looks',
      keywords: ['smart filter', 'filter', 'fx', meta.kind, meta.label.toLowerCase(), meta.category.toLowerCase(), ...meta.keywords],
    });
  }
}

registerPhase3Filters();

// ============================================================================
// Helpers & Smart Filter Procedural Mask Evaluator (CPU + GLSL Parity)
// ============================================================================

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
}

function numP(params: Record<string, number | string | boolean>, key: string, fallback: number): number {
  const v = params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function strP(params: Record<string, number | string | boolean>, key: string, fallback: string): string {
  const v = params[key];
  return typeof v === 'string' ? v : fallback;
}

function boolP(params: Record<string, number | string | boolean>, key: string, fallback: boolean): boolean {
  const v = params[key];
  return typeof v === 'boolean' ? v : fallback;
}

export function smartFilterMaskShapeToInt(shape?: SmartFilterMaskShape): number {
  switch (shape) {
    case 'radial-center': return 1;
    case 'radial-edge': return 2;
    case 'linear-top': return 3;
    case 'linear-bottom': return 4;
    case 'linear-left': return 5;
    case 'linear-right': return 6;
    default: return 0;
  }
}

/**
 * Evaluates a Smart Filter's procedural mask at normalized document coordinates `(u, v)`
 * where `u` goes 0..1 left-to-right and `v` goes 0..1 top-to-bottom.
 */
export function evalSmartFilterMaskAtUv(
  mask: SmartFilterMaskConfig | undefined,
  u: number,
  v: number
): number {
  if (!mask || !mask.enabled || mask.shape === 'none') return 1;
  const cx = mask.centerX ?? 0.5;
  const cy = mask.centerY ?? 0.5;
  const rad = Math.max(0.05, mask.radius ?? 0.45);
  const feather = Math.max(0.01, (mask.feather ?? 35) / 100) * 0.5;

  let m = 1;
  if (mask.shape === 'radial-center' || mask.shape === 'radial-edge') {
    const d = Math.hypot(u - cx, v - cy);
    const inside = 1 - smoothstep(Math.max(0, rad - feather), rad + feather, d);
    m = mask.shape === 'radial-center' ? inside : 1 - inside;
  } else if (mask.shape === 'linear-top') {
    m = 1 - smoothstep(Math.max(0, cy - feather), Math.min(1, cy + feather), v);
  } else if (mask.shape === 'linear-bottom') {
    m = smoothstep(Math.max(0, cy - feather), Math.min(1, cy + feather), v);
  } else if (mask.shape === 'linear-left') {
    m = 1 - smoothstep(Math.max(0, cx - feather), Math.min(1, cx + feather), u);
  } else if (mask.shape === 'linear-right') {
    m = smoothstep(Math.max(0, cx - feather), Math.min(1, cx + feather), u);
  }

  if (mask.inverted) m = 1 - m;
  const density01 = clamp01((mask.density ?? 100) / 100);
  return 1 - density01 + density01 * m;
}

// ============================================================================
// CPU Bilinear Sampler & Fast Gaussian Helper
// ============================================================================

function sampleBilinearRgba(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number
): [number, number, number, number] {
  const cx = Math.max(0, Math.min(w - 1, fx));
  const cy = Math.max(0, Math.min(h - 1, fy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  return [
    src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11,
    src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11,
    src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11,
    src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11,
  ];
}

export function fastGaussianRgbaCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  radiusPx: number
): Uint8ClampedArray {
  const n = w * h;
  const passR = Math.max(1, Math.round(radiusPx * 0.55));
  const rCh = new Float32Array(n);
  const gCh = new Float32Array(n);
  const bCh = new Float32Array(n);
  const aCh = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    rCh[p] = src[i];
    gCh[p] = src[i + 1];
    bCh[p] = src[i + 2];
    aCh[p] = src[i + 3];
  }
  const blur3 = (arr: Float32Array) =>
    boxFilterFloat(boxFilterFloat(boxFilterFloat(arr, w, h, passR), w, h, passR), w, h, passR);
  const br = blur3(rCh);
  const bg = blur3(gCh);
  const bb = blur3(bCh);
  const ba = blur3(aCh);

  const out = new Uint8ClampedArray(src.length);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    out[i] = clamp255(br[p]);
    out[i + 1] = clamp255(bg[p]);
    out[i + 2] = clamp255(bb[p]);
    out[i + 3] = clamp255(ba[p]);
  }
  return out;
}

function hash2D(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

// ============================================================================
// Deterministic CPU Implementation for All 17 Smart Filters
// ============================================================================

export function applySingleSmartFilterCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  filter: SmartFilterNode,
  scale = 1
): Uint8ClampedArray {
  if (!filter.enabled || filter.opacity <= 0) {
    return new Uint8ClampedArray(src);
  }

  const p = filter.params;
  const filtered = new Uint8ClampedArray(src.length);
  const s = Math.max(0.1, scale);

  switch (filter.kind) {
    case 'gaussian-blur': {
      const r = Math.max(0.5, numP(p, 'radius', 6) * s);
      filtered.set(fastGaussianRgbaCpu(src, w, h, r));
      break;
    }

    case 'motion-blur': {
      const dist = Math.max(1, numP(p, 'distance', 14) * s);
      const rad = (numP(p, 'angle', 0) * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const taps = Math.max(3, Math.min(15, Math.round(dist)));
      const half = (taps - 1) / 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let sr = 0, sg = 0, sb = 0, sa = 0;
          for (let k = 0; k < taps; k++) {
            const off = ((k - half) / Math.max(1, half)) * (dist * 0.5);
            const [r, g, b, a] = sampleBilinearRgba(src, w, h, x + dx * off, y + dy * off);
            sr += r;
            sg += g;
            sb += b;
            sa += a;
          }
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(sr / taps);
          filtered[i + 1] = clamp255(sg / taps);
          filtered[i + 2] = clamp255(sb / taps);
          filtered[i + 3] = clamp255(sa / taps);
        }
      }
      break;
    }

    case 'radial-blur': {
      const amt = clamp01(numP(p, 'amount', 24) / 100);
      const mode = strP(p, 'mode', 'zoom');
      const cx = numP(p, 'centerX', 0.5) * w;
      const cy = numP(p, 'centerY', 0.5) * h;
      const samples = 11;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const rx = x - cx;
          const ry = y - cy;
          let sr = 0, sg = 0, sb = 0, sa = 0;
          for (let k = 0; k < samples; k++) {
            const t = (k / (samples - 1) - 0.5) * amt;
            let sx = x;
            let sy = y;
            if (mode === 'spin') {
              const ang = t * 0.45;
              const ca = Math.cos(ang);
              const saA = Math.sin(ang);
              sx = cx + rx * ca - ry * saA;
              sy = cy + rx * saA + ry * ca;
            } else {
              const zoomScale = 1 - t * 0.25;
              sx = cx + rx * zoomScale;
              sy = cy + ry * zoomScale;
            }
            const [r, g, b, a] = sampleBilinearRgba(src, w, h, sx, sy);
            sr += r;
            sg += g;
            sb += b;
            sa += a;
          }
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(sr / samples);
          filtered[i + 1] = clamp255(sg / samples);
          filtered[i + 2] = clamp255(sb / samples);
          filtered[i + 3] = clamp255(sa / samples);
        }
      }
      break;
    }

    case 'surface-blur': {
      const r = Math.max(1, Math.min(6, Math.round(numP(p, 'radius', 4) * s)));
      const thresh = Math.max(4, numP(p, 'threshold', 28) * 2.2);
      const inv2Sig = 1 / (2 * thresh * thresh);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const ci = (y * w + x) * 4;
          const cr = src[ci];
          const cg = src[ci + 1];
          const cb = src[ci + 2];
          let sr = 0, sg = 0, sb = 0, sw = 0;
          for (let dy = -r; dy <= r; dy++) {
            const ny = Math.max(0, Math.min(h - 1, y + dy));
            for (let dx = -r; dx <= r; dx++) {
              const nx = Math.max(0, Math.min(w - 1, x + dx));
              const ni = (ny * w + nx) * 4;
              const dr = src[ni] - cr;
              const dg = src[ni + 1] - cg;
              const db = src[ni + 2] - cb;
              const weight = Math.exp(-(dr * dr + dg * dg + db * db) * inv2Sig);
              sr += src[ni] * weight;
              sg += src[ni + 1] * weight;
              sb += src[ni + 2] * weight;
              sw += weight;
            }
          }
          filtered[ci] = clamp255(sr / sw);
          filtered[ci + 1] = clamp255(sg / sw);
          filtered[ci + 2] = clamp255(sb / sw);
          filtered[ci + 3] = src[ci + 3];
        }
      }
      break;
    }

    case 'unsharp-mask': {
      const amt = numP(p, 'amount', 110) / 100;
      const rad = Math.max(0.5, numP(p, 'radius', 2) * s);
      const thresh = numP(p, 'threshold', 4);
      const blurred = fastGaussianRgbaCpu(src, w, h, rad);
      for (let i = 0; i < src.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const diff = src[i + c] - blurred[i + c];
          filtered[i + c] = Math.abs(diff) >= thresh ? clamp255(src[i + c] + diff * amt) : src[i + c];
        }
        filtered[i + 3] = src[i + 3];
      }
      break;
    }

    case 'high-pass': {
      const rad = Math.max(0.5, numP(p, 'radius', 3) * s);
      const blurred = fastGaussianRgbaCpu(src, w, h, rad);
      for (let i = 0; i < src.length; i += 4) {
        filtered[i] = clamp255(128 + (src[i] - blurred[i]));
        filtered[i + 1] = clamp255(128 + (src[i + 1] - blurred[i + 1]));
        filtered[i + 2] = clamp255(128 + (src[i + 2] - blurred[i + 2]));
        filtered[i + 3] = src[i + 3];
      }
      break;
    }

    case 'denoise': {
      const strength = clamp01(numP(p, 'strength', 50) / 100);
      const preserve = clamp01(numP(p, 'preserveDetail', 65) / 100);
      const sigma = 14 + (1 - preserve) * 48 + strength * 24;
      const inv2Sig = 1 / (2 * sigma * sigma);
      const r = 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const ci = (y * w + x) * 4;
          const cr = src[ci];
          const cg = src[ci + 1];
          const cb = src[ci + 2];
          let sr = 0, sg = 0, sb = 0, sw = 0;
          for (let dy = -r; dy <= r; dy++) {
            const ny = Math.max(0, Math.min(h - 1, y + dy));
            for (let dx = -r; dx <= r; dx++) {
              const nx = Math.max(0, Math.min(w - 1, x + dx));
              const ni = (ny * w + nx) * 4;
              const dr = src[ni] - cr;
              const dg = src[ni + 1] - cg;
              const db = src[ni + 2] - cb;
              const wColor = Math.exp(-(dr * dr + dg * dg + db * db) * inv2Sig);
              const wSp = Math.exp(-(dx * dx + dy * dy) / 4.5);
              const weight = wColor * wSp;
              sr += src[ni] * weight;
              sg += src[ni + 1] * weight;
              sb += src[ni + 2] * weight;
              sw += weight;
            }
          }
          filtered[ci] = clamp255(cr * (1 - strength) + (sr / sw) * strength);
          filtered[ci + 1] = clamp255(cg * (1 - strength) + (sg / sw) * strength);
          filtered[ci + 2] = clamp255(cb * (1 - strength) + (sb / sw) * strength);
          filtered[ci + 3] = src[ci + 3];
        }
      }
      break;
    }

    case 'grain': {
      const amp = numP(p, 'amount', 26) * 0.9;
      const gSize = Math.max(1, Math.round(numP(p, 'size', 1)));
      const mono = boolP(p, 'monochrome', true);
      const seed = numP(p, 'seed', 42);
      for (let y = 0; y < h; y++) {
        const gy = Math.floor(y / gSize);
        for (let x = 0; x < w; x++) {
          const gx = Math.floor(x / gSize);
          const i = (y * w + x) * 4;
          const nR = (hash2D(gx, gy, seed) * 2 - 1) * amp;
          const nG = mono ? nR : (hash2D(gx, gy, seed + 17) * 2 - 1) * amp;
          const nB = mono ? nR : (hash2D(gx, gy, seed + 37) * 2 - 1) * amp;
          filtered[i] = clamp255(src[i] + nR);
          filtered[i + 1] = clamp255(src[i + 1] + nG);
          filtered[i + 2] = clamp255(src[i + 2] + nB);
          filtered[i + 3] = src[i + 3];
        }
      }
      break;
    }

    case 'halftone': {
      const dotSize = Math.max(3, numP(p, 'dotSize', 8) * s);
      const rad = (numP(p, 'angle', 45) * Math.PI) / 180;
      const colorMode = strP(p, 'colorMode', 'color');
      const ca = Math.cos(rad);
      const sa = Math.sin(rad);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const rx = x * ca - y * sa;
          const ry = x * sa + y * ca;
          const gx = (Math.floor(rx / dotSize) + 0.5) * dotSize;
          const gy = (Math.floor(ry / dotSize) + 0.5) * dotSize;
          const dist = Math.hypot(rx - gx, ry - gy) / (dotSize * 0.72);
          const r0 = src[i] / 255;
          const g0 = src[i + 1] / 255;
          const b0 = src[i + 2] / 255;
          const luma = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
          const dotRadius = Math.sqrt(clamp01(1 - luma));
          const ink = 1 - smoothstep(dotRadius - 0.14, dotRadius + 0.14, dist);
          if (colorMode === 'mono') {
            const v = clamp255((1 - ink * 0.92) * 255);
            filtered[i] = v;
            filtered[i + 1] = v;
            filtered[i + 2] = v;
          } else {
            // Color comic dot on warm cream paper
            const cr = r0 * 0.92 + 0.08;
            const cg = g0 * 0.92 + 0.08;
            const cb = b0 * 0.92 + 0.08;
            filtered[i] = clamp255((0.98 * (1 - ink) + cr * ink) * 255);
            filtered[i + 1] = clamp255((0.96 * (1 - ink) + cg * ink) * 255);
            filtered[i + 2] = clamp255((0.92 * (1 - ink) + cb * ink) * 255);
          }
          filtered[i + 3] = src[i + 3];
        }
      }
      break;
    }

    case 'pixelate': {
      const cell = Math.max(2, Math.round(numP(p, 'cellSize', 10) * s));
      for (let y = 0; y < h; y++) {
        const sy = Math.min(h - 1, Math.floor(y / cell) * cell + Math.floor(cell / 2));
        for (let x = 0; x < w; x++) {
          const sx = Math.min(w - 1, Math.floor(x / cell) * cell + Math.floor(cell / 2));
          const si = (sy * w + sx) * 4;
          const di = (y * w + x) * 4;
          filtered[di] = src[si];
          filtered[di + 1] = src[si + 1];
          filtered[di + 2] = src[si + 2];
          filtered[di + 3] = src[si + 3];
        }
      }
      break;
    }

    case 'oil-paint': {
      // Kuwahara 4-quadrant edge-preserving painterly brush filter (matches GLSL 1:1!)
      const r = Math.max(1, Math.min(4, Math.round(numP(p, 'radius', 3) * s)));
      const levels = Math.max(4, numP(p, 'levels', 12));
      const qBounds: ReadonlyArray<[number, number, number, number]> = [
        [-r, 0, -r, 0],
        [0, r, -r, 0],
        [-r, 0, 0, r],
        [0, r, 0, r],
      ];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let bestVar = Infinity;
          let bestR = 0, bestG = 0, bestB = 0;
          for (let q = 0; q < 4; q++) {
            const [x0, x1, y0, y1] = qBounds[q];
            let sR = 0, sG = 0, sB = 0, sL = 0, sL2 = 0, cnt = 0;
            for (let dy = y0; dy <= y1; dy++) {
              const ny = Math.max(0, Math.min(h - 1, y + dy));
              for (let dx = x0; dx <= x1; dx++) {
                const nx = Math.max(0, Math.min(w - 1, x + dx));
                const ni = (ny * w + nx) * 4;
                const pr = src[ni] / 255;
                const pg = src[ni + 1] / 255;
                const pb = src[ni + 2] / 255;
                const lum = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
                sR += pr;
                sG += pg;
                sB += pb;
                sL += lum;
                sL2 += lum * lum;
                cnt++;
              }
            }
            const mL = sL / cnt;
            const variance = Math.max(0, sL2 / cnt - mL * mL);
            if (variance < bestVar) {
              bestVar = variance;
              bestR = sR / cnt;
              bestG = sG / cnt;
              bestB = sB / cnt;
            }
          }
          // Gentle paint quantization controlled by `levels`
          const qR = Math.round(bestR * levels) / levels;
          const qG = Math.round(bestG * levels) / levels;
          const qB = Math.round(bestB * levels) / levels;
          const i = (y * w + x) * 4;
          filtered[i] = clamp255((bestR * 0.7 + qR * 0.3) * 255);
          filtered[i + 1] = clamp255((bestG * 0.7 + qG * 0.3) * 255);
          filtered[i + 2] = clamp255((bestB * 0.7 + qB * 0.3) * 255);
          filtered[i + 3] = src[i + 3];
        }
      }
      break;
    }

    case 'emboss': {
      const rad = (numP(p, 'angle', 135) * Math.PI) / 180;
      const hPx = Math.max(1, numP(p, 'height', 2) * s);
      const amt = numP(p, 'amount', 110) / 100;
      const dx = Math.cos(rad) * hPx;
      const dy = Math.sin(rad) * hPx;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [r1, g1, b1] = sampleBilinearRgba(src, w, h, x + dx, y + dy);
          const [r2, g2, b2] = sampleBilinearRgba(src, w, h, x - dx, y - dy);
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(128 + (r1 - r2) * amt);
          filtered[i + 1] = clamp255(128 + (g1 - g2) * amt);
          filtered[i + 2] = clamp255(128 + (b1 - b2) * amt);
          filtered[i + 3] = src[i + 3];
        }
      }
      break;
    }

    case 'chromatic-aberration': {
      const shift = numP(p, 'shift', 6) * s;
      const rad = (numP(p, 'angle', 0) * Math.PI) / 180;
      const radial = boolP(p, 'radial', true);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.max(1, Math.hypot(cx, cy));
      const baseDx = Math.cos(rad) * shift;
      const baseDy = Math.sin(rad) * shift;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let ox = baseDx;
          let oy = baseDy;
          if (radial) {
            const vx = (x - cx) / maxR;
            const vy = (y - cy) / maxR;
            ox = vx * shift * 1.8;
            oy = vy * shift * 1.8;
          }
          const [rSample] = sampleBilinearRgba(src, w, h, x + ox, y + oy);
          const [, , bSample] = sampleBilinearRgba(src, w, h, x - ox, y - oy);
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(rSample);
          filtered[i + 1] = src[i + 1];
          filtered[i + 2] = clamp255(bSample);
          filtered[i + 3] = src[i + 3];
        }
      }
      break;
    }

    case 'vignette': {
      const amt = numP(p, 'amount', 48) / 100;
      const midpoint = clamp01(numP(p, 'midpoint', 52) / 100);
      const feather = Math.max(0.05, numP(p, 'feather', 55) / 100);
      for (let y = 0; y < h; y++) {
        const ny = (y / Math.max(1, h - 1) - 0.5) * 2;
        for (let x = 0; x < w; x++) {
          const nx = (x / Math.max(1, w - 1) - 0.5) * 2;
          const d = Math.hypot(nx, ny) / 1.4142;
          const vMask = smoothstep(Math.max(0, midpoint - feather * 0.5), Math.min(1.3, midpoint + feather * 0.65), d);
          const i = (y * w + x) * 4;
          if (amt >= 0) {
            const mul = clamp01(1 - vMask * amt * 0.92);
            filtered[i] = clamp255(src[i] * mul);
            filtered[i + 1] = clamp255(src[i + 1] * mul);
            filtered[i + 2] = clamp255(src[i + 2] * mul);
          } else {
            const lift = vMask * -amt * 0.75;
            filtered[i] = clamp255(src[i] + (255 - src[i]) * lift);
            filtered[i + 1] = clamp255(src[i + 1] + (255 - src[i + 1]) * lift);
            filtered[i + 2] = clamp255(src[i + 2] + (255 - src[i + 2]) * lift);
          }
          filtered[i + 3] = src[i + 3];
        }
      }
      break;
    }

    case 'ripple': {
      const amp = numP(p, 'amplitude', 10) * s;
      const wl = Math.max(4, numP(p, 'wavelength', 32) * s);
      const dir = strP(p, 'direction', 'both');
      const freq = (Math.PI * 2) / wl;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const ox = dir === 'vertical' ? 0 : Math.sin(y * freq) * amp;
          const oy = dir === 'horizontal' ? 0 : Math.sin(x * freq) * amp;
          const [r, g, b, a] = sampleBilinearRgba(src, w, h, x + ox, y + oy);
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(r);
          filtered[i + 1] = clamp255(g);
          filtered[i + 2] = clamp255(b);
          filtered[i + 3] = clamp255(a);
        }
      }
      break;
    }

    case 'swirl': {
      const maxAng = (numP(p, 'angle', 90) * Math.PI) / 180;
      const radNorm = Math.max(0.05, numP(p, 'radius', 60) / 100);
      const cx = numP(p, 'centerX', 0.5) * w;
      const cy = numP(p, 'centerY', 0.5) * h;
      const maxR = Math.min(w, h) * 0.5 * radNorm;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy);
          let sx = x;
          let sy = y;
          if (dist < maxR && maxR > 0) {
            const pct = 1 - dist / maxR;
            const theta = pct * pct * maxAng;
            const ca = Math.cos(theta);
            const sa = Math.sin(theta);
            sx = cx + dx * ca - dy * sa;
            sy = cy + dx * sa + dy * ca;
          }
          const [r, g, b, a] = sampleBilinearRgba(src, w, h, sx, sy);
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(r);
          filtered[i + 1] = clamp255(g);
          filtered[i + 2] = clamp255(b);
          filtered[i + 3] = clamp255(a);
        }
      }
      break;
    }

    case 'pinch-spherize': {
      const amt = numP(p, 'amount', 52) / 100;
      const radNorm = Math.max(0.05, numP(p, 'radius', 65) / 100);
      const cx = numP(p, 'centerX', 0.5) * w;
      const cy = numP(p, 'centerY', 0.5) * h;
      const maxR = Math.min(w, h) * 0.5 * radNorm;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy);
          let sx = x;
          let sy = y;
          if (dist < maxR && dist > 0.001 && maxR > 0) {
            const rNorm = dist / maxR;
            const power = amt >= 0 ? 1 + amt * 1.4 : 1 / (1 - amt * 1.4);
            const mappedR = Math.pow(rNorm, power) * maxR;
            const ratio = mappedR / dist;
            sx = cx + dx * ratio;
            sy = cy + dy * ratio;
          }
          const [r, g, b, a] = sampleBilinearRgba(src, w, h, sx, sy);
          const i = (y * w + x) * 4;
          filtered[i] = clamp255(r);
          filtered[i + 1] = clamp255(g);
          filtered[i + 2] = clamp255(b);
          filtered[i + 3] = clamp255(a);
        }
      }
      break;
    }
  }

  // Blend filtered output back over `src` with filter opacity, blendMode, and procedural mask
  const opacity01 = clamp01(filter.opacity / 100);
  const blendMode = filter.blendMode ?? 'normal';
  const hasMask = Boolean(filter.mask?.enabled && filter.mask.shape !== 'none');

  if (opacity01 >= 0.999 && (blendMode === 'normal' || blendMode === 'pass-through') && !hasMask) {
    return filtered;
  }

  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? y / (h - 1) : 0.5;
    for (let x = 0; x < w; x++) {
      const u = w > 1 ? x / (w - 1) : 0.5;
      const i = (y * w + x) * 4;
      let effOp = opacity01 * (hasMask ? evalSmartFilterMaskAtUv(filter.mask, u, v) : 1);

      if (blendMode === 'dissolve') {
        effOp = effOp >= 1 ? 1 : dissolveHash(x, y) < effOp ? 1 : 0;
      }

      if (effOp <= 0.0001) {
        out[i] = src[i];
        out[i + 1] = src[i + 1];
        out[i + 2] = src[i + 2];
        out[i + 3] = src[i + 3];
        continue;
      }

      const dr = src[i] / 255;
      const dg = src[i + 1] / 255;
      const db = src[i + 2] / 255;
      const da = src[i + 3] / 255;

      const sr = filtered[i] / 255;
      const sg = filtered[i + 1] / 255;
      const sb = filtered[i + 2] / 255;
      const sa = filtered[i + 3] / 255;

      const [br, bg, bb] =
        blendMode === 'normal' || blendMode === 'dissolve' || blendMode === 'pass-through'
          ? [sr, sg, sb]
          : blendRgb27(blendMode, dr, dg, db, sr, sg, sb);

      const inv = 1 - effOp;
      out[i] = clamp255((br * effOp + dr * inv) * 255);
      out[i + 1] = clamp255((bg * effOp + dg * inv) * 255);
      out[i + 2] = clamp255((bb * effOp + db * inv) * 255);
      out[i + 3] = clamp255((sa * effOp + da * inv) * 255);
    }
  }
  return out;
}

/**
 * Executes an entire non-destructive Smart Filter stack in bottom-to-top order on an RGBA buffer.
 */
export function applySmartFilterStackCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  filters: SmartFilterNode[] | undefined,
  scale = 1
): Uint8ClampedArray {
  if (!hasActiveSmartFilters(filters)) return src;
  let cur = src;
  for (const f of filters!) {
    if (!f.enabled || f.opacity <= 0) continue;
    cur = applySingleSmartFilterCpu(cur, w, h, f, scale);
  }
  return cur;
}

/**
 * Generates an instant preview thumbnail data URL for the Smart Filter Gallery.
 */
export function renderSmartFilterPreviewDataUrl(
  baseThumb: RawBitmap,
  kind: SmartFilterKind
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const node = createDefaultSmartFilterNode(kind);
    // Keep preview punchy at small thumbnail size (72x52 -> scale ~0.45)
    const out = applySingleSmartFilterCpu(baseThumb.data, baseThumb.width, baseThumb.height, node, 0.45);
    const c = document.createElement('canvas');
    c.width = baseThumb.width;
    c.height = baseThumb.height;
    c.getContext('2d')!.putImageData(
      new ImageData(new Uint8ClampedArray(out), baseThumb.width, baseThumb.height),
      0,
      0
    );
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

// ============================================================================
// WebGL2 Unified Smart Filter GLSL ES 3.00 Fragment Shader (All 17 Kinds)
// ============================================================================

export function smartFilterKindToShaderInt(kind: SmartFilterKind): number {
  switch (kind) {
    case 'gaussian-blur': return 0;
    case 'motion-blur': return 1;
    case 'radial-blur': return 2;
    case 'surface-blur': return 3;
    case 'unsharp-mask': return 4;
    case 'high-pass': return 5;
    case 'denoise': return 6;
    case 'grain': return 7;
    case 'halftone': return 8;
    case 'pixelate': return 9;
    case 'oil-paint': return 10;
    case 'emboss': return 11;
    case 'chromatic-aberration': return 12;
    case 'vignette': return 13;
    case 'ripple': return 14;
    case 'swirl': return 15;
    case 'pinch-spherize': return 16;
    default: return 0;
  }
}

export function smartFilterNeedsBlurPrepass(kind: SmartFilterKind): boolean {
  return kind === 'gaussian-blur' || kind === 'unsharp-mask' || kind === 'high-pass';
}

export function getSmartFilterPrepassRadiusPx(filter: SmartFilterNode, scale: number): number {
  const s = Math.max(0.1, scale);
  if (filter.kind === 'gaussian-blur') return Math.max(0.5, numP(filter.params, 'radius', 6) * s);
  if (filter.kind === 'unsharp-mask') return Math.max(0.5, numP(filter.params, 'radius', 2) * s);
  if (filter.kind === 'high-pass') return Math.max(0.5, numP(filter.params, 'radius', 3) * s);
  return 1;
}

export const SMART_FILTER_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;

uniform sampler2D u_srcTex;
uniform sampler2D u_blurTex;

uniform int u_filterKind;
uniform vec2 u_resolution;
uniform vec2 u_texelSize;
uniform float u_scale;
uniform float u_opacity;
uniform int u_blendMode;

// Packed filter params
uniform vec4 u_p0;
uniform vec4 u_p1;

// Procedural filter mask: mask0 = (shapeInt, inverted, density01, feather01), mask1 = (cx, cy, radius, 0)
uniform vec4 u_mask0;
uniform vec4 u_mask1;

out vec4 outColor;

${BLEND_27_GLSL_HELPERS}

float filterHash(vec2 p, float seed) {
  return fract(sin(dot(p, vec2(127.1, 311.7)) + seed * 74.7) * 43758.5453123);
}

float evalFilterMask(vec2 docUv) {
  int shape = int(u_mask0.x + 0.5);
  if (shape == 0) return 1.0;
  float cx = u_mask1.x;
  float cy = u_mask1.y;
  float rad = max(0.05, u_mask1.z);
  float feather = max(0.01, u_mask0.w) * 0.5;
  float m = 1.0;
  if (shape == 1 || shape == 2) {
    float d = length(docUv - vec2(cx, cy));
    float inside = 1.0 - smoothstep(max(0.0, rad - feather), rad + feather, d);
    m = shape == 1 ? inside : (1.0 - inside);
  } else if (shape == 3) {
    m = 1.0 - smoothstep(max(0.0, cy - feather), min(1.0, cy + feather), docUv.y);
  } else if (shape == 4) {
    m = smoothstep(max(0.0, cy - feather), min(1.0, cy + feather), docUv.y);
  } else if (shape == 5) {
    m = 1.0 - smoothstep(max(0.0, cx - feather), min(1.0, cx + feather), docUv.x);
  } else if (shape == 6) {
    m = smoothstep(max(0.0, cx - feather), min(1.0, cx + feather), docUv.x);
  }
  if (u_mask0.y > 0.5) m = 1.0 - m;
  float dens = clamp(u_mask0.z, 0.0, 1.0);
  return 1.0 - dens + dens * m;
}

void main() {
  vec4 orig = texture(u_srcTex, v_uv);
  vec4 res = orig;
  // Document-space UV where y=0 is top, y=1 is bottom
  vec2 docUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 px = docUv * u_resolution;

  if (u_filterKind == 0) {
    // gaussian-blur (precomputed in u_blurTex)
    res = texture(u_blurTex, v_uv);
  } else if (u_filterKind == 1) {
    // motion-blur: p0 = (distPx, cosA, sinA, 0)
    float dist = max(1.0, u_p0.x);
    vec2 dirUv = vec2(u_p0.y * u_texelSize.x, -u_p0.z * u_texelSize.y);
    vec4 acc = vec4(0.0);
    for (int i = -6; i <= 6; i++) {
      float t = (float(i) / 6.0) * (dist * 0.5);
      acc += texture(u_srcTex, clamp(v_uv + dirUv * t, vec2(0.0), vec2(1.0)));
    }
    res = acc / 13.0;
  } else if (u_filterKind == 2) {
    // radial-blur: p0 = (amt01, isSpin, cx, cy)
    float amt = u_p0.x;
    bool isSpin = u_p0.y > 0.5;
    vec2 center = vec2(u_p0.z, u_p0.w);
    vec2 rel = docUv - center;
    vec4 acc = vec4(0.0);
    for (int k = 0; k < 11; k++) {
      float t = (float(k) / 10.0 - 0.5) * amt;
      vec2 sampleDocUv;
      if (isSpin) {
        float ang = t * 0.45;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 aspectRel = rel * u_resolution;
        vec2 rot = vec2(aspectRel.x * ca - aspectRel.y * sa, aspectRel.x * sa + aspectRel.y * ca);
        sampleDocUv = center + rot / u_resolution;
      } else {
        sampleDocUv = center + rel * (1.0 - t * 0.25);
      }
      vec2 sUv = clamp(vec2(sampleDocUv.x, 1.0 - sampleDocUv.y), vec2(0.0), vec2(1.0));
      acc += texture(u_srcTex, sUv);
    }
    res = acc / 11.0;
  } else if (u_filterKind == 3) {
    // surface-blur: p0 = (radiusPx, inv2SigColor, 0, 0)
    int r = clamp(int(u_p0.x + 0.5), 1, 5);
    float inv2Sig = u_p0.y;
    vec3 acc = vec3(0.0);
    float wSum = 0.0;
    for (int dy = -5; dy <= 5; dy++) {
      if (abs(dy) > r) continue;
      for (int dx = -5; dx <= 5; dx++) {
        if (abs(dx) > r) continue;
        vec3 s = texture(u_srcTex, clamp(v_uv + vec2(float(dx), float(dy)) * u_texelSize, vec2(0.0), vec2(1.0))).rgb;
        vec3 d = s - orig.rgb;
        float w = exp(-dot(d, d) * inv2Sig);
        acc += s * w;
        wSum += w;
      }
    }
    res = vec4(acc / max(0.0001, wSum), orig.a);
  } else if (u_filterKind == 4) {
    // unsharp-mask: p0 = (amount, threshold01, 0, 0)
    vec4 bl = texture(u_blurTex, v_uv);
    vec3 diff = orig.rgb - bl.rgb;
    vec3 maskT = step(vec3(u_p0.y), abs(diff));
    res = vec4(clamp(orig.rgb + diff * u_p0.x * maskT, 0.0, 1.0), orig.a);
  } else if (u_filterKind == 5) {
    // high-pass
    vec4 bl = texture(u_blurTex, v_uv);
    res = vec4(clamp(vec3(0.5) + (orig.rgb - bl.rgb), 0.0, 1.0), orig.a);
  } else if (u_filterKind == 6) {
    // denoise: p0 = (strength01, inv2SigColor, 0, 0)
    float str = u_p0.x;
    float inv2Sig = u_p0.y;
    vec3 acc = vec3(0.0);
    float wSum = 0.0;
    for (int dy = -2; dy <= 2; dy++) {
      for (int dx = -2; dx <= 2; dx++) {
        vec3 s = texture(u_srcTex, clamp(v_uv + vec2(float(dx), float(dy)) * u_texelSize, vec2(0.0), vec2(1.0))).rgb;
        vec3 d = s - orig.rgb;
        float wC = exp(-dot(d, d) * inv2Sig);
        float wS = exp(-float(dx * dx + dy * dy) / 4.5);
        float w = wC * wS;
        acc += s * w;
        wSum += w;
      }
    }
    res = vec4(mix(orig.rgb, acc / max(0.0001, wSum), str), orig.a);
  } else if (u_filterKind == 7) {
    // grain: p0 = (amp01, sizePx, mono, seed)
    vec2 cell = floor(px / max(1.0, u_p0.y));
    float nR = (filterHash(cell, u_p0.w) * 2.0 - 1.0) * u_p0.x;
    float nG = u_p0.z > 0.5 ? nR : (filterHash(cell, u_p0.w + 17.0) * 2.0 - 1.0) * u_p0.x;
    float nB = u_p0.z > 0.5 ? nR : (filterHash(cell, u_p0.w + 37.0) * 2.0 - 1.0) * u_p0.x;
    res = vec4(clamp(orig.rgb + vec3(nR, nG, nB), 0.0, 1.0), orig.a);
  } else if (u_filterKind == 8) {
    // halftone: p0 = (dotSizePx, cosA, sinA, isMono)
    float ds = max(3.0, u_p0.x);
    float rx = px.x * u_p0.y - px.y * u_p0.z;
    float ry = px.x * u_p0.z + px.y * u_p0.y;
    vec2 gCenter = (floor(vec2(rx, ry) / ds) + 0.5) * ds;
    float dist = length(vec2(rx, ry) - gCenter) / (ds * 0.72);
    float luma = dot(orig.rgb, vec3(0.2126, 0.7152, 0.0722));
    float dotR = sqrt(clamp(1.0 - luma, 0.0, 1.0));
    float ink = 1.0 - smoothstep(dotR - 0.14, dotR + 0.14, dist);
    if (u_p0.w > 0.5) {
      res = vec4(vec3(1.0 - ink * 0.92), orig.a);
    } else {
      vec3 paper = vec3(0.98, 0.96, 0.92);
      vec3 col = orig.rgb * 0.92 + 0.08;
      res = vec4(mix(paper, col, ink), orig.a);
    }
  } else if (u_filterKind == 9) {
    // pixelate: p0 = (cellSizePx, 0, 0, 0)
    float cell = max(2.0, u_p0.x);
    vec2 snappedPx = floor(px / cell) * cell + cell * 0.5;
    vec2 sDocUv = clamp(snappedPx / u_resolution, vec2(0.0), vec2(1.0));
    res = texture(u_srcTex, vec2(sDocUv.x, 1.0 - sDocUv.y));
  } else if (u_filterKind == 10) {
    // oil-paint (Kuwahara 4-quadrant): p0 = (radiusPx, levels, 0, 0)
    int r = clamp(int(u_p0.x + 0.5), 1, 4);
    float levels = max(4.0, u_p0.y);
    float bestVar = 1e9;
    vec3 bestCol = orig.rgb;
    for (int q = 0; q < 4; q++) {
      int x0 = (q == 0 || q == 2) ? -r : 0;
      int x1 = (q == 0 || q == 2) ? 0 : r;
      int y0 = (q == 0 || q == 1) ? -r : 0;
      int y1 = (q == 0 || q == 1) ? 0 : r;
      vec3 sCol = vec3(0.0);
      float sL = 0.0;
      float sL2 = 0.0;
      float cnt = 0.0;
      for (int dy = -4; dy <= 4; dy++) {
        if (dy < y0 || dy > y1) continue;
        for (int dx = -4; dx <= 4; dx++) {
          if (dx < x0 || dx > x1) continue;
          vec3 c = texture(u_srcTex, clamp(v_uv + vec2(float(dx), float(dy)) * u_texelSize, vec2(0.0), vec2(1.0))).rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          sCol += c;
          sL += l;
          sL2 += l * l;
          cnt += 1.0;
        }
      }
      float mL = sL / max(1.0, cnt);
      float v = max(0.0, sL2 / max(1.0, cnt) - mL * mL);
      if (v < bestVar) {
        bestVar = v;
        bestCol = sCol / max(1.0, cnt);
      }
    }
    vec3 quant = floor(bestCol * levels + 0.5) / levels;
    res = vec4(clamp(mix(bestCol, quant, 0.3), 0.0, 1.0), orig.a);
  } else if (u_filterKind == 11) {
    // emboss: p0 = (dxUv, dyUv, amount, 0)
    vec2 off = vec2(u_p0.x, -u_p0.y);
    vec3 c1 = texture(u_srcTex, clamp(v_uv + off, vec2(0.0), vec2(1.0))).rgb;
    vec3 c2 = texture(u_srcTex, clamp(v_uv - off, vec2(0.0), vec2(1.0))).rgb;
    res = vec4(clamp(vec3(0.5) + (c1 - c2) * u_p0.z, 0.0, 1.0), orig.a);
  } else if (u_filterKind == 12) {
    // chromatic-aberration: p0 = (shiftPx, cosA, sinA, isRadial)
    vec2 offPx = vec2(u_p0.y, u_p0.z) * u_p0.x;
    if (u_p0.w > 0.5) {
      vec2 rel = (px - u_resolution * 0.5) / max(1.0, length(u_resolution * 0.5));
      offPx = rel * u_p0.x * 1.8;
    }
    vec2 offUv = vec2(offPx.x * u_texelSize.x, -offPx.y * u_texelSize.y);
    float rS = texture(u_srcTex, clamp(v_uv + offUv, vec2(0.0), vec2(1.0))).r;
    float bS = texture(u_srcTex, clamp(v_uv - offUv, vec2(0.0), vec2(1.0))).b;
    res = vec4(rS, orig.g, bS, orig.a);
  } else if (u_filterKind == 13) {
    // vignette: p0 = (amount, midpoint, feather, 0)
    vec2 n = (docUv - 0.5) * 2.0;
    float d = length(n) / 1.4142;
    float vm = smoothstep(max(0.0, u_p0.y - u_p0.z * 0.5), min(1.3, u_p0.y + u_p0.z * 0.65), d);
    if (u_p0.x >= 0.0) {
      res = vec4(orig.rgb * clamp(1.0 - vm * u_p0.x * 0.92, 0.0, 1.0), orig.a);
    } else {
      float lift = vm * -u_p0.x * 0.75;
      res = vec4(mix(orig.rgb, vec3(1.0), lift), orig.a);
    }
  } else if (u_filterKind == 14) {
    // ripple: p0 = (ampPx, freq, dirMode(0=both,1=h,2=v), 0)
    int dir = int(u_p0.z + 0.5);
    float ox = dir == 2 ? 0.0 : sin(px.y * u_p0.y) * u_p0.x;
    float oy = dir == 1 ? 0.0 : sin(px.x * u_p0.y) * u_p0.x;
    vec2 sDocUv = clamp((px + vec2(ox, oy)) / u_resolution, vec2(0.0), vec2(1.0));
    res = texture(u_srcTex, vec2(sDocUv.x, 1.0 - sDocUv.y));
  } else if (u_filterKind == 15) {
    // swirl: p0 = (angleRad, maxRPx, cxPx, cyPx)
    vec2 d = px - vec2(u_p0.z, u_p0.w);
    float dist = length(d);
    vec2 sPx = px;
    if (dist < u_p0.y && u_p0.y > 0.0) {
      float pct = 1.0 - dist / u_p0.y;
      float th = pct * pct * u_p0.x;
      float ca = cos(th);
      float sa = sin(th);
      sPx = vec2(u_p0.z, u_p0.w) + vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca);
    }
    vec2 sDocUv = clamp(sPx / u_resolution, vec2(0.0), vec2(1.0));
    res = texture(u_srcTex, vec2(sDocUv.x, 1.0 - sDocUv.y));
  } else if (u_filterKind == 16) {
    // pinch-spherize: p0 = (amt, maxRPx, cxPx, cyPx)
    vec2 d = px - vec2(u_p0.z, u_p0.w);
    float dist = length(d);
    vec2 sPx = px;
    if (dist < u_p0.y && dist > 0.001 && u_p0.y > 0.0) {
      float rNorm = dist / u_p0.y;
      float power = u_p0.x >= 0.0 ? (1.0 + u_p0.x * 1.4) : (1.0 / (1.0 - u_p0.x * 1.4));
      float mappedR = pow(rNorm, power) * u_p0.y;
      sPx = vec2(u_p0.z, u_p0.w) + d * (mappedR / dist);
    }
    vec2 sDocUv = clamp(sPx / u_resolution, vec2(0.0), vec2(1.0));
    res = texture(u_srcTex, vec2(sDocUv.x, 1.0 - sDocUv.y));
  }

  // Blend filtered result back over original with opacity, blendMode, and procedural mask
  float effOp = u_opacity * evalFilterMask(docUv);
  if (u_blendMode == 1) {
    vec2 pxCoord = vec2(gl_FragCoord.x - 0.5, u_resolution.y - gl_FragCoord.y - 0.5);
    effOp = effOp <= 0.0 ? 0.0 : (effOp >= 1.0 ? 1.0 : (dissolveHash(pxCoord) < effOp ? 1.0 : 0.0));
  }
  if (effOp <= 0.0001) {
    outColor = orig;
    return;
  }

  vec3 blended = (u_blendMode == 0 || u_blendMode == 1) ? res.rgb : blendRgb27(u_blendMode, orig.rgb, res.rgb);
  outColor = vec4(clamp(mix(orig.rgb, blended, effOp), 0.0, 1.0), clamp(mix(orig.a, res.a, effOp), 0.0, 1.0));
}
`;

export function bindSmartFilterUniforms(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  filter: SmartFilterNode,
  w: number,
  h: number,
  scale: number
): void {
  const s = Math.max(0.1, scale);
  const p = filter.params;

  gl.uniform1i(gl.getUniformLocation(prog, 'u_filterKind'), smartFilterKindToShaderInt(filter.kind));
  gl.uniform2f(gl.getUniformLocation(prog, 'u_resolution'), w, h);
  gl.uniform2f(gl.getUniformLocation(prog, 'u_texelSize'), 1 / Math.max(1, w), 1 / Math.max(1, h));
  gl.uniform1f(gl.getUniformLocation(prog, 'u_scale'), s);
  gl.uniform1f(gl.getUniformLocation(prog, 'u_opacity'), clamp01(filter.opacity / 100));
  gl.uniform1i(gl.getUniformLocation(prog, 'u_blendMode'), blendModeToShaderInt(filter.blendMode));

  // Procedural mask uniforms
  const mask = filter.mask;
  const shapeInt = mask?.enabled ? smartFilterMaskShapeToInt(mask.shape) : 0;
  gl.uniform4f(
    gl.getUniformLocation(prog, 'u_mask0'),
    shapeInt,
    mask?.inverted ? 1 : 0,
    clamp01((mask?.density ?? 100) / 100),
    clamp01((mask?.feather ?? 35) / 100)
  );
  gl.uniform4f(
    gl.getUniformLocation(prog, 'u_mask1'),
    mask?.centerX ?? 0.5,
    mask?.centerY ?? 0.5,
    Math.max(0.05, mask?.radius ?? 0.45),
    0
  );

  switch (filter.kind) {
    case 'motion-blur': {
      const dist = Math.max(1, numP(p, 'distance', 14) * s);
      const rad = (numP(p, 'angle', 0) * Math.PI) / 180;
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p0'), dist, Math.cos(rad), Math.sin(rad), 0);
      break;
    }
    case 'radial-blur': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        clamp01(numP(p, 'amount', 24) / 100),
        strP(p, 'mode', 'zoom') === 'spin' ? 1 : 0,
        numP(p, 'centerX', 0.5),
        numP(p, 'centerY', 0.5)
      );
      break;
    }
    case 'surface-blur': {
      const r = Math.max(1, Math.min(5, Math.round(numP(p, 'radius', 4) * s)));
      const thresh01 = Math.max(4 / 255, (numP(p, 'threshold', 28) * 2.2) / 255);
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p0'), r, 1 / (2 * thresh01 * thresh01), 0, 0);
      break;
    }
    case 'unsharp-mask': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numP(p, 'amount', 110) / 100,
        numP(p, 'threshold', 4) / 255,
        0,
        0
      );
      break;
    }
    case 'denoise': {
      const strength = clamp01(numP(p, 'strength', 50) / 100);
      const preserve = clamp01(numP(p, 'preserveDetail', 65) / 100);
      const sig01 = (14 + (1 - preserve) * 48 + strength * 24) / 255;
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p0'), strength, 1 / (2 * sig01 * sig01), 0, 0);
      break;
    }
    case 'grain': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        (numP(p, 'amount', 26) * 0.9) / 255,
        Math.max(1, Math.round(numP(p, 'size', 1))),
        boolP(p, 'monochrome', true) ? 1 : 0,
        numP(p, 'seed', 42)
      );
      break;
    }
    case 'halftone': {
      const rad = (numP(p, 'angle', 45) * Math.PI) / 180;
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        Math.max(3, numP(p, 'dotSize', 8) * s),
        Math.cos(rad),
        Math.sin(rad),
        strP(p, 'colorMode', 'color') === 'mono' ? 1 : 0
      );
      break;
    }
    case 'pixelate': {
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p0'), Math.max(2, Math.round(numP(p, 'cellSize', 10) * s)), 0, 0, 0);
      break;
    }
    case 'oil-paint': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        Math.max(1, Math.min(4, Math.round(numP(p, 'radius', 3) * s))),
        Math.max(4, numP(p, 'levels', 12)),
        0,
        0
      );
      break;
    }
    case 'emboss': {
      const rad = (numP(p, 'angle', 135) * Math.PI) / 180;
      const hPx = Math.max(1, numP(p, 'height', 2) * s);
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        (Math.cos(rad) * hPx) / Math.max(1, w),
        (Math.sin(rad) * hPx) / Math.max(1, h),
        numP(p, 'amount', 110) / 100,
        0
      );
      break;
    }
    case 'chromatic-aberration': {
      const rad = (numP(p, 'angle', 0) * Math.PI) / 180;
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numP(p, 'shift', 6) * s,
        Math.cos(rad),
        Math.sin(rad),
        boolP(p, 'radial', true) ? 1 : 0
      );
      break;
    }
    case 'vignette': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numP(p, 'amount', 48) / 100,
        clamp01(numP(p, 'midpoint', 52) / 100),
        Math.max(0.05, numP(p, 'feather', 55) / 100),
        0
      );
      break;
    }
    case 'ripple': {
      const dirStr = strP(p, 'direction', 'both');
      const dirInt = dirStr === 'horizontal' ? 1 : dirStr === 'vertical' ? 2 : 0;
      const wl = Math.max(4, numP(p, 'wavelength', 32) * s);
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numP(p, 'amplitude', 10) * s,
        (Math.PI * 2) / wl,
        dirInt,
        0
      );
      break;
    }
    case 'swirl': {
      const maxR = Math.min(w, h) * 0.5 * Math.max(0.05, numP(p, 'radius', 60) / 100);
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        (numP(p, 'angle', 90) * Math.PI) / 180,
        maxR,
        numP(p, 'centerX', 0.5) * w,
        numP(p, 'centerY', 0.5) * h
      );
      break;
    }
    case 'pinch-spherize': {
      const maxR = Math.min(w, h) * 0.5 * Math.max(0.05, numP(p, 'radius', 65) / 100);
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numP(p, 'amount', 52) / 100,
        maxR,
        numP(p, 'centerX', 0.5) * w,
        numP(p, 'centerY', 0.5) * h
      );
      break;
    }
    default:
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p0'), 0, 0, 0, 0);
      break;
  }
}
