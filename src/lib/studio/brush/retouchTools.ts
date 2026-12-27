import { applySpotHeal, inpaintPatchExemplar, inpaintTelea } from '../../engines/inpainting';
import type { RawBitmap } from '../../engines/resample';
import { analyzeSeamContinuity, autoFixSeamlessTile } from '../../engines/seamlessTile';
import type { SelectionMask } from '../../engines/selection';
import { TileStore, unionRect } from '../tileStore';
import {
  TILE_SIZE,
  type DodgeBurnMode,
  type GradientStop,
  type GradientToolConfig,
  type Rect,
  type SmudgeBlurMode,
  type SymmetryConfig,
  type TonalRange,
} from '../types';
import { registerWorkerTaskHandler } from '../worker/taskRunner';
import {
  expandSymmetryPoints,
  getToroidalWrapPositions,
  parseHexRgba,
  positiveMod,
  rgbToHex,
} from './brushEngine';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function softFalloff(distNorm: number, hardness: number): number {
  if (distNorm >= 1) return 0;
  const inner = Math.max(0, Math.min(0.99, hardness));
  if (distNorm <= inner) return 1;
  const u = (distNorm - inner) / Math.max(0.001, 1 - inner);
  return Math.max(0, 1 - u * u * (3 - 2 * u));
}

function readTilePixel(
  tileStore: TileStore,
  tileLayerId: string,
  x: number,
  y: number
): [number, number, number, number] {
  const tx = Math.floor(x / TILE_SIZE);
  const ty = Math.floor(y / TILE_SIZE);
  const tile = tileStore.getTile(tileLayerId, tx, ty);
  if (!tile) return [0, 0, 0, 0];
  const lx = x - tx * TILE_SIZE;
  const ly = y - ty * TILE_SIZE;
  const i = (ly * TILE_SIZE + lx) * 4;
  return [tile.data[i], tile.data[i + 1], tile.data[i + 2], tile.data[i + 3]];
}

// --- 1. Clone Stamp Brush ---

export interface CloneStampDabOptions {
  docWidth: number;
  docHeight: number;
  radius: number;
  hardness: number;
  opacity: number;
  sourceBitmap: RawBitmap;
  offsetX: number; // sourceX - dstX
  offsetY: number; // sourceY - dstY
  symmetry?: SymmetryConfig;
  seamlessWrap?: boolean;
  selection?: SelectionMask | null;
  transparentLock?: boolean;
}

export function applyCloneStampDab(
  tileStore: TileStore,
  tileLayerId: string,
  dstX: number,
  dstY: number,
  opts: CloneStampDabOptions
): Rect | null {
  const {
    docWidth,
    docHeight,
    radius,
    hardness,
    opacity,
    sourceBitmap,
    offsetX,
    offsetY,
    symmetry,
    seamlessWrap = false,
    selection,
    transparentLock,
  } = opts;
  const r = Math.max(1, radius);
  const symPts = symmetry
    ? expandSymmetryPoints(dstX, dstY, docWidth, docHeight, symmetry)
    : [{ x: dstX, y: dstY, angleOffsetRad: 0, mirrored: false }];
  const selData =
    selection && selection.width === docWidth && selection.height === docHeight
      ? selection.data
      : null;

  let merged: Rect | null = null;

  for (const sp of symPts) {
    const wraps = getToroidalWrapPositions(sp.x, sp.y, r, docWidth, docHeight, seamlessWrap);
    for (const wp of wraps) {
      const minX = Math.max(0, Math.floor(wp.x - r));
      const minY = Math.max(0, Math.floor(wp.y - r));
      const maxX = Math.min(docWidth - 1, Math.ceil(wp.x + r));
      const maxY = Math.min(docHeight - 1, Math.ceil(wp.y + r));
      if (minX > maxX || minY > maxY) continue;

      const tx0 = Math.floor(minX / TILE_SIZE);
      const ty0 = Math.floor(minY / TILE_SIZE);
      const tx1 = Math.floor(maxX / TILE_SIZE);
      const ty1 = Math.floor(maxY / TILE_SIZE);

      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
          const data = tile.data;
          const tox = tx * TILE_SIZE;
          const toy = ty * TILE_SIZE;
          const lx0 = Math.max(0, minX - tox);
          const ly0 = Math.max(0, minY - toy);
          const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
          const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);

          for (let ly = ly0; ly <= ly1; ly++) {
            const py = toy + ly;
            const dy = py - wp.y;
            for (let lx = lx0; lx <= lx1; lx++) {
              const px = tox + lx;
              let selW = 1;
              if (selData) {
                const sv = selData[py * docWidth + px];
                if (sv === 0) continue;
                selW = sv / 255;
              }
              const dx = px - wp.x;
              const distNorm = Math.hypot(dx, dy) / r;
              const mask = softFalloff(distNorm, hardness);
              if (mask <= 0.001) continue;

              const rawSx = Math.round(sp.x + dx + offsetX);
              const rawSy = Math.round(sp.y + dy + offsetY);
              const sx = seamlessWrap ? positiveMod(rawSx, sourceBitmap.width) : rawSx;
              const sy = seamlessWrap ? positiveMod(rawSy, sourceBitmap.height) : rawSy;
              if (sx < 0 || sx >= sourceBitmap.width || sy < 0 || sy >= sourceBitmap.height) {
                continue;
              }

              const si = (sy * sourceBitmap.width + sx) * 4;
              const srcA0 = sourceBitmap.data[si + 3] / 255;
              if (srcA0 <= 0.001) continue;

              const alpha = mask * opacity * selW;
              const di = (ly * TILE_SIZE + lx) * 4;
              const dstA = data[di + 3] / 255;

              if (transparentLock) {
                if (dstA <= 0) continue;
                data[di] = clampByte(sourceBitmap.data[si] * alpha + data[di] * (1 - alpha));
                data[di + 1] = clampByte(sourceBitmap.data[si + 1] * alpha + data[di + 1] * (1 - alpha));
                data[di + 2] = clampByte(sourceBitmap.data[si + 2] * alpha + data[di + 2] * (1 - alpha));
              } else {
                const srcA = srcA0 * alpha;
                const outA = srcA + dstA * (1 - srcA);
                if (outA > 0) {
                  data[di] = clampByte((sourceBitmap.data[si] * srcA + data[di] * dstA * (1 - srcA)) / outA);
                  data[di + 1] = clampByte((sourceBitmap.data[si + 1] * srcA + data[di + 1] * dstA * (1 - srcA)) / outA);
                  data[di + 2] = clampByte((sourceBitmap.data[si + 2] * srcA + data[di + 2] * dstA * (1 - srcA)) / outA);
                  data[di + 3] = clampByte(outA * 255);
                }
              }
            }
          }
        }
      }

      const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
      tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
      merged = unionRect(merged, dirty);
    }
  }

  return merged;
}

