import { solveHomography, type Point2D } from '@/lib/engines/homography';
import { PIXEL_GRID_ZOOM_THRESHOLD, selectMipLevel, type MipLevel } from '../camera';
import type { AssetStore, TileStore } from '../tileStore';
import { getDistortedDocQuad, hasActiveDistort } from '../transform/freeTransform';
import { buildWarpMeshGeometry, WebGL2WarpMeshRenderer } from '../transform/meshWarp';
import {
  flattenLayerIdsBottomToTop,
  isBlendIfActive,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
} from '../types';
import {
  ADJUSTMENT_PRO_FRAG_SRC,
  bindAdjustmentProUniforms,
  buildAdjustmentLut1D,
  packCubeLutToRgba2D,
  resolveCubeLutForAdjustment,
} from './adjustmentShaders';
import {
  BLEND_27_FRAG_SRC,
  blendIfChannelToInt,
  blendModeToShaderInt,
  QUAD_VERT_SRC,
} from './blendShaders';
import {
  Canvas2DCompositor,
  drawLayerBodyToCanvas2D,
  evaluateLayerMaskAlpha,
  groupHasAdjustmentDescendant,
} from './canvas2dCompositor';
import {
  bindSmartFilterUniforms,
  getSmartFilterPrepassRadiusPx,
  hasActiveSmartFilters,
  SMART_FILTER_FRAG_SRC,
  smartFilterNeedsBlurPrepass,
} from './filterShaders';
import type { RenderOptions, StudioCompositor } from './interface';
import { drawSeamlessTilePreview } from '../brush/brushEngine';
import {
  APPLY_MASK_FRAG_SRC,
  hasActiveLayerStyles,
  INNER_OVERLAY_FX_FRAG_SRC,
  parseHexRgb01,
  patternIdToInt,
  SEPARABLE_BLUR_FRAG_SRC,
  SHADOW_GLOW_FX_FRAG_SRC,
  STROKE_FX_FRAG_SRC,
} from './layerStyleShaders';
import {
  bindColorIntelPostUniforms,
  COLOR_INTEL_POST_FRAG_SRC,
  hasActiveColorReplacements,
} from '../superpowers/colorIntel';

// GPU Projective 4-corner Perspective Warp shader (60fps on 4K images)
const WARP_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_srcTex;
uniform mat3 u_invH;
out vec4 outColor;

