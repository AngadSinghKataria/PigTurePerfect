import type { RawBitmap } from './resample';
import {
  boxFilterFloat,
  decontaminateForeground,
  floatAlphaToUint8,
  guidedFilterAlpha,
  resampleFloatChannelBilinear,
  uint8AlphaToFloat,
  type GuidedFilterOptions,
} from './matting';

export {
  boxFilterFloat,
  decontaminateForeground,
  floatAlphaToUint8,
  guidedFilterAlpha,
  resampleFloatChannelBilinear,
  uint8AlphaToFloat,
  type GuidedFilterOptions,
};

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
 * Explicit offline border-seeded Magic Wand helper (only for solid/uniform studio backdrops
 * when invoked manually — NEVER used as a silent fallback for neural AI segmentation).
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
      const idx = (sy * w + sx) * 4;
      if (data[idx + 3] > 0) {
        mask = floodFillRemoveMask(src, mask, sx, sy, tolerance);
      }
    }
  }
  return mask;
}

export interface RefineMaskOptions {
  /** Apply full-resolution Color Guided Filter edge/hair refinement (default false when already pre-refined, or true on demand). */
  guidedRefine?: boolean;
  /** Guided filter tuning options. */
  guidedOptions?: GuidedFilterOptions;
  /** Contract (>0 erodes foreground) or Expand (<0 dilates foreground) in pixels (-6..6). */
  contractPx?: number;
  /** Smooth/feather radius in pixels (0..12, default 0 for crisp edges). */
  featherPx?: number;
  /** Foreground Color Decontamination / Defringe strength (0..100, default 85). */
  decontaminate?: number;
}

/**
 * Smooth octagonal morphological erosion/dilation (alternates 4-neighbor and 8-neighbor passes
 * to avoid boxy/diamond edge artifacts).
 */
function morphShiftMask(mask: Uint8Array, w: number, h: number, steps: number): Uint8Array {
  const clamped = Math.max(-6, Math.min(6, Math.round(steps)));
  if (clamped === 0) return mask;
  const erode = clamped > 0;
  const count = Math.abs(clamped);
  let cur = mask;

  for (let s = 0; s < count; s++) {
    const next = new Uint8Array(cur);
    const use8 = s % 2 === 1;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        let v = cur[i];
        const a = cur[i - 1];
        const b = cur[i + 1];
        const c = cur[i - w];
        const d = cur[i + w];
        if (erode) {
          if (a < v) v = a;
          if (b < v) v = b;
          if (c < v) v = c;
          if (d < v) v = d;
          if (use8) {
            const e = cur[i - w - 1];
            const f = cur[i - w + 1];
            const g = cur[i + w - 1];
            const k = cur[i + w + 1];
            if (e < v) v = e;
            if (f < v) v = f;
            if (g < v) v = g;
            if (k < v) v = k;
          }
        } else {
          if (a > v) v = a;
          if (b > v) v = b;
          if (c > v) v = c;
          if (d > v) v = d;
          if (use8) {
            const e = cur[i - w - 1];
            const f = cur[i - w + 1];
            const g = cur[i + w - 1];
            const k = cur[i + w + 1];
            if (e > v) v = e;
            if (f > v) v = f;
            if (g > v) v = g;
            if (k > v) v = k;
          }
        }
        next[i] = v;
      }
    }
    cur = next;
  }
  return cur;
}

/**
 * Refines an alpha mask with optional Full-Resolution Color Guided Filter,
 * octagonal Edge Shift (contract/expand), 2-pass quasi-Gaussian Feathering,
 * and True Multi-Scale Foreground Color Decontamination (Color Unmixing).
 */
