import UPNG from 'upng-js';
import type { RawBitmap } from './resample';

export interface QuantizedPngResult {
  bytes: Uint8Array;
  colorsUsed: number;
}

/**
 * Encodes an RGBA bitmap as a PNG with optional real palette quantization (cnum = 2..256, or 0 for lossless).
 */
export function encodeQuantizedPng(bitmap: RawBitmap, maxColors = 128): QuantizedPngResult {
  const cnum = maxColors <= 0 ? 0 : Math.max(2, Math.min(256, Math.round(maxColors)));
  // Copy into a tightly-sized ArrayBuffer to avoid view offset issues
  const tight = new Uint8Array(bitmap.data.byteLength);
  tight.set(bitmap.data);
  const encoded = UPNG.encode([tight.buffer], bitmap.width, bitmap.height, cnum);
  return {
    bytes: new Uint8Array(encoded),
    colorsUsed: cnum,
  };
}

export interface TargetSizeSearchResult<T> {
  output: T;
  sizeBytes: number;
  parameterUsed: number;
  iterations: number;
  hitTarget: boolean;
}

/**
 * Generic binary search optimizer to find the highest quality parameter in [minParam, maxParam]
 * whose encoded output fits under `targetBytes`.
 */
export async function binarySearchTargetSize<T>(
  targetBytes: number,
  minParam: number,
  maxParam: number,
  encodeAt: (param: number) => Promise<{ output: T; sizeBytes: number }>,
  maxIterations = 9
): Promise<TargetSizeSearchResult<T>> {
  let lo = minParam;
  let hi = maxParam;
  let bestFit: { output: T; sizeBytes: number; param: number } | null = null;
  let smallestSeen: { output: T; sizeBytes: number; param: number } | null = null;

  // First try max quality — if it already fits, return immediately!
  const atMax = await encodeAt(hi);
  smallestSeen = { ...atMax, param: hi };
  if (atMax.sizeBytes <= targetBytes) {
    return {
      output: atMax.output,
      sizeBytes: atMax.sizeBytes,
      parameterUsed: hi,
      iterations: 1,
      hitTarget: true,
    };
  }

  let iterations = 1;
  for (let i = 0; i < maxIterations; i++) {
    const mid = (lo + hi) * 0.5;
    const res = await encodeAt(mid);
    iterations++;
    if (!smallestSeen || res.sizeBytes < smallestSeen.sizeBytes) {
      smallestSeen = { ...res, param: mid };
    }
    if (res.sizeBytes <= targetBytes) {
      bestFit = { ...res, param: mid };
      lo = mid;
    } else {
      hi = mid;
    }
    if (Math.abs(hi - lo) < 0.01 * (maxParam - minParam)) break;
  }

  if (bestFit) {
    return {
      output: bestFit.output,
      sizeBytes: bestFit.sizeBytes,
      parameterUsed: bestFit.param,
      iterations,
      hitTarget: true,
    };
  }

  // Fallback to minimum parameter if even the lowest setting exceeds targetBytes
  const atMin = await encodeAt(minParam);
  iterations++;
  const finalChoice = atMin.sizeBytes < smallestSeen.sizeBytes ? { ...atMin, param: minParam } : smallestSeen;
  return {
    output: finalChoice.output,
    sizeBytes: finalChoice.sizeBytes,
    parameterUsed: finalChoice.param,
    iterations,
    hitTarget: finalChoice.sizeBytes <= targetBytes,
  };
}
