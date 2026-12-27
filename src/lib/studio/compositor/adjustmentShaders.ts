import {
  buildCurveLUT,
  type CurvePoint,
  type HslBandAdjustment,
  type HslBandKey,
} from '@/lib/engines/colorRaw';
import {
  BUILTIN_LUTS,
  parseCubeLUT,
  sampleLUT3DTrilinear,
  type CubeLUT3D,
} from '@/lib/engines/lut3d';
import { boxFilterFloat } from '@/lib/engines/matting';
import { adjustmentRegistry, commandRegistry, panelRegistry } from '../registries';
import {
  isBlendIfActive,
  type AdjustmentConfig,
  type BlendIfConfig,
  type BlendMode27,
  type GradientStop,
  type Phase3AdjustmentType,
} from '../types';
import {
  BLEND_27_GLSL_HELPERS,
  blendIfChannelToInt,
  blendModeToShaderInt,
  blendRgb27,
  dissolveHash,
  evalBlendIfAlpha,
} from './blendShaders';
import { parseHexRgb01 } from './layerStyleShaders';

// ============================================================================
// Constants, Presets & Helpers
// ============================================================================

export const PHASE3_ADJUSTMENT_TYPES: readonly Phase3AdjustmentType[] = [
  'brightness-contrast',
  'levels',
  'curves',
  'exposure',
  'vibrance',
  'hue-saturation',
  'color-balance',
  'black-white',
  'photo-filter',
  'channel-mixer',
  'gradient-map',
  'posterize',
  'threshold',
  'invert',
  'lut-3d',
] as const;

export const HSL_BAND_ORDER: ReadonlyArray<{
  key: HslBandKey;
  label: string;
  swatch: string;
  center: number;
  width: number;
}> = [
  { key: 'reds', label: 'Reds', swatch: '#EF4444', center: 0, width: 30 },
  { key: 'oranges', label: 'Oranges', swatch: '#F97316', center: 30, width: 30 },
  { key: 'yellows', label: 'Yellows', swatch: '#EAB308', center: 60, width: 35 },
  { key: 'greens', label: 'Greens', swatch: '#22C55E', center: 120, width: 55 },
  { key: 'aquas', label: 'Aquas', swatch: '#06B6D4', center: 185, width: 40 },
  { key: 'blues', label: 'Blues', swatch: '#3B82F6', center: 235, width: 45 },
  { key: 'purples', label: 'Purples', swatch: '#A855F7', center: 280, width: 35 },
  { key: 'magentas', label: 'Magentas', swatch: '#EC4899', center: 325, width: 35 },
];

export const CURVE_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  rgb: CurvePoint[];
  r?: CurvePoint[];
  g?: CurvePoint[];
  b?: CurvePoint[];
}> = [
  {
    id: 'linear',
    label: 'Reset (Flat)',
    rgb: [
      { x: 0, y: 0 },
      { x: 255, y: 255 },
    ],
  },
  {
    id: 'soft-s',
    label: 'Soft Pop (S-Curve)',
    rgb: [
      { x: 0, y: 0 },
      { x: 64, y: 48 },
      { x: 192, y: 210 },
      { x: 255, y: 255 },
    ],
  },
  {
    id: 'punchy',
    label: 'Comic Punch',
    rgb: [
      { x: 0, y: 0 },
      { x: 56, y: 30 },
      { x: 128, y: 132 },
      { x: 200, y: 228 },
      { x: 255, y: 255 },
    ],
  },
  {
    id: 'matte-fade',
    label: 'Cozy Matte Film',
    rgb: [
      { x: 0, y: 26 },
      { x: 70, y: 66 },
      { x: 190, y: 204 },
      { x: 255, y: 242 },
    ],
  },
  {
    id: 'cross-process',
    label: 'Retro Cross-Process',
    rgb: [
      { x: 0, y: 8 },
      { x: 128, y: 134 },
      { x: 255, y: 250 },
    ],
    r: [
      { x: 0, y: 0 },
      { x: 96, y: 118 },
      { x: 255, y: 255 },
    ],
    b: [
      { x: 0, y: 24 },
      { x: 128, y: 118 },
      { x: 255, y: 226 },
    ],
  },
];

export const PHOTO_FILTER_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  color: string;
}> = [
  { id: 'warming-85', label: 'Warming Filter (85)', color: '#EC8A00' },
  { id: 'warming-81', label: 'Golden Glow (81)', color: '#EBB113' },
  { id: 'cooling-80', label: 'Cooling Filter (80)', color: '#006DFF' },
  { id: 'cooling-82', label: 'Crisp Sky (82)', color: '#00B5FF' },
  { id: 'sepia', label: 'Cozy Sepia', color: '#AC7A33' },
  { id: 'sunset-pink', label: 'Piggy Sunset Pink', color: '#FF5470' },
  { id: 'emerald', label: 'Pasture Emerald', color: '#19C919' },
  { id: 'underwater', label: 'Ocean Mist', color: '#00C2B1' },
];

export const GRADIENT_MAP_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  stops: GradientStop[];
}> = [
  {
    id: 'piggy-sunset',
    label: 'Piggy Sunset',
    stops: [
      { offset: 0, color: '#2B1445' },
      { offset: 0.5, color: '#FF5470' },
      { offset: 1, color: '#FFD23F' },
    ],
  },
  {
    id: 'cyber-mint',
    label: 'Cyber Mint Pop',
    stops: [
      { offset: 0, color: '#1E1B4B' },
      { offset: 0.48, color: '#7C3AED' },
      { offset: 1, color: '#5EEAD4' },
    ],
  },
  {
    id: 'warm-duotone',
    label: 'Espresso & Cream',
    stops: [
      { offset: 0, color: '#2A1810' },
      { offset: 0.55, color: '#B45309' },
      { offset: 1, color: '#FEF3C7' },
    ],
  },
  {
    id: 'ocean-breeze',
    label: 'Ocean Breeze',
    stops: [
      { offset: 0, color: '#0F172A' },
      { offset: 0.5, color: '#0284C7' },
      { offset: 1, color: '#E0F2FE' },
    ],
  },
  {
    id: 'comic-noir',
    label: 'Comic Ink B&W',
    stops: [
      { offset: 0, color: '#111827' },
      { offset: 0.5, color: '#6B7280' },
      { offset: 1, color: '#FFFFFF' },
    ],
  },
];

export const STUDIO_BUILTIN_LUTS = BUILTIN_LUTS.filter((p) => p.id !== 'none');

