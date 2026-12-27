import type { RawBitmap } from '@/lib/engines/resample';
import type { MipLevel } from './camera';
import { TILE_SIZE, type Rect } from './types';

export type TileKey = `${number}:${number}`;

export interface TileEntry {
  key: TileKey;
  tx: number;
  ty: number;
  data: Uint8ClampedArray; // TILE_SIZE * TILE_SIZE * 4
  version: number;
  mips?: Partial<Record<0.5 | 0.25, { version: number; size: number; data: Uint8ClampedArray }>>;
}

export interface TileDiff {
  tileLayerId: string;
  key: TileKey;
  tx: number;
  ty: number;
  before: Uint8ClampedArray | null;
  after: Uint8ClampedArray | null;
}

export function makeTileKey(tx: number, ty: number): TileKey {
  return `${tx}:${ty}`;
}

export function parseTileKey(key: TileKey): { tx: number; ty: number } {
  const [sx, sy] = key.split(':');
  return { tx: Number(sx), ty: Number(sy) };
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b ? { ...b } : null;
  if (!b) return { ...a };
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/**
 * Tracks dirty document rectangles per layer and globally so compositors
 * only re-upload/re-render changed regions.
 */
export class DirtyRectTracker {
  private globalDirty: Rect | null = null;
  private byLayer = new Map<string, Rect>();

  markDirty(rect: Rect, layerId?: string): void {
    if (rect.w <= 0 || rect.h <= 0) return;
    this.globalDirty = unionRect(this.globalDirty, rect);
    if (layerId) {
      const prev = this.byLayer.get(layerId) ?? null;
      const merged = unionRect(prev, rect);
      if (merged) this.byLayer.set(layerId, merged);
    }
  }

  hasDirty(): boolean {
    return this.globalDirty !== null;
  }

  peekGlobal(): Rect | null {
    return this.globalDirty ? { ...this.globalDirty } : null;
  }

  peekLayer(layerId: string): Rect | null {
    const r = this.byLayer.get(layerId);
    return r ? { ...r } : null;
  }

  consumeGlobal(): Rect | null {
    const out = this.globalDirty;
    this.globalDirty = null;
    this.byLayer.clear();
    return out;
  }

  clear(): void {
    this.globalDirty = null;
    this.byLayer.clear();
  }
}

/**
 * Downsamples a square RGBA buffer by 2x using exact 2x2 box averaging.
 */
export function downsampleSquare2x(src: Uint8ClampedArray, srcSize: number): Uint8ClampedArray {
  const dstSize = Math.max(1, srcSize >> 1);
  const dst = new Uint8ClampedArray(dstSize * dstSize * 4);
  for (let y = 0; y < dstSize; y++) {
    const sy = y << 1;
    for (let x = 0; x < dstSize; x++) {
      const sx = x << 1;
      const i00 = (sy * srcSize + sx) * 4;
      const i10 = (sy * srcSize + Math.min(srcSize - 1, sx + 1)) * 4;
      const i01 = (Math.min(srcSize - 1, sy + 1) * srcSize + sx) * 4;
      const i11 = (Math.min(srcSize - 1, sy + 1) * srcSize + Math.min(srcSize - 1, sx + 1)) * 4;
      const o = (y * dstSize + x) * 4;
      dst[o] = (src[i00] + src[i10] + src[i01] + src[i11] + 2) >> 2;
      dst[o + 1] = (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1] + 2) >> 2;
      dst[o + 2] = (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2] + 2) >> 2;
      dst[o + 3] = (src[i00 + 3] + src[i10 + 3] + src[i01 + 3] + src[i11 + 3] + 2) >> 2;
    }
  }
  return dst;
}

/**
 * Downsamples an arbitrary RGBA RawBitmap by 2x using 2x2 box averaging.
 */