void main() {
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

interface FboPair {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
}

interface CachedLayerTex {
  tex: WebGLTexture;
  signature: string;
}

/**
 * WebGL2 Ping-Pong FBO Compositor with Phase 2 full parity:
 * - All 27 Photoshop blend modes + Blend If split-feather
 * - Nested Layer Groups (Pass Through & Isolated) via pooled FBO stack
 * - Clipping Masks (base layer alpha modulation)
 * - Live GPU Mask Feather (separable 2-pass blur) + Density + Invert + Unlinked Offset
 * - All 9 Live GPU Layer Styles (`fx`) with true Fill vs Opacity separation
 * - Automatic `webglcontextlost` / `webglcontextrestored` recovery & Canvas2D fallback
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
  private blurProg: WebGLProgram | null = null;
  private applyMaskProg: WebGLProgram | null = null;
  private strokeFxProg: WebGLProgram | null = null;
  private shadowGlowProg: WebGLProgram | null = null;
  private innerOverlayProg: WebGLProgram | null = null;
  private meshRenderer: WebGL2WarpMeshRenderer | null = null;
  private smartFilterProg: WebGLProgram | null = null;
  private colorIntelProg: WebGLProgram | null = null;

  private fboWidth = 0;
  private fboHeight = 0;
  private allFbos: FboPair[] = [];
  private freeFbos: FboPair[] = [];

  private warpFbo: FboPair | null = null;
  private bodyFbo: FboPair | null = null;
  private blurFboA: FboPair | null = null;
  private blurFboB: FboPair | null = null;
  private fxPingA: FboPair | null = null;
  private fxPingB: FboPair | null = null;
  private fxTempFbo: FboPair | null = null;
  private sfPingA: FboPair | null = null;
  private sfPingB: FboPair | null = null;
  private lut1dTex: WebGLTexture | null = null;
  private lut3dTex: WebGLTexture | null = null;
  private lut3dSig = '';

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
    return Boolean(
      this.gl &&
        !this.contextLost &&
        this.blendProg &&
        this.adjProg &&
        this.warpProg &&
        this.blurProg &&
        this.applyMaskProg &&
        this.strokeFxProg &&
        this.shadowGlowProg &&
        this.innerOverlayProg &&
        this.smartFilterProg &&
        this.colorIntelProg
    );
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

    this.blendProg = this.compileProgram(gl, QUAD_VERT_SRC, BLEND_27_FRAG_SRC);
    this.adjProg = this.compileProgram(gl, QUAD_VERT_SRC, ADJUSTMENT_PRO_FRAG_SRC);
    this.warpProg = this.compileProgram(gl, QUAD_VERT_SRC, WARP_FRAG_SRC);
    this.blurProg = this.compileProgram(gl, QUAD_VERT_SRC, SEPARABLE_BLUR_FRAG_SRC);
    this.applyMaskProg = this.compileProgram(gl, QUAD_VERT_SRC, APPLY_MASK_FRAG_SRC);
    this.strokeFxProg = this.compileProgram(gl, QUAD_VERT_SRC, STROKE_FX_FRAG_SRC);
    this.shadowGlowProg = this.compileProgram(gl, QUAD_VERT_SRC, SHADOW_GLOW_FX_FRAG_SRC);
    this.innerOverlayProg = this.compileProgram(gl, QUAD_VERT_SRC, INNER_OVERLAY_FX_FRAG_SRC);
    this.smartFilterProg = this.compileProgram(gl, QUAD_VERT_SRC, SMART_FILTER_FRAG_SRC);
    this.colorIntelProg = this.compileProgram(gl, QUAD_VERT_SRC, COLOR_INTEL_POST_FRAG_SRC);

    if (!this.isAvailable()) {
      this.gl = null;
      return;
    }

    // Create reusable 1D & 3D LUT textures for Phase 3 GPU adjustments
    const lut1d = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, lut1d);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.lut1dTex = lut1d;

    const lut3d = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, lut3d);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.lut3dTex = lut3d;
    this.lut3dSig = '';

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
    this.meshRenderer = new WebGL2WarpMeshRenderer(gl);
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

  private deleteFbo(gl: WebGL2RenderingContext, pair: FboPair | null): void {
    if (!pair) return;
    gl.deleteFramebuffer(pair.fbo);
    gl.deleteTexture(pair.tex);
  }

  private ensureFboSize(gl: WebGL2RenderingContext, w: number, h: number): void {
    const cw = Math.max(1, Math.min(this.maxTextureSize, w));
    const ch = Math.max(1, Math.min(this.maxTextureSize, h));
    if (this.glCanvas.width !== cw || this.glCanvas.height !== ch) {
      this.glCanvas.width = cw;
      this.glCanvas.height = ch;
    }
    if (this.fboWidth === cw && this.fboHeight === ch && this.bodyFbo) return;

    for (const pair of this.allFbos) this.deleteFbo(gl, pair);
    this.allFbos = [];
    this.freeFbos = [];
    this.deleteFbo(gl, this.warpFbo);
    this.deleteFbo(gl, this.bodyFbo);
    this.deleteFbo(gl, this.blurFboA);
    this.deleteFbo(gl, this.blurFboB);
    this.deleteFbo(gl, this.fxPingA);
    this.deleteFbo(gl, this.fxPingB);
    this.deleteFbo(gl, this.fxTempFbo);
    this.deleteFbo(gl, this.sfPingA);
    this.deleteFbo(gl, this.sfPingB);

    this.warpFbo = this.createFbo(gl, cw, ch);
    this.bodyFbo = this.createFbo(gl, cw, ch);
    this.blurFboA = this.createFbo(gl, cw, ch);
    this.blurFboB = this.createFbo(gl, cw, ch);
    this.fxPingA = this.createFbo(gl, cw, ch);
    this.fxPingB = this.createFbo(gl, cw, ch);
    this.fxTempFbo = this.createFbo(gl, cw, ch);
    this.sfPingA = this.createFbo(gl, cw, ch);
    this.sfPingB = this.createFbo(gl, cw, ch);
    this.fboWidth = cw;
    this.fboHeight = ch;
  }

  private acquireFbo(gl: WebGL2RenderingContext): FboPair {
    const popped = this.freeFbos.pop();
    if (popped) return popped;
    const created = this.createFbo(gl, this.fboWidth, this.fboHeight);
    this.allFbos.push(created);
    return created;
  }

  private releaseFbo(pair: FboPair): void {
    this.freeFbos.push(pair);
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
    doc: StudioDocument,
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
    const attachedPathLayer =
      layer.kind === 'text' && layer.text?.pathLayerId ? doc.layersById[layer.text.pathLayerId] : undefined;
    return JSON.stringify({
      w: workW,
      h: workH,
      m: mipLevel,
      k: layer.kind,
      t: layer.transform,
      v: layer.vector,
      tx: layer.text,
      tp: attachedPathLayer ? { tr: attachedPathLayer.transform, v: attachedPathLayer.vector } : undefined,
      f: layer.fill,
      vp: layer.mask?.enabled ? layer.mask.vectorPreset : 'none',
      vpath: layer.mask?.enabled ? layer.mask.vectorPath?.svgPath : undefined,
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

  private runSeparableBlur(
    gl: WebGL2RenderingContext,
    srcTex: WebGLTexture,
    radiusPx: number,
    alphaOnly: boolean,
    invertAlpha: boolean,
    dstFbo: FboPair
  ): WebGLTexture {
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    const midFbo = this.blurFboA!;

    // Horizontal pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, midFbo.fbo);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(this.blurProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(gl.getUniformLocation(this.blurProg!, 'u_tex'), 0);
    gl.uniform2f(gl.getUniformLocation(this.blurProg!, 'u_dir'), 1 / cw, 0);
    gl.uniform1f(gl.getUniformLocation(this.blurProg!, 'u_radius'), radiusPx);
    gl.uniform1i(gl.getUniformLocation(this.blurProg!, 'u_invertAlpha'), invertAlpha ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(this.blurProg!, 'u_alphaOnly'), alphaOnly ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Vertical pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
    gl.viewport(0, 0, cw, ch);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, midFbo.tex);
    gl.uniform1i(gl.getUniformLocation(this.blurProg!, 'u_tex'), 0);
    gl.uniform2f(gl.getUniformLocation(this.blurProg!, 'u_dir'), 0, 1 / ch);
    gl.uniform1f(gl.getUniformLocation(this.blurProg!, 'u_radius'), radiusPx);
    gl.uniform1i(gl.getUniformLocation(this.blurProg!, 'u_invertAlpha'), 0);
    gl.uniform1i(gl.getUniformLocation(this.blurProg!, 'u_alphaOnly'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    return dstFbo.tex;
  }

  private runBlendPass(
    gl: WebGL2RenderingContext,
    dstTex: WebGLTexture,
    srcTex: WebGLTexture,
    targetFbo: WebGLFramebuffer | null,
    opts: {
      opacity: number;
      blendMode: BlendMode27;
      maskTex?: WebGLTexture | null;
      maskDensity?: number;
      maskInverted?: boolean;
      maskUvOffsetX?: number;
      maskUvOffsetY?: number;
      clipTex?: WebGLTexture | null;
      blendIf?: StudioLayerNode['blendIf'];
    }
  ): void {
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(this.blendProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dstTex);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_dstTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_srcTex'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, opts.maskTex ?? srcTex);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_maskTex'), 2);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_hasMask'), opts.maskTex ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.blendProg!, 'u_maskDensity'), opts.maskDensity ?? 1);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_maskInverted'), opts.maskInverted ? 1 : 0);
    gl.uniform2f(
      gl.getUniformLocation(this.blendProg!, 'u_maskUvOffset'),
      opts.maskUvOffsetX ?? 0,
      opts.maskUvOffsetY ?? 0
    );

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, opts.clipTex ?? srcTex);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_clipTex'), 3);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_hasClip'), opts.clipTex ? 1 : 0);

    gl.uniform1f(gl.getUniformLocation(this.blendProg!, 'u_opacity'), opts.opacity);
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_blendMode'), blendModeToShaderInt(opts.blendMode));
    gl.uniform2f(gl.getUniformLocation(this.blendProg!, 'u_resolution'), cw, ch);

    const activeBI = isBlendIfActive(opts.blendIf) ? opts.blendIf! : null;
    gl.uniform1i(gl.getUniformLocation(this.blendProg!, 'u_hasBlendIf'), activeBI ? 1 : 0);
    if (activeBI) {
      gl.uniform1i(
        gl.getUniformLocation(this.blendProg!, 'u_blendIfChannel'),
        blendIfChannelToInt(activeBI.channel)
      );
      gl.uniform4f(
        gl.getUniformLocation(this.blendProg!, 'u_blendIfThis'),
        activeBI.thisLayer.blackMin / 255,
        activeBI.thisLayer.blackMax / 255,
        activeBI.thisLayer.whiteMin / 255,
        activeBI.thisLayer.whiteMax / 255
      );
      gl.uniform4f(
        gl.getUniformLocation(this.blendProg!, 'u_blendIfUnder'),
        activeBI.underlying.blackMin / 255,
        activeBI.underlying.blackMax / 255,
        activeBI.underlying.whiteMin / 255,
        activeBI.underlying.whiteMax / 255
      );
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private copyTexToFbo(gl: WebGL2RenderingContext, srcTex: WebGLTexture, dstFbo: FboPair, alphaScale = 1): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
    gl.viewport(0, 0, this.fboWidth, this.fboHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.applyMaskProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_bodyTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_maskTex'), 1);
    gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_hasMask'), 0);
    gl.uniform1f(gl.getUniformLocation(this.applyMaskProg!, 'u_maskDensity'), 1);
    gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_maskInverted'), 0);
    gl.uniform2f(gl.getUniformLocation(this.applyMaskProg!, 'u_maskUvOffset'), 0, 0);
    gl.uniform1f(gl.getUniformLocation(this.applyMaskProg!, 'u_alphaScale'), alphaScale);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private getMaskTexWithFeather(
    gl: WebGL2RenderingContext,
    layer: StudioLayerNode,
    doc: StudioDocument,
    tileStore: TileStore,
    mipLevel: MipLevel,
    scale: number
  ): { tex: WebGLTexture | null; uvOffX: number; uvOffY: number } {
    const rawMask = this.buildMaskTexture(gl, layer, doc, tileStore, this.fboWidth, this.fboHeight, mipLevel);
    if (!rawMask || !layer.mask) {
      return { tex: null, uvOffX: 0, uvOffY: 0 };
    }
    const uvOffX = (layer.mask.offsetX ?? 0) / Math.max(1, doc.width);
    // WebGL UV.y grows upward while doc Y grows downward
    const uvOffY = -(layer.mask.offsetY ?? 0) / Math.max(1, doc.height);
    if (layer.mask.featherPx > 0.2) {
      const feathered = this.runSeparableBlur(
        gl,
        rawMask,
        Math.max(1, layer.mask.featherPx * scale),
        false,
        false,
        this.blurFboB!
      );
      return { tex: feathered, uvOffX, uvOffY };
    }
    return { tex: rawMask, uvOffX, uvOffY };
  }

  /**
   * Renders all 9 live non-destructive Layer Styles (`fx`) on the GPU using
   * `maskedBodyTex` as the shape alpha source and `fillOpacity01` for the body only!
   */
  private renderLayerStylesOnGpu(
    gl: WebGL2RenderingContext,
    maskedBodyTex: WebGLTexture,
    layer: StudioLayerNode,
    fillOpacity01: number,
    scale: number
  ): WebGLTexture {
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    const styles = layer.styles;
    const pingA = this.fxPingA!;
    const pingB = this.fxPingB!;
    const temp = this.fxTempFbo!;

    let readIdx = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pingA.fbo);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const blendTempIntoFx = (mode: BlendMode27, op = 1) => {
      const srcFbo = readIdx === 0 ? pingA : pingB;
      const dstFbo = readIdx === 0 ? pingB : pingA;
      this.runBlendPass(gl, srcFbo.tex, temp.tex, dstFbo.fbo, {
        opacity: op,
        blendMode: mode,
      });
      readIdx = 1 - readIdx;
    };

    // 1. Drop Shadow (behind body)
    if (styles.dropShadow?.enabled && styles.dropShadow.opacity > 0) {
      const ds = styles.dropShadow;
      const blurredTex = this.runSeparableBlur(gl, maskedBodyTex, ds.blur * scale, true, false, this.blurFboB!);
      const rad = (ds.angle * Math.PI) / 180;
      const uvDx = (Math.cos(rad) * ds.distance * scale) / cw;
      const uvDy = -(Math.sin(rad) * ds.distance * scale) / ch;
      const [r, g, b] = parseHexRgb01(ds.color);

      gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.shadowGlowProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurredTex);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_blurTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_bodyTex'), 1);
      gl.uniform2f(gl.getUniformLocation(this.shadowGlowProg!, 'u_uvOffset'), uvDx, uvDy);
      gl.uniform3f(gl.getUniformLocation(this.shadowGlowProg!, 'u_color'), r, g, b);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_opacity'), ds.opacity / 100);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_spread'), ds.spread / 100);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_clipToBody'), 0);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_invertSample'), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      blendTempIntoFx('normal', 1);
    }

    // 2. Outer Glow (behind body)
    if (styles.outerGlow?.enabled && styles.outerGlow.opacity > 0) {
      const og = styles.outerGlow;
      const blurredTex = this.runSeparableBlur(gl, maskedBodyTex, Math.max(1, og.blur * scale), true, false, this.blurFboB!);
      const [r, g, b] = parseHexRgb01(og.color);

      gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.shadowGlowProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurredTex);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_blurTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_bodyTex'), 1);
      gl.uniform2f(gl.getUniformLocation(this.shadowGlowProg!, 'u_uvOffset'), 0, 0);
      gl.uniform3f(gl.getUniformLocation(this.shadowGlowProg!, 'u_color'), r, g, b);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_opacity'), og.opacity / 100);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_spread'), og.spread / 100);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_clipToBody'), 0);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_invertSample'), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      blendTempIntoFx(og.blendMode, 1);
    }

    // 3. Outside / Center Stroke
    const stroke = styles.stroke?.enabled && styles.stroke.opacity > 0 && styles.stroke.size > 0 ? styles.stroke : null;
    if (stroke && (stroke.position === 'outside' || stroke.position === 'center')) {
      const [r, g, b] = parseHexRgb01(stroke.color);
      gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.strokeFxProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.strokeFxProg!, 'u_bodyTex'), 0);
      gl.uniform2f(gl.getUniformLocation(this.strokeFxProg!, 'u_texelSize'), 1 / cw, 1 / ch);
      gl.uniform1f(gl.getUniformLocation(this.strokeFxProg!, 'u_size'), Math.max(0.75, stroke.size * scale));
      gl.uniform1i(gl.getUniformLocation(this.strokeFxProg!, 'u_position'), stroke.position === 'outside' ? 0 : 1);
      gl.uniform3f(gl.getUniformLocation(this.strokeFxProg!, 'u_color'), r, g, b);
      gl.uniform1f(gl.getUniformLocation(this.strokeFxProg!, 'u_opacity'), stroke.opacity / 100);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      blendTempIntoFx(stroke.blendMode, 1);
    }

    // 4. Layer Body at Fill Opacity (Fill=0% keeps body invisible while fx stay visible!)
    if (fillOpacity01 > 0.0001) {
      const srcFbo = readIdx === 0 ? pingA : pingB;
      const dstFbo = readIdx === 0 ? pingB : pingA;
      this.runBlendPass(gl, srcFbo.tex, maskedBodyTex, dstFbo.fbo, {
        opacity: fillOpacity01,
        blendMode: 'normal',
      });
      readIdx = 1 - readIdx;
    }

    // Helper for inner overlays & bevel
    const runInnerOverlayPass = (setup: (prog: WebGLProgram) => void) => {
      const srcFbo = readIdx === 0 ? pingA : pingB;
      const dstFbo = readIdx === 0 ? pingB : pingA;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.innerOverlayProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
      gl.uniform1i(gl.getUniformLocation(this.innerOverlayProg!, 'u_dstTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.innerOverlayProg!, 'u_bodyTex'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.blurFboB!.tex);
      gl.uniform1i(gl.getUniformLocation(this.innerOverlayProg!, 'u_heightTex'), 2);
      gl.uniform2f(gl.getUniformLocation(this.innerOverlayProg!, 'u_resolution'), cw, ch);
      gl.uniform2f(gl.getUniformLocation(this.innerOverlayProg!, 'u_texelSize'), 1 / cw, 1 / ch);
      setup(this.innerOverlayProg!);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      readIdx = 1 - readIdx;
    };

    // 5. Color Overlay
    if (styles.colorOverlay?.enabled && styles.colorOverlay.opacity > 0) {
      const co = styles.colorOverlay;
      const [r, g, b] = parseHexRgb01(co.color);
      runInnerOverlayPass((prog) => {
        gl.uniform1i(gl.getUniformLocation(prog, 'u_fxType'), 0);
        gl.uniform1i(gl.getUniformLocation(prog, 'u_blendMode'), blendModeToShaderInt(co.blendMode));
        gl.uniform1f(gl.getUniformLocation(prog, 'u_opacity'), co.opacity / 100);
        gl.uniform3f(gl.getUniformLocation(prog, 'u_colorA'), r, g, b);
      });
    }

    // 6. Gradient Overlay
    if (styles.gradientOverlay?.enabled && styles.gradientOverlay.opacity > 0) {
      const go = styles.gradientOverlay;
      const stops = [...(go.stops || [])].sort((a, b) => a.offset - b.offset);
      const [rA, gA, bA] = parseHexRgb01(stops[0]?.color ?? '#FF85B3');
      const [rB, gB, bB] = parseHexRgb01(stops[stops.length - 1]?.color ?? '#FFD23F');
      const rad = ((go.angle ?? 135) * Math.PI) / 180;
      runInnerOverlayPass((prog) => {
        gl.uniform1i(gl.getUniformLocation(prog, 'u_fxType'), 1);
        gl.uniform1i(gl.getUniformLocation(prog, 'u_blendMode'), blendModeToShaderInt(go.blendMode));
        gl.uniform1f(gl.getUniformLocation(prog, 'u_opacity'), go.opacity / 100);
        gl.uniform3f(gl.getUniformLocation(prog, 'u_colorA'), rA, gA, bA);
        gl.uniform3f(gl.getUniformLocation(prog, 'u_colorB'), rB, gB, bB);
        gl.uniform2f(gl.getUniformLocation(prog, 'u_dir'), Math.cos(rad), Math.sin(rad));
        gl.uniform1i(gl.getUniformLocation(prog, 'u_radial'), go.type === 'radial' ? 1 : 0);
      });
    }

    // 7. Pattern Overlay
    if (styles.patternOverlay?.enabled && styles.patternOverlay.opacity > 0) {
      const po = styles.patternOverlay;
      runInnerOverlayPass((prog) => {
        gl.uniform1i(gl.getUniformLocation(prog, 'u_fxType'), 2);
        gl.uniform1i(gl.getUniformLocation(prog, 'u_blendMode'), blendModeToShaderInt(po.blendMode));
        gl.uniform1f(gl.getUniformLocation(prog, 'u_opacity'), po.opacity / 100);
        gl.uniform1i(gl.getUniformLocation(prog, 'u_patternId'), patternIdToInt(po.patternId));
        gl.uniform1f(gl.getUniformLocation(prog, 'u_patternScale'), (po.scale / 100) * Math.max(0.25, scale));
      });
    }

    // 8. Inner Shadow
    if (styles.innerShadow?.enabled && styles.innerShadow.opacity > 0) {
      const is = styles.innerShadow;
      const blurredInv = this.runSeparableBlur(gl, maskedBodyTex, Math.max(1, is.blur * scale), true, true, this.blurFboB!);
      const rad = (is.angle * Math.PI) / 180;
      const uvDx = (Math.cos(rad) * is.distance * scale) / cw;
      const uvDy = -(Math.sin(rad) * is.distance * scale) / ch;
      const [r, g, b] = parseHexRgb01(is.color);

      gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.shadowGlowProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurredInv);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_blurTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_bodyTex'), 1);
      gl.uniform2f(gl.getUniformLocation(this.shadowGlowProg!, 'u_uvOffset'), uvDx, uvDy);
      gl.uniform3f(gl.getUniformLocation(this.shadowGlowProg!, 'u_color'), r, g, b);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_opacity'), is.opacity / 100);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_spread'), is.choke / 100);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_clipToBody'), 1);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_invertSample'), 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      blendTempIntoFx(is.blendMode, 1);
    }

    // 9. Inner Glow
    if (styles.innerGlow?.enabled && styles.innerGlow.opacity > 0) {
      const ig = styles.innerGlow;
      const isEdge = ig.source !== 'center';
      const blurred = this.runSeparableBlur(
        gl,
        maskedBodyTex,
        Math.max(1, ig.blur * scale),
        true,
        isEdge,
        this.blurFboB!
      );
      const [r, g, b] = parseHexRgb01(ig.color);

      gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.shadowGlowProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurred);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_blurTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_bodyTex'), 1);
      gl.uniform2f(gl.getUniformLocation(this.shadowGlowProg!, 'u_uvOffset'), 0, 0);
      gl.uniform3f(gl.getUniformLocation(this.shadowGlowProg!, 'u_color'), r, g, b);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_opacity'), ig.opacity / 100);
      gl.uniform1f(gl.getUniformLocation(this.shadowGlowProg!, 'u_spread'), ig.choke / 100);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_clipToBody'), 1);
      gl.uniform1i(gl.getUniformLocation(this.shadowGlowProg!, 'u_invertSample'), isEdge ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      blendTempIntoFx(ig.blendMode, 1);
    }

    // 10. Bevel & Emboss
    if (styles.bevelEmboss?.enabled && (styles.bevelEmboss.highlightOpacity > 0 || styles.bevelEmboss.shadowOpacity > 0)) {
      const bv = styles.bevelEmboss;
      this.runSeparableBlur(gl, maskedBodyTex, Math.max(1, bv.size * scale), true, false, this.blurFboB!);
      const rad = (bv.angle * Math.PI) / 180;
      const styleInt = bv.style === 'outer' ? 1 : bv.style === 'emboss' ? 2 : 0;
      runInnerOverlayPass((prog) => {
        gl.uniform1i(gl.getUniformLocation(prog, 'u_fxType'), 3);
        gl.uniform2f(gl.getUniformLocation(prog, 'u_dir'), Math.cos(rad), Math.sin(rad));
        gl.uniform1i(gl.getUniformLocation(prog, 'u_bevelStyle'), styleInt);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_bevelDepth'), bv.depth / 100);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_bevelHiOp'), bv.highlightOpacity / 100);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_bevelShOp'), bv.shadowOpacity / 100);
      });
    }

    // 11. Inside Stroke
    if (stroke && stroke.position === 'inside') {
      const [r, g, b] = parseHexRgb01(stroke.color);
      gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.strokeFxProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, maskedBodyTex);
      gl.uniform1i(gl.getUniformLocation(this.strokeFxProg!, 'u_bodyTex'), 0);
      gl.uniform2f(gl.getUniformLocation(this.strokeFxProg!, 'u_texelSize'), 1 / cw, 1 / ch);
      gl.uniform1f(gl.getUniformLocation(this.strokeFxProg!, 'u_size'), Math.max(0.75, stroke.size * scale));
      gl.uniform1i(gl.getUniformLocation(this.strokeFxProg!, 'u_position'), 2);
      gl.uniform3f(gl.getUniformLocation(this.strokeFxProg!, 'u_color'), r, g, b);
      gl.uniform1f(gl.getUniformLocation(this.strokeFxProg!, 'u_opacity'), stroke.opacity / 100);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      blendTempIntoFx(stroke.blendMode, 1);
    }

    return (readIdx === 0 ? pingA : pingB).tex;
  }

  /**
   * Executes a layer's non-destructive Smart Filter stack on the GPU via ping-pong FBOs.
   */
  private renderSmartFiltersOnGpu(
    gl: WebGL2RenderingContext,
    srcTex: WebGLTexture,
    layer: StudioLayerNode,
    scale: number
  ): WebGLTexture {
    if (!hasActiveSmartFilters(layer.smartFilters) || !this.smartFilterProg || !this.sfPingA || !this.sfPingB) {
      return srcTex;
    }
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    let curTex = srcTex;
    let writeIdx = 0;

    for (const sf of layer.smartFilters) {
      if (!sf.enabled || sf.opacity <= 0) continue;

      let blurTex = curTex;
      if (smartFilterNeedsBlurPrepass(sf.kind)) {
        const radiusPx = getSmartFilterPrepassRadiusPx(sf, scale);
        blurTex = this.runSeparableBlur(gl, curTex, radiusPx, false, false, this.blurFboB!);
      }

      const dstFbo = writeIdx === 0 ? this.sfPingA : this.sfPingB;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.smartFilterProg);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      gl.uniform1i(gl.getUniformLocation(this.smartFilterProg, 'u_srcTex'), 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, blurTex);
      gl.uniform1i(gl.getUniformLocation(this.smartFilterProg, 'u_blurTex'), 1);

      bindSmartFilterUniforms(gl, this.smartFilterProg, sf, cw, ch, scale);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      curTex = dstFbo.tex;
      writeIdx = 1 - writeIdx;
    }

    return curTex;
  }

  private renderSingleLayerBodyTexture(
    gl: WebGL2RenderingContext,
    layer: StudioLayerNode,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore,
    mipLevel: MipLevel,
    scale: number
  ): WebGLTexture | null {
    const cw = this.fboWidth;
    const ch = this.fboHeight;

    if (
      layer.kind === 'image' &&
      layer.imageAssetId &&
      this.warpFbo &&
      (layer.transform.warpMode !== 'none' || hasActiveDistort(layer.transform))
    ) {
      const srcCanvas = assetStore.getCanvasAtMip(layer.imageAssetId, mipLevel);
      const assetEntry = assetStore.get(layer.imageAssetId);
      if (srcCanvas && assetEntry) {
        const assetSig = `${layer.imageAssetId}:${assetEntry.version}:${mipLevel}`;
        const assetTex = this.uploadCanvasTexture(gl, this.assetTexCache, layer.imageAssetId, assetSig, srcCanvas);

        // 60fps GPU Bicubic Coons-Bezier Mesh Warp (3x3 / 4x4)
        if (
          (layer.transform.warpMode === 'mesh-3x3' || layer.transform.warpMode === 'mesh-4x4') &&
          this.meshRenderer?.isReady()
        ) {
          const geom = buildWarpMeshGeometry(layer.transform, mipLevel < 1 ? 8 : 14);
          if (geom) {
            this.meshRenderer.drawMeshToFbo(assetTex, geom, this.warpFbo.fbo, cw, ch);
            gl.bindVertexArray(this.quadVao);
            return this.warpFbo.tex;
          }
        }

        // 60fps GPU Projective Homography (4-Corner Perspective OR Free Transform Distort)
        const dstQuad: [Point2D, Point2D, Point2D, Point2D] | null =
          layer.transform.warpMode === 'perspective' && layer.transform.warpPoints?.length === 4
            ? (layer.transform.warpPoints as [Point2D, Point2D, Point2D, Point2D])
            : hasActiveDistort(layer.transform)
              ? (getDistortedDocQuad(layer.transform, assetEntry.width, assetEntry.height).map((p) => ({
                  x: p.x / Math.max(1, doc.width),
                  y: p.y / Math.max(1, doc.height),
                })) as [Point2D, Point2D, Point2D, Point2D])
              : null;

        if (dstQuad) {
          const unitQuad: [Point2D, Point2D, Point2D, Point2D] = [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ];
          const invH = solveHomography(dstQuad, unitQuad);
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
          return this.warpFbo.tex;
        }
      }
    }

    const sig = this.buildLayerSignature(layer, doc, tileStore, assetStore, cw, ch, mipLevel);
    const cached = this.layerTexCache.get(layer.id);
    if (cached && cached.signature === sig) {
      return cached.tex;
    }

    if (this.scratchLayerCanvas.width !== cw || this.scratchLayerCanvas.height !== ch) {
      this.scratchLayerCanvas.width = cw;
      this.scratchLayerCanvas.height = ch;
    }
    const sctx = this.scratchLayerCanvas.getContext('2d')!;
    sctx.clearRect(0, 0, cw, ch);
    drawLayerBodyToCanvas2D(sctx, layer, doc.width, doc.height, tileStore, assetStore, mipLevel, scale, false, doc);
    return this.uploadCanvasTexture(gl, this.layerTexCache, layer.id, sig, this.scratchLayerCanvas);
  }

  private compositeSiblingListOnGpu(
    gl: WebGL2RenderingContext,
    ids: string[],
    pair: [FboPair, FboPair],
    initialReadIdx: number,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore,
    mipLevel: MipLevel,
    scale: number
  ): number {
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    let readIdx = initialReadIdx;

    const clipBaseFbo = this.acquireFbo(gl);
    let hasClipBase = false;
    let clipBaseVisible = false;
    let clipBaseHasTex = false;

    try {
      for (let idx = 0; idx < ids.length; idx++) {
        const id = ids[idx];
        const layer = doc.layersById[id];
        if (!layer) continue;

        if (!layer.clippingMask) {
          hasClipBase = true;
          if (!layer.visible) {
            clipBaseVisible = false;
            clipBaseHasTex = false;
            continue;
          }
        } else {
          if (!layer.visible) continue;
          if (hasClipBase && !clipBaseVisible) continue;
        }

        const activeClipTex = layer.clippingMask && hasClipBase && clipBaseHasTex ? clipBaseFbo.tex : null;
        const opacity01 = Math.max(0, Math.min(1, layer.opacity / 100));
        const fill01 = Math.max(0, Math.min(1, layer.fillOpacity / 100));
        const hasFx = hasActiveLayerStyles(layer.styles);

        if (opacity01 <= 0) {
          if (!layer.clippingMask) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, clipBaseFbo.fbo);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            clipBaseVisible = true;
            clipBaseHasTex = true;
          }
          continue;
        }

        const nextLayer = idx + 1 < ids.length ? doc.layersById[ids[idx + 1]] : null;
        const nextClipsToUs = Boolean(!layer.clippingMask && nextLayer?.clippingMask);

        // --- GROUP NODE ---
        if (layer.kind === 'group') {
          const children = doc.childOrderByGroup[layer.id] ?? [];
          const maskInfo = this.getMaskTexWithFeather(gl, layer, doc, tileStore, mipLevel, scale);
          const isPassThrough = layer.blendMode === 'pass-through';
          const needsIsolation =
            !isPassThrough ||
            opacity01 < 1 ||
            fill01 < 1 ||
            Boolean(maskInfo.tex) ||
            hasFx ||
            isBlendIfActive(layer.blendIf) ||
            Boolean(activeClipTex);

          if (!needsIsolation) {
            readIdx = this.compositeSiblingListOnGpu(
              gl,
              children,
              pair,
              readIdx,
              doc,
              tileStore,
              assetStore,
              mipLevel,
              scale
            );
            if (!layer.clippingMask) {
              clipBaseVisible = true;
              clipBaseHasTex = false;
            }
            continue;
          }

          const gA = this.acquireFbo(gl);
          const gB = this.acquireFbo(gl);
          try {
            if (isPassThrough && groupHasAdjustmentDescendant(doc, layer.id)) {
              // Copy current backdrop into gA, composite children onto gA/gB, blend back
              this.copyTexToFbo(gl, pair[readIdx].tex, gA, 1);
              const gRead = this.compositeSiblingListOnGpu(
                gl,
                children,
                [gA, gB],
                0,
                doc,
                tileStore,
                assetStore,
                mipLevel,
                scale
              );
              const srcFbo = pair[readIdx];
              const dstFbo = pair[1 - readIdx];
              this.runBlendPass(gl, srcFbo.tex, (gRead === 0 ? gA : gB).tex, dstFbo.fbo, {
                opacity: opacity01,
                blendMode: 'normal',
                maskTex: maskInfo.tex,
                maskDensity: layer.mask ? layer.mask.density / 100 : 1,
                maskInverted: layer.mask?.inverted,
                maskUvOffsetX: maskInfo.uvOffX,
                maskUvOffsetY: maskInfo.uvOffY,
                clipTex: activeClipTex,
                blendIf: layer.blendIf,
              });
              readIdx = 1 - readIdx;
              if (nextClipsToUs) {
                this.copyTexToFbo(gl, (gRead === 0 ? gA : gB).tex, clipBaseFbo, opacity01);
                clipBaseVisible = true;
                clipBaseHasTex = true;
              } else if (!layer.clippingMask) {
                clipBaseVisible = true;
                clipBaseHasTex = false;
              }
            } else {
              // Isolated Group (Normal or any blend mode)
              gl.bindFramebuffer(gl.FRAMEBUFFER, gA.fbo);
              gl.viewport(0, 0, cw, ch);
              gl.clearColor(0, 0, 0, 0);
              gl.clear(gl.COLOR_BUFFER_BIT);
              const gRead = this.compositeSiblingListOnGpu(
                gl,
                children,
                [gA, gB],
                0,
                doc,
                tileStore,
                assetStore,
                mipLevel,
                scale
              );
              let groupTex = (gRead === 0 ? gA : gB).tex;
              if (hasActiveSmartFilters(layer.smartFilters)) {
                groupTex = this.renderSmartFiltersOnGpu(gl, groupTex, layer, scale);
              }

              // Apply mask into bodyFbo if needed for fx or clipping
              if (maskInfo.tex && (hasFx || nextClipsToUs)) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, this.bodyFbo!.fbo);
                gl.viewport(0, 0, cw, ch);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
                gl.useProgram(this.applyMaskProg);
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, groupTex);
                gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_bodyTex'), 0);
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D, maskInfo.tex);
                gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_maskTex'), 1);
                gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_hasMask'), 1);
                gl.uniform1f(gl.getUniformLocation(this.applyMaskProg!, 'u_maskDensity'), layer.mask ? layer.mask.density / 100 : 1);
                gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_maskInverted'), layer.mask?.inverted ? 1 : 0);
                gl.uniform2f(gl.getUniformLocation(this.applyMaskProg!, 'u_maskUvOffset'), maskInfo.uvOffX, maskInfo.uvOffY);
                gl.uniform1f(gl.getUniformLocation(this.applyMaskProg!, 'u_alphaScale'), 1);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                groupTex = this.bodyFbo!.tex;
              }

              if (nextClipsToUs) {
                this.copyTexToFbo(gl, groupTex, clipBaseFbo, opacity01);
                clipBaseVisible = true;
                clipBaseHasTex = true;
              } else if (!layer.clippingMask) {
                clipBaseVisible = true;
                clipBaseHasTex = false;
              }

              const finalTex = hasFx
                ? this.renderLayerStylesOnGpu(gl, groupTex, layer, fill01, scale)
                : groupTex;
              const srcFbo = pair[readIdx];
              const dstFbo = pair[1 - readIdx];
              this.runBlendPass(gl, srcFbo.tex, finalTex, dstFbo.fbo, {
                opacity: hasFx ? opacity01 : opacity01 * fill01,
                blendMode: isPassThrough ? 'normal' : layer.blendMode,
                maskTex: hasFx || nextClipsToUs ? null : maskInfo.tex,
                maskDensity: layer.mask ? layer.mask.density / 100 : 1,
                maskInverted: layer.mask?.inverted,
                maskUvOffsetX: maskInfo.uvOffX,
                maskUvOffsetY: maskInfo.uvOffY,
                clipTex: activeClipTex,
                blendIf: layer.blendIf,
              });
              readIdx = 1 - readIdx;
            }
          } finally {
            this.releaseFbo(gA);
            this.releaseFbo(gB);
          }
          continue;
        }

        // --- ADJUSTMENT NODE (All 15 Phase 3 GPU Adjustments + legacy basic-glow) ---
        if (layer.kind === 'adjustment' && layer.adjustment) {
          const adj = layer.adjustment;
          const maskInfo = this.getMaskTexWithFeather(gl, layer, doc, tileStore, mipLevel, scale);
          const srcFbo = pair[readIdx];
          const dstFbo = pair[1 - readIdx];

          let inputTex = srcFbo.tex;
          if (adj.type === 'basic-glow' && (adj.blur ?? 0) > 0.2) {
            inputTex = this.runSeparableBlur(gl, srcFbo.tex, Math.max(1, adj.blur * scale), false, false, this.blurFboB!);
          }

          // Upload 1D LUT texture for Curves or Gradient Map
          if ((adj.type === 'curves' || adj.type === 'gradient-map') && this.lut1dTex) {
            const lutBytes = buildAdjustmentLut1D(adj);
            gl.bindTexture(gl.TEXTURE_2D, this.lut1dTex);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutBytes);
          }

          // Upload 2D-tiled 3D LUT texture for 3D LUT (.cube / 12 built-in looks)
          if (adj.type === 'lut-3d' && this.lut3dTex) {
            const presetId = typeof adj.params.presetId === 'string' ? adj.params.presetId : 'teal-orange';
            const customText = typeof adj.params.customCubeText === 'string' ? adj.params.customCubeText : '';
            const sig = presetId === 'custom' ? `custom:${customText.length}:${customText.slice(0, 80)}` : presetId;
            if (sig !== this.lut3dSig) {
              const cube = resolveCubeLutForAdjustment(adj);
              const packed = packCubeLutToRgba2D(cube);
              gl.bindTexture(gl.TEXTURE_2D, this.lut3dTex);
              gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, packed.width, packed.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, packed.data);
              this.lut3dSig = sig;
            }
          }

          gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
          gl.viewport(0, 0, cw, ch);
          gl.useProgram(this.adjProg);

          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, inputTex);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_tex'), 0);

          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, maskInfo.tex ?? srcFbo.tex);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_maskTex'), 1);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_hasMask'), maskInfo.tex ? 1 : 0);
          gl.uniform1f(gl.getUniformLocation(this.adjProg!, 'u_maskDensity'), layer.mask ? layer.mask.density / 100 : 1);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_maskInverted'), layer.mask?.inverted ? 1 : 0);
          gl.uniform2f(gl.getUniformLocation(this.adjProg!, 'u_maskUvOffset'), maskInfo.uvOffX, maskInfo.uvOffY);

          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, activeClipTex ?? srcFbo.tex);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_clipTex'), 2);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_hasClip'), activeClipTex ? 1 : 0);

          gl.activeTexture(gl.TEXTURE3);
          gl.bindTexture(gl.TEXTURE_2D, this.lut1dTex ?? srcFbo.tex);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_lut1d'), 3);

          gl.activeTexture(gl.TEXTURE4);
          gl.bindTexture(gl.TEXTURE_2D, this.lut3dTex ?? srcFbo.tex);
          gl.uniform1i(gl.getUniformLocation(this.adjProg!, 'u_lut3d'), 4);

          bindAdjustmentProUniforms(gl, this.adjProg!, adj, {
            opacity01,
            blendMode: layer.blendMode,
            blendIf: layer.blendIf,
            width: cw,
            height: ch,
          });
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          readIdx = 1 - readIdx;
          if (!layer.clippingMask) {
            clipBaseVisible = true;
            clipBaseHasTex = false;
          }
          continue;
        }

        if (fill01 <= 0 && !hasFx) {
          if (!layer.clippingMask) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, clipBaseFbo.fbo);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            clipBaseVisible = true;
            clipBaseHasTex = true;
          }
          continue;
        }

        const rawBodyTex = this.renderSingleLayerBodyTexture(gl, layer, doc, tileStore, assetStore, mipLevel, scale);
        if (!rawBodyTex) continue;

        // Apply non-destructive Smart Filter stack before Mask & Layer Styles (`fx`)
        const filteredBodyTex = hasActiveSmartFilters(layer.smartFilters)
          ? this.renderSmartFiltersOnGpu(gl, rawBodyTex, layer, scale)
          : rawBodyTex;

        const maskInfo = this.getMaskTexWithFeather(gl, layer, doc, tileStore, mipLevel, scale);

        // If Layer Styles (`fx`) or a following Clipping Mask needs masked body alpha, bake mask into bodyFbo
        let layerSourceTex = filteredBodyTex;
        let maskAppliedInBody = false;

        if (hasFx || nextClipsToUs) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.bodyFbo!.fbo);
          gl.viewport(0, 0, cw, ch);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(this.applyMaskProg);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, filteredBodyTex);
          gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_bodyTex'), 0);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, maskInfo.tex ?? filteredBodyTex);
          gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_maskTex'), 1);
          gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_hasMask'), maskInfo.tex ? 1 : 0);
          gl.uniform1f(gl.getUniformLocation(this.applyMaskProg!, 'u_maskDensity'), layer.mask ? layer.mask.density / 100 : 1);
          gl.uniform1i(gl.getUniformLocation(this.applyMaskProg!, 'u_maskInverted'), layer.mask?.inverted ? 1 : 0);
          gl.uniform2f(gl.getUniformLocation(this.applyMaskProg!, 'u_maskUvOffset'), maskInfo.uvOffX, maskInfo.uvOffY);
          gl.uniform1f(gl.getUniformLocation(this.applyMaskProg!, 'u_alphaScale'), 1);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          layerSourceTex = this.bodyFbo!.tex;
          maskAppliedInBody = true;

          if (nextClipsToUs) {
            this.copyTexToFbo(gl, layerSourceTex, clipBaseFbo, opacity01);
            clipBaseVisible = true;
            clipBaseHasTex = true;
          }
        } else if (!layer.clippingMask) {
          clipBaseVisible = true;
          clipBaseHasTex = false;
        }

        const finalTex = hasFx
          ? this.renderLayerStylesOnGpu(gl, layerSourceTex, layer, fill01, scale)
          : layerSourceTex;

        const srcFbo = pair[readIdx];
        const dstFbo = pair[1 - readIdx];
        this.runBlendPass(gl, srcFbo.tex, finalTex, dstFbo.fbo, {
          opacity: hasFx ? opacity01 : opacity01 * fill01,
          blendMode: layer.blendMode,
          maskTex: maskAppliedInBody ? null : maskInfo.tex,
          maskDensity: layer.mask ? layer.mask.density / 100 : 1,
          maskInverted: layer.mask?.inverted,
          maskUvOffsetX: maskInfo.uvOffX,
          maskUvOffsetY: maskInfo.uvOffY,
          clipTex: activeClipTex,
          blendIf: layer.blendIf,
        });
        readIdx = 1 - readIdx;
      }
    } finally {
      this.releaseFbo(clipBaseFbo);
    }

    return readIdx;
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
    const cw = this.fboWidth;
    const ch = this.fboHeight;
    const scale = cw / Math.max(1, doc.width);

    const rootA = this.acquireFbo(gl);
    const rootB = this.acquireFbo(gl);

    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, rootA.fbo);
      gl.viewport(0, 0, cw, ch);
      if (doc.background === 'white') {
        gl.clearColor(1, 1, 1, 1);
      } else if (doc.background === 'custom') {
        const [r, g, b] = parseHexRgb01(doc.backgroundColor);
        gl.clearColor(r, g, b, 1);
      } else {
        gl.clearColor(0, 0, 0, 0);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.bindVertexArray(this.quadVao);
      const finalIdx = this.compositeSiblingListOnGpu(
        gl,
        doc.rootOrder,
        [rootA, rootB],
        0,
        doc,
        tileStore,
        assetStore,
        mipLevel,
        scale
      );

      const finalFbo = finalIdx === 0 ? rootA : rootB;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const needsColorIntel =
        hasActiveColorReplacements(doc.colorReplacements) ||
        (doc.colorProofing && doc.colorProofing !== 'none');
      if (needsColorIntel && this.colorIntelProg) {
        gl.useProgram(this.colorIntelProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, finalFbo.tex);
        gl.uniform1i(gl.getUniformLocation(this.colorIntelProg, 'u_srcTex'), 0);
        bindColorIntelPostUniforms(gl, this.colorIntelProg, doc.colorReplacements, doc.colorProofing ?? 'none');
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else {
        this.runBlendPass(gl, finalFbo.tex, finalFbo.tex, null, {
          opacity: 0,
          blendMode: 'normal',
        });
      }
      gl.bindVertexArray(null);
    } finally {
      this.releaseFbo(rootA);
      this.releaseFbo(rootB);
    }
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

    // Live 3×3 Grid / Half-Drop / Brick Seamless Tile Preview around center canvas
    if (doc.seamlessWrap?.enabled) {
      tctx.imageSmoothingEnabled = viewport.zoom < PIXEL_GRID_ZOOM_THRESHOLD;
      tctx.imageSmoothingQuality = viewport.interactiveProxy ? 'medium' : 'high';
      drawSeamlessTilePreview(
        tctx,
        this.glCanvas,
        docScreenX,
        docScreenY,
        docScreenW,
        docScreenH,
        doc.seamlessWrap.previewMode
      );
    }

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
            styles: { enabled: false },
            transform: { ...baseImg.transform, warpMode: 'none' },
          };
          drawLayerBodyToCanvas2D(
            cctx,
            cleanBase,
            doc.width,
            doc.height,
            tileStore,
            assetStore,
            mipLevel,
            workW / Math.max(1, doc.width)
          );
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
        const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, workW, workH, workScale);
        if (maskAlpha) {
          const ov = document.createElement('canvas');
          ov.width = workW;
          ov.height = workH;
          const octx = ov.getContext('2d')!;
          const img = octx.createImageData(workW, workH);
          for (let p = 0; p < maskAlpha.length; p++) {
            const hideStrength = 1 - maskAlpha[p];
            if (hideStrength > 0.04) {
              const i = p * 4;
              img.data[i] = 255;
              img.data[i + 1] = 45;
              img.data[i + 2] = 95;
              img.data[i + 3] = Math.min(255, Math.round(hideStrength * 145));
            }
          }
          octx.putImageData(img, 0, 0);
          tctx.drawImage(ov, docScreenX, docScreenY, docScreenW, docScreenH);
        }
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
    this.blurProg = null;
    this.applyMaskProg = null;
    this.strokeFxProg = null;
    this.shadowGlowProg = null;
    this.innerOverlayProg = null;
    this.meshRenderer = null;
    this.smartFilterProg = null;
    this.colorIntelProg = null;
    this.quadVao = null;
    this.quadBuf = null;
    this.allFbos = [];
    this.freeFbos = [];
    this.warpFbo = null;
    this.bodyFbo = null;
    this.blurFboA = null;
    this.blurFboB = null;
    this.fxPingA = null;
    this.fxPingB = null;
    this.fxTempFbo = null;
    this.sfPingA = null;
    this.sfPingB = null;
    this.lut1dTex = null;
    this.lut3dTex = null;
    this.lut3dSig = '';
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
      for (const p of this.allFbos) this.deleteFbo(gl, p);
      this.deleteFbo(gl, this.warpFbo);
      this.deleteFbo(gl, this.bodyFbo);
      this.deleteFbo(gl, this.blurFboA);
      this.deleteFbo(gl, this.blurFboB);
      this.deleteFbo(gl, this.fxPingA);
      this.deleteFbo(gl, this.fxPingB);
      this.deleteFbo(gl, this.fxTempFbo);
      this.deleteFbo(gl, this.sfPingA);
      this.deleteFbo(gl, this.sfPingB);
      if (this.lut1dTex) gl.deleteTexture(this.lut1dTex);
      if (this.lut3dTex) gl.deleteTexture(this.lut3dTex);
      if (this.blendProg) gl.deleteProgram(this.blendProg);
      if (this.adjProg) gl.deleteProgram(this.adjProg);
      if (this.warpProg) gl.deleteProgram(this.warpProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.applyMaskProg) gl.deleteProgram(this.applyMaskProg);
      if (this.strokeFxProg) gl.deleteProgram(this.strokeFxProg);
      if (this.shadowGlowProg) gl.deleteProgram(this.shadowGlowProg);
      if (this.innerOverlayProg) gl.deleteProgram(this.innerOverlayProg);
      if (this.meshRenderer) this.meshRenderer.dispose();
      if (this.smartFilterProg) gl.deleteProgram(this.smartFilterProg);
      if (this.colorIntelProg) gl.deleteProgram(this.colorIntelProg);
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