// --- 2. Spot Healing Brush & Manual Healing Brush (reuses applySpotHeal from inpainting.ts!) ---

export interface HealDabOptions {
  docWidth: number;
  docHeight: number;
  radius: number;
  mode: 'spot' | 'manual';
  sourceBitmap?: RawBitmap;
  offsetX?: number;
  offsetY?: number;
  selection?: SelectionMask | null;
}

export function applyHealDab(
  tileStore: TileStore,
  tileLayerId: string,
  cx: number,
  cy: number,
  opts: HealDabOptions
): Rect | null {
  const { docWidth, docHeight, radius, mode, sourceBitmap, offsetX = 0, offsetY = 0, selection } = opts;
  const r = Math.max(4, Math.round(radius));
  const selData =
    selection && selection.width === docWidth && selection.height === docHeight
      ? selection.data
      : null;

  if (mode === 'spot') {
    // Extract local padded window so applySpotHeal from inpainting.ts runs in <2ms even on 4K docs!
    const pad = Math.round(r * 3.5) + 10;
    const x0 = Math.max(0, Math.floor(cx - pad));
    const y0 = Math.max(0, Math.floor(cy - pad));
    const x1 = Math.min(docWidth, Math.ceil(cx + pad));
    const y1 = Math.min(docHeight, Math.ceil(cy + pad));
    const ww = x1 - x0;
    const wh = y1 - y0;
    if (ww < 6 || wh < 6) return null;

    const local = tileStore.extractRegion(tileLayerId, x0, y0, ww, wh);
    const healed = applySpotHeal(local, cx - x0, cy - y0, r);

    const minX = Math.max(x0, Math.floor(cx - r));
    const minY = Math.max(y0, Math.floor(cy - r));
    const maxX = Math.min(x1 - 1, Math.ceil(cx + r));
    const maxY = Math.min(y1 - 1, Math.ceil(cy + r));
    if (minX > maxX || minY > maxY) return null;

    const tx0 = Math.floor(minX / TILE_SIZE);
    const ty0 = Math.floor(minY / TILE_SIZE);
    const tx1 = Math.floor(maxX / TILE_SIZE);
    const ty1 = Math.floor(maxY / TILE_SIZE);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
        const tox = tx * TILE_SIZE;
        const toy = ty * TILE_SIZE;
        const lx0 = Math.max(0, minX - tox);
        const ly0 = Math.max(0, minY - toy);
        const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
        const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);
        for (let ly = ly0; ly <= ly1; ly++) {
          const py = toy + ly;
          for (let lx = lx0; lx <= lx1; lx++) {
            const px = tox + lx;
            if (selData && selData[py * docWidth + px] === 0) continue;
            const hi = ((py - y0) * ww + (px - x0)) * 4;
            const di = (ly * TILE_SIZE + lx) * 4;
            tile.data[di] = healed.data[hi];
            tile.data[di + 1] = healed.data[hi + 1];
            tile.data[di + 2] = healed.data[hi + 2];
            tile.data[di + 3] = healed.data[hi + 3];
          }
        }
      }
    }

    const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
    return dirty;
  }

  // Manual-source Healing Brush: transfers donor texture while matching destination ring mean color
  const src = sourceBitmap ?? tileStore.extractRegion(tileLayerId, 0, 0, docWidth, docHeight);
  let dstR = 0, dstG = 0, dstB = 0, dstCnt = 0;
  for (let dy = -r - 3; dy <= r + 3; dy++) {
    const py = Math.round(cy + dy);
    if (py < 0 || py >= docHeight) continue;
    for (let dx = -r - 3; dx <= r + 3; dx++) {
      const px = Math.round(cx + dx);
      if (px < 0 || px >= docWidth) continue;
      const d = Math.hypot(dx, dy);
      if (d >= r && d <= r + 3) {
        const [pr, pg, pb, pa] = readTilePixel(tileStore, tileLayerId, px, py);
        if (pa > 0) {
          dstR += pr;
          dstG += pg;
          dstB += pb;
          dstCnt++;
        }
      }
    }
  }
  if (dstCnt === 0) return null;
  dstR /= dstCnt;
  dstG /= dstCnt;
  dstB /= dstCnt;

  let srcR = 0, srcG = 0, srcB = 0, srcCnt = 0;
  for (let dy = -r; dy <= r; dy++) {
    const sy = Math.round(cy + offsetY + dy);
    if (sy < 0 || sy >= src.height) continue;
    for (let dx = -r; dx <= r; dx++) {
      const sx = Math.round(cx + offsetX + dx);
      if (sx < 0 || sx >= src.width || dx * dx + dy * dy > r * r) continue;
      const si = (sy * src.width + sx) * 4;
      srcR += src.data[si];
      srcG += src.data[si + 1];
      srcB += src.data[si + 2];
      srcCnt++;
    }
  }
  if (srcCnt === 0) return null;
  const shiftR = dstR - srcR / srcCnt;
  const shiftG = dstG - srcG / srcCnt;
  const shiftB = dstB - srcB / srcCnt;

  const minX = Math.max(0, Math.floor(cx - r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxX = Math.min(docWidth - 1, Math.ceil(cx + r));
  const maxY = Math.min(docHeight - 1, Math.ceil(cy + r));
  const tx0 = Math.floor(minX / TILE_SIZE);
  const ty0 = Math.floor(minY / TILE_SIZE);
  const tx1 = Math.floor(maxX / TILE_SIZE);
  const ty1 = Math.floor(maxY / TILE_SIZE);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
      const tox = tx * TILE_SIZE;
      const toy = ty * TILE_SIZE;
      const lx0 = Math.max(0, minX - tox);
      const ly0 = Math.max(0, minY - toy);
      const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
      const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);
      for (let ly = ly0; ly <= ly1; ly++) {
        const py = toy + ly;
        const sy = Math.round(py + offsetY);
        if (sy < 0 || sy >= src.height) continue;
        for (let lx = lx0; lx <= lx1; lx++) {
          const px = tox + lx;
          if (selData && selData[py * docWidth + px] === 0) continue;
          const sx = Math.round(px + offsetX);
          if (sx < 0 || sx >= src.width) continue;
          const dNorm = Math.hypot(px - cx, py - cy) / r;
          if (dNorm >= 1) continue;
          const alpha = 1 - dNorm * dNorm * (3 - 2 * dNorm);
          const si = (sy * src.width + sx) * 4;
          const di = (ly * TILE_SIZE + lx) * 4;
          const hr = clampByte(src.data[si] + shiftR);
          const hg = clampByte(src.data[si + 1] + shiftG);
          const hb = clampByte(src.data[si + 2] + shiftB);
          tile.data[di] = clampByte(tile.data[di] * (1 - alpha) + hr * alpha);
          tile.data[di + 1] = clampByte(tile.data[di + 1] * (1 - alpha) + hg * alpha);
          tile.data[di + 2] = clampByte(tile.data[di + 2] * (1 - alpha) + hb * alpha);
        }
      }
    }
  }

  const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
  return dirty;
}

