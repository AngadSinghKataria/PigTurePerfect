import type { SelectionMask } from '../../engines/selection';
import { TileStore, unionRect } from '../tileStore';
import {
  TILE_SIZE,
  type BrushSettings,
  type Rect,
  type SymmetryConfig,
} from '../types';
import type { CustomBrushTipData } from './brushPresets';

export interface StrokeSample {
  x: number;
  y: number;
  pressure: number; // 0..1 (mouse defaults to 0.5 or 1)
  tiltX: number;    // -90..90 degrees
  tiltY: number;    // -90..90 degrees
}

export interface SymmetryPoint {
  x: number;
  y: number;
  angleOffsetRad: number;
  mirrored: boolean;
}

export function positiveMod(value: number, mod: number): number {
  const m = value % mod;
  return m < 0 ? m + mod : m;
}

export function parseHexRgba(hex: string, alpha = 255): [number, number, number, number] {
  const clean = (hex || '#FF5470').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
      alpha,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
      alpha,
    ];
  }
  return [255, 84, 112, alpha];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function shiftRgbHue(
  r: number,
  g: number,
  b: number,
  deltaHue01: number
): [number, number, number] {
  if (Math.abs(deltaHue01) < 0.0005) return [r, g, b];
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  if (d < 0.0001) return [r, g, b];

  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;

  const s = max === 0 ? 0 : d / max;
  const v = max;
  h = positiveMod(h + deltaHue01, 1);

  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let or = v;
  let og = t;
  let ob = p;
  switch (i % 6) {
    case 0:
      or = v; og = t; ob = p;
      break;
    case 1:
      or = q; og = v; ob = p;
      break;
    case 2:
      or = p; og = v; ob = t;
      break;
    case 3:
      or = p; og = q; ob = v;
      break;
    case 4:
      or = t; og = p; ob = v;
      break;
    default:
      or = v; og = p; ob = q;
      break;
  }
  return [Math.round(or * 255), Math.round(og * 255), Math.round(ob * 255)];
}

/**
 * Deterministic fast PRNG (Mulberry32) so brush jitter & splatter stay repeatable in tests.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2d(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Lazy Nezumi pull-string stabilizer: keeps a virtual string of radius `smoothing * 36` px
 * between the cursor and the brush nib so hand wobble disappears on curves.
 */
export class PullStringStabilizer {
  private anchor: StrokeSample | null = null;
  private lastRaw: StrokeSample | null = null;

  constructor(private smoothing = 0) {}

  public reset(): void {
    this.anchor = null;
    this.lastRaw = null;
  }

  public setSmoothing(smoothing: number): void {
    this.smoothing = Math.max(0, Math.min(1, smoothing));
  }

  public push(sample: StrokeSample): StrokeSample {
    this.lastRaw = { ...sample };
    if (!this.anchor || this.smoothing <= 0.001) {
      this.anchor = { ...sample };
      return { ...sample };
    }
    const radius = this.smoothing * 36;
    const dx = sample.x - this.anchor.x;
    const dy = sample.y - this.anchor.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= radius) {
      // Smoothly ease pressure/tilt even while inside dead-zone
      this.anchor = {
        ...this.anchor,
        pressure: this.anchor.pressure * 0.7 + sample.pressure * 0.3,
        tiltX: this.anchor.tiltX * 0.7 + sample.tiltX * 0.3,
        tiltY: this.anchor.tiltY * 0.7 + sample.tiltY * 0.3,
      };
      return { ...this.anchor };
    }
    const pull = (dist - radius) / dist;
    this.anchor = {
      x: this.anchor.x + dx * pull,
      y: this.anchor.y + dy * pull,
      pressure: this.anchor.pressure * 0.5 + sample.pressure * 0.5,
      tiltX: this.anchor.tiltX * 0.5 + sample.tiltX * 0.5,
      tiltY: this.anchor.tiltY * 0.5 + sample.tiltY * 0.5,
    };
    return { ...this.anchor };
  }

  public getPullString(): { ax: number; ay: number; rx: number; ry: number } | null {
    if (!this.anchor || !this.lastRaw || this.smoothing <= 0.001) return null;
    return {
      ax: this.anchor.x,
      ay: this.anchor.y,
      rx: this.lastRaw.x,
      ry: this.lastRaw.y,
    };
  }
}