export function applyRefinedMask(
  src: RawBitmap,
  rawMask: Uint8Array,
  options: RefineMaskOptions = {}
): RawBitmap {
  const { width: w, height: h, data } = src;
  let mask: Uint8Array = new Uint8Array(rawMask);

  // 1. Optional Full-Resolution Color Guided Filter
  if (options.guidedRefine) {
    const refinedFloat = guidedFilterAlpha(src, uint8AlphaToFloat(mask), options.guidedOptions);
    mask = floatAlphaToUint8(refinedFloat);
  }

  // 2. Smooth Octagonal Edge Shift (Contract > 0 / Expand < 0)
  const steps = Math.max(-6, Math.min(6, Math.round(options.contractPx ?? 0)));
  if (steps !== 0) {
    mask = morphShiftMask(mask, w, h, steps);
  }

  // 3. Two-pass Quasi-Gaussian Feathering (O(N))
  const feather = Math.max(0, Math.min(12, Math.round(options.featherPx ?? 0)));
  if (feather > 0) {
    const r1 = Math.max(1, Math.ceil(feather * 0.6));
    const r2 = Math.max(1, Math.floor(feather * 0.6));
    const f0 = uint8AlphaToFloat(mask);
    const f1 = boxFilterFloat(f0, w, h, r1);
    const f2 = boxFilterFloat(f1, w, h, r2);
    mask = floatAlphaToUint8(f2);
  }

  // 4. True Multi-Scale Foreground Color Decontamination (Color Unmixing)
  const decontamStrength = Math.max(0, Math.min(1, (options.decontaminate ?? 0) / 100));
  const rgbOut = decontamStrength > 0
    ? decontaminateForeground(src, mask, decontamStrength)
    : new Uint8ClampedArray(data);

  // 5. Composite refined alpha onto decontaminated RGB
  const len = w * h;
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    rgbOut[p + 3] = Math.round((data[p + 3] * mask[i]) / 255);
  }

  return { width: w, height: h, data: rgbOut };
}

/* ============================================================================
 * Client-Side Neural Background Removal Engine (ONNX Runtime Web)
 * - Studio Precision: briaai/RMBG-1.4 FP16 (1024x1024) — hair, fur, products
 * - Fast Mode: onnx-community/ormbg-ONNX Quantized (1024x1024) — 2x smaller
 * - Works 100% client-side on static GitHub Pages WITHOUT COOP/COEP headers!
 * - Caches model weights locally in Browser Cache API for instant reuse.
 * ============================================================================ */

export type AiModelQuality = 'studio' | 'fast';

export interface AiModelPreset {
  id: AiModelQuality;
  name: string;
  shortLabel: string;
  description: string;
  modelUrl: string;
  sizeMb: number;
  resolution: number;
  /** Normalization mode matching the model's exact preprocessor_config.json */
  normalization: 'rmbg-centered' | 'zero-one';
}

export const AI_MODEL_PRESETS: Record<AiModelQuality, AiModelPreset> = {
  studio: {
    id: 'studio',
    name: 'Studio Precision (RMBG-1.4 FP16)',
    shortLabel: 'Studio Precision',
    description: 'Best accuracy for fine hair, fur, glass & products (84 MB, cached locally)',
    modelUrl: 'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_fp16.onnx',
    sizeMb: 84.1,
    resolution: 1024,
    normalization: 'rmbg-centered',
  },
  fast: {
    id: 'fast',
    name: 'Fast Mode (ORMBG Quantized)',
    shortLabel: 'Fast',
    description: 'Lighter download & faster CPU inference (42 MB, cached locally)',
    modelUrl: 'https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx',
    sizeMb: 42.3,
    resolution: 1024,
    normalization: 'zero-one',
  },
};

export class AiBackgroundRemovalError extends Error {
  readonly code: 'MODEL_DOWNLOAD_FAILED' | 'INFERENCE_FAILED' | 'UNSUPPORTED_ENV';
  constructor(
    code: 'MODEL_DOWNLOAD_FAILED' | 'INFERENCE_FAILED' | 'UNSUPPORTED_ENV',
    message: string
  ) {
    super(message);
    this.name = 'AiBackgroundRemovalError';
    this.code = code;
  }
}

export interface AiBackgroundRemovalResult {
  /** Full-resolution raw Float32 [0..1] neural alpha matte before guided filtering */
  rawAlpha: Float32Array;
  /** Full-resolution guided-filtered Float32 [0..1] alpha matte */
  guidedAlpha: Float32Array;
  /** Default ready-to-use Uint8Array [0..255] alpha mask (guided-refined) */
  mask: Uint8Array;
  /** Unfiltered Uint8Array [0..255] neural mask (for instant toggle comparison) */
  rawMask: Uint8Array;
  modelQuality: AiModelQuality;
  modelName: string;
  provider: 'webgpu' | 'wasm';
  fromCache: boolean;
  elapsedMs: number;
  note: string;
}