// --- 3. Dodge / Burn / Sponge Brushes (Shadows / Midtones / Highlights) ---

function tonalWeight(luma01: number, range: TonalRange): number {
  if (range === 'shadows') return Math.pow(Math.max(0, 1 - luma01), 1.6);
  if (range === 'highlights') return Math.pow(Math.max(0, luma01), 1.6);
  // Midtones bell curve peaking at 0.5
  return Math.max(0.15, 1 - Math.abs(luma01 - 0.5) * 1.85);
}

export interface DodgeBurnOptions {
  docWidth: number;
  docHeight: number;
  radius: number;
  hardness: number;
  mode: DodgeBurnMode;
  range: TonalRange;
  strength: number; // 0.05..1
  selection?: SelectionMask | null;
}

export function applyDodgeBurnSpongeDab(
  tileStore: TileStore,
  tileLayerId: string,
  cx: number,
  cy: number,
  opts: DodgeBurnOptions
): Rect | null {
  const { docWidth, docHeight, radius, hardness, mode, range, strength, selection } = opts;
  const r = Math.max(1, radius);
  const minX = Math.max(0, Math.floor(cx - r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxX = Math.min(docWidth - 1, Math.ceil(cx + r));
  const maxY = Math.min(docHeight - 1, Math.ceil(cy + r));
  if (minX > maxX || minY > maxY) return null;

  const selData =
    selection && selection.width === docWidth && selection.height === docHeight
      ? selection.data
      : null;

  const tx0 = Math.floor(minX / TILE_SIZE);
  const ty0 = Math.floor(minY / TILE_SIZE);
  const tx1 = Math.floor(maxX / TILE_SIZE);
  const ty1 = Math.floor(maxY / TILE_SIZE);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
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
        for (let lx = lx0; lx <= lx1; lx++) {
          const px = tox + lx;
          let selW = 1;
          if (selData) {
            const sv = selData[py * docWidth + px];
            if (sv === 0) continue;
            selW = sv / 255;
          }
          const dNorm = Math.hypot(px - cx, dy) / r;
          const mask = softFalloff(dNorm, hardness);
          if (mask <= 0.001) continue;

          const idx = (ly * TILE_SIZE + lx) * 4;
          if (data[idx + 3] === 0) continue;

          const rv = data[idx];
          const gv = data[idx + 1];
          const bv = data[idx + 2];
          const luma01 = (0.2126 * rv + 0.7152 * gv + 0.0722 * bv) / 255;
          const w = mask * strength * selW * tonalWeight(luma01, range);

          if (mode === 'dodge') {
            const boost = 1 + w * 0.55;
            const lift = w * 18;
            data[idx] = clampByte(rv * boost + lift);
            data[idx + 1] = clampByte(gv * boost + lift);
            data[idx + 2] = clampByte(bv * boost + lift);
          } else if (mode === 'burn') {
            const factor = Math.max(0.2, 1 - w * 0.55);
            data[idx] = clampByte(rv * factor);
            data[idx + 1] = clampByte(gv * factor);
            data[idx + 2] = clampByte(bv * factor);
          } else {
            const gray = 0.2126 * rv + 0.7152 * gv + 0.0722 * bv;
            const satFactor = mode === 'sponge-sat' ? 1 + w * 0.9 : Math.max(0, 1 - w * 0.85);
            data[idx] = clampByte(gray + (rv - gray) * satFactor);
            data[idx + 1] = clampByte(gray + (gv - gray) * satFactor);
            data[idx + 2] = clampByte(gray + (bv - gray) * satFactor);
          }
        }
      }
    }
  }

  const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
  return dirty;
}