/**
 * Evaluates a cubic Catmull-Rom spline between p1 and p2 (using p0 and p3 as tangents)
 * at parameter `t` in [0, 1].
 */
export function evalCatmullRom(
  p0: StrokeSample,
  p1: StrokeSample,
  p2: StrokeSample,
  p3: StrokeSample,
  t: number
): StrokeSample {
  const t2 = t * t;
  const t3 = t2 * t;
  const interp = (v0: number, v1: number, v2: number, v3: number) =>
    0.5 *
    (2 * v1 +
      (-v0 + v2) * t +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * t3);

  return {
    x: interp(p0.x, p1.x, p2.x, p3.x),
    y: interp(p0.y, p1.y, p2.y, p3.y),
    pressure: Math.max(0.05, Math.min(1, p1.pressure + (p2.pressure - p1.pressure) * t)),
    tiltX: p1.tiltX + (p2.tiltX - p1.tiltX) * t,
    tiltY: p1.tiltY + (p2.tiltY - p1.tiltY) * t,
  };
}

/**
 * Smoothly interpolates a sequence of stroke samples with Catmull-Rom curves and
 * resamples at constant arc-length `stepPx` so fast strokes never leave dotted gaps.
 */
export function interpolateCatmullRomPoints(
  points: ReadonlyArray<StrokeSample>,
  stepPx: number
): StrokeSample[] {
  if (points.length === 0) return [];
  if (points.length === 1) return [{ ...points[0] }];
  const safeStep = Math.max(0.5, stepPx);
  const out: StrokeSample[] = [{ ...points[0] }];
  let carry = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const subSteps = Math.max(2, Math.min(48, Math.ceil(chord / Math.max(1, safeStep * 0.5))));
    let prev = p1;

    for (let s = 1; s <= subSteps; s++) {
      const cur = evalCatmullRom(p0, p1, p2, p3, s / subSteps);
      const segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      if (segLen <= 1e-6) continue;
      let d = safeStep - carry;
      while (d <= segLen) {
        const u = d / segLen;
        out.push({
          x: prev.x + (cur.x - prev.x) * u,
          y: prev.y + (cur.y - prev.y) * u,
          pressure: prev.pressure + (cur.pressure - prev.pressure) * u,
          tiltX: prev.tiltX + (cur.tiltX - prev.tiltX) * u,
          tiltY: prev.tiltY + (cur.tiltY - prev.tiltY) * u,
        });
        d += safeStep;
      }
      carry = segLen - (d - safeStep);
      prev = cur;
    }
  }

  return out;
}

/**
 * Expands a single document-space point into all active symmetry copies:
 * Vertical, Horizontal, Quad, Radial (3..16 spokes), or Mandala (2×N mirrored spokes).
 */
