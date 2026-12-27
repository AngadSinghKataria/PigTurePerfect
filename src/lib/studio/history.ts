import type { TileDiff, TileStore } from './tileStore';
import type { StudioDocument } from './types';

export interface JsonPatchOp {
  op: 'replace' | 'add' | 'remove';
  path: string[];
  before?: unknown;
  after?: unknown;
}

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  docPatch: JsonPatchOp[];
  tileDiffs: TileDiff[];
  thumbDataUrl?: string;
  bytes: number;
}

export const DESKTOP_HISTORY_BUDGET_BYTES = 150 * 1024 * 1024; // 150 MB
export const MOBILE_HISTORY_BUDGET_BYTES = 60 * 1024 * 1024;   // 60 MB

export function detectHistoryBudgetBytes(): number {
  if (typeof navigator !== 'undefined') {
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === 'number' && devMem <= 4) {
      return MOBILE_HISTORY_BUDGET_BYTES;
    }
  }
  if (typeof window !== 'undefined' && window.innerWidth <= 820) {
    return MOBILE_HISTORY_BUDGET_BYTES;
  }
  return DESKTOP_HISTORY_BUDGET_BYTES;
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Computes a compact reversible structural JSON patch between two objects.
 * Arrays are replaced atomically (preserving exact ordering cleanly).
 */
export function computeJsonPatch(before: unknown, after: unknown, basePath: string[] = []): JsonPatchOp[] {
  if (Object.is(before, after)) return [];

  if (isPlainObject(before) && isPlainObject(after)) {
    const ops: JsonPatchOp[] = [];
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const hasBefore = key in before;
      const hasAfter = key in after;
      const nextPath = [...basePath, key];
      if (!hasBefore && hasAfter) {
        ops.push({ op: 'add', path: nextPath, after: deepClone(after[key]) });
      } else if (hasBefore && !hasAfter) {
        ops.push({ op: 'remove', path: nextPath, before: deepClone(before[key]) });
      } else {
        ops.push(...computeJsonPatch(before[key], after[key], nextPath));
      }
    }
    return ops;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    if (JSON.stringify(before) === JSON.stringify(after)) return [];
    return [{ op: 'replace', path: basePath, before: deepClone(before), after: deepClone(after) }];
  }

  return [{ op: 'replace', path: basePath, before: deepClone(before), after: deepClone(after) }];
}

/**
 * Applies a structural JSON patch forward (`redo`) or backward (`undo`) onto a cloned document.
 */
export function applyJsonPatch<T>(target: T, ops: JsonPatchOp[], direction: 'undo' | 'redo'): T {
  let root: unknown = deepClone(target);
  const ordered = direction === 'redo' ? ops : [...ops].reverse();

  for (const op of ordered) {
    if (op.path.length === 0) {
      root = deepClone(direction === 'redo' ? op.after : op.before);
      continue;
    }

    let cur = root as Record<string, unknown>;
    for (let i = 0; i < op.path.length - 1; i++) {
      const seg = op.path[i];
      if (!isPlainObject(cur[seg])) {
        cur[seg] = {};
      }
      cur = cur[seg] as Record<string, unknown>;
    }
    const leaf = op.path[op.path.length - 1];

    if (direction === 'redo') {
      if (op.op === 'remove') {
        delete cur[leaf];
      } else {
        cur[leaf] = deepClone(op.after);
      }
    } else {
      if (op.op === 'add') {
        delete cur[leaf];
      } else {
        cur[leaf] = deepClone(op.before);
      }
    }
  }

  return root as T;
}

function estimateEntryBytes(docPatch: JsonPatchOp[], tileDiffs: TileDiff[], thumbDataUrl?: string): number {
  let bytes = 256;
  try {
    bytes += JSON.stringify(docPatch).length * 2;
  } catch {
    bytes += 1024;
  }
  for (const d of tileDiffs) {
    if (d.before) bytes += d.before.byteLength;
    if (d.after) bytes += d.after.byteLength;
  }
  if (thumbDataUrl) bytes += thumbDataUrl.length;
  return bytes;
}

/**
 * Copy-on-write Tile-Delta + JSON Patch HistoryManager with strict RAM budget
 * eviction (150 MB desktop / 60 MB mobile) and jump-to-step scrubber support.
 */
export class HistoryManager {
  private entries: HistoryEntry[] = [];
  private index = -1; // -1 means at baseDoc (entry 0 is initial state marker)
  private currentDoc: StudioDocument | null = null;
  private maxBytes: number;
  private maxEntries: number;
  private totalBytes = 0;

  constructor(maxBytes = detectHistoryBudgetBytes(), maxEntries = 80) {
    this.maxBytes = Math.max(512 * 1024, maxBytes);
    this.maxEntries = Math.max(5, maxEntries);
  }