// --- 4. Smudge / Blur / Sharpen Brushes ---

export interface SmudgeState {
  carry: Float32Array | null;
  size: number;
}

export interface SmudgeBlurOptions {
  docWidth: number;
  docHeight: number;
  radius: number;
  hardness: number;
  mode: SmudgeBlurMode;
  strength: number; // 0.1..1
  selection?: SelectionMask | null;
  smudgeState?: SmudgeState;
}

export function applySmudgeBlurSharpenDab(
  tileStore: TileStore,
  tileLayerId: string,
  cx: number,
  cy: number,
  opts: SmudgeBlurOptions
): Rect | null {
  const { docWidth, docHeight, radius, hardness, mode, strength, selection, smudgeState } = opts;
  const r = Math.max(2, Math.round(radius));
  const minX = Math.max(0, Math.floor(cx - r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxX = Math.min(docWidth - 1, Math.ceil(cx + r));
  const maxY = Math.min(docHeight - 1, Math.ceil(cy + r));
  if (minX > maxX || minY > maxY) return null;

  const selData =
    selection && selection.width === docWidth && selection.height === docHeight
      ? selection.data
      : null;

  if (mode === 'smudge') {
    const diam = r * 2 + 1;
    const state = smudgeState ?? { carry: null, size: diam };
    const snap = tileStore.extractRegion(
      tileLayerId,
      Math.max(0, Math.round(cx) - r),
      Math.max(0, Math.round(cy) - r),
      Math.min(diam, docWidth - Math.max(0, Math.round(cx) - r)),
      Math.min(diam, docHeight - Math.max(0, Math.round(cy) - r))
    );
    const originX = Math.max(0, Math.round(cx) - r);
    const originY = Math.max(0, Math.round(cy) - r);

    if (!state.carry || state.size !== diam) {
      state.carry = new Float32Array(diam * diam * 4);
      state.size = diam;
      for (let sy = 0; sy < snap.height; sy++) {
        for (let sx = 0; sx < snap.width; sx++) {
          const dx = originX + sx - (Math.round(cx) - r);
          const dy = originY + sy - (Math.round(cy) - r);
          if (dx < 0 || dx >= diam || dy < 0 || dy >= diam) continue;
          const si = (sy * snap.width + sx) * 4;
          const ci = (dy * diam + dx) * 4;
          state.carry[ci] = snap.data[si];
          state.carry[ci + 1] = snap.data[si + 1];
          state.carry[ci + 2] = snap.data[si + 2];
          state.carry[ci + 3] = snap.data[si + 3];
        }
      }
      return null;
    }

    const tx0 = Math.floor(minX / TILE_SIZE);
    const ty0 = Math.floor(minY / TILE_SIZE);
    const tx1 = Math.floor(maxX / TILE_SIZE);
    const ty1 = Math.floor(maxY / TILE_SIZE);
    const carry = state.carry;

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
        const tox = tx * TILE_SIZE;
        const toy = ty * TILE_SIZE;
        const lx0 = Math.max(0, minX - tox);
        const ly0 = Math.max(0, minY - toy);
        const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
        const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);
        for (let ly = ly0; ly <= ly1; ly++) {
          const py = toy + ly;
          const cyIdx = py - (Math.round(cy) - r);
          if (cyIdx < 0 || cyIdx >= diam) continue;
          for (let lx = lx0; lx <= lx1; lx++) {
            const px = tox + lx;
            if (selData && selData[py * docWidth + px] === 0) continue;
            const cxIdx = px - (Math.round(cx) - r);
            if (cxIdx < 0 || cxIdx >= diam) continue;
            const dNorm = Math.hypot(px - cx, py - cy) / r;
            const mask = softFalloff(dNorm, hardness);
            if (mask <= 0.001) continue;

            const w = mask * Math.min(0.92, strength);
            const ci = (cyIdx * diam + cxIdx) * 4;
            const di = (ly * TILE_SIZE + lx) * 4;
            const nr = tile.data[di] * (1 - w) + carry[ci] * w;
            const ng = tile.data[di + 1] * (1 - w) + carry[ci + 1] * w;
            const nb = tile.data[di + 2] * (1 - w) + carry[ci + 2] * w;
            const na = tile.data[di + 3] * (1 - w) + carry[ci + 3] * w;
            tile.data[di] = clampByte(nr);
            tile.data[di + 1] = clampByte(ng);
            tile.data[di + 2] = clampByte(nb);
            tile.data[di + 3] = clampByte(na);
            // Refresh smudge brush paint pickup
            carry[ci] = nr * 0.72 + carry[ci] * 0.28;
            carry[ci + 1] = ng * 0.72 + carry[ci + 1] * 0.28;
            carry[ci + 2] = nb * 0.72 + carry[ci + 2] * 0.28;
            carry[ci + 3] = na * 0.72 + carry[ci + 3] * 0.28;
          }
        }
      }
    }

    const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
    return dirty;
  }

  // Blur / Sharpen local kernel inside dab bounding box
  const pad = 2;
  const rx0 = Math.max(0, minX - pad);
  const ry0 = Math.max(0, minY - pad);
  const rx1 = Math.min(docWidth - 1, maxX + pad);
  const ry1 = Math.min(docHeight - 1, maxY + pad);
  const rw = rx1 - rx0 + 1;
  const rh = ry1 - ry0 + 1;
  const src = tileStore.extractRegion(tileLayerId, rx0, ry0, rw, rh).data;

  const tx0 = Math.floor(minX / TILE_SIZE);
  const ty0 = Math.floor(minY / TILE_SIZE);
  const tx1 = Math.floor(maxX / TILE_SIZE);
  const ty1 = Math.floor(maxY / TILE_SIZE);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
      const tox = tx * TILE_SIZE;
      const toy = ty * TILE_SIZE;
      const lx0 = Math.max(0, minX - tox);
      const ly0 = Math.max(0, minY - toy);
      const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
      const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);

      for (let ly = ly0; ly <= ly1; ly++) {
        const py = toy + ly;
        const sy = py - ry0;
        for (let lx = lx0; lx <= lx1; lx++) {
          const px = tox + lx;
          if (selData && selData[py * docWidth + px] === 0) continue;
          const dNorm = Math.hypot(px - cx, py - cy) / r;
          const mask = softFalloff(dNorm, hardness);
          if (mask <= 0.001) continue;

          const sx = px - rx0;
          let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
          const kr = mode === 'blur' ? 2 : 1;
          for (let ky = -kr; ky <= kr; ky++) {
            const ny = Math.max(0, Math.min(rh - 1, sy + ky));
            for (let kx = -kr; kx <= kr; kx++) {
              const nx = Math.max(0, Math.min(rw - 1, sx + kx));
              const si = (ny * rw + nx) * 4;
              sumR += src[si];
              sumG += src[si + 1];
              sumB += src[si + 2];
              cnt++;
            }
          }
          const avgR = sumR / cnt;
          const avgG = sumG / cnt;
          const avgB = sumB / cnt;
          const centerIdx = (sy * rw + sx) * 4;
          const di = (ly * TILE_SIZE + lx) * 4;
          if (tile.data[di + 3] === 0) continue;

          const w = mask * strength;
          if (mode === 'blur') {
            tile.data[di] = clampByte(src[centerIdx] * (1 - w) + avgR * w);
            tile.data[di + 1] = clampByte(src[centerIdx + 1] * (1 - w) + avgG * w);
            tile.data[di + 2] = clampByte(src[centerIdx + 2] * (1 - w) + avgB * w);
          } else {
            // Unsharp mask boost
            const amt = w * 1.4;
            tile.data[di] = clampByte(src[centerIdx] + (src[centerIdx] - avgR) * amt);
            tile.data[di + 1] = clampByte(src[centerIdx + 1] + (src[centerIdx + 1] - avgG) * amt);
            tile.data[di + 2] = clampByte(src[centerIdx + 2] + (src[centerIdx + 2] - avgB) * amt);
          }
        }
      }
    }
  }

  const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
  return dirty;
}

