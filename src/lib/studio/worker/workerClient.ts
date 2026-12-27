import type { RawBitmap } from '../../engines/resample';
import type { SelectionMask } from '../../engines/selection';
import type { ColorRangeOptions } from '../selection/colorRange';
import type { MagneticEdgeMap } from '../selection/magneticLasso';
import type {
  MagicWandProOptions,
  RefineEdgeOptions,
  RefineEdgeResult,
  TransformSelectionParams,
} from '../selection/modifySelection';
import type { QuickSelectOptions } from '../selection/quickSelect';
import {
  cloneToTransferableBuffer,
  collectPayloadTransferables,
  type ModifySelectionOp,
  type WorkerInboundMessage,
  type WorkerOutboundMessage,
  type WorkerTaskPayload,
  type WorkerTaskResult,
} from './protocol';
import { executeWorkerTask } from './taskRunner';
import { registerPhase5WorkerHandlers } from '../brush/retouchTools';
import { registerPhase8WorkerHandlers, type ExtractedSwatch } from '../superpowers/colorIntel';

registerPhase5WorkerHandlers();
registerPhase8WorkerHandlers();

export class WorkerCancelledError extends Error {
  public readonly cancelled = true;
  constructor(message = 'Worker request cancelled') {
    super(message);
    this.name = 'WorkerCancelledError';
  }
}

interface PendingEntry {
  resolve: (value: { result: WorkerTaskResult; durationMs: number; viaWorker: boolean }) => void;
  reject: (err: Error) => void;
  channel?: string;
}

/**
 * Promise-based Transferable Web Worker RPC client with per-channel request
 * cancellation and automatic main-thread fallback when Workers are unavailable
 * (e.g. SSR, Vitest Node environment, or restricted browser contexts).
 *
 * Uses zero-copy `ArrayBuffer` transfers only — NO SharedArrayBuffer and NO COOP/COEP headers.
 */
export class StudioWorkerClient {
  private worker: Worker | null = null;
  private workerDisabled = false;
  private nextId = 1;
  private pending = new Map<number, PendingEntry>();
  private channelActiveId = new Map<string, number>();

  public isUsingWorker(): boolean {
    return this.worker !== null && !this.workerDisabled;
  }

  private ensureWorker(): Worker | null {
    if (this.workerDisabled) return null;
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined' || typeof window === 'undefined') {
      this.workerDisabled = true;
      return null;
    }

    try {
      const w = new Worker(new URL('./studio.worker.ts', import.meta.url), {
        type: 'module',
      });
      w.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        const msg = event.data;
        if (!msg || msg.kind !== 'result') return;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (entry.channel && this.channelActiveId.get(entry.channel) === msg.id) {
          this.channelActiveId.delete(entry.channel);
        }

        if (msg.ok) {
          entry.resolve({ result: msg.result, durationMs: msg.durationMs, viaWorker: true });
        } else if (msg.cancelled) {
          entry.reject(new WorkerCancelledError(msg.error));
        } else {
          entry.reject(new Error(msg.error || 'Worker task failed'));
        }
      };

      w.onerror = () => {
        // Gracefully downgrade to main-thread fallback if module worker fails to boot
        this.workerDisabled = true;
        try {
          w.terminate();
        } catch {
          // ignore
        }
        this.worker = null;
      };

