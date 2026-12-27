import type { RawBitmap } from './resample';
import { applyUnsharpMask } from './resample';
import type { CubeLUT3D } from './lut3d';
import { sampleLUT3DTrilinear } from './lut3d';

export interface CurvePoint {
  x: number; // 0..255
  y: number; // 0..255
}

export interface HslBandAdjustment {
  hue: number; // -180..180
  sat: number; // -100..100
  lum: number; // -100..100
}

export type HslBandKey =
  | 'reds'
  | 'oranges'
  | 'yellows'
  | 'greens'
  | 'aquas'
  | 'blues'
  | 'purples'
  | 'magentas';

export interface CameraRawParams {
  exposure: number; // -3..3 EV
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  whites: number; // -100..100
  blacks: number; // -100..100
  temperature: number; // -100..100
  tint: number; // -100..100
  vibrance: number; // -100..100
  saturation: number; // -100..100
  clarity: number; // -100..100
  sharpen: number; // 0..100
  denoise: number; // 0..100
  vignette: number; // -100..100
  grain: number; // 0..100
  levelsInBlack: number; // 0..250
  levelsGamma: number; // 0.2..3.0
  levelsInWhite: number; // 5..255
  curves: {
    rgb: CurvePoint[];
    r: CurvePoint[];
    g: CurvePoint[];
    b: CurvePoint[];
  };
  hsl: Record<HslBandKey, HslBandAdjustment>;
  channelMixer: {
    rr: number; rg: number; rb: number;
    gr: number; gg: number; gb: number;
    br: number; bg: number; bb: number;
  };
  lutIntensity: number; // 0..1
}

export function createDefaultCameraRawParams(): CameraRawParams {
  const zeroHsl = (): HslBandAdjustment => ({ hue: 0, sat: 0, lum: 0 });
  return {
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temperature: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    clarity: 0,
    sharpen: 0,
    denoise: 0,
    vignette: 0,
    grain: 0,
    levelsInBlack: 0,
    levelsGamma: 1,
    levelsInWhite: 255,
    curves: {
      rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      r: [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      g: [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      b: [{ x: 0, y: 0 }, { x: 255, y: 255 }],
    },
    hsl: {
      reds: zeroHsl(),
      oranges: zeroHsl(),
      yellows: zeroHsl(),
      greens: zeroHsl(),
      aquas: zeroHsl(),
      blues: zeroHsl(),
      purples: zeroHsl(),
      magentas: zeroHsl(),
    },
    channelMixer: {
      rr: 1, rg: 0, rb: 0,
      gr: 0, gg: 1, gb: 0,
      br: 0, bg: 0, bb: 1,
    },
    lutIntensity: 1,
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Builds a smooth 256-entry LUT from sorted control points using Fritsch-Carlson monotone cubic spline. */
export function buildCurveLUT(points: CurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  const pts = [...points]
    .map((p) => ({ x: Math.max(0, Math.min(255, p.x)), y: Math.max(0, Math.min(255, p.y)) }))
    .sort((a, b) => a.x - b.x);

  if (pts.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  if (pts.length === 1) {
    lut.fill(Math.round(pts[0].y));
    return lut;
  }

  // Deduplicate identical x
  const uniq: CurvePoint[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].x > uniq[uniq.length - 1].x) uniq.push(pts[i]);
  }
  const n = uniq.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(uniq[i + 1].x - uniq[i].x);
    dy.push(uniq[i + 1].y - uniq[i].y);
    m.push(dy[i] / dx[i]);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }
  }

  let seg = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= uniq[0].x) {
      lut[x] = Math.round(uniq[0].y);
      continue;
    }
    if (x >= uniq[n - 1].x) {
      lut[x] = Math.round(uniq[n - 1].y);
      continue;
    }
    while (seg < n - 2 && x > uniq[seg + 1].x) seg++;
    const h = dx[seg];
    const t = (x - uniq[seg].x) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const y =
      (2 * t3 - 3 * t2 + 1) * uniq[seg].y +
      (t3 - 2 * t2 + t) * h * tangents[seg] +
      (-2 * t3 + 3 * t2) * uniq[seg + 1].y +
      (t3 - t2) * h * tangents[seg + 1];
    lut[x] = clampByte(y);
  }
  return lut;
}

const HSL_CENTERS: Array<{ key: HslBandKey; center: number; width: number }> = [
  { key: 'reds', center: 0, width: 30 },
  { key: 'oranges', center: 30, width: 30 },
  { key: 'yellows', center: 60, width: 35 },
  { key: 'greens', center: 120, width: 55 },
  { key: 'aquas', center: 185, width: 40 },
  { key: 'blues', center: 235, width: 45 },
  { key: 'purples', center: 280, width: 35 },
  { key: 'magentas', center: 325, width: 35 },
];

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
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

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  if (s <= 0) return [l, l, l];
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

function angularDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function hasHslEdits(hsl: CameraRawParams['hsl']): boolean {
  for (const band of HSL_CENTERS) {
    const adj = hsl[band.key];
    if (adj.hue !== 0 || adj.sat !== 0 || adj.lum !== 0) return true;
  }
  return false;
}

function applyEdgePreservingDenoise(src: RawBitmap, strength: number): RawBitmap {
  const { width: w, height: h, data } = src;
  const out = new Uint8ClampedArray(data.length);
  const sigmaColor = 12 + strength * 0.65;
  const inv2SigmaC = 1 / (2 * sigmaColor * sigmaColor);
  const blend = Math.min(1, strength / 100);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ci = (y * w + x) * 4;
      const cr = data[ci];
      const cg = data[ci + 1];
      const cb = data[ci + 2];
      let sr = 0, sg = 0, sb = 0, sw = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(h - 1, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(w - 1, x + dx));
          const ni = (ny * w + nx) * 4;
          const dr = data[ni] - cr;
          const dg = data[ni + 1] - cg;
          const db = data[ni + 2] - cb;
          const wColor = Math.exp(-(dr * dr + dg * dg + db * db) * inv2SigmaC);
          const wSpatial = dx === 0 && dy === 0 ? 1 : 0.65;
          const weight = wColor * wSpatial;
          sr += data[ni] * weight;
          sg += data[ni + 1] * weight;
          sb += data[ni + 2] * weight;
          sw += weight;
        }
      }
      out[ci] = Math.round(cr * (1 - blend) + (sr / sw) * blend);
      out[ci + 1] = Math.round(cg * (1 - blend) + (sg / sw) * blend);
      out[ci + 2] = Math.round(cb * (1 - blend) + (sb / sw) * blend);
      out[ci + 3] = data[ci + 3];
    }
  }
  return { width: w, height: h, data: out };
}