export interface RunAiOptions {
  quality?: AiModelQuality;
  onProgress?: (pct: number, message: string) => void;
  signal?: AbortSignal;
}

const MODEL_CACHE_NAME = 'pigture-ai-bg-models-v1';
const ORT_WASM_CDN_PRIMARY = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
const ORT_WASM_CDN_FALLBACK = 'https://unpkg.com/onnxruntime-web@1.21.0/dist/';

type OrtModule = typeof import('onnxruntime-web');
type OrtSession = import('onnxruntime-web').InferenceSession;

interface CachedSessionEntry {
  session: OrtSession;
  provider: 'webgpu' | 'wasm';
}

let ortModulePromise: Promise<OrtModule> | null = null;
const sessionCache = new Map<AiModelQuality, CachedSessionEntry>();

async function loadOrtRuntime(): Promise<OrtModule> {
  if (!ortModulePromise) {
    ortModulePromise = (async () => {
      const ort = await import('onnxruntime-web');
      // Always force single-threaded WASM when not cross-origin isolated (e.g. GitHub Pages)
      // to eliminate SharedArrayBuffer errors and console warnings.
      const isIsolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
      ort.env.wasm.numThreads = isIsolated
        ? Math.min(4, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 2) || 2)
        : 1;
      ort.env.wasm.simd = true;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = ORT_WASM_CDN_PRIMARY;
      ort.env.logLevel = 'error';
      return ort;
    })();
  }
  return ortModulePromise;
}

