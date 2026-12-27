import type { RawBitmap } from '@/lib/engines/resample';

export type LiquifyBrushId =
  | 'push'
  | 'twirl-cw'
  | 'twirl-ccw'
  | 'pucker'
  | 'bloat'
  | 'reconstruct'
  | 'freeze'
  | 'thaw';

export interface LiquifyBrushMeta {
  id: LiquifyBrushId;
  label: string;
  proLabel: string;
  hint: string;
  isMask?: boolean;
}

export const LIQUIFY_BRUSHES: ReadonlyArray<LiquifyBrushMeta> = [
  { id: 'push', label: 'Forward Push', proLabel: 'Forward Warp', hint: 'Nudge and sculpt pixels along your stroke' },
  { id: 'twirl-cw', label: 'Twirl Right', proLabel: 'Twirl CW', hint: 'Spin pixels smoothly clockwise' },
  { id: 'twirl-ccw', label: 'Twirl Left', proLabel: 'Twirl CCW', hint: 'Spin pixels smoothly counter-clockwise' },
  { id: 'pucker', label: 'Shrink', proLabel: 'Pucker', hint: 'Pinch pixels gently toward the brush center' },
  { id: 'bloat', label: 'Pop / Bloat', proLabel: 'Bloat', hint: 'Puff pixels outward like a cartoon pop' },
  { id: 'reconstruct', label: 'Undo Brush', proLabel: 'Reconstruct', hint: 'Paint back original unwarped pixels' },
  { id: 'freeze', label: 'Freeze Mask', proLabel: 'Freeze Protected Area', hint: 'Paint pink shield to protect eyes or straight edges', isMask: true },
  { id: 'thaw', label: 'Thaw Mask', proLabel: 'Unfreeze Area', hint: 'Erase the pink protection shield', isMask: true },
];

export interface LiquifyBrushSettings {
  brush: LiquifyBrushId;
  /** Brush diameter in source-image pixels */
  sizePx: number;
  /** Pressure / Strength 0.05..1 */
  strength: number;
  /** Falloff density 0.1..1 (higher = broader core, lower = softer taper) */
  density: number;
}

export interface LiquifyFieldSnapshot {
  disp: Float32Array;
  freeze: Float32Array;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Interactive 2D inverse-displacement field + Freeze protection mask backing
 * the 60fps GPU Liquify workspace and full-resolution native commit.
 *
 * For output UV `(u, v)`, the source image is sampled at `(u + dx, v + dy)`.
 */
export class LiquifyField {
  public readonly fieldW: number;
  public readonly fieldH: number;
  public readonly srcW: number;
  public readonly srcH: number;
  /** Interleaved Float32 [dx0, dy0, dx1, dy1, ...] in normalized UV units */
  public readonly disp: Float32Array;
  /** Per-texel freeze protection mask in [0..1] (1 = completely frozen) */
  public readonly freeze: Float32Array;
  public version = 0;

  constructor(srcW: number, srcH: number, maxFieldDim = 320) {
    this.srcW = Math.max(1, Math.round(srcW));
    this.srcH = Math.max(1, Math.round(srcH));
    const scale = Math.min(1, maxFieldDim / Math.max(this.srcW, this.srcH));
    this.fieldW = Math.max(16, Math.round(this.srcW * scale));
    this.fieldH = Math.max(16, Math.round(this.srcH * scale));
    this.disp = new Float32Array(this.fieldW * this.fieldH * 2);
    this.freeze = new Float32Array(this.fieldW * this.fieldH);
  }

  public cloneState(): LiquifyFieldSnapshot {
    return {
      disp: new Float32Array(this.disp),
      freeze: new Float32Array(this.freeze),
    };
  }

  public restoreState(snap: LiquifyFieldSnapshot): void {
    if (snap.disp.length === this.disp.length) {
      this.disp.set(snap.disp);
    }
    if (snap.freeze.length === this.freeze.length) {
      this.freeze.set(snap.freeze);
    }
    this.version += 1;
  }

  public resetDisplacement(): void {
    this.disp.fill(0);
    this.version += 1;
  }

  public clearFreezeMask(): void {
    this.freeze.fill(0);
    this.version += 1;
  }

  public invertFreezeMask(): void {
    for (let i = 0; i < this.freeze.length; i++) {
      this.freeze[i] = 1 - this.freeze[i];
    }
    this.version += 1;
  }