const builtinLutCache = new Map<string, CubeLUT3D>();
const customLutCache = new Map<string, CubeLUT3D>();
const MAX_CUSTOM_LUT_CACHE = 8;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function numParam(params: Record<string, unknown>, key: string, fallback: number): number {
  const v = params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function boolParam(params: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const v = params[key];
  return typeof v === 'boolean' ? v : fallback;
}

function strParam(params: Record<string, unknown>, key: string, fallback: string): string {
  const v = params[key];
  return typeof v === 'string' ? v : fallback;
}

function curvePointsParam(params: Record<string, unknown>, key: string): CurvePoint[] {
  const raw = params[key];
  if (Array.isArray(raw) && raw.length >= 2) {
    const valid = raw.filter(
      (pt): pt is CurvePoint =>
        Boolean(pt && typeof pt === 'object' && typeof (pt as CurvePoint).x === 'number' && typeof (pt as CurvePoint).y === 'number')
    );
    if (valid.length >= 2) return valid;
  }
  return [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ];
}

function gradientStopsParam(params: Record<string, unknown>): GradientStop[] {
  const raw = params.stops;
  if (Array.isArray(raw) && raw.length >= 2) {
    const valid = raw.filter(
      (s): s is GradientStop =>
        Boolean(s && typeof s === 'object' && typeof (s as GradientStop).offset === 'number' && typeof (s as GradientStop).color === 'string')
    );
    if (valid.length >= 2) return valid;
  }
  return GRADIENT_MAP_PRESETS[0].stops;
}

export function getHslBandsFromParams(params: Record<string, unknown>): Record<HslBandKey, HslBandAdjustment> {
  const raw = params.bands as Record<string, Partial<HslBandAdjustment>> | undefined;
  const out = {} as Record<HslBandKey, HslBandAdjustment>;
  for (const b of HSL_BAND_ORDER) {
    const entry = raw?.[b.key];
    out[b.key] = {
      hue: typeof entry?.hue === 'number' ? entry.hue : 0,
      sat: typeof entry?.sat === 'number' ? entry.sat : 0,
      lum: typeof entry?.lum === 'number' ? entry.lum : 0,
    };
  }
  return out;
}

export function createZeroHslBands(): Record<HslBandKey, HslBandAdjustment> {
  const out = {} as Record<HslBandKey, HslBandAdjustment>;
  for (const b of HSL_BAND_ORDER) {
    out[b.key] = { hue: 0, sat: 0, lum: 0 };
  }
  return out;
}

export function resolveCubeLutForAdjustment(adj: AdjustmentConfig): CubeLUT3D {
  if (adj.type !== 'lut-3d') {
    const orig = builtinLutCache.get('none') ?? BUILTIN_LUTS[0].build();
    builtinLutCache.set('none', orig);
    return orig;
  }
  const params = adj.params;
  const presetId = strParam(params, 'presetId', 'teal-orange');
  const customCubeText = strParam(params, 'customCubeText', '');

  if (presetId === 'custom' && customCubeText.trim().length > 0) {
    const cached = customLutCache.get(customCubeText);
    if (cached) return cached;
    try {
      const parsed = parseCubeLUT(customCubeText);
      if (customLutCache.size >= MAX_CUSTOM_LUT_CACHE) {
        const firstKey = customLutCache.keys().next().value;
        if (firstKey !== undefined) customLutCache.delete(firstKey);
      }
      customLutCache.set(customCubeText, parsed);
      return parsed;
    } catch {
      // Fallback to original LUT if custom text is malformed
    }
  }

  const preset = BUILTIN_LUTS.find((p) => p.id === presetId) ?? BUILTIN_LUTS[1];
  let lut = builtinLutCache.get(preset.id);
  if (!lut) {
    lut = preset.build();
    builtinLutCache.set(preset.id, lut);
  }
  return lut;
}

/**
 * Packs a 3D LUT of size S into a 2D RGBA8 texture of width `S*S` and height `S`:
 * slice `b` occupies x in `[b*S, (b+1)*S - 1]`, y = `g`.
 */
export function packCubeLutToRgba2D(lut: CubeLUT3D): {
  width: number;
  height: number;
  size: number;
  data: Uint8Array;
} {
  const s = lut.size;
  const width = s * s;
  const height = s;
  const data = new Uint8Array(width * height * 4);
  for (let b = 0; b < s; b++) {
    for (let g = 0; g < s; g++) {
      for (let r = 0; r < s; r++) {
        const srcIdx = ((b * s + g) * s + r) * 3;
        const dstX = b * s + r;
        const dstIdx = (g * width + dstX) * 4;
        data[dstIdx] = clamp255(lut.table[srcIdx] * 255);
        data[dstIdx + 1] = clamp255(lut.table[srcIdx + 1] * 255);
        data[dstIdx + 2] = clamp255(lut.table[srcIdx + 2] * 255);
        data[dstIdx + 3] = 255;
      }
    }
  }
  return { width, height, size: s, data };
}

/**
 * Builds a 256×1 RGBA8 lookup table for `curves` (composed RGB+R/G/B cubic splines)
 * or `gradient-map` (smooth multi-stop luminance ramp).
 */
export function buildAdjustmentLut1D(adj: AdjustmentConfig): Uint8Array {
  const out = new Uint8Array(256 * 4);

  if (adj.type === 'curves') {
    const lutRGB = buildCurveLUT(curvePointsParam(adj.params, 'rgb'));
    const lutR = buildCurveLUT(curvePointsParam(adj.params, 'r'));
    const lutG = buildCurveLUT(curvePointsParam(adj.params, 'g'));
    const lutB = buildCurveLUT(curvePointsParam(adj.params, 'b'));
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      out[o] = lutRGB[lutR[i]];
      out[o + 1] = lutRGB[lutG[i]];
      out[o + 2] = lutRGB[lutB[i]];
      out[o + 3] = 255;
    }
    return out;
  }

  if (adj.type === 'gradient-map') {
    const rawStops = [...gradientStopsParam(adj.params)].sort((a, b) => a.offset - b.offset);
    const reverse = boolParam(adj.params, 'reverse', false);
    const stops = reverse
      ? rawStops.map((s) => ({ ...s, offset: 1 - s.offset })).sort((a, b) => a.offset - b.offset)
      : rawStops;
    const parsed = stops.map((s) => ({
      offset: clamp01(s.offset),
      rgb: parseHexRgb01(s.color),
    }));

    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let rgb = parsed[0].rgb;
      if (t >= parsed[parsed.length - 1].offset) {
        rgb = parsed[parsed.length - 1].rgb;
      } else {
        for (let k = 0; k < parsed.length - 1; k++) {
          const a = parsed[k];
          const b = parsed[k + 1];
          if (t >= a.offset && t <= b.offset) {
            const localT = clamp01((t - a.offset) / Math.max(1e-6, b.offset - a.offset));
            rgb = [
              a.rgb[0] + (b.rgb[0] - a.rgb[0]) * localT,
              a.rgb[1] + (b.rgb[1] - a.rgb[1]) * localT,
              a.rgb[2] + (b.rgb[2] - a.rgb[2]) * localT,
            ];
            break;
          }
        }
      }
      const o = i * 4;
      out[o] = clamp255(rgb[0] * 255);
      out[o + 1] = clamp255(rgb[1] * 255);
      out[o + 2] = clamp255(rgb[2] * 255);
      out[o + 3] = 255;
    }
    return out;
  }

  for (let i = 0; i < 256; i++) {
    const o = i * 4;
    out[o] = i;
    out[o + 1] = i;
    out[o + 2] = i;
    out[o + 3] = 255;
  }
  return out;
}

// ============================================================================
// Default Config Factory & Registry Registration (All 15 Adjustments)
// ============================================================================

export function createDefaultAdjustmentConfig(type: AdjustmentConfig['type']): AdjustmentConfig {
  switch (type) {
    case 'basic-glow':
      return {
        type: 'basic-glow',
        brightness: 106,
        contrast: 112,
        saturation: 116,
        hue: 0,
        blur: 0,
      };
    case 'brightness-contrast':
      return {
        type: 'brightness-contrast',
        params: { brightness: 12, contrast: 16, legacy: false },
      };
    case 'levels':
      return {
        type: 'levels',
        params: {
          inBlack: 8,
          gamma: 1.05,
          inWhite: 247,
          outBlack: 0,
          outWhite: 255,
          rInBlack: 0,
          rGamma: 1,
          rInWhite: 255,
          rOutBlack: 0,
          rOutWhite: 255,
          gInBlack: 0,
          gGamma: 1,
          gInWhite: 255,
          gOutBlack: 0,
          gOutWhite: 255,
          bInBlack: 0,
          bGamma: 1,
          bInWhite: 255,
          bOutBlack: 0,
          bOutWhite: 255,
        },
      };
    case 'curves':
      return {
        type: 'curves',
        params: {
          rgb: [
            { x: 0, y: 0 },
            { x: 64, y: 50 },
            { x: 192, y: 208 },
            { x: 255, y: 255 },
          ],
          r: [
            { x: 0, y: 0 },
            { x: 255, y: 255 },
          ],
          g: [
            { x: 0, y: 0 },
            { x: 255, y: 255 },
          ],
          b: [
            { x: 0, y: 0 },
            { x: 255, y: 255 },
          ],
        },
      };
    case 'exposure':
      return {
        type: 'exposure',
        params: { exposure: 0.3, offset: 0, gamma: 1.0 },
      };
    case 'vibrance':
      return {
        type: 'vibrance',
        params: { vibrance: 28, saturation: 4 },
      };
    case 'hue-saturation':
      return {
        type: 'hue-saturation',
        params: {
          masterHue: 0,
          masterSat: 12,
          masterLight: 0,
          colorize: false,
          bands: createZeroHslBands(),
        },
      };
    case 'color-balance':
      return {
        type: 'color-balance',
        params: {
          shadowsCyanRed: -8,
          shadowsMagentaGreen: 0,
          shadowsYellowBlue: -12,
          midtonesCyanRed: 10,
          midtonesMagentaGreen: 2,
          midtonesYellowBlue: 6,
          highlightsCyanRed: 8,
          highlightsMagentaGreen: 0,
          highlightsYellowBlue: 10,
          preserveLuminosity: true,
        },
      };
    case 'black-white':
      return {
        type: 'black-white',
        params: {
          reds: 40,
          yellows: 60,
          greens: 40,
          cyans: 60,
          blues: 20,
          magentas: 80,
          tintEnabled: false,
          tintColor: '#E5C39C',
          tintAmount: 35,
        },
      };
    case 'photo-filter':
      return {
        type: 'photo-filter',
        params: {
          preset: 'warming-85',
          color: '#EC8A00',
          density: 28,
          preserveLuminosity: true,
        },
      };
    case 'channel-mixer':
      return {
        type: 'channel-mixer',
        params: {
          rr: 100,
          rg: 0,
          rb: 0,
          rConst: 0,
          gr: 0,
          gg: 100,
          gb: 0,
          gConst: 0,
          br: 0,
          bg: 0,
          bb: 100,
          bConst: 0,
          monochrome: false,
        },
      };
    case 'gradient-map':
      return {
        type: 'gradient-map',
        params: {
          presetId: 'piggy-sunset',
          stops: GRADIENT_MAP_PRESETS[0].stops.map((s) => ({ ...s })),
          reverse: false,
        },
      };
    case 'posterize':
      return {
        type: 'posterize',
        params: { levels: 6 },
      };
    case 'threshold':
      return {
        type: 'threshold',
        params: { level: 128 },
      };
    case 'invert':
      return {
        type: 'invert',
        params: { amount: 100, invertR: true, invertG: true, invertB: true },
      };
    case 'lut-3d':
      return {
        type: 'lut-3d',
        params: {
          presetId: 'teal-orange',
          intensity: 85,
          customCubeTitle: '',
          customCubeText: '',
        },
      };
    default:
      return {
        type: 'brightness-contrast',
        params: { brightness: 0, contrast: 0, legacy: false },
      };
  }
}

export interface AdjustmentMetaEntry {
  type: Phase3AdjustmentType;
  label: string;
  proLabel: string;
  description: string;
  category: 'Light' | 'Color' | 'Creative';
  order: number;
  keywords: string[];
}

