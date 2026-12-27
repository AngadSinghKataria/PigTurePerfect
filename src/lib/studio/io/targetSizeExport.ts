import { binarySearchTargetSize, encodeQuantizedPng } from '@/lib/engines/compression';
import {
  bitmapToCanvas,
  canvasToBitmap,
  encodePdfFromDataUrl,
  encodeTiff,
} from '@/lib/engines/formats';
import { resampleBitmap, type RawBitmap } from '@/lib/engines/resample';
import { bytesToBlob, canvasToBlob } from '@/lib/download';
import type { AssetStore, TileStore } from '../tileStore';
import type { SerializedBrushPreset, StudioDocument } from '../types';
import { packPigArchive, PIG_ARCHIVE_MIME } from './pigArchive';
import { exportStudioDocumentToPsd } from './psdIo';

export type ProExportFormat = 'png' | 'jpeg' | 'webp' | 'tiff' | 'pdf' | 'psd' | 'pig';

export interface ProExportFormatMeta {
  id: ProExportFormat;
  label: string;
  shortLabel: string;
  ext: string;
  mime: string;
  plainHint: string;
  supportsTransparency: boolean;
  supportsQuality: boolean;
  supportsTargetSize: boolean;
  supportsResize: boolean;
}

export const PRO_EXPORT_FORMATS: ReadonlyArray<ProExportFormatMeta> = [
  {
    id: 'png',
    label: 'PNG (Crisp + Clear Background)',
    shortLabel: 'PNG',
    ext: 'png',
    mime: 'image/png',
    plainHint: 'Best for stickers, logos & transparent backgrounds',
    supportsTransparency: true,
    supportsQuality: true, // palette quantization
    supportsTargetSize: true,
    supportsResize: true,
  },
  {
    id: 'jpeg',
    label: 'JPG (Small Photo)',
    shortLabel: 'JPG',
    ext: 'jpg',
    mime: 'image/jpeg',
    plainHint: 'Great for photos & social uploads (solid background)',
    supportsTransparency: false,
    supportsQuality: true,
    supportsTargetSize: true,
    supportsResize: true,
  },
  {
    id: 'webp',
    label: 'WebP (Tiny Modern Web)',
    shortLabel: 'WebP',
    ext: 'webp',
    mime: 'image/webp',
    plainHint: 'Super small files with optional transparency',
    supportsTransparency: true,
    supportsQuality: true,
    supportsTargetSize: true,
    supportsResize: true,
  },
  {
    id: 'tiff',
    label: 'TIFF (Print Master)',
    shortLabel: 'TIFF',
    ext: 'tif',
    mime: 'image/tiff',
    plainHint: 'Uncompressed print-house quality',
    supportsTransparency: true,
    supportsQuality: false,
    supportsTargetSize: false,
    supportsResize: true,
  },
  {
    id: 'pdf',
    label: 'PDF (Print Page)',
    shortLabel: 'PDF',
    ext: 'pdf',
    mime: 'application/pdf',
    plainHint: 'Ready-to-print page sized to your canvas',
    supportsTransparency: false,
    supportsQuality: false,
    supportsTargetSize: false,
    supportsResize: true,
  },
  {
    id: 'psd',
    label: 'Layered PSD (Photoshop)',
    shortLabel: 'Layered PSD',
    ext: 'psd',
    mime: 'image/vnd.adobe.photoshop',
    plainHint: 'Keeps nested folders, masks, clipping, text & 27 blend modes',
    supportsTransparency: true,
    supportsQuality: false,
    supportsTargetSize: false,
    supportsResize: false,
  },
  {
    id: 'pig',
    label: 'Project File (.pig)',
    shortLabel: 'Project .pig',
    ext: 'pig',
    mime: PIG_ARCHIVE_MIME,
    plainHint: '100% lossless local PigTure Studio project (5–8× smaller than JSON)',
    supportsTransparency: true,
    supportsQuality: false,
    supportsTargetSize: false,
    supportsResize: false,
  },
];