  public hasChanges(): boolean {
    for (let i = 0; i < this.disp.length; i++) {
      if (Math.abs(this.disp[i]) > 1e-6) return true;
    }
    return false;
  }

  /**
   * Bilinearly samples the inverse displacement `(dx, dy)` at normalized UV `(u, v)`.
   */
  public sampleDisplacement(u: number, v: number): { dx: number; dy: number } {
    const fw = this.fieldW;
    const fh = this.fieldH;
    const fx = clamp(u, 0, 1) * (fw - 1);
    const fy = clamp(v, 0, 1) * (fh - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(fw - 1, x0 + 1);
    const y1 = Math.min(fh - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const i00 = (y0 * fw + x0) * 2;
    const i10 = (y0 * fw + x1) * 2;
    const i01 = (y1 * fw + x0) * 2;
    const i11 = (y1 * fw + x1) * 2;
    const d = this.disp;

    const dxTop = d[i00] * (1 - tx) + d[i10] * tx;
    const dxBot = d[i01] * (1 - tx) + d[i11] * tx;
    const dyTop = d[i00 + 1] * (1 - tx) + d[i10 + 1] * tx;
    const dyBot = d[i01 + 1] * (1 - tx) + d[i11 + 1] * tx;

    return {
      dx: dxTop * (1 - ty) + dxBot * ty,
      dy: dyTop * (1 - ty) + dyBot * ty,
    };
  }

  public sampleFreeze(u: number, v: number): number {
    const fw = this.fieldW;
    const fh = this.fieldH;
    const gx = Math.round(clamp(u, 0, 1) * (fw - 1));
    const gy = Math.round(clamp(v, 0, 1) * (fh - 1));
    return this.freeze[gy * fw + gx];
  }

  /**
   * Applies one brush dab centered at normalized UV `(cu, cv)` with normalized
   * stroke delta `(moveDu, moveDv)`. Respects the Freeze protection mask.
   */
  public applyDab(
    cu: number,
    cv: number,
    moveDu: number,
    moveDv: number,
    settings: LiquifyBrushSettings
  ): void {
    const fw = this.fieldW;
    const fh = this.fieldH;
    const radiusPx = Math.max(4, settings.sizePx * 0.5);
    const radiusU = radiusPx / this.srcW;
    const radiusV = radiusPx / this.srcH;
    const strength = clamp(settings.strength, 0.02, 1);
    const density = clamp(settings.density, 0.05, 1);
    // Higher density -> flatter broader brush core; lower density -> soft pinpoint
    const falloffExp = 3.2 - density * 2.2;

    const gx0 = Math.max(0, Math.floor((cu - radiusU) * (fw - 1)));
    const gx1 = Math.min(fw - 1, Math.ceil((cu + radiusU) * (fw - 1)));
    const gy0 = Math.max(0, Math.floor((cv - radiusV) * (fh - 1)));
    const gy1 = Math.min(fh - 1, Math.ceil((cv + radiusV) * (fh - 1)));
    if (gx0 > gx1 || gy0 > gy1) return;

    const invFw = 1 / Math.max(1, fw - 1);
    const invFh = 1 / Math.max(1, fh - 1);
    const aspect = this.srcW / Math.max(1, this.srcH);
    const brush = settings.brush;
    const disp = this.disp;
    const freeze = this.freeze;

    for (let gy = gy0; gy <= gy1; gy++) {
      const v = gy * invFh;
      const dv = v - cv;
      const nv = dv / radiusV;
      const nv2 = nv * nv;
      if (nv2 >= 1) continue;

      for (let gx = gx0; gx <= gx1; gx++) {
        const u = gx * invFw;
        const du = u - cu;
        const nu = du / radiusU;
        const r2 = nu * nu + nv2;
        if (r2 >= 1) continue;

        const w = Math.pow(1 - r2, falloffExp);
        const fIdx = gy * fw + gx;

        if (brush === 'freeze') {
          freeze[fIdx] = Math.min(1, freeze[fIdx] + w * Math.max(0.35, strength));
          continue;
        }
        if (brush === 'thaw') {
          freeze[fIdx] = Math.max(0, freeze[fIdx] - w * Math.max(0.35, strength));
          continue;
        }

        const allow = 1 - freeze[fIdx];
        if (allow <= 1e-4) continue;

        const eff = w * strength * allow;
        const dIdx = fIdx * 2;
        const curDx = disp[dIdx];
        const curDy = disp[dIdx + 1];

        if (brush === 'push') {
          // Inverse mapping: pushing visual pixels by +move samples from -move
          disp[dIdx] = clamp(curDx - moveDu * eff * 1.15, -0.85, 0.85);
          disp[dIdx + 1] = clamp(curDy - moveDv * eff * 1.15, -0.85, 0.85);
        } else if (brush === 'reconstruct') {
          const keep = Math.max(0, 1 - eff * 0.45);
          disp[dIdx] = curDx * keep;
          disp[dIdx + 1] = curDy * keep;
        } else if (brush === 'pucker') {
          // Pinch pixels inward -> sample outward from center
          const pull = eff * 0.16;
          disp[dIdx] = clamp(curDx + du * pull, -0.85, 0.85);
          disp[dIdx + 1] = clamp(curDy + dv * pull, -0.85, 0.85);
        } else if (brush === 'bloat') {
          // Puff pixels outward -> sample inward toward center
          const push = eff * 0.16;
          disp[dIdx] = clamp(curDx - du * push, -0.85, 0.85);
          disp[dIdx + 1] = clamp(curDy - dv * push, -0.85, 0.85);
        } else if (brush === 'twirl-cw' || brush === 'twirl-ccw') {
          // Aspect-corrected rotation around brush center
          const sign = brush === 'twirl-cw' ? -1 : 1; // inverse rotation sign
          const theta = sign * eff * 0.32;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          // Convert local offset into isotropic space (x scaled by aspect)
          const ax = du * aspect;
          const ay = dv;
          const rx = ax * cosT - ay * sinT;
          const ry = ax * sinT + ay * cosT;
          const deltaU = rx / aspect - du;
          const deltaV = ry - dv;
          disp[dIdx] = clamp(curDx + deltaU, -0.85, 0.85);
          disp[dIdx + 1] = clamp(curDy + deltaV, -0.85, 0.85);
        }
      }
    }

    this.version += 1;
  }

  /**
   * Interpolates evenly spaced Liquify dabs along `(u0, v0) -> (u1, v1)` so fast
   * drags produce continuous silky strokes with zero stepping artifacts.
   */
  public applyStrokeSegment(
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    settings: LiquifyBrushSettings
  ): void {
    const dxPx = (u1 - u0) * this.srcW;
    const dyPx = (v1 - v0) * this.srcH;
    const distPx = Math.hypot(dxPx, dyPx);
    const spacingPx = Math.max(2, settings.sizePx * 0.12);
    const steps = Math.max(1, Math.min(48, Math.ceil(distPx / spacingPx)));
    const stepDu = (u1 - u0) / steps;
    const stepDv = (v1 - v0) / steps;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.applyDab(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, stepDu, stepDv, settings);
    }
  }
}

/**
 * Pure-JS inverse-bilinear Liquify renderer. Works deterministically in Node
 * tests, as the Canvas2D fallback, and for full-resolution native commit when
 * WebGL2 is unavailable or exceeds `MAX_TEXTURE_SIZE`.
 */
export function renderLiquifyToBitmap(
  src: RawBitmap,
  field: LiquifyField,
  outW = src.width,
  outH = src.height
): RawBitmap {
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;
  const out = new Uint8ClampedArray(outW * outH * 4);
  const fw = field.fieldW;
  const fh = field.fieldH;
  const disp = field.disp;
  const invOutW = 1 / Math.max(1, outW - 1);
  const invOutH = 1 / Math.max(1, outH - 1);

  for (let y = 0; y < outH; y++) {
    const v = y * invOutH;
    const fy = v * (fh - 1);
    const fy0 = Math.floor(fy);
    const fy1 = Math.min(fh - 1, fy0 + 1);
    const ty = fy - fy0;
    const row0 = fy0 * fw;
    const row1 = fy1 * fw;

    for (let x = 0; x < outW; x++) {
      const u = x * invOutW;
      const fx = u * (fw - 1);
      const fx0 = Math.floor(fx);
      const fx1 = Math.min(fw - 1, fx0 + 1);
      const tx = fx - fx0;

      const i00 = (row0 + fx0) * 2;
      const i10 = (row0 + fx1) * 2;
      const i01 = (row1 + fx0) * 2;
      const i11 = (row1 + fx1) * 2;

      const dx =
        (disp[i00] * (1 - tx) + disp[i10] * tx) * (1 - ty) +
        (disp[i01] * (1 - tx) + disp[i11] * tx) * ty;
      const dy =
        (disp[i00 + 1] * (1 - tx) + disp[i10 + 1] * tx) * (1 - ty) +
        (disp[i01 + 1] * (1 - tx) + disp[i11 + 1] * tx) * ty;

      const su = clamp(u + dx, 0, 1) * (sw - 1);
      const sv = clamp(v + dy, 0, 1) * (sh - 1);
      const sx0 = Math.floor(su);
      const sy0 = Math.floor(sv);
      const sx1 = Math.min(sw - 1, sx0 + 1);
      const sy1 = Math.min(sh - 1, sy0 + 1);
      const sfx = su - sx0;
      const sfy = sv - sy0;

      const o00 = (sy0 * sw + sx0) * 4;
      const o10 = (sy0 * sw + sx1) * 4;
      const o01 = (sy1 * sw + sx0) * 4;
      const o11 = (sy1 * sw + sx1) * 4;
      const di = (y * outW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = sd[o00 + c] * (1 - sfx) + sd[o10 + c] * sfx;
        const bot = sd[o01 + c] * (1 - sfx) + sd[o11 + c] * sfx;
        out[di + c] = Math.round(top * (1 - sfy) + bot * sfy);
      }
    }
  }

  return { width: outW, height: outH, data: out };
}

const LIQUIFY_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
  // Top-down doc UV: (0,0) top-left, (1,1) bottom-right
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
}
`;

/**
 * Uses mandatory core WebGL2 `RG32F` (`NEAREST` + manual 4-tap bilinear in GLSL)
 * so 32-bit float displacement works across Chrome, Firefox, and Safari with
 * ZERO float-linear extensions required!
 */
const LIQUIFY_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_srcTex;
uniform sampler2D u_dispTex;
uniform sampler2D u_freezeTex;
uniform vec2 u_fieldSize;
uniform int u_showOriginal;
uniform int u_showFreeze;
out vec4 outColor;

vec2 sampleDispBilinear(vec2 uv) {
  vec2 coord = clamp(uv, vec2(0.0), vec2(1.0)) * (u_fieldSize - 1.0);
  ivec2 p0 = ivec2(floor(coord));
  ivec2 p1 = min(p0 + ivec2(1), ivec2(u_fieldSize) - ivec2(1));
  vec2 f = coord - vec2(p0);
  vec2 d00 = texelFetch(u_dispTex, p0, 0).rg;
  vec2 d10 = texelFetch(u_dispTex, ivec2(p1.x, p0.y), 0).rg;
  vec2 d01 = texelFetch(u_dispTex, ivec2(p0.x, p1.y), 0).rg;
  vec2 d11 = texelFetch(u_dispTex, p1, 0).rg;
  return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
}

void main() {
  vec2 disp = u_showOriginal == 1 ? vec2(0.0) : sampleDispBilinear(v_uv);
  vec2 srcUv = clamp(v_uv + disp, vec2(0.0), vec2(1.0));
  // Source texture uploaded with UNPACK_FLIP_Y_WEBGL = 1
  vec4 col = texture(u_srcTex, vec2(srcUv.x, 1.0 - srcUv.y));

  if (u_showFreeze == 1) {
    float fr = texture(u_freezeTex, v_uv).r;
    if (fr > 0.02) {
      vec3 shield = vec3(1.0, 0.33, 0.44);
      col.rgb = mix(col.rgb, shield, clamp(fr * 0.52, 0.0, 0.65));
      col.a = max(col.a, fr * 0.4);
    }
  }
  outColor = col;
}
`;

/**
 * 60fps WebGL2 Liquify renderer with automatic Canvas2D inverse-bilinear fallback.
 * Handles both live proxy preview rendering and full native-resolution commit!
 */
export class LiquifyRenderer {
  public readonly backend: 'webgl2' | 'canvas2d';
  private gl: WebGL2RenderingContext | null = null;
  private glCanvas: HTMLCanvasElement | null = null;
  private prog: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buf: WebGLBuffer | null = null;
  private srcTex: WebGLTexture | null = null;
  private dispTex: WebGLTexture | null = null;
  private freezeTex: WebGLTexture | null = null;
  private freezeU8: Uint8Array | null = null;
  private lastFieldVer = -1;
  private srcBitmapFallback: RawBitmap | null = null;
  private proxyCanvasFallback: HTMLCanvasElement | null = null;