export const PHASE3_ADJUSTMENT_META: readonly AdjustmentMetaEntry[] = [
  {
    type: 'brightness-contrast',
    label: 'Bright & Punchy',
    proLabel: 'Brightness / Contrast',
    description: 'Lift overall brightness and add crisp contrast punch',
    category: 'Light',
    order: 20,
    keywords: ['brightness', 'contrast', 'bright', 'dark', 'punch', 'light'],
  },
  {
    type: 'levels',
    label: 'Shadows & Highlights',
    proLabel: 'Levels + RGB Histogram',
    description: 'Tune deep shadows, midtone gamma & bright whites with a live histogram',
    category: 'Light',
    order: 21,
    keywords: ['levels', 'histogram', 'shadows', 'midtones', 'highlights', 'gamma', 'black point', 'white point'],
  },
  {
    type: 'curves',
    label: 'Tone Curve Sculptor',
    proLabel: 'Curves (RGB / R / G / B)',
    description: 'Draw smooth cubic spline tone curves for Master RGB or individual channels',
    category: 'Light',
    order: 22,
    keywords: ['curves', 'tone curve', 'spline', 's-curve', 'contrast', 'rgb'],
  },
  {
    type: 'exposure',
    label: 'Camera Exposure',
    proLabel: 'Exposure / Offset / Gamma',
    description: 'Real camera-stop EV brightness, black offset, and gamma correction',
    category: 'Light',
    order: 23,
    keywords: ['exposure', 'ev', 'stops', 'offset', 'gamma', 'camera'],
  },
  {
    type: 'vibrance',
    label: 'Smart Color Pop',
    proLabel: 'Vibrance / Saturation',
    description: 'Boost muted colors gently without over-cooking skin tones',
    category: 'Color',
    order: 30,
    keywords: ['vibrance', 'saturation', 'color pop', 'vivid', 'skin'],
  },
  {
    type: 'hue-saturation',
    label: '8-Band Color Mixer',
    proLabel: 'Hue / Saturation / Lightness',
    description: 'Shift Master hue or fine-tune 8 color bands from Reds to Magentas',
    category: 'Color',
    order: 31,
    keywords: ['hue', 'saturation', 'lightness', 'hsl', 'color mixer', 'bands', 'colorize'],
  },
  {
    type: 'color-balance',
    label: 'Mood Color Balance',
    proLabel: 'Color Balance (S / M / H)',
    description: 'Tint Shadows, Midtones, and Highlights separately for cinema color grading',
    category: 'Color',
    order: 32,
    keywords: ['color balance', 'tint', 'shadows', 'midtones', 'highlights', 'warm', 'cool'],
  },
  {
    type: 'black-white',
    label: 'Artistic Black & White',
    proLabel: 'Black & White (6-Color + Tint)',
    description: 'Sculpt dramatic monochrome contrast with 6 color channels & optional sepia tint',
    category: 'Color',
    order: 33,
    keywords: ['black and white', 'bw', 'monochrome', 'grayscale', 'sepia', 'noir'],
  },
  {
    type: 'photo-filter',
    label: 'Warm / Cool Lens Filter',
    proLabel: 'Photo Filter',
    description: 'Slip a warming 85, cooling 80, sepia, or custom tinted glass filter over your lens',
    category: 'Color',
    order: 34,
    keywords: ['photo filter', 'warming', 'cooling', 'lens', '85', '80', 'tint'],
  },
  {
    type: 'channel-mixer',
    label: 'RGB Channel Mixer',
    proLabel: 'Channel Mixer',
    description: 'Cross-mix Red, Green & Blue outputs for infrared, stylized, or monochrome looks',
    category: 'Color',
    order: 35,
    keywords: ['channel mixer', 'rgb', 'infrared', 'swap channels', 'matrix'],
  },
  {
    type: 'gradient-map',
    label: 'Color Gradient Map',
    proLabel: 'Gradient Map',
    description: 'Map dark shadows to bright highlights along any custom multi-color gradient',
    category: 'Creative',
    order: 40,
    keywords: ['gradient map', 'duotone', 'tritone', 'color ramp', 'sunset'],
  },
  {
    type: 'posterize',
    label: 'Comic Color Steps',
    proLabel: 'Posterize',
    description: 'Snap smooth gradients into bold flat poster & comic color bands',
    category: 'Creative',
    order: 41,
    keywords: ['posterize', 'comic', 'flat', 'bands', 'steps', 'pop art'],
  },
  {
    type: 'threshold',
    label: 'Crisp Ink Cutout',
    proLabel: 'Threshold',
    description: 'Turn any image into pure high-contrast black & white stencil ink',
    category: 'Creative',
    order: 42,
    keywords: ['threshold', 'stencil', 'ink', 'binary', 'black white', 'cutout'],
  },
  {
    type: 'invert',
    label: 'Photo Negative',
    proLabel: 'Invert',
    description: 'Flip colors to their exact negative (all channels or per R/G/B)',
    category: 'Creative',
    order: 43,
    keywords: ['invert', 'negative', 'reverse', 'flip colors'],
  },
  {
    type: 'lut-3d',
    label: 'Movie Color Looks (3D LUT)',
    proLabel: '3D LUT (.cube + 12 Looks)',
    description: 'Apply 12 studio-grade movie color looks or import any custom .cube 3D LUT file',
    category: 'Creative',
    order: 44,
    keywords: ['lut', '3d lut', 'cube', 'color grade', 'film', 'cinema', 'preset', 'teal orange'],
  },
];

let phase3AdjustmentsRegistered = false;

export function registerPhase3Adjustments(): void {
  if (phase3AdjustmentsRegistered) return;
  phase3AdjustmentsRegistered = true;

  panelRegistry.register({
    id: 'adjust',
    label: 'Color & Smart Filters',
    shortLabel: 'Color & FX',
    description: '15 non-destructive GPU adjustment layers, live histogram, Curves, 3D LUTs & Smart Filters',
    order: 15,
  });

  for (const meta of PHASE3_ADJUSTMENT_META) {
    adjustmentRegistry.register({
      type: meta.type,
      label: meta.label,
      proLabel: meta.proLabel,
      description: meta.description,
      category: meta.category,
      order: meta.order,
      createDefault: () => createDefaultAdjustmentConfig(meta.type),
    });

    commandRegistry.register({
      id: `adj.add.${meta.type}`,
      label: `Add Adjustment: ${meta.label}`,
      subtitle: `${meta.proLabel} — ${meta.description}`,
      category: 'Looks',
      keywords: ['adjustment', 'layer', 'non-destructive', meta.type, meta.label.toLowerCase(), meta.proLabel.toLowerCase(), ...meta.keywords],
    });
  }
}

registerPhase3Adjustments();

// ============================================================================
// CPU Reference Implementation (Pixel-Compatible with WebGL2 Shader)
// ============================================================================

function rgbToHsl01(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return [h, s, l];
}

function hslToRgb01(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  if (s <= 0.00001) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (tIn: number) => {
    let t = tIn;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const hNorm = hn / 360;
  return [hue2rgb(hNorm + 1 / 3), hue2rgb(hNorm), hue2rgb(hNorm - 1 / 3)];
}

function angularDistDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function applyLevelsChannel(
  v: number,
  inBlack: number,
  gamma: number,
  inWhite: number,
  outBlack: number,
  outWhite: number
): number {
  const ib = inBlack / 255;
  const iw = Math.max(ib + 1 / 255, inWhite / 255);
  const ob = outBlack / 255;
  const ow = outWhite / 255;
  const invG = 1 / Math.max(0.05, gamma);
  const norm = clamp01((v - ib) / (iw - ib));
  const curved = Math.pow(norm, invG);
  return clamp01(ob + curved * (ow - ob));
}

function preserveLumaCpu(
  origR: number,
  origG: number,
  origB: number,
  r: number,
  g: number,
  b: number
): [number, number, number] {
  const origL = 0.2126 * origR + 0.7152 * origG + 0.0722 * origB;
  const curL = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const diff = origL - curL;
  return [clamp01(r + diff), clamp01(g + diff), clamp01(b + diff)];
}

function applySeparableGaussianRgbCpu(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radiusPx: number
): Uint8ClampedArray {
  const r = Math.max(1, Math.round(radiusPx));
  const n = width * height;
  const chR = new Float32Array(n);
  const chG = new Float32Array(n);
  const chB = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    chR[p] = data[i];
    chG[p] = data[i + 1];
    chB[p] = data[i + 2];
  }
  const passR = Math.max(1, Math.round(r * 0.55));
  const bR = boxFilterFloat(boxFilterFloat(boxFilterFloat(chR, width, height, passR), width, height, passR), width, height, passR);
  const bG = boxFilterFloat(boxFilterFloat(boxFilterFloat(chG, width, height, passR), width, height, passR), width, height, passR);
  const bB = boxFilterFloat(boxFilterFloat(boxFilterFloat(chB, width, height, passR), width, height, passR), width, height, passR);
  const out = new Uint8ClampedArray(data.length);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    out[i] = clamp255(bR[p]);
    out[i + 1] = clamp255(bG[p]);
    out[i + 2] = clamp255(bB[p]);
    out[i + 3] = data[i + 3];
  }
  return out;
}

