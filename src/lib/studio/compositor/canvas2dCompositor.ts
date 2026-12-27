import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import { warpPerspective, type Point2D } from '@/lib/engines/homography';
import type { RawBitmap } from '@/lib/engines/resample';
import { PIXEL_GRID_ZOOM_THRESHOLD, selectMipLevel, type MipLevel } from '../camera';
import { AssetStore, TileStore } from '../tileStore';
import {
  BLEND_MODE_META,
  flattenLayerIdsBottomToTop,
  TILE_SIZE,
  type AdjustmentConfig,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
  type VectorMaskPreset,
} from '../types';
import type { RenderOptions, StudioCompositor } from './interface';

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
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
  // Inputs & outputs in 0..1
  switch (mode) {
    case 'multiply':
      return dst * src;
    case 'screen':
      return 1 - (1 - dst) * (1 - src);
    case 'darken':
      return Math.min(dst, src);
    case 'lighten':
      return Math.max(dst, src);
    case 'overlay':
      return dst < 0.5 ? 2 * dst * src : 1 - 2 * (1 - dst) * (1 - src);
    case 'hard-light':
      return src < 0.5 ? 2 * dst * src : 1 - 2 * (1 - dst) * (1 - src);
    case 'soft-light':
      return src < 0.5
        ? dst - (1 - 2 * src) * dst * (1 - dst)
        : dst + (2 * src - 1) * (Math.sqrt(Math.max(0, dst)) - dst);
    case 'color-dodge':
      return src >= 0.999 ? 1 : Math.min(1, dst / (1 - src));
    case 'color-burn':
      return src <= 0.001 ? 0 : Math.max(0, 1 - (1 - dst) / src);
    case 'linear-burn':
      return Math.max(0, dst + src - 1);
    case 'linear-dodge':
      return Math.min(1, dst + src);
    case 'vivid-light':
      return src < 0.5
        ? src <= 0.001
          ? 0
          : Math.max(0, 1 - (1 - dst) / (2 * src))
        : src >= 0.999
          ? 1
          : Math.min(1, dst / (2 * (1 - src)));
    case 'linear-light':
      return Math.max(0, Math.min(1, dst + 2 * src - 1));
    case 'pin-light':
      return src < 0.5 ? Math.min(dst, 2 * src) : Math.max(dst, 2 * src - 1);
    case 'hard-mix':
      return dst + src >= 1 ? 1 : 0;
    case 'difference':
      return Math.abs(dst - src);
    case 'exclusion':
      return dst + src - 2 * dst * src;
    case 'subtract':
      return Math.max(0, dst - src);
    case 'divide':
      return src <= 0.001 ? 1 : Math.min(1, dst / src);
    default:
      return src;
  }
}

export function applyBasicAdjustmentToPixels(
  data: Uint8ClampedArray,
  adj: Extract<AdjustmentConfig, { type: 'basic-glow' }>,
  opacity01: number
): void {
  const bScale = (adj.brightness ?? 100) / 100;
  const cScale = (adj.contrast ?? 100) / 100;
  const sScale = (adj.saturation ?? 100) / 100;
  const hueRad = ((adj.hue ?? 0) * Math.PI) / 180;
  const cosH = Math.cos(hueRad);
  const sinH = Math.sin(hueRad);

  // Hue rotation matrix in RGB space (exact standard luminance-preserving approximation)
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
  const invOp = 1 - opacity01;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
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

    data[i] = clamp255((r * 255) * opacity01 + or * invOp);
    data[i + 1] = clamp255((g * 255) * opacity01 + og * invOp);
    data[i + 2] = clamp255((b * 255) * opacity01 + ob * invOp);
  }
}

/**
 * Pure-JS RGBA document compositor used both in headless Node unit tests
 * (`studioCore.test.ts`) and as a deterministic fallback reference.
 */