async function hasUsableWebGpu(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined') return false;
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function fetchModelBytesWithCache(
  preset: AiModelPreset,
  onProgress?: (pct: number, message: string) => void,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; fromCache: boolean }> {
  // 1. Try Browser Cache API first so repeat runs are instant (0 MB network)
  let cache: Cache | null = null;
  try {
    if (typeof caches !== 'undefined') {
      cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(preset.modelUrl);
      if (cached && cached.ok) {
        onProgress?.(28, `Loading cached ${preset.shortLabel} AI model from browser storage...`);
        const buf = await cached.arrayBuffer();
        if (buf.byteLength > 1024 * 1024) {
          return { bytes: new Uint8Array(buf), fromCache: true };
        }
      }
    }
  } catch {
    // Cache API may be unavailable in restricted contexts; proceed with fetch
    cache = null;
  }

  // 2. Stream download with real byte-level progress
  onProgress?.(5, `Downloading ${preset.shortLabel} AI model (~${Math.round(preset.sizeMb)} MB, cached after first run)...`);
  let response: Response;
  try {
    response = await fetch(preset.modelUrl, { mode: 'cors', signal });
  } catch (err) {
    throw new AiBackgroundRemovalError(
      'MODEL_DOWNLOAD_FAILED',
      `Could not download the local AI model (${err instanceof Error ? err.message : 'network error'}). Check your connection and retry, or use Magic Wand / Chroma Key offline.`
    );
  }

  if (!response.ok) {
    throw new AiBackgroundRemovalError(
      'MODEL_DOWNLOAD_FAILED',
      `AI model download returned HTTP ${response.status}. Retry in a moment, or use Magic Wand / Chroma Key.`
    );
  }

  const contentLengthHeader = response.headers.get('content-length');
  const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : Math.round(preset.sizeMb * 1024 * 1024);

  let bytes: Uint8Array;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let lastReportAt = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        const now = performance.now();
        if (now - lastReportAt > 120) {
          lastReportAt = now;
          const ratio = totalBytes > 0 ? Math.min(1, received / totalBytes) : 0.4;
          const pct = Math.min(62, Math.max(6, Math.round(5 + ratio * 57)));
          const gotMb = (received / (1024 * 1024)).toFixed(1);
          const totMb = (totalBytes / (1024 * 1024)).toFixed(1);
          onProgress?.(pct, `Downloading ${preset.shortLabel} AI model: ${gotMb} / ${totMb} MB (caches locally)...`);
        }
      }
    }

    bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const ab = await response.arrayBuffer();
    bytes = new Uint8Array(ab);
  }

  // Persist into Browser Cache API in background (non-fatal if quota exceeded)
  if (cache && bytes.byteLength > 1024 * 1024) {
    try {
      const cacheCopy = new Uint8Array(bytes.byteLength);
      cacheCopy.set(bytes);
      await cache.put(
        preset.modelUrl,
        new Response(cacheCopy.buffer, {
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(bytes.byteLength),
          },
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  return { bytes, fromCache: false };
}

async function getOrCreateSession(
  preset: AiModelPreset,
  onProgress?: (pct: number, message: string) => void,
  signal?: AbortSignal
): Promise<{ entry: CachedSessionEntry; fromCache: boolean }> {
  const existing = sessionCache.get(preset.id);
  if (existing) {
    onProgress?.(45, `Using loaded ${preset.shortLabel} AI engine (${existing.provider.toUpperCase()})...`);
    return { entry: existing, fromCache: true };
  }

  const ort = await loadOrtRuntime();
  const { bytes, fromCache } = await fetchModelBytesWithCache(preset, onProgress, signal);

  onProgress?.(66, `Initializing local ${preset.shortLabel} neural engine...`);

  const tryCreate = async (providers: Array<'webgpu' | 'wasm'>): Promise<CachedSessionEntry> => {
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: providers,
      graphOptimizationLevel: 'all',
    });
    return { session, provider: providers[0] };
  };

  let entry: CachedSessionEntry | null = null;
  const gpuReady = await hasUsableWebGpu();

  // Try WebGPU first when a real GPU adapter exists; fall back to single-threaded WASM seamlessly
  if (gpuReady) {
    try {
      entry = await tryCreate(['webgpu']);
    } catch {
      entry = null;
    }
  }

  if (!entry) {
    try {
      entry = await tryCreate(['wasm']);
    } catch (firstErr) {
      // Retry once with fallback WASM CDN if primary CDN failed to load .wasm/.mjs
      try {
        ort.env.wasm.wasmPaths = ORT_WASM_CDN_FALLBACK;
        entry = await tryCreate(['wasm']);
      } catch (secondErr) {
        throw new AiBackgroundRemovalError(
          'INFERENCE_FAILED',
          `Local ONNX/WASM runtime failed to initialize (${secondErr instanceof Error ? secondErr.message : String(firstErr)}). Try reloading or switching to Fast mode.`
        );
      }
    }
  }

  sessionCache.set(preset.id, entry);
  return { entry, fromCache };
}

function buildInputTensorData(
  source: HTMLCanvasElement,
  resolution: number,
  normalization: AiModelPreset['normalization']
): Float32Array {
  const resized = document.createElement('canvas');
  resized.width = resolution;
  resized.height = resolution;
  const ctx = resized.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, resolution, resolution);
  const rgba = ctx.getImageData(0, 0, resolution, resolution).data;

  const plane = resolution * resolution;
  const tensorData = new Float32Array(3 * plane);
  const inv255 = 1 / 255;

  if (normalization === 'rmbg-centered') {
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      tensorData[i] = rgba[p] * inv255 - 0.5;
      tensorData[plane + i] = rgba[p + 1] * inv255 - 0.5;
      tensorData[plane * 2 + i] = rgba[p + 2] * inv255 - 0.5;
    }
  } else {
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      tensorData[i] = rgba[p] * inv255;
      tensorData[plane + i] = rgba[p + 1] * inv255;
      tensorData[plane * 2 + i] = rgba[p + 2] * inv255;
    }
  }

  return tensorData;
}

/**
 * Normalizes raw 1024x1024 neural output floats cleanly into [0, 1].
 * Matches RMBG-1.4 reference min-max stretch while guarding flat/empty masks.
 */