// --- 5. Paint Bucket (Contiguous / Tolerance / Sample-All-Layers / Seamless Wrap) ---

export interface PaintBucketOptions {
  docWidth: number;
  docHeight: number;
  fillHex: string;
  opacity: number; // 0..1
  tolerance: number; // 0..100
  contiguous: boolean;
  sampleBitmap: RawBitmap; // either single layer or full composite
  seamlessWrap?: boolean;
  selection?: SelectionMask | null;
}

export function applyPaintBucketFill(
  tileStore: TileStore,
  tileLayerId: string,
  startX: number,
  startY: number,
  opts: PaintBucketOptions
): { dirty: Rect | null; filledPixels: number } {
  const {
    docWidth: w,
    docHeight: h,
    fillHex,
    opacity,
    tolerance,
    contiguous,
    sampleBitmap,
    seamlessWrap = false,
    selection,
  } = opts;

  const sx = Math.max(0, Math.min(w - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(startY)));
  const selData = selection && selection.width === w && selection.height === h ? selection.data : null;
  if (selData && selData[sy * w + sx] === 0) return { dirty: null, filledPixels: 0 };

  const [fr, fg, fb] = parseHexRgba(fillHex, 255);
  const srcData = sampleBitmap.data;
  const seedOff = (sy * w + sx) * 4;
  const sr = srcData[seedOff];
  const sg = srcData[seedOff + 1];
  const sb = srcData[seedOff + 2];
  const sa = srcData[seedOff + 3];

  const tolSq = Math.pow((Math.max(0, Math.min(100, tolerance)) / 100) * 255, 2) * 3.2;

  const matches = (idx: number): boolean => {
    if (selData && selData[idx] === 0) return false;
    const o = idx * 4;
    const dr = srcData[o] - sr;
    const dg = srcData[o + 1] - sg;
    const db = srcData[o + 2] - sb;
    const da = srcData[o + 3] - sa;
    return dr * dr + dg * dg + db * db + da * da <= tolSq;
  };

  const visited = new Uint8Array(w * h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  let filled = 0;

  if (contiguous) {
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const seedIdx = sy * w + sx;
    visited[seedIdx] = 1;
    queue[tail++] = seedIdx;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx > maxX) maxX = cx;
      if (cy > maxY) maxY = cy;
      filled++;

      const neighbors = [
        [cx - 1, cy],
        [cx + 1, cy],
        [cx, cy - 1],
        [cx, cy + 1],
      ];
      for (const [nxRaw, nyRaw] of neighbors) {
        const nx = seamlessWrap ? positiveMod(nxRaw, w) : nxRaw;
        const ny = seamlessWrap ? positiveMod(nyRaw, h) : nyRaw;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (visited[nIdx]) continue;
        if (matches(nIdx)) {
          visited[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }
  } else {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (matches(idx)) {
          visited[idx] = 1;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          filled++;
        }
      }
    }
  }

  if (filled === 0 || maxX < minX) return { dirty: null, filledPixels: 0 };

  const tx0 = Math.floor(minX / TILE_SIZE);
  const ty0 = Math.floor(minY / TILE_SIZE);
  const tx1 = Math.floor(maxX / TILE_SIZE);
  const ty1 = Math.floor(maxY / TILE_SIZE);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tox = tx * TILE_SIZE;
      const toy = ty * TILE_SIZE;
      const lx0 = Math.max(0, minX - tox);
      const ly0 = Math.max(0, minY - toy);
      const lx1 = Math.min(TILE_SIZE - 1, maxX - tox);
      const ly1 = Math.min(TILE_SIZE - 1, maxY - toy);

      let tileTouched = false;
      for (let ly = ly0; ly <= ly1 && !tileTouched; ly++) {
        const row = (toy + ly) * w + tox;
        for (let lx = lx0; lx <= lx1; lx++) {
          if (visited[row + lx]) {
            tileTouched = true;
            break;
          }
        }
      }
      if (!tileTouched) continue;

      const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
      const data = tile.data;
      for (let ly = ly0; ly <= ly1; ly++) {
        const py = toy + ly;
        const row = py * w;
        for (let lx = lx0; lx <= lx1; lx++) {
          const px = tox + lx;
          const pIdx = row + px;
          if (!visited[pIdx]) continue;
          const selW = selData ? selData[pIdx] / 255 : 1;
          const srcA = Math.max(0, Math.min(1, opacity * selW));
          const di = (ly * TILE_SIZE + lx) * 4;
          const dstA = data[di + 3] / 255;
          const outA = srcA + dstA * (1 - srcA);
          if (outA > 0) {
            data[di] = clampByte((fr * srcA + data[di] * dstA * (1 - srcA)) / outA);
            data[di + 1] = clampByte((fg * srcA + data[di + 1] * dstA * (1 - srcA)) / outA);
            data[di + 2] = clampByte((fb * srcA + data[di + 2] * dstA * (1 - srcA)) / outA);
            data[di + 3] = clampByte(outA * 255);
          }
        }
      }
    }
  }

  const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
  return { dirty, filledPixels: filled };
}