export interface AdjustmentApplyOptions {
  opacity01: number;
  blendMode?: BlendMode27;
  blendIf?: BlendIfConfig;
  maskAlpha?: Float32Array | null;
  clipAlpha?: Float32Array | null;
  scale?: number;
}

/**
 * Pixel-compatible deterministic CPU implementation of all 15 Phase 3 adjustments
 * plus legacy `basic-glow`, honoring Layer Mask (Density + Feather + Invert + Offset),
 * Clipping Mask, Opacity, all 27 Blend Modes, and Blend If.
 */
export function applyAdjustmentToRgbaCpu(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  adj: AdjustmentConfig,
  opts: AdjustmentApplyOptions
): void {
  const opacity01 = clamp01(opts.opacity01);
  if (opacity01 <= 0.0001) return;

  const blendMode: BlendMode27 = opts.blendMode ?? 'normal';
  const activeBlendIf = isBlendIfActive(opts.blendIf) ? opts.blendIf : undefined;
  const maskAlpha = opts.maskAlpha ?? null;
  const clipAlpha = opts.clipAlpha ?? null;
  const scale = opts.scale ?? 1;

  // Precompute adjustment-specific lookup structures outside pixel loop
  const lut1d = adj.type === 'curves' || adj.type === 'gradient-map' ? buildAdjustmentLut1D(adj) : null;
  const lut3d = adj.type === 'lut-3d' ? resolveCubeLutForAdjustment(adj) : null;
  const p = adj.type === 'basic-glow' ? null : adj.params;

  // Pre-unpack common parameters
  let basicB = 1, basicC = 1, basicS = 1, basicHasHue = false;
  let h00 = 1, h01 = 0, h02 = 0, h10 = 0, h11 = 1, h12 = 0, h20 = 0, h21 = 0, h22 = 1;
  let basicBlurSrc: Uint8ClampedArray | null = null;
  if (adj.type === 'basic-glow') {
    basicB = (adj.brightness ?? 100) / 100;
    basicC = (adj.contrast ?? 100) / 100;
    basicS = (adj.saturation ?? 100) / 100;
    const hueRad = ((adj.hue ?? 0) * Math.PI) / 180;
    basicHasHue = Math.abs(adj.hue ?? 0) > 0.01;
    const cosH = Math.cos(hueRad);
    const sinH = Math.sin(hueRad);
    h00 = 0.213 + cosH * 0.787 - sinH * 0.213;
    h01 = 0.715 - cosH * 0.715 - sinH * 0.715;
    h02 = 0.072 - cosH * 0.072 + sinH * 0.928;
    h10 = 0.213 - cosH * 0.213 + sinH * 0.143;
    h11 = 0.715 + cosH * 0.285 + sinH * 0.140;
    h12 = 0.072 - cosH * 0.072 - sinH * 0.283;
    h20 = 0.213 - cosH * 0.213 - sinH * 0.787;
    h21 = 0.715 - cosH * 0.715 + sinH * 0.715;
    h22 = 0.072 + cosH * 0.928 + sinH * 0.072;
    if ((adj.blur ?? 0) > 0.2) {
      basicBlurSrc = applySeparableGaussianRgbCpu(data, width, height, Math.max(1, adj.blur * scale));
    }
  }

  const bcBrightOff = p ? numParam(p, 'brightness', 0) / 250 : 0;
  const bcContrast = p ? numParam(p, 'contrast', 0) : 0;
  const bcLegacy = p ? boolParam(p, 'legacy', false) : false;
  const bcCFac = bcLegacy
    ? 1 + bcContrast / 100
    : bcContrast >= 0
      ? 1 + (bcContrast / 100) * 1.5
      : 1 + (bcContrast / 100) * 0.85;

  const lvInB = p ? numParam(p, 'inBlack', 0) : 0;
  const lvGamma = p ? numParam(p, 'gamma', 1) : 1;
  const lvInW = p ? numParam(p, 'inWhite', 255) : 255;
  const lvOutB = p ? numParam(p, 'outBlack', 0) : 0;
  const lvOutW = p ? numParam(p, 'outWhite', 255) : 255;
  const lvRInB = p ? numParam(p, 'rInBlack', 0) : 0;
  const lvRGamma = p ? numParam(p, 'rGamma', 1) : 1;
  const lvRInW = p ? numParam(p, 'rInWhite', 255) : 255;
  const lvROutB = p ? numParam(p, 'rOutBlack', 0) : 0;
  const lvROutW = p ? numParam(p, 'rOutWhite', 255) : 255;
  const lvGInB = p ? numParam(p, 'gInBlack', 0) : 0;
  const lvGGamma = p ? numParam(p, 'gGamma', 1) : 1;
  const lvGInW = p ? numParam(p, 'gInWhite', 255) : 255;
  const lvGOutB = p ? numParam(p, 'gOutBlack', 0) : 0;
  const lvGOutW = p ? numParam(p, 'gOutWhite', 255) : 255;
  const lvBInB = p ? numParam(p, 'bInBlack', 0) : 0;
  const lvBGamma = p ? numParam(p, 'bGamma', 1) : 1;
  const lvBInW = p ? numParam(p, 'bInWhite', 255) : 255;
  const lvBOutB = p ? numParam(p, 'bOutBlack', 0) : 0;
  const lvBOutW = p ? numParam(p, 'bOutWhite', 255) : 255;

  const expMul = p ? Math.pow(2, numParam(p, 'exposure', 0)) : 1;
  const expOff = p ? numParam(p, 'offset', 0) : 0;
  const expInvGamma = p ? 1 / Math.max(0.05, numParam(p, 'gamma', 1)) : 1;

  const vibVal = p ? numParam(p, 'vibrance', 0) / 100 : 0;
  const vibSat = p ? numParam(p, 'saturation', 0) / 100 : 0;

  const hslMasterH = p ? numParam(p, 'masterHue', 0) : 0;
  const hslMasterS = p ? numParam(p, 'masterSat', 0) : 0;
  const hslMasterL = p ? numParam(p, 'masterLight', 0) : 0;
  const hslColorize = p ? boolParam(p, 'colorize', false) : false;
  const hslBands = p && adj.type === 'hue-saturation' ? getHslBandsFromParams(p) : null;

  const cbShR = p ? numParam(p, 'shadowsCyanRed', 0) / 100 : 0;
  const cbShG = p ? numParam(p, 'shadowsMagentaGreen', 0) / 100 : 0;
  const cbShB = p ? numParam(p, 'shadowsYellowBlue', 0) / 100 : 0;
  const cbMidR = p ? numParam(p, 'midtonesCyanRed', 0) / 100 : 0;
  const cbMidG = p ? numParam(p, 'midtonesMagentaGreen', 0) / 100 : 0;
  const cbMidB = p ? numParam(p, 'midtonesYellowBlue', 0) / 100 : 0;
  const cbHiR = p ? numParam(p, 'highlightsCyanRed', 0) / 100 : 0;
  const cbHiG = p ? numParam(p, 'highlightsMagentaGreen', 0) / 100 : 0;
  const cbHiB = p ? numParam(p, 'highlightsYellowBlue', 0) / 100 : 0;
  const cbPreserveL = p ? boolParam(p, 'preserveLuminosity', true) : true;

  const bwR = p ? numParam(p, 'reds', 40) / 100 : 0.4;
  const bwY = p ? numParam(p, 'yellows', 60) / 100 : 0.6;
  const bwG = p ? numParam(p, 'greens', 40) / 100 : 0.4;
  const bwC = p ? numParam(p, 'cyans', 60) / 100 : 0.6;
  const bwB = p ? numParam(p, 'blues', 20) / 100 : 0.2;
  const bwM = p ? numParam(p, 'magentas', 80) / 100 : 0.8;
  const bwTintOn = p ? boolParam(p, 'tintEnabled', false) : false;
  const bwTintRgb = p ? parseHexRgb01(strParam(p, 'tintColor', '#E5C39C')) : ([0.9, 0.76, 0.61] as [number, number, number]);
  const bwTintAmt = p ? clamp01(numParam(p, 'tintAmount', 35) / 100) : 0.35;

  const pfRgb = p ? parseHexRgb01(strParam(p, 'color', '#EC8A00')) : ([0.92, 0.54, 0] as [number, number, number]);
  const pfDensity = p ? clamp01(numParam(p, 'density', 25) / 100) : 0.25;
  const pfPreserveL = p ? boolParam(p, 'preserveLuminosity', true) : true;

  const cmRR = p ? numParam(p, 'rr', 100) / 100 : 1;
  const cmRG = p ? numParam(p, 'rg', 0) / 100 : 0;
  const cmRB = p ? numParam(p, 'rb', 0) / 100 : 0;
  const cmRC = p ? numParam(p, 'rConst', 0) / 100 : 0;
  const cmGR = p ? numParam(p, 'gr', 0) / 100 : 0;
  const cmGG = p ? numParam(p, 'gg', 100) / 100 : 1;
  const cmGB = p ? numParam(p, 'gb', 0) / 100 : 0;
  const cmGC = p ? numParam(p, 'gConst', 0) / 100 : 0;
  const cmBR = p ? numParam(p, 'br', 0) / 100 : 0;
  const cmBG = p ? numParam(p, 'bg', 0) / 100 : 0;
  const cmBB = p ? numParam(p, 'bb', 100) / 100 : 1;
  const cmBC = p ? numParam(p, 'bConst', 0) / 100 : 0;
  const cmMono = p ? boolParam(p, 'monochrome', false) : false;

  const postLevels = p ? Math.max(2, Math.round(numParam(p, 'levels', 6))) : 6;
  const threshNorm = p ? clamp01(numParam(p, 'level', 128) / 255) : 0.5;
  const invAmt = p ? clamp01(numParam(p, 'amount', 100) / 100) : 1;
  const invR = p ? boolParam(p, 'invertR', true) : true;
  const invG = p ? boolParam(p, 'invertG', true) : true;
  const invB = p ? boolParam(p, 'invertB', true) : true;
  const lutIntensity = p ? clamp01(numParam(p, 'intensity', 100) / 100) : 1;

  for (let py = 0; py < height; py++) {
    const rowOff = py * width;
    for (let px = 0; px < width; px++) {
      const idxP = rowOff + px;
      const i = idxP * 4;
      if (data[i + 3] === 0) continue;

      let effOp = opacity01;
      if (maskAlpha) effOp *= maskAlpha[idxP];
      if (clipAlpha) effOp *= clipAlpha[idxP];
      if (effOp <= 0.0001) continue;

      const srcBuf = basicBlurSrc ?? data;
      const dr = data[i] / 255;
      const dg = data[i + 1] / 255;
      const db = data[i + 2] / 255;

      let r = srcBuf[i] / 255;
      let g = srcBuf[i + 1] / 255;
      let b = srcBuf[i + 2] / 255;

      switch (adj.type) {
        case 'basic-glow': {
          r = r * basicB;
          g = g * basicB;
          b = b * basicB;
          r = (r - 0.5) * basicC + 0.5;
          g = (g - 0.5) * basicC + 0.5;
          b = (b - 0.5) * basicC + 0.5;
          const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = luma + (r - luma) * basicS;
          g = luma + (g - luma) * basicS;
          b = luma + (b - luma) * basicS;
          if (basicHasHue) {
            const nr = r * h00 + g * h01 + b * h02;
            const ng = r * h10 + g * h11 + b * h12;
            const nb = r * h20 + g * h21 + b * h22;
            r = nr;
            g = ng;
            b = nb;
          }
          r = clamp01(r);
          g = clamp01(g);
          b = clamp01(b);
          break;
        }
        case 'brightness-contrast': {
          r = clamp01((r + bcBrightOff - 0.5) * bcCFac + 0.5);
          g = clamp01((g + bcBrightOff - 0.5) * bcCFac + 0.5);
          b = clamp01((b + bcBrightOff - 0.5) * bcCFac + 0.5);
          break;
        }
        case 'levels': {
          r = applyLevelsChannel(r, lvRInB, lvRGamma, lvRInW, lvROutB, lvROutW);
          g = applyLevelsChannel(g, lvGInB, lvGGamma, lvGInW, lvGOutB, lvGOutW);
          b = applyLevelsChannel(b, lvBInB, lvBGamma, lvBInW, lvBOutB, lvBOutW);
          r = applyLevelsChannel(r, lvInB, lvGamma, lvInW, lvOutB, lvOutW);
          g = applyLevelsChannel(g, lvInB, lvGamma, lvInW, lvOutB, lvOutW);
          b = applyLevelsChannel(b, lvInB, lvGamma, lvInW, lvOutB, lvOutW);
          break;
        }
        case 'curves': {
          if (lut1d) {
            r = lut1d[clamp255(r * 255) * 4] / 255;
            g = lut1d[clamp255(g * 255) * 4 + 1] / 255;
            b = lut1d[clamp255(b * 255) * 4 + 2] / 255;
          }
          break;
        }
        case 'exposure': {
          r = Math.pow(clamp01(r * expMul + expOff), expInvGamma);
          g = Math.pow(clamp01(g * expMul + expOff), expInvGamma);
          b = Math.pow(clamp01(b * expMul + expOff), expInvGamma);
          break;
        }
        case 'vibrance': {
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const curSat = maxC > 0.0001 ? (maxC - minC) / maxC : 0;
          const effSat = Math.max(0, 1 + vibSat + vibVal * (1 - curSat));
          const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = clamp01(luma + (r - luma) * effSat);
          g = clamp01(luma + (g - luma) * effSat);
          b = clamp01(luma + (b - luma) * effSat);
          break;
        }
        case 'hue-saturation': {
          const [hh, ss, ll] = rgbToHsl01(r, g, b);
          if (hslColorize) {
            const cH = ((hslMasterH % 360) + 360) % 360;
            const cS = clamp01((hslMasterS + 100) / 200);
            const cL = clamp01(ll + (hslMasterL / 100) * 0.5);
            [r, g, b] = hslToRgb01(cH, cS, cL);
          } else {
            let dH = hslMasterH;
            let dS = hslMasterS / 100;
            let dL = (hslMasterL / 100) * 0.5;
            if (hslBands && ss > 0.005) {
              for (const band of HSL_BAND_ORDER) {
                const adjB = hslBands[band.key];
                if (adjB.hue === 0 && adjB.sat === 0 && adjB.lum === 0) continue;
                const dist = angularDistDeg(hh, band.center);
                if (dist < band.width) {
                  const wBand = 1 - dist / band.width;
                  dH += adjB.hue * wBand;
                  dS += (adjB.sat / 100) * wBand;
                  dL += (adjB.lum / 100) * wBand * 0.45;
                }
              }
            }
            [r, g, b] = hslToRgb01(hh + dH, clamp01(ss * Math.max(0, 1 + dS)), clamp01(ll + dL));
          }
          break;
        }
        case 'color-balance': {
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const wS = 1 - smoothstep(0.0, 0.55, l);
          const wH = smoothstep(0.45, 1.0, l);
          const wM = clamp01(1 - Math.abs(l - 0.5) * 2);
          const nr = clamp01(r + (cbShR * wS + cbMidR * wM + cbHiR * wH) * 0.45);
          const ng = clamp01(g + (cbShG * wS + cbMidG * wM + cbHiG * wH) * 0.45);
          const nb = clamp01(b + (cbShB * wS + cbMidB * wM + cbHiB * wH) * 0.45);
          if (cbPreserveL) {
            [r, g, b] = preserveLumaCpu(r, g, b, nr, ng, nb);
          } else {
            r = nr;
            g = ng;
            b = nb;
          }
          break;
        }
        case 'black-white': {
          const minC = Math.min(r, g, b);
          const maxC = Math.max(r, g, b);
          const midC = r + g + b - minC - maxC;
          let wPri = bwR;
          let wSec = bwY;
          if (r >= g && g >= b) {
            wPri = bwR;
            wSec = bwY;
          } else if (g >= r && r >= b) {
            wPri = bwG;
            wSec = bwY;
          } else if (g >= b && b >= r) {
            wPri = bwG;
            wSec = bwC;
          } else if (b >= g && g >= r) {
            wPri = bwB;
            wSec = bwC;
          } else if (b >= r && r >= g) {
            wPri = bwB;
            wSec = bwM;
          } else {
            wPri = bwR;
            wSec = bwM;
          }
          const gray = clamp01(minC + (midC - minC) * wSec + (maxC - midC) * wPri);
          if (bwTintOn) {
            const tr = gray < 0.5 ? bwTintRgb[0] * gray * 2 : 1 - (1 - bwTintRgb[0]) * (1 - gray) * 2;
            const tg = gray < 0.5 ? bwTintRgb[1] * gray * 2 : 1 - (1 - bwTintRgb[1]) * (1 - gray) * 2;
            const tb = gray < 0.5 ? bwTintRgb[2] * gray * 2 : 1 - (1 - bwTintRgb[2]) * (1 - gray) * 2;
            r = clamp01(gray + (tr - gray) * bwTintAmt);
            g = clamp01(gray + (tg - gray) * bwTintAmt);
            b = clamp01(gray + (tb - gray) * bwTintAmt);
          } else {
            r = gray;
            g = gray;
            b = gray;
          }
          break;
        }
        case 'photo-filter': {
          const fr = r * (1 - pfDensity) + r * pfRgb[0] * pfDensity;
          const fg = g * (1 - pfDensity) + g * pfRgb[1] * pfDensity;
          const fb = b * (1 - pfDensity) + b * pfRgb[2] * pfDensity;
          if (pfPreserveL) {
            [r, g, b] = preserveLumaCpu(r, g, b, fr, fg, fb);
          } else {
            r = clamp01(fr);
            g = clamp01(fg);
            b = clamp01(fb);
          }
          break;
        }
        case 'channel-mixer': {
          const nr = clamp01(r * cmRR + g * cmRG + b * cmRB + cmRC);
          if (cmMono) {
            r = nr;
            g = nr;
            b = nr;
          } else {
            const ng = clamp01(r * cmGR + g * cmGG + b * cmGB + cmGC);
            const nb = clamp01(r * cmBR + g * cmBG + b * cmBB + cmBC);
            r = nr;
            g = ng;
            b = nb;
          }
          break;
        }
        case 'gradient-map': {
          if (lut1d) {
            const l = clamp255((0.2126 * r + 0.7152 * g + 0.0722 * b) * 255);
            r = lut1d[l * 4] / 255;
            g = lut1d[l * 4 + 1] / 255;
            b = lut1d[l * 4 + 2] / 255;
          }
          break;
        }
        case 'posterize': {
          const n1 = postLevels - 1;
          r = clamp01(Math.floor(r * n1 + 0.5) / n1);
          g = clamp01(Math.floor(g * n1 + 0.5) / n1);
          b = clamp01(Math.floor(b * n1 + 0.5) / n1);
          break;
        }
        case 'threshold': {
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const v = l >= threshNorm ? 1 : 0;
          r = v;
          g = v;
          b = v;
          break;
        }
        case 'invert': {
          r = invR ? r + (1 - r - r) * invAmt : r;
          g = invG ? g + (1 - g - g) * invAmt : g;
          b = invB ? b + (1 - b - b) * invAmt : b;
          break;
        }
        case 'lut-3d': {
          if (lut3d && lutIntensity > 0) {
            const [lr, lg, lb] = sampleLUT3DTrilinear(lut3d, r, g, b);
            r = r + (lr - r) * lutIntensity;
            g = g + (lg - g) * lutIntensity;
            b = b + (lb - b) * lutIntensity;
          }
          break;
        }
        default:
          break;
      }

      // Blend If (adjusted color = This Layer, backdrop = Underlying)
      if (activeBlendIf) {
        effOp *= evalBlendIfAlpha(activeBlendIf, r, g, b, dr, dg, db);
        if (effOp <= 0.0001) continue;
      }

      if (blendMode === 'dissolve') {
        effOp = effOp >= 1 ? 1 : dissolveHash(px, py) < effOp ? 1 : 0;
        if (effOp <= 0.0001) continue;
      }

      let br = r;
      let bg = g;
      let bb = b;
      if (blendMode !== 'normal' && blendMode !== 'dissolve' && blendMode !== 'pass-through') {
        [br, bg, bb] = blendRgb27(blendMode, dr, dg, db, r, g, b);
      }

      const invOp = 1 - effOp;
      data[i] = clamp255((br * effOp + dr * invOp) * 255);
      data[i + 1] = clamp255((bg * effOp + dg * invOp) * 255);
      data[i + 2] = clamp255((bb * effOp + db * invOp) * 255);
    }
  }
}

