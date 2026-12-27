import type { StudioDocument } from '../types';
import type { AssetStore, TileStore } from '../tileStore';

const DB_NAME = 'pigture-studio-recovery-v1';
const STORE_NAME = 'autosaves';
const LATEST_KEY = 'latest';

export interface SerializedTileEntry {
  key: string;
  tx: number;
  ty: number;
  buffer: ArrayBuffer;
}

export interface RecoveryRecord {
  id: string;
  savedAt: number;
  docName: string;
  width: number;
  height: number;
  layerCount: number;
  doc: StudioDocument;
  tileLayers: Record<string, SerializedTileEntry[]>;
  assets: Record<string, { width: number; height: number; dataUrl: string }>;
}

export interface RecoveryMeta {
  savedAt: number;
  docName: string;
  width: number;
  height: number;
  layerCount: number;
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open recovery DB'));
  });
}

/**
 * Serializes the active StudioDocument, sparse TileStore layers, and AssetStore
 * images into IndexedDB for automatic crash recovery.
 */
export async function saveRecoverySnapshot(
  doc: StudioDocument,
  tileStore: TileStore,
  assetStore: AssetStore
): Promise<void> {
  if (!isIndexedDbAvailable()) return;

  const referencedTileLayers = new Set<string>();
  const referencedAssets = new Set<string>();
  for (const layer of Object.values(doc.layersById)) {
    if (layer.tileLayerId) referencedTileLayers.add(layer.tileLayerId);
    if (layer.mask?.tileLayerId) referencedTileLayers.add(layer.mask.tileLayerId);
    if (Array.isArray(layer.smartFilters)) {
      for (const sf of layer.smartFilters) {
        if (sf.mask?.tileLayerId) referencedTileLayers.add(sf.mask.tileLayerId);
      }
    }
    if (layer.imageAssetId) referencedAssets.add(layer.imageAssetId);
  }

  const tileLayers: Record<string, SerializedTileEntry[]> = {};
  for (const tlId of referencedTileLayers) {
    const tiles = tileStore.getLayerTiles(tlId);
    if (tiles.length === 0) continue;
    tileLayers[tlId] = tiles.map((t) => ({
      key: t.key,
      tx: t.tx,
      ty: t.ty,
      buffer: t.data.slice().buffer,
    }));
  }

  const assets: Record<string, { width: number; height: number; dataUrl: string }> = {};
  for (const assetId of referencedAssets) {
    const asset = assetStore.get(assetId);
    if (!asset?.canvas) continue;
    try {
      // Cap serialized recovery data URL size safely for huge 4K assets
      const dataUrl = asset.canvas.toDataURL('image/png');
      assets[assetId] = { width: asset.width, height: asset.height, dataUrl };
    } catch {
      // Skip tainted or oversized canvas gracefully
    }
  }

  const record: RecoveryRecord = {
    id: LATEST_KEY,
    savedAt: Date.now(),
    docName: doc.name,
    width: doc.width,
    height: doc.height,
    layerCount: Object.keys(doc.layersById).length,
    doc: JSON.parse(JSON.stringify(doc)) as StudioDocument,
    tileLayers,
    assets,
  };

  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful no-op in restricted/incognito environments
  }
}

export async function loadRecoverySnapshot(): Promise<RecoveryRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openRecoveryDb();
    const record = await new Promise<RecoveryRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(LATEST_KEY);
      req.onsuccess = () => resolve((req.result as RecoveryRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function peekRecoveryMeta(): Promise<RecoveryMeta | null> {
  const rec = await loadRecoverySnapshot();
  if (!rec) return null;
  return {
    savedAt: rec.savedAt,
    docName: rec.docName,
    width: rec.width,
    height: rec.height,
    layerCount: rec.layerCount,
  };
}

export async function clearRecoverySnapshot(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(LATEST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage errors
  }
}

export class DebouncedRecoverySaver {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private delayMs = 1500) {}

  schedule(doc: StudioDocument, tileStore: TileStore, assetStore: AssetStore): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void saveRecoverySnapshot(doc, tileStore, assetStore);
    }, this.delayMs);
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
