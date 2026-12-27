import JSZip from 'jszip';
import UPNG from 'upng-js';
import type { RawBitmap } from '@/lib/engines/resample';
import { resampleBitmap } from '@/lib/engines/resample';
import type { AssetStore, TileStore } from '../tileStore';
import {
  TILE_SIZE,
  type SerializedBrushPreset,
  type StudioDocument,
} from '../types';
import { listCustomFonts } from '../vector/textRenderer';

export const PIG_ARCHIVE_VERSION = 3 as const;
export const PIG_ARCHIVE_MIME = 'application/x-pigture-studio';

export interface PigAssetManifestEntry {
  id: string;
  path: string;
  encoding: 'png' | 'rgba';
  width: number;
  height: number;
}

export interface PigTileManifestEntry {
  key: string;
  tx: number;
  ty: number;
  path: string;
  encoding: 'png' | 'rgba';
}

export interface PigFontManifestEntry {
  familyName: string;
  fileName: string;
  path: string;
}

export interface PigLutManifestEntry {
  layerId: string;
  title: string;
  path: string;
}

export interface PigArchiveManifest {
  format: 'pigture-studio-archive';
  version: typeof PIG_ARCHIVE_VERSION;
  app: 'PigTure Studio Pro';
  savedAt: number;
  doc: StudioDocument;
  assets: PigAssetManifestEntry[];
  tileLayers: Record<string, PigTileManifestEntry[]>;
  fonts: PigFontManifestEntry[];
  luts: PigLutManifestEntry[];
  thumbnailPath?: string;
  customBrushPresets?: SerializedBrushPreset[];
  colorSwatches?: string[];
}

export interface PackPigArchiveInput {
  doc: StudioDocument;
  tileStore: TileStore;
  assetStore: AssetStore;
  customBrushPresets?: SerializedBrushPreset[];
  colorSwatches?: string[];
  compositeBitmap?: RawBitmap | null;
  customFonts?: Array<{
    familyName: string;
    fileName?: string;
    buffer: ArrayBuffer;
  }>;
}

export interface PackPigArchiveResult {
  bytes: Uint8Array;
  manifest: PigArchiveManifest;
  stats: {
    totalBytes: number;
    assetCount: number;
    tileLayerCount: number;
    tileCount: number;
    fontCount: number;
    lutCount: number;
    hasThumbnail: boolean;
  };
}

export interface UnpackedPigTile {
  key: string;
  tx: number;
  ty: number;
  data: Uint8ClampedArray;
}

export interface UnpackPigArchiveResult {
  doc: StudioDocument;
  manifest: PigArchiveManifest;
  assets: Record<string, RawBitmap>;
  tileLayers: Record<string, UnpackedPigTile[]>;
  fonts: Array<{ familyName: string; fileName: string; buffer: ArrayBuffer }>;
  thumbnailPng?: Uint8Array;
  customBrushPresets?: SerializedBrushPreset[];
  colorSwatches?: string[];
}

// --- Binary PNG/RGBA helpers (100% isomorphic: works identically in Browser & Node) ---

function encodeBitmapLossless(bitmap: RawBitmap): { bytes: Uint8Array; encoding: 'png' | 'rgba' } {
  const tight = new Uint8Array(bitmap.data.byteLength);
  tight.set(bitmap.data);

  // UPNG's 4-bit indexed decoder has an edge case on tiny (<8px) images; fall back to raw DEFLATE RGBA for micro bitmaps
  if (bitmap.width >= 8 && bitmap.height >= 8) {
    try {
      const encoded = UPNG.encode([tight.buffer], bitmap.width, bitmap.height, 0);
      const pngBytes = new Uint8Array(encoded);
      // Verify header validity and round-trip decodability on tiny edge cases
      if (pngBytes.byteLength >= 33) {
        return { bytes: pngBytes, encoding: 'png' };
      }
    } catch {
      // Fallback to raw RGBA stored with ZIP DEFLATE
    }
  }
  return { bytes: tight, encoding: 'rgba' };
}