      this.worker = w;
      return w;
    } catch {
      this.workerDisabled = true;
      return null;
    }
  }

  public cancelRequest(id: number): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    if (entry.channel && this.channelActiveId.get(entry.channel) === id) {
      this.channelActiveId.delete(entry.channel);
    }
    if (this.worker && !this.workerDisabled) {
      const cancelMsg: WorkerInboundMessage = { kind: 'cancel', id };
      this.worker.postMessage(cancelMsg);
    }
    entry.reject(new WorkerCancelledError());
  }

  public cancelChannel(channel: string): void {
    const activeId = this.channelActiveId.get(channel);
    if (activeId !== undefined) {
      this.cancelRequest(activeId);
    }
  }

  public runTask(
    payload: WorkerTaskPayload,
    opts?: { channel?: string }
  ): Promise<{ result: WorkerTaskResult; durationMs: number; viaWorker: boolean }> {
    const channel = opts?.channel;
    if (channel) {
      this.cancelChannel(channel);
    }

    const id = this.nextId++;
    if (channel) {
      this.channelActiveId.set(channel, id);
    }

    const worker = this.ensureWorker();
    if (worker) {
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject, channel });
        const transfer = collectPayloadTransferables(payload);
        const msg: WorkerInboundMessage = { kind: 'run', id, payload };
        try {
          worker.postMessage(msg, transfer);
        } catch {
          // Fallback cleanly if posting/transfer fails
          this.pending.delete(id);
          if (channel && this.channelActiveId.get(channel) === id) {
            this.channelActiveId.delete(channel);
          }
          this.workerDisabled = true;
          this.runOnMainThread(id, payload, channel).then(resolve, reject);
        }
      });
    }

    return this.runOnMainThread(id, payload, channel);
  }

  private runOnMainThread(
    id: number,
    payload: WorkerTaskPayload,
    channel?: string
  ): Promise<{ result: WorkerTaskResult; durationMs: number; viaWorker: boolean }> {
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, channel });
      Promise.resolve().then(() => {
        const entry = this.pending.get(id);
        if (!entry) return; // Was cancelled before microtask ran
        this.pending.delete(id);
        if (channel && this.channelActiveId.get(channel) === id) {
          this.channelActiveId.delete(channel);
        }

        const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
        try {
          const { result } = executeWorkerTask(payload);
          const durationMs =
            typeof performance !== 'undefined' ? +(performance.now() - t0).toFixed(2) : 0;
          entry.resolve({ result, durationMs, viaWorker: false });
        } catch (err) {
          entry.reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
  }

  // --- Typed Selection RPC Helpers ---

  public async runMagicWand(
    src: RawBitmap,
    x: number,
    y: number,
    options: MagicWandProOptions,
    channel = 'magic-wand'
  ): Promise<{ mask: SelectionMask; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'magic-wand',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        x,
        y,
        tolerance: options.tolerance,
        contiguous: options.contiguous,
        antiAlias: options.antiAlias,
      },
      { channel }
    );
    if (res.result.kind !== 'mask') throw new Error('Unexpected worker response for magic-wand');
    return {
      mask: {
        width: res.result.width,
        height: res.result.height,
        data: new Uint8Array(res.result.maskBuffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async runQuickSelect(
    src: RawBitmap,
    currentMask: SelectionMask | null,
    points: Array<{ x: number; y: number }>,
    options: QuickSelectOptions,
    channel = 'quick-select'
  ): Promise<{ mask: SelectionMask; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'quick-select',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        currentMaskBuffer: currentMask ? cloneToTransferableBuffer(currentMask.data) : null,
        points,
        brushRadius: options.brushRadius,
        sensitivity: options.sensitivity ?? 36,
        mode: options.mode ?? 'add',
      },
      { channel }
    );
    if (res.result.kind !== 'mask') throw new Error('Unexpected worker response for quick-select');
    return {
      mask: {
        width: res.result.width,
        height: res.result.height,
        data: new Uint8Array(res.result.maskBuffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async runColorRange(
    src: RawBitmap,
    options: ColorRangeOptions,
    channel = 'color-range'
  ): Promise<{ mask: SelectionMask; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'color-range',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        samples: [...options.samples],
        excludeSamples: options.excludeSamples ? [...options.excludeSamples] : undefined,
        fuzziness: options.fuzziness,
        invert: options.invert,
      },
      { channel }
    );
    if (res.result.kind !== 'mask') throw new Error('Unexpected worker response for color-range');
    return {
      mask: {
        width: res.result.width,
        height: res.result.height,
        data: new Uint8Array(res.result.maskBuffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async computeMagneticEdges(
    src: RawBitmap,
    channel = 'magnetic-edges'
  ): Promise<{ edgeMap: MagneticEdgeMap; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'magnetic-lasso-edges',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
      },
      { channel }
    );
    if (res.result.kind !== 'magnetic-edges') {
      throw new Error('Unexpected worker response for magnetic-lasso-edges');
    }
    return {
      edgeMap: {
        width: res.result.width,
        height: res.result.height,
        cost: new Float32Array(res.result.costBuffer),
        gradMag: new Float32Array(res.result.gradMagBuffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async runModifySelection(
    mask: SelectionMask,
    op: ModifySelectionOp,
    params: {
      src?: RawBitmap | null;
      radius?: number;
      tolerance?: number;
      transform?: TransformSelectionParams;
    } = {},
    channel = 'modify-selection'
  ): Promise<{ mask: SelectionMask; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'modify-selection',
        width: mask.width,
        height: mask.height,
        maskBuffer: cloneToTransferableBuffer(mask.data),
        srcBuffer: params.src ? cloneToTransferableBuffer(params.src.data) : null,
        op,
        radius: params.radius,
        tolerance: params.tolerance,
        transform: params.transform,
      },
      { channel }
    );
    if (res.result.kind !== 'mask') throw new Error('Unexpected worker response for modify-selection');
    return {
      mask: {
        width: res.result.width,
        height: res.result.height,
        data: new Uint8Array(res.result.maskBuffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async runRefineEdge(
    src: RawBitmap,
    mask: SelectionMask,
    options: RefineEdgeOptions,
    channel = 'refine-edge'
  ): Promise<{ refined: RefineEdgeResult; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'refine-edge-matting',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        maskBuffer: cloneToTransferableBuffer(mask.data),
        options,
      },
      { channel }
    );
    if (res.result.kind !== 'refine-edge') {
      throw new Error('Unexpected worker response for refine-edge-matting');
    }
    return {
      refined: {
        mask: {
          width: res.result.width,
          height: res.result.height,
          data: new Uint8Array(res.result.maskBuffer),
        },
        decontaminatedRgba: res.result.decontaminatedBuffer
          ? new Uint8ClampedArray(res.result.decontaminatedBuffer)
          : undefined,
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  // --- Phase 5: Content-Aware Magic Fill & Seamless Tile Seam Analysis / Auto-Fix ---

  public async runContentAwareFill(
    src: RawBitmap,
    mask: SelectionMask,
    method: 'telea' | 'patch' = 'telea',
    channel = 'content-aware-fill'
  ): Promise<{ bitmap: RawBitmap; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: method === 'patch' ? 'inpaint-patch' : 'inpaint-telea',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        maskBuffer: cloneToTransferableBuffer(mask.data),
        params: method === 'patch' ? { patchRadius: 4 } : { radius: 6 },
      },
      { channel }
    );
    if (res.result.kind !== 'generic' || !res.result.buffer) {
      throw new Error('Unexpected worker response for content-aware fill');
    }
    return {
      bitmap: {
        width: src.width,
        height: src.height,
        data: new Uint8ClampedArray(res.result.buffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async runAnalyzeSeam(
    src: RawBitmap,
    channel = 'analyze-seam'
  ): Promise<{
    score: number;
    horizontalScore: number;
    verticalScore: number;
    heatmap: RawBitmap;
    durationMs: number;
    viaWorker: boolean;
  }> {
    const res = await this.runTask(
      {
        type: 'analyze-seam',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
      },
      { channel }
    );
    if (res.result.kind !== 'generic' || !res.result.buffer) {
      throw new Error('Unexpected worker response for analyze-seam');
    }
    const meta = res.result.meta ?? {};
    return {
      score: Number(meta.score ?? 100),
      horizontalScore: Number(meta.horizontalScore ?? 100),
      verticalScore: Number(meta.verticalScore ?? 100),
      heatmap: {
        width: src.width,
        height: src.height,
        data: new Uint8ClampedArray(res.result.buffer),
      },
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public async runAutoFixSeam(
    src: RawBitmap,
    options: { overlapPercent?: number; lightingStrength?: number } = {},
    channel = 'auto-fix-seam'
  ): Promise<{
    bitmap: RawBitmap;
    score: number;
    horizontalScore: number;
    verticalScore: number;
    durationMs: number;
    viaWorker: boolean;
  }> {
    const res = await this.runTask(
      {
        type: 'auto-fix-seam',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        params: {
          overlapPercent: options.overlapPercent ?? 18,
          lightingStrength: options.lightingStrength ?? 0.85,
        },
      },
      { channel }
    );
    if (res.result.kind !== 'generic' || !res.result.buffer) {
      throw new Error('Unexpected worker response for auto-fix-seam');
    }
    const meta = res.result.meta ?? {};
    return {
      bitmap: {
        width: src.width,
        height: src.height,
        data: new Uint8ClampedArray(res.result.buffer),
      },
      score: Number(meta.score ?? 100),
      horizontalScore: Number(meta.horizontalScore ?? 100),
      verticalScore: Number(meta.verticalScore ?? 100),
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  // --- Phase 8: Dominant Color Palette Extraction in Web Worker ---

  public async runExtractPalette(
    src: RawBitmap,
    count = 6,
    channel = 'extract-palette'
  ): Promise<{ swatches: ExtractedSwatch[]; durationMs: number; viaWorker: boolean }> {
    const res = await this.runTask(
      {
        type: 'extract-palette',
        width: src.width,
        height: src.height,
        srcBuffer: cloneToTransferableBuffer(src.data),
        params: { count },
      },
      { channel }
    );
    if (res.result.kind !== 'generic') {
      throw new Error('Unexpected worker response for extract-palette');
    }
    const swatches = Array.isArray(res.result.meta?.swatches)
      ? (res.result.meta.swatches as ExtractedSwatch[])
      : [];
    return {
      swatches,
      durationMs: res.durationMs,
      viaWorker: res.viaWorker,
    };
  }

  public dispose(): void {
    for (const id of Array.from(this.pending.keys())) {
      this.cancelRequest(id);
    }
    this.pending.clear();
    this.channelActiveId.clear();
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
  }
}