  constructor(private srcCanvas: HTMLCanvasElement, private field: LiquifyField) {
    const glCanvas = document.createElement('canvas');
    const gl = glCanvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });

    if (gl && this.initGl(gl, glCanvas)) {
      this.backend = 'webgl2';
    } else {
      this.backend = 'canvas2d';
      this.gl = null;
      this.glCanvas = null;
      // Prepare fast proxy bitmap for interactive Canvas2D fallback
      const pCanvas = document.createElement('canvas');
      const scale = Math.min(1, 480 / Math.max(srcCanvas.width, srcCanvas.height));
      pCanvas.width = Math.max(1, Math.round(srcCanvas.width * scale));
      pCanvas.height = Math.max(1, Math.round(srcCanvas.height * scale));
      pCanvas.getContext('2d')!.drawImage(srcCanvas, 0, 0, pCanvas.width, pCanvas.height);
      const img = pCanvas.getContext('2d')!.getImageData(0, 0, pCanvas.width, pCanvas.height);
      this.srcBitmapFallback = { width: pCanvas.width, height: pCanvas.height, data: img.data };
      this.proxyCanvasFallback = pCanvas;
    }
  }

  private initGl(gl: WebGL2RenderingContext, glCanvas: HTMLCanvasElement): boolean {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vs || !fs) return false;
    gl.shaderSource(vs, LIQUIFY_VERT_SRC);
    gl.compileShader(vs);
    gl.shaderSource(fs, LIQUIFY_FRAG_SRC);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) || !gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }

    const prog = gl.createProgram();
    if (!prog) return false;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return false;
    }

    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    const uploadCanvas = this.createClampedCanvas(this.srcCanvas, maxTex);

    const srcTex = gl.createTexture();
    const dispTex = gl.createTexture();
    const freezeTex = gl.createTexture();
    if (!srcTex || !dispTex || !freezeTex) return false;

    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadCanvas);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.bindTexture(gl.TEXTURE_2D, dispTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG32F,
      this.field.fieldW,
      this.field.fieldH,
      0,
      gl.RG,
      gl.FLOAT,
      this.field.disp
    );

    const freezeU8 = new Uint8Array(this.field.fieldW * this.field.fieldH);
    gl.bindTexture(gl.TEXTURE_2D, freezeTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.field.fieldW,
      this.field.fieldH,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      freezeU8
    );

    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.gl = gl;
    this.glCanvas = glCanvas;
    this.prog = prog;
    this.vao = vao;
    this.buf = buf;
    this.srcTex = srcTex;
    this.dispTex = dispTex;
    this.freezeTex = freezeTex;
    this.freezeU8 = freezeU8;
    return true;
  }

  private createClampedCanvas(src: HTMLCanvasElement, maxDim: number): HTMLCanvasElement {
    if (src.width <= maxDim && src.height <= maxDim) return src;
    const scale = maxDim / Math.max(src.width, src.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * scale));
    c.height = Math.max(1, Math.round(src.height * scale));
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  private syncFieldTextures(): void {
    if (!this.gl || !this.dispTex || !this.freezeTex || !this.freezeU8) return;
    if (this.lastFieldVer === this.field.version) return;
    this.lastFieldVer = this.field.version;

    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.dispTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.field.fieldW,
      this.field.fieldH,
      gl.RG,
      gl.FLOAT,
      this.field.disp
    );

    const fr = this.field.freeze;
    const u8 = this.freezeU8;
    for (let i = 0; i < fr.length; i++) {
      u8[i] = Math.min(255, Math.max(0, Math.round(fr[i] * 255)));
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.freezeTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.field.fieldW,
      this.field.fieldH,
      gl.RED,
      gl.UNSIGNED_BYTE,
      u8
    );
  }

  public renderPreviewToCanvas(
    targetCanvas: HTMLCanvasElement,
    opts: { showOriginal?: boolean; showFreezeMask?: boolean } = {}
  ): void {
    const tctx = targetCanvas.getContext('2d');
    if (!tctx) return;

    const showOriginal = Boolean(opts.showOriginal);
    const showFreezeMask = opts.showFreezeMask !== false;

    if (this.gl && this.glCanvas && this.prog && this.vao) {
      const gl = this.gl;
      const w = Math.max(1, targetCanvas.width);
      const h = Math.max(1, targetCanvas.height);
      if (this.glCanvas.width !== w || this.glCanvas.height !== h) {
        this.glCanvas.width = w;
        this.glCanvas.height = h;
      }

      this.syncFieldTextures();

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(this.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.uniform1i(gl.getUniformLocation(this.prog, 'u_srcTex'), 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.dispTex);
      gl.uniform1i(gl.getUniformLocation(this.prog, 'u_dispTex'), 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.freezeTex);
      gl.uniform1i(gl.getUniformLocation(this.prog, 'u_freezeTex'), 2);

      gl.uniform2f(gl.getUniformLocation(this.prog, 'u_fieldSize'), this.field.fieldW, this.field.fieldH);
      gl.uniform1i(gl.getUniformLocation(this.prog, 'u_showOriginal'), showOriginal ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(this.prog, 'u_showFreeze'), showFreezeMask ? 1 : 0);

      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);

      tctx.clearRect(0, 0, w, h);
      tctx.drawImage(this.glCanvas, 0, 0, w, h);
      return;
    }

    // Canvas2D inverse-bilinear fallback
    tctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    if (showOriginal || !this.srcBitmapFallback || !this.proxyCanvasFallback) {
      tctx.drawImage(this.srcCanvas, 0, 0, targetCanvas.width, targetCanvas.height);
    } else {
      const rendered = renderLiquifyToBitmap(this.srcBitmapFallback, this.field);
      const pctx = this.proxyCanvasFallback.getContext('2d')!;
      pctx.putImageData(new ImageData(new Uint8ClampedArray(rendered.data), rendered.width, rendered.height), 0, 0);
      tctx.drawImage(this.proxyCanvasFallback, 0, 0, targetCanvas.width, targetCanvas.height);
    }

    if (showFreezeMask) {
      const fw = this.field.fieldW;
      const fh = this.field.fieldH;
      const fc = document.createElement('canvas');
      fc.width = fw;
      fc.height = fh;
      const fctx = fc.getContext('2d')!;
      const img = fctx.createImageData(fw, fh);
      for (let i = 0; i < this.field.freeze.length; i++) {
        const v = this.field.freeze[i];
        if (v > 0.02) {
          const o = i * 4;
          img.data[o] = 255;
          img.data[o + 1] = 84;
          img.data[o + 2] = 112;
          img.data[o + 3] = Math.min(180, Math.round(v * 140));
        }
      }
      fctx.putImageData(img, 0, 0);
      tctx.drawImage(fc, 0, 0, targetCanvas.width, targetCanvas.height);
    }
  }

  /**
   * Applies the displacement field cleanly at **full native source resolution**
   * for committing back to the Studio layer!
   */
  public renderFullResolutionCanvas(): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = this.srcCanvas.width;
    out.height = this.srcCanvas.height;

    const maxTex = this.gl ? this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) || 4096 : 0;
    if (this.gl && out.width <= maxTex && out.height <= maxTex) {
      this.renderPreviewToCanvas(out, { showOriginal: false, showFreezeMask: false });
      return out;
    }

    // Native full-res CPU inverse-bilinear fallback
    const srcImg = this.srcCanvas.getContext('2d')!.getImageData(0, 0, out.width, out.height);
    const warped = renderLiquifyToBitmap(
      { width: out.width, height: out.height, data: srcImg.data },
      this.field,
      out.width,
      out.height
    );
    out.getContext('2d')!.putImageData(
      new ImageData(new Uint8ClampedArray(warped.data), out.width, out.height),
      0,
      0
    );
    return out;
  }

  public dispose(): void {
    const gl = this.gl;
    if (gl) {
      if (this.srcTex) gl.deleteTexture(this.srcTex);
      if (this.dispTex) gl.deleteTexture(this.dispTex);
      if (this.freezeTex) gl.deleteTexture(this.freezeTex);
      if (this.prog) gl.deleteProgram(this.prog);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.buf) gl.deleteBuffer(this.buf);
    }
    this.gl = null;
    this.glCanvas = null;
    this.prog = null;
    this.vao = null;
    this.buf = null;
    this.srcTex = null;
    this.dispTex = null;
    this.freezeTex = null;
  }
}