export function compositeDocumentToBitmap(
  doc: StudioDocument,
  tileStore: TileStore,
  assetStore: AssetStore
): RawBitmap {
  const { width: w, height: h } = doc;
  const out = new Uint8ClampedArray(w * h * 4);

  // Fill background
  if (doc.background === 'white' || doc.background === 'custom') {
    const [br, bg, bb] = doc.background === 'white' ? [255, 255, 255] : parseHexColor(doc.backgroundColor);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = br;
      out[i + 1] = bg;
      out[i + 2] = bb;
      out[i + 3] = 255;
    }
  }

  const orderedIds = flattenLayerIdsBottomToTop(doc);

  for (const id of orderedIds) {
    const layer = doc.layersById[id];
    if (!layer || !layer.visible) continue;
    const opacity01 = Math.max(0, Math.min(1, (layer.opacity / 100) * (layer.fillOpacity / 100)));
    if (opacity01 <= 0) continue;

    if (layer.kind === 'adjustment' && layer.adjustment?.type === 'basic-glow') {
      applyBasicAdjustmentToPixels(out, layer.adjustment, layer.opacity / 100);
      continue;
    }

    let layerBuf: Uint8ClampedArray | null = null;

    if (layer.kind === 'raster' && layer.tileLayerId) {
      layerBuf = tileStore.extractRegion(layer.tileLayerId, 0, 0, w, h).data;
    } else if (layer.kind === 'image' && layer.imageAssetId) {
      const bmp = assetStore.getBitmapAtMip(layer.imageAssetId, 1);
      if (bmp) {
        layerBuf = new Uint8ClampedArray(w * h * 4);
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
      }
    } else if (layer.kind === 'fill' && layer.fill) {
      layerBuf = new Uint8ClampedArray(w * h * 4);
      const [r1, g1, b1] = parseHexColor(layer.fill.color1);
      for (let i = 0; i < layerBuf.length; i += 4) {
        layerBuf[i] = r1;
        layerBuf[i + 1] = g1;
        layerBuf[i + 2] = b1;
        layerBuf[i + 3] = 255;
      }
    }

    if (!layerBuf) continue;

    // Apply pixel mask from TileStore if enabled
    if (layer.mask?.enabled && layer.mask.tileLayerId) {
      const maskBmp = tileStore.extractRegion(layer.mask.tileLayerId, 0, 0, w, h, [255, 255, 255, 255]).data;
      const density01 = Math.max(0, Math.min(1, layer.mask.density / 100));
      const inv = layer.mask.inverted;
      for (let i = 0; i < layerBuf.length; i += 4) {
        const rawM = maskBmp[i] / 255;
        const m = inv ? 1 - rawM : rawM;
        const effM = 1 - density01 + density01 * m;
        layerBuf[i + 3] = Math.round(layerBuf[i + 3] * effM);
      }
    }

    // Alpha composite with BlendMode27
    for (let i = 0; i < out.length; i += 4) {
      const sa = (layerBuf[i + 3] / 255) * opacity01;
      if (sa <= 0) continue;
      const da = out[i + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;

      const sr = layerBuf[i] / 255;
      const sg = layerBuf[i + 1] / 255;
      const sb = layerBuf[i + 2] / 255;
      const dr = out[i] / 255;
      const dg = out[i + 1] / 255;
      const db = out[i + 2] / 255;

      const br = layer.blendMode === 'normal' ? sr : blendChannelMath(layer.blendMode, dr, sr);
      const bg = layer.blendMode === 'normal' ? sg : blendChannelMath(layer.blendMode, dg, sg);
      const bb = layer.blendMode === 'normal' ? sb : blendChannelMath(layer.blendMode, db, sb);

      // Porter-Duff source-over with blended color on overlapping region
      const cr = (1 - da) * sr + da * br;
      const cg = (1 - da) * sg + da * bg;
      const cb = (1 - da) * sb + da * bb;

      out[i] = clamp255(((sa * cr + da * (1 - sa) * dr) / outA) * 255);
      out[i + 1] = clamp255(((sa * cg + da * (1 - sa) * dg) / outA) * 255);
      out[i + 2] = clamp255(((sa * cb + da * (1 - sa) * db) / outA) * 255);
      out[i + 3] = clamp255(outA * 255);
    }
  }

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
  scale = 1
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
      if (tr.warpMode === 'perspective' && tr.warpPoints && tr.warpPoints.length === 4) {
        const warpMax = mipLevel < 1 ? 480 : Math.min(docW, 1200);
        const warpScale = Math.min(1, warpMax / Math.max(docW, docH));
        const ww = Math.max(1, Math.round(docW * warpScale));
        const wh = Math.max(1, Math.round(docH * warpScale));

        const srcSmall = document.createElement('canvas');
        const sMax = Math.min(srcCanvas.width, 640);
        const sW = Math.max(1, sMax);
        const sH = Math.max(1, Math.round((srcCanvas.height / srcCanvas.width) * sW));
        srcSmall.width = sW;
        srcSmall.height = sH;
        srcSmall.getContext('2d')!.drawImage(srcCanvas, 0, 0, sW, sH);
        const bmp = canvasToBitmap(srcSmall);
        const rectQ: [Point2D, Point2D, Point2D, Point2D] = [
          { x: 0, y: 0 },
          { x: sW - 1, y: 0 },
          { x: sW - 1, y: sH - 1 },
          { x: 0, y: sH - 1 },
        ];
        const dstQ = tr.warpPoints.map((p) => ({
          x: p.x * ww,
          y: p.y * wh,
        })) as [Point2D, Point2D, Point2D, Point2D];
        const warped = warpPerspective(bmp, rectQ, dstQ, ww, wh, 'bilinear');
        ctx.drawImage(bitmapToCanvas(warped), 0, 0, docW, docH);
      } else {
        ctx.translate(tr.x, tr.y);
        ctx.rotate((tr.rotation * Math.PI) / 180);
        ctx.transform(1, tr.skewY / 100, tr.skewX / 100, 1, 0, 0);
        ctx.scale((tr.flipH ? -1 : 1) * tr.scaleX, (tr.flipV ? -1 : 1) * tr.scaleY);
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
      ctx.save();
      ctx.translate(tr.x - docW / 2, tr.y - docH / 2);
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
    ctx.translate(tr.x, tr.y);
    ctx.rotate((tr.rotation * Math.PI) / 180);
    ctx.scale((tr.flipH ? -1 : 1) * tr.scaleX, (tr.flipV ? -1 : 1) * tr.scaleY);
    const vw = v.width;
    const vh = v.height;
    ctx.fillStyle = v.fillColor;
    ctx.strokeStyle = v.strokeColor;
    ctx.lineWidth = v.strokeWidth;
    ctx.beginPath();
    if (v.shapeType === 'circle') {
      ctx.ellipse(0, 0, vw / 2, vh / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      if (v.strokeWidth > 0) ctx.stroke();
    } else if (v.shapeType === 'star') {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? vw / 2 : vw / 4.2;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      if (v.strokeWidth > 0) ctx.stroke();
    } else if (v.shapeType === 'speech') {
      ctx.roundRect(-vw / 2, -vh / 2, vw, vh * 0.78, 22);
      ctx.moveTo(-vw * 0.18, vh * 0.28);
      ctx.lineTo(-vw * 0.34, vh * 0.52);
      ctx.lineTo(0, vh * 0.28);
      ctx.fill();
      if (v.strokeWidth > 0) ctx.stroke();
    } else if (v.shapeType === 'pig') {
      ctx.ellipse(0, 0, vw * 0.45, vh * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      if (v.strokeWidth > 0) ctx.stroke();
      ctx.fillStyle = v.strokeColor || '#3B1F16';
      ctx.beginPath();
      ctx.ellipse(-vw * 0.15, 0, vw * 0.08, vh * 0.13, 0, 0, Math.PI * 2);
      ctx.ellipse(vw * 0.15, 0, vw * 0.08, vh * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.roundRect(-vw / 2, -vh / 2, vw, vh, v.cornerRadius ?? 16);
      ctx.fill();
      if (v.strokeWidth > 0) ctx.stroke();
    }
  } else if (layer.kind === 'text' && layer.text) {
    const t = layer.text;
    ctx.translate(tr.x, tr.y);
    ctx.rotate((tr.rotation * Math.PI) / 180);
    ctx.scale((tr.flipH ? -1 : 1) * tr.scaleX, (tr.flipV ? -1 : 1) * tr.scaleY);
    const weight = t.fontWeight ?? 800;
    const style = t.fontStyle ?? 'normal';
    ctx.font = `${style} ${weight} ${t.fontSize}px "${t.fontFamily}", sans-serif`;
    ctx.textAlign = t.align ?? 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const lines = (t.text || 'Oink!').split('\n');
    const lineH = t.fontSize * (t.lineHeight ?? 1.18);
    const startY = -((lines.length - 1) * lineH) / 2;
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineH;
      if (t.strokeWidth > 0) {
        ctx.lineWidth = t.strokeWidth;
        ctx.strokeStyle = t.strokeColor;
        ctx.strokeText(line, 0, ly);
      }
      ctx.fillStyle = t.fillColor;
      ctx.fillText(line, 0, ly);
    });
  }

  ctx.restore();

  // Apply TileStore raster mask if enabled
  if (layer.mask?.enabled && layer.mask.tileLayerId && sw > 0 && sh > 0) {
    const tiles = tileStore.getLayerTiles(layer.mask.tileLayerId);
    if (tiles.length > 0) {
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = sw;
      maskCanvas.height = sh;
      const mctx = maskCanvas.getContext('2d')!;
      mctx.fillStyle = '#FFFFFF';
      mctx.fillRect(0, 0, sw, sh);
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
        mctx.drawImage(tmp, tile.tx * TILE_SIZE, tile.ty * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
      mctx.restore();

      const lImg = ctx.getImageData(0, 0, sw, sh);
      const mImg = mctx.getImageData(0, 0, sw, sh).data;
      const d = lImg.data;
      const density01 = Math.max(0, Math.min(1, layer.mask.density / 100));
      const inv = layer.mask.inverted;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const raw = mImg[i] / 255;
        const m = inv ? 1 - raw : raw;
        const eff = 1 - density01 + density01 * m;
        d[i + 3] = Math.round(d[i + 3] * eff);
      }
      ctx.putImageData(lImg, 0, 0);
    }
  }
}

/**
 * Pixel-compatible Canvas2D fallback compositor implementing `StudioCompositor`.
 * Reuses pooled offscreen buffers to eliminate per-frame allocations.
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

    const orderedIds = flattenLayerIdsBottomToTop(doc);

    if (onlyOriginalBase) {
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
          transform: { ...baseImg.transform, warpMode: 'none' },
        };
        drawLayerBodyToCanvas2D(ctx, cleanBase, doc.width, doc.height, tileStore, assetStore, mipLevel, scale);
      }
      return;
    }

    this.layerCanvas = this.ensureCanvas(this.layerCanvas, w, h);
    const lctx = this.layerCanvas.getContext('2d')!;

    for (const id of orderedIds) {
      const layer = doc.layersById[id];
      if (!layer || !layer.visible) continue;
      const effOpacity = Math.max(0, Math.min(1, (layer.opacity / 100) * (layer.fillOpacity / 100)));
      if (effOpacity <= 0) continue;

      if (layer.kind === 'adjustment' && layer.adjustment?.type === 'basic-glow') {
        const img = ctx.getImageData(0, 0, w, h);
        applyBasicAdjustmentToPixels(img.data, layer.adjustment, layer.opacity / 100);
        ctx.putImageData(img, 0, 0);
        if ((layer.adjustment.blur ?? 0) > 0) {
          // Optional soft blur fallback
          lctx.clearRect(0, 0, w, h);
          lctx.save();
          if ('filter' in lctx) {
            lctx.filter = `blur(${(layer.adjustment.blur * scale).toFixed(1)}px)`;
          }
          lctx.drawImage(outCanvas, 0, 0);
          lctx.filter = 'none';
          lctx.restore();
          ctx.save();
          ctx.globalAlpha = layer.opacity / 100;
          ctx.drawImage(this.layerCanvas, 0, 0);
          ctx.restore();
        }
        continue;
      }

      lctx.clearRect(0, 0, w, h);
      drawLayerBodyToCanvas2D(lctx, layer, doc.width, doc.height, tileStore, assetStore, mipLevel, scale);

      const nativeOp = getNativeCanvasBlendOp(layer.blendMode);
      if (nativeOp) {
        ctx.save();
        ctx.globalAlpha = effOpacity;
        ctx.globalCompositeOperation = nativeOp;
        ctx.drawImage(this.layerCanvas, 0, 0);
        ctx.restore();
      } else {
        // Non-native extended blend mode fallback
        const dstImg = ctx.getImageData(0, 0, w, h);
        const srcImg = lctx.getImageData(0, 0, w, h).data;
        const dd = dstImg.data;
        for (let i = 0; i < dd.length; i += 4) {
          const sa = (srcImg[i + 3] / 255) * effOpacity;
          if (sa <= 0) continue;
          const da = dd[i + 3] / 255;
          const outA = sa + da * (1 - sa);
          if (outA <= 0) continue;
          const sr = srcImg[i] / 255;
          const sg = srcImg[i + 1] / 255;
          const sb = srcImg[i + 2] / 255;
          const dr = dd[i] / 255;
          const dg = dd[i + 1] / 255;
          const db = dd[i + 2] / 255;
          const br = blendChannelMath(layer.blendMode, dr, sr);
          const bg = blendChannelMath(layer.blendMode, dg, sg);
          const bb = blendChannelMath(layer.blendMode, db, sb);
          const cr = (1 - da) * sr + da * br;
          const cg = (1 - da) * sg + da * bg;
          const cb = (1 - da) * sb + da * bb;
          dd[i] = clamp255(((sa * cr + da * (1 - sa) * dr) / outA) * 255);
          dd[i + 1] = clamp255(((sa * cg + da * (1 - sa) * dg) / outA) * 255);
          dd[i + 2] = clamp255(((sa * cb + da * (1 - sa) * db) / outA) * 255);
          dd[i + 3] = clamp255(outA * 255);
        }
        ctx.putImageData(dstImg, 0, 0);
      }
    }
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

    // Clear target viewport
    const dpr = Math.max(1, viewport.dpr);
    tctx.save();
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    // Transform into CSS viewport coordinates scaled by DPR
    tctx.scale(dpr, dpr);
    const docScreenX = viewport.panX;
    const docScreenY = viewport.panY;
    const docScreenW = doc.width * viewport.zoom;
    const docScreenH = doc.height * viewport.zoom;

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

    // Crisp pixels at >=800% zoom, smooth otherwise
    tctx.imageSmoothingEnabled = viewport.zoom < PIXEL_GRID_ZOOM_THRESHOLD;
    tctx.imageSmoothingQuality = viewport.interactiveProxy ? 'medium' : 'high';
    tctx.drawImage(this.compCanvas, docScreenX, docScreenY, docScreenW, docScreenH);

    // Optional Split Before/After Curtain (left side = compare, right side = current)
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

    // Optional Mask Rubylith overlay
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

    // Automatic crisp pixel grid at >= 800% zoom!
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

    // Crisp comic ink document border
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
    drawLayerBodyToCanvas2D(ctx, layer, doc.width, doc.height, tileStore, assetStore, 1, 1);
    return out;
  }

  invalidateLayer(_layerId: string): void {
    // Canvas2D path uses pooled canvases and reads live TileStore/AssetStore state
  }

  dispose(): void {
    this.compCanvas = null;
    this.compareCanvas = null;
    this.layerCanvas = null;
  }
}