export function downsampleBitmap2x(src: RawBitmap): RawBitmap {
  const dstW = Math.max(1, Math.floor(src.width / 2));
  const dstH = Math.max(1, Math.floor(src.height / 2));
  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const { width: sw, height: sh, data } = src;
  for (let y = 0; y < dstH; y++) {
    const sy0 = Math.min(sh - 1, y * 2);
    const sy1 = Math.min(sh - 1, sy0 + 1);
    for (let x = 0; x < dstW; x++) {
      const sx0 = Math.min(sw - 1, x * 2);
      const sx1 = Math.min(sw - 1, sx0 + 1);
      const i00 = (sy0 * sw + sx0) * 4;
      const i10 = (sy0 * sw + sx1) * 4;
      const i01 = (sy1 * sw + sx0) * 4;
      const i11 = (sy1 * sw + sx1) * 4;
      const o = (y * dstW + x) * 4;
      dst[o] = (data[i00] + data[i10] + data[i01] + data[i11] + 2) >> 2;
      dst[o + 1] = (data[i00 + 1] + data[i10 + 1] + data[i01 + 1] + data[i11 + 1] + 2) >> 2;
      dst[o + 2] = (data[i00 + 2] + data[i10 + 2] + data[i01 + 2] + data[i11 + 2] + 2) >> 2;
      dst[o + 3] = (data[i00 + 3] + data[i10 + 3] + data[i01 + 3] + data[i11 + 3] + 2) >> 2;
    }
  }
  return { width: dstW, height: dstH, data: dst };
}

interface ActiveStrokeState {
  tileLayerId: string;
  originals: Map<TileKey, Uint8ClampedArray | null>;
  touched: Set<TileKey>;
}

/**
 * Sparse 256×256 Copy-on-Write Tile Store with dirty-rect tracking and
 * lazy 1x / 0.5x / 0.25x mipmap proxies.
 */
export class TileStore {
  private layers = new Map<string, Map<TileKey, TileEntry>>();
  private activeStroke: ActiveStrokeState | null = null;
  public readonly dirtyTracker = new DirtyRectTracker();

  createLayer(tileLayerId: string): string {
    if (!this.layers.has(tileLayerId)) {
      this.layers.set(tileLayerId, new Map());
    }
    return tileLayerId;
  }

  hasLayer(tileLayerId: string): boolean {
    return this.layers.has(tileLayerId);
  }

  deleteLayer(tileLayerId: string): void {
    this.layers.delete(tileLayerId);
  }

  cloneLayer(srcTileLayerId: string, dstTileLayerId: string): string {
    const srcMap = this.layers.get(srcTileLayerId);
    const dstMap = new Map<TileKey, TileEntry>();
    if (srcMap) {
      for (const [key, tile] of srcMap.entries()) {
        dstMap.set(key, {
          key,
          tx: tile.tx,
          ty: tile.ty,
          data: new Uint8ClampedArray(tile.data),
          version: 1,
        });
      }
    }
    this.layers.set(dstTileLayerId, dstMap);
    return dstTileLayerId;
  }

  getTile(tileLayerId: string, tx: number, ty: number): TileEntry | undefined {
    return this.layers.get(tileLayerId)?.get(makeTileKey(tx, ty));
  }

  getLayerTiles(tileLayerId: string): TileEntry[] {
    const map = this.layers.get(tileLayerId);
    return map ? Array.from(map.values()) : [];
  }

  getOrCreateTile(tileLayerId: string, tx: number, ty: number, fillRgba?: [number, number, number, number]): TileEntry {
    let map = this.layers.get(tileLayerId);
    if (!map) {
      map = new Map();
      this.layers.set(tileLayerId, map);
    }
    const key = makeTileKey(tx, ty);
    let entry = map.get(key);
    if (!entry) {
      const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
      if (fillRgba && (fillRgba[0] || fillRgba[1] || fillRgba[2] || fillRgba[3])) {
        for (let i = 0; i < data.length; i += 4) {
          data[i] = fillRgba[0];
          data[i + 1] = fillRgba[1];
          data[i + 2] = fillRgba[2];
          data[i + 3] = fillRgba[3];
        }
      }
      entry = { key, tx, ty, data, version: 1 };
      map.set(key, entry);
    }
    return entry;
  }

  /**
   * Begins a copy-on-write stroke on `tileLayerId`. Any tile mutated before
   * `endStroke()` automatically clones its prior buffer so only touched tiles
   * are stored in undo history!
   */
  beginStroke(tileLayerId: string): void {
    this.createLayer(tileLayerId);
    this.activeStroke = {
      tileLayerId,
      originals: new Map(),
      touched: new Set(),
    };
  }