export const TARGET_SIZE_PRESETS_KB: ReadonlyArray<{ label: string; kb: number }> = [
  { label: '100 KB', kb: 100 },
  { label: '200 KB', kb: 200 },
  { label: '500 KB', kb: 500 },
  { label: '1 MB', kb: 1024 },
];

export interface TargetSizeOptimizeOptions {
  format: 'png' | 'jpeg' | 'webp';
  targetBytes: number;
  bitmap: RawBitmap;
  /** Optional browser canvas already containing `bitmap` to avoid redundant allocation. */
  canvas?: HTMLCanvasElement;
  /** Background matte color used for opaque formats like JPEG (default `#FFFFFF`). */
  matteColor?: string;
  /**
   * Optional custom encoder hook (used in headless Node tests or Web Worker bridges)
   * mapping `(format, param)` -> encoded bytes.
   * For `png`, `param` is `colors` (2..256, or 0 for lossless).
   * For `jpeg`/`webp`, `param` is `quality` (0.05..0.98).
   */
  customEncoder?: (
    format: 'png' | 'jpeg' | 'webp',
    param: number
  ) => Promise<Uint8Array>;
}

export interface TargetSizeOptimizeResult {
  bytes: Uint8Array;
  blob?: Blob;
  mime: string;
  sizeBytes: number;
  targetBytes: number;
  hitTarget: boolean;
  iterations: number;
  /** For JPEG/WebP: 0..100 quality %. For PNG: 0 (lossless) or 2..256 palette colors. */
  qualityParam: number;
  qualitySummary: string;
}

function getMimeForRasterFormat(fmt: 'png' | 'jpeg' | 'webp'): string {
  if (fmt === 'jpeg') return 'image/jpeg';
  if (fmt === 'webp') return 'image/webp';
  return 'image/png';
}

function createMattedCanvas(source: HTMLCanvasElement, matteColor: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = source.width;
  c.height = source.height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = matteColor;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0);
  return c;
}

async function encodeRasterCanvasBrowser(
  canvas: HTMLCanvasElement,
  format: 'jpeg' | 'webp',
  quality01: number,
  matteColor: string
): Promise<{ bytes: Uint8Array; blob: Blob }> {
  const targetCanvas = format === 'jpeg' ? createMattedCanvas(canvas, matteColor) : canvas;
  const mime = getMimeForRasterFormat(format);
  const blob = await canvasToBlob(targetCanvas, mime, Math.max(0.05, Math.min(0.98, quality01)));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, blob };
}

/**
 * Resizes a composite bitmap/canvas cleanly to target output dimensions using
 * Lanczos-3 resampling (or high-quality browser scaling).
 */
export function scaleCompositeForExport(
  sourceBitmap: RawBitmap,
  targetWidth: number,
  targetHeight: number
): { bitmap: RawBitmap; canvas?: HTMLCanvasElement } {
  const w = Math.max(1, Math.min(8192, Math.round(targetWidth)));
  const h = Math.max(1, Math.min(8192, Math.round(targetHeight)));
  if (w === sourceBitmap.width && h === sourceBitmap.height) {
    return {
      bitmap: sourceBitmap,
      canvas: typeof document !== 'undefined' ? bitmapToCanvas(sourceBitmap) : undefined,
    };
  }
  const resampled = resampleBitmap(sourceBitmap, w, h, 'lanczos3');
  return {
    bitmap: resampled,
    canvas: typeof document !== 'undefined' ? bitmapToCanvas(resampled) : undefined,
  };
}

/**
 * Binary-search Target File Size optimizer (reusing `binarySearchTargetSize` and
 * `encodeQuantizedPng` from `src/lib/engines/compression.ts`).
 *
 * - For **PNG**: checks lossless first; if over target, binary-searches real UPNG
 *   palette quantization (`2..256` colors) for the richest palette under `targetBytes`.
 * - For **JPEG** & **WebP**: binary-searches encoder quality (`0.08..0.96`) for the
 *   highest visual fidelity under `targetBytes`.
 */
