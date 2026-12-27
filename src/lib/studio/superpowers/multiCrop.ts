import JSZip from 'jszip';
import type { RawBitmap } from '@/lib/engines/resample';
import { docToScreen, type CameraState } from '../camera';
import type { MultiCropFocalPoint, Rect, SafeZoneOverlayId } from '../types';

export type MultiCropRatioId = Exclude<SafeZoneOverlayId, 'none'>;

export interface SafeZoneDangerBox {
  label: string;
  /** Normalized 0..1 coordinates inside the crop frame */
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface MultiCropPreset {
  id: MultiCropRatioId;
  name: string;
  shortName: string;
  platformHint: string;
  aspectLabel: string;
  targetWidth: number;
  targetHeight: number;
  /** Safe content rectangle (normalized 0..1 inside crop frame) */
  safeRect: { x: number; y: number; w: number; h: number };
  /** Unsafe UI / bleed zones (normalized 0..1 inside crop frame) */
  unsafeZones: SafeZoneDangerBox[];
  /** Optional inner guide (e.g. 1:1 grid preview inside 4:5 or trim line inside print bleed) */
  extraGuide?: {
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    shape?: 'rect' | 'circle';
    color: string;
  };
  isPrintBleed?: boolean;
}

export const MULTI_CROP_PRESETS: ReadonlyArray<MultiCropPreset> = [
  {
    id: 'reels-9x16',
    name: 'Reels / TikTok / Shorts',
    shortName: '9:16 Reels',
    platformHint: 'Shows top tabs, bottom caption bar & right-side Like/Share buttons',
    aspectLabel: '9:16',
    targetWidth: 1080,
    targetHeight: 1920,
    safeRect: { x: 0.05, y: 0.13, w: 0.78, h: 0.62 },
    unsafeZones: [
      { label: 'Top UI Bar', x: 0, y: 0, w: 1, h: 0.13, color: 'rgba(255, 84, 112, 0.28)' },
      { label: 'Captions & Nav', x: 0, y: 0.75, w: 1, h: 0.25, color: 'rgba(255, 84, 112, 0.30)' },
      { label: 'Like / Share', x: 0.83, y: 0.42, w: 0.17, h: 0.33, color: 'rgba(251, 146, 60, 0.32)' },
    ],
  },
  {
    id: 'ig-4x5',
    name: 'Instagram Feed Portrait',
    shortName: '4:5 IG',
    platformHint: 'Best feed height + dotted 1:1 profile-grid center preview',
    aspectLabel: '4:5',
    targetWidth: 1080,
    targetHeight: 1350,
    safeRect: { x: 0.06, y: 0.06, w: 0.88, h: 0.88 },
    unsafeZones: [
      { label: 'Top Edge', x: 0, y: 0, w: 1, h: 0.06, color: 'rgba(251, 146, 60, 0.20)' },
      { label: 'Bottom Edge', x: 0, y: 0.94, w: 1, h: 0.06, color: 'rgba(251, 146, 60, 0.20)' },
    ],
    extraGuide: {
      label: '1:1 Grid Center',
      x: 0,
      y: 0.1,
      w: 1,
      h: 0.8,
      shape: 'rect',
      color: '#38BDF8',
    },
  },
  {
    id: 'ig-1x1',
    name: 'Square Social Post',
    shortName: '1:1 Square',
    platformHint: 'Universal square post with circular profile avatar preview',
    aspectLabel: '1:1',
    targetWidth: 1080,
    targetHeight: 1080,
    safeRect: { x: 0.06, y: 0.06, w: 0.88, h: 0.88 },
    unsafeZones: [],
    extraGuide: {
      label: 'Avatar Circle',
      x: 0.06,
      y: 0.06,
      w: 0.88,
      h: 0.88,
      shape: 'circle',
      color: '#38BDF8',
    },
  },
  {
    id: 'yt-16x9',
    name: 'YouTube Thumbnail',
    shortName: '16:9 YouTube',
    platformHint: 'Marks the bottom-right timestamp badge so your text never gets covered',
    aspectLabel: '16:9',
    targetWidth: 1280,
    targetHeight: 720,
    safeRect: { x: 0.05, y: 0.06, w: 0.9, h: 0.88 },
    unsafeZones: [
      { label: '12:34 Time', x: 0.82, y: 0.82, w: 0.16, h: 0.14, color: 'rgba(255, 84, 112, 0.42)' },
    ],
  },
  {
    id: 'print-bleed',
    name: 'Print Bleed (3mm + Trim Safe)',
    shortName: 'Print Bleed',
    platformHint: '3mm outer cut bleed + cyan trim line + inner keep-text-safe margin (300 DPI)',
    aspectLabel: '300 DPI',
    targetWidth: 1800,
    targetHeight: 1200,
    safeRect: { x: 0.06, y: 0.08, w: 0.88, h: 0.84 },
    unsafeZones: [
      { label: '3mm Bleed', x: 0, y: 0, w: 1, h: 0.03, color: 'rgba(239, 68, 68, 0.30)' },
      { label: '3mm Bleed', x: 0, y: 0.97, w: 1, h: 0.03, color: 'rgba(239, 68, 68, 0.30)' },
      { label: '', x: 0, y: 0.03, w: 0.022, h: 0.94, color: 'rgba(239, 68, 68, 0.30)' },
      { label: '', x: 0.978, y: 0.03, w: 0.022, h: 0.94, color: 'rgba(239, 68, 68, 0.30)' },
    ],
    extraGuide: {
      label: 'Trim Line',
      x: 0.022,
      y: 0.03,
      w: 0.956,
      h: 0.94,
      shape: 'rect',
      color: '#06B6D4',
    },
    isPrintBleed: true,
  },
];

export function getMultiCropPreset(id: SafeZoneOverlayId): MultiCropPreset | null {
  if (id === 'none') return null;
  return MULTI_CROP_PRESETS.find((p) => p.id === id) ?? null;
}

export function getDefaultFocalPoint(): MultiCropFocalPoint {
  return { x: 0.5, y: 0.5 };
}

/**
 * Computes the largest source-image crop rectangle matching `targetW / targetH`,
 * centered on the normalized `focal` point (`0..1`) and clamped strictly inside
 * `[0, srcW] × [0, srcH]` so exported crops never contain empty margins.
 */
export function computeFocalCropRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  focal: MultiCropFocalPoint = { x: 0.5, y: 0.5 }
): Rect {
  const sw = Math.max(1, srcW);
  const sh = Math.max(1, srcH);
  const targetAspect = Math.max(0.05, targetW / Math.max(1, targetH));
  const srcAspect = sw / sh;

  let cropW: number;
  let cropH: number;
  if (srcAspect > targetAspect) {
    // Source is wider than target -> fit height, pan horizontally
    cropH = sh;
    cropW = Math.min(sw, sh * targetAspect);
  } else {
    // Source is taller than target -> fit width, pan vertically
    cropW = sw;
    cropH = Math.min(sh, sw / targetAspect);
  }

  const fx = Math.max(0, Math.min(1, focal.x));
  const fy = Math.max(0, Math.min(1, focal.y));

  let x = fx * sw - cropW * 0.5;
  let y = fy * sh - cropH * 0.5;

  x = Math.max(0, Math.min(sw - cropW, x));
  y = Math.max(0, Math.min(sh - cropH, y));

  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.max(1, Math.round(cropW)),
    h: Math.max(1, Math.round(cropH)),
  };
}

