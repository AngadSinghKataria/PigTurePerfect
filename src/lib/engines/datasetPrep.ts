import { resampleBitmap, type RawBitmap } from './resample';

export type BucketMode = 'sd15-512' | 'sdxl-768' | 'sdxl-1024' | 'square';

export interface BucketOption {
  width: number;
  height: number;
  aspect: number;
  label: string;
}

export interface BucketConfig {
  mode: BucketMode;
  /** Base target resolution (e.g., 512, 768, 1024). */
  baseResolution: 512 | 768 | 1024;
  /** Bucket side divisibility step (64 for SDXL/Flux/Kohya standard, or 32). */
  divisibleBy: 64 | 32;
}

export interface BucketAssignment {
  bucket: BucketOption;
  /** Relative aspect-ratio distortion >= 1.0 (1.0 = exact match). */
  aspectDistortion: number;
  /** Upscale multiplier required to reach bucket size (> 1.25 triggers low-res warning). */
  upscaleFactor: number;
  /** True when the image/crop would be upscaled by more than 1.25x. */
  isLowResWarning: boolean;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NearDuplicatePair {
  aId: string;
  bId: string;
  distance: number;
}

export interface MetadataJsonlEntry {
  file_name: string;
  text: string;
}

/**
 * Generates Kohya / SDXL / Flux / SD 1.5 aspect-ratio buckets whose dimensions
 * are strictly divisible by `divisibleBy` (64 or 32) and stay near `baseResolution^2` area.
 */
export function generateAspectBuckets(config: BucketConfig): BucketOption[] {
  const step = config.divisibleBy;
  const base = Math.round(config.baseResolution / step) * step;

  if (config.mode === 'square') {
    return [
      {
        width: base,
        height: base,
        aspect: 1,
        label: `${base}×${base}`,
      },
    ];
  }

  const targetArea = base * base;
  const maxArea = targetArea * 1.06;
  const minSide = Math.max(step * 4, Math.round((base * 0.5) / step) * step);
  const maxSide = Math.round((base * 2.0) / step) * step;

  const seen = new Set<string>();
  const buckets: BucketOption[] = [];

  const addBucket = (w: number, h: number) => {
    if (w < minSide || h < minSide || w > maxSide || h > maxSide) return;
    if (w % step !== 0 || h % step !== 0) return;
    const area = w * h;
    if (area > maxArea || area < targetArea * 0.72) return;
    const aspect = w / h;
    if (aspect < 0.45 || aspect > 2.25) return;
    const key = `${w}x${h}`;
    if (seen.has(key)) return;
    seen.add(key);
    buckets.push({ width: w, height: h, aspect, label: `${w}×${h}` });
  };

  // Always include the exact square base bucket
  addBucket(base, base);

  // Sweep widths by step and pick best matching height near targetArea
  for (let w = minSide; w <= maxSide; w += step) {
    const idealH = targetArea / w;
    const hFloor = Math.floor(idealH / step) * step;
    const hCeil = Math.ceil(idealH / step) * step;
    addBucket(w, hFloor);
    addBucket(w, hCeil);
  }

  buckets.sort((a, b) => a.aspect - b.aspect || b.width * b.height - a.width * a.height);
  return buckets;
}

/**
 * Computes the clamped focal-point crop rectangle inside `(srcW, srcH)` matching `targetW / targetH`.
 * `focalX` and `focalY` are normalized [0..1] center points; `zoom >= 1.0` zooms in around the focal point.
 */
export function computeFocalCropRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  focalX = 0.5,
  focalY = 0.5,
  zoom = 1
): CropRect {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeZoom = Math.max(1, Math.min(8, Number.isFinite(zoom) ? zoom : 1));
  const fx = Math.max(0, Math.min(1, Number.isFinite(focalX) ? focalX : 0.5));
  const fy = Math.max(0, Math.min(1, Number.isFinite(focalY) ? focalY : 0.5));

  const targetAspect = targetW / targetH;
  const srcAspect = safeSrcW / safeSrcH;

  // Largest base rectangle inside source matching target aspect ratio
  let baseCropW: number;
  let baseCropH: number;
  if (srcAspect > targetAspect) {
    baseCropH = safeSrcH;
    baseCropW = safeSrcH * targetAspect;
  } else {
    baseCropW = safeSrcW;
    baseCropH = safeSrcW / targetAspect;
  }

  const cropW = Math.max(1, Math.min(safeSrcW, baseCropW / safeZoom));
  const cropH = Math.max(1, Math.min(safeSrcH, baseCropH / safeZoom));

  const centerX = fx * safeSrcW;
  const centerY = fy * safeSrcH;

  let x = centerX - cropW / 2;
  let y = centerY - cropH / 2;

  x = Math.max(0, Math.min(safeSrcW - cropW, x));
  y = Math.max(0, Math.min(safeSrcH - cropH, y));

  return {
    x,
    y,
    width: cropW,
    height: cropH,
  };
}

