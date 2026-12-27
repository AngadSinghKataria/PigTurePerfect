import type { RawBitmap } from './resample';

export function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Contiguous Magic Wand flood fill starting at (startX, startY), setting matched pixels to transparent (mask = 0).
 * Returns a Uint8Array alpha mask (255 = foreground kept, 0 = background removed).
 */
export function floodFillRemoveMask(
  src: RawBitmap,
  existingMask: Uint8Array,
  startX: number,
  startY: number,
  tolerance = 38
): Uint8Array {
  const { width: w, height: h, data } = src;
  const sx = Math.max(0, Math.min(w - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(startY)));
  const out = new Uint8Array(existingMask);
  const sIdx = (sy * w + sx) * 4;
  const tr = data[sIdx];
  const tg = data[sIdx + 1];
  const tb = data[sIdx + 2];
  const maxDist = (tolerance / 100) * 442;

  const visited = new Uint8Array(w * h);
  const stack: number[] = [sy * w + sx];
  visited[sy * w + sx] = 1;

  while (stack.length > 0) {
    const idx = stack.pop()!;
    const p = idx * 4;
    const d = colorDistance(data[p], data[p + 1], data[p + 2], tr, tg, tb);
    if (d > maxDist) continue;

    // Soft falloff near tolerance boundary
    const softness = d > maxDist * 0.8 ? Math.round(((d - maxDist * 0.8) / (maxDist * 0.2)) * 120) : 0;
    out[idx] = Math.min(out[idx], softness);

    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
    if (x < w - 1 && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
    if (y > 0 && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
    if (y < h - 1 && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
  }
  return out;
}

/**
 * Global Chroma Key / Color Range removal against a target RGB color.
 */
export function chromaKeyMask(
  src: RawBitmap,
  existingMask: Uint8Array,
  targetRgb: [number, number, number],
  tolerance = 32,
  softness = 14
): Uint8Array {
  const { width: w, height: h, data } = src;
  const out = new Uint8Array(existingMask);
  const maxDist = (tolerance / 100) * 442;
  const softSpan = Math.max(1, (softness / 100) * 180);

  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const d = colorDistance(data[p], data[p + 1], data[p + 2], targetRgb[0], targetRgb[1], targetRgb[2]);
    if (d <= maxDist) {
      out[i] = 0;
    } else if (d < maxDist + softSpan) {
      const a = Math.round(((d - maxDist) / softSpan) * 255);
      out[i] = Math.min(out[i], a);
    }
  }
  return out;
}

/**
 * Fast border-seeded smart cutout fallback (works 100% offline with zero model downloads).
 * Samples all 4 border edges and floods inward to isolate the central subject cleanly.
 */
export function smartBorderFallbackMask(src: RawBitmap, tolerance = 34): Uint8Array {
  const { width: w, height: h, data } = src;
  let mask: Uint8Array = new Uint8Array(w * h).fill(255);
  const seeds: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
    [Math.floor(w / 2), 0],
    [0, Math.floor(h / 2)],
    [w - 1, Math.floor(h / 2)],
  ];
  for (const [sx, sy] of seeds) {
    if (mask[sy * w + sx] > 0) {
      // Only seed if border pixel isn't already removed
      const idx = (sy * w + sx) * 4;
      if (data[idx + 3] > 0) {
        mask = floodFillRemoveMask(src, mask, sx, sy, tolerance);
      }
    }
  }
  return mask;
}

/**
 * Refines an alpha mask with contract/expand (morphology), box feathering, and color fringe decontamination.
 */
export function applyRefinedMask(
  src: RawBitmap,
  rawMask: Uint8Array,
  options: { contractPx?: number; featherPx?: number; decontaminate?: number }
): RawBitmap {
  const { width: w, height: h, data } = src;
  let mask = new Uint8Array(rawMask);

  // Contract (>0 erodes foreground) or Expand (<0 dilates foreground)
  const steps = Math.max(-6, Math.min(6, Math.round(options.contractPx ?? 0)));
  if (steps !== 0) {
    const erode = steps > 0;
    const count = Math.abs(steps);
    for (let s = 0; s < count; s++) {
      const next = new Uint8Array(mask);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const vals = [mask[i], mask[i - 1], mask[i + 1], mask[i - w], mask[i + w]];
          next[i] = erode ? Math.min(...vals) : Math.max(...vals);
        }
      }
      mask = next;
    }
  }

  // Separable Feathering
  const feather = Math.max(0, Math.min(12, Math.round(options.featherPx ?? 0)));
  if (feather > 0) {
    const tmp = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dx = -feather; dx <= feather; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w) {
            sum += mask[y * w + nx];
            cnt++;
          }
        }
        tmp[y * w + x] = Math.round(sum / cnt);
      }
    }
    const next = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -feather; dy <= feather; dy++) {
          const ny = y + dy;
          if (ny >= 0 && ny < h) {
            sum += tmp[ny * w + x];
            cnt++;
          }
        }
        next[y * w + x] = Math.round(sum / cnt);
      }
    }
    mask = next;
  }

  // Composite mask + Color Fringe Decontamination on semi-transparent edges
  const out = new Uint8ClampedArray(data);
  const decontam = Math.max(0, Math.min(1, (options.decontaminate ?? 0) / 100));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const a = Math.round((data[p + 3] * mask[idx]) / 255);
      out[p + 3] = a;

      if (decontam > 0 && a > 0 && a < 245) {
        // Pull edge pixel color toward nearest solid interior foreground pixels
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const ni = ny * w + nx;
            if (mask[ni] >= 245) {
              const np = ni * 4;
              sr += data[np];
              sg += data[np + 1];
              sb += data[np + 2];
              sw++;
            }
          }
        }
        if (sw > 0) {
          const blend = decontam * (1 - a / 255);
          out[p] = Math.round(data[p] * (1 - blend) + (sr / sw) * blend);
          out[p + 1] = Math.round(data[p + 1] * (1 - blend) + (sg / sw) * blend);
          out[p + 2] = Math.round(data[p + 2] * (1 - blend) + (sb / sw) * blend);
        }
      }
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * On-demand client-side AI segmentation using @imgly/background-removal,
 * with clean progress reporting and automatic offline fallback.
 */
