import type { RawBitmap } from '@/lib/engines/resample';
import { PIXEL_GRID_ZOOM_THRESHOLD, selectMipLevel, type MipLevel } from '../camera';
import { AssetStore, TileStore } from '../tileStore';
import {
  buildLayerAffineMatrix,
  getDistortedDocQuad,
  getLayerBaseSize,
  hasActiveDistort,
} from '../transform/freeTransform';
import {
  buildPerspectiveMeshGeometry,
  buildWarpMeshGeometry,
  drawWarpedMeshToCanvas2D,
  warpBitmapWithMeshCpu,
} from '../transform/meshWarp';
import {
  BLEND_MODE_META,
  flattenLayerIdsBottomToTop,
  isBlendIfActive,
  TILE_SIZE,
  type AdjustmentConfig,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
  type VectorMaskPreset,
} from '../types';
import { blendChannel27, compositeRgbaBuffers } from './blendShaders';
import { applyAdjustmentToRgbaCpu } from './adjustmentShaders';
import { applySmartFilterStackCpu, hasActiveSmartFilters } from './filterShaders';
import type { RenderOptions, StudioCompositor } from './interface';
import { applyLayerStylesCpu, featherAlphaBuffer, hasActiveLayerStyles } from './layerStyleShaders';
import { drawSeamlessTilePreview } from '../brush/brushEngine';

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [255, 255, 255];
}

export function blendChannelMath(mode: BlendMode27, dst: number, src: number): number {
  return blendChannel27(mode, dst, src);
}

export function applyBasicAdjustmentToPixels(
  data: Uint8ClampedArray,
  adj: Extract<AdjustmentConfig, { type: 'basic-glow' }>,
  opacity01: number,
  maskAlpha?: Float32Array | null,
  clipAlpha?: Float32Array | null
): void {
  const bScale = (adj.brightness ?? 100) / 100;
  const cScale = (adj.contrast ?? 100) / 100;
  const sScale = (adj.saturation ?? 100) / 100;
  const hueRad = ((adj.hue ?? 0) * Math.PI) / 180;
  const cosH = Math.cos(hueRad);
  const sinH = Math.sin(hueRad);

  const h00 = 0.213 + cosH * 0.787 - sinH * 0.213;
  const h01 = 0.715 - cosH * 0.715 - sinH * 0.715;
  const h02 = 0.072 - cosH * 0.072 + sinH * 0.928;
  const h10 = 0.213 - cosH * 0.213 + sinH * 0.143;
  const h11 = 0.715 + cosH * 0.285 + sinH * 0.140;
  const h12 = 0.072 - cosH * 0.072 - sinH * 0.283;
  const h20 = 0.213 - cosH * 0.213 - sinH * 0.787;
  const h21 = 0.715 - cosH * 0.715 + sinH * 0.715;
  const h22 = 0.072 + cosH * 0.928 + sinH * 0.072;

  const hasHue = Math.abs(adj.hue ?? 0) > 0.01;

  for (let p = 0, i = 0; i < data.length; p++, i += 4) {
    if (data[i + 3] === 0) continue;
    let effOp = opacity01;
    if (maskAlpha) effOp *= maskAlpha[p];
    if (clipAlpha) effOp *= clipAlpha[p];
    if (effOp <= 0.0001) continue;
    const invOp = 1 - effOp;

    const or = data[i];
    const og = data[i + 1];
    const ob = data[i + 2];

    let r = (or / 255) * bScale;
    let g = (og / 255) * bScale;
    let b = (ob / 255) * bScale;

    r = (r - 0.5) * cScale + 0.5;
    g = (g - 0.5) * cScale + 0.5;
    b = (b - 0.5) * cScale + 0.5;

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = luma + (r - luma) * sScale;
    g = luma + (g - luma) * sScale;
    b = luma + (b - luma) * sScale;

    if (hasHue) {
      const nr = r * h00 + g * h01 + b * h02;
      const ng = r * h10 + g * h11 + b * h12;
      const nb = r * h20 + g * h21 + b * h22;
      r = nr;
      g = ng;
      b = nb;
    }

    data[i] = clamp255(r * 255 * effOp + or * invOp);
    data[i + 1] = clamp255(g * 255 * effOp + og * invOp);
    data[i + 2] = clamp255(b * 255 * effOp + ob * invOp);
  }
}

/**
 * Computes effective per-pixel mask alpha (0..1) for a layer from TileStore,
 * including `density`, `inverted`, `offsetX/offsetY`, and live non-destructive `featherPx`.
 */
export function evaluateLayerMaskAlpha(
  layer: StudioLayerNode,
  tileStore: TileStore,
  w: number,
  h: number,
  scale = 1
): Float32Array | null {
  const mask = layer.mask;
  if (!mask || !mask.enabled || !mask.tileLayerId) return null;
  const tiles = tileStore.getLayerTiles(mask.tileLayerId);
  if (tiles.length === 0) return null;

  const docW = Math.max(1, Math.round(w / Math.max(1e-4, scale)));
  const docH = Math.max(1, Math.round(h / Math.max(1e-4, scale)));
  const rawBmp = tileStore.extractRegion(mask.tileLayerId, 0, 0, docW, docH, [255, 255, 255, 255]).data;

  const ox = Math.round((mask.offsetX ?? 0) * scale);
  const oy = Math.round((mask.offsetY ?? 0) * scale);
  const rawAlpha = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const sy = Math.round((y - oy) / Math.max(1e-4, scale));
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const sx = Math.round((x - ox) / Math.max(1e-4, scale));
      if (sx < 0 || sx >= docW || sy < 0 || sy >= docH) {
        rawAlpha[row + x] = 1;
      } else {
        rawAlpha[row + x] = rawBmp[(sy * docW + sx) * 4] / 255;
      }
    }
  }

  const feathered =
    mask.featherPx > 0
      ? featherAlphaBuffer(rawAlpha, w, h, Math.max(1, mask.featherPx * scale))
      : rawAlpha;

  const density01 = Math.max(0, Math.min(1, mask.density / 100));
  const inv = mask.inverted;
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const m = inv ? 1 - feathered[i] : feathered[i];
    out[i] = 1 - density01 + density01 * m;
  }
  return out;
}

export function groupHasAdjustmentDescendant(doc: StudioDocument, groupId: string): boolean {
  const children = doc.childOrderByGroup[groupId] ?? [];
  for (const cid of children) {
    const child = doc.layersById[cid];
    if (!child || !child.visible) continue;
    if (child.kind === 'adjustment') return true;
    if (child.kind === 'group' && groupHasAdjustmentDescendant(doc, cid)) return true;
  }
  return false;
}