// ============================================================================
// WebGL2 Unified 15-Adjustment + Basic-Glow GLSL ES 3.00 Fragment Shader
// ============================================================================

export function adjustmentTypeToShaderInt(type: AdjustmentConfig['type']): number {
  switch (type) {
    case 'basic-glow': return 0;
    case 'brightness-contrast': return 1;
    case 'levels': return 2;
    case 'curves': return 3;
    case 'exposure': return 4;
    case 'vibrance': return 5;
    case 'hue-saturation': return 6;
    case 'color-balance': return 7;
    case 'black-white': return 8;
    case 'photo-filter': return 9;
    case 'channel-mixer': return 10;
    case 'gradient-map': return 11;
    case 'posterize': return 12;
    case 'threshold': return 13;
    case 'invert': return 14;
    case 'lut-3d': return 15;
    default: return 1;
  }
}

export const ADJUSTMENT_PRO_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;

uniform sampler2D u_tex;
uniform sampler2D u_maskTex;
uniform sampler2D u_clipTex;
uniform sampler2D u_lut1d;
uniform sampler2D u_lut3d;

uniform int u_adjType;
uniform int u_hasMask;
uniform float u_maskDensity;
uniform int u_maskInverted;
uniform vec2 u_maskUvOffset;
uniform int u_hasClip;
uniform float u_opacity;
uniform int u_blendMode;
uniform int u_hasBlendIf;
uniform int u_blendIfChannel;
uniform vec4 u_blendIfThis;
uniform vec4 u_blendIfUnder;
uniform vec2 u_resolution;

