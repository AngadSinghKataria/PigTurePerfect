import { boxFilterFloat } from '@/lib/engines/matting';
import type { BlendMode27, GradientStop, LayerStylesConfig } from '../types';
import { BLEND_27_GLSL_HELPERS, blendRgb27 } from './blendShaders';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function parseHexRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#000000').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      (parseInt(clean[0] + clean[0], 16) || 0) / 255,
      (parseInt(clean[1] + clean[1], 16) || 0) / 255,
      (parseInt(clean[2] + clean[2], 16) || 0) / 255,
    ];
  }
  if (clean.length >= 6) {
    return [
      (parseInt(clean.slice(0, 2), 16) || 0) / 255,
      (parseInt(clean.slice(2, 4), 16) || 0) / 255,
      (parseInt(clean.slice(4, 6), 16) || 0) / 255,
    ];
  }
  return [0, 0, 0];
}

// ============================================================================
// Style Metadata, Defaults & Plain-English Presets
// ============================================================================

export function hasActiveLayerStyles(styles?: LayerStylesConfig): boolean {
  if (!styles || !styles.enabled) return false;
  return Boolean(
    styles.dropShadow?.enabled ||
      styles.innerShadow?.enabled ||
      styles.outerGlow?.enabled ||
      styles.innerGlow?.enabled ||
      styles.stroke?.enabled ||
      styles.bevelEmboss?.enabled ||
      styles.colorOverlay?.enabled ||
      styles.gradientOverlay?.enabled ||
      styles.patternOverlay?.enabled
  );
}

export function getActiveLayerStyleBadges(styles?: LayerStylesConfig): Array<{ key: string; label: string }> {
  if (!styles || !styles.enabled) return [];
  const out: Array<{ key: string; label: string }> = [];
  if (styles.dropShadow?.enabled) out.push({ key: 'dropShadow', label: 'Drop Shadow' });
  if (styles.innerShadow?.enabled) out.push({ key: 'innerShadow', label: 'Inner Shadow' });
  if (styles.outerGlow?.enabled) out.push({ key: 'outerGlow', label: 'Outer Glow' });
  if (styles.innerGlow?.enabled) out.push({ key: 'innerGlow', label: 'Inner Glow' });
  if (styles.stroke?.enabled) out.push({ key: 'stroke', label: 'Stroke' });
  if (styles.bevelEmboss?.enabled) out.push({ key: 'bevelEmboss', label: 'Bevel & Emboss' });
  if (styles.colorOverlay?.enabled) out.push({ key: 'colorOverlay', label: 'Color Overlay' });
  if (styles.gradientOverlay?.enabled) out.push({ key: 'gradientOverlay', label: 'Gradient Overlay' });
  if (styles.patternOverlay?.enabled) out.push({ key: 'patternOverlay', label: 'Pattern Overlay' });
  return out;
}

export function createDefaultDropShadow(): NonNullable<LayerStylesConfig['dropShadow']> {
  return {
    enabled: true,
    color: '#3B1F16',
    opacity: 65,
    angle: 125,
    distance: 10,
    spread: 15,
    blur: 12,
    blendMode: 'multiply',
  };
}

export function createDefaultInnerShadow(): NonNullable<LayerStylesConfig['innerShadow']> {
  return {
    enabled: true,
    color: '#3B1F16',
    opacity: 55,
    angle: 135,
    distance: 6,
    choke: 10,
    blur: 8,
    blendMode: 'multiply',
  };
}

export function createDefaultOuterGlow(): NonNullable<LayerStylesConfig['outerGlow']> {
  return {
    enabled: true,
    color: '#FF5470',
    opacity: 85,
    spread: 25,
    blur: 16,
    blendMode: 'screen',
  };
}

export function createDefaultInnerGlow(): NonNullable<LayerStylesConfig['innerGlow']> {
  return {
    enabled: true,
    color: '#FFD23F',
    opacity: 75,
    choke: 15,
    blur: 10,
    source: 'edge',
    blendMode: 'screen',
  };
}

export function createDefaultStroke(): NonNullable<LayerStylesConfig['stroke']> {
  return {
    enabled: true,
    color: '#FFFFFF',
    opacity: 100,
    size: 8,
    position: 'outside',
    blendMode: 'normal',
  };
}

export function createDefaultBevelEmboss(): NonNullable<LayerStylesConfig['bevelEmboss']> {
  return {
    enabled: true,
    style: 'inner',
    depth: 120,
    size: 6,
    angle: 120,
    highlightOpacity: 75,
    shadowOpacity: 60,
  };
}

export function createDefaultColorOverlay(): NonNullable<LayerStylesConfig['colorOverlay']> {
  return {
    enabled: true,
    color: '#FF5470',
    opacity: 70,
    blendMode: 'normal',
  };
}

export function createDefaultGradientOverlay(): NonNullable<LayerStylesConfig['gradientOverlay']> {
  return {
    enabled: true,
    stops: [
      { offset: 0, color: '#FF85B3', opacity: 1 },
      { offset: 1, color: '#FFD23F', opacity: 1 },
    ],
    angle: 135,
    type: 'linear',
    opacity: 85,
    blendMode: 'normal',
  };
}

export function createDefaultPatternOverlay(): NonNullable<LayerStylesConfig['patternOverlay']> {
  return {
    enabled: true,
    patternId: 'polka',
    scale: 100,
    opacity: 45,
    blendMode: 'overlay',
  };
}