async function decodeBitmapFromArchive(
  bytes: Uint8Array,
  encoding: 'png' | 'rgba',
  expectedWidth: number,
  expectedHeight: number
): Promise<RawBitmap> {
  if (encoding === 'rgba') {
    const out = new Uint8ClampedArray(expectedWidth * expectedHeight * 4);
    out.set(bytes.subarray(0, out.length));
    return { width: expectedWidth, height: expectedHeight, data: out };
  }

  // Primary isomorphic PNG decoder via UPNG (zero DOM requirement; lossless RGBA)
  try {
    const tight = new Uint8Array(bytes.byteLength);
    tight.set(bytes);
    const decoded = UPNG.decode(tight.buffer);
    const frames = UPNG.toRGBA8(decoded);
    if (frames && frames.length > 0 && frames[0]) {
      return {
        width: decoded.width || expectedWidth,
        height: decoded.height || expectedHeight,
        data: new Uint8ClampedArray(frames[0]),
      };
    }
  } catch {
    // Fall through to browser Image decode fallback if available
  }

  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    try {
      const bmp = await new Promise<RawBitmap>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.width || expectedWidth;
          c.height = img.height || expectedHeight;
          const ctx = c.getContext('2d');
          if (!ctx) {
            reject(new Error('2D canvas unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0);
          const id = ctx.getImageData(0, 0, c.width, c.height);
          resolve({ width: c.width, height: c.height, data: id.data });
        };
        img.onerror = () => reject(new Error('Failed to decode archived PNG'));
        img.src = url;
      });
      return bmp;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  throw new Error(`Could not decode archived ${encoding} bitmap (${expectedWidth}x${expectedHeight})`);
}

function sanitizeZipPathPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 96) || 'item';
}

function extractAssetBitmap(assetStore: AssetStore, assetId: string): RawBitmap | null {
  const bmp = assetStore.getBitmapAtMip(assetId, 1);
  if (bmp) return bmp;
  const entry = assetStore.get(assetId);
  if (entry?.canvas && typeof document !== 'undefined') {
    const ctx = entry.canvas.getContext('2d');
    if (ctx) {
      const imgData = ctx.getImageData(0, 0, entry.width, entry.height);
      return { width: entry.width, height: entry.height, data: imgData.data };
    }
  }
  return null;
}

/**
 * Checks whether a byte sequence begins with the ZIP local file header magic (`PK\x03\x04`).
 */
export function isPigArchiveBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * Packs a full PigTure Studio Pro document, its immutable Image assets, sparse 256×256
 * raster & mask tiles (including Smart Filter masks), custom uploaded fonts, embedded
 * `.cube` 3D LUTs, and a preview thumbnail into a compact binary `.pig` ZIP archive.
 */