/**
 * Assigns an image of `(srcW, srcH)` to the bucket that minimizes aspect-ratio distortion,
 * and computes upscale warning status (> 1.25x).
 */
export function assignBucket(
  srcW: number,
  srcH: number,
  config: BucketConfig,
  zoom = 1
): BucketAssignment {
  const buckets = generateAspectBuckets(config);
  const srcAspect = Math.max(1, srcW) / Math.max(1, srcH);
  const targetArea = config.baseResolution * config.baseResolution;

  let best = buckets[0];
  let bestDistortion = Infinity;
  let bestAreaDiff = Infinity;

  for (const b of buckets) {
    const ratio = srcAspect / b.aspect;
    const distortion = ratio >= 1 ? ratio : 1 / ratio;
    const areaDiff = Math.abs(b.width * b.height - targetArea);
    if (
      distortion < bestDistortion - 1e-6 ||
      (Math.abs(distortion - bestDistortion) <= 1e-6 && areaDiff < bestAreaDiff)
    ) {
      best = b;
      bestDistortion = distortion;
      bestAreaDiff = areaDiff;
    }
  }

  const crop = computeFocalCropRect(srcW, srcH, best.width, best.height, 0.5, 0.5, zoom);
  const upscaleFactor = Math.max(best.width / crop.width, best.height / crop.height);

  return {
    bucket: best,
    aspectDistortion: bestDistortion,
    upscaleFactor,
    isLowResWarning: upscaleFactor > 1.25,
  };
}

/**
 * Pure bitmap focal-point crop + Lanczos-3 resample to exact bucket dimensions.
 */
export function renderCroppedBucketBitmap(
  src: RawBitmap,
  crop: CropRect,
  targetW: number,
  targetH: number
): RawBitmap {
  const rx = Math.max(0, Math.min(src.width - 1, Math.round(crop.x)));
  const ry = Math.max(0, Math.min(src.height - 1, Math.round(crop.y)));
  const rw = Math.max(1, Math.min(src.width - rx, Math.round(crop.width)));
  const rh = Math.max(1, Math.min(src.height - ry, Math.round(crop.height)));

  const cropped = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const srcStart = ((ry + y) * src.width + rx) * 4;
    cropped.set(src.data.subarray(srcStart, srcStart + rw * 4), y * rw * 4);
  }

  return resampleBitmap({ width: rw, height: rh, data: cropped }, targetW, targetH, 'lanczos3');
}

// ============================================================================
// Comma-Tag & Caption Editing Utilities
// ============================================================================

export function parseTags(caption: string): string[] {
  return caption
    .split(/[,\n]+/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0);
}

export function dedupeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function formatTags(tags: string[]): string {
  return dedupeTags(tags).join(', ');
}

export function applyTriggerWord(
  caption: string,
  triggerWord: string,
  position: 'prepend' | 'append' = 'prepend'
): string {
  const trigger = triggerWord.replace(/\s+/g, ' ').trim();
  const tags = dedupeTags(parseTags(caption));
  if (!trigger) return tags.join(', ');

  const triggerKey = trigger.toLowerCase();
  const filtered = tags.filter((t) => t.toLowerCase() !== triggerKey);

  return position === 'prepend'
    ? [trigger, ...filtered].join(', ')
    : [...filtered, trigger].join(', ');
}