function renderPureJsLayerBody(
  layer: StudioLayerNode,
  w: number,
  h: number,
  tileStore: TileStore,
  assetStore: AssetStore
): Uint8ClampedArray | null {
  if (layer.kind === 'raster' && layer.tileLayerId) {
    const raw = tileStore.extractRegion(layer.tileLayerId, 0, 0, w, h).data;
    const dx = Math.round(layer.transform.x - w / 2);
    const dy = Math.round(layer.transform.y - h / 2);
    if (dx === 0 && dy === 0) return raw;
    const shifted = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = y - dy;
      if (sy < 0 || sy >= h) continue;
      for (let x = 0; x < w; x++) {
        const sx = x - dx;
        if (sx < 0 || sx >= w) continue;
        const si = (sy * w + sx) * 4;
        const di = (y * w + x) * 4;
        shifted[di] = raw[si];
        shifted[di + 1] = raw[si + 1];
        shifted[di + 2] = raw[si + 2];
        shifted[di + 3] = raw[si + 3];
      }
    }
    return shifted;
  }

  if (layer.kind === 'image' && layer.imageAssetId) {
    const bmp = assetStore.getBitmapAtMip(layer.imageAssetId, 1);
    if (!bmp) return null;
    if (layer.transform.warpMode !== 'none') {
      const geom = buildWarpMeshGeometry(layer.transform, 8);
      if (geom) return warpBitmapWithMeshCpu(bmp, geom, w, h).data;
    } else if (hasActiveDistort(layer.transform)) {
      const quad = getDistortedDocQuad(layer.transform, bmp.width, bmp.height).map((p) => ({
        x: p.x / Math.max(1, w),
        y: p.y / Math.max(1, h),
      })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
      const geom = buildPerspectiveMeshGeometry(quad, 8);
      return warpBitmapWithMeshCpu(bmp, geom, w, h).data;
    }
    const layerBuf = new Uint8ClampedArray(w * h * 4);
    const cx = layer.transform.x;
    const cy = layer.transform.y;
    const sx = (layer.transform.flipH ? -1 : 1) * (layer.transform.scaleX || 1);
    const sy = (layer.transform.flipV ? -1 : 1) * (layer.transform.scaleY || 1);
    const ox = Math.round(cx - (bmp.width * Math.abs(sx)) / 2);
    const oy = Math.round(cy - (bmp.height * Math.abs(sy)) / 2);
    const drawW = Math.max(1, Math.round(bmp.width * Math.abs(sx)));
    const drawH = Math.max(1, Math.round(bmp.height * Math.abs(sy)));
    const x0 = Math.max(0, ox);
    const y0 = Math.max(0, oy);
    const x1 = Math.min(w, ox + drawW);
    const y1 = Math.min(h, oy + drawH);
    for (let py = y0; py < y1; py++) {
      const srcY = Math.min(bmp.height - 1, Math.max(0, Math.floor(((py - oy) / drawH) * bmp.height)));
      for (let px = x0; px < x1; px++) {
        const srcX = Math.min(bmp.width - 1, Math.max(0, Math.floor(((px - ox) / drawW) * bmp.width)));
        const si = (srcY * bmp.width + srcX) * 4;
        const di = (py * w + px) * 4;
        layerBuf[di] = bmp.data[si];
        layerBuf[di + 1] = bmp.data[si + 1];
        layerBuf[di + 2] = bmp.data[si + 2];
        layerBuf[di + 3] = bmp.data[si + 3];
      }
    }
    return layerBuf;
  }

  if (layer.kind === 'fill' && layer.fill) {
    const layerBuf = new Uint8ClampedArray(w * h * 4);
    const [r1, g1, b1] = parseHexColor(layer.fill.color1);
    for (let i = 0; i < layerBuf.length; i += 4) {
      layerBuf[i] = r1;
      layerBuf[i + 1] = g1;
      layerBuf[i + 2] = b1;
      layerBuf[i + 3] = 255;
    }
    return layerBuf;
  }

  if (layer.kind === 'vector' && layer.vector) {
    const layerBuf = new Uint8ClampedArray(w * h * 4);
    const [fr, fg, fb] = parseHexColor(layer.vector.fillColor);
    const cx = layer.transform.x;
    const cy = layer.transform.y;
    const hw = (layer.vector.width * Math.abs(layer.transform.scaleX || 1)) / 2;
    const hh = (layer.vector.height * Math.abs(layer.transform.scaleY || 1)) / 2;
    const isCircle = layer.vector.shapeType === 'circle';
    const x0 = Math.max(0, Math.floor(cx - hw));
    const x1 = Math.min(w, Math.ceil(cx + hw));
    const y0 = Math.max(0, Math.floor(cy - hh));
    const y1 = Math.min(h, Math.ceil(cy + hh));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (isCircle) {
          const nx = (x + 0.5 - cx) / Math.max(1e-4, hw);
          const ny = (y + 0.5 - cy) / Math.max(1e-4, hh);
          if (nx * nx + ny * ny > 1) continue;
        }
        const di = (y * w + x) * 4;
        layerBuf[di] = fr;
        layerBuf[di + 1] = fg;
        layerBuf[di + 2] = fb;
        layerBuf[di + 3] = 255;
      }
    }
    return layerBuf;
  }

  return null;
}