export function processCameraRaw(
  src: RawBitmap,
  params: CameraRawParams,
  activeLut?: CubeLUT3D | null
): RawBitmap {
  let working: RawBitmap = src;
  if (params.denoise > 0) {
    working = applyEdgePreservingDenoise(working, params.denoise);
  }

  const { width: w, height: h, data } = working;
  const out = new Uint8ClampedArray(data.length);

  const expMul = Math.pow(2, params.exposure);
  const contrastFactor = (params.contrast + 100) / 100;
  const tempR = 1 + params.temperature * 0.003;
  const tempB = 1 - params.temperature * 0.003;
  const tintG = 1 - params.tint * 0.0025;
  const satFactor = 1 + params.saturation / 100;
  const vibFactor = params.vibrance / 100;
  const hl = params.highlights / 100;
  const sh = params.shadows / 100;
  const wh = params.whites / 100;
  const bl = params.blacks / 100;

  const lvBlack = params.levelsInBlack / 255;
  const lvWhite = Math.max(lvBlack + 0.01, params.levelsInWhite / 255);
  const invGamma = 1 / Math.max(0.1, params.levelsGamma);

  const lutRGB = buildCurveLUT(params.curves.rgb);
  const lutR = buildCurveLUT(params.curves.r);
  const lutG = buildCurveLUT(params.curves.g);
  const lutB = buildCurveLUT(params.curves.b);
  const useHsl = hasHslEdits(params.hsl);
  const cm = params.channelMixer;
  const useMixer =
    cm.rr !== 1 || cm.rg !== 0 || cm.rb !== 0 ||
    cm.gr !== 0 || cm.gg !== 1 || cm.gb !== 0 ||
    cm.br !== 0 || cm.bg !== 0 || cm.bb !== 1;
  const useLut = Boolean(activeLut && params.lutIntensity > 0);
  const lutAmt = clamp01(params.lutIntensity);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxDist2 = cx * cx + cy * cy || 1;
  const vig = params.vignette / 100;
  const grainAmp = params.grain * 0.55;

  // Deterministic lightweight noise for repeatable grain
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = (data[i] / 255) * expMul * tempR;
      let g = (data[i + 1] / 255) * expMul * tintG;
      let b = (data[i + 2] / 255) * expMul * tempB;

      // Highlights, Shadows, Whites, Blacks tonal shaping
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const shadowMask = Math.pow(clamp01(1 - lum), 2);
      const highlightMask = Math.pow(clamp01(lum), 2);
      const toneShift =
        sh * 0.35 * shadowMask +
        hl * 0.35 * highlightMask +
        bl * 0.18 * Math.pow(clamp01(1 - lum * 2), 2) +
        wh * 0.18 * Math.pow(clamp01(lum * 2 - 1), 2);

      r = clamp01(r + toneShift);
      g = clamp01(g + toneShift);
      b = clamp01(b + toneShift);

      // Contrast
      if (params.contrast !== 0) {
        r = clamp01((r - 0.5) * contrastFactor + 0.5);
        g = clamp01((g - 0.5) * contrastFactor + 0.5);
        b = clamp01((b - 0.5) * contrastFactor + 0.5);
      }

      // Levels (Black / Gamma / White)
      if (params.levelsInBlack > 0 || params.levelsInWhite < 255 || params.levelsGamma !== 1) {
        r = Math.pow(clamp01((r - lvBlack) / (lvWhite - lvBlack)), invGamma);
        g = Math.pow(clamp01((g - lvBlack) / (lvWhite - lvBlack)), invGamma);
        b = Math.pow(clamp01((b - lvBlack) / (lvWhite - lvBlack)), invGamma);
      }

      // Tone Curves (per-channel then master RGB)
      r = lutRGB[lutR[clampByte(r * 255)]] / 255;
      g = lutRGB[lutG[clampByte(g * 255)]] / 255;
      b = lutRGB[lutB[clampByte(b * 255)]] / 255;

      // Vibrance & Saturation
      if (params.saturation !== 0 || params.vibrance !== 0) {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const curSat = maxC > 0 ? (maxC - minC) / maxC : 0;
        const avg = 0.299 * r + 0.587 * g + 0.114 * b;
        const effSat = satFactor + vibFactor * (1 - curSat);
        r = clamp01(avg + (r - avg) * effSat);
        g = clamp01(avg + (g - avg) * effSat);
        b = clamp01(avg + (b - avg) * effSat);
      }

      // 8-band HSL
      if (useHsl) {
        const [hh, ss, ll] = rgbToHsl(r, g, b);
        let dH = 0, dS = 0, dL = 0;
        for (const band of HSL_CENTERS) {
          const adj = params.hsl[band.key];
          if (adj.hue === 0 && adj.sat === 0 && adj.lum === 0) continue;
          const dist = angularDist(hh, band.center);
          if (dist < band.width) {
            const wBand = 1 - dist / band.width;
            dH += adj.hue * wBand;
            dS += (adj.sat / 100) * wBand;
            dL += (adj.lum / 100) * wBand * 0.45;
          }
        }
        if (dH !== 0 || dS !== 0 || dL !== 0) {
          const [nr, ng, nb] = hslToRgb(hh + dH, clamp01(ss * (1 + dS)), clamp01(ll + dL));
          r = nr;
          g = ng;
          b = nb;
        }
      }

      // Channel Mixer
      if (useMixer) {
        const nr = clamp01(r * cm.rr + g * cm.rg + b * cm.rb);
        const ng = clamp01(r * cm.gr + g * cm.gg + b * cm.gb);
        const nb = clamp01(r * cm.br + g * cm.bg + b * cm.bb);
        r = nr;
        g = ng;
        b = nb;
      }

      // 3D LUT
      if (useLut && activeLut) {
        const [lr, lg, lb] = sampleLUT3DTrilinear(activeLut, r, g, b);
        r = r * (1 - lutAmt) + lr * lutAmt;
        g = g * (1 - lutAmt) + lg * lutAmt;
        b = b * (1 - lutAmt) + lb * lutAmt;
      }

      // Vignette
      if (vig !== 0) {
        const dx = x - cx;
        const r2 = (dx * dx + dy2) / maxDist2;
        const vFactor = clamp01(1 - vig * r2 * 0.85);
        r *= vFactor;
        g *= vFactor;
        b *= vFactor;
      }

      // Film grain
      if (grainAmp > 0) {
        const n = (nextRand() * grainAmp) / 255;
        r = clamp01(r + n);
        g = clamp01(g + n);
        b = clamp01(b + n);
      }

      out[i] = clampByte(r * 255);
      out[i + 1] = clampByte(g * 255);
      out[i + 2] = clampByte(b * 255);
      out[i + 3] = data[i + 3];
    }
  }

  let finalBmp: RawBitmap = { width: w, height: h, data: out };
  const microContrast = params.clarity * 0.012 + params.sharpen * 0.014;
  if (microContrast > 0.01) {
    finalBmp = applyUnsharpMask(finalBmp, microContrast, 3);
  }
  return finalBmp;
}

export interface HistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  maxCount: number;
}

export function computeHistogram(bmp: RawBitmap): HistogramData {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  const d = bmp.data;
  for (let i = 0; i < d.length; i += 4) {
    const rv = d[i];
    const gv = d[i + 1];
    const bv = d[i + 2];
    r[rv]++;
    g[gv]++;
    b[bv]++;
    const lv = Math.min(255, Math.round(0.299 * rv + 0.587 * gv + 0.114 * bv));
    luma[lv]++;
  }
  let maxCount = 1;
  for (let i = 1; i < 255; i++) {
    if (r[i] > maxCount) maxCount = r[i];
    if (g[i] > maxCount) maxCount = g[i];
    if (b[i] > maxCount) maxCount = b[i];
  }
  return { r, g, b, luma, maxCount };
}