export function addTagToCaption(caption: string, tag: string): string {
  const clean = tag.replace(/\s+/g, ' ').trim();
  if (!clean) return formatTags(parseTags(caption));
  return formatTags([...parseTags(caption), clean]);
}

export function removeTagFromCaption(caption: string, tagToRemove: string): string {
  const target = tagToRemove.trim().toLowerCase();
  return parseTags(caption)
    .filter((t) => t.toLowerCase() !== target)
    .join(', ');
}

export function bulkFindReplaceCaption(
  caption: string,
  find: string,
  replace: string,
  caseSensitive = false
): string {
  if (!find) return caption;
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
  const replaced = caption.replace(regex, replace);
  return formatTags(parseTags(replaced));
}

// ============================================================================
// Fast 64-bit dHash Near-Duplicate Detector
// ============================================================================

/**
 * Computes a 64-bit difference hash (dHash) over a 9x8 area-averaged grayscale grid
 * and returns a 16-character lowercase hex string.
 */
export function computeDHash(src: RawBitmap): string {
  const { width: w, height: h, data } = src;
  const gw = 9;
  const gh = 8;
  const gray = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy * h) / gh);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / gh));
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * w) / gw);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / gw));
      let sum = 0;
      let cnt = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          cnt++;
        }
      }
      gray[gy * gw + gx] = cnt > 0 ? sum / cnt : 0;
    }
  }

  let hex = '';
  let nibble = 0;
  let bitCount = 0;

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const bit = gray[y * gw + x] < gray[y * gw + x + 1] ? 1 : 0;
      nibble = (nibble << 1) | bit;
      bitCount++;
      if (bitCount === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bitCount = 0;
      }
    }
  }

  return hex;
}

const POPCOUNT_NIBBLE = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Exact Hamming distance (0..64) between two 16-char hex 64-bit hashes.
 */
export function hammingDistance64(hashA: string, hashB: string): number {
  const len = Math.min(hashA.length, hashB.length);
  let dist = 0;
  for (let i = 0; i < len; i++) {
    const a = parseInt(hashA[i], 16) || 0;
    const b = parseInt(hashB[i], 16) || 0;
    dist += POPCOUNT_NIBBLE[(a ^ b) & 0xf];
  }
  return dist + Math.abs(hashA.length - hashB.length) * 4;
}

/**
 * Finds all pairs of dataset items whose 64-bit dHash distance is <= maxDistance (default 8).
 */
export function findNearDuplicates(
  items: ReadonlyArray<{ id: string; dHash: string }>,
  maxDistance = 8
): NearDuplicatePair[] {
  const pairs: NearDuplicatePair[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const dist = hammingDistance64(items[i].dHash, items[j].dHash);
      if (dist <= maxDistance) {
        pairs.push({ aId: items[i].id, bId: items[j].id, distance: dist });
      }
    }
  }
  return pairs;
}

// ============================================================================
// Sequential Naming & HuggingFace metadata.jsonl Serialization
// ============================================================================

export function buildSequentialStem(indexZeroBased: number, prefix = '', padWidth = 4): string {
  const num = String(Math.max(1, indexZeroBased + 1)).padStart(padWidth, '0');
  const safePrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return safePrefix ? `${safePrefix}_${num}` : num;
}

export function buildSequentialFilename(
  indexZeroBased: number,
  ext: string,
  prefix = '',
  padWidth = 4
): string {
  const cleanExt = ext.replace(/^\.+/, '').toLowerCase();
  return `${buildSequentialStem(indexZeroBased, prefix, padWidth)}.${cleanExt}`;
}

export function buildMetadataJsonl(entries: ReadonlyArray<MetadataJsonlEntry>): string {
  return entries.map((e) => JSON.stringify({ file_name: e.file_name, text: e.text })).join('\n');
}

export function fileStem(filename: string): string {
  const base = filename.split(/[\\/]/).pop() || filename;
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}