/**
 * Renders the active Social or Print Safe-Zone overlay directly onto the live
 * Studio 60fps overlay canvas, including dimmed outside-crop mask, unsafe UI zones,
 * mint-green safe content frame, optional trim/grid guides, and the focal crosshair.
 */
export function drawSafeZoneOverlay(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  docW: number,
  docH: number,
  overlayId: SafeZoneOverlayId,
  focal: MultiCropFocalPoint = { x: 0.5, y: 0.5 }
): void {
  const preset = getMultiCropPreset(overlayId);
  if (!preset) return;

  const targetW = preset.isPrintBleed ? docW : preset.targetWidth;
  const targetH = preset.isPrintBleed ? docH : preset.targetHeight;
  const crop = computeFocalCropRect(docW, docH, targetW, targetH, focal);

  const docTl = docToScreen(cam, 0, 0);
  const docSw = docW * cam.zoom;
  const docSh = docH * cam.zoom;

  const cropTl = docToScreen(cam, crop.x, crop.y);
  const cw = crop.w * cam.zoom;
  const ch = crop.h * cam.zoom;

  ctx.save();

  // 1. Dimmed vignette outside the ratio crop frame (within document bounds)
  ctx.fillStyle = 'rgba(26, 14, 10, 0.48)';
  ctx.beginPath();
  ctx.rect(docTl.x, docTl.y, docSw, docSh);
  ctx.rect(cropTl.x + cw, cropTl.y, -cw, ch); // Counter-clockwise hole
  ctx.fill('evenodd');

  // 2. Unsafe UI / Bleed zones inside crop frame
  for (const z of preset.unsafeZones) {
    const zx = cropTl.x + z.x * cw;
    const zy = cropTl.y + z.y * ch;
    const zw = z.w * cw;
    const zh = z.h * ch;
    ctx.fillStyle = z.color;
    ctx.fillRect(zx, zy, zw, zh);
    if (z.label && zw > 36 && zh > 14) {
      ctx.font = '800 9px "Fredoka", sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(z.label, zx + zw * 0.5, zy + zh * 0.5);
    }
  }

  // 3. Optional extra guide (Trim Line / 1:1 Grid Center / Avatar Circle)
  if (preset.extraGuide) {
    const g = preset.extraGuide;
    const gx = cropTl.x + g.x * cw;
    const gy = cropTl.y + g.y * ch;
    const gw = g.w * cw;
    const gh = g.h * ch;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = 1.6;
    ctx.setLineDash(preset.isPrintBleed ? [] : [5, 4]);
    if (g.shape === 'circle') {
      ctx.beginPath();
      ctx.ellipse(gx + gw * 0.5, gy + gh * 0.5, gw * 0.5, gh * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(gx, gy, gw, gh);
    }
    ctx.setLineDash([]);
    if (gw > 60) {
      ctx.font = '800 9px "Fredoka", sans-serif';
      ctx.fillStyle = g.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(g.label, gx + 5, gy + 4);
    }
  }

  // 4. Safe content frame (crisp mint green dashed rectangle)
  const sx = cropTl.x + preset.safeRect.x * cw;
  const sy = cropTl.y + preset.safeRect.y * ch;
  const sw = preset.safeRect.w * cw;
  const sh = preset.safeRect.h * ch;
  ctx.strokeStyle = '#57CC99';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.setLineDash([]);

  // Safe zone badge pill
  if (sw > 70) {
    const badge = `${preset.shortName} Safe Zone`;
    ctx.font = '800 10px "Fredoka", sans-serif';
    const bw = ctx.measureText(badge).width + 12;
    ctx.fillStyle = '#3B1F16';
    ctx.fillRect(sx + 4, sy + 4, bw, 17);
    ctx.fillStyle = '#57CC99';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, sx + 10, sy + 12.5);
  }

  // 5. Outer crisp golden crop frame border
  ctx.strokeStyle = '#FFD23F';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(cropTl.x, cropTl.y, cw, ch);

  // 6. Focal point crosshair target
  const fPt = docToScreen(cam, focal.x * docW, focal.y * docH);
  ctx.fillStyle = '#FFD23F';
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(fPt.x, fPt.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(fPt.x - 10, fPt.y);
  ctx.lineTo(fPt.x + 10, fPt.y);
  ctx.moveTo(fPt.x, fPt.y - 10);
  ctx.lineTo(fPt.x, fPt.y + 10);
  ctx.stroke();

  ctx.restore();
}

/**
 * Pure-JS bilinear focal crop & resize for deterministic Node/Vitest tests
 * and headless fallback.
 */
export function renderFocalCroppedBitmap(
  src: RawBitmap,
  targetW: number,
  targetH: number,
  focal: MultiCropFocalPoint = { x: 0.5, y: 0.5 }
): RawBitmap {
  const tw = Math.max(1, Math.round(targetW));
  const th = Math.max(1, Math.round(targetH));
  const crop = computeFocalCropRect(src.width, src.height, tw, th, focal);
  const out = new Uint8ClampedArray(tw * th * 4);

  for (let y = 0; y < th; y++) {
    const sy = Math.min(src.height - 1, crop.y + Math.floor((y / th) * crop.h));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(src.width - 1, crop.x + Math.floor((x / tw) * crop.w));
      const si = (sy * src.width + sx) * 4;
      const di = (y * tw + x) * 4;
      out[di] = src.data[si];
      out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2];
      out[di + 3] = src.data[si + 3];
    }
  }
  return { width: tw, height: th, data: out };
}