export async function optimizeExportForTargetSize(
  opts: TargetSizeOptimizeOptions
): Promise<TargetSizeOptimizeResult> {
  const targetBytes = Math.max(1024, Math.round(opts.targetBytes));
  const mime = getMimeForRasterFormat(opts.format);
  const matteColor = opts.matteColor ?? '#FFFFFF';

  if (opts.format === 'png') {
    const encodePngAt = async (colors: number): Promise<{ output: Uint8Array; sizeBytes: number }> => {
      const cnum = colors <= 0 ? 0 : Math.max(2, Math.min(256, Math.round(colors)));
      const bytes = opts.customEncoder
        ? await opts.customEncoder('png', cnum)
        : encodeQuantizedPng(opts.bitmap, cnum).bytes;
      return { output: bytes, sizeBytes: bytes.byteLength };
    };

    // Fast path: check full lossless PNG first!
    const lossless = await encodePngAt(0);
    if (lossless.sizeBytes <= targetBytes) {
      return {
        bytes: lossless.output,
        blob: typeof Blob !== 'undefined' ? bytesToBlob(lossless.output, mime) : undefined,
        mime,
        sizeBytes: lossless.sizeBytes,
        targetBytes,
        hitTarget: true,
        iterations: 1,
        qualityParam: 0,
        qualitySummary: 'Lossless PNG (full color)',
      };
    }

    // Binary search UPNG palette quantization from 2..256 colors
    const search = await binarySearchTargetSize<Uint8Array>(
      targetBytes,
      2,
      256,
      async (param) => encodePngAt(Math.round(param)),
      9
    );

    const colorsUsed = Math.max(2, Math.min(256, Math.round(search.parameterUsed)));
    return {
      bytes: search.output,
      blob: typeof Blob !== 'undefined' ? bytesToBlob(search.output, mime) : undefined,
      mime,
      sizeBytes: search.sizeBytes,
      targetBytes,
      hitTarget: search.hitTarget,
      iterations: search.iterations + 1,
      qualityParam: colorsUsed,
      qualitySummary: `${colorsUsed}-color optimized PNG`,
    };
  }

  // JPEG / WebP binary search over quality [0.08 .. 0.96]
  const lossyFormat: 'jpeg' | 'webp' = opts.format;
  const workingCanvas =
    opts.canvas ?? (typeof document !== 'undefined' ? bitmapToCanvas(opts.bitmap) : undefined);

  const encodeLossyAt = async (
    q: number
  ): Promise<{ output: { bytes: Uint8Array; blob?: Blob }; sizeBytes: number }> => {
    const clampedQ = Math.max(0.06, Math.min(0.96, q));
    if (opts.customEncoder) {
      const bytes = await opts.customEncoder(lossyFormat, clampedQ);
      return { output: { bytes }, sizeBytes: bytes.byteLength };
    }
    if (!workingCanvas) {
      throw new Error(`Browser canvas unavailable for ${lossyFormat} encoding`);
    }
    const { bytes, blob } = await encodeRasterCanvasBrowser(
      workingCanvas,
      lossyFormat,
      clampedQ,
      matteColor
    );
    return { output: { bytes, blob }, sizeBytes: bytes.byteLength };
  };

  const search = await binarySearchTargetSize<{ bytes: Uint8Array; blob?: Blob }>(
    targetBytes,
    0.08,
    0.96,
    encodeLossyAt,
    9
  );

  const qualityPct = Math.round(search.parameterUsed * 100);
  return {
    bytes: search.output.bytes,
    blob:
      search.output.blob ??
      (typeof Blob !== 'undefined' ? bytesToBlob(search.output.bytes, mime) : undefined),
    mime,
    sizeBytes: search.sizeBytes,
    targetBytes,
    hitTarget: search.hitTarget,
    iterations: search.iterations,
    qualityParam: qualityPct,
    qualitySummary: `${opts.format.toUpperCase()} at ${qualityPct}% quality`,
  };
}