export interface LayerStylePreset {
  id: string;
  label: string;
  hint: string;
  fillOpacity?: number;
  styles: LayerStylesConfig;
}

export const LAYER_STYLE_PRESETS: ReadonlyArray<LayerStylePreset> = [
  {
    id: 'sticker-outline',
    label: 'Sticker Outline',
    hint: 'Bold white die-cut sticker border + soft pop shadow',
    styles: {
      enabled: true,
      stroke: {
        enabled: true,
        color: '#FFFFFF',
        opacity: 100,
        size: 10,
        position: 'outside',
        blendMode: 'normal',
      },
      dropShadow: {
        enabled: true,
        color: '#3B1F16',
        opacity: 50,
        angle: 115,
        distance: 8,
        spread: 12,
        blur: 10,
        blendMode: 'multiply',
      },
    },
  },
  {
    id: 'soft-pop-shadow',
    label: 'Soft Pop Shadow',
    hint: 'Warm floating card shadow with gentle edge lift',
    styles: {
      enabled: true,
      dropShadow: {
        enabled: true,
        color: '#3B1F16',
        opacity: 55,
        angle: 120,
        distance: 14,
        spread: 10,
        blur: 18,
        blendMode: 'multiply',
      },
      bevelEmboss: {
        enabled: true,
        style: 'inner',
        depth: 65,
        size: 4,
        angle: 120,
        highlightOpacity: 50,
        shadowOpacity: 25,
      },
    },
  },
  {
    id: 'neon-glow',
    label: 'Neon Glow',
    hint: 'Electric bright aura + glowing inner core',
    styles: {
      enabled: true,
      outerGlow: {
        enabled: true,
        color: '#FF3B9A',
        opacity: 95,
        spread: 32,
        blur: 20,
        blendMode: 'screen',
      },
      innerGlow: {
        enabled: true,
        color: '#FFF3B0',
        opacity: 75,
        choke: 15,
        blur: 10,
        source: 'edge',
        blendMode: 'screen',
      },
      stroke: {
        enabled: true,
        color: '#FFFFFF',
        opacity: 90,
        size: 3,
        position: 'center',
        blendMode: 'normal',
      },
    },
  },
  {
    id: 'glossy-badge',
    label: 'Glossy Badge',
    hint: '3D candy bevel + sunset sheen + soft shadow',
    styles: {
      enabled: true,
      bevelEmboss: {
        enabled: true,
        style: 'inner',
        depth: 160,
        size: 8,
        angle: 125,
        highlightOpacity: 85,
        shadowOpacity: 55,
      },
      gradientOverlay: {
        enabled: true,
        stops: [
          { offset: 0, color: '#FF85B3', opacity: 1 },
          { offset: 1, color: '#FFD23F', opacity: 1 },
        ],
        angle: 135,
        type: 'linear',
        opacity: 55,
        blendMode: 'overlay',
      },
      stroke: {
        enabled: true,
        color: '#3B1F16',
        opacity: 100,
        size: 4,
        position: 'outside',
        blendMode: 'normal',
      },
      dropShadow: {
        enabled: true,
        color: '#3B1F16',
        opacity: 45,
        angle: 115,
        distance: 8,
        spread: 8,
        blur: 10,
        blendMode: 'multiply',
      },
    },
  },
  {
    id: 'hollow-outline',
    label: 'Hollow Outline (0% Fill)',
    hint: 'Sets Fill to 0% so only the crisp outline & shadow stay visible',
    fillOpacity: 0,
    styles: {
      enabled: true,
      stroke: {
        enabled: true,
        color: '#FFD23F',
        opacity: 100,
        size: 7,
        position: 'outside',
        blendMode: 'normal',
      },
      dropShadow: {
        enabled: true,
        color: '#3B1F16',
        opacity: 60,
        angle: 125,
        distance: 8,
        spread: 10,
        blur: 8,
        blendMode: 'multiply',
      },
    },
  },
];

export const PATTERN_OVERLAY_PRESETS = [
  { id: 'polka', label: 'Polka Dots' },
  { id: 'stripes', label: 'Diagonal Stripes' },
  { id: 'checker', label: 'Checkerboard' },
  { id: 'grid', label: 'Graph Grid' },
  { id: 'crosshatch', label: 'Comic Hatch' },
] as const;

export function patternIdToInt(patternId: string): number {
  switch (patternId) {
    case 'stripes':
      return 1;
    case 'checker':
      return 2;
    case 'grid':
      return 3;
    case 'crosshatch':
      return 4;
    default:
      return 0; // polka
  }
}

// ============================================================================
// Exact O(W * H) 2D Euclidean Distance Transform (Felzenszwalb & Huttenlocher)
// & O(W * H) Multi-Pass Box Blur Feathering
// ============================================================================

const INF = 1e20;

function edt1d(
  f: Float32Array,
  n: number,
  out: Float32Array,
  v: Int32Array,
  z: Float32Array
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;

  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    out[q] = dx * dx + f[v[k]];
  }
}

/**
 * Computes exact Euclidean distance from every pixel to the nearest pixel where `isSeed[i] === 1`.
 * Strictly O(W * H) independent of stroke radius!
 */
