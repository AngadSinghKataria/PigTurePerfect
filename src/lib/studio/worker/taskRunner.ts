import type { RawBitmap } from '../../engines/resample';
import type { SelectionMask } from '../../engines/selection';
import { buildColorRangeSelection } from '../selection/colorRange';
import { computeSobelEdgeCost } from '../selection/magneticLasso';
import {
  borderSelection,
  buildMagicWandSelectionPro,
  contractSelection,
  expandSelection,
  featherSelectionFast,
  growSelection,
  refineSelectionEdge,
  similarSelection,
  smoothSelection,
  transformSelectionMask,
} from '../selection/modifySelection';
import { applyQuickSelectBrush } from '../selection/quickSelect';
import {
  collectResultTransferables,
  type ExtensibleWorkerTaskPayload,
  type WorkerTaskPayload,
  type WorkerTaskResult,
} from './protocol';

export type ExtensibleTaskHandler = (payload: ExtensibleWorkerTaskPayload) => WorkerTaskResult;

const customHandlers = new Map<ExtensibleWorkerTaskPayload['type'], ExtensibleTaskHandler>();

/**
 * Allows future phases (Phase 5/8/9) to plug custom Worker task implementations
 * cleanly into the shared worker runner without altering protocol plumbing.
 */
export function registerWorkerTaskHandler(
  type: ExtensibleWorkerTaskPayload['type'],
  handler: ExtensibleTaskHandler
): void {
  customHandlers.set(type, handler);
}

function toRawBitmap(buffer: ArrayBuffer, width: number, height: number): RawBitmap {
  return { width, height, data: new Uint8ClampedArray(buffer) };
}

function toExactArrayBuffer(view: Uint8Array | Uint8ClampedArray | Float32Array): ArrayBuffer {
  if (view.byteOffset === 0 && view.byteLength === view.buffer.byteLength && view.buffer instanceof ArrayBuffer) {
    return view.buffer;
  }
  const out = new Uint8Array(view.byteLength);
  out.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return out.buffer;
}

/**
 * Executes any Studio Worker RPC task synchronously and returns both the typed
 * result and its Transferable ArrayBuffers. Shared between `studio.worker.ts`
 * and the automatic main-thread fallback in `workerClient.ts`.
 */
export function executeWorkerTask(payload: WorkerTaskPayload): {
  result: WorkerTaskResult;
  transfer: Transferable[];
} {
  let result: WorkerTaskResult;

  switch (payload.type) {
    case 'magic-wand': {
      const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
      const mask = buildMagicWandSelectionPro(src, payload.x, payload.y, {
        tolerance: payload.tolerance,
        contiguous: payload.contiguous,
        antiAlias: payload.antiAlias,
      });
      result = {
        kind: 'mask',
        width: mask.width,
        height: mask.height,
        maskBuffer: toExactArrayBuffer(mask.data),
      };
      break;
    }

    case 'quick-select': {
      const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
      const cur = payload.currentMaskBuffer ? new Uint8Array(payload.currentMaskBuffer) : null;
      const mask = applyQuickSelectBrush(src, cur, payload.points, {
        brushRadius: payload.brushRadius,
        sensitivity: payload.sensitivity,
        mode: payload.mode,
      });
      result = {
        kind: 'mask',
        width: mask.width,
        height: mask.height,
        maskBuffer: toExactArrayBuffer(mask.data),
      };
      break;
    }

    case 'color-range': {
      const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
      const mask = buildColorRangeSelection(src, {
        samples: payload.samples,
        excludeSamples: payload.excludeSamples,
        fuzziness: payload.fuzziness,
        invert: payload.invert,
      });
      result = {
        kind: 'mask',
        width: mask.width,
        height: mask.height,
        maskBuffer: toExactArrayBuffer(mask.data),
      };
      break;
    }

    case 'magnetic-lasso-edges': {
      const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
      const edgeMap = computeSobelEdgeCost(src);
      result = {
        kind: 'magnetic-edges',
        width: edgeMap.width,
        height: edgeMap.height,
        costBuffer: toExactArrayBuffer(edgeMap.cost),
        gradMagBuffer: toExactArrayBuffer(edgeMap.gradMag),
      };
      break;
    }

    case 'modify-selection': {
      const mask: SelectionMask = {
        width: payload.width,
        height: payload.height,
        data: new Uint8Array(payload.maskBuffer),
      };
      let next: SelectionMask;
      switch (payload.op) {
        case 'expand':
          next = expandSelection(mask, payload.radius ?? 4);
          break;
        case 'contract':
          next = contractSelection(mask, payload.radius ?? 4);
          break;
        case 'border':
          next = borderSelection(mask, payload.radius ?? 6);
          break;
        case 'smooth':
          next = smoothSelection(mask, payload.radius ?? 4);
          break;
        case 'feather':
          next = featherSelectionFast(mask, payload.radius ?? 6);
          break;
        case 'grow': {
          if (!payload.srcBuffer) throw new Error('modify-selection(grow) requires srcBuffer');
          const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
          next = growSelection(src, mask, payload.tolerance ?? 32);
          break;
        }
        case 'similar': {
          if (!payload.srcBuffer) throw new Error('modify-selection(similar) requires srcBuffer');
          const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
          next = similarSelection(src, mask, payload.tolerance ?? 28);
          break;
        }
        case 'transform': {
          next = transformSelectionMask(
            mask,
            payload.transform ?? { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 }
          );
          break;
        }
      }
      result = {
        kind: 'mask',
        width: next.width,
        height: next.height,
        maskBuffer: toExactArrayBuffer(next.data),
      };
      break;
    }

    case 'refine-edge-matting': {
      const src = toRawBitmap(payload.srcBuffer, payload.width, payload.height);
      const mask: SelectionMask = {
        width: payload.width,
        height: payload.height,
        data: new Uint8Array(payload.maskBuffer),
      };
      const refined = refineSelectionEdge(src, mask, payload.options);
      result = {
        kind: 'refine-edge',
        width: refined.mask.width,
        height: refined.mask.height,
        maskBuffer: toExactArrayBuffer(refined.mask.data),
        decontaminatedBuffer: refined.decontaminatedRgba
          ? toExactArrayBuffer(refined.decontaminatedRgba)
          : undefined,
      };
      break;
    }

    default: {
      const handler = customHandlers.get(payload.type);
      if (handler) {
        result = handler(payload);
      } else {
        throw new Error(`Worker task "${payload.type}" is not yet registered in this phase.`);
      }
      break;
    }
  }

  return {
    result,
    transfer: collectResultTransferables(result),
  };
}
