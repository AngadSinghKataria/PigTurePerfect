/// <reference lib="webworker" />

import type { WorkerInboundMessage, WorkerOutboundMessage } from './protocol';
import { executeWorkerTask } from './taskRunner';
import { registerPhase5WorkerHandlers } from '../brush/retouchTools';
import { registerPhase8WorkerHandlers } from '../superpowers/colorIntel';

registerPhase5WorkerHandlers();
registerPhase8WorkerHandlers();

const cancelledIds = new Set<number>();

self.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.kind === 'cancel') {
    cancelledIds.add(msg.id);
    // Keep set bounded
    if (cancelledIds.size > 256) {
      const first = cancelledIds.values().next().value;
      if (first !== undefined) cancelledIds.delete(first);
    }
    return;
  }

  const { id, payload } = msg;
  if (cancelledIds.has(id)) {
    cancelledIds.delete(id);
    const cancelledResp: WorkerOutboundMessage = {
      kind: 'result',
      id,
      ok: false,
      cancelled: true,
      error: 'Cancelled before execution',
    };
    self.postMessage(cancelledResp);
    return;
  }

  const t0 = performance.now();
  try {
    const { result, transfer } = executeWorkerTask(payload);
    if (cancelledIds.has(id)) {
      cancelledIds.delete(id);
      const cancelledResp: WorkerOutboundMessage = {
        kind: 'result',
        id,
        ok: false,
        cancelled: true,
        error: 'Cancelled during execution',
      };
      self.postMessage(cancelledResp);
      return;
    }

    const resp: WorkerOutboundMessage = {
      kind: 'result',
      id,
      ok: true,
      durationMs: +(performance.now() - t0).toFixed(2),
      result,
    };
    self.postMessage(resp, transfer);
  } catch (err) {
    const resp: WorkerOutboundMessage = {
      kind: 'result',
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(resp);
  }
};