export function expandSymmetryPoints(
  x: number,
  y: number,
  docW: number,
  docH: number,
  symmetry: SymmetryConfig
): SymmetryPoint[] {
  if (!symmetry || symmetry.mode === 'off') {
    return [{ x, y, angleOffsetRad: 0, mirrored: false }];
  }

  const cx = docW * symmetry.centerX;
  const cy = docH * symmetry.centerY;
  const dx = x - cx;
  const dy = y - cy;

  if (symmetry.mode === 'vertical') {
    return [
      { x, y, angleOffsetRad: 0, mirrored: false },
      { x: cx - dx, y, angleOffsetRad: 0, mirrored: true },
    ];
  }

  if (symmetry.mode === 'horizontal') {
    return [
      { x, y, angleOffsetRad: 0, mirrored: false },
      { x, y: cy - dy, angleOffsetRad: 0, mirrored: true },
    ];
  }

  if (symmetry.mode === 'quad') {
    return [
      { x, y, angleOffsetRad: 0, mirrored: false },
      { x: cx - dx, y, angleOffsetRad: 0, mirrored: true },
      { x, y: cy - dy, angleOffsetRad: 0, mirrored: true },
      { x: cx - dx, y: cy - dy, angleOffsetRad: Math.PI, mirrored: false },
    ];
  }

  const spokes = Math.max(3, Math.min(16, Math.round(symmetry.spokes || 6)));
  const out: SymmetryPoint[] = [];
  const stepAngle = (Math.PI * 2) / spokes;

  for (let k = 0; k < spokes; k++) {
    const a = k * stepAngle;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    out.push({
      x: cx + dx * cosA - dy * sinA,
      y: cy + dx * sinA + dy * cosA,
      angleOffsetRad: a,
      mirrored: false,
    });

    if (symmetry.mode === 'mandala') {
      // Reflect across the vertical axis before rotating by k * stepAngle
      const mdx = -dx;
      const mdy = dy;
      out.push({
        x: cx + mdx * cosA - mdy * sinA,
        y: cy + mdx * sinA + mdy * cosA,
        angleOffsetRad: a,
        mirrored: true,
      });
    }
  }

  return out;
}

/**
 * Computes toroidal wrap positions inside/overlapping `[0, docW) × [0, docH)`
 * when Seamless Tile Wrap Mode is active.
 */
export function getToroidalWrapPositions(
  x: number,
  y: number,
  radius: number,
  docW: number,
  docH: number,
  wrapEnabled: boolean
): Array<{ x: number; y: number }> {
  if (!wrapEnabled || docW <= 0 || docH <= 0) {
    return [{ x, y }];
  }

  const wx = positiveMod(x, docW);
  const wy = positiveMod(y, docH);
  const r = Math.max(1, radius + 2);

  const xs = [wx];
  if (wx - r < 0) xs.push(wx + docW);
  if (wx + r >= docW) xs.push(wx - docW);

  const ys = [wy];
  if (wy - r < 0) ys.push(wy + docH);
  if (wy + r >= docH) ys.push(wy - docH);

  const positions: Array<{ x: number; y: number }> = [];
  for (const py of ys) {
    for (const px of xs) {
      positions.push({ x: px, y: py });
    }
  }
  return positions;
}