  init(initialDoc: StudioDocument, thumbDataUrl?: string): void {
    this.currentDoc = deepClone(initialDoc);
    const rootEntry: HistoryEntry = {
      id: `hist-init-${Date.now().toString(36)}`,
      label: 'Opened Canvas',
      timestamp: Date.now(),
      docPatch: [],
      tileDiffs: [],
      thumbDataUrl,
      bytes: thumbDataUrl ? thumbDataUrl.length + 128 : 128,
    };
    this.entries = [rootEntry];
    this.index = 0;
    this.totalBytes = rootEntry.bytes;
  }

  push(
    label: string,
    prevDoc: StudioDocument,
    nextDoc: StudioDocument,
    tileDiffs: TileDiff[] = [],
    thumbDataUrl?: string
  ): HistoryEntry | null {
    const docPatch = computeJsonPatch(prevDoc, nextDoc);
    if (docPatch.length === 0 && tileDiffs.length === 0) {
      return null;
    }

    // Truncate redo tail
    if (this.index < this.entries.length - 1) {
      const dropped = this.entries.splice(this.index + 1);
      for (const e of dropped) this.totalBytes -= e.bytes;
    }

    const bytes = estimateEntryBytes(docPatch, tileDiffs, thumbDataUrl);
    const entry: HistoryEntry = {
      id: `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label,
      timestamp: Date.now(),
      docPatch,
      tileDiffs,
      thumbDataUrl,
      bytes,
    };

    this.entries.push(entry);
    this.index = this.entries.length - 1;
    this.totalBytes += bytes;
    this.currentDoc = deepClone(nextDoc);

    this.evictToBudget();
    return entry;
  }

  private evictToBudget(): void {
    // Always preserve at least the oldest anchor entry (index 0) and current entry when possible
    while (
      this.entries.length > 2 &&
      (this.totalBytes > this.maxBytes || this.entries.length > this.maxEntries)
    ) {
      // Drop entry 1 (oldest delta after root) so index 0 becomes the new baseline
      const removed = this.entries.splice(1, 1)[0];
      if (!removed) break;
      this.totalBytes = Math.max(0, this.totalBytes - removed.bytes);
      this.entries[0] = {
        ...this.entries[0],
        label: 'Earlier History (Trimmed)',
        docPatch: [],
        tileDiffs: [],
      };
      this.index = Math.max(0, this.index - 1);
    }

    // If a single massive entry still exceeds maxBytes when length === 2, drop tileDiffs from anchor
    if (this.totalBytes > this.maxBytes && this.entries.length === 2 && this.index === 1) {
      const removed = this.entries.shift()!;
      this.totalBytes = Math.max(0, this.totalBytes - removed.bytes);
      this.entries[0] = {
        ...this.entries[0],
        docPatch: [],
        tileDiffs: [],
        bytes: 128,
      };
      this.totalBytes = 128;
      this.index = 0;
    }
  }

  undo(tileStore: TileStore): StudioDocument | null {
    if (!this.canUndo() || !this.currentDoc) return null;
    const entry = this.entries[this.index];
    if (entry.tileDiffs.length > 0) {
      tileStore.applyTileDiffs(entry.tileDiffs, 'undo');
    }
    this.currentDoc = applyJsonPatch(this.currentDoc, entry.docPatch, 'undo');
    this.index -= 1;
    return deepClone(this.currentDoc);
  }

  redo(tileStore: TileStore): StudioDocument | null {
    if (!this.canRedo() || !this.currentDoc) return null;
    this.index += 1;
    const entry = this.entries[this.index];
    if (entry.tileDiffs.length > 0) {
      tileStore.applyTileDiffs(entry.tileDiffs, 'redo');
    }
    this.currentDoc = applyJsonPatch(this.currentDoc, entry.docPatch, 'redo');
    return deepClone(this.currentDoc);
  }

  jumpTo(targetIndex: number, tileStore: TileStore): StudioDocument | null {
    const clamped = Math.max(0, Math.min(this.entries.length - 1, targetIndex));
    if (clamped === this.index || !this.currentDoc) return null;
    let doc: StudioDocument | null = this.currentDoc;
    while (this.index > clamped) {
      doc = this.undo(tileStore);
    }
    while (this.index < clamped) {
      doc = this.redo(tileStore);
    }
    return doc;
  }

  canUndo(): boolean {
    return this.index > 0;
  }

  canRedo(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1;
  }

  getEntries(): ReadonlyArray<HistoryEntry> {
    return this.entries;
  }

  getCurrentIndex(): number {
    return this.index;
  }

  getMemoryBytes(): number {
    return this.totalBytes;
  }

  getBudgetBytes(): number {
    return this.maxBytes;
  }

  setBudgetBytes(bytes: number): void {
    this.maxBytes = Math.max(256 * 1024, bytes);
    this.evictToBudget();
  }
}