export function computeEuclideanDistanceTransform(
  isSeed: Uint8Array,
  w: number,
  h: number
): Float32Array {
  const n = w * h;
  const grid = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    grid[i] = isSeed[i] ? 0 : INF;
  }

  const maxDim = Math.max(w, h);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  // Columns
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }

  // Rows
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) f[x] = grid[row + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[row + x] = Math.sqrt(d[x]);
  }

  return grid;
}

/**
 * Non-destructive smooth Gaussian-equivalent feathering using 2-pass O(N) sliding box blur.
 * Works identically for Mask Feather, Drop/Inner Shadow, Outer/Inner Glow, and Bevel heightfield.
 */
export function featherAlphaBuffer(
  src: Float32Array,
  w: number,
  h: number,
  radiusPx: number
): Float32Array {
  const r = Math.max(0, Math.round(radiusPx));
  if (r <= 0) return src;
  const p1 = boxFilterFloat(src, w, h, r);
  const p2 = boxFilterFloat(p1, w, h, r);
  return p2;
}

function offsetFloatBuffer(
  src: Float32Array,
  w: number,
  h: number,
  dx: number,
  dy: number,
  fillVal: number
): Float32Array {
  const ix = Math.round(dx);
  const iy = Math.round(dy);
  if (ix === 0 && iy === 0) return src;
  const out = new Float32Array(w * h);
  if (fillVal !== 0) out.fill(fillVal);
  for (let y = 0; y < h; y++) {
    const sy = y - iy;
    if (sy < 0 || sy >= h) continue;
    const dstRow = y * w;
    const srcRow = sy * w;
    for (let x = 0; x < w; x++) {
      const sx = x - ix;
      if (sx < 0 || sx >= w) continue;
      out[dstRow + x] = src[srcRow + sx];
    }
  }
  return out;
}

function applySpreadCurve(a: number, spreadPct: number): number {
  const sp = clamp01(spreadPct / 100);
  if (sp <= 0.001) return clamp01(a);
  const denom = Math.max(0.05, 1 - sp * 0.9);
  return clamp01(a / denom);
}

function evalGradientStops(stops: GradientStop[], t: number): [number, number, number, number] {
  if (!stops || stops.length === 0) return [1, 1, 1, 1];
  const sorted = [...stops].sort((a, b) => a.offset - b.offset);
  const tc = clamp01(t);
  if (tc <= sorted[0].offset) {
    const [r, g, b] = parseHexRgb01(sorted[0].color);
    return [r, g, b, sorted[0].opacity ?? 1];
  }
  const last = sorted[sorted.length - 1];
  if (tc >= last.offset) {
    const [r, g, b] = parseHexRgb01(last.color);
    return [r, g, b, last.opacity ?? 1];
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (tc >= a.offset && tc <= b.offset) {
      const span = Math.max(1e-5, b.offset - a.offset);
      const u = (tc - a.offset) / span;
      const [ar, ag, ab] = parseHexRgb01(a.color);
      const [br, bg, bb] = parseHexRgb01(b.color);
      const ao = a.opacity ?? 1;
      const bo = b.opacity ?? 1;
      return [ar + (br - ar) * u, ag + (bg - ag) * u, ab + (bb - ab) * u, ao + (bo - ao) * u];
    }
  }
  return [1, 1, 1, 1];
}

export function evalPatternPixel(
  patternId: string,
  x: number,
  y: number,
  scalePct: number
): [number, number, number] {
  const cell = Math.max(6, Math.round(24 * (Math.max(15, scalePct) / 100)));
  const fx = ((x % cell) + cell) % cell;
  const fy = ((y % cell) + cell) % cell;

  switch (patternId) {
    case 'stripes': {
      const d = (x + y) % cell;
      const on = ((d + cell) % cell) < cell * 0.45;
      return on ? [1, 1, 1] : [0.22, 0.14, 0.12];
    }
    case 'checker': {
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      return ((cx + cy) & 1) === 0 ? [1, 1, 1] : [0.25, 0.25, 0.3];
    }
    case 'grid': {
      const line = Math.max(1, Math.round(cell * 0.12));
      const on = fx < line || fy < line;
      return on ? [0.22, 0.14, 0.12] : [1, 0.98, 0.95];
    }
    case 'crosshatch': {
      const line = Math.max(1, Math.round(cell * 0.12));
      const d1 = ((x + y) % cell + cell) % cell;
      const d2 = ((x - y) % cell + cell) % cell;
      return d1 < line || d2 < line ? [0.22, 0.14, 0.12] : [1, 0.98, 0.95];
    }
    default: {
      // Polka dots
      const dx = fx - cell * 0.5;
      const dy = fy - cell * 0.5;
      const rad = cell * 0.28;
      return dx * dx + dy * dy <= rad * rad ? [1, 1, 1] : [0.28, 0.18, 0.24];
    }
  }
}