function evaluateTipMask(
  nx: number, // normalized [-1..1] in rotated dab space
  ny: number,
  settings: BrushSettings,
  customTip?: CustomBrushTipData | null,
  seed = 0
): number {
  const kind = settings.tipKind;

  if (kind === 'pixel') {
    return Math.abs(nx) <= 1 && Math.abs(ny) <= 1 ? 1 : 0;
  }

  if (kind === 'custom' && customTip && customTip.width > 0 && customTip.height > 0) {
    if (nx < -1 || nx > 1 || ny < -1 || ny > 1) return 0;
    const u = (nx + 1) * 0.5 * (customTip.width - 1);
    const v = (ny + 1) * 0.5 * (customTip.height - 1);
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const x1 = Math.min(customTip.width - 1, x0 + 1);
    const y1 = Math.min(customTip.height - 1, y0 + 1);
    const fx = u - x0;
    const fy = v - y0;
    const a00 = customTip.alpha[y0 * customTip.width + x0];
    const a10 = customTip.alpha[y0 * customTip.width + x1];
    const a01 = customTip.alpha[y1 * customTip.width + x0];
    const a11 = customTip.alpha[y1 * customTip.width + x1];
    const top = a00 + (a10 - a00) * fx;
    const bot = a01 + (a11 - a01) * fx;
    return (top + (bot - top) * fy) / 255;
  }

  if (kind === 'piggy') {
    // Adorable Frolicking Piggy snout silhouette with two cute nostrils!
    const ex = nx / 0.96;
    const ey = ny / 0.74;
    const snoutDist = Math.hypot(ex, ey);
    if (snoutDist > 1) return 0;
    // Left & right oval nostrils cut out softly
    const ln = Math.hypot((nx + 0.34) / 0.16, (ny - 0.02) / 0.25);
    const rn = Math.hypot((nx - 0.34) / 0.16, (ny - 0.02) / 0.25);
    if (ln < 1 || rn < 1) return 0.12;
    const rim = snoutDist > 0.88 ? Math.max(0, 1 - (snoutDist - 0.88) / 0.12) : 1;
    return rim;
  }

  const dist = Math.hypot(nx, ny);
  if (dist > 1) return 0;

  if (kind === 'soft-airbrush') {
    const t = 1 - dist;
    return t * t * (3 - 2 * t) * t;
  }

  if (kind === 'chalk') {
    const inner = settings.hardness * 0.85;
    const base = dist <= inner ? 1 : Math.max(0, 1 - (dist - inner) / Math.max(0.01, 1 - inner));
    const grain = hash2d(Math.floor((nx + 2) * 18 + seed * 31), Math.floor((ny + 2) * 18 + seed * 17));
    return grain > 0.24 ? base * (0.55 + 0.45 * grain) : base * 0.18;
  }

  if (kind === 'watercolor') {
    // Subtle darker wet rim + soft organic paper tooth
    const edgeRing = dist > 0.72 ? 1 + (1 - Math.abs(dist - 0.84) / 0.16) * 0.25 : 1;
    const falloff = Math.max(0, 1 - Math.pow(dist, 2.2));
    const tooth = 0.82 + 0.18 * hash2d(Math.floor(nx * 14 + seed * 13), Math.floor(ny * 14 + seed * 7));
    return Math.min(1, falloff * edgeRing * tooth);
  }

  if (kind === 'ink') {
    // Elliptical calligraphy nib
    const eDist = Math.hypot(nx * 0.85, ny * 1.45);
    if (eDist > 1) return 0;
    const inner = Math.max(0.82, settings.hardness);
    return eDist <= inner ? 1 : Math.max(0, 1 - (eDist - inner) / Math.max(0.01, 1 - inner));
  }

  if (kind === 'splatter') {
    // Crisp droplet cluster
    const core = dist < 0.55 ? 1 : Math.max(0, 1 - (dist - 0.55) / 0.45);
    const speck = hash2d(Math.floor(nx * 9 + seed * 43), Math.floor(ny * 9 + seed * 29));
    return speck > 0.35 ? core : 0;
  }

  // Standard Hard/Soft Round
  const inner = Math.max(0, Math.min(0.99, settings.hardness));
  if (dist <= inner) return 1;
  const u = (dist - inner) / Math.max(0.001, 1 - inner);
  return Math.max(0, 1 - u * u * (3 - 2 * u));
}

export interface StampDabOptions {
  mode: 'paint' | 'erase' | 'mask-value';
  docWidth: number;
  docHeight: number;
  rgba: [number, number, number, number];
  settings: BrushSettings;
  radius: number;
  angleRad: number;
  aspectY?: number; // <1 for stylus tilt elongation
  dabOpacity: number; // 0..1
  strokeMaxOpacity: number; // 0..1 (used when !buildup)
  selection?: SelectionMask | null;
  transparentLock?: boolean;
  customTip?: CustomBrushTipData | null;
  seed?: number;
  strokeAlphaMap?: Map<number, number>; // optional per-pixel stroke alpha cap when !buildup
  defaultTileFill?: [number, number, number, number];
}

/**
 * Stamps a single textured/shaped brush dab directly onto sparse 256×256 TileStore tiles.
 */