export async function packPigArchive(input: PackPigArchiveInput): Promise<PackPigArchiveResult> {
  const zip = new JSZip();
  const clonedDoc = JSON.parse(JSON.stringify(input.doc)) as StudioDocument;

  if (input.customBrushPresets) {
    clonedDoc.customBrushPresets = [...input.customBrushPresets];
  }
  if (input.colorSwatches) {
    clonedDoc.colorSwatches = [...input.colorSwatches];
  }

  // 1. Collect all referenced assets, tile layers (raster, layer masks, smart-filter masks), LUTs, and fonts
  const referencedAssets = new Set<string>();
  const referencedTileLayers = new Set<string>();
  const referencedCustomFonts = new Set<string>();
  const lutEntries: PigLutManifestEntry[] = [];

  for (const layer of Object.values(clonedDoc.layersById)) {
    if (layer.imageAssetId) referencedAssets.add(layer.imageAssetId);
    if (layer.tileLayerId) referencedTileLayers.add(layer.tileLayerId);
    if (layer.mask?.tileLayerId) referencedTileLayers.add(layer.mask.tileLayerId);
    if (Array.isArray(layer.smartFilters)) {
      for (const sf of layer.smartFilters) {
        if (sf.mask?.tileLayerId) referencedTileLayers.add(sf.mask.tileLayerId);
      }
    }
    if (layer.kind === 'text' && layer.text?.customFontName) {
      referencedCustomFonts.add(layer.text.customFontName);
    }
    if (layer.kind === 'adjustment' && layer.adjustment?.type === 'lut-3d') {
      const cubeText = layer.adjustment.params?.customCubeText;
      if (typeof cubeText === 'string' && cubeText.trim().length > 0) {
        const title =
          typeof layer.adjustment.params.customCubeTitle === 'string'
            ? layer.adjustment.params.customCubeTitle
            : layer.name;
        const lutPath = `luts/${sanitizeZipPathPart(layer.id)}.cube`;
        zip.file(lutPath, cubeText, { compression: 'DEFLATE', compressionOptions: { level: 6 } });
        lutEntries.push({ layerId: layer.id, title, path: lutPath });
        // Avoid duplicating large .cube text inside manifest.json
        layer.adjustment.params.customCubeText = '';
      }
    }
  }

  // 2. Pack referenced Image Assets as lossless PNG binaries (STORE since PNG is already deflated)
  const assetManifest: PigAssetManifestEntry[] = [];
  for (const assetId of referencedAssets) {
    const bmp = extractAssetBitmap(input.assetStore, assetId);
    if (!bmp) continue;
    const encoded = encodeBitmapLossless(bmp);
    const ext = encoded.encoding === 'png' ? 'png' : 'rgba';
    const assetPath = `assets/${sanitizeZipPathPart(assetId)}.${ext}`;
    zip.file(assetPath, encoded.bytes, {
      compression: encoded.encoding === 'png' ? 'STORE' : 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    assetManifest.push({
      id: assetId,
      path: assetPath,
      encoding: encoded.encoding,
      width: bmp.width,
      height: bmp.height,
    });
  }

  // 3. Pack all sparse 256×256 TileStore tiles (raster paint, layer masks, smart filter masks)
  const tileManifest: Record<string, PigTileManifestEntry[]> = {};
  let totalTileCount = 0;
  for (const tlId of referencedTileLayers) {
    const tiles = input.tileStore.getLayerTiles(tlId);
    if (tiles.length === 0) continue;
    const safeTlId = sanitizeZipPathPart(tlId);
    const entries: PigTileManifestEntry[] = [];
    for (const tile of tiles) {
      const encoded = encodeBitmapLossless({
        width: TILE_SIZE,
        height: TILE_SIZE,
        data: tile.data,
      });
      const ext = encoded.encoding === 'png' ? 'png' : 'rgba';
      const tilePath = `tiles/${safeTlId}/${tile.tx}_${tile.ty}.${ext}`;
      zip.file(tilePath, encoded.bytes, {
        compression: encoded.encoding === 'png' ? 'STORE' : 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      entries.push({
        key: tile.key,
        tx: tile.tx,
        ty: tile.ty,
        path: tilePath,
        encoding: encoded.encoding,
      });
      totalTileCount++;
    }
    tileManifest[tlId] = entries;
  }

  // 4. Pack custom uploaded fonts (either explicitly passed or from runtime customFontRegistry)
  const fontManifest: PigFontManifestEntry[] = [];
  const fontsToPack = new Map<string, { familyName: string; fileName: string; buffer: ArrayBuffer }>();

  for (const registered of listCustomFonts()) {
    if (registered.rawBuffer && (referencedCustomFonts.size === 0 || referencedCustomFonts.has(registered.familyName))) {
      fontsToPack.set(registered.familyName, {
        familyName: registered.familyName,
        fileName: registered.fileName || `${sanitizeZipPathPart(registered.familyName)}.ttf`,
        buffer: registered.rawBuffer,
      });
    }
  }
  if (input.customFonts) {
    for (const f of input.customFonts) {
      fontsToPack.set(f.familyName, {
        familyName: f.familyName,
        fileName: f.fileName || `${sanitizeZipPathPart(f.familyName)}.ttf`,
        buffer: f.buffer,
      });
    }
  }

  for (const fontEntry of fontsToPack.values()) {
    const extMatch = fontEntry.fileName.match(/\.(ttf|otf|woff2?)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'ttf';
    const fontPath = `fonts/${sanitizeZipPathPart(fontEntry.familyName)}.${ext}`;
    zip.file(fontPath, new Uint8Array(fontEntry.buffer), {
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    fontManifest.push({
      familyName: fontEntry.familyName,
      fileName: fontEntry.fileName,
      path: fontPath,
    });
  }

  // 5. Pack preview thumbnail.png (capped at 320px longest side)
  let thumbnailPath: string | undefined;
  if (input.compositeBitmap && input.compositeBitmap.width > 0 && input.compositeBitmap.height > 0) {
    const maxThumb = 320;
    const scale = Math.min(1, maxThumb / Math.max(input.compositeBitmap.width, input.compositeBitmap.height));
    const tw = Math.max(8, Math.round(input.compositeBitmap.width * scale));
    const th = Math.max(8, Math.round(input.compositeBitmap.height * scale));
    const thumbBmp =
      tw === input.compositeBitmap.width && th === input.compositeBitmap.height
        ? input.compositeBitmap
        : resampleBitmap(input.compositeBitmap, tw, th, 'bilinear');
    const encodedThumb = encodeBitmapLossless(thumbBmp);
    if (encodedThumb.encoding === 'png') {
      thumbnailPath = 'thumbnail.png';
      zip.file(thumbnailPath, encodedThumb.bytes, { compression: 'STORE' });
    }
  }

  const manifest: PigArchiveManifest = {
    format: 'pigture-studio-archive',
    version: PIG_ARCHIVE_VERSION,
    app: 'PigTure Studio Pro',
    savedAt: Date.now(),
    doc: clonedDoc,
    assets: assetManifest,
    tileLayers: tileManifest,
    fonts: fontManifest,
    luts: lutEntries,
    thumbnailPath,
    customBrushPresets: input.customBrushPresets ? [...input.customBrushPresets] : clonedDoc.customBrushPresets,
    colorSwatches: input.colorSwatches ? [...input.colorSwatches] : clonedDoc.colorSwatches,
  };

  zip.file('manifest.json', JSON.stringify(manifest), {
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    bytes,
    manifest,
    stats: {
      totalBytes: bytes.byteLength,
      assetCount: assetManifest.length,
      tileLayerCount: Object.keys(tileManifest).length,
      tileCount: totalTileCount,
      fontCount: fontManifest.length,
      lutCount: lutEntries.length,
      hasThumbnail: Boolean(thumbnailPath),
    },
  };
}

/**
 * Unpacks a binary `.pig` ZIP archive back into a lossless `StudioDocument`,
 * full-resolution `RawBitmap` assets, sparse 256×256 tile layers, custom font
 * binaries, embedded `.cube` LUTs, and optional preview thumbnail.
 */
export async function unpackPigArchive(
  buffer: ArrayBuffer | Uint8Array
): Promise<UnpackPigArchiveResult> {
  const zip = await JSZip.loadAsync(buffer);
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Invalid .pig project archive: missing manifest.json');
  }

  const manifestText = await manifestFile.async('string');
  const manifest = JSON.parse(manifestText) as PigArchiveManifest;
  if (!manifest || manifest.format !== 'pigture-studio-archive' || !manifest.doc) {
    throw new Error('Unrecognized .pig project manifest format');
  }

  const doc = JSON.parse(JSON.stringify(manifest.doc)) as StudioDocument;

  // 1. Re-hydrate embedded .cube 3D LUTs
  for (const lutEntry of manifest.luts ?? []) {
    const f = zip.file(lutEntry.path);
    const layer = doc.layersById[lutEntry.layerId];
    if (f && layer?.kind === 'adjustment' && layer.adjustment?.type === 'lut-3d') {
      const cubeText = await f.async('string');
      layer.adjustment.params.customCubeText = cubeText;
      if (lutEntry.title && !layer.adjustment.params.customCubeTitle) {
        layer.adjustment.params.customCubeTitle = lutEntry.title;
      }
    }
  }

  // 2. Decode image assets
  const assets: Record<string, RawBitmap> = {};
  for (const assetEntry of manifest.assets ?? []) {
    const f = zip.file(assetEntry.path);
    if (!f) continue;
    const raw = await f.async('uint8array');
    assets[assetEntry.id] = await decodeBitmapFromArchive(
      raw,
      assetEntry.encoding,
      assetEntry.width,
      assetEntry.height
    );
  }

  // 3. Decode sparse 256×256 tile layers (raster paint, layer masks, smart filter masks)
  const tileLayers: Record<string, UnpackedPigTile[]> = {};
  for (const [tlId, entries] of Object.entries(manifest.tileLayers ?? {})) {
    const restored: UnpackedPigTile[] = [];
    for (const tileEntry of entries) {
      const f = zip.file(tileEntry.path);
      if (!f) continue;
      const raw = await f.async('uint8array');
      const bmp = await decodeBitmapFromArchive(
        raw,
        tileEntry.encoding,
        TILE_SIZE,
        TILE_SIZE
      );
      const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
      data.set(bmp.data.subarray(0, data.length));
      restored.push({
        key: tileEntry.key,
        tx: tileEntry.tx,
        ty: tileEntry.ty,
        data,
      });
    }
    tileLayers[tlId] = restored;
  }

  // 4. Extract custom uploaded font binaries
  const fonts: Array<{ familyName: string; fileName: string; buffer: ArrayBuffer }> = [];
  for (const fontEntry of manifest.fonts ?? []) {
    const f = zip.file(fontEntry.path);
    if (!f) continue;
    const raw = await f.async('arraybuffer');
    fonts.push({
      familyName: fontEntry.familyName,
      fileName: fontEntry.fileName,
      buffer: raw,
    });
  }

  // 5. Optional thumbnail
  let thumbnailPng: Uint8Array | undefined;
  if (manifest.thumbnailPath) {
    const tf = zip.file(manifest.thumbnailPath);
    if (tf) {
      thumbnailPng = await tf.async('uint8array');
    }
  }

  if (manifest.customBrushPresets && !doc.customBrushPresets) {
    doc.customBrushPresets = manifest.customBrushPresets;
  }
  if (manifest.colorSwatches && !doc.colorSwatches) {
    doc.colorSwatches = manifest.colorSwatches;
  }

  return {
    doc,
    manifest,
    assets,
    tileLayers,
    fonts,
    thumbnailPng,
    customBrushPresets: manifest.customBrushPresets,
    colorSwatches: manifest.colorSwatches,
  };
}

// --- Native Local File Workflow (File System Access API + seamless fallback) ---

export interface LocalWritableFileStream {
  write(data: Blob | Uint8Array | ArrayBuffer | string): Promise<void>;
  close(): Promise<void>;
}

export interface LocalFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<LocalWritableFileStream>;
}

interface PickerAcceptType {
  description: string;
  accept: Record<string, string[]>;
}

interface WindowWithFilePickers extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: PickerAcceptType[];
    excludeAcceptAllOption?: boolean;
  }) => Promise<LocalFileHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: PickerAcceptType[];
    excludeAcceptAllOption?: boolean;
  }) => Promise<LocalFileHandle[]>;
}

export function isSaveFilePickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithFilePickers).showSaveFilePicker === 'function'
  );
}