function blendOverPixel(
  out: Uint8ClampedArray,
  idx: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number,
  mode: BlendMode27
): void {
  if (sa <= 0.0001) return;
  const da = out[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0.0001) return;

  const dr = out[idx] / 255;
  const dg = out[idx + 1] / 255;
  const db = out[idx + 2] / 255;

  let br = sr;
  let bg = sg;
  let bb = sb;
  if (mode !== 'normal' && mode !== 'pass-through' && mode !== 'dissolve' && da > 0.0001) {
    [br, bg, bb] = blendRgb27(mode, dr, dg, db, sr, sg, sb);
  }

  const cr = (1 - da) * sr + da * br;
  const cg = (1 - da) * sg + da * bg;
  const cb = (1 - da) * sb + da * bb;
  const invSa = 1 - sa;

  out[idx] = clamp255(((sa * cr + da * invSa * dr) / outA) * 255);
  out[idx + 1] = clamp255(((sa * cg + da * invSa * dg) / outA) * 255);
  out[idx + 2] = clamp255(((sa * cb + da * invSa * db) / outA) * 255);
  out[idx + 3] = clamp255(outA * 255);
}

/**
 * Pure-JS CPU evaluator for ALL 9 non-destructive Layer Styles (`fx`) with true
 * Fill Opacity vs Layer Opacity separation.
 *
 * `bodyBuf` has the layer's full body (with mask applied, before `fillOpacity`).
 * Returns a styled RGBA buffer ready to composite onto the document at `layer.opacity`.
 */