export interface ProExportBuildRequest {
  format: ProExportFormat;
  doc: StudioDocument;
  tileStore: TileStore;
  assetStore: AssetStore;
  compositeCanvas?: HTMLCanvasElement;
  compositeBitmap?: RawBitmap;
  renderLayerBitmap?: (layerId: string, opts: { ignoreMask: boolean }) => RawBitmap;
  customBrushPresets?: SerializedBrushPreset[];
  colorSwatches?: string[];
  outputWidth?: number;
  outputHeight?: number;
  /** Manual quality: 10..100 for JPEG/WebP; 0 (lossless) or 16..256 colors for PNG. */
  quality?: number;
  /** Enable Target File Size binary-search optimizer (for PNG/JPEG/WebP). */
  fitUnderSizeEnabled?: boolean;
  targetSizeKb?: number;
  matteColor?: string;
}

export interface ProExportBuildResult {
  format: ProExportFormat;
  filename: string;
  mime: string;
  bytes: Uint8Array;
  blob?: Blob;
  sizeBytes: number;
  width: number;
  height: number;
  qualitySummary: string;
  targetSizeResult?: TargetSizeOptimizeResult;
  psdSummary?: {
    layerCount: number;
    groupCount: number;
    maskCount: number;
    textLayerCount: number;
  };
  pigSummary?: {
    assetCount: number;
    tileCount: number;
    fontCount: number;
    lutCount: number;
  };
}

export function buildExportSlug(docName: string): string {
  return (docName || 'pigture-studio')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'pigture-studio';
}

/**
 * Generates any Studio Pro Export output (PNG, JPEG, WebP, TIFF, PDF, Layered PSD,
 * or compact `.pig` Project Archive) with exact byte size and optional Target File Size optimization.
 */