// Generic packed parameter uniforms (reused cleanly per adjustment type)
uniform vec4 u_p0;
uniform vec4 u_p1;
uniform vec4 u_p2;
uniform vec4 u_p3;
uniform vec4 u_p4;
uniform vec4 u_p5;
uniform vec3 u_hslBands[8];
uniform float u_lut3dSize;
uniform vec3 u_lut3dDomainMin;
uniform vec3 u_lut3dDomainMax;

out vec4 outColor;

${BLEND_27_GLSL_HELPERS}

vec3 rgbToHsl01(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float l = (maxC + minC) * 0.5;
  if (maxC == minC) return vec3(0.0, 0.0, l);
  float d = maxC - minC;
  float s = l > 0.5 ? d / (2.0 - maxC - minC) : d / (maxC + minC);
  float h = 0.0;
  if (maxC == c.r) h = ((c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0)) * 60.0;
  else if (maxC == c.g) h = ((c.b - c.r) / d + 2.0) * 60.0;
  else h = ((c.r - c.g) / d + 4.0) * 60.0;
  return vec3(h, s, l);
}

float hue2rgb(float p, float q, float tIn) {
  float t = tIn;
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb01(vec3 hsl) {
  float h = mod(mod(hsl.x, 360.0) + 360.0, 360.0);
  float s = hsl.y;
  float l = hsl.z;
  if (s <= 0.00001) return vec3(l);
  float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  float p = 2.0 * l - q;
  float hn = h / 360.0;
  return vec3(hue2rgb(p, q, hn + 1.0 / 3.0), hue2rgb(p, q, hn), hue2rgb(p, q, hn - 1.0 / 3.0));
}

float angularDistDeg(float a, float b) {
  float d = mod(abs(a - b), 360.0);
  return d > 180.0 ? 360.0 - d : d;
}

float applyLevelsCh(float v, float ib, float gamma, float iw, float ob, float ow) {
  float denom = max(1.0 / 255.0, iw - ib);
  float norm = clamp((v - ib) / denom, 0.0, 1.0);
  float curved = pow(norm, 1.0 / max(0.05, gamma));
  return clamp(ob + curved * (ow - ob), 0.0, 1.0);
}

vec3 preserveLuma(vec3 orig, vec3 adj) {
  float ol = dot(orig, vec3(0.2126, 0.7152, 0.0722));
  float al = dot(adj, vec3(0.2126, 0.7152, 0.0722));
  return clamp(adj + vec3(ol - al), 0.0, 1.0);
}

vec3 sampleLut3dTiled(vec3 rgb) {
  float s = max(2.0, u_lut3dSize);
  vec3 denom = max(vec3(0.000001), u_lut3dDomainMax - u_lut3dDomainMin);
  vec3 n = clamp((rgb - u_lut3dDomainMin) / denom, 0.0, 1.0) * (s - 1.0);
  float b0 = floor(n.b);
  float b1 = min(s - 1.0, b0 + 1.0);
  float fb = n.b - b0;

  float u0 = (b0 * s + n.r + 0.5) / (s * s);
  float u1 = (b1 * s + n.r + 0.5) / (s * s);
  float v = (n.g + 0.5) / s;

  vec3 c0 = texture(u_lut3d, vec2(u0, v)).rgb;
  vec3 c1 = texture(u_lut3d, vec2(u1, v)).rgb;
  return clamp(mix(c0, c1, fb), 0.0, 1.0);
}

void main() {
  vec4 p = texture(u_tex, v_uv);
  if (p.a <= 0.0001) {
    outColor = p;
    return;
  }

  float effOp = u_opacity;
  if (u_hasMask == 1) {
    vec2 mUv = v_uv - u_maskUvOffset;
    float rawM = (mUv.x < 0.0 || mUv.x > 1.0 || mUv.y < 0.0 || mUv.y > 1.0)
      ? 1.0
      : texture(u_maskTex, mUv).r;
    float m = u_maskInverted == 1 ? (1.0 - rawM) : rawM;
    effOp *= (1.0 - u_maskDensity + u_maskDensity * m);
  }
  if (u_hasClip == 1) {
    effOp *= texture(u_clipTex, v_uv).a;
  }
  if (effOp <= 0.0001) {
    outColor = p;
    return;
  }

  vec3 d = p.rgb;
  vec3 c = d;

  if (u_adjType == 0) {
    // basic-glow: p0 = (brightness, contrast, saturation, hueRad)
    c = c * u_p0.x;
    c = (c - 0.5) * u_p0.y + 0.5;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, u_p0.z);
    float cosH = cos(u_p0.w);
    float sinH = sin(u_p0.w);
    mat3 hueMat = mat3(
      0.213 + cosH * 0.787 - sinH * 0.213, 0.213 - cosH * 0.213 + sinH * 0.143, 0.213 - cosH * 0.213 - sinH * 0.787,
      0.715 - cosH * 0.715 - sinH * 0.715, 0.715 + cosH * 0.285 + sinH * 0.140, 0.715 - cosH * 0.715 + sinH * 0.715,
      0.072 - cosH * 0.072 + sinH * 0.928, 0.072 - cosH * 0.072 - sinH * 0.283, 0.072 + cosH * 0.928 + sinH * 0.072
    );
    c = clamp(hueMat * c, 0.0, 1.0);
  } else if (u_adjType == 1) {
    // brightness-contrast: p0 = (brightOff, contrastFactor, 0, 0)
    c = clamp((c + u_p0.x - 0.5) * u_p0.y + 0.5, 0.0, 1.0);
  } else if (u_adjType == 2) {
    // levels:
    // p0 = (inB, gamma, inW, outB), p1 = (outW, rInB, rGamma, rInW)
    // p2 = (rOutB, rOutW, gInB, gGamma), p3 = (gInW, gOutB, gOutW, bInB)
    // p4 = (bGamma, bInW, bOutB, bOutW)
    c.r = applyLevelsCh(c.r, u_p1.y, u_p1.z, u_p1.w, u_p2.x, u_p2.y);
    c.g = applyLevelsCh(c.g, u_p2.z, u_p2.w, u_p3.x, u_p3.y, u_p3.z);
    c.b = applyLevelsCh(c.b, u_p3.w, u_p4.x, u_p4.y, u_p4.z, u_p4.w);
    c.r = applyLevelsCh(c.r, u_p0.x, u_p0.y, u_p0.z, u_p0.w, u_p1.x);
    c.g = applyLevelsCh(c.g, u_p0.x, u_p0.y, u_p0.z, u_p0.w, u_p1.x);
    c.b = applyLevelsCh(c.b, u_p0.x, u_p0.y, u_p0.z, u_p0.w, u_p1.x);
  } else if (u_adjType == 3) {
    // curves via 256x1 RGBA LUT
    float ur = (c.r * 255.0 + 0.5) / 256.0;
    float ug = (c.g * 255.0 + 0.5) / 256.0;
    float ub = (c.b * 255.0 + 0.5) / 256.0;
    c = vec3(texture(u_lut1d, vec2(ur, 0.5)).r, texture(u_lut1d, vec2(ug, 0.5)).g, texture(u_lut1d, vec2(ub, 0.5)).b);
  } else if (u_adjType == 4) {
    // exposure: p0 = (expMul, offset, invGamma, 0)
    c = pow(clamp(c * u_p0.x + u_p0.y, 0.0, 1.0), vec3(u_p0.z));
  } else if (u_adjType == 5) {
    // vibrance: p0 = (vibrance01, sat01, 0, 0)
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float curSat = maxC > 0.0001 ? (maxC - minC) / maxC : 0.0;
    float effSat = max(0.0, 1.0 + u_p0.y + u_p0.x * (1.0 - curSat));
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = clamp(vec3(luma) + (c - vec3(luma)) * effSat, 0.0, 1.0);
  } else if (u_adjType == 6) {
    // hue-saturation (Master + 8 color bands): p0 = (masterH, masterS, masterL, colorize)
    vec3 hsl = rgbToHsl01(c);
    if (u_p0.w > 0.5) {
      float ch = mod(mod(u_p0.x, 360.0) + 360.0, 360.0);
      float cs = clamp((u_p0.y + 100.0) / 200.0, 0.0, 1.0);
      float cl = clamp(hsl.z + (u_p0.z / 100.0) * 0.5, 0.0, 1.0);
      c = hslToRgb01(vec3(ch, cs, cl));
    } else {
      float dH = u_p0.x;
      float dS = u_p0.y / 100.0;
      float dL = (u_p0.z / 100.0) * 0.5;
      float centers[8] = float[8](0.0, 30.0, 60.0, 120.0, 185.0, 235.0, 280.0, 325.0);
      float widths[8] = float[8](30.0, 30.0, 35.0, 55.0, 40.0, 45.0, 35.0, 35.0);
      if (hsl.y > 0.005) {
        for (int b = 0; b < 8; b++) {
          vec3 adjB = u_hslBands[b];
          float dist = angularDistDeg(hsl.x, centers[b]);
          if (dist < widths[b]) {
            float wB = 1.0 - dist / widths[b];
            dH += adjB.x * wB;
            dS += adjB.y * wB;
            dL += adjB.z * wB * 0.45;
          }
        }
      }
      c = hslToRgb01(vec3(hsl.x + dH, clamp(hsl.y * max(0.0, 1.0 + dS), 0.0, 1.0), clamp(hsl.z + dL, 0.0, 1.0)));
    }
  } else if (u_adjType == 7) {
    // color-balance: p0=shadows, p1=midtones, p2=highlights, p3.x=preserveLuma
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float wS = 1.0 - smoothstep(0.0, 0.55, l);
    float wH = smoothstep(0.45, 1.0, l);
    float wM = clamp(1.0 - abs(l - 0.5) * 2.0, 0.0, 1.0);
    vec3 shifted = clamp(c + (u_p0.rgb * wS + u_p1.rgb * wM + u_p2.rgb * wH) * 0.45, 0.0, 1.0);
    c = u_p3.x > 0.5 ? preserveLuma(c, shifted) : shifted;
  } else if (u_adjType == 8) {
    // black-white: p0=(r,y,g,c), p1=(b,m,tintOn,tintAmt), p2=(tintR,tintG,tintB,0)
    float minC = min(c.r, min(c.g, c.b));
    float maxC = max(c.r, max(c.g, c.b));
    float midC = c.r + c.g + c.b - minC - maxC;
    float wPri = u_p0.x;
    float wSec = u_p0.y;
    if (c.r >= c.g && c.g >= c.b) { wPri = u_p0.x; wSec = u_p0.y; }
    else if (c.g >= c.r && c.r >= c.b) { wPri = u_p0.z; wSec = u_p0.y; }
    else if (c.g >= c.b && c.b >= c.r) { wPri = u_p0.z; wSec = u_p0.w; }
    else if (c.b >= c.g && c.g >= c.r) { wPri = u_p1.x; wSec = u_p0.w; }
    else if (c.b >= c.r && c.r >= c.g) { wPri = u_p1.x; wSec = u_p1.y; }
    else { wPri = u_p0.x; wSec = u_p1.y; }
    float gray = clamp(minC + (midC - minC) * wSec + (maxC - midC) * wPri, 0.0, 1.0);
    if (u_p1.z > 0.5) {
      vec3 tinted = mix(u_p2.rgb * gray * 2.0, vec3(1.0) - (vec3(1.0) - u_p2.rgb) * (1.0 - gray) * 2.0, step(0.5, gray));
      c = clamp(mix(vec3(gray), tinted, u_p1.w), 0.0, 1.0);
    } else {
      c = vec3(gray);
    }
  } else if (u_adjType == 9) {
    // photo-filter: p0=(r,g,b,density), p1.x=preserveLuma
    vec3 filtered = mix(c, c * u_p0.rgb, u_p0.w);
    c = u_p1.x > 0.5 ? preserveLuma(c, filtered) : clamp(filtered, 0.0, 1.0);
  } else if (u_adjType == 10) {
    // channel-mixer: p0=(rr,rg,rb,rc), p1=(gr,gg,gb,gc), p2=(br,bg,bb,bc), p3.x=mono
    float nr = clamp(dot(c, u_p0.rgb) + u_p0.w, 0.0, 1.0);
    if (u_p3.x > 0.5) {
      c = vec3(nr);
    } else {
      float ng = clamp(dot(c, u_p1.rgb) + u_p1.w, 0.0, 1.0);
      float nb = clamp(dot(c, u_p2.rgb) + u_p2.w, 0.0, 1.0);
      c = vec3(nr, ng, nb);
    }
  } else if (u_adjType == 11) {
    // gradient-map via 256x1 RGBA LUT
    float l = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    float ul = (l * 255.0 + 0.5) / 256.0;
    c = texture(u_lut1d, vec2(ul, 0.5)).rgb;
  } else if (u_adjType == 12) {
    // posterize: p0.x = levels - 1
    float n1 = max(1.0, u_p0.x);
    c = clamp(floor(c * n1 + 0.5) / n1, 0.0, 1.0);
  } else if (u_adjType == 13) {
    // threshold: p0.x = level / 255
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = vec3(l >= u_p0.x ? 1.0 : 0.0);
  } else if (u_adjType == 14) {
    // invert: p0 = (amount, invR, invG, invB)
    c = vec3(
      u_p0.y > 0.5 ? mix(c.r, 1.0 - c.r, u_p0.x) : c.r,
      u_p0.z > 0.5 ? mix(c.g, 1.0 - c.g, u_p0.x) : c.g,
      u_p0.w > 0.5 ? mix(c.b, 1.0 - c.b, u_p0.x) : c.b
    );
  } else if (u_adjType == 15) {
    // lut-3d: p0.x = intensity
    vec3 lutRgb = sampleLut3dTiled(c);
    c = mix(c, lutRgb, u_p0.x);
  }

  // Blend If (This Layer = adjusted color c, Underlying = backdrop d)
  if (u_hasBlendIf == 1 && effOp > 0.0001) {
    float tv = extractBlendIfChannel(u_blendIfChannel, c);
    float uv = extractBlendIfChannel(u_blendIfChannel, d);
    effOp *= evalBlendIfRange(tv, u_blendIfThis) * evalBlendIfRange(uv, u_blendIfUnder);
  }

  if (u_blendMode == 1) {
    vec2 pxCoord = vec2(gl_FragCoord.x - 0.5, u_resolution.y - gl_FragCoord.y - 0.5);
    effOp = effOp <= 0.0 ? 0.0 : (effOp >= 1.0 ? 1.0 : (dissolveHash(pxCoord) < effOp ? 1.0 : 0.0));
  }

  if (effOp <= 0.0001) {
    outColor = p;
    return;
  }

  vec3 blended = (u_blendMode == 0 || u_blendMode == 1) ? c : blendRgb27(u_blendMode, d, c);
  outColor = vec4(clamp(mix(d, blended, effOp), 0.0, 1.0), p.a);
}
`;

/**
 * Binds all type-specific parameter uniforms for `ADJUSTMENT_PRO_FRAG_SRC`.
 * Keeps `webgl2Compositor.ts` minimal and cleanly isolated.
 */
export function bindAdjustmentProUniforms(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  adj: AdjustmentConfig,
  opts: {
    opacity01: number;
    blendMode: BlendMode27;
    blendIf?: BlendIfConfig;
    width: number;
    height: number;
  }
): void {
  gl.uniform1i(gl.getUniformLocation(prog, 'u_adjType'), adjustmentTypeToShaderInt(adj.type));
  gl.uniform1f(gl.getUniformLocation(prog, 'u_opacity'), opts.opacity01);
  gl.uniform1i(gl.getUniformLocation(prog, 'u_blendMode'), blendModeToShaderInt(opts.blendMode));
  gl.uniform2f(gl.getUniformLocation(prog, 'u_resolution'), opts.width, opts.height);

  const activeBI = isBlendIfActive(opts.blendIf) ? opts.blendIf! : null;
  gl.uniform1i(gl.getUniformLocation(prog, 'u_hasBlendIf'), activeBI ? 1 : 0);
  if (activeBI) {
    gl.uniform1i(gl.getUniformLocation(prog, 'u_blendIfChannel'), blendIfChannelToInt(activeBI.channel));
    gl.uniform4f(
      gl.getUniformLocation(prog, 'u_blendIfThis'),
      activeBI.thisLayer.blackMin / 255,
      activeBI.thisLayer.blackMax / 255,
      activeBI.thisLayer.whiteMin / 255,
      activeBI.thisLayer.whiteMax / 255
    );
    gl.uniform4f(
      gl.getUniformLocation(prog, 'u_blendIfUnder'),
      activeBI.underlying.blackMin / 255,
      activeBI.underlying.blackMax / 255,
      activeBI.underlying.whiteMin / 255,
      activeBI.underlying.whiteMax / 255
    );
  }

  if (adj.type === 'basic-glow') {
    gl.uniform4f(
      gl.getUniformLocation(prog, 'u_p0'),
      (adj.brightness ?? 100) / 100,
      (adj.contrast ?? 100) / 100,
      (adj.saturation ?? 100) / 100,
      ((adj.hue ?? 0) * Math.PI) / 180
    );
    return;
  }

  const p = adj.params;
  switch (adj.type) {
    case 'brightness-contrast': {
      const bOff = numParam(p, 'brightness', 0) / 250;
      const cVal = numParam(p, 'contrast', 0);
      const legacy = boolParam(p, 'legacy', false);
      const cFac = legacy ? 1 + cVal / 100 : cVal >= 0 ? 1 + (cVal / 100) * 1.5 : 1 + (cVal / 100) * 0.85;
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p0'), bOff, cFac, 0, 0);
      break;
    }
    case 'levels': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numParam(p, 'inBlack', 0) / 255,
        numParam(p, 'gamma', 1),
        numParam(p, 'inWhite', 255) / 255,
        numParam(p, 'outBlack', 0) / 255
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p1'),
        numParam(p, 'outWhite', 255) / 255,
        numParam(p, 'rInBlack', 0) / 255,
        numParam(p, 'rGamma', 1),
        numParam(p, 'rInWhite', 255) / 255
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p2'),
        numParam(p, 'rOutBlack', 0) / 255,
        numParam(p, 'rOutWhite', 255) / 255,
        numParam(p, 'gInBlack', 0) / 255,
        numParam(p, 'gGamma', 1)
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p3'),
        numParam(p, 'gInWhite', 255) / 255,
        numParam(p, 'gOutBlack', 0) / 255,
        numParam(p, 'gOutWhite', 255) / 255,
        numParam(p, 'bInBlack', 0) / 255
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p4'),
        numParam(p, 'bGamma', 1),
        numParam(p, 'bInWhite', 255) / 255,
        numParam(p, 'bOutBlack', 0) / 255,
        numParam(p, 'bOutWhite', 255) / 255
      );
      break;
    }
    case 'exposure': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        Math.pow(2, numParam(p, 'exposure', 0)),
        numParam(p, 'offset', 0),
        1 / Math.max(0.05, numParam(p, 'gamma', 1)),
        0
      );
      break;
    }
    case 'vibrance': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numParam(p, 'vibrance', 0) / 100,
        numParam(p, 'saturation', 0) / 100,
        0,
        0
      );
      break;
    }
    case 'hue-saturation': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numParam(p, 'masterHue', 0),
        numParam(p, 'masterSat', 0),
        numParam(p, 'masterLight', 0),
        boolParam(p, 'colorize', false) ? 1 : 0
      );
      const bands = getHslBandsFromParams(p);
      const packed = new Float32Array(24);
      HSL_BAND_ORDER.forEach((b, idx) => {
        packed[idx * 3] = bands[b.key].hue;
        packed[idx * 3 + 1] = bands[b.key].sat / 100;
        packed[idx * 3 + 2] = bands[b.key].lum / 100;
      });
      gl.uniform3fv(gl.getUniformLocation(prog, 'u_hslBands'), packed);
      break;
    }
    case 'color-balance': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numParam(p, 'shadowsCyanRed', 0) / 100,
        numParam(p, 'shadowsMagentaGreen', 0) / 100,
        numParam(p, 'shadowsYellowBlue', 0) / 100,
        0
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p1'),
        numParam(p, 'midtonesCyanRed', 0) / 100,
        numParam(p, 'midtonesMagentaGreen', 0) / 100,
        numParam(p, 'midtonesYellowBlue', 0) / 100,
        0
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p2'),
        numParam(p, 'highlightsCyanRed', 0) / 100,
        numParam(p, 'highlightsMagentaGreen', 0) / 100,
        numParam(p, 'highlightsYellowBlue', 0) / 100,
        0
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p3'),
        boolParam(p, 'preserveLuminosity', true) ? 1 : 0,
        0,
        0,
        0
      );
      break;
    }
    case 'black-white': {
      const [tr, tg, tb] = parseHexRgb01(strParam(p, 'tintColor', '#E5C39C'));
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numParam(p, 'reds', 40) / 100,
        numParam(p, 'yellows', 60) / 100,
        numParam(p, 'greens', 40) / 100,
        numParam(p, 'cyans', 60) / 100
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p1'),
        numParam(p, 'blues', 20) / 100,
        numParam(p, 'magentas', 80) / 100,
        boolParam(p, 'tintEnabled', false) ? 1 : 0,
        clamp01(numParam(p, 'tintAmount', 35) / 100)
      );
      gl.uniform4f(gl.getUniformLocation(prog, 'u_p2'), tr, tg, tb, 0);
      break;
    }
    case 'photo-filter': {
      const [r, g, b] = parseHexRgb01(strParam(p, 'color', '#EC8A00'));
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        r,
        g,
        b,
        clamp01(numParam(p, 'density', 25) / 100)
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p1'),
        boolParam(p, 'preserveLuminosity', true) ? 1 : 0,
        0,
        0,
        0
      );
      break;
    }
    case 'channel-mixer': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        numParam(p, 'rr', 100) / 100,
        numParam(p, 'rg', 0) / 100,
        numParam(p, 'rb', 0) / 100,
        numParam(p, 'rConst', 0) / 100
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p1'),
        numParam(p, 'gr', 0) / 100,
        numParam(p, 'gg', 100) / 100,
        numParam(p, 'gb', 0) / 100,
        numParam(p, 'gConst', 0) / 100
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p2'),
        numParam(p, 'br', 0) / 100,
        numParam(p, 'bg', 0) / 100,
        numParam(p, 'bb', 100) / 100,
        numParam(p, 'bConst', 0) / 100
      );
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p3'),
        boolParam(p, 'monochrome', false) ? 1 : 0,
        0,
        0,
        0
      );
      break;
    }
    case 'posterize': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        Math.max(1, Math.round(numParam(p, 'levels', 6)) - 1),
        0,
        0,
        0
      );
      break;
    }
    case 'threshold': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        clamp01(numParam(p, 'level', 128) / 255),
        0,
        0,
        0
      );
      break;
    }
    case 'invert': {
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        clamp01(numParam(p, 'amount', 100) / 100),
        boolParam(p, 'invertR', true) ? 1 : 0,
        boolParam(p, 'invertG', true) ? 1 : 0,
        boolParam(p, 'invertB', true) ? 1 : 0
      );
      break;
    }
    case 'lut-3d': {
      const lut = resolveCubeLutForAdjustment(adj);
      gl.uniform4f(
        gl.getUniformLocation(prog, 'u_p0'),
        clamp01(numParam(p, 'intensity', 100) / 100),
        0,
        0,
        0
      );
      gl.uniform1f(gl.getUniformLocation(prog, 'u_lut3dSize'), lut.size);
      gl.uniform3f(
        gl.getUniformLocation(prog, 'u_lut3dDomainMin'),
        lut.domainMin[0],
        lut.domainMin[1],
        lut.domainMin[2]
      );
      gl.uniform3f(
        gl.getUniformLocation(prog, 'u_lut3dDomainMax'),
        lut.domainMax[0],
        lut.domainMax[1],
        lut.domainMax[2]
      );
      break;
    }
    default:
      break;
  }
}