  /**
   * Ensures a tile is writable under copy-on-write semantics during a stroke.
   */
  ensureWritableTile(
    tileLayerId: string,
    tx: number,
    ty: number,
    defaultFill?: [number, number, number, number]
  ): TileEntry {
    const key = makeTileKey(tx, ty);
    const existing = this.getTile(tileLayerId, tx, ty);

    if (this.activeStroke && this.activeStroke.tileLayerId === tileLayerId) {
      if (!this.activeStroke.touched.has(key)) {
        this.activeStroke.touched.add(key);
        this.activeStroke.originals.set(key, existing ? new Uint8ClampedArray(existing.data) : null);
      }
    }

    const tile = existing ?? this.getOrCreateTile(tileLayerId, tx, ty, defaultFill);
    tile.version += 1;
    tile.mips = undefined;
    return tile;
  }

  endStroke(): TileDiff[] {
    if (!this.activeStroke) return [];
    const { tileLayerId, originals, touched } = this.activeStroke;
    this.activeStroke = null;
    const diffs: TileDiff[] = [];
    for (const key of touched) {
      const { tx, ty } = parseTileKey(key);
      const before = originals.get(key) ?? null;
      const cur = this.getTile(tileLayerId, tx, ty);
      const after = cur ? new Uint8ClampedArray(cur.data) : null;
      diffs.push({ tileLayerId, key, tx, ty, before, after });
    }
    return diffs;
  }

  /**
   * Applies tile diffs during Undo or Redo in O(touched tiles) time.
   */
  applyTileDiffs(diffs: TileDiff[], direction: 'undo' | 'redo'): void {
    for (const diff of diffs) {
      const targetData = direction === 'undo' ? diff.before : diff.after;
      let map = this.layers.get(diff.tileLayerId);
      if (!map) {
        map = new Map();
        this.layers.set(diff.tileLayerId, map);
      }
      if (targetData === null) {
        map.delete(diff.key);
      } else {
        const existing = map.get(diff.key);
        map.set(diff.key, {
          key: diff.key,
          tx: diff.tx,
          ty: diff.ty,
          data: new Uint8ClampedArray(targetData),
          version: (existing?.version ?? 0) + 1,
        });
      }
      this.dirtyTracker.markDirty(
        { x: diff.tx * TILE_SIZE, y: diff.ty * TILE_SIZE, w: TILE_SIZE, h: TILE_SIZE },
        diff.tileLayerId
      );
    }
  }

  /**
   * Returns a cached mipmap proxy (1x = 256, 0.5x = 128, 0.25x = 64) for a tile.
   */
  getTileMip(tileLayerId: string, tx: number, ty: number, level: MipLevel): { size: number; data: Uint8ClampedArray } | null {
    const tile = this.getTile(tileLayerId, tx, ty);
    if (!tile) return null;
    if (level === 1) return { size: TILE_SIZE, data: tile.data };
    tile.mips = tile.mips ?? {};

    let mip05 = tile.mips[0.5];
    if (!mip05 || mip05.version !== tile.version) {
      mip05 = {
        version: tile.version,
        size: TILE_SIZE >> 1,
        data: downsampleSquare2x(tile.data, TILE_SIZE),
      };
      tile.mips[0.5] = mip05;
    }
    if (level === 0.5) return { size: mip05.size, data: mip05.data };

    let mip025 = tile.mips[0.25];
    if (!mip025 || mip025.version !== tile.version) {
      mip025 = {
        version: tile.version,
        size: TILE_SIZE >> 2,
        data: downsampleSquare2x(mip05.data, mip05.size),
      };
      tile.mips[0.25] = mip025;
    }
    return { size: mip025.size, data: mip025.data };
  }