export async function buildProExportOutput(
  req: ProExportBuildRequest
): Promise<ProExportBuildResult> {
  const slug = buildExportSlug(req.doc.name);
  const baseBitmap =
    req.compositeBitmap ??
    (req.compositeCanvas ? canvasToBitmap(req.compositeCanvas) : null);

  if (!baseBitmap) {
    throw new Error('Composite bitmap or canvas is required for export');
  }

  // 1. Compact .pig Project Archive
  if (req.format === 'pig') {
    const packed = await packPigArchive({
      doc: req.doc,
      tileStore: req.tileStore,
      assetStore: req.assetStore,
      customBrushPresets: req.customBrushPresets,
      colorSwatches: req.colorSwatches,
      compositeBitmap: baseBitmap,
    });
    return {
      format: 'pig',
      filename: `${slug}.pig`,
      mime: PIG_ARCHIVE_MIME,
      bytes: packed.bytes,
      blob: typeof Blob !== 'undefined' ? bytesToBlob(packed.bytes, PIG_ARCHIVE_MIME) : undefined,
      sizeBytes: packed.bytes.byteLength,
      width: req.doc.width,
      height: req.doc.height,
      qualitySummary: `Lossless .pig archive (${Object.keys(req.doc.layersById).length} layers)`,
      pigSummary: {
        assetCount: packed.stats.assetCount,
        tileCount: packed.stats.tileCount,
        fontCount: packed.stats.fontCount,
        lutCount: packed.stats.lutCount,
      },
    };
  }

  // 2. Upgraded Layered PSD
  if (req.format === 'psd') {
    const exported = exportStudioDocumentToPsd({
      doc: req.doc,
      tileStore: req.tileStore,
      assetStore: req.assetStore,
      compositeBitmap: baseBitmap,
      renderLayerBitmap: req.renderLayerBitmap,
    });
    const mime = 'image/vnd.adobe.photoshop';
    return {
      format: 'psd',
      filename: `${slug}-layered.psd`,
      mime,
      bytes: exported.bytes,
      blob: typeof Blob !== 'undefined' ? bytesToBlob(exported.bytes, mime) : undefined,
      sizeBytes: exported.bytes.byteLength,
      width: req.doc.width,
      height: req.doc.height,
      qualitySummary: `Layered PSD (${exported.summary.layerCount} layers, ${exported.summary.groupCount} folders)`,
      psdSummary: {
        layerCount: exported.summary.layerCount,
        groupCount: exported.summary.groupCount,
        maskCount: exported.summary.maskCount,
        textLayerCount: exported.summary.textLayerCount,
      },
    };
  }

  // 3. Scaled raster / print formats (PNG, JPEG, WebP, TIFF, PDF)
  const targetW = Math.max(1, Math.round(req.outputWidth ?? req.doc.width));
  const targetH = Math.max(1, Math.round(req.outputHeight ?? req.doc.height));
  const scaled = scaleCompositeForExport(baseBitmap, targetW, targetH);
  const matteColor = req.matteColor ?? '#FFFFFF';

  if (req.format === 'tiff') {
    const bytes = encodeTiff(scaled.bitmap);
    const mime = 'image/tiff';
    return {
      format: 'tiff',
      filename: `${slug}.tif`,
      mime,
      bytes,
      blob: typeof Blob !== 'undefined' ? bytesToBlob(bytes, mime) : undefined,
      sizeBytes: bytes.byteLength,
      width: scaled.bitmap.width,
      height: scaled.bitmap.height,
      qualitySummary: 'Lossless 32-bit Print TIFF',
    };
  }

  if (req.format === 'pdf') {
    const canvas = scaled.canvas ?? bitmapToCanvas(scaled.bitmap);
    const matted = createMattedCanvas(canvas, matteColor);
    const dataUrl = matted.toDataURL('image/png');
    const bytes = encodePdfFromDataUrl(dataUrl, scaled.bitmap.width, scaled.bitmap.height, 'PNG');
    const mime = 'application/pdf';
    return {
      format: 'pdf',
      filename: `${slug}.pdf`,
      mime,
      bytes,
      blob: typeof Blob !== 'undefined' ? bytesToBlob(bytes, mime) : undefined,
      sizeBytes: bytes.byteLength,
      width: scaled.bitmap.width,
      height: scaled.bitmap.height,
      qualitySummary: `Print PDF (${req.doc.dpi || 72} DPI page)`,
    };
  }

  // PNG / JPEG / WebP — with optional Target File Size binary-search optimizer
  if (req.fitUnderSizeEnabled && req.targetSizeKb && req.targetSizeKb > 0) {
    const targetBytes = Math.round(req.targetSizeKb * 1024);
    const optimized = await optimizeExportForTargetSize({
      format: req.format,
      targetBytes,
      bitmap: scaled.bitmap,
      canvas: scaled.canvas,
      matteColor,
    });
    const ext = req.format === 'jpeg' ? 'jpg' : req.format;
    return {
      format: req.format,
      filename: `${slug}.${ext}`,
      mime: optimized.mime,
      bytes: optimized.bytes,
      blob: optimized.blob,
      sizeBytes: optimized.sizeBytes,
      width: scaled.bitmap.width,
      height: scaled.bitmap.height,
      qualitySummary: optimized.qualitySummary,
      targetSizeResult: optimized,
    };
  }

  // Standard manual quality encode
  if (req.format === 'png') {
    const colors = req.quality && req.quality > 0 && req.quality <= 256 ? Math.round(req.quality) : 0;
    const { bytes } = encodeQuantizedPng(scaled.bitmap, colors);
    const mime = 'image/png';
    return {
      format: 'png',
      filename: `${slug}.png`,
      mime,
      bytes,
      blob: typeof Blob !== 'undefined' ? bytesToBlob(bytes, mime) : undefined,
      sizeBytes: bytes.byteLength,
      width: scaled.bitmap.width,
      height: scaled.bitmap.height,
      qualitySummary: colors === 0 ? 'Lossless PNG' : `${colors}-color PNG`,
    };
  }

  const qPct = Math.max(10, Math.min(100, Math.round(req.quality ?? 90)));
  const canvas = scaled.canvas ?? bitmapToCanvas(scaled.bitmap);
  const { bytes, blob } = await encodeRasterCanvasBrowser(canvas, req.format, qPct / 100, matteColor);
  const ext = req.format === 'jpeg' ? 'jpg' : 'webp';
  return {
    format: req.format,
    filename: `${slug}.${ext}`,
    mime: getMimeForRasterFormat(req.format),
    bytes,
    blob,
    sizeBytes: bytes.byteLength,
    width: scaled.bitmap.width,
    height: scaled.bitmap.height,
    qualitySummary: `${req.format.toUpperCase()} at ${qPct}% quality`,
  };
}