/**
 * High-quality browser Canvas2D focal crop & full-resolution resize.
 */
export function renderFocalCroppedCanvas(
  srcCanvas: HTMLCanvasElement,
  targetW: number,
  targetH: number,
  focal: MultiCropFocalPoint = { x: 0.5, y: 0.5 }
): HTMLCanvasElement {
  const tw = Math.max(1, Math.round(targetW));
  const th = Math.max(1, Math.round(targetH));
  const crop = computeFocalCropRect(srcCanvas.width, srcCanvas.height, tw, th, focal);
  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, tw, th);
  return out;
}

export interface MultiCropZipOptions {
  docName: string;
  ratioIds: ReadonlyArray<MultiCropRatioId>;
  focals: Record<string, MultiCropFocalPoint>;
  format: 'png' | 'jpeg' | 'webp';
  quality?: number;
  srcCanvas?: HTMLCanvasElement;
  srcBitmap?: RawBitmap;
}

export interface MultiCropZipResult {
  zipBytes: Uint8Array;
  entries: Array<{
    ratioId: MultiCropRatioId;
    fileName: string;
    width: number;
    height: number;
    focal: MultiCropFocalPoint;
  }>;
}

/**
 * 1-Click Multi-Crop Export ZIP Pack: exports every selected social/print ratio
 * at full target resolution (PNG/JPEG/WebP) with per-ratio focal framing + manifest.json
 * into a single ZIP via existing `jszip`.
 */