export function stampBrushDab(
  tileStore: TileStore,
  tileLayerId: string,
  cx: number,
  cy: number,
  opts: StampDabOptions
): Rect | null {
  const {
    mode,
    docWidth,
    docHeight,
    rgba,
    settings,
    radius,
    angleRad,
    aspectY = 1,
    dabOpacity,
    strokeMaxOpacity,
    selection,
    transparentLock,
    customTip,
    seed = 0,
    strokeAlphaMap,
    defaultTileFill,
  } = opts;

  const r = Math.max(0.5, radius);
  if (dabOpacity <= 0.0005) return null;

  const minX = Math.max(0, Math.floor(cx - r - 1));
  const minY = Math.max(0, Math.floor(cy - r - 1));
  const maxX = Math.min(docWidth - 1, Math.ceil(cx + r + 1));
  const maxY = Math.min(docHeight - 1, Math.ceil(cy + r + 1));
  if (minX > maxX || minY > maxY) return null;

  const tx0 = Math.floor(minX / TILE_SIZE);
  const ty0 = Math.floor(minY / TILE_SIZE);
  const tx1 = Math.floor(maxX / TILE_SIZE);
  const ty1 = Math.floor(maxY / TILE_SIZE);

  const cosA = Math.cos(-angleRad);
  const sinA = Math.sin(-angleRad);
  const invR = 1 / r;
  const invAspectY = 1 / Math.max(0.25, aspectY);
  const selData =
    selection && selection.width === docWidth && selection.height === docHeight
      ? selection.data
      : null;

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty, defaultTileFill);
      const data = tile.data;
      const tox = tx * TILE_SIZE;
      const toy = ty * TILE_SIZE;
      const lx0 = Math.max(0, minX - tox);
      const ly0 = Math.max(0, minY - toy);
      const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
      const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);

      for (let ly = ly0; ly <= ly1; ly++) {
        const py = toy + ly;
        const dy = py - cy;
        const selRow = selData ? py * docWidth : 0;

        for (let lx = lx0; lx <= lx1; lx++) {
          const px = tox + lx;
          let selW = 1;
          if (selData) {
            const sv = selData[selRow + px];
            if (sv === 0) continue;
            selW = sv / 255;
          }

          const dx = px - cx;
          const rx = (dx * cosA - dy * sinA) * invR;
          const ry = (dx * sinA + dy * cosA) * invR * invAspectY;
          if (Math.abs(rx) > 1.02 || Math.abs(ry) > 1.02) continue;

          const tipMask = evaluateTipMask(rx, ry, settings, customTip, seed);
          if (tipMask <= 0.001) continue;

          let alpha = tipMask * dabOpacity * selW;

          if (!settings.buildup && strokeAlphaMap && strokeMaxOpacity < 0.999) {
            const pKey = py * docWidth + px;
            const prevApplied = strokeAlphaMap.get(pKey) ?? 0;
            const remaining = Math.max(0, strokeMaxOpacity * selW - prevApplied);
            if (remaining <= 0.001) continue;
            alpha = Math.min(alpha, remaining);
            strokeAlphaMap.set(pKey, prevApplied + alpha);
          }

          const idx = (ly * TILE_SIZE + lx) * 4;

          if (mode === 'mask-value') {
            const target = rgba[0];
            const v = Math.round(data[idx] * (1 - alpha) + target * alpha);
            data[idx] = v;
            data[idx + 1] = v;
            data[idx + 2] = v;
            data[idx + 3] = 255;
          } else if (mode === 'erase') {
            const dstA = data[idx + 3];
            if (dstA === 0) continue;
            const nextA = Math.max(0, Math.round(dstA * (1 - alpha)));
            data[idx + 3] = nextA;
            if (nextA === 0) {
              data[idx] = 0;
              data[idx + 1] = 0;
              data[idx + 2] = 0;
            }
          } else {
            const dstA = data[idx + 3] / 255;
            if (transparentLock) {
              if (dstA <= 0) continue;
              data[idx] = Math.round(rgba[0] * alpha + data[idx] * (1 - alpha));
              data[idx + 1] = Math.round(rgba[1] * alpha + data[idx + 1] * (1 - alpha));
              data[idx + 2] = Math.round(rgba[2] * alpha + data[idx + 2] * (1 - alpha));
            } else {
              const srcA = (rgba[3] / 255) * alpha;
              const outA = srcA + dstA * (1 - srcA);
              if (outA > 0) {
                data[idx] = Math.round((rgba[0] * srcA + data[idx] * dstA * (1 - srcA)) / outA);
                data[idx + 1] = Math.round((rgba[1] * srcA + data[idx + 1] * dstA * (1 - srcA)) / outA);
                data[idx + 2] = Math.round((rgba[2] * srcA + data[idx + 2] * dstA * (1 - srcA)) / outA);
                data[idx + 3] = Math.round(outA * 255);
              }
            }
          }
        }
      }
    }
  }

  const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
  return dirty;
}

