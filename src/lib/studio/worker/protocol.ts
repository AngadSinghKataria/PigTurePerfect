import type { RgbColorSample } from '../selection/colorRange';
import type { RefineEdgeOptions, TransformSelectionParams } from '../selection/modifySelection';

export type ModifySelectionOp =
  | 'expand'
  | 'contract'
  | 'border'
  | 'smooth'
  | 'feather'
  | 'grow'
  | 'similar'
  | 'transform';

/**
 * All Studio Worker RPC task types:
 * - Phase 4 active selection & matting tasks
 * - Extensible typed slots reserved for Phase 5 (inpainting/seams), Phase 8 (palette), and Phase 9 (target-size export)
 */
export type WorkerTaskType =
  | 'magic-wand'
  | 'quick-select'
  | 'color-range'
  | 'magnetic-lasso-edges'
  | 'modify-selection'
  | 'refine-edge-matting'
  // Extensible slots for Phase 5 / 8 / 9
  | 'inpaint-telea'
  | 'inpaint-patch'
  | 'spot-heal'
  | 'analyze-seam'
  | 'auto-fix-seam'
  | 'extract-palette'
  | 'encode-quantized-png'
  | 'target-size-search';

export interface MagicWandTaskPayload {
  type: 'magic-wand';
  width: number;
  height: number;
  srcBuffer: ArrayBuffer;
  x: number;
  y: number;
  tolerance: number;
  contiguous: boolean;
  antiAlias: boolean;
}

export interface QuickSelectTaskPayload {
  type: 'quick-select';
  width: number;
  height: number;
  srcBuffer: ArrayBuffer;
  currentMaskBuffer: ArrayBuffer | null;
  points: Array<{ x: number; y: number }>;
  brushRadius: number;
  sensitivity: number;
  mode: 'add' | 'subtract';
}

export interface ColorRangeTaskPayload {
  type: 'color-range';
  width: number;
  height: number;
  srcBuffer: ArrayBuffer;
  samples: RgbColorSample[];
  excludeSamples?: RgbColorSample[];
  fuzziness: number;
  invert?: boolean;
}

export interface MagneticLassoEdgesTaskPayload {
  type: 'magnetic-lasso-edges';
  width: number;
  height: number;
  srcBuffer: ArrayBuffer;
}

export interface ModifySelectionTaskPayload {
  type: 'modify-selection';
  width: number;
  height: number;
  maskBuffer: ArrayBuffer;
  srcBuffer: ArrayBuffer | null;
  op: ModifySelectionOp;
  radius?: number;
  tolerance?: number;
  transform?: TransformSelectionParams;
}

export interface RefineEdgeMattingTaskPayload {
  type: 'refine-edge-matting';
  width: number;
  height: number;
  srcBuffer: ArrayBuffer;
  maskBuffer: ArrayBuffer;
  options: RefineEdgeOptions;
}

export interface ExtensibleWorkerTaskPayload {
  type:
    | 'inpaint-telea'
    | 'inpaint-patch'
    | 'spot-heal'
    | 'analyze-seam'
    | 'auto-fix-seam'
    | 'extract-palette'
    | 'encode-quantized-png'
    | 'target-size-search';
  width: number;
  height: number;
  srcBuffer: ArrayBuffer;
  maskBuffer?: ArrayBuffer;
  params?: Record<string, unknown>;
}

export type WorkerTaskPayload =
  | MagicWandTaskPayload
  | QuickSelectTaskPayload
  | ColorRangeTaskPayload
  | MagneticLassoEdgesTaskPayload
  | ModifySelectionTaskPayload
  | RefineEdgeMattingTaskPayload
  | ExtensibleWorkerTaskPayload;

export interface MaskWorkerResult {
  kind: 'mask';
  width: number;
  height: number;
  maskBuffer: ArrayBuffer;
}

export interface MagneticEdgesWorkerResult {
  kind: 'magnetic-edges';
  width: number;
  height: number;
  costBuffer: ArrayBuffer;
  gradMagBuffer: ArrayBuffer;
}

export interface RefineEdgeWorkerResult {
  kind: 'refine-edge';
  width: number;
  height: number;
  maskBuffer: ArrayBuffer;
  decontaminatedBuffer?: ArrayBuffer;
}

export interface GenericWorkerResult {
  kind: 'generic';
  buffer?: ArrayBuffer;
  meta?: Record<string, unknown>;
}

export type WorkerTaskResult =
  | MaskWorkerResult
  | MagneticEdgesWorkerResult
  | RefineEdgeWorkerResult
  | GenericWorkerResult;

export type WorkerInboundMessage =
  | {
      kind: 'run';
      id: number;
      payload: WorkerTaskPayload;
    }
  | {
      kind: 'cancel';
      id: number;
    };

export type WorkerOutboundMessage =
  | {
      kind: 'result';
      id: number;
      ok: true;
      durationMs: number;
      result: WorkerTaskResult;
    }
  | {
      kind: 'result';
      id: number;
      ok: false;
      cancelled?: boolean;
      error: string;
    };

/**
 * Safely copies any TypedArray's byte slice into a fresh, standalone ArrayBuffer
 * ready for zero-copy `postMessage(..., transfer)` without detaching caller memory.
 */
export function cloneToTransferableBuffer(
  view: Uint8Array | Uint8ClampedArray | Float32Array
): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
}

/**
 * Collects unique Transferable ArrayBuffers carried by a WorkerTaskPayload.
 * Strictly standard ArrayBuffer transfer — never SharedArrayBuffer.
 */
export function collectPayloadTransferables(payload: WorkerTaskPayload): Transferable[] {
  const set = new Set<ArrayBuffer>();
  if ('srcBuffer' in payload && payload.srcBuffer instanceof ArrayBuffer) {
    set.add(payload.srcBuffer);
  }
  if ('maskBuffer' in payload && payload.maskBuffer instanceof ArrayBuffer) {
    set.add(payload.maskBuffer);
  }
  if ('currentMaskBuffer' in payload && payload.currentMaskBuffer instanceof ArrayBuffer) {
    set.add(payload.currentMaskBuffer);
  }
  return Array.from(set);
}

/**
 * Collects unique Transferable ArrayBuffers carried by a WorkerTaskResult.
 */
export function collectResultTransferables(result: WorkerTaskResult): Transferable[] {
  const set = new Set<ArrayBuffer>();
  if (result.kind === 'mask') {
    set.add(result.maskBuffer);
  } else if (result.kind === 'magnetic-edges') {
    set.add(result.costBuffer);
    set.add(result.gradMagBuffer);
  } else if (result.kind === 'refine-edge') {
    set.add(result.maskBuffer);
    if (result.decontaminatedBuffer) set.add(result.decontaminatedBuffer);
  } else if (result.kind === 'generic' && result.buffer) {
    set.add(result.buffer);
  }
  return Array.from(set);
}