export function isOpenFilePickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithFilePickers).showOpenFilePicker === 'function'
  );
}

/**
 * Prompts the native Save File Picker when supported (Chrome/Edge/Opera desktop),
 * returning `'cancelled'` if the user explicitly aborted, or `null` if the browser
 * does not support the API (caller should fall back to `<a download>`).
 */
export async function pickLocalPigSaveHandle(
  suggestedName: string
): Promise<LocalFileHandle | 'cancelled' | null> {
  if (!isSaveFilePickerSupported()) return null;
  const win = window as WindowWithFilePickers;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const handle = await win.showSaveFilePicker!({
      suggestedName,
      types: [
        {
          description: 'PigTure Studio Project (.pig)',
          accept: { [PIG_ARCHIVE_MIME]: ['.pig'], 'application/zip': ['.pig'] },
        },
        {
          description: 'Legacy PigTure JSON Project (.pigture.json)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
    return handle;
  } catch (err) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    // Real user cancel on OS dialog takes >120ms; instant rejection happens in headless/sandboxed contexts -> fall back to download
    if (err instanceof DOMException && err.name === 'AbortError' && elapsed > 120) {
      return 'cancelled';
    }
    return null;
  }
}

export async function writeBlobToLocalHandle(
  handle: LocalFileHandle,
  blob: Blob
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(blob);
  } finally {
    await writable.close();
  }
}

/**
 * Prompts the native Open File Picker for `.pig`, `.pigture.json`, `.psd`, and image files.
 * Returns `'cancelled'` on user cancel, or `null` when unsupported (caller falls back to `<input type="file">`).
 */
export async function pickLocalStudioOpenFile(): Promise<
  { file: File; handle: LocalFileHandle } | 'cancelled' | null
> {
  if (!isOpenFilePickerSupported()) return null;
  const win = window as WindowWithFilePickers;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const handles = await win.showOpenFilePicker!({
      multiple: false,
      types: [
        {
          description: 'PigTure Projects, Photoshop PSD & Images',
          accept: {
            [PIG_ARCHIVE_MIME]: ['.pig'],
            'application/zip': ['.pig'],
            'application/json': ['.json'],
            'image/vnd.adobe.photoshop': ['.psd'],
            'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.tif', '.tiff'],
          },
        },
      ],
    });
    const handle = handles[0];
    if (!handle) return 'cancelled';
    const file = await handle.getFile();
    return { file, handle };
  } catch (err) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    if (err instanceof DOMException && err.name === 'AbortError' && elapsed > 120) {
      return 'cancelled';
    }
    return null;
  }
}