export interface BrushStrokeSessionOptions {
  tileStore: TileStore;
  tileLayerId: string;
  docWidth: number;
  docHeight: number;
  settings: BrushSettings;
  symmetry: SymmetryConfig;
  seamlessWrap: boolean;
  mode: 'paint' | 'erase' | 'mask-value';
  maskValue?: number;
  selection?: SelectionMask | null;
  transparentLock?: boolean;
  customTip?: CustomBrushTipData | null;
  seed?: number;
  offsetX?: number;
  offsetY?: number;
  defaultTileFill?: [number, number, number, number];
}

/**
 * Full stateful brush stroke controller:
 * - Lazy Nezumi pull-string stabilizer
 * - Catmull-Rom spline interpolation with residual spacing carry
 * - Pen pressure & tilt response
 * - Size / angle / hue jitter + scatter
 * - Live Symmetry (Vertical, Horizontal, Quad, Radial 3–16, Mandala)
 * - Live Toroidal Seamless Wrap across all edges & 256×256 TileStore boundaries
 */
export class BrushStrokeSession {
  private stabilizer: PullStringStabilizer;
  private rng: () => number;
  private historyPts: StrokeSample[] = [];
  private distanceCarry = 0;
  private dabIndex = 0;
  private strokeAlphaMap: Map<number, number> | undefined;
  private baseRgba: [number, number, number, number];

  constructor(private readonly opts: BrushStrokeSessionOptions) {
    this.stabilizer = new PullStringStabilizer(opts.settings.smoothing);
    this.rng = createSeededRng(opts.seed ?? ((Date.now() & 0xffffff) ^ 0x51a7));
    this.baseRgba =
      opts.mode === 'mask-value'
        ? [opts.maskValue ?? 0, opts.maskValue ?? 0, opts.maskValue ?? 0, 255]
        : parseHexRgba(opts.settings.color, 255);
    if (!opts.settings.buildup && opts.settings.opacity < 0.999) {
      this.strokeAlphaMap = new Map();
    }
    opts.tileStore.beginStroke(opts.tileLayerId);
  }

  public getPullString(): { ax: number; ay: number; rx: number; ry: number } | null {
    return this.stabilizer.getPullString();
  }

