import React from 'react';
import { History, RotateCcw, Trash2 } from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';

interface HistoryScrubberBarProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const HistoryScrubberBar: React.FC<HistoryScrubberBarProps> = ({ engine, snap }) => {
  const entries = snap.historyEntries;

  return (
    <div data-studio-history-bar className="min-w-0 max-w-full space-y-2">
      {/* Automatic IndexedDB Crash Recovery Banner */}
      {snap.recoveryMeta && (
        <div
          data-studio-recovery-banner
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
        >
          <div className="min-w-0">
            <p className="font-display font-extrabold text-[#14532D]">
              Welcome back! We auto-saved &ldquo;{snap.recoveryMeta.docName}&rdquo; (
              {snap.recoveryMeta.width}×{snap.recoveryMeta.height}px, {snap.recoveryMeta.layerCount} layers)
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void engine.restoreFromRecovery()}
              className="comic-btn comic-btn-green px-2.5 py-1 text-[11px]"
            >
              <RotateCcw className="h-3 w-3" /> Restore Work
            </button>
            <button
              type="button"
              onClick={() => void engine.dismissRecovery()}
              className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
              title="Discard recovery snapshot"
            >
              <Trash2 className="h-3 w-3" /> Fresh Start
            </button>
          </div>
        </div>
      )}

      {/* Visual History Scrubber Timeline */}
      <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px]">
          <span className="flex items-center gap-1 font-display font-extrabold uppercase text-[#3B1F16]">
            <History className="h-3.5 w-3.5 text-[#FF5470]" />
            History Timeline ({snap.historyIndex + 1}/{entries.length})
          </span>
          {snap.workspaceMode === 'pro' && (
            <span className="font-bold text-[#6B4436]">
              Undo RAM: {formatMb(snap.historyBytes)} / {formatMb(snap.historyBudgetBytes)} • Tiles:{' '}
              {formatMb(snap.tileMemoryBytes)}
            </span>
          )}
        </div>

        <div className="flex max-w-full gap-1.5 overflow-x-auto pb-1">
          {entries.map((entry, idx) => {
            const isCurrent = idx === snap.historyIndex;
            const isFuture = idx > snap.historyIndex;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => engine.jumpToHistory(idx)}
                title={`${entry.label} (Step ${idx + 1})`}
                className={`flex w-20 shrink-0 flex-col items-center rounded-xl border-2 border-[#3B1F16] p-1 text-left transition-all ${
                  isCurrent
                    ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]'
                    : isFuture
                      ? 'bg-white/60 opacity-55 hover:opacity-90'
                      : 'bg-white hover:bg-[#FFF0F6]'
                }`}
              >
                <div className="checkerboard-bg mb-1 h-9 w-full overflow-hidden rounded-md border border-[#3B1F16]/30">
                  {entry.thumbDataUrl ? (
                    <img
                      src={entry.thumbDataUrl}
                      alt={entry.label}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[9px] font-extrabold text-[#6B4436]">
                      #{idx + 1}
                    </div>
                  )}
                </div>
                <span className="w-full truncate text-center text-[9px] font-extrabold text-[#3B1F16]">
                  {entry.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