export function applyLayerStylesCpu(
  bodyBuf: Uint8ClampedArray,
  w: number,
  h: number,
  styles: LayerStylesConfig,
  fillOpacity01: number,
  scale = 1
): Uint8ClampedArray {
  const n = w * h;
  const out = new Uint8ClampedArray(n * 4);

  // Extract shape alpha A (0..1) and opaque bounding box
  const alpha = new Float32Array(n);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      const a = bodyBuf[p * 4 + 3] / 255;
      alpha[p] = a;
      if (a > 0.01) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Empty layer -> nothing to style
  if (maxX < minX || maxY < minY) {
    return out;
  }

  const bboxW = Math.max(1, maxX - minX + 1);
  const bboxH = Math.max(1, maxY - minY + 1);

  // Lazily compute EDT only if Stroke or Center Inner Glow needs it
  let distOutside: Float32Array | null = null;
  let distInside: Float32Array | null = null;
  const ensureEdt = (needOutside: boolean, needInside: boolean) => {
    if (needOutside && !distOutside) {
      const seed = new Uint8Array(n);
      for (let i = 0; i < n; i++) seed[i] = alpha[i] >= 0.5 ? 1 : 0;
      distOutside = computeEuclideanDistanceTransform(seed, w, h);
    }
    if (needInside && !distInside) {
      const seed = new Uint8Array(n);
      for (let i = 0; i < n; i++) seed[i] = alpha[i] < 0.5 ? 1 : 0;
      distInside = computeEuclideanDistanceTransform(seed, w, h);
    }
  };

  // --- 1. DROP SHADOW (behind body) ---
  if (styles.dropShadow?.enabled && styles.dropShadow.opacity > 0) {
    const ds = styles.dropShadow;
    const rad = (ds.angle * Math.PI) / 180;
    const dx = Math.cos(rad) * ds.distance * scale;
    const dy = Math.sin(rad) * ds.distance * scale;
    const shifted = offsetFloatBuffer(alpha, w, h, dx, dy, 0);
    const blurred = featherAlphaBuffer(shifted, w, h, ds.blur * scale);
    const [cr, cg, cb] = parseHexRgb01(ds.color);
    const op = clamp01(ds.opacity / 100);
    for (let i = 0; i < n; i++) {
      const sa = applySpreadCurve(blurred[i], ds.spread) * op;
      if (sa > 0.001) {
        blendOverPixel(out, i * 4, cr, cg, cb, sa, 'normal');
      }
    }
  }

  // --- 2. OUTER GLOW (behind body) ---
  if (styles.outerGlow?.enabled && styles.outerGlow.opacity > 0) {
    const og = styles.outerGlow;
    const blurred = featherAlphaBuffer(alpha, w, h, Math.max(1, og.blur * scale));
    const [cr, cg, cb] = parseHexRgb01(og.color);
    const op = clamp01(og.opacity / 100);
    for (let i = 0; i < n; i++) {
      const sa = applySpreadCurve(blurred[i], og.spread) * op;
      if (sa > 0.001) {
        blendOverPixel(out, i * 4, cr, cg, cb, sa, og.blendMode);
      }
    }
  }

  // --- 3. STROKE (Outside or Center rendered behind/around body) ---
  const stroke = styles.stroke?.enabled && styles.stroke.opacity > 0 && styles.stroke.size > 0
    ? styles.stroke
    : null;
  if (stroke && (stroke.position === 'outside' || stroke.position === 'center')) {
    const sz = Math.max(0.75, stroke.size * scale);
    const [cr, cg, cb] = parseHexRgb01(stroke.color);
    const op = clamp01(stroke.opacity / 100);
    if (stroke.position === 'outside') {
      ensureEdt(true, false);
      const dOut = distOutside!;
      for (let i = 0; i < n; i++) {
        const dist = dOut[i];
        if (dist <= sz + 1) {
          const outerEdge = clamp01(sz + 0.5 - dist);
          // Knock out solid interior so outside stroke remains a crisp ring even at Fill=0%
          const ringA = outerEdge * (1 - alpha[i]) * op;
          if (ringA > 0.001) {
            blendOverPixel(out, i * 4, cr, cg, cb, ringA, stroke.blendMode);
          }
        }
      }
    } else {
      // Center stroke spans half outside and half inside
      const half = Math.max(0.5, sz * 0.5);
      ensureEdt(true, true);
      const dOut = distOutside!;
      const dIn = distInside!;
      for (let i = 0; i < n; i++) {
        const aOut = dOut[i] <= half + 1 ? clamp01(half + 0.5 - dOut[i]) : 0;
        const aIn = dIn[i] <= half + 1 ? clamp01(half + 0.5 - dIn[i]) : 0;
        const ringA = Math.min(aOut, aIn > 0 ? 1 : 0) > 0
          ? Math.max(aOut * (1 - alpha[i]), aIn * alpha[i])
          : Math.max(aOut * (1 - alpha[i]), aIn * alpha[i]);
        const sa = clamp01(ringA) * op;
        if (sa > 0.001) {
          blendOverPixel(out, i * 4, cr, cg, cb, sa, stroke.blendMode);
        }
      }
    }
  }

  // --- 4. LAYER BODY AT FILL OPACITY (Fill=0% hides body while keeping all fx!) ---
  if (fillOpacity01 > 0.0001) {
    for (let i = 0; i < n; i++) {
      const idx = i * 4;
      const ba = alpha[i] * fillOpacity01;
      if (ba > 0.0001) {
        blendOverPixel(
          out,
          idx,
          bodyBuf[idx] / 255,
          bodyBuf[idx + 1] / 255,
          bodyBuf[idx + 2] / 255,
          ba,
          'normal'
        );
      }
    }
  }

  // --- 5. COLOR OVERLAY (clipped to shape alpha A) ---
  if (styles.colorOverlay?.enabled && styles.colorOverlay.opacity > 0) {
    const co = styles.colorOverlay;
    const [cr, cg, cb] = parseHexRgb01(co.color);
    const op = clamp01(co.opacity / 100);
    for (let i = 0; i < n; i++) {
      const sa = alpha[i] * op;
      if (sa > 0.001) {
        blendOverPixel(out, i * 4, cr, cg, cb, sa, co.blendMode);
      }
    }
  }

  // --- 6. GRADIENT OVERLAY (linear or radial across layer bounding box, clipped to A) ---
  if (styles.gradientOverlay?.enabled && styles.gradientOverlay.opacity > 0) {
    const go = styles.gradientOverlay;
    const op = clamp01(go.opacity / 100);
    const rad = ((go.angle ?? 90) * Math.PI) / 180;
    const dirX = Math.cos(rad);
    const dirY = Math.sin(rad);
    const cx = minX + bboxW * 0.5;
    const cy = minY + bboxH * 0.5;
    const halfSpan = Math.max(1, (Math.abs(dirX) * bboxW + Math.abs(dirY) * bboxH) * 0.5);
    const maxR = Math.max(1, Math.hypot(bboxW * 0.5, bboxH * 0.5));

    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const p = row + x;
        const a = alpha[p];
        if (a <= 0.001) continue;
        let t: number;
        if (go.type === 'radial') {
          t = clamp01(Math.hypot(x - cx, y - cy) / maxR);
        } else {
          const proj = (x - cx) * dirX + (y - cy) * dirY;
          t = clamp01(0.5 + proj / (2 * halfSpan));
        }
        const [gr, gg, gb, ga] = evalGradientStops(go.stops, t);
        const sa = a * ga * op;
        if (sa > 0.001) {
          blendOverPixel(out, p * 4, gr, gg, gb, sa, go.blendMode);
        }
      }
    }
  }

  // --- 7. PATTERN OVERLAY (procedural tileable pattern clipped to A) ---
  if (styles.patternOverlay?.enabled && styles.patternOverlay.opacity > 0) {
    const po = styles.patternOverlay;
    const op = clamp01(po.opacity / 100);
    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const p = row + x;
        const a = alpha[p];
        if (a <= 0.001) continue;
        const [pr, pg, pb] = evalPatternPixel(po.patternId, x / Math.max(0.1, scale), y / Math.max(0.1, scale), po.scale);
        blendOverPixel(out, p * 4, pr, pg, pb, a * op, po.blendMode);
      }
    }
  }

  // --- 8. INNER SHADOW (clipped inside A) ---
  if (styles.innerShadow?.enabled && styles.innerShadow.opacity > 0) {
    const is = styles.innerShadow;
    const invAlpha = new Float32Array(n);
    for (let i = 0; i < n; i++) invAlpha[i] = 1 - alpha[i];
    const rad = (is.angle * Math.PI) / 180;
    const dx = Math.cos(rad) * is.distance * scale;
    const dy = Math.sin(rad) * is.distance * scale;
    const shifted = offsetFloatBuffer(invAlpha, w, h, dx, dy, 1);
    const blurred = featherAlphaBuffer(shifted, w, h, Math.max(1, is.blur * scale));
    const [cr, cg, cb] = parseHexRgb01(is.color);
    const op = clamp01(is.opacity / 100);
    for (let i = 0; i < n; i++) {
      if (alpha[i] <= 0.001) continue;
      const sa = applySpreadCurve(blurred[i], is.choke) * alpha[i] * op;
      if (sa > 0.001) {
        blendOverPixel(out, i * 4, cr, cg, cb, sa, is.blendMode);
      }
    }
  }

  // --- 9. INNER GLOW (edge or center, clipped inside A) ---
  if (styles.innerGlow?.enabled && styles.innerGlow.opacity > 0) {
    const ig = styles.innerGlow;
    const [cr, cg, cb] = parseHexRgb01(ig.color);
    const op = clamp01(ig.opacity / 100);
    const blurPx = Math.max(1, ig.blur * scale);
    if (ig.source === 'center') {
      ensureEdt(false, true);
      const dIn = distInside!;
      const normDist = Math.max(2, blurPx * 1.6);
      for (let i = 0; i < n; i++) {
        if (alpha[i] <= 0.001) continue;
        const raw = clamp01(dIn[i] / normDist);
        const sa = applySpreadCurve(raw, ig.choke) * alpha[i] * op;
        if (sa > 0.001) {
          blendOverPixel(out, i * 4, cr, cg, cb, sa, ig.blendMode);
        }
      }
    } else {
      const invAlpha = new Float32Array(n);
      for (let i = 0; i < n; i++) invAlpha[i] = 1 - alpha[i];
      const blurred = featherAlphaBuffer(invAlpha, w, h, blurPx);
      for (let i = 0; i < n; i++) {
        if (alpha[i] <= 0.001) continue;
        const sa = applySpreadCurve(blurred[i], ig.choke) * alpha[i] * op;
        if (sa > 0.001) {
          blendOverPixel(out, i * 4, cr, cg, cb, sa, ig.blendMode);
        }
      }
    }
  }

  // --- 10. BEVEL & EMBOSS (heightfield normal lighting) ---
  if (styles.bevelEmboss?.enabled && (styles.bevelEmboss.highlightOpacity > 0 || styles.bevelEmboss.shadowOpacity > 0)) {
    const bv = styles.bevelEmboss;
    const sz = Math.max(1, Math.round(bv.size * scale));
    const heightField = featherAlphaBuffer(alpha, w, h, sz);
    const rad = (bv.angle * Math.PI) / 180;
    const lx = Math.cos(rad);
    const ly = Math.sin(rad);
    const depthGain = (bv.depth / 100) * 3.2;
    const hiOp = clamp01(bv.highlightOpacity / 100);
    const shOp = clamp01(bv.shadowOpacity / 100);

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const p = row + x;
        const a = alpha[p];
        let maskWeight = 0;
        if (bv.style === 'inner') {
          maskWeight = a;
        } else if (bv.style === 'outer') {
          maskWeight = (1 - a) * clamp01(heightField[p] * 2.5);
        } else {
          // emboss: affects both inner and immediate outer slope
          maskWeight = Math.max(a, clamp01(heightField[p] * 2.2));
        }
        if (maskWeight <= 0.001) continue;

        const gx = heightField[p + 1] - heightField[p - 1];
        const gy = heightField[p + w] - heightField[p - w];
        const lit = (gx * lx + gy * ly) * depthGain;
        if (lit > 0.01 && hiOp > 0) {
          blendOverPixel(out, p * 4, 1, 1, 1, clamp01(lit) * hiOp * maskWeight, 'screen');
        } else if (lit < -0.01 && shOp > 0) {
          blendOverPixel(out, p * 4, 0, 0, 0, clamp01(-lit) * shOp * maskWeight, 'multiply');
        }
      }
    }
  }

  // --- 11. INSIDE STROKE (rendered cleanly over inner edge of body) ---
  if (stroke && stroke.position === 'inside') {
    const sz = Math.max(0.75, stroke.size * scale);
    const [cr, cg, cb] = parseHexRgb01(stroke.color);
    const op = clamp01(stroke.opacity / 100);
    ensureEdt(false, true);
    const dIn = distInside!;
    for (let i = 0; i < n; i++) {
      if (alpha[i] <= 0.001) continue;
      const dist = dIn[i];
      if (dist <= sz + 1) {
        const sa = clamp01(sz + 0.5 - dist) * alpha[i] * op;
        if (sa > 0.001) {
          blendOverPixel(out, i * 4, cr, cg, cb, sa, stroke.blendMode);
        }
      }
    }
  }

  return out;
}