export async function buildMultiCropZipPack(
  opts: MultiCropZipOptions
): Promise<MultiCropZipResult> {
  const zip = new JSZip();
  const format = opts.format ?? 'png';
  const ext = format === 'jpeg' ? 'jpg' : format;
  const quality = Math.max(0.5, Math.min(1, opts.quality ?? 0.92));
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  const slug =
    (opts.docName || 'pigture')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'pigture';

  const entries: MultiCropZipResult['entries'] = [];
  const selectedIds = opts.ratioIds.length > 0 ? opts.ratioIds : MULTI_CROP_PRESETS.map((p) => p.id);

  for (let i = 0; i < selectedIds.length; i++) {
    const preset = getMultiCropPreset(selectedIds[i]);
    if (!preset) continue;
    const focal = opts.focals[preset.id] ?? getDefaultFocalPoint();
    const tw = preset.targetWidth;
    const th = preset.targetHeight;
    const fileName = `${String(i + 1).padStart(2, '0')}-${slug}-${preset.id}-${tw}x${th}.${ext}`;

    if (opts.srcCanvas && typeof document !== 'undefined') {
      const cropped = renderFocalCroppedCanvas(opts.srcCanvas, tw, th, focal);
      const blob = await new Promise<Blob>((resolve, reject) =>
        cropped.toBlob((b) => (b ? resolve(b) : reject(new Error('Crop encode failed'))), mime, quality)
      );
      zip.file(fileName, new Uint8Array(await blob.arrayBuffer()));
    } else if (opts.srcBitmap) {
      const cropped = renderFocalCroppedBitmap(opts.srcBitmap, tw, th, focal);
      zip.file(
        fileName,
        new Uint8Array(cropped.data.buffer, cropped.data.byteOffset, cropped.data.byteLength)
      );
    } else {
      throw new Error('buildMultiCropZipPack requires either srcCanvas or srcBitmap');
    }

    entries.push({
      ratioId: preset.id,
      fileName,
      width: tw,
      height: th,
      focal: { x: +focal.x.toFixed(3), y: +focal.y.toFixed(3) },
    });
  }

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        app: 'PigTure Studio Pro',
        docName: opts.docName,
        format,
        exportedAt: new Date().toISOString(),
        crops: entries,
      },
      null,
      2
    )
  );

  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { zipBytes, entries };
}