function compositeSiblingListPureJs(
  ids: string[],
  dst: Uint8ClampedArray,
  w: number,
  h: number,
  doc: StudioDocument,
  tileStore: TileStore,
  assetStore: AssetStore
): void {
  let clipBaseAlpha: Float32Array | null = null;
  let clipBaseVisible = false;
  let hasClipBase = false;

  for (const id of ids) {
    const layer = doc.layersById[id];
    if (!layer) continue;

    if (!layer.clippingMask) {
      hasClipBase = true;
      if (!layer.visible) {
        clipBaseVisible = false;
        clipBaseAlpha = null;
        continue;
      }
    } else {
      if (!layer.visible) continue;
      if (hasClipBase && !clipBaseVisible) continue;
    }

    const activeClip = layer.clippingMask && hasClipBase ? clipBaseAlpha : null;
    const opacity01 = Math.max(0, Math.min(1, layer.opacity / 100));
    const fill01 = Math.max(0, Math.min(1, layer.fillOpacity / 100));
    const hasFx = hasActiveLayerStyles(layer.styles);
    const activeBlendIf = isBlendIfActive(layer.blendIf) ? layer.blendIf : undefined;

    if (opacity01 <= 0) {
      if (!layer.clippingMask) {
        clipBaseVisible = true;
        clipBaseAlpha = new Float32Array(w * h);
      }
      continue;
    }

    // --- GROUP NODE ---
    if (layer.kind === 'group') {
      const children = doc.childOrderByGroup[layer.id] ?? [];
      const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, w, h, 1);
      const isPassThrough = layer.blendMode === 'pass-through';
      const needsIsolation =
        !isPassThrough ||
        opacity01 < 1 ||
        fill01 < 1 ||
        Boolean(maskAlpha) ||
        hasFx ||
        Boolean(activeBlendIf) ||
        Boolean(activeClip);

      if (!needsIsolation) {
        // True Pass Through: children composite directly onto parent buffer (adjustments affect backdrop!)
        compositeSiblingListPureJs(children, dst, w, h, doc, tileStore, assetStore);
        if (!layer.clippingMask) {
          // Record full-coverage fallback or group alpha if clipped to a pass-through group
          const groupTmp = new Uint8ClampedArray(w * h * 4);
          compositeSiblingListPureJs(children, groupTmp, w, h, doc, tileStore, assetStore);
          const ga = new Float32Array(w * h);
          for (let p = 0; p < ga.length; p++) ga[p] = groupTmp[p * 4 + 3] / 255;
          clipBaseAlpha = ga;
          clipBaseVisible = true;
        }
        continue;
      }

      if (isPassThrough && groupHasAdjustmentDescendant(doc, layer.id)) {
        // Pass Through with opacity/mask + adjustment inside: clone backdrop, apply children, blend back
        const scratch = new Uint8ClampedArray(dst);
        compositeSiblingListPureJs(children, scratch, w, h, doc, tileStore, assetStore);
        if (maskAlpha) {
          for (let p = 0; p < maskAlpha.length; p++) {
            scratch[p * 4 + 3] = clamp255(scratch[p * 4 + 3] * maskAlpha[p]);
          }
        }
        compositeRgbaBuffers({
          dst,
          src: scratch,
          width: w,
          height: h,
          opacity01,
          blendMode: 'normal',
          blendIf: activeBlendIf,
          clipAlpha: activeClip,
        });
        if (!layer.clippingMask) {
          const ga = new Float32Array(w * h);
          for (let p = 0; p < ga.length; p++) ga[p] = (scratch[p * 4 + 3] / 255) * opacity01;
          clipBaseAlpha = ga;
          clipBaseVisible = true;
        }
        continue;
      }

      // Isolated Group (Normal or any blend mode): render children onto transparent buffer
      const rawGroupBuf = new Uint8ClampedArray(w * h * 4);
      compositeSiblingListPureJs(children, rawGroupBuf, w, h, doc, tileStore, assetStore);
      const groupBuf = hasActiveSmartFilters(layer.smartFilters)
        ? applySmartFilterStackCpu(rawGroupBuf, w, h, layer.smartFilters, 1)
        : rawGroupBuf;
      if (maskAlpha) {
        for (let p = 0; p < maskAlpha.length; p++) {
          groupBuf[p * 4 + 3] = clamp255(groupBuf[p * 4 + 3] * maskAlpha[p]);
        }
      }
      const finalGroupBuf = hasFx
        ? applyLayerStylesCpu(groupBuf, w, h, layer.styles, fill01, 1)
        : groupBuf;
      const effOp = hasFx ? opacity01 : opacity01 * fill01;
      const groupMode: BlendMode27 = isPassThrough ? 'normal' : layer.blendMode;

      compositeRgbaBuffers({
        dst,
        src: finalGroupBuf,
        width: w,
        height: h,
        opacity01: effOp,
        blendMode: groupMode,
        blendIf: activeBlendIf,
        clipAlpha: activeClip,
      });

      if (!layer.clippingMask) {
        const ga = new Float32Array(w * h);
        for (let p = 0; p < ga.length; p++) ga[p] = (groupBuf[p * 4 + 3] / 255) * opacity01;
        clipBaseAlpha = ga;
        clipBaseVisible = true;
      }
      continue;
    }

    // --- ADJUSTMENT NODE (All 15 Phase 3 Adjustments + legacy basic-glow) ---
    if (layer.kind === 'adjustment' && layer.adjustment) {
      const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, w, h, 1);
      applyAdjustmentToRgbaCpu(dst, w, h, layer.adjustment, {
        opacity01,
        blendMode: layer.blendMode,
        blendIf: activeBlendIf,
        maskAlpha,
        clipAlpha: activeClip,
        scale: 1,
      });
      if (!layer.clippingMask) {
        const a = new Float32Array(w * h);
        a.fill(opacity01);
        clipBaseAlpha = a;
        clipBaseVisible = true;
      }
      continue;
    }

    if (fill01 <= 0 && !hasFx) {
      if (!layer.clippingMask) {
        clipBaseAlpha = new Float32Array(w * h);
        clipBaseVisible = true;
      }
      continue;
    }

    const rawBodyBuf = renderPureJsLayerBody(layer, w, h, tileStore, assetStore);
    if (!rawBodyBuf) continue;

    // Run non-destructive Smart Filter stack before Layer Mask & Layer Styles
    const bodyBuf = hasActiveSmartFilters(layer.smartFilters)
      ? applySmartFilterStackCpu(rawBodyBuf, w, h, layer.smartFilters, 1)
      : rawBodyBuf;

    // Apply non-destructive mask (density + invert + offset + live feather!)
    const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, w, h, 1);
    if (maskAlpha) {
      for (let p = 0; p < maskAlpha.length; p++) {
        bodyBuf[p * 4 + 3] = clamp255(bodyBuf[p * 4 + 3] * maskAlpha[p]);
      }
    }

    if (!layer.clippingMask) {
      const baseA = new Float32Array(w * h);
      for (let p = 0; p < baseA.length; p++) {
        baseA[p] = (bodyBuf[p * 4 + 3] / 255) * opacity01;
      }
      clipBaseAlpha = baseA;
      clipBaseVisible = true;
    }

    const finalBuf = hasFx
      ? applyLayerStylesCpu(bodyBuf, w, h, layer.styles, fill01, 1)
      : bodyBuf;
    const effOp = hasFx ? opacity01 : opacity01 * fill01;

    compositeRgbaBuffers({
      dst,
      src: finalBuf,
      width: w,
      height: h,
      opacity01: effOp,
      blendMode: layer.blendMode,
      blendIf: activeBlendIf,
      clipAlpha: activeClip,
    });
  }
}

/**
 * Pure-JS RGBA document compositor supporting ALL 27 Photoshop blend modes,
 * nested Pass Through vs Isolated groups, Clipping Masks, Fill vs Opacity,
 * Blend If split-feather, live Mask Density/Feather, and all 9 Layer Styles (`fx`).
 * Used both in headless Node Vitest tests and as the deterministic reference renderer.
 */
export function compositeDocumentToBitmap(
  doc: StudioDocument,
  tileStore: TileStore,
  assetStore: AssetStore
): RawBitmap {
  const { width: w, height: h } = doc;
  const out = new Uint8ClampedArray(w * h * 4);

  if (doc.background === 'white' || doc.background === 'custom') {
    const [br, bg, bb] = doc.background === 'white' ? [255, 255, 255] : parseHexColor(doc.backgroundColor);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = br;
      out[i + 1] = bg;
      out[i + 2] = bb;
      out[i + 3] = 255;
    }
  }

  compositeSiblingListPureJs(doc.rootOrder, out, w, h, doc, tileStore, assetStore);
  return { width: w, height: h, data: out };
}