  public pushSample(rawSample: StrokeSample): Rect | null {
    const ox = this.opts.offsetX ?? 0;
    const oy = this.opts.offsetY ?? 0;
    const sample: StrokeSample = {
      ...rawSample,
      x: rawSample.x - ox,
      y: rawSample.y - oy,
      pressure: rawSample.pressure > 0 ? Math.min(1, rawSample.pressure) : 0.75,
    };

    const stabilized = this.stabilizer.push(sample);
    this.historyPts.push(stabilized);

    const diameter = Math.max(1, this.opts.settings.size);
    const stepPx = Math.max(1, diameter * Math.max(0.05, this.opts.settings.spacing));

    if (this.historyPts.length === 1) {
      return this.emitDabAt(stabilized, 0);
    }

    const n = this.historyPts.length;
    const p0 = this.historyPts[Math.max(0, n - 4)];
    const p1 = this.historyPts[Math.max(0, n - 3)];
    const p2 = this.historyPts[n - 2];
    const p3 = this.historyPts[n - 1];

    // Interpolate smoothly along the newest segment (p2 -> p3) with Catmull-Rom tangents
    const chord = Math.hypot(p3.x - p2.x, p3.y - p2.y);
    if (chord < 0.25) return null;

    const subSteps = Math.max(2, Math.min(32, Math.ceil(chord / Math.max(1, stepPx * 0.5))));
    let prev = p2;
    let merged: Rect | null = null;

    for (let s = 1; s <= subSteps; s++) {
      const cur = evalCatmullRom(p1, p2, p3, p3, s / subSteps);
      // Blend p0 subtly on first sample so curves start smoothly
      if (n >= 4 && s === 1) {
        const alt = evalCatmullRom(p0, p1, p2, p3, 1);
        cur.x = cur.x * 0.85 + alt.x * 0.15;
        cur.y = cur.y * 0.85 + alt.y * 0.15;
      }
      const segDx = cur.x - prev.x;
      const segDy = cur.y - prev.y;
      const segLen = Math.hypot(segDx, segDy);
      if (segLen <= 1e-6) continue;
      const segAngle = Math.atan2(segDy, segDx);

      let d = stepPx - this.distanceCarry;
      while (d <= segLen) {
        const u = d / segLen;
        const pt: StrokeSample = {
          x: prev.x + segDx * u,
          y: prev.y + segDy * u,
          pressure: prev.pressure + (cur.pressure - prev.pressure) * u,
          tiltX: prev.tiltX + (cur.tiltX - prev.tiltX) * u,
          tiltY: prev.tiltY + (cur.tiltY - prev.tiltY) * u,
        };
        merged = unionRect(merged, this.emitDabAt(pt, segAngle));
        d += stepPx;
      }
      this.distanceCarry = segLen - (d - stepPx);
      prev = cur;
    }

    return merged;
  }

  private emitDabAt(pt: StrokeSample, strokeAngleRad: number): Rect | null {
    const { settings, docWidth, docHeight, symmetry, seamlessWrap } = this.opts;
    const pressure = Math.max(0.08, Math.min(1, pt.pressure));

    const baseRadius = Math.max(0.5, settings.size * 0.5);
    const pressureRadiusScale = settings.pressureSize ? 0.25 + 0.75 * pressure : 1;
    const pressureOpacityScale = settings.pressureOpacity ? 0.18 + 0.82 * pressure : 1;

    // Stylus tilt elongates & angles nib like real charcoal/calligraphy
    const tiltMag = Math.min(1, Math.hypot(pt.tiltX, pt.tiltY) / 65);
    const aspectY = settings.tiltShading ? Math.max(0.35, 1 - tiltMag * 0.58) : 1;
    const tiltAngle =
      settings.tiltShading && tiltMag > 0.08 ? Math.atan2(pt.tiltY, pt.tiltX) : strokeAngleRad;

    const scatterCount = settings.scatter > 0.01 ? Math.max(1, Math.min(6, Math.round(settings.scatterCount))) : 1;
    let merged: Rect | null = null;

    for (let sc = 0; sc < scatterCount; sc++) {
      this.dabIndex += 1;
      const sizeJit = settings.sizeJitter > 0 ? 1 - settings.sizeJitter * this.rng() : 1;
      const dabRadius = Math.max(0.5, baseRadius * pressureRadiusScale * sizeJit);

      const angleJit = settings.angleJitter > 0 ? (this.rng() - 0.5) * Math.PI * 2 * settings.angleJitter : 0;
      const dabAngle = tiltAngle + angleJit;

      let sx = pt.x;
      let sy = pt.y;
      if (settings.scatter > 0.01) {
        const sAng = this.rng() * Math.PI * 2;
        const sDist = this.rng() * settings.scatter * settings.size;
        sx += Math.cos(sAng) * sDist;
        sy += Math.sin(sAng) * sDist;
      }

      let dabRgba = this.baseRgba;
      if (this.opts.mode === 'paint' && settings.hueJitter > 0.005) {
        const dh = (this.rng() - 0.5) * settings.hueJitter;
        const [jr, jg, jb] = shiftRgbHue(this.baseRgba[0], this.baseRgba[1], this.baseRgba[2], dh);
        dabRgba = [jr, jg, jb, this.baseRgba[3]];
      }

      const dabOpacity = Math.max(
        0.01,
        Math.min(1, settings.opacity * settings.flow * pressureOpacityScale)
      );

      // Expand symmetry copies (Off / Vertical / Horizontal / Quad / Radial / Mandala)
      const symPoints = expandSymmetryPoints(sx, sy, docWidth, docHeight, symmetry);
      for (const sp of symPoints) {
        // Expand toroidal wrap copies across all 4 document edges when Seamless Wrap is ON
        const wrapPositions = getToroidalWrapPositions(
          sp.x,
          sp.y,
          dabRadius,
          docWidth,
          docHeight,
          seamlessWrap
        );
        for (const wp of wrapPositions) {
          const dirty = stampBrushDab(this.opts.tileStore, this.opts.tileLayerId, wp.x, wp.y, {
            mode: this.opts.mode,
            docWidth,
            docHeight,
            rgba: dabRgba,
            settings,
            radius: dabRadius,
            angleRad: dabAngle + sp.angleOffsetRad,
            aspectY,
            dabOpacity,
            strokeMaxOpacity: settings.opacity,
            selection: this.opts.selection,
            transparentLock: this.opts.transparentLock,
            customTip: this.opts.customTip,
            seed: this.dabIndex,
            strokeAlphaMap: this.strokeAlphaMap,
            defaultTileFill: this.opts.defaultTileFill,
          });
          merged = unionRect(merged, dirty);
        }
      }
    }

    return merged;
  }

