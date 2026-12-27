import type { BlendIfConfig, BlendIfRange, BlendMode27 } from '../types';

export const BLEND_MODE_27_LIST: readonly Exclude<BlendMode27, 'pass-through'>[] = [
  'normal',
  'dissolve',
  'darken',
  'multiply',
  'color-burn',
  'linear-burn',
  'darker-color',
  'lighten',
  'screen',
  'color-dodge',
  'linear-dodge',
  'lighter-color',
  'overlay',
  'soft-light',
  'hard-light',
  'vivid-light',
  'linear-light',
  'pin-light',
  'hard-mix',
  'difference',
  'exclusion',
  'subtract',
  'divide',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;

export function blendModeToShaderInt(mode: BlendMode27): number {
  switch (mode) {
    case 'normal':
    case 'pass-through':
      return 0;
    case 'dissolve':
      return 1;
    case 'darken':
      return 2;
    case 'multiply':
      return 3;
    case 'color-burn':
      return 4;
    case 'linear-burn':
      return 5;
    case 'darker-color':
      return 6;
    case 'lighten':
      return 7;
    case 'screen':
      return 8;
    case 'color-dodge':
      return 9;
    case 'linear-dodge':
      return 10;
    case 'lighter-color':
      return 11;
    case 'overlay':
      return 12;
    case 'soft-light':
      return 13;
    case 'hard-light':
      return 14;
    case 'vivid-light':
      return 15;
    case 'linear-light':
      return 16;
    case 'pin-light':
      return 17;
    case 'hard-mix':
      return 18;
    case 'difference':
      return 19;
    case 'exclusion':
      return 20;
    case 'subtract':
      return 21;
    case 'divide':
      return 22;
    case 'hue':
      return 23;
    case 'saturation':
      return 24;
    case 'color':
      return 25;
    case 'luminosity':
      return 26;
    default:
      return 0;
  }
}

export function blendIfChannelToInt(ch: BlendIfConfig['channel']): number {
  if (ch === 'r') return 1;
  if (ch === 'g') return 2;
  if (ch === 'b') return 3;
  return 0;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Deterministic 2D hash matching GLSL `dissolveHash` for exact GPU/CPU Dissolve parity.
 */
export function dissolveHash(px: number, py: number): number {
  const s = Math.sin(Math.floor(px) * 12.9898 + Math.floor(py) * 78.233) * 43758.5453123;
  return s - Math.floor(s);
}

// --- Exact W3C / Photoshop Non-Separable HSL Color Helpers ---

export function colorLum(r: number, g: number, b: number): number {
  return 0.3 * r + 0.59 * g + 0.11 * b;
}

export function colorSat(r: number, g: number, b: number): number {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

function clipColor(r: number, g: number, b: number): [number, number, number] {
  const l = colorLum(r, g, b);
  const n = Math.min(r, g, b);
  const x = Math.max(r, g, b);
  if (n < 0) {
    const denom = l - n;
    if (denom > 1e-6) {
      r = l + ((r - l) * l) / denom;
      g = l + ((g - l) * l) / denom;
      b = l + ((b - l) * l) / denom;
    } else {
      r = l;
      g = l;
      b = l;
    }
  }
  if (x > 1) {
    const denom = x - l;
    if (denom > 1e-6) {
      r = l + ((r - l) * (1 - l)) / denom;
      g = l + ((g - l) * (1 - l)) / denom;
      b = l + ((b - l) * (1 - l)) / denom;
    } else {
      r = l;
      g = l;
      b = l;
    }
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

function setLum(r: number, g: number, b: number, l: number): [number, number, number] {
  const d = l - colorLum(r, g, b);
  return clipColor(r + d, g + d, b + d);
}

function setSat(r: number, g: number, b: number, s: number): [number, number, number] {
  // Exact 6-way channel sort matching W3C Compositing & Blending Level 1 and our GLSL SetSat
  const vals = [r, g, b];
  let iMin = 0;
  let iMid = 1;
  let iMax = 2;
  if (vals[iMin] > vals[iMid]) {
    const t = iMin;
    iMin = iMid;
    iMid = t;
  }
  if (vals[iMid] > vals[iMax]) {
    const t = iMid;
    iMid = iMax;
    iMax = t;
  }
  if (vals[iMin] > vals[iMid]) {
    const t = iMin;
    iMin = iMid;
    iMid = t;
  }

  const out: [number, number, number] = [0, 0, 0];
  if (vals[iMax] > vals[iMin]) {
    out[iMid] = ((vals[iMid] - vals[iMin]) * s) / (vals[iMax] - vals[iMin]);
    out[iMax] = s;
  } else {
    out[iMid] = 0;
    out[iMax] = 0;
  }
  out[iMin] = 0;
  return out;
}

// --- Exact Separable Single-Channel Blend Math (0..1) ---

export function blendChannel27(mode: BlendMode27, d: number, s: number): number {
  switch (mode) {
    case 'normal':
    case 'pass-through':
    case 'dissolve':
      return s;
    case 'darken':
      return d < s ? d : s;
    case 'multiply':
      return d * s;
    case 'color-burn':
      if (d >= 1) return 1;
      if (s <= 0) return 0;
      return 1 - Math.min(1, (1 - d) / s);
    case 'linear-burn':
      return Math.max(0, d + s - 1);
    case 'lighten':
      return d > s ? d : s;
    case 'screen':
      return 1 - (1 - d) * (1 - s);
    case 'color-dodge':
      if (d <= 0) return 0;
      if (s >= 1) return 1;
      return Math.min(1, d / (1 - s));
    case 'linear-dodge':
      return Math.min(1, d + s);
    case 'overlay':
      return d < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
    case 'soft-light': {
      if (s <= 0.5) {
        return d - (1 - 2 * s) * d * (1 - d);
      }
      const D = d <= 0.25 ? ((16 * d - 12) * d + 4) * d : Math.sqrt(Math.max(0, d));
      return d + (2 * s - 1) * (D - d);
    }
    case 'hard-light':
      return s < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
    case 'vivid-light': {
      if (s <= 0.5) {
        const s2 = 2 * s;
        if (d >= 1) return 1;
        if (s2 <= 0) return 0;
        return 1 - Math.min(1, (1 - d) / s2);
      }
      const s2 = 2 * (s - 0.5);
      if (d <= 0) return 0;
      if (s2 >= 1) return 1;
      return Math.min(1, d / (1 - s2));
    }
    case 'linear-light':
      return clamp01(d + 2 * s - 1);
    case 'pin-light':
      return s < 0.5 ? Math.min(d, 2 * s) : Math.max(d, 2 * s - 1);
    case 'hard-mix':
      return d + s >= 1 ? 1 : 0;
    case 'difference':
      return Math.abs(d - s);
    case 'exclusion':
      return d + s - 2 * d * s;
    case 'subtract':
      return Math.max(0, d - s);
    case 'divide':
      if (d <= 0) return 0;
      if (s <= 0) return 1;
      return Math.min(1, d / s);
    default:
      return s;
  }
}

/**
 * Evaluates all 27 Photoshop blend modes in RGB (0..1 -> 0..1),
 * including non-separable Darker Color, Lighter Color, Hue, Saturation, Color, and Luminosity.
 */
export function blendRgb27(
  mode: BlendMode27,
  dr: number,
  dg: number,
  db: number,
  sr: number,
  sg: number,
  sb: number
): [number, number, number] {
  switch (mode) {
    case 'normal':
    case 'pass-through':
    case 'dissolve':
      return [sr, sg, sb];
    case 'darker-color':
      return colorLum(sr, sg, sb) < colorLum(dr, dg, db) ? [sr, sg, sb] : [dr, dg, db];
    case 'lighter-color':
      return colorLum(sr, sg, sb) > colorLum(dr, dg, db) ? [sr, sg, sb] : [dr, dg, db];
    case 'hue': {
      const sat = setSat(sr, sg, sb, colorSat(dr, dg, db));
      return setLum(sat[0], sat[1], sat[2], colorLum(dr, dg, db));
    }
    case 'saturation': {
      const sat = setSat(dr, dg, db, colorSat(sr, sg, sb));
      return setLum(sat[0], sat[1], sat[2], colorLum(dr, dg, db));
    }
    case 'color':
      return setLum(sr, sg, sb, colorLum(dr, dg, db));
    case 'luminosity':
      return setLum(dr, dg, db, colorLum(sr, sg, sb));
    default:
      return [
        clamp01(blendChannel27(mode, dr, sr)),
        clamp01(blendChannel27(mode, dg, sg)),
        clamp01(blendChannel27(mode, db, sb)),
      ];
  }
}

// --- Blend If Smooth Split-Feather Evaluator (CPU + GLSL Parity) ---

export function evalBlendIfRange(val01: number, range: BlendIfRange): number {
  const bMin = clamp01(range.blackMin / 255);
  const bMax = clamp01(range.blackMax / 255);
  const wMin = clamp01(range.whiteMin / 255);
  const wMax = clamp01(range.whiteMax / 255);

  let fBlack = 1;
  if (bMax > bMin) {
    fBlack = clamp01((val01 - bMin) / (bMax - bMin));
  } else if (bMin > 0) {
    fBlack = val01 < bMin ? 0 : 1;
  }

  let fWhite = 1;
  if (wMax > wMin) {
    fWhite = clamp01((wMax - val01) / (wMax - wMin));
  } else if (wMax < 1) {
    fWhite = val01 > wMax ? 0 : 1;
  }

  return fBlack * fWhite;
}

export function extractBlendIfChannelValue(
  channel: BlendIfConfig['channel'],
  r: number,
  g: number,
  b: number
): number {
  if (channel === 'r') return r;
  if (channel === 'g') return g;
  if (channel === 'b') return b;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function evalBlendIfAlpha(
  blendIf: BlendIfConfig | undefined,
  sr: number,
  sg: number,
  sb: number,
  dr: number,
  dg: number,
  db: number
): number {
  if (!blendIf) return 1;
  const thisVal = extractBlendIfChannelValue(blendIf.channel, sr, sg, sb);
  const underVal = extractBlendIfChannelValue(blendIf.channel, dr, dg, db);
  return evalBlendIfRange(thisVal, blendIf.thisLayer) * evalBlendIfRange(underVal, blendIf.underlying);
}

/**
 * Composites `src` RGBA buffer onto `dst` RGBA buffer in-place using exact
 * 27-mode Photoshop blending, Porter-Duff alpha compositing, Blend If split-feather,
 * and optional Clipping Mask alpha modulation.
 */
export function compositeRgbaBuffers(opts: {
  dst: Uint8ClampedArray;
  src: Uint8ClampedArray;
  width: number;
  height: number;
  opacity01: number;
  blendMode: BlendMode27;
  blendIf?: BlendIfConfig;
  clipAlpha?: Float32Array | null;
}): void {
  const { dst, src, width, height, opacity01, blendMode, blendIf, clipAlpha } = opts;
  if (opacity01 <= 0) return;

  const isDissolve = blendMode === 'dissolve';
  const isNormal = blendMode === 'normal' || blendMode === 'pass-through';
  const hasBlendIf = Boolean(blendIf);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const pIdx = rowOff + x;
      const i = pIdx * 4;
      const rawSa = src[i + 3] / 255;
      if (rawSa <= 0) continue;

      const clipMult = clipAlpha ? clipAlpha[pIdx] : 1;
      if (clipMult <= 0) continue;

      const sr = src[i] / 255;
      const sg = src[i + 1] / 255;
      const sb = src[i + 2] / 255;
      const dr = dst[i] / 255;
      const dg = dst[i + 1] / 255;
      const db = dst[i + 2] / 255;

      let sa = rawSa * opacity01 * clipMult;
      if (hasBlendIf) {
        sa *= evalBlendIfAlpha(blendIf, sr, sg, sb, dr, dg, db);
      }
      if (isDissolve) {
        sa = sa <= 0 ? 0 : sa >= 1 ? 1 : dissolveHash(x, y) < sa ? 1 : 0;
      }
      if (sa <= 0) continue;

      const da = dst[i + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;

      let br = sr;
      let bg = sg;
      let bb = sb;
      if (!isNormal && !isDissolve && da > 0) {
        [br, bg, bb] = blendRgb27(blendMode, dr, dg, db, sr, sg, sb);
      }

      const cr = (1 - da) * sr + da * br;
      const cg = (1 - da) * sg + da * bg;
      const cb = (1 - da) * sb + da * bb;

      const invSa = 1 - sa;
      dst[i] = clamp255(((sa * cr + da * invSa * dr) / outA) * 255);
      dst[i + 1] = clamp255(((sa * cg + da * invSa * dg) / outA) * 255);
      dst[i + 2] = clamp255(((sa * cb + da * invSa * db) / outA) * 255);
      dst[i + 3] = clamp255(outA * 255);
    }
  }
}

// ============================================================================
// WebGL2 GLSL ES 3.00 Shared Blend + Blend-If + Clipping Mask Shaders
// ============================================================================

export const QUAD_VERT_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const BLEND_27_GLSL_HELPERS = `
float dissolveHash(vec2 p) {
  return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453123);
}

float colorLum(vec3 c) {
  return dot(c, vec3(0.30, 0.59, 0.11));
}

float colorSat(vec3 c) {
  return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
}

vec3 clipColor(vec3 c) {
  float l = colorLum(c);
  float n = min(c.r, min(c.g, c.b));
  float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) {
    float denom = l - n;
    c = denom > 0.000001 ? l + ((c - l) * l) / denom : vec3(l);
  }
  if (x > 1.0) {
    float denom = x - l;
    c = denom > 0.000001 ? l + ((c - l) * (1.0 - l)) / denom : vec3(l);
  }
  return clamp(c, 0.0, 1.0);
}

vec3 setLum(vec3 c, float l) {
  return clipColor(c + (l - colorLum(c)));
}

vec3 setSat(vec3 c, float s) {
  float cMin = min(c.r, min(c.g, c.b));
  float cMax = max(c.r, max(c.g, c.b));
  if (cMax <= cMin) {
    return vec3(0.0);
  }
  float scale = s / (cMax - cMin);
  return (c - vec3(cMin)) * scale;
}

float blendChannel27(int mode, float d, float s) {
  if (mode == 2) return min(d, s);                                                    // darken
  if (mode == 3) return d * s;                                                        // multiply
  if (mode == 4) return d >= 1.0 ? 1.0 : (s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - d) / s)); // color-burn
  if (mode == 5) return max(0.0, d + s - 1.0);                                        // linear-burn
  if (mode == 7) return max(d, s);                                                    // lighten
  if (mode == 8) return 1.0 - (1.0 - d) * (1.0 - s);                                  // screen
  if (mode == 9) return d <= 0.0 ? 0.0 : (s >= 1.0 ? 1.0 : min(1.0, d / (1.0 - s)));  // color-dodge
  if (mode == 10) return min(1.0, d + s);                                             // linear-dodge
  if (mode == 12) return d < 0.5 ? 2.0 * d * s : 1.0 - 2.0 * (1.0 - d) * (1.0 - s);   // overlay
  if (mode == 13) {                                                                   // soft-light
    if (s <= 0.5) return d - (1.0 - 2.0 * s) * d * (1.0 - d);
    float D = d <= 0.25 ? ((16.0 * d - 12.0) * d + 4.0) * d : sqrt(max(0.0, d));
    return d + (2.0 * s - 1.0) * (D - d);
  }
  if (mode == 14) return s < 0.5 ? 2.0 * d * s : 1.0 - 2.0 * (1.0 - d) * (1.0 - s);   // hard-light
  if (mode == 15) {                                                                   // vivid-light
    if (s <= 0.5) {
      float s2 = 2.0 * s;
      return d >= 1.0 ? 1.0 : (s2 <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - d) / s2));
    }
    float s2 = 2.0 * (s - 0.5);
    return d <= 0.0 ? 0.0 : (s2 >= 1.0 ? 1.0 : min(1.0, d / (1.0 - s2)));
  }
  if (mode == 16) return clamp(d + 2.0 * s - 1.0, 0.0, 1.0);                          // linear-light
  if (mode == 17) return s < 0.5 ? min(d, 2.0 * s) : max(d, 2.0 * s - 1.0);           // pin-light
  if (mode == 18) return (d + s >= 1.0) ? 1.0 : 0.0;                                  // hard-mix
  if (mode == 19) return abs(d - s);                                                  // difference
  if (mode == 20) return d + s - 2.0 * d * s;                                         // exclusion
  if (mode == 21) return max(0.0, d - s);                                             // subtract
  if (mode == 22) return d <= 0.0 ? 0.0 : (s <= 0.0 ? 1.0 : min(1.0, d / s));         // divide
  return s;
}

vec3 blendRgb27(int mode, vec3 d, vec3 s) {
  if (mode == 0 || mode == 1) return s;
  if (mode == 6) return colorLum(s) < colorLum(d) ? s : d;                            // darker-color
  if (mode == 11) return colorLum(s) > colorLum(d) ? s : d;                           // lighter-color
  if (mode == 23) return setLum(setSat(s, colorSat(d)), colorLum(d));                 // hue
  if (mode == 24) return setLum(setSat(d, colorSat(s)), colorLum(d));                 // saturation
  if (mode == 25) return setLum(s, colorLum(d));                                      // color
  if (mode == 26) return setLum(d, colorLum(s));                                      // luminosity
  return clamp(vec3(
    blendChannel27(mode, d.r, s.r),
    blendChannel27(mode, d.g, s.g),
    blendChannel27(mode, d.b, s.b)
  ), 0.0, 1.0);
}

float evalBlendIfRange(float v, vec4 r) {
  float bMin = r.x;
  float bMax = r.y;
  float wMin = r.z;
  float wMax = r.w;
  float fBlack = 1.0;
  if (bMax > bMin) {
    fBlack = clamp((v - bMin) / (bMax - bMin), 0.0, 1.0);
  } else if (bMin > 0.0) {
    fBlack = v < bMin ? 0.0 : 1.0;
  }
  float fWhite = 1.0;
  if (wMax > wMin) {
    fWhite = clamp((wMax - v) / (wMax - wMin), 0.0, 1.0);
  } else if (wMax < 1.0) {
    fWhite = v > wMax ? 0.0 : 1.0;
  }
  return fBlack * fWhite;
}

float extractBlendIfChannel(int ch, vec3 c) {
  if (ch == 1) return c.r;
  if (ch == 2) return c.g;
  if (ch == 3) return c.b;
  return dot(c, vec3(0.299, 0.587, 0.114));
}
`;

/**
 * Full 27-mode WebGL2 Compositor Fragment Shader with:
 * - Optional Mask texture (with density, invert, and UV offset for linked/unlinked masks)
 * - Optional Clipping Mask alpha texture (from base layer)
 * - Full Blend If (Gray/R/G/B, This Layer + Underlying Layer smooth split-feather)
 * - Deterministic Dissolve matching CPU coordinates
 */
export const BLEND_27_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_dstTex;
uniform sampler2D u_srcTex;
uniform sampler2D u_maskTex;
uniform sampler2D u_clipTex;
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
out vec4 outColor;

${BLEND_27_GLSL_HELPERS}

void main() {
  vec4 dst = texture(u_dstTex, v_uv);
  vec4 src = texture(u_srcTex, v_uv);

  float maskVal = 1.0;
  if (u_hasMask == 1) {
    vec2 mUv = v_uv - u_maskUvOffset;
    float rawM = (mUv.x < 0.0 || mUv.x > 1.0 || mUv.y < 0.0 || mUv.y > 1.0)
      ? 1.0
      : texture(u_maskTex, mUv).r;
    float m = u_maskInverted == 1 ? (1.0 - rawM) : rawM;
    maskVal = 1.0 - u_maskDensity + u_maskDensity * m;
  }

  float clipVal = 1.0;
  if (u_hasClip == 1) {
    clipVal = texture(u_clipTex, v_uv).a;
  }

  float sa = src.a * u_opacity * maskVal * clipVal;
  if (u_hasBlendIf == 1 && sa > 0.0001) {
    float tv = extractBlendIfChannel(u_blendIfChannel, src.rgb);
    float uv = extractBlendIfChannel(u_blendIfChannel, dst.rgb);
    sa *= evalBlendIfRange(tv, u_blendIfThis) * evalBlendIfRange(uv, u_blendIfUnder);
  }

  if (u_blendMode == 1) {
    vec2 pxCoord = vec2(gl_FragCoord.x - 0.5, u_resolution.y - gl_FragCoord.y - 0.5);
    sa = sa <= 0.0 ? 0.0 : (sa >= 1.0 ? 1.0 : (dissolveHash(pxCoord) < sa ? 1.0 : 0.0));
  }

  if (sa <= 0.0001) {
    outColor = dst;
    return;
  }

  float da = dst.a;
  float outA = sa + da * (1.0 - sa);
  vec3 sc = src.rgb;
  vec3 dc = dst.rgb;

  vec3 blended = (u_blendMode == 0 || u_blendMode == 1 || da <= 0.0001)
    ? sc
    : blendRgb27(u_blendMode, dc, sc);

  vec3 compRgb = (1.0 - da) * sc + da * blended;
  vec3 finalRgb = outA > 0.0001 ? (sa * compRgb + da * (1.0 - sa) * dc) / outA : vec3(0.0);
  outColor = vec4(clamp(finalRgb, 0.0, 1.0), clamp(outA, 0.0, 1.0));
}
`;
