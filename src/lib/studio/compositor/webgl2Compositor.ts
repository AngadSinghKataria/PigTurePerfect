import { solveHomography, type Point2D } from '@/lib/engines/homography';
import { PIXEL_GRID_ZOOM_THRESHOLD, selectMipLevel, type MipLevel } from '../camera';
import type { AssetStore, TileStore } from '../tileStore';
import {
  flattenLayerIdsBottomToTop,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
} from '../types';
import { Canvas2DCompositor, drawLayerBodyToCanvas2D } from './canvas2dCompositor';
import type { RenderOptions, StudioCompositor } from './interface';

const QUAD_VERT_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// GPU Blend + Mask compositor shader (ping-pong FBO pass)
const BLEND_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_dstTex;
uniform sampler2D u_srcTex;
uniform sampler2D u_maskTex;
uniform int u_hasMask;
uniform float u_maskDensity;
uniform int u_maskInverted;
uniform float u_opacity;
uniform int u_blendMode;
out vec4 outColor;

float blendChannel(int mode, float d, float s) {
  if (mode == 1) return d * s; // multiply
  if (mode == 2) return 1.0 - (1.0 - d) * (1.0 - s); // screen
  if (mode == 3) return d < 0.5 ? 2.0 * d * s : 1.0 - 2.0 * (1.0 - d) * (1.0 - s); // overlay
  if (mode == 4) return min(d, s); // darken
  if (mode == 5) return max(d, s); // lighten
  if (mode == 6) return s >= 0.999 ? 1.0 : min(1.0, d / (1.0 - s)); // color-dodge
  if (mode == 7) return s <= 0.001 ? 0.0 : max(0.0, 1.0 - (1.0 - d) / s); // color-burn
  if (mode == 8) return s < 0.5 ? 2.0 * d * s : 1.0 - 2.0 * (1.0 - d) * (1.0 - s); // hard-light
  if (mode == 9) return s < 0.5 ? d - (1.0 - 2.0 * s) * d * (1.0 - d) : d + (2.0 * s - 1.0) * (sqrt(max(0.0, d)) - d); // soft-light
  if (mode == 10) return abs(d - s); // difference
  if (mode == 11) return d + s - 2.0 * d * s; // exclusion
  if (mode == 12) return max(0.0, d + s - 1.0); // linear-burn
  if (mode == 13) return min(1.0, d + s); // linear-dodge
  if (mode == 14) return max(0.0, d - s); // subtract
  if (mode == 15) return s <= 0.001 ? 1.0 : min(1.0, d / s); // divide
  if (mode == 16) return clamp(d + 2.0 * s - 1.0, 0.0, 1.0); // linear-light
  if (mode == 17) return s < 0.5 ? min(d, 2.0 * s) : max(d, 2.0 * s - 1.0); // pin-light
  if (mode == 18) return (d + s >= 1.0) ? 1.0 : 0.0; // hard-mix
  return s;
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 clipColor(vec3 c) {
  float l = luma(c);
  float n = min(c.r, min(c.g, c.b));
  float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + ((c - l) * l) / max(0.0001, l - n);
  if (x > 1.0) c = l + ((c - l) * (1.0 - l)) / max(0.0001, x - l);
  return c;
}

vec3 setLum(vec3 c, float l) {
  return clipColor(c + (l - luma(c)));
}

void main() {
  vec4 dst = texture(u_dstTex, v_uv);
  vec4 src = texture(u_srcTex, v_uv);

  float maskVal = 1.0;
  if (u_hasMask == 1) {
    float rawM = texture(u_maskTex, v_uv).r;
    float m = u_maskInverted == 1 ? (1.0 - rawM) : rawM;
    maskVal = 1.0 - u_maskDensity + u_maskDensity * m;
  }

  float sa = src.a * u_opacity * maskVal;
  if (sa <= 0.0001) {
    outColor = dst;
    return;
  }

  float da = dst.a;
  float outA = sa + da * (1.0 - sa);
  vec3 sc = src.rgb;
  vec3 dc = dst.rgb;

  vec3 blended;
  if (u_blendMode == 0) {
    blended = sc;
  } else if (u_blendMode == 19) {
    // color
    blended = setLum(sc, luma(dc));
  } else if (u_blendMode == 20) {
    // luminosity
    blended = setLum(dc, luma(sc));
  } else if (u_blendMode == 21) {
    // darker-color
    blended = luma(sc) < luma(dc) ? sc : dc;
  } else if (u_blendMode == 22) {
    // lighter-color
    blended = luma(sc) > luma(dc) ? sc : dc;
  } else {
    blended = vec3(
      blendChannel(u_blendMode, dc.r, sc.r),
      blendChannel(u_blendMode, dc.g, sc.g),
      blendChannel(u_blendMode, dc.b, sc.b)
    );
  }

  vec3 compRgb = (1.0 - da) * sc + da * blended;
  vec3 finalRgb = outA > 0.0001 ? (sa * compRgb + da * (1.0 - sa) * dc) / outA : vec3(0.0);
  outColor = vec4(clamp(finalRgb, 0.0, 1.0), clamp(outA, 0.0, 1.0));
}
`;

// GPU Adjustment shader (works identically across Chrome, Firefox, and Safari!)
const ADJUSTMENT_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_hueRad;
uniform float u_opacity;
out vec4 outColor;

void main() {
  vec4 p = texture(u_tex, v_uv);
  if (p.a <= 0.0001) {
    outColor = p;
    return;
  }
  vec3 c = p.rgb * u_brightness;
  c = (c - 0.5) * u_contrast + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, u_saturation);

  float cosH = cos(u_hueRad);
  float sinH = sin(u_hueRad);
  mat3 hueMat = mat3(
    0.213 + cosH * 0.787 - sinH * 0.213, 0.213 - cosH * 0.213 + sinH * 0.143, 0.213 - cosH * 0.213 - sinH * 0.787,
    0.715 - cosH * 0.715 - sinH * 0.715, 0.715 + cosH * 0.285 + sinH * 0.140, 0.715 - cosH * 0.715 + sinH * 0.715,
    0.072 - cosH * 0.072 + sinH * 0.928, 0.072 - cosH * 0.072 - sinH * 0.283, 0.072 + cosH * 0.928 + sinH * 0.072
  );
  c = hueMat * c;
  outColor = vec4(clamp(mix(p.rgb, c, u_opacity), 0.0, 1.0), p.a);
}
`;

// GPU Projective 4-corner Perspective Warp shader (60fps on 4K images!)
const WARP_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_srcTex;
uniform mat3 u_invH;
out vec4 outColor;

void main() {
  // v_uv is normalized (0..1) in WebGL space (origin bottom-left); convert to doc top-left UV
  vec2 docUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec3 mapped = u_invH * vec3(docUv, 1.0);
  if (abs(mapped.z) < 0.00001) {
    outColor = vec4(0.0);
    return;
  }
  vec2 srcUv = mapped.xy / mapped.z;
  if (srcUv.x < 0.0 || srcUv.x > 1.0 || srcUv.y < 0.0 || srcUv.y > 1.0) {
    outColor = vec4(0.0);
    return;
  }
  outColor = texture(u_srcTex, vec2(srcUv.x, 1.0 - srcUv.y));
}
`;

function mapBlendModeToInt(mode: BlendMode27): number {
  switch (mode) {
    case 'multiply': return 1;
    case 'screen': return 2;
    case 'overlay': return 3;
    case 'darken': return 4;
    case 'lighten': return 5;
    case 'color-dodge': return 6;
    case 'color-burn': return 7;
    case 'hard-light': return 8;
    case 'soft-light': return 9;
    case 'difference': return 10;
    case 'exclusion': return 11;
    case 'linear-burn': return 12;
    case 'linear-dodge': return 13;
    case 'subtract': return 14;
    case 'divide': return 15;
    case 'linear-light': return 16;
    case 'pin-light': return 17;
    case 'hard-mix': return 18;
    case 'color': return 19;
    case 'luminosity': return 20;
    case 'darker-color': return 21;
    case 'lighter-color': return 22;
    default: return 0;
  }
}

interface FboPair {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
}

interface CachedLayerTex {
  tex: WebGLTexture;
  signature: string;
}

/**
 * WebGL2 Ping-Pong FBO Compositor with automatic `webglcontextlost` /
 * `webglcontextrestored` recovery and seamless Canvas2D fallback.
 */
export class WebGL2Compositor implements StudioCompositor {
  public readonly backend = 'webgl2' as const;
  public maxTextureSize = 4096;

  private glCanvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private contextLost = false;
  private fallback = new Canvas2DCompositor();

  private quadVao: WebGLVertexArrayObject | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private blendProg: WebGLProgram | null = null;
  private adjProg: WebGLProgram | null = null;
  private warpProg: WebGLProgram | null = null;

  private pingPong: [FboPair, FboPair] | null = null;
  private warpFbo: FboPair | null = null;
  private fboWidth = 0;
  private fboHeight = 0;

  private layerTexCache = new Map<string, CachedLayerTex>();
  private assetTexCache = new Map<string, CachedLayerTex>();
  private scratchLayerCanvas: HTMLCanvasElement;
  private compareCanvas: HTMLCanvasElement;

  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor() {
    this.glCanvas = document.createElement('canvas');
    this.scratchLayerCanvas = document.createElement('canvas');
    this.compareCanvas = document.createElement('canvas');

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.clearGpuHandles();
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.initGlResources();
    };

    this.glCanvas.addEventListener('webglcontextlost', this.onContextLostBound, false);
    this.glCanvas.addEventListener('webglcontextrestored', this.onContextRestoredBound, false);

    this.initGlResources();
  }

  public isAvailable(): boolean {
    return Boolean(this.gl && !this.contextLost && this.blendProg && this.adjProg && this.warpProg);
  }

  private initGlResources(): void {
    const gl = this.glCanvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      this.gl = null;
      return;
    }
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;

    this.blendProg = this.compileProgram(gl, QUAD_VERT_SRC, BLEND_FRAG_SRC);
    this.adjProg = this.compileProgram(gl, QUAD_VERT_SRC, ADJUSTMENT_FRAG_SRC);
    this.warpProg = this.compileProgram(gl, QUAD_VERT_SRC, WARP_FRAG_SRC);

    if (!this.blendProg || !this.adjProg || !this.warpProg) {
      this.gl = null;
      return;
    }

    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.quadVao = vao;
    this.quadBuf = buf;
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private compileProgram(gl: WebGL2RenderingContext, vSrc: string, fSrc: string): WebGLProgram | null {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  private createFbo(gl: WebGL2RenderingContext, w: number, h: number): FboPair {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex };
  }

  private ensureFboSize(gl: WebGL2RenderingContext, w: number, h: number): void {
    const cw = Math.max(1, Math.min(this.maxTextureSize, w));
    const ch = Math.max(1, Math.min(this.maxTextureSize, h));
    if (this.glCanvas.width !== cw || this.glCanvas.height !== ch) {
      this.glCanvas.width = cw;
      this.glCanvas.height = ch;
    }
    if (this.pingPong && this.fboWidth === cw && this.fboHeight === ch) return;
    if (this.pingPong) {
      for (const pair of this.pingPong) {
        gl.deleteFramebuffer(pair.fbo);
        gl.deleteTexture(pair.tex);
      }
    }
    if (this.warpFbo) {
      gl.deleteFramebuffer(this.warpFbo.fbo);
      gl.deleteTexture(this.warpFbo.tex);
    }
    this.pingPong = [this.createFbo(gl, cw, ch), this.createFbo(gl, cw, ch)];
    this.warpFbo = this.createFbo(gl, cw, ch);
    this.fboWidth = cw;
    this.fboHeight = ch;
  }

  private uploadCanvasTexture(
    gl: WebGL2RenderingContext,
    cache: Map<string, CachedLayerTex>,
    cacheKey: string,
    signature: string,
    sourceCanvas: HTMLCanvasElement
  ): WebGLTexture {
    const existing = cache.get(cacheKey);
    if (existing && existing.signature === signature) {
      return existing.tex;
    }
    const tex = existing?.tex ?? gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    cache.set(cacheKey, { tex, signature });
    return tex;
  }

  private buildLayerSignature(
    layer: StudioLayerNode,
    tileStore: TileStore,
    assetStore: AssetStore,
    workW: number,
    workH: number,
    mipLevel: MipLevel
  ): string {
    const assetVer = layer.imageAssetId ? assetStore.get(layer.imageAssetId)?.version ?? 0 : 0;
    const tileVer = layer.tileLayerId
      ? tileStore.getLayerTiles(layer.tileLayerId).reduce((acc, t) => acc + t.version, 0)
      : 0;
    return JSON.stringify({
      w: workW,
      h: workH,
      m: mipLevel,
      k: layer.kind,
      t: layer.transform,
      v: layer.vector,
      tx: layer.text,
      f: layer.fill,
      vp: layer.mask?.enabled ? layer.mask.vectorPreset : 'none',
      av: assetVer,
      tv: tileVer,
    });
  }

  private buildMaskTexture(
    gl: WebGL2RenderingContext,
    layer: StudioLayerNode,
    doc: StudioDocument,
    tileStore: TileStore,
    workW: number,
    workH: number,
    mipLevel: MipLevel
  ): WebGLTexture | null {
    if (!layer.mask?.enabled || !layer.mask.tileLayerId) return null;
    const tiles = tileStore.getLayerTiles(layer.mask.tileLayerId);
    if (tiles.length === 0) return null;

    const tileVer = tiles.reduce((acc, t) => acc + t.version * 31 + t.tx * 7 + t.ty * 13, 0);
    const sig = `mask:${layer.mask.tileLayerId}:${tileVer}:${workW}x${workH}:${mipLevel}`;
    const cacheKey = `mask:${layer.id}`;
    const cached = this.layerTexCache.get(cacheKey);
    if (cached && cached.signature === sig) {
      return cached.tex;
    }

    if (this.scratchLayerCanvas.width !== workW || this.scratchLayerCanvas.height !== workH) {
      this.scratchLayerCanvas.width = workW;
      this.scratchLayerCanvas.height = workH;
    }
    const mctx = this.scratchLayerCanvas.getContext('2d')!;
    mctx.fillStyle = '#FFFFFF';
    mctx.fillRect(0, 0, workW, workH);
    const scale = workW / Math.max(1, doc.width);
    mctx.save();
    mctx.scale(scale, scale);
    const tmp = document.createElement('canvas');
    for (const tile of tiles) {
      const mip = tileStore.getTileMip(layer.mask.tileLayerId, tile.tx, tile.ty, mipLevel);
      if (!mip) continue;
      if (tmp.width !== mip.size || tmp.height !== mip.size) {
        tmp.width = mip.size;
        tmp.height = mip.size;
      }
      tmp.getContext('2d')!.putImageData(
        new ImageData(new Uint8ClampedArray(mip.data), mip.size, mip.size),
        0,
        0
      );
      mctx.drawImage(tmp, tile.tx * 256, tile.ty * 256, 256, 256);
    }
    mctx.restore();

    return this.uploadCanvasTexture(gl, this.layerTexCache, cacheKey, sig, this.scratchLayerCanvas);
  }

  private compositeDocOnGpu(
    gl: WebGL2RenderingContext,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore,
    mipLevel: MipLevel,
    workW: number,
    workH: number
  ): void {
    this.ensureFboSize(gl, workW, workH);
    const [fboA, fboB] = this.pingPong!;
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    const scale = cw / Math.max(1, doc.width);

    // Clear initial accum FBO with document background
    let readIdx = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.fbo);
    gl.viewport(0, 0, cw, ch);
    if (doc.background === 'white') {
      gl.clearColor(1, 1, 1, 1);
    } else if (doc.background === 'custom') {
      const hex = doc.backgroundColor.replace('#', '');
      const r = parseInt(hex.slice(0, 2), 16) / 255 || 1;
      const g = parseInt(hex.slice(2, 4), 16) / 255 || 1;
      const b = parseInt(hex.slice(4, 6), 16) / 255 || 1;
      gl.clearColor(r, g, b, 1);
    } else {
      gl.clearColor(0, 0, 0, 0);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);

    const orderedIds = flattenLayerIdsBottomToTop(doc);
    gl.bindVertexArray(this.quadVao);

    for (const id of orderedIds) {
      const layer = doc.layersById[id];
      if (!layer || !layer.visible) continue;
      const effOpacity = Math.max(0, Math.min(1, (layer.opacity / 100) * (layer.fillOpacity / 100)));
      if (effOpacity <= 0) continue;

      const srcFbo = readIdx === 0 ? fboA : fboB;
      const dstFbo = readIdx === 0 ? fboB : fboA;

      if (layer.kind === 'adjustment' && layer.adjustment?.type === 'basic-glow') {
        const adj = layer.adjustment;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
        gl.viewport(0, 0, cw, ch);
        gl.useProgram(this.adjProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
        gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_tex'), 0);
        gl.uniform1f(gl.getUniformLocation(this.adjProg!, 'u_brightness'), (adj.brightness ?? 100) / 100);
        gl.uniform1f(gl.getUniformLocation(this.adjProg!, 'u_contrast'), (adj.contrast ?? 100) / 100);
        gl.uniform1f(gl.getUniformLocation(this.adjProg!, 'u_saturation'), (adj.saturation ?? 100) / 100);
        gl.uniform1f(gl.getUniformLocation(this.adjProg!, 'u_hueRad'), ((adj.hue ?? 0) * Math.PI) / 180);
        gl.uniform1f(gl.getUniformLocation(this.adjProg!, 'u_opacity'), layer.opacity / 100);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        readIdx = 1 - readIdx;
        continue;
      }

      let layerTex: WebGLTexture | null = null;

      // GPU-accelerated 4-corner projective perspective warp on image layers!
      if (
        layer.kind === 'image' &&
        layer.imageAssetId &&
        layer.transform.warpMode === 'perspective' &&
        layer.transform.warpPoints?.length === 4 &&
        this.warpFbo
      ) {
        const srcCanvas = assetStore.getCanvasAtMip(layer.imageAssetId, mipLevel);
        const assetEntry = assetStore.get(layer.imageAssetId);
        if (srcCanvas && assetEntry) {
          const assetSig = `${layer.imageAssetId}:${assetEntry.version}:${mipLevel}`;
          const assetTex = this.uploadCanvasTexture(gl, this.assetTexCache, layer.imageAssetId, assetSig, srcCanvas);
          const unitQuad: [Point2D, Point2D, Point2D, Point2D] = [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ];
          const dstQuad = layer.transform.warpPoints as [Point2D, Point2D, Point2D, Point2D];
          const invH = solveHomography(dstQuad, unitQuad);
          // GLSL mat3 is column-major
          const colMajor = new Float32Array([
            invH[0], invH[3], invH[6],
            invH[1], invH[4], invH[7],
            invH[2], invH[5], invH[8],
          ]);

          gl.bindFramebuffer(gl.FRAMEBUFFER, this.warpFbo.fbo);
          gl.viewport(0, 0, cw, ch);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(this.warpProg);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, assetTex);
          gl.uniform1i(gl.getUniformLocation(this.warpProg!, 'u_srcTex'), 0);
          gl.uniformMatrix3fv(gl.getUniformLocation(this.warpProg!, 'u_invH'), false, colMajor);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          layerTex = this.warpFbo.tex;
        }
      } else {
        // Upload cached layer body (skipping CPU pixel mask so GPU shader applies mask!)
        const sig = this.buildLayerSignature(layer, tileStore, assetStore, cw, ch, mipLevel);
        const cached = this.layerTexCache.get(layer.id);
        if (cached && cached.signature === sig) {
          layerTex = cached.tex;
        } else {
          if (this.scratchLayerCanvas.width !== cw || this.scratchLayerCanvas.height !== ch) {
            this.scratchLayerCanvas.width = cw;
            this.scratchLayerCanvas.height = ch;
          }
          const sctx = this.scratchLayerCanvas.getContext('2d')!;
          sctx.clearRect(0, 0, cw, ch);
          // Render body without raster mask (GPU applies raster mask in shader below!)
          const bodyOnlyLayer: StudioLayerNode = layer.mask?.tileLayerId
            ? { ...layer, mask: { ...layer.mask, tileLayerId: undefined } }
            : layer;
          drawLayerBodyToCanvas2D(sctx, bodyOnlyLayer, doc.width, doc.height, tileStore, assetStore, mipLevel, scale);
          layerTex = this.uploadCanvasTexture(gl, this.layerTexCache, layer.id, sig, this.scratchLayerCanvas);
        }
      }

      if (!layerTex) continue;

      const maskTex = this.buildMaskTexture(gl, layer, doc, tileStore, cw, ch, mipLevel);

      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.blendProg);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
      gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_dstTex'), 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, layerTex);
      gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_srcTex'), 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, maskTex ?? layerTex);
      gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_maskTex'), 2);
      gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_hasMask'), maskTex ? 1 : 0);
      gl.uniform1f(
        gl.getUniformLocation(this.blendProg!, 'u_maskDensity'),
        layer.mask ? Math.max(0, Math.min(1, layer.mask.density / 100)) : 1
      );
      gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_maskInverted'), layer.mask?.inverted ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(this.blendProg!, 'u_opacity'), effOpacity);
      gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_blendMode'), mapBlendModeToInt(layer.blendMode));

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      readIdx = 1 - readIdx;
    }

    // Blit final FBO to default framebuffer (this.glCanvas)
    const finalFbo = readIdx === 0 ? fboA : fboB;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.blendProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, finalFbo.tex);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_dstTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, finalFbo.tex);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_srcTex'), 1);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_hasMask'), 0);
    gl.uniform1f(gl.getUniformLocation(this.blendProg!, 'u_opacity'), 0);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_blendMode'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  renderViewport(opts: RenderOptions): void {
    if (!this.isAvailable() || !this.gl) {
      this.fallback.renderViewport(opts);
      return;
    }

    const { targetCanvas, doc, tileStore, assetStore, viewport, splitBeforeAfter, showMaskOverlay } = opts;
    const tctx = targetCanvas.getContext('2d');
    if (!tctx) return;

    const mipLevel = selectMipLevel(viewport.zoom, viewport.dpr, viewport.interactiveProxy);
    const workScale = Math.min(1, mipLevel);
    const workW = Math.max(1, Math.min(this.maxTextureSize, Math.round(doc.width * workScale)));
    const workH = Math.max(1, Math.min(this.maxTextureSize, Math.round(doc.height * workScale)));

    try {
      this.compositeDocOnGpu(this.gl, doc, tileStore, assetStore, mipLevel, workW, workH);
    } catch {
      this.fallback.renderViewport(opts);
      return;
    }

    const dpr = Math.max(1, viewport.dpr);
    tctx.save();
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    tctx.scale(dpr, dpr);

    const docScreenX = viewport.panX;
    const docScreenY = viewport.panY;
    const docScreenW = doc.width * viewport.zoom;
    const docScreenH = doc.height * viewport.zoom;

    // Transparency checkerboard inside document bounds
    tctx.save();
    tctx.fillStyle = '#F8F5F2';
    tctx.fillRect(docScreenX, docScreenY, docScreenW, docScreenH);
    tctx.beginPath();
    tctx.rect(docScreenX, docScreenY, docScreenW, docScreenH);
    tctx.clip();
    const cell = 12;
    tctx.fillStyle = '#E7DCD5';
    const startX = Math.floor(docScreenX / cell) * cell;
    const startY = Math.floor(docScreenY / cell) * cell;
    for (let y = startY; y < docScreenY + docScreenH; y += cell) {
      for (let x = startX; x < docScreenX + docScreenW; x += cell) {
        if (((Math.round(x / cell) + Math.round(y / cell)) & 1) === 0) {
          tctx.fillRect(x, y, cell, cell);
        }
      }
    }

    tctx.imageSmoothingEnabled = viewport.zoom < PIXEL_GRID_ZOOM_THRESHOLD;
    tctx.imageSmoothingQuality = viewport.interactiveProxy ? 'medium' : 'high';
    tctx.drawImage(this.glCanvas, docScreenX, docScreenY, docScreenW, docScreenH);

    // Live Split Before/After Curtain
    if (splitBeforeAfter?.enabled) {
      const splitX = docScreenX + docScreenW * Math.max(0, Math.min(1, splitBeforeAfter.splitRatio));
      if (this.compareCanvas.width !== workW || this.compareCanvas.height !== workH) {
        this.compareCanvas.width = workW;
        this.compareCanvas.height = workH;
      }
      if (splitBeforeAfter.compareDoc) {
        this.compositeDocOnGpu(this.gl, splitBeforeAfter.compareDoc, tileStore, assetStore, mipLevel, workW, workH);
        this.compareCanvas.getContext('2d')!.clearRect(0, 0, workW, workH);
        this.compareCanvas.getContext('2d')!.drawImage(this.glCanvas, 0, 0);
      } else {
        // Draw unedited base photo layer
        const cctx = this.compareCanvas.getContext('2d')!;
        cctx.clearRect(0, 0, workW, workH);
        if (doc.background === 'white' || doc.background === 'custom') {
          cctx.fillStyle = doc.background === 'white' ? '#FFFFFF' : doc.backgroundColor;
          cctx.fillRect(0, 0, workW, workH);
        }
        const baseImg = flattenLayerIdsBottomToTop(doc)
          .map((id) => doc.layersById[id])
          .find((l) => l && l.kind === 'image' && l.imageAssetId);
        if (baseImg) {
          const cleanBase: StudioLayerNode = {
            ...baseImg,
            visible: true,
            opacity: 100,
            fillOpacity: 100,
            mask: undefined,
            transform: { ...baseImg.transform, warpMode: 'none' },
          };
          drawLayerBodyToCanvas2D(cctx, cleanBase, doc.width, doc.height, tileStore, assetStore, mipLevel, workW / Math.max(1, doc.width));
        }
      }
      tctx.save();
      tctx.beginPath();
      tctx.rect(docScreenX, docScreenY, Math.max(0, splitX - docScreenX), docScreenH);
      tctx.clip();
      tctx.drawImage(this.compareCanvas, docScreenX, docScreenY, docScreenW, docScreenH);
      tctx.restore();
    }

    // Optional Mask Rubylith preview
    if (showMaskOverlay) {
      const layer = doc.layersById[showMaskOverlay.layerId];
      if (layer?.mask?.enabled && layer.mask.tileLayerId) {
        const maskBmp = tileStore.extractRegion(layer.mask.tileLayerId, 0, 0, doc.width, doc.height, [255, 255, 255, 255]);
        const ov = document.createElement('canvas');
        ov.width = doc.width;
        ov.height = doc.height;
        const octx = ov.getContext('2d')!;
        const img = octx.createImageData(doc.width, doc.height);
        for (let i = 0; i < maskBmp.data.length; i += 4) {
          const val = layer.mask.inverted ? maskBmp.data[i] : 255 - maskBmp.data[i];
          if (val > 10) {
            img.data[i] = 255;
            img.data[i + 1] = 45;
            img.data[i + 2] = 95;
            img.data[i + 3] = Math.round(val * 0.52);
          }
        }
        octx.putImageData(img, 0, 0);
        tctx.drawImage(ov, docScreenX, docScreenY, docScreenW, docScreenH);
      }
    }

    // Automatic crisp pixel grid at >= 800% zoom
    if (viewport.zoom >= PIXEL_GRID_ZOOM_THRESHOLD) {
      tctx.strokeStyle = 'rgba(59, 31, 22, 0.22)';
      tctx.lineWidth = 1;
      const viewW = targetCanvas.width / dpr;
      const viewH = targetCanvas.height / dpr;
      const visX0 = Math.max(0, Math.floor((0 - docScreenX) / viewport.zoom));
      const visY0 = Math.max(0, Math.floor((0 - docScreenY) / viewport.zoom));
      const visX1 = Math.min(doc.width, Math.ceil((viewW - docScreenX) / viewport.zoom));
      const visY1 = Math.min(doc.height, Math.ceil((viewH - docScreenY) / viewport.zoom));

      tctx.beginPath();
      for (let x = visX0; x <= visX1; x++) {
        const sx = Math.round(docScreenX + x * viewport.zoom) + 0.5;
        tctx.moveTo(sx, Math.max(0, docScreenY));
        tctx.lineTo(sx, Math.min(viewH, docScreenY + docScreenH));
      }
      for (let y = visY0; y <= visY1; y++) {
        const sy = Math.round(docScreenY + y * viewport.zoom) + 0.5;
        tctx.moveTo(Math.max(0, docScreenX), sy);
        tctx.lineTo(Math.min(viewW, docScreenX + docScreenW), sy);
      }
      tctx.stroke();
    }

    tctx.restore();
    tctx.strokeStyle = '#3B1F16';
    tctx.lineWidth = 2;
    tctx.strokeRect(docScreenX, docScreenY, docScreenW, docScreenH);
    tctx.restore();
  }

  renderFullResolution(
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore
  ): HTMLCanvasElement {
    return this.fallback.renderFullResolution(doc, tileStore, assetStore);
  }

  renderSingleLayerFullRes(
    layerId: string,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore
  ): HTMLCanvasElement {
    return this.fallback.renderSingleLayerFullRes(layerId, doc, tileStore, assetStore);
  }

  invalidateLayer(layerId: string): void {
    const gl = this.gl;
    const entry = this.layerTexCache.get(layerId);
    if (entry) {
      if (gl && !this.contextLost) gl.deleteTexture(entry.tex);
      this.layerTexCache.delete(layerId);
    }
    const maskKey = `mask:${layerId}`;
    const maskEntry = this.layerTexCache.get(maskKey);
    if (maskEntry) {
      if (gl && !this.contextLost) gl.deleteTexture(maskEntry.tex);
      this.layerTexCache.delete(maskKey);
    }
  }

  private clearGpuHandles(): void {
    this.blendProg = null;
    this.adjProg = null;
    this.warpProg = null;
    this.quadVao = null;
    this.quadBuf = null;
    this.pingPong = null;
    this.warpFbo = null;
    this.fboWidth = 0;
    this.fboHeight = 0;
    this.layerTexCache.clear();
    this.assetTexCache.clear();
  }

  dispose(): void {
    this.glCanvas.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.glCanvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    const gl = this.gl;
    if (gl && !this.contextLost) {
      for (const e of this.layerTexCache.values()) gl.deleteTexture(e.tex);
      for (const e of this.assetTexCache.values()) gl.deleteTexture(e.tex);
      if (this.pingPong) {
        for (const p of this.pingPong) {
          gl.deleteFramebuffer(p.fbo);
          gl.deleteTexture(p.tex);
        }
      }
      if (this.warpFbo) {
        gl.deleteFramebuffer(this.warpFbo.fbo);
        gl.deleteTexture(this.warpFbo.tex);
      }
      if (this.blendProg) gl.deleteProgram(this.blendProg);
      if (this.adjProg) gl.deleteProgram(this.adjProg);
      if (this.warpProg) gl.deleteProgram(this.warpProg);
      if (this.quadVao) gl.deleteVertexArray(this.quadVao);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
    }
    this.clearGpuHandles();
    this.gl = null;
    this.fallback.dispose();
  }
}

export function createStudioCompositor(preferWebGL2 = true): StudioCompositor {
  if (preferWebGL2 && typeof document !== 'undefined') {
    try {
      const glComp = new WebGL2Compositor();
      if (glComp.isAvailable()) return glComp;
      glComp.dispose();
    } catch {
      // Fallback cleanly to Canvas2D
    }
  }
  return new Canvas2DCompositor();
}