  public finish() {
    return this.opts.tileStore.endStroke();
  }
}

/**
 * Renders the surrounding live 3×3 Grid, Half-Drop, or Half-Brick seamless tile
 * preview around the primary document canvas in both Canvas2D & WebGL2 viewports.
 */
export function drawSeamlessTilePreview(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  docScreenX: number,
  docScreenY: number,
  docScreenW: number,
  docScreenH: number,
  mode: 'grid' | 'half-drop' | 'half-brick'
): void {
  if (docScreenW <= 1 || docScreenH <= 1) return;
  ctx.save();
  ctx.globalAlpha = 0.9;

  if (mode === 'half-drop') {
    for (let col = -1; col <= 1; col++) {
      const yShift = Math.abs(col) % 2 === 1 ? docScreenH * 0.5 : 0;
      const rowMin = col === 0 ? -1 : -2;
      const rowMax = col === 0 ? 1 : 1;
      for (let row = rowMin; row <= rowMax; row++) {
        if (col === 0 && row === 0) continue;
        const tx = docScreenX + col * docScreenW;
        const ty = docScreenY + row * docScreenH + yShift;
        ctx.drawImage(source, tx, ty, docScreenW, docScreenH);
      }
    }
  } else if (mode === 'half-brick') {
    for (let row = -1; row <= 1; row++) {
      const xShift = Math.abs(row) % 2 === 1 ? docScreenW * 0.5 : 0;
      const colMin = row === 0 ? -1 : -2;
      const colMax = row === 0 ? 1 : 1;
      for (let col = colMin; col <= colMax; col++) {
        if (col === 0 && row === 0) continue;
        const tx = docScreenX + col * docScreenW + xShift;
        const ty = docScreenY + row * docScreenH;
        ctx.drawImage(source, tx, ty, docScreenW, docScreenH);
      }
    }
  } else {
    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        if (col === 0 && row === 0) continue;
        const tx = docScreenX + col * docScreenW;
        const ty = docScreenY + row * docScreenH;
        ctx.drawImage(source, tx, ty, docScreenW, docScreenH);
      }
    }
  }

  // Subtle tile boundary guides on surrounding copies
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      if (col === 0 && row === 0) continue;
      const xShift = mode === 'half-brick' && Math.abs(row) % 2 === 1 ? docScreenW * 0.5 : 0;
      const yShift = mode === 'half-drop' && Math.abs(col) % 2 === 1 ? docScreenH * 0.5 : 0;
      ctx.strokeRect(
        docScreenX + col * docScreenW + xShift,
        docScreenY + row * docScreenH + yShift,
        docScreenW,
        docScreenH
      );
    }
  }
  ctx.restore();
}