export function normalizeModelMatte(raw: Float32Array): Float32Array {
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }

  const out = new Float32Array(raw.length);
  const span = mx - mn;

  // If the model produced a genuine subject-vs-background range, stretch to crisp [0..1]
  if (mx >= 0.2 && span > 0.05) {
    const invSpan = 1 / span;
    for (let i = 0; i < raw.length; i++) {
      const v = (raw[i] - mn) * invSpan;
      out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  } else {
    for (let i = 0; i < raw.length; i++) {
      const v = raw[i];
      out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return out;
}

/**
 * Runs high-accuracy 100% client-side AI background removal + full-resolution
 * Color Guided Filter matting directly in the browser (WebGPU or single-threaded WASM).
 *
 * NEVER silently falls back to crude border flood-fill — throws AiBackgroundRemovalError
 * on network/runtime errors so the UI can present an honest error, retry, and manual tools.
 */
export async function runLocalAiBackgroundRemoval(
  sourceCanvas: HTMLCanvasElement,
  srcBitmap: RawBitmap,
  options: RunAiOptions = {}
): Promise<AiBackgroundRemovalResult> {
  if (typeof document === 'undefined') {
    throw new AiBackgroundRemovalError('UNSUPPORTED_ENV', 'AI background removal requires a browser environment.');
  }

  const t0 = performance.now();
  const quality: AiModelQuality = options.quality ?? 'studio';
  const preset = AI_MODEL_PRESETS[quality];
  const onProgress = options.onProgress;

  const { entry, fromCache } = await getOrCreateSession(preset, onProgress, options.signal);
  const ort = await loadOrtRuntime();

  onProgress?.(74, `Cutting out your subject on-device (${preset.shortLabel} · ${entry.provider.toUpperCase()})...`);
  const inputData = buildInputTensorData(sourceCanvas, preset.resolution, preset.normalization);
  const inputTensor = new ort.Tensor('float32', inputData, [1, 3, preset.resolution, preset.resolution]);

  let rawOutput: Float32Array;
  let activeProvider = entry.provider;

  try {
    const feeds = { [entry.session.inputNames[0]]: inputTensor };
    const results = await entry.session.run(feeds);
    const outTensor = results[entry.session.outputNames[0]];
    rawOutput = outTensor.data as Float32Array;
  } catch (gpuErr) {
    // If WebGPU failed during execution, transparently retry on WASM
    if (entry.provider === 'webgpu') {
      sessionCache.delete(preset.id);
      onProgress?.(72, 'WebGPU op unsupported — switching to local WASM engine...');
      const { bytes } = await fetchModelBytesWithCache(preset, onProgress, options.signal);
      const wasmSession = await ort.InferenceSession.create(bytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      const fallbackEntry: CachedSessionEntry = { session: wasmSession, provider: 'wasm' };
      sessionCache.set(preset.id, fallbackEntry);
      activeProvider = 'wasm';
      const results = await wasmSession.run({ [wasmSession.inputNames[0]]: inputTensor });
      rawOutput = results[wasmSession.outputNames[0]].data as Float32Array;
    } else {
      throw new AiBackgroundRemovalError(
        'INFERENCE_FAILED',
        `Local AI inference failed (${gpuErr instanceof Error ? gpuErr.message : String(gpuErr)}).`
      );
    }
  }

  onProgress?.(88, 'Polishing fine hair, fur & crisp edges...');
  const norm1024 = normalizeModelMatte(rawOutput);
  const rawAlpha = resampleFloatChannelBilinear(
    norm1024,
    preset.resolution,
    preset.resolution,
    srcBitmap.width,
    srcBitmap.height
  );

  const guidedAlpha = guidedFilterAlpha(srcBitmap, rawAlpha);
  const rawMask = floatAlphaToUint8(rawAlpha);
  const mask = floatAlphaToUint8(guidedAlpha);
  const elapsedMs = Math.round(performance.now() - t0);

  const providerLabel = activeProvider === 'webgpu' ? 'WebGPU' : 'WASM';
  const cacheTag = fromCache ? 'cached' : 'saved in browser cache';
  const note = `Cutout ready in ${(elapsedMs / 1000).toFixed(1)}s using ${preset.shortLabel} AI (${providerLabel}, ${cacheTag}) + Fine Hair Polish!`;

  onProgress?.(100, note);
  return {
    rawAlpha,
    guidedAlpha,
    mask,
    rawMask,
    modelQuality: quality,
    modelName: preset.name,
    provider: activeProvider,
    fromCache,
    elapsedMs,
    note,
  };
}