// ============================================================================
// WebGL2 GLSL ES 3.00 Shaders for Mask Feather & Live Non-Destructive Layer fx
// ============================================================================

/**
 * Separable 1D Gaussian/Tent Blur shader (run H then V pass).
 * Supports arbitrary radii cleanly with 13 weighted taps scaled by `u_radius`.
 * Used for: Mask Feather, Drop Shadow, Inner Shadow, Outer Glow, Inner Glow, Bevel heightfield.
 */
export const SEPARABLE_BLUR_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_dir;      // (1/w, 0) for H pass, (0, 1/h) for V pass
uniform float u_radius;  // blur radius in texels
uniform int u_invertAlpha;
uniform int u_alphaOnly;
out vec4 outColor;

void main() {
  if (u_radius <= 0.05) {
    vec4 c = texture(u_tex, v_uv);
    if (u_alphaOnly == 1) {
      float a = u_invertAlpha == 1 ? (1.0 - c.a) : c.a;
      outColor = vec4(a, a, a, a);
    } else {
      outColor = c;
    }
    return;
  }

  float stepScale = max(1.0, u_radius / 6.0);
  vec4 acc = vec4(0.0);
  float wSum = 0.0;
  for (int i = -6; i <= 6; i++) {
    float fi = float(i);
    float dist = abs(fi) / 6.0;
    float weight = exp(-dist * dist * 2.8);
    vec2 suv = v_uv + u_dir * (fi * stepScale);
    vec4 s = (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0)
      ? vec4(0.0)
      : texture(u_tex, suv);
    if (u_alphaOnly == 1) {
      float a = u_invertAlpha == 1 ? (1.0 - s.a) : s.a;
      acc += vec4(a) * weight;
    } else {
      acc += s * weight;
    }
    wSum += weight;
  }
  outColor = acc / max(0.0001, wSum);
}
`;

/**
 * Applies a (possibly GPU-feathered) raster mask texture to a layer body texture,
 * producing a clean masked body FBO for downstream Layer Styles (`fx`) and Clipping Masks.
 */
export const APPLY_MASK_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_bodyTex;
uniform sampler2D u_maskTex;
uniform int u_hasMask;
uniform float u_maskDensity;
uniform int u_maskInverted;
uniform vec2 u_maskUvOffset;
uniform float u_alphaScale;
out vec4 outColor;

void main() {
  vec4 body = texture(u_bodyTex, v_uv);
  float maskVal = 1.0;
  if (u_hasMask == 1) {
    vec2 mUv = v_uv - u_maskUvOffset;
    float rawM = (mUv.x < 0.0 || mUv.x > 1.0 || mUv.y < 0.0 || mUv.y > 1.0)
      ? 1.0
      : texture(u_maskTex, mUv).r;
    float m = u_maskInverted == 1 ? (1.0 - rawM) : rawM;
    maskVal = 1.0 - u_maskDensity + u_maskDensity * m;
  }
  outColor = vec4(body.rgb, clamp(body.a * maskVal * u_alphaScale, 0.0, 1.0));
}
`;