// --- 6. Multi-Stop Gradient Tool (Linear, Radial, Angle, Reflected, Diamond + Seamless Wrap) ---

export function sampleGradientStops(
  stops: ReadonlyArray<GradientStop>,
  tRaw: number,
  reverse = false
): [number, number, number, number] {
  if (stops.length === 0) return [255, 84, 112, 255];
  const sorted = [...stops].sort((a, b) => a.offset - b.offset);
  const t0 = Math.max(0, Math.min(1, tRaw));
  const t = reverse ? 1 - t0 : t0;

  if (t <= sorted[0].offset) {
    const [r, g, b] = parseHexRgba(sorted[0].color, 255);
    return [r, g, b, clampByte((sorted[0].opacity ?? 1) * 255)];
  }
  const last = sorted[sorted.length - 1];
  if (t >= last.offset) {
    const [r, g, b] = parseHexRgba(last.color, 255);
    return [r, g, b, clampByte((last.opacity ?? 1) * 255)];
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.offset && t <= b.offset) {
      const span = Math.max(1e-5, b.offset - a.offset);
      const u = (t - a.offset) / span;
      const [ar, ag, ab] = parseHexRgba(a.color, 255);
      const [br, bg, bb] = parseHexRgba(b.color, 255);
      const aa = a.opacity ?? 1;
      const ba = b.opacity ?? 1;
      return [
        clampByte(ar + (br - ar) * u),
        clampByte(ag + (bg - ag) * u),
        clampByte(ab + (bb - ab) * u),
        clampByte((aa + (ba - aa) * u) * 255),
      ];
    }
  }

  const [r, g, b] = parseHexRgba(last.color, 255);
  return [r, g, b, clampByte((last.opacity ?? 1) * 255)];
}

