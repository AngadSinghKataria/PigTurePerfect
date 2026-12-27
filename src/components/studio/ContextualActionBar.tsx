import React from 'react';
import {
  Check,
  FlipHorizontal2,
  Paintbrush,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  X,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';

interface ContextualActionBarProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const ContextualActionBar: React.FC<ContextualActionBarProps> = ({ engine, snap }) => {
  // 1. Active Crop & Straighten contextual controls
  if (snap.activeTool === 'crop' && snap.cropDraft) {
    const draft = snap.cropDraft;
    return (
      <div
        data-studio-contextual-bar
        className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display font-extrabold text-[#3B1F16]">
            Crop ({draft.width}×{draft.height})
          </span>
          <div className="flex flex-wrap gap-1">
            {(['free', '1:1', '4:5', '16:9', '9:16'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => engine.updateCropDraft({ aspectLock: ratio })}
                className={`rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
                  draft.aspectLock === ratio ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {ratio === 'free' ? 'Free' : ratio}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-bold">
            <span>Straighten: {draft.angleDeg}°</span>
            <input
              type="range"
              min={-30}
              max={30}
              step={0.5}
              value={draft.angleDeg}
              onChange={(e) => engine.updateCropDraft({ angleDeg: Number(e.target.value) })}
              className="pig-slider w-24"
            />
          </label>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => engine.applyCrop()}
            className="comic-btn comic-btn-green px-2.5 py-1 text-xs"
          >
            <Check className="h-3.5 w-3.5" /> Apply Crop
          </button>
          <button
            type="button"
            onClick={() => engine.cancelCrop()}
            className="comic-btn comic-btn-white px-2 py-1 text-xs"
          >
            <X className="h-3.5 w-3.5" /> Cancel
          </button>
        </div>
      </div>
    );
  }

  // 2. Active Selection contextual controls
  if (snap.hasSelection) {
    return (
      <div
        data-studio-contextual-bar
        className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
      >
        <span className="flex items-center gap-1.5 font-display font-extrabold text-[#3B1F16]">
          <Scissors className="h-3.5 w-3.5 text-[#FF5470]" /> Cutout Ready!
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => engine.applySelectionToLayerMask()}
            className="comic-btn comic-btn-green px-2.5 py-1 text-[11px]"
          >
            Cutout → Mask
          </button>
          <button
            type="button"
            onClick={() => engine.invertSelection()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <FlipHorizontal2 className="h-3 w-3" /> Flip Cutout
          </button>
          <button
            type="button"
            onClick={() => engine.clearSelection()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <X className="h-3 w-3" /> Clear
          </button>
        </div>
      </div>
    );
  }

  // 3. Mask Brush contextual controls
  if (snap.activeTool === 'mask-paint') {
    return (
      <div
        data-studio-contextual-bar
        className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
      >
        <span className="flex items-center gap-1.5 font-display font-extrabold text-[#3B1F16]">
          <Paintbrush className="h-3.5 w-3.5 text-[#FF5470]" /> Hide/Reveal Mask Brush
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => engine.setMaskBrushVal(0)}
            className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[11px] font-extrabold ${
              snap.maskBrushVal === 0 ? 'bg-[#3B1F16] text-white' : 'bg-white'
            }`}
          >
            Hide (Erase)
          </button>
          <button
            type="button"
            onClick={() => engine.setMaskBrushVal(255)}
            className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[11px] font-extrabold ${
              snap.maskBrushVal === 255 ? 'bg-[#57CC99] text-[#3B1F16]' : 'bg-white'
            }`}
          >
            Bring Back
          </button>
          <label className="flex items-center gap-1 text-[11px] font-bold">
            <input
              type="checkbox"
              checked={snap.showMaskOverlay}
              onChange={(e) => engine.setShowMaskOverlay(e.target.checked)}
              className="accent-[#FF5470]"
            />
            Pink Overlay
          </label>
          <button
            type="button"
            onClick={() => engine.featherActiveMask(6)}
            className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-bold hover:bg-[#FFD23F]"
          >
            Soften Edges
          </button>
        </div>
      </div>
    );
  }

  // 4. Default friendly quick-action bar
  return (
    <div
      data-studio-contextual-bar
      className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-2.5 py-1.5 text-xs"
    >
      <p className="min-w-0 flex-1 basis-36 truncate font-bold text-[#3B1F16]" title={snap.statusMessage}>
        {snap.statusMessage}
      </p>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => engine.addLayerKind('text')}
          className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
        >
          + Text
        </button>
        <button
          type="button"
          onClick={() => engine.addLayerKind('vector')}
          className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
        >
          + Shape
        </button>
        <button
          type="button"
          onClick={() => engine.startCrop()}
          className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
        >
          Crop
        </button>
        <button
          type="button"
          onClick={() => engine.toggleSplitBeforeAfter()}
          className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[11px] font-extrabold ${
            snap.splitBeforeAfter.enabled ? 'bg-[#FFD23F]' : 'bg-white hover:bg-[#FFF0F6]'
          }`}
        >
          <SplitSquareHorizontal className="h-3 w-3" /> Compare
        </button>
        <button
          type="button"
          onClick={() => void engine.runSubjectSelect()}
          disabled={snap.subjectBusy}
          className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-[#38BDF8] px-2 py-0.5 text-[11px] font-extrabold text-[#3B1F16] hover:bg-[#7DD3FC] disabled:opacity-60"
        >
          <Sparkles className="h-3 w-3" /> Cutout
        </button>
      </div>
    </div>
  );
};