/**
 * GPU Morphological Anti-Aliased Circular Stroke Shader (Outside / Center / Inside).
 * Samples concentric rings up to `u_size` px to produce smooth rounded sticker strokes at 60fps.
 */
export const STROKE_FX_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_bodyTex;
uniform vec2 u_texelSize;
uniform float u_size;
uniform int u_position; // 0 = outside, 1 = center, 2 = inside
uniform vec3 u_color;
uniform float u_opacity;
out vec4 outColor;

void main() {
  float centerA = texture(u_bodyTex, v_uv).a;
  if (u_position == 0 && centerA >= 0.99) {
    outColor = vec4(0.0);
    return;
  }
  if (u_position == 2 && centerA <= 0.01) {
    outColor = vec4(0.0);
    return;
  }
  float radius = u_position == 1 ? max(0.5, u_size * 0.5) : max(0.5, u_size);
  float maxA = centerA;
  float minA = centerA;

  // 12 angular directions x 2 radial rings for crisp circular stroke with fast early-out
  const int ANGLES = 12;
  const int RINGS = 2;
  for (int r = 1; r <= RINGS; r++) {
    float rr = radius * (float(r) / float(RINGS));
    for (int i = 0; i < ANGLES; i++) {
      float ang = float(i) * (6.2831853 / float(ANGLES));
      vec2 off = vec2(cos(ang), sin(ang)) * rr * u_texelSize;
      vec2 suv = v_uv + off;
      float sa = (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0)
        ? 0.0
        : texture(u_bodyTex, suv).a;
      maxA = max(maxA, sa);
      minA = min(minA, sa);
    }
  }

  float ringA = 0.0;
  if (u_position == 0) {
    ringA = maxA * (1.0 - centerA);
  } else if (u_position == 2) {
    ringA = centerA * (1.0 - minA);
  } else {
    ringA = max(maxA * (1.0 - centerA), centerA * (1.0 - minA));
  }

  outColor = vec4(u_color, clamp(ringA * u_opacity, 0.0, 1.0));
}
`;

/**
 * GPU Shadow & Glow Shader (Drop Shadow, Outer Glow, Inner Shadow, Inner Glow).
 * Samples the pre-blurred alpha texture with UV offset + spread/choke curve + optional body clip.
 */
export const SHADOW_GLOW_FX_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_blurTex;
uniform sampler2D u_bodyTex;
uniform vec2 u_uvOffset;
uniform vec3 u_color;
uniform float u_opacity;
uniform float u_spread;      // 0..1
uniform int u_clipToBody;    // 0 = outer (drop shadow/outer glow), 1 = inner (inner shadow/glow)
uniform int u_invertSample;  // 1 if out-of-bounds should read 1.0 (inner shadow)
out vec4 outColor;

void main() {
  vec2 suv = v_uv - u_uvOffset;
  float raw;
  if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) {
    raw = u_invertSample == 1 ? 1.0 : 0.0;
  } else {
    raw = texture(u_blurTex, suv).r;
  }
  float denom = max(0.05, 1.0 - u_spread * 0.9);
  float shaped = clamp(raw / denom, 0.0, 1.0);
  float bodyA = texture(u_bodyTex, v_uv).a;
  float outA = u_clipToBody == 1 ? (shaped * bodyA * u_opacity) : (shaped * u_opacity);
  outColor = vec4(u_color, clamp(outA, 0.0, 1.0));
}
`;

/**
 * GPU Overlay Shader (Color Overlay, Linear/Radial Gradient Overlay, Procedural Pattern Overlay)
 * + Bevel & Emboss lighting, clipped to `u_bodyTex.a` and blended onto `u_dstTex`.
 */