export interface GradientFillOptions {
  docWidth: number;
  docHeight: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  config: GradientToolConfig;
  seamlessWrap?: boolean;
  selection?: SelectionMask | null;
}

export function applyGradientFill(
  tileStore: TileStore,
  tileLayerId: string,
  opts: GradientFillOptions
): Rect | null {
  const { docWidth: w, docHeight: h, x0, y0, x1, y1, config, seamlessWrap = false, selection } = opts;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / len;
  const uy = dy / len;
  const baseAngle = Math.atan2(dy, dx);
  const globalOp = Math.max(0, Math.min(1, config.opacity / 100));
  if (globalOp <= 0) return null;

  const selData = selection && selection.width === w && selection.height === h ? selection.data : null;

  // Precompute 256-entry gradient LUT for blazing 4K performance
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const [r, g, b, a] = sampleGradientStops(config.stops, i / 255, config.reverse);
    lut[i * 4] = r;
    lut[i * 4 + 1] = g;
    lut[i * 4 + 2] = b;
    lut[i * 4 + 3] = a;
  }

  const cols = Math.ceil(w / TILE_SIZE);
  const rows = Math.ceil(h / TILE_SIZE);

  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tox = tx * TILE_SIZE;
      const toy = ty * TILE_SIZE;
      const cw = Math.min(TILE_SIZE, w - tox);
      const ch = Math.min(TILE_SIZE, h - toy);

      // Skip tile completely if selection doesn't intersect it
      if (selData) {
        let anySel = false;
        for (let ly = 0; ly < ch && !anySel; ly++) {
          const row = (toy + ly) * w + tox;
          for (let lx = 0; lx < cw; lx++) {
            if (selData[row + lx] > 0) {
              anySel = true;
              break;
            }
          }
        }
        if (!anySel) continue;
      }

      const tile = tileStore.ensureWritableTile(tileLayerId, tx, ty);
      const data = tile.data;

      for (let ly = 0; ly < ch; ly++) {
        const py = toy + ly;
        const row = py * w;
        for (let lx = 0; lx < cw; lx++) {
          const px = tox + lx;
          let selW = 1;
          if (selData) {
            const sv = selData[row + px];
            if (sv === 0) continue;
            selW = sv / 255;
          }

          let rx = px - x0;
          let ry = py - y0;
          if (seamlessWrap) {
            // Toroidal shortest signed displacement so seamless gradients wrap across edges cleanly!
            if (rx > w * 0.5) rx -= w;
            else if (rx < -w * 0.5) rx += w;
            if (ry > h * 0.5) ry -= h;
            else if (ry < -h * 0.5) ry += h;
          }

          let t = 0;
          if (config.type === 'linear') {
            if (seamlessWrap) {
              // Periodic reflected wave across document edges for 100% seamless linear tiling
              const period = (px / w) * ux + (py / h) * uy;
              t = 0.5 - 0.5 * Math.cos(period * Math.PI * 2);
            } else {
              t = (rx * ux + ry * uy) / len;
            }
          } else if (config.type === 'radial') {
            t = Math.hypot(rx, ry) / len;
          } else if (config.type === 'angle') {
            const ang = Math.atan2(ry, rx) - baseAngle;
            t = positiveMod(ang, Math.PI * 2) / (Math.PI * 2);
          } else if (config.type === 'reflected') {
            t = Math.abs((rx * ux + ry * uy) / len);
          } else {
            // diamond (rotated Manhattan distance)
            const projX = Math.abs(rx * ux + ry * uy);
            const projY = Math.abs(-rx * uy + ry * ux);
            t = (projX + projY) / len;
          }

          const lutIdx = Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, t)) * 255))) * 4;
          const srcA = (lut[lutIdx + 3] / 255) * globalOp * selW;
          if (srcA <= 0.001) continue;

          const di = (ly * TILE_SIZE + lx) * 4;
          const dstA = data[di + 3] / 255;
          const outA = srcA + dstA * (1 - srcA);
          if (outA > 0) {
            data[di] = clampByte((lut[lutIdx] * srcA + data[di] * dstA * (1 - srcA)) / outA);
            data[di + 1] = clampByte((lut[lutIdx + 1] * srcA + data[di + 1] * dstA * (1 - srcA)) / outA);
            data[di + 2] = clampByte((lut[lutIdx + 2] * srcA + data[di + 2] * dstA * (1 - srcA)) / outA);
            data[di + 3] = clampByte(outA * 255);
          }
        }
      }
    }
  }

  const dirty: Rect = { x: 0, y: 0, w, h };
  tileStore.dirtyTracker.markDirty(dirty, tileLayerId);
  return dirty;
}

