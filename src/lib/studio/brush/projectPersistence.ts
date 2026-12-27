import type { TileStore } from '../tileStore';
import type { SerializedBrushPreset, StudioDocument } from '../types';
import { base64ToUint8, uint8ToBase64 } from './brushPresets';

export interface SerializedSparseTile {
  key: string;
  tx: number;
  ty: number;
  rgbaBase64: string;
}

export interface SerializedPhase5Project {
  version: 2;
  app: 'PigTure Studio Pro';
  doc: StudioDocument;
  assets: Record<string, string>;
  tileLayers: Record<string, string>; // PNG data URLs (browser)
  sparseTileLayers?: Record<string, SerializedSparseTile[]>; // Lossless pure-JS fallback
  customBrushPresets?: SerializedBrushPreset[];
  colorSwatches?: string[];
}

/**
 * Serializes every sparse 256×256 TileStore layer referenced by `doc` into a
 * lossless pure-JS base64 tile map so project save/load works identically in
 * browser and headless Node environments.
 */
export function serializeReferencedSparseTiles(
  doc: StudioDocument,
  tileStore: TileStore
): Record<string, SerializedSparseTile[]> {
  const referenced = new Set<string>();
  for (const layer of Object.values(doc.layersById)) {
    if (layer.tileLayerId) referenced.add(layer.tileLayerId);
    if (layer.mask?.tileLayerId) referenced.add(layer.mask.tileLayerId);
    if (Array.isArray(layer.smartFilters)) {
      for (const sf of layer.smartFilters) {
        if (sf.mask?.tileLayerId) referenced.add(sf.mask.tileLayerId);
      }
    }
  }
  const out: Record<string, SerializedSparseTile[]> = {};
  for (const tlId of referenced) {
    const tiles = tileStore.getLayerTiles(tlId);
    if (tiles.length === 0) continue;
    out[tlId] = tiles.map((t) => ({
      key: t.key,
      tx: t.tx,
      ty: t.ty,
      rgbaBase64: uint8ToBase64(new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength)),
    }));
  }
  return out;
}

/**
 * Restores sparse 256×256 TileStore layers from a serialized sparse tile map.
 */
export function restoreSparseTiles(
  sparseTileLayers: Record<string, SerializedSparseTile[]> | undefined,
  tileStore: TileStore
): void {
  if (!sparseTileLayers) return;
  for (const [tlId, tiles] of Object.entries(sparseTileLayers)) {
    tileStore.createLayer(tlId);
    for (const t of tiles) {
      const entry = tileStore.getOrCreateTile(tlId, t.tx, t.ty);
      const decoded = base64ToUint8(t.rgbaBase64);
      entry.data.set(decoded.subarray(0, entry.data.length));
      entry.version += 1;
    }
  }
}