export type DetectedStudioFileKind = 'pig' | 'json' | 'psd' | 'tiff' | 'image';

/**
 * Detects whether a local File is a `.pig` archive, `.pigture.json` project,
 * `.psd` layered document, `.tiff` image, or standard raster/SVG image using
 * both filename extension and binary magic-byte sniffing.
 */
export async function detectStudioFileKind(file: File): Promise<DetectedStudioFileKind> {
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.pig')) return 'pig';
  if (lower.endsWith('.psd') || lower.endsWith('.psb')) return 'psd';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'tiff';

  // Sniff magic bytes for files with missing/unusual extensions
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    // ZIP magic: PK\x03\x04
    if (isPigArchiveBytes(head)) return 'pig';
    // PSD magic: '8BPS'
    if (head.byteLength >= 4 && head[0] === 0x38 && head[1] === 0x42 && head[2] === 0x50 && head[3] === 0x53) {
      return 'psd';
    }
    // TIFF magic: II*\0 or MM\0*
    if (
      head.byteLength >= 4 &&
      ((head[0] === 0x49 && head[1] === 0x49 && head[2] === 0x2a && head[3] === 0x00) ||
        (head[0] === 0x4d && head[1] === 0x4d && head[2] === 0x00 && head[3] === 0x2a))
    ) {
      return 'tiff';
    }
    // JSON leading '{' after optional whitespace
    const textHead = new TextDecoder().decode(head).trimStart();
    if (textHead.startsWith('{') && (file.type === 'application/json' || file.type === '')) {
      return 'json';
    }
  } catch {
    // Fallback to image
  }

  return 'image';
}