  /**
   * Paints a circular dab onto a sparse tile layer (supports both color raster
   * and grayscale mask layers, with soft hardness falloff).
   */
  paintCircleDab(
    tileLayerId: string,
    cx: number,
    cy: number,
    radius: number,
    rgba: [number, number, number, number],
    options: {
      hardness?: number; // 0..1
      opacity?: number;  // 0..1
      mode?: 'paint' | 'mask-value';
      docWidth?: number;
      docHeight?: number;
      defaultTileFill?: [number, number, number, number];
    } = {}
  ): Rect | null {
    const r = Math.max(0.5, radius);
    const hardness = Math.max(0, Math.min(1, options.hardness ?? 0.85));
    const opacity = Math.max(0, Math.min(1, options.opacity ?? 1));
    const mode = options.mode ?? 'paint';

    const minX = Math.max(0, Math.floor(cx - r - 1));
    const minY = Math.max(0, Math.floor(cy - r - 1));
    const maxX = options.docWidth ? Math.min(options.docWidth - 1, Math.ceil(cx + r + 1)) : Math.ceil(cx + r + 1);
    const maxY = options.docHeight ? Math.min(options.docHeight - 1, Math.ceil(cy + r + 1)) : Math.ceil(cy + r + 1);
    if (minX > maxX || minY > maxY) return null;

    const tx0 = Math.floor(minX / TILE_SIZE);
    const ty0 = Math.floor(minY / TILE_SIZE);
    const tx1 = Math.floor(maxX / TILE_SIZE);
    const ty1 = Math.floor(maxY / TILE_SIZE);

    const innerR = r * hardness;
    const invFalloff = Math.max(0.0001, r - innerR);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = this.ensureWritableTile(tileLayerId, tx, ty, options.defaultTileFill);
        const data = tile.data;
        const tileOriginX = tx * TILE_SIZE;
        const tileOriginY = ty * TILE_SIZE;
        const lx0 = Math.max(0, minX - tileOriginX);
        const ly0 = Math.max(0, minY - tileOriginY);
        const lx1 = Math.min(TILE_SIZE - 1, maxX - tileOriginX);
        const ly1 = Math.min(TILE_SIZE - 1, maxY - tileOriginY);

        for (let ly = ly0; ly <= ly1; ly++) {
          const dy = tileOriginY + ly - cy;
          const dy2 = dy * dy;
          for (let lx = lx0; lx <= lx1; lx++) {
            const dx = tileOriginX + lx - cx;
            const dist = Math.sqrt(dx * dx + dy2);
            if (dist > r) continue;
            const edgeFactor = dist <= innerR ? 1 : Math.max(0, 1 - (dist - innerR) / invFalloff);
            const alpha = edgeFactor * opacity;
            if (alpha <= 0) continue;

            const idx = (ly * TILE_SIZE + lx) * 4;
            if (mode === 'mask-value') {
              const target = rgba[0];
              const v = Math.round(data[idx] * (1 - alpha) + target * alpha);
              data[idx] = v;
              data[idx + 1] = v;
              data[idx + 2] = v;
              data[idx + 3] = 255;
            } else {
              const srcA = (rgba[3] / 255) * alpha;
              const dstA = data[idx + 3] / 255;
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

    const dirty: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    this.dirtyTracker.markDirty(dirty, tileLayerId);
    return dirty;
  }

  /**
   * Interpolates evenly spaced dabs along a segment `(x0, y0) -> (x1, y1)` so
   * fast mouse/stylus strokes stay silky smooth with zero dotted gaps.
   */
  paintStrokeSegment(
    tileLayerId: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    rgba: [number, number, number, number],
    options: Parameters<TileStore['paintCircleDab']>[5] & { spacing?: number } = {}
  ): Rect | null {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const step = Math.max(1.5, radius * (options.spacing ?? 0.25));
    const count = Math.max(1, Math.ceil(dist / step));
    let merged: Rect | null = null;
    for (let i = 0; i <= count; i++) {
      const t = count === 0 ? 1 : i / count;
      const dirty = this.paintCircleDab(
        tileLayerId,
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t,
        radius,
        rgba,
        options
      );
      merged = unionRect(merged, dirty);
    }
    return merged;
  }

  /**
   * Imports a full RGBA bitmap into sparse 256×256 tiles (skipping empty tiles
   * unless `keepEmpty` is true).
   */
  importBitmap(
    tileLayerId: string,
    width: number,
    height: number,
    rgba: Uint8ClampedArray,
    keepEmpty = false
  ): void {
    const map = new Map<TileKey, TileEntry>();
    const cols = Math.ceil(width / TILE_SIZE);
    const rows = Math.ceil(height / TILE_SIZE);

    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const ox = tx * TILE_SIZE;
        const oy = ty * TILE_SIZE;
        const cw = Math.min(TILE_SIZE, width - ox);
        const ch = Math.min(TILE_SIZE, height - oy);
        const buf = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
        let hasData = keepEmpty;
        for (let y = 0; y < ch; y++) {
          const srcOff = ((oy + y) * width + ox) * 4;
          const dstOff = y * TILE_SIZE * 4;
          buf.set(rgba.subarray(srcOff, srcOff + cw * 4), dstOff);
          if (!hasData) {
            for (let i = dstOff + 3; i < dstOff + cw * 4; i += 4) {
              if (buf[i] > 0) {
                hasData = true;
                break;
              }
            }
          }
        }
        if (hasData) {
          const key = makeTileKey(tx, ty);
          map.set(key, { key, tx, ty, data: buf, version: 1 });
        }
      }
    }

    this.layers.set(tileLayerId, map);
    this.dirtyTracker.markDirty({ x: 0, y: 0, w: width, h: height }, tileLayerId);
  }

  /**
   * Fills a rectangular document mask layer with a uniform grayscale value (e.g., 255 white = reveal).
   */
  fillSolidLayer(
    tileLayerId: string,
    width: number,
    height: number,
    rgba: [number, number, number, number]
  ): void {
    const cols = Math.ceil(width / TILE_SIZE);
    const rows = Math.ceil(height / TILE_SIZE);
    const map = new Map<TileKey, TileEntry>();
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
        for (let i = 0; i < data.length; i += 4) {
          data[i] = rgba[0];
          data[i + 1] = rgba[1];
          data[i + 2] = rgba[2];
          data[i + 3] = rgba[3];
        }
        const key = makeTileKey(tx, ty);
        map.set(key, { key, tx, ty, data, version: 1 });
      }
    }
    this.layers.set(tileLayerId, map);
    this.dirtyTracker.markDirty({ x: 0, y: 0, w: width, h: height }, tileLayerId);
  }

  /**
   * Extracts a contiguous RGBA RawBitmap for a document region (or full doc).
   */
  extractRegion(
    tileLayerId: string,
    x: number,
    y: number,
    w: number,
    h: number,
    defaultRgba?: [number, number, number, number]
  ): RawBitmap {
    const out = new Uint8ClampedArray(w * h * 4);
    if (defaultRgba && (defaultRgba[0] || defaultRgba[1] || defaultRgba[2] || defaultRgba[3])) {
      for (let i = 0; i < out.length; i += 4) {
        out[i] = defaultRgba[0];
        out[i + 1] = defaultRgba[1];
        out[i + 2] = defaultRgba[2];
        out[i + 3] = defaultRgba[3];
      }
    }
    const map = this.layers.get(tileLayerId);
    if (!map) return { width: w, height: h, data: out };

    const tx0 = Math.floor(x / TILE_SIZE);
    const ty0 = Math.floor(y / TILE_SIZE);
    const tx1 = Math.floor((x + w - 1) / TILE_SIZE);
    const ty1 = Math.floor((y + h - 1) / TILE_SIZE);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = map.get(makeTileKey(tx, ty));
        if (!tile) continue;
        const tox = tx * TILE_SIZE;
        const toy = ty * TILE_SIZE;
        const rx0 = Math.max(x, tox);
        const ry0 = Math.max(y, toy);
        const rx1 = Math.min(x + w, tox + TILE_SIZE);
        const ry1 = Math.min(y + h, toy + TILE_SIZE);
        const copyW = rx1 - rx0;
        if (copyW <= 0) continue;
        for (let py = ry0; py < ry1; py++) {
          const srcOff = ((py - toy) * TILE_SIZE + (rx0 - tox)) * 4;
          const dstOff = ((py - y) * w + (rx0 - x)) * 4;
          out.set(tile.data.subarray(srcOff, srcOff + copyW * 4), dstOff);
        }
      }
    }
    return { width: w, height: h, data: out };
  }

  getTileCount(tileLayerId?: string): number {
    if (tileLayerId) return this.layers.get(tileLayerId)?.size ?? 0;
    let total = 0;
    for (const m of this.layers.values()) total += m.size;
    return total;
  }

  getMemoryBytes(): number {
    let bytes = 0;
    for (const map of this.layers.values()) {
      for (const tile of map.values()) {
        bytes += tile.data.byteLength;
        if (tile.mips?.[0.5]) bytes += tile.mips[0.5].data.byteLength;
        if (tile.mips?.[0.25]) bytes += tile.mips[0.25].data.byteLength;
      }
    }
    return bytes;
  }

  clear(): void {
    this.layers.clear();
    this.activeStroke = null;
    this.dirtyTracker.clear();
  }
}