export const INNER_OVERLAY_FX_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_dstTex;
uniform sampler2D u_bodyTex;
uniform sampler2D u_heightTex;
uniform int u_fxType;         // 0=color, 1=gradient, 2=pattern, 3=bevel
uniform int u_blendMode;
uniform float u_opacity;
uniform vec3 u_colorA;
uniform vec3 u_colorB;
uniform vec2 u_dir;           // gradient dir or bevel light dir
uniform int u_radial;         // 1 for radial gradient
uniform int u_patternId;      // 0..4
uniform float u_patternScale;
uniform vec2 u_resolution;
uniform vec2 u_texelSize;
uniform int u_bevelStyle;     // 0=inner, 1=outer, 2=emboss
uniform float u_bevelDepth;
uniform float u_bevelHiOp;
uniform float u_bevelShOp;
out vec4 outColor;

${BLEND_27_GLSL_HELPERS}

vec4 blendOver(vec4 dst, vec3 sc, float sa, int mode) {
  if (sa <= 0.0001) return dst;
  float da = dst.a;
  float outA = sa + da * (1.0 - sa);
  if (outA <= 0.0001) return vec4(0.0);
  vec3 blended = (mode == 0 || mode == 1 || da <= 0.0001) ? sc : blendRgb27(mode, dst.rgb, sc);
  vec3 compRgb = (1.0 - da) * sc + da * blended;
  vec3 finalRgb = (sa * compRgb + da * (1.0 - sa) * dst.rgb) / outA;
  return vec4(clamp(finalRgb, 0.0, 1.0), clamp(outA, 0.0, 1.0));
}

void main() {
  vec4 dst = texture(u_dstTex, v_uv);
  float bodyA = texture(u_bodyTex, v_uv).a;

  if (u_fxType == 3) {
    float hC = texture(u_heightTex, v_uv).r;
    float maskW = 0.0;
    if (u_bevelStyle == 0) maskW = bodyA;
    else if (u_bevelStyle == 1) maskW = (1.0 - bodyA) * clamp(hC * 2.5, 0.0, 1.0);
    else maskW = max(bodyA, clamp(hC * 2.2, 0.0, 1.0));
    if (maskW <= 0.001) {
      outColor = dst;
      return;
    }
    float hL = texture(u_heightTex, v_uv - vec2(u_texelSize.x, 0.0)).r;
    float hR = texture(u_heightTex, v_uv + vec2(u_texelSize.x, 0.0)).r;
    float hD = texture(u_heightTex, v_uv - vec2(0.0, u_texelSize.y)).r;
    float hU = texture(u_heightTex, v_uv + vec2(0.0, u_texelSize.y)).r;
    // Flip Y gradient since WebGL v_uv.y grows upward while screen Y grows downward
    vec2 grad = vec2(hR - hL, hD - hU);
    float lit = dot(grad, u_dir) * u_bevelDepth * 3.2;
    if (lit > 0.01) {
      outColor = blendOver(dst, vec3(1.0), clamp(lit, 0.0, 1.0) * u_bevelHiOp * maskW, 8);
    } else if (lit < -0.01) {
      outColor = blendOver(dst, vec3(0.0), clamp(-lit, 0.0, 1.0) * u_bevelShOp * maskW, 3);
    } else {
      outColor = dst;
    }
    return;
  }

  if (bodyA <= 0.001) {
    outColor = dst;
    return;
  }

  vec3 sc = u_colorA;
  if (u_fxType == 1) {
    vec2 docUv = vec2(v_uv.x, 1.0 - v_uv.y);
    float t = u_radial == 1
      ? clamp(length(docUv - vec2(0.5)) * 1.4142, 0.0, 1.0)
      : clamp(0.5 + dot(docUv - vec2(0.5), u_dir), 0.0, 1.0);
    sc = mix(u_colorA, u_colorB, t);
  } else if (u_fxType == 2) {
    vec2 px = vec2(v_uv.x * u_resolution.x, (1.0 - v_uv.y) * u_resolution.y);
    float cell = max(6.0, 24.0 * max(0.15, u_patternScale));
    vec2 f = mod(px, cell);
    if (u_patternId == 1) {
      sc = mod(px.x + px.y, cell) < cell * 0.45 ? vec3(1.0) : vec3(0.22, 0.14, 0.12);
    } else if (u_patternId == 2) {
      float chk = mod(floor(px.x / cell) + floor(px.y / cell), 2.0);
      sc = chk < 0.5 ? vec3(1.0) : vec3(0.25, 0.25, 0.30);
    } else if (u_patternId == 3) {
      float line = max(1.0, cell * 0.12);
      sc = (f.x < line || f.y < line) ? vec3(0.22, 0.14, 0.12) : vec3(1.0, 0.98, 0.95);
    } else if (u_patternId == 4) {
      float line = max(1.0, cell * 0.12);
      float d1 = mod(px.x + px.y, cell);
      float d2 = mod(px.x - px.y + 10000.0 * cell, cell);
      sc = (d1 < line || d2 < line) ? vec3(0.22, 0.14, 0.12) : vec3(1.0, 0.98, 0.95);
    } else {
      float d = length(f - vec2(cell * 0.5));
      sc = d <= cell * 0.28 ? vec3(1.0) : vec3(0.28, 0.18, 0.24);
    }
  }

  outColor = blendOver(dst, sc, bodyA * u_opacity, u_blendMode);
}
`;