function getNativeCanvasBlendOp(mode: BlendMode27): GlobalCompositeOperation | null {
  const meta = BLEND_MODE_META.find((m) => m.value === mode);
  return meta?.canvas2dOp ?? null;
}

export function applyVectorMaskClip(
  ctx: CanvasRenderingContext2D,
  preset: VectorMaskPreset | undefined,
  w: number,
  h: number
): void {
  if (!preset || preset === 'none') return;
  ctx.beginPath();
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.42;
  if (preset === 'circle') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (preset === 'rounded') {
    ctx.roundRect(cx - r * 1.2, cy - r * 0.85, r * 2.4, r * 1.7, Math.min(48, r * 0.25));
  } else if (preset === 'star') {
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (preset === 'pig') {
    ctx.ellipse(cx, cy + h * 0.02, r * 1.08, r * 0.9, 0, 0, Math.PI * 2);
  }
  ctx.clip();
}

export function drawLayerBodyToCanvas2D(
  ctx: CanvasRenderingContext2D,
  layer: StudioLayerNode,
  docW: number,
  docH: number,
  tileStore: TileStore,
  assetStore: AssetStore,
  mipLevel: MipLevel,
  scale = 1,
  applyRasterMask = true
): void {
  const sw = Math.max(1, Math.round(docW * scale));
  const sh = Math.max(1, Math.round(docH * scale));
  ctx.save();
  ctx.scale(scale, scale);

  if (layer.mask?.enabled && layer.mask.vectorPreset && layer.mask.vectorPreset !== 'none') {
    applyVectorMaskClip(ctx, layer.mask.vectorPreset, docW, docH);
  }

  const tr = layer.transform;

  if (layer.kind === 'image' && layer.imageAssetId) {
    const srcCanvas = assetStore.getCanvasAtMip(layer.imageAssetId, mipLevel);
    const fullAsset = assetStore.get(layer.imageAssetId);
    if (srcCanvas && fullAsset) {
      if (tr.warpMode !== 'none') {
        const geom = buildWarpMeshGeometry(tr, mipLevel < 1 ? 7 : 12);
        if (geom) {
          drawWarpedMeshToCanvas2D(ctx, srcCanvas, geom, docW, docH);
        }
      } else if (hasActiveDistort(tr)) {
        const quad = getDistortedDocQuad(tr, fullAsset.width, fullAsset.height).map((p) => ({
          x: p.x / Math.max(1, docW),
          y: p.y / Math.max(1, docH),
        })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
        const geom = buildPerspectiveMeshGeometry(quad, mipLevel < 1 ? 7 : 12);
        drawWarpedMeshToCanvas2D(ctx, srcCanvas, geom, docW, docH);
      } else {
        const m = buildLayerAffineMatrix(tr);
        ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = mipLevel < 1 ? 'medium' : 'high';
        ctx.drawImage(
          srcCanvas,
          -fullAsset.width / 2,
          -fullAsset.height / 2,
          fullAsset.width,
          fullAsset.height
        );
      }
    }
  } else if (layer.kind === 'raster' && layer.tileLayerId) {
    const tiles = tileStore.getLayerTiles(layer.tileLayerId);
    if (tiles.length > 0) {
      const hasNonIdentity =
        tr.warpMode !== 'none' ||
        hasActiveDistort(tr) ||
        Math.abs(tr.rotation) > 0.01 ||
        Math.abs(tr.scaleX - 1) > 0.001 ||
        Math.abs(tr.scaleY - 1) > 0.001 ||
        Math.abs(tr.skewX) > 0.01 ||
        Math.abs(tr.skewY) > 0.01 ||
        tr.flipH ||
        tr.flipV;

      if (tr.warpMode !== 'none' || hasActiveDistort(tr)) {
        const rasterSrc = document.createElement('canvas');
        rasterSrc.width = docW;
        rasterSrc.height = docH;
        const rctx = rasterSrc.getContext('2d')!;
        const tmp = document.createElement('canvas');
        for (const tile of tiles) {
          const mip = tileStore.getTileMip(layer.tileLayerId, tile.tx, tile.ty, mipLevel);
          if (!mip) continue;
          if (tmp.width !== mip.size || tmp.height !== mip.size) {
            tmp.width = mip.size;
            tmp.height = mip.size;
          }
          tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(mip.data), mip.size, mip.size), 0, 0);
          rctx.drawImage(tmp, tile.tx * TILE_SIZE, tile.ty * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
        const geom =
          tr.warpMode !== 'none'
            ? buildWarpMeshGeometry(tr, mipLevel < 1 ? 7 : 11)
            : buildPerspectiveMeshGeometry(
                getDistortedDocQuad(tr, docW, docH).map((p) => ({
                  x: p.x / Math.max(1, docW),
                  y: p.y / Math.max(1, docH),
                })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }],
                mipLevel < 1 ? 7 : 11
              );
        if (geom) drawWarpedMeshToCanvas2D(ctx, rasterSrc, geom, docW, docH);
      } else {
        ctx.save();
        if (hasNonIdentity) {
          const m = buildLayerAffineMatrix(tr);
          ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
          ctx.translate(-docW / 2, -docH / 2);
        } else {
          ctx.translate(tr.x - docW / 2, tr.y - docH / 2);
        }
        const tmp = document.createElement('canvas');
        for (const tile of tiles) {
          const mip = tileStore.getTileMip(layer.tileLayerId, tile.tx, tile.ty, mipLevel);
          if (!mip) continue;
          if (tmp.width !== mip.size || tmp.height !== mip.size) {
            tmp.width = mip.size;
            tmp.height = mip.size;
          }
          const tctx = tmp.getContext('2d')!;
          tctx.putImageData(new ImageData(new Uint8ClampedArray(mip.data), mip.size, mip.size), 0, 0);
          ctx.drawImage(tmp, tile.tx * TILE_SIZE, tile.ty * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
        ctx.restore();
      }
    }
  } else if (layer.kind === 'fill' && layer.fill) {
    const { fillType, color1, color2 } = layer.fill;
    if (fillType === 'solid') {
      ctx.fillStyle = color1;
      ctx.fillRect(0, 0, docW, docH);
    } else if (fillType === 'gradient' || fillType === 'radial-gradient') {
      const g =
        fillType === 'radial-gradient'
          ? ctx.createRadialGradient(docW / 2, docH / 2, 10, docW / 2, docH / 2, Math.max(docW, docH) * 0.6)
          : ctx.createLinearGradient(0, 0, docW, docH);
      g.addColorStop(0, color1);
      g.addColorStop(1, color2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, docW, docH);
    } else if (fillType === 'polka') {
      const step = Math.max(24, Math.round(Math.min(docW, docH) * 0.073));
      const dotR = Math.max(5, Math.round(step * 0.23));
      ctx.fillStyle = color1;
      ctx.fillRect(0, 0, docW, docH);
      ctx.fillStyle = color2;
      for (let y = 0; y < docH + step; y += step) {
        const row = Math.round(y / step);
        for (let x = 0; x < docW + step; x += step) {
          ctx.beginPath();
          ctx.arc(x + (row % 2 === 0 ? 0 : step / 2), y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      const step = Math.max(24, Math.round(Math.min(docW, docH) * 0.06));
      const barW = Math.round(step * 0.45);
      ctx.fillStyle = color1;
      ctx.fillRect(0, 0, docW, docH);
      ctx.fillStyle = color2;
      for (let x = -docH; x < docW + docH; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + barW, 0);
        ctx.lineTo(x + barW + docH, docH);
        ctx.lineTo(x + docH, docH);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (layer.kind === 'vector' && layer.vector) {
    const v = layer.vector;
    const drawVectorShape = (targetCtx: CanvasRenderingContext2D) => {
      const vw = v.width;
      const vh = v.height;
      targetCtx.fillStyle = v.fillColor;
      targetCtx.strokeStyle = v.strokeColor;
      targetCtx.lineWidth = v.strokeWidth;
      targetCtx.beginPath();
      if (v.shapeType === 'circle') {
        targetCtx.ellipse(0, 0, vw / 2, vh / 2, 0, 0, Math.PI * 2);
        targetCtx.fill();
        if (v.strokeWidth > 0) targetCtx.stroke();
      } else if (v.shapeType === 'star') {
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? vw / 2 : vw / 4.2;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          if (i === 0) targetCtx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else targetCtx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        targetCtx.closePath();
        targetCtx.fill();
        if (v.strokeWidth > 0) targetCtx.stroke();
      } else if (v.shapeType === 'speech') {
        targetCtx.roundRect(-vw / 2, -vh / 2, vw, vh * 0.78, 22);
        targetCtx.moveTo(-vw * 0.18, vh * 0.28);
        targetCtx.lineTo(-vw * 0.34, vh * 0.52);
        targetCtx.lineTo(0, vh * 0.28);
        targetCtx.fill();
        if (v.strokeWidth > 0) targetCtx.stroke();
      } else if (v.shapeType === 'pig') {
        targetCtx.ellipse(0, 0, vw * 0.45, vh * 0.38, 0, 0, Math.PI * 2);
        targetCtx.fill();
        if (v.strokeWidth > 0) targetCtx.stroke();
        targetCtx.fillStyle = v.strokeColor || '#3B1F16';
        targetCtx.beginPath();
        targetCtx.ellipse(-vw * 0.15, 0, vw * 0.08, vh * 0.13, 0, 0, Math.PI * 2);
        targetCtx.ellipse(vw * 0.15, 0, vw * 0.08, vh * 0.13, 0, 0, Math.PI * 2);
        targetCtx.fill();
      } else {
        targetCtx.roundRect(-vw / 2, -vh / 2, vw, vh, v.cornerRadius ?? 16);
        targetCtx.fill();
        if (v.strokeWidth > 0) targetCtx.stroke();
      }
    };

    if (tr.warpMode !== 'none' || hasActiveDistort(tr)) {
      const pad = Math.max(8, (v.strokeWidth || 0) * 2);
      const off = document.createElement('canvas');
      off.width = Math.max(8, Math.round(v.width + pad));
      off.height = Math.max(8, Math.round(v.height + pad));
      const octx = off.getContext('2d')!;
      octx.translate(off.width / 2, off.height / 2);
      drawVectorShape(octx);
      const geom =
        tr.warpMode !== 'none'
          ? buildWarpMeshGeometry(tr, mipLevel < 1 ? 7 : 11)
          : buildPerspectiveMeshGeometry(
              getDistortedDocQuad(tr, off.width, off.height).map((p) => ({
                x: p.x / Math.max(1, docW),
                y: p.y / Math.max(1, docH),
              })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }],
              mipLevel < 1 ? 7 : 11
            );
      if (geom) drawWarpedMeshToCanvas2D(ctx, off, geom, docW, docH);
    } else {
      const m = buildLayerAffineMatrix(tr);
      ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
      drawVectorShape(ctx);
    }
  } else if (layer.kind === 'text' && layer.text) {
    const t = layer.text;
    const drawTextLines = (targetCtx: CanvasRenderingContext2D) => {
      const weight = t.fontWeight ?? 800;
      const style = t.fontStyle ?? 'normal';
      targetCtx.font = `${style} ${weight} ${t.fontSize}px "${t.fontFamily}", sans-serif`;
      targetCtx.textAlign = t.align ?? 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.lineJoin = 'round';
      const lines = (t.text || 'Oink!').split('\n');
      const lineH = t.fontSize * (t.lineHeight ?? 1.18);
      const startY = -((lines.length - 1) * lineH) / 2;
      lines.forEach((line, idx) => {
        const ly = startY + idx * lineH;
        if (t.strokeWidth > 0) {
          targetCtx.lineWidth = t.strokeWidth;
          targetCtx.strokeStyle = t.strokeColor;
          targetCtx.strokeText(line, 0, ly);
        }
        targetCtx.fillStyle = t.fillColor;
        targetCtx.fillText(line, 0, ly);
      });
    };

    if (tr.warpMode !== 'none' || hasActiveDistort(tr)) {
      const sz = getLayerBaseSize(layer, { width: docW, height: docH } as StudioDocument);
      const off = document.createElement('canvas');
      off.width = Math.max(16, Math.round(sz.width + 16));
      off.height = Math.max(16, Math.round(sz.height + 16));
      const octx = off.getContext('2d')!;
      octx.translate(off.width / 2, off.height / 2);
      drawTextLines(octx);
      const geom =
        tr.warpMode !== 'none'
          ? buildWarpMeshGeometry(tr, mipLevel < 1 ? 7 : 11)
          : buildPerspectiveMeshGeometry(
              getDistortedDocQuad(tr, off.width, off.height).map((p) => ({
                x: p.x / Math.max(1, docW),
                y: p.y / Math.max(1, docH),
              })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }],
              mipLevel < 1 ? 7 : 11
            );
      if (geom) drawWarpedMeshToCanvas2D(ctx, off, geom, docW, docH);
    } else {
      const m = buildLayerAffineMatrix(tr);
      ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
      drawTextLines(ctx);
    }
  }

  ctx.restore();

  // Apply TileStore raster mask with live non-destructive feather, density, invert & offset
  if (applyRasterMask && layer.mask?.enabled && layer.mask.tileLayerId && sw > 0 && sh > 0) {
    const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, sw, sh, scale);
    if (maskAlpha) {
      const lImg = ctx.getImageData(0, 0, sw, sh);
      const d = lImg.data;
      for (let p = 0, i = 0; i < d.length; p++, i += 4) {
        if (d[i + 3] === 0) continue;
        d[i + 3] = Math.round(d[i + 3] * maskAlpha[p]);
      }
      ctx.putImageData(lImg, 0, 0);
    }
  }
}

/**
 * Renders a tiny live layer thumbnail data URL (`44×32`) for LayerStackPanel rows.
 */
export function renderLayerThumbnailDataUrl(
  layer: StudioLayerNode,
  doc: StudioDocument,
  tileStore: TileStore,
  assetStore: AssetStore
): string | null {
  if (typeof document === 'undefined' || layer.kind === 'group' || layer.kind === 'adjustment') {
    return null;
  }
  try {
    const tw = 44;
    const th = 32;
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = th;
    const ctx = c.getContext('2d')!;
    const scale = Math.min(tw / Math.max(1, doc.width), th / Math.max(1, doc.height));
    const drawW = Math.max(1, Math.round(doc.width * scale));
    const drawH = Math.max(1, Math.round(doc.height * scale));
    const tmp = document.createElement('canvas');
    tmp.width = drawW;
    tmp.height = drawH;
    const tctx = tmp.getContext('2d')!;
    drawLayerBodyToCanvas2D(tctx, layer, doc.width, doc.height, tileStore, assetStore, 0.25, scale, false);
    ctx.drawImage(tmp, Math.floor((tw - drawW) / 2), Math.floor((th - drawH) / 2));
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Renders a tiny live mask thumbnail data URL (`44×32`) showing reveal (white) vs hide (black).
 */
export function renderMaskThumbnailDataUrl(
  layer: StudioLayerNode,
  doc: StudioDocument,
  tileStore: TileStore
): string | null {
  if (typeof document === 'undefined' || !layer.mask) return null;
  try {
    const tw = 44;
    const th = 32;
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = th;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = layer.mask.inverted ? '#111111' : '#FFFFFF';
    ctx.fillRect(0, 0, tw, th);

    if (layer.mask.tileLayerId && tileStore.getLayerTiles(layer.mask.tileLayerId).length > 0) {
      const scale = Math.min(tw / Math.max(1, doc.width), th / Math.max(1, doc.height));
      const dw = Math.max(1, Math.round(doc.width * scale));
      const dh = Math.max(1, Math.round(doc.height * scale));
      const maskAlpha = evaluateLayerMaskAlpha(
        { ...layer, mask: { ...layer.mask, enabled: true } },
        tileStore,
        dw,
        dh,
        scale
      );
      if (maskAlpha) {
        const tmp = document.createElement('canvas');
        tmp.width = dw;
        tmp.height = dh;
        const tctx = tmp.getContext('2d')!;
        const img = tctx.createImageData(dw, dh);
        for (let p = 0; p < maskAlpha.length; p++) {
          const v = clamp255(maskAlpha[p] * 255);
          const i = p * 4;
          img.data[i] = v;
          img.data[i + 1] = v;
          img.data[i + 2] = v;
          img.data[i + 3] = 255;
        }
        tctx.putImageData(img, 0, 0);
        ctx.clearRect(0, 0, tw, th);
        ctx.drawImage(tmp, Math.floor((tw - dw) / 2), Math.floor((th - dh) / 2));
      }
    } else if (layer.mask.vectorPreset && layer.mask.vectorPreset !== 'none') {
      ctx.fillStyle = '#111111';
      ctx.fillRect(0, 0, tw, th);
      ctx.save();
      applyVectorMaskClip(ctx, layer.mask.vectorPreset, tw, th);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, tw, th);
      ctx.restore();
    }
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Pixel-compatible Canvas2D fallback compositor implementing `StudioCompositor`
 * with exact Phase 2 parity: nested Groups (Pass Through & Isolated), Clipping Masks,
 * all 27 blend modes, Fill vs Opacity, Blend If, live Mask Feather, and all 9 Layer Styles (`fx`).
 */
export class Canvas2DCompositor implements StudioCompositor {
  public readonly backend = 'canvas2d' as const;
  public readonly maxTextureSize = 8192;

  private compCanvas: HTMLCanvasElement | null = null;
  private compareCanvas: HTMLCanvasElement | null = null;
  private layerCanvas: HTMLCanvasElement | null = null;

  private ensureCanvas(
    current: HTMLCanvasElement | null,
    w: number,
    h: number
  ): HTMLCanvasElement {
    const c = current ?? document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  }

  private compositeCanvasOnto(
    dstCtx: CanvasRenderingContext2D,
    srcCanvas: HTMLCanvasElement,
    w: number,
    h: number,
    opacity01: number,
    blendMode: BlendMode27,
    blendIf: StudioLayerNode['blendIf'],
    clipAlpha: Float32Array | null
  ): void {
    const activeBlendIf = isBlendIfActive(blendIf) ? blendIf : undefined;
    const nativeOp = getNativeCanvasBlendOp(blendMode);
    // Fast native path when no Blend If, no Clipping Mask, and Canvas2D natively supports the mode
    if (nativeOp && !activeBlendIf && !clipAlpha && blendMode !== 'dissolve' && blendMode !== 'color-burn' && blendMode !== 'color-dodge' && blendMode !== 'soft-light') {
      dstCtx.save();
      dstCtx.globalAlpha = opacity01;
      dstCtx.globalCompositeOperation = nativeOp;
      dstCtx.drawImage(srcCanvas, 0, 0);
      dstCtx.restore();
      return;
    }

    const dstImg = dstCtx.getImageData(0, 0, w, h);
    const srcData = srcCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
    compositeRgbaBuffers({
      dst: dstImg.data,
      src: srcData,
      width: w,
      height: h,
      opacity01,
      blendMode,
      blendIf: activeBlendIf,
      clipAlpha,
    });
    dstCtx.putImageData(dstImg, 0, 0);
  }

  private compositeSiblingList(
    ids: string[],
    outCanvas: HTMLCanvasElement,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore,
    mipLevel: MipLevel,
    scale: number
  ): void {
    const w = outCanvas.width;
    const h = outCanvas.height;
    const ctx = outCanvas.getContext('2d')!;

    let clipBaseAlpha: Float32Array | null = null;
    let clipBaseVisible = false;
    let hasClipBase = false;

    for (const id of ids) {
      const layer = doc.layersById[id];
      if (!layer) continue;

      if (!layer.clippingMask) {
        hasClipBase = true;
        if (!layer.visible) {
          clipBaseVisible = false;
          clipBaseAlpha = null;
          continue;
        }
      } else {
        if (!layer.visible) continue;
        if (hasClipBase && !clipBaseVisible) continue;
      }

      const activeClip = layer.clippingMask && hasClipBase ? clipBaseAlpha : null;
      const opacity01 = Math.max(0, Math.min(1, layer.opacity / 100));
      const fill01 = Math.max(0, Math.min(1, layer.fillOpacity / 100));
      const hasFx = hasActiveLayerStyles(layer.styles);
      const activeBlendIf = isBlendIfActive(layer.blendIf) ? layer.blendIf : undefined;

      if (opacity01 <= 0) {
        if (!layer.clippingMask) {
          clipBaseAlpha = new Float32Array(w * h);
          clipBaseVisible = true;
        }
        continue;
      }

      // --- GROUP ---
      if (layer.kind === 'group') {
        const children = doc.childOrderByGroup[layer.id] ?? [];
        const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, w, h, scale);
        const isPassThrough = layer.blendMode === 'pass-through';
        const needsIsolation =
          !isPassThrough ||
          opacity01 < 1 ||
          fill01 < 1 ||
          Boolean(maskAlpha) ||
          hasFx ||
          Boolean(activeBlendIf) ||
          Boolean(activeClip);

        if (!needsIsolation) {
          this.compositeSiblingList(children, outCanvas, doc, tileStore, assetStore, mipLevel, scale);
          if (!layer.clippingMask) {
            const gTmp = document.createElement('canvas');
            gTmp.width = w;
            gTmp.height = h;
            this.compositeSiblingList(children, gTmp, doc, tileStore, assetStore, mipLevel, scale);
            const gData = gTmp.getContext('2d')!.getImageData(0, 0, w, h).data;
            const ga = new Float32Array(w * h);
            for (let p = 0; p < ga.length; p++) ga[p] = gData[p * 4 + 3] / 255;
            clipBaseAlpha = ga;
            clipBaseVisible = true;
          }
          continue;
        }

        const groupCanvas = document.createElement('canvas');
        groupCanvas.width = w;
        groupCanvas.height = h;
        const gctx = groupCanvas.getContext('2d')!;

        if (isPassThrough && groupHasAdjustmentDescendant(doc, layer.id)) {
          gctx.drawImage(outCanvas, 0, 0);
          this.compositeSiblingList(children, groupCanvas, doc, tileStore, assetStore, mipLevel, scale);
          if (maskAlpha) {
            const gImg = gctx.getImageData(0, 0, w, h);
            for (let p = 0; p < maskAlpha.length; p++) {
              gImg.data[p * 4 + 3] = clamp255(gImg.data[p * 4 + 3] * maskAlpha[p]);
            }
            gctx.putImageData(gImg, 0, 0);
          }
          this.compositeCanvasOnto(ctx, groupCanvas, w, h, opacity01, 'normal', activeBlendIf, activeClip);
          if (!layer.clippingMask) {
            const gData = gctx.getImageData(0, 0, w, h).data;
            const ga = new Float32Array(w * h);
            for (let p = 0; p < ga.length; p++) ga[p] = (gData[p * 4 + 3] / 255) * opacity01;
            clipBaseAlpha = ga;
            clipBaseVisible = true;
          }
          continue;
        }

        // Isolated Group
        this.compositeSiblingList(children, groupCanvas, doc, tileStore, assetStore, mipLevel, scale);
        const gImg = gctx.getImageData(0, 0, w, h);
        const groupHasFilters = hasActiveSmartFilters(layer.smartFilters);
        let groupPixels: Uint8ClampedArray = groupHasFilters
          ? applySmartFilterStackCpu(gImg.data, w, h, layer.smartFilters, scale)
          : gImg.data;
        if (maskAlpha) {
          for (let p = 0; p < maskAlpha.length; p++) {
            groupPixels[p * 4 + 3] = clamp255(groupPixels[p * 4 + 3] * maskAlpha[p]);
          }
        }
        if (!layer.clippingMask) {
          const ga = new Float32Array(w * h);
          for (let p = 0; p < ga.length; p++) ga[p] = (groupPixels[p * 4 + 3] / 255) * opacity01;
          clipBaseAlpha = ga;
          clipBaseVisible = true;
        }
        if (hasFx) {
          const styled = applyLayerStylesCpu(groupPixels, w, h, layer.styles, fill01, scale);
          gctx.putImageData(new ImageData(new Uint8ClampedArray(styled), w, h), 0, 0);
        } else if (maskAlpha || groupHasFilters) {
          gctx.putImageData(new ImageData(new Uint8ClampedArray(groupPixels), w, h), 0, 0);
        }
        const effOp = hasFx ? opacity01 : opacity01 * fill01;
        this.compositeCanvasOnto(
          ctx,
          groupCanvas,
          w,
          h,
          effOp,
          isPassThrough ? 'normal' : layer.blendMode,
          activeBlendIf,
          activeClip
        );
        continue;
      }

      // --- ADJUSTMENT (All 15 Phase 3 Adjustments + legacy basic-glow, zero ctx.filter) ---
      if (layer.kind === 'adjustment' && layer.adjustment) {
        const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, w, h, scale);
        const img = ctx.getImageData(0, 0, w, h);
        applyAdjustmentToRgbaCpu(img.data, w, h, layer.adjustment, {
          opacity01,
          blendMode: layer.blendMode,
          blendIf: activeBlendIf,
          maskAlpha,
          clipAlpha: activeClip,
          scale,
        });
        ctx.putImageData(img, 0, 0);
        if (!layer.clippingMask) {
          const a = new Float32Array(w * h);
          a.fill(opacity01);
          clipBaseAlpha = a;
          clipBaseVisible = true;
        }
        continue;
      }

      if (fill01 <= 0 && !hasFx) {
        if (!layer.clippingMask) {
          clipBaseAlpha = new Float32Array(w * h);
          clipBaseVisible = true;
        }
        continue;
      }

      // --- STANDARD LAYER ---
      this.layerCanvas = this.ensureCanvas(this.layerCanvas, w, h);
      const lctx = this.layerCanvas.getContext('2d')!;
      lctx.clearRect(0, 0, w, h);
      const layerHasFilters = hasActiveSmartFilters(layer.smartFilters);
      drawLayerBodyToCanvas2D(
        lctx,
        layer,
        doc.width,
        doc.height,
        tileStore,
        assetStore,
        mipLevel,
        scale,
        !layerHasFilters
      );

      // Check if we need pixel readback for Smart Filters, clipping base, or fx
      const nextIdx = ids.indexOf(id) + 1;
      const nextLayer = nextIdx < ids.length ? doc.layersById[ids[nextIdx]] : null;
      const nextClipsToUs = Boolean(!layer.clippingMask && nextLayer?.clippingMask);

      if (layerHasFilters || hasFx || nextClipsToUs) {
        const bodyImg = lctx.getImageData(0, 0, w, h);
        let workingPixels: Uint8ClampedArray = layerHasFilters
          ? applySmartFilterStackCpu(bodyImg.data, w, h, layer.smartFilters, scale)
          : bodyImg.data;

        if (layerHasFilters && layer.mask?.enabled && layer.mask.tileLayerId) {
          const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, w, h, scale);
          if (maskAlpha) {
            for (let p = 0; p < maskAlpha.length; p++) {
              workingPixels[p * 4 + 3] = clamp255(workingPixels[p * 4 + 3] * maskAlpha[p]);
            }
          }
        }

        if (!layer.clippingMask) {
          const baseA = new Float32Array(w * h);
          for (let p = 0; p < baseA.length; p++) {
            baseA[p] = (workingPixels[p * 4 + 3] / 255) * opacity01;
          }
          clipBaseAlpha = baseA;
          clipBaseVisible = true;
        }
        if (hasFx) {
          const styled = applyLayerStylesCpu(workingPixels, w, h, layer.styles, fill01, scale);
          lctx.putImageData(new ImageData(new Uint8ClampedArray(styled), w, h), 0, 0);
        } else if (layerHasFilters) {
          lctx.putImageData(new ImageData(new Uint8ClampedArray(workingPixels), w, h), 0, 0);
        }
      } else if (!layer.clippingMask) {
        clipBaseAlpha = null;
        clipBaseVisible = true;
      }

      const effOp = hasFx ? opacity01 : opacity01 * fill01;
      this.compositeCanvasOnto(ctx, this.layerCanvas, w, h, effOp, layer.blendMode, activeBlendIf, activeClip);
    }
  }

  private compositeInto(
    outCanvas: HTMLCanvasElement,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore,
    mipLevel: MipLevel,
    scale: number,
    onlyOriginalBase = false
  ): void {
    const w = outCanvas.width;
    const h = outCanvas.height;
    const ctx = outCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    if (doc.background === 'white' || doc.background === 'custom') {
      ctx.fillStyle = doc.background === 'white' ? '#FFFFFF' : doc.backgroundColor;
      ctx.fillRect(0, 0, w, h);
    }

    if (onlyOriginalBase) {
      const orderedIds = flattenLayerIdsBottomToTop(doc);
      const baseImg = orderedIds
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
        drawLayerBodyToCanvas2D(ctx, cleanBase, doc.width, doc.height, tileStore, assetStore, mipLevel, scale);
      }
      return;
    }

    this.compositeSiblingList(doc.rootOrder, outCanvas, doc, tileStore, assetStore, mipLevel, scale);
  }

  renderViewport(opts: RenderOptions): void {
    const { targetCanvas, doc, tileStore, assetStore, viewport, splitBeforeAfter, showMaskOverlay } = opts;
    const tctx = targetCanvas.getContext('2d');
    if (!tctx) return;

    const mipLevel = selectMipLevel(viewport.zoom, viewport.dpr, viewport.interactiveProxy);
    const workScale = Math.min(1, mipLevel);
    const workW = Math.max(1, Math.round(doc.width * workScale));
    const workH = Math.max(1, Math.round(doc.height * workScale));

    this.compCanvas = this.ensureCanvas(this.compCanvas, workW, workH);
    this.compositeInto(this.compCanvas, doc, tileStore, assetStore, mipLevel, workScale, false);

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
        this.compCanvas,
        docScreenX,
        docScreenY,
        docScreenW,
        docScreenH,
        doc.seamlessWrap.previewMode
      );
    }

    // Document checkerboard backdrop for transparent areas
    tctx.save();
    tctx.fillStyle = '#F8F5F2';
    tctx.fillRect(docScreenX, docScreenY, docScreenW, docScreenH);
    const cell = 12;
    tctx.beginPath();
    tctx.rect(docScreenX, docScreenY, docScreenW, docScreenH);
    tctx.clip();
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
    tctx.drawImage(this.compCanvas, docScreenX, docScreenY, docScreenW, docScreenH);

    // Optional Split Before/After Curtain
    if (splitBeforeAfter?.enabled) {
      const splitX = docScreenX + docScreenW * Math.max(0, Math.min(1, splitBeforeAfter.splitRatio));
      this.compareCanvas = this.ensureCanvas(this.compareCanvas, workW, workH);
      if (splitBeforeAfter.compareDoc) {
        this.compositeInto(this.compareCanvas, splitBeforeAfter.compareDoc, tileStore, assetStore, mipLevel, workScale, false);
      } else {
        this.compositeInto(this.compareCanvas, doc, tileStore, assetStore, mipLevel, workScale, true);
      }
      tctx.save();
      tctx.beginPath();
      tctx.rect(docScreenX, docScreenY, Math.max(0, splitX - docScreenX), docScreenH);
      tctx.clip();
      tctx.drawImage(this.compareCanvas, docScreenX, docScreenY, docScreenW, docScreenH);
      tctx.restore();
    }

    // Optional Mask Rubylith overlay (respects live feather, invert & offset)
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
              img.data[i + 3] = clamp255(hideStrength * 145);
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
    const out = document.createElement('canvas');
    out.width = doc.width;
    out.height = doc.height;
    this.compositeInto(out, doc, tileStore, assetStore, 1, 1, false);
    return out;
  }

  renderSingleLayerFullRes(
    layerId: string,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore
  ): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = doc.width;
    out.height = doc.height;
    const layer = doc.layersById[layerId];
    if (!layer) return out;
    const ctx = out.getContext('2d')!;
    const layerHasFilters = hasActiveSmartFilters(layer.smartFilters);
    drawLayerBodyToCanvas2D(ctx, layer, doc.width, doc.height, tileStore, assetStore, 1, 1, !layerHasFilters);
    if (layerHasFilters || hasActiveLayerStyles(layer.styles)) {
      const img = ctx.getImageData(0, 0, doc.width, doc.height);
      let working: Uint8ClampedArray = layerHasFilters
        ? applySmartFilterStackCpu(img.data, doc.width, doc.height, layer.smartFilters, 1)
        : img.data;
      if (layerHasFilters && layer.mask?.enabled && layer.mask.tileLayerId) {
        const maskAlpha = evaluateLayerMaskAlpha(layer, tileStore, doc.width, doc.height, 1);
        if (maskAlpha) {
          for (let p = 0; p < maskAlpha.length; p++) {
            working[p * 4 + 3] = clamp255(working[p * 4 + 3] * maskAlpha[p]);
          }
        }
      }
      if (hasActiveLayerStyles(layer.styles)) {
        working = applyLayerStylesCpu(
          working,
          doc.width,
          doc.height,
          layer.styles,
          Math.max(0, Math.min(1, layer.fillOpacity / 100)),
          1
        );
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(working), doc.width, doc.height), 0, 0);
    }
    return out;
  }

  invalidateLayer(_layerId: string): void {
    // Canvas2D reads live TileStore/AssetStore state
  }

  dispose(): void {
    this.compCanvas = null;
    this.compareCanvas = null;
    this.layerCanvas = null;
  }
}