export interface ImageAssetEntry {
  id: string;
  width: number;
  height: number;
  canvas?: HTMLCanvasElement;
  bitmap?: RawBitmap;
  version: number;
  mips?: Partial<Record<0.5 | 0.25, { canvas?: HTMLCanvasElement; bitmap?: RawBitmap }>>;
}

/**
 * Immutable full-resolution source Image Asset Store with lazy 0.5x & 0.25x
 * mipmap proxies. Works in both Browser (HTMLCanvasElement) and Node (RawBitmap).
 */
export class AssetStore {
  private assets = new Map<string, ImageAssetEntry>();

  registerCanvas(id: string, canvas: HTMLCanvasElement): ImageAssetEntry {
    const entry: ImageAssetEntry = {
      id,
      width: canvas.width,
      height: canvas.height,
      canvas,
      version: (this.assets.get(id)?.version ?? 0) + 1,
    };
    this.assets.set(id, entry);
    return entry;
  }

  registerBitmap(id: string, bitmap: RawBitmap): ImageAssetEntry {
    const entry: ImageAssetEntry = {
      id,
      width: bitmap.width,
      height: bitmap.height,
      bitmap,
      version: (this.assets.get(id)?.version ?? 0) + 1,
    };
    this.assets.set(id, entry);
    return entry;
  }