export async function runLocalAiBackgroundRemoval(
  sourceBlob: Blob,
  srcBitmap: RawBitmap,
  onProgress?: (pct: number, message: string) => void
): Promise<{ mask: Uint8Array; usedFallback: boolean; note: string }> {
  try {
    onProgress?.(5, 'Loading local AI segmentation engine...');
    const mod = await import('@imgly/background-removal');
    const resultBlob = await mod.removeBackground(sourceBlob, {
      progress: (key: string, current: number, total: number) => {
        const pct = total > 0 ? Math.min(95, Math.round((current / total) * 100)) : 35;
        onProgress?.(pct, `Running local model (${key.split(':').pop() || 'inference'})...`);
      },
    });
    onProgress?.(98, 'Extracting high-precision alpha mask...');
    const url = URL.createObjectURL(resultBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const c = document.createElement('canvas');
      c.width = srcBitmap.width;
      c.height = srcBitmap.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, srcBitmap.width, srcBitmap.height);
      const rgba = ctx.getImageData(0, 0, srcBitmap.width, srcBitmap.height).data;
      const mask = new Uint8Array(srcBitmap.width * srcBitmap.height);
      for (let i = 0; i < mask.length; i++) {
        mask[i] = rgba[i * 4 + 3];
      }
      onProgress?.(100, 'AI cutout complete!');
      return { mask, usedFallback: false, note: 'Local ONNX/WASM AI segmentation completed in browser.' };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    onProgress?.(100, 'Using instant offline Smart Border cutout...');
    const mask = smartBorderFallbackMask(srcBitmap, 36);
    return {
      mask,
      usedFallback: true,
      note: 'Local AI model unavailable offline — applied instant Smart Border cutout. Refine with Magic Wand, Chroma Key, or Restore/Erase brushes!',
    };
  }
}