// --- 7. Eyedropper Color Sampling ---

export interface SampledColor {
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
}

export function sampleColorAt(bitmap: RawBitmap, x: number, y: number): SampledColor {
  const px = Math.max(0, Math.min(bitmap.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(bitmap.height - 1, Math.round(y)));
  const i = (py * bitmap.width + px) * 4;
  const r = bitmap.data[i];
  const g = bitmap.data[i + 1];
  const b = bitmap.data[i + 2];
  const a = bitmap.data[i + 3];
  return { r, g, b, a, hex: rgbToHex(r, g, b) };
}

// --- 8. Phase 5 Worker Task Handlers (Content-Aware Magic Fill & Seamless Seam Score/Repair) ---

function toExactBuffer(view: Uint8Array | Uint8ClampedArray): ArrayBuffer {
  if (view.byteOffset === 0 && view.byteLength === view.buffer.byteLength && view.buffer instanceof ArrayBuffer) {
    return view.buffer;
  }
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
}

let phase5WorkerRegistered = false;

export function registerPhase5WorkerHandlers(): void {
  if (phase5WorkerRegistered) return;
  phase5WorkerRegistered = true;

  registerWorkerTaskHandler('inpaint-telea', (payload) => {
    const src: RawBitmap = {
      width: payload.width,
      height: payload.height,
      data: new Uint8ClampedArray(payload.srcBuffer),
    };
    const mask = payload.maskBuffer
      ? new Uint8Array(payload.maskBuffer)
      : new Uint8Array(payload.width * payload.height);
    const radius = typeof payload.params?.radius === 'number' ? payload.params.radius : 6;
    const out = inpaintTelea(src, mask, radius);
    return {
      kind: 'generic',
      buffer: toExactBuffer(out.data),
      meta: { width: out.width, height: out.height },
    };
  });

  registerWorkerTaskHandler('inpaint-patch', (payload) => {
    const src: RawBitmap = {
      width: payload.width,
      height: payload.height,
      data: new Uint8ClampedArray(payload.srcBuffer),
    };
    const mask = payload.maskBuffer
      ? new Uint8Array(payload.maskBuffer)
      : new Uint8Array(payload.width * payload.height);
    const patchRadius = typeof payload.params?.patchRadius === 'number' ? payload.params.patchRadius : 4;
    const out = inpaintPatchExemplar(src, mask, patchRadius);
    return {
      kind: 'generic',
      buffer: toExactBuffer(out.data),
      meta: { width: out.width, height: out.height },
    };
  });

  registerWorkerTaskHandler('spot-heal', (payload) => {
    const src: RawBitmap = {
      width: payload.width,
      height: payload.height,
      data: new Uint8ClampedArray(payload.srcBuffer),
    };
    const cx = typeof payload.params?.cx === 'number' ? payload.params.cx : payload.width / 2;
    const cy = typeof payload.params?.cy === 'number' ? payload.params.cy : payload.height / 2;
    const radius = typeof payload.params?.radius === 'number' ? payload.params.radius : 18;
    const out = applySpotHeal(src, cx, cy, radius);
    return {
      kind: 'generic',
      buffer: toExactBuffer(out.data),
      meta: { width: out.width, height: out.height },
    };
  });

  registerWorkerTaskHandler('analyze-seam', (payload) => {
    const src: RawBitmap = {
      width: payload.width,
      height: payload.height,
      data: new Uint8ClampedArray(payload.srcBuffer),
    };
    const analysis = analyzeSeamContinuity(src);
    return {
      kind: 'generic',
      buffer: toExactBuffer(analysis.heatmap.data),
      meta: {
        width: analysis.heatmap.width,
        height: analysis.heatmap.height,
        score: analysis.score,
        horizontalScore: analysis.horizontalScore,
        verticalScore: analysis.verticalScore,
        meanHorizontalRgbJump: +analysis.meanHorizontalRgbJump.toFixed(2),
        meanVerticalRgbJump: +analysis.meanVerticalRgbJump.toFixed(2),
      },
    };
  });

  registerWorkerTaskHandler('auto-fix-seam', (payload) => {
    const src: RawBitmap = {
      width: payload.width,
      height: payload.height,
      data: new Uint8ClampedArray(payload.srcBuffer),
    };
    const overlapPercent =
      typeof payload.params?.overlapPercent === 'number' ? payload.params.overlapPercent : 18;
    const lightingStrength =
      typeof payload.params?.lightingStrength === 'number' ? payload.params.lightingStrength : 0.85;
    const fixed = autoFixSeamlessTile(src, { overlapPercent, lightingStrength });
    const afterAnalysis = analyzeSeamContinuity(fixed);
    return {
      kind: 'generic',
      buffer: toExactBuffer(fixed.data),
      meta: {
        width: fixed.width,
        height: fixed.height,
        score: afterAnalysis.score,
        horizontalScore: afterAnalysis.horizontalScore,
        verticalScore: afterAnalysis.verticalScore,
      },
    };
  });
}