  get(id: string): ImageAssetEntry | undefined {
    return this.assets.get(id);
  }

  listIds(): string[] {
    return Array.from(this.assets.keys());
  }

  delete(id: string): void {
    this.assets.delete(id);
  }

  clear(): void {
    this.assets.clear();
  }

  getCanvasAtMip(id: string, level: MipLevel): HTMLCanvasElement | undefined {
    const entry = this.assets.get(id);
    if (!entry?.canvas) return undefined;
    if (level === 1 || Math.max(entry.width, entry.height) <= 512) return entry.canvas;

    entry.mips = entry.mips ?? {};
    const makeDownscaled = (src: HTMLCanvasElement): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(src.width * 0.5));
      c.height = Math.max(1, Math.round(src.height * 0.5));
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, c.width, c.height);
      return c;
    };

    if (!entry.mips[0.5]?.canvas) {
      entry.mips[0.5] = { ...entry.mips[0.5], canvas: makeDownscaled(entry.canvas) };
    }
    if (level === 0.5) return entry.mips[0.5]!.canvas;

    if (!entry.mips[0.25]?.canvas) {
      entry.mips[0.25] = { ...entry.mips[0.25], canvas: makeDownscaled(entry.mips[0.5]!.canvas!) };
    }
    return entry.mips[0.25]!.canvas;
  }

  getBitmapAtMip(id: string, level: MipLevel): RawBitmap | undefined {
    const entry = this.assets.get(id);
    if (!entry) return undefined;
    if (!entry.bitmap && entry.canvas) {
      const ctx = entry.canvas.getContext('2d');
      if (ctx) {
        const img = ctx.getImageData(0, 0, entry.width, entry.height);
        entry.bitmap = { width: entry.width, height: entry.height, data: img.data };
      }
    }
    if (!entry.bitmap) return undefined;
    if (level === 1) return entry.bitmap;

    entry.mips = entry.mips ?? {};
    if (!entry.mips[0.5]?.bitmap) {
      entry.mips[0.5] = { ...entry.mips[0.5], bitmap: downsampleBitmap2x(entry.bitmap) };
    }
    if (level === 0.5) return entry.mips[0.5]!.bitmap;

    if (!entry.mips[0.25]?.bitmap) {
      entry.mips[0.25] = { ...entry.mips[0.25], bitmap: downsampleBitmap2x(entry.mips[0.5]!.bitmap!) };
    }
    return entry.mips[0.25]!.bitmap;
  }

  getMemoryBytes(): number {
    let bytes = 0;
    for (const entry of this.assets.values()) {
      bytes += entry.width * entry.height * 4;
      if (entry.mips?.[0.5]) bytes += Math.ceil((entry.width * entry.height * 4) / 4);
      if (entry.mips?.[0.25]) bytes += Math.ceil((entry.width * entry.height * 4) / 16);
    }
    return bytes;
  }
}
