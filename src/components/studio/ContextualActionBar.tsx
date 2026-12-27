import React from 'react';
import {
  Check,
  FlipHorizontal2,
  Magnet,
  Move,
  Paintbrush,
  PenTool,
  RotateCcw,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  X,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { FreeTransformControlBar } from './transform/FreeTransformOverlay';
import { MeshWarpControlBar } from './transform/MeshWarpOverlay';

interface ContextualActionBarProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const ContextualActionBar: React.FC<ContextualActionBarProps> = ({ engine, snap }) => {
  // 0. Active Phase 7 Free Transform HUD & 9-point Anchor Bar
  if (snap.freeTransformActive) {
    return <FreeTransformControlBar engine={engine} snap={snap} />;
  }

  // 0b. Active Phase 7 4-Corner Perspective & 3×3 / 4×4 Mesh Warp Preset Bar
  if (snap.activeTool === 'perspective') {
    return <MeshWarpControlBar engine={engine} snap={snap} />;
  }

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

  // 1b. Active Transform Selection contextual bar
  if (snap.selectionTransform?.active) {
    const tr = snap.selectionTransform;
    return (
      <div
        data-studio-contextual-bar
        className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#3B1F16]">
            <Move className="h-3.5 w-3.5 text-[#FF5470]" /> Transform Cutout
          </span>
          <label className="flex items-center gap-1 text-[10px] font-bold">
            <span>X: {Math.round(tr.offsetX)}</span>
            <input
              type="range"
              min={-Math.round(snap.doc.width / 2)}
              max={Math.round(snap.doc.width / 2)}
              value={tr.offsetX}
              onChange={(e) => engine.updateSelectionTransform({ offsetX: Number(e.target.value) })}
              className="pig-slider w-16"
            />
          </label>
          <label className="flex items-center gap-1 text-[10px] font-bold">
            <span>Y: {Math.round(tr.offsetY)}</span>
            <input
              type="range"
              min={-Math.round(snap.doc.height / 2)}
              max={Math.round(snap.doc.height / 2)}
              value={tr.offsetY}
              onChange={(e) => engine.updateSelectionTransform({ offsetY: Number(e.target.value) })}
              className="pig-slider w-16"
            />
          </label>
          <label className="flex items-center gap-1 text-[10px] font-bold">
            <span>Size: {Math.round(tr.scaleX * 100)}%</span>
            <input
              type="range"
              min={0.2}
              max={2.5}
              step={0.05}
              value={tr.scaleX}
              onChange={(e) => {
                const v = Number(e.target.value);
                engine.updateSelectionTransform({ scaleX: v, scaleY: v });
              }}
              className="pig-slider w-16"
            />
          </label>
          <label className="flex items-center gap-1 text-[10px] font-bold">
            <span>Spin: {Math.round(tr.rotationDeg)}°</span>
            <input
              type="range"
              min={-180}
              max={180}
              value={tr.rotationDeg}
              onChange={(e) => engine.updateSelectionTransform({ rotationDeg: Number(e.target.value) })}
              className="pig-slider w-16"
            />
          </label>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void engine.applySelectionTransform()}
            className="comic-btn comic-btn-green px-2.5 py-1 text-[11px]"
          >
            <Check className="h-3.5 w-3.5" /> Apply
          </button>
          <button
            type="button"
            onClick={() => engine.cancelSelectionTransform()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <X className="h-3.5 w-3.5" /> Cancel
          </button>
        </div>
      </div>
    );
  }

  // 1c. Active Magnetic Lasso tracing controls
  if (snap.activeTool === 'sel-magnetic' && snap.magneticAnchors.length > 0) {
    return (
      <div
        data-studio-contextual-bar
        className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
      >
        <span className="flex items-center gap-1.5 font-display font-extrabold text-[#3B1F16]">
          <Magnet className="h-3.5 w-3.5 text-[#FF5470]" /> Magnet Lasso ({snap.magneticAnchors.length} pins)
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => engine.undoMagneticAnchor()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <RotateCcw className="h-3 w-3" /> Undo Pin (⌫)
          </button>
          <button
            type="button"
            onClick={() => engine.closeMagneticLasso(false)}
            disabled={snap.magneticAnchors.length < 3}
            className="comic-btn comic-btn-green px-2.5 py-1 text-[11px] disabled:opacity-50"
          >
            <Check className="h-3 w-3" /> Finish Cutout (Enter)
          </button>
          <button
            type="button"
            onClick={() => engine.cancelMagneticLasso()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <X className="h-3 w-3" /> Cancel
          </button>
        </div>
      </div>
    );
  }

  // 1d. Active Bezier Pen draft path controls (Phase 6)
  if (snap.penDraftPath && snap.penDraftPath.anchors.length > 0) {
    return (
      <div
        data-studio-contextual-bar
        className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
      >
        <span className="flex items-center gap-1.5 font-display font-extrabold text-[#3B1F16]">
          <PenTool className="h-3.5 w-3.5 text-[#FF5470]" /> Bezier Pen ({snap.penDraftPath.anchors.length} pts)
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => engine.commitPenDraftAsVectorLayer('both')}
            disabled={snap.penDraftPath.anchors.length < 2}
            className="comic-btn comic-btn-green px-2.5 py-1 text-[11px] disabled:opacity-50"
          >
            <Check className="h-3 w-3" /> Finish Path
          </button>
          <button
            type="button"
            onClick={() => engine.commitPenDraftAsVectorLayer('stroke')}
            disabled={snap.penDraftPath.anchors.length < 2}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px] disabled:opacity-50"
          >
            Stroke Path
          </button>
          <button
            type="button"
            onClick={() => engine.penDraftToSelection()}
            disabled={snap.penDraftPath.anchors.length < 3}
            className="comic-btn comic-btn-yellow px-2 py-1 text-[11px] disabled:opacity-50"
          >
            Path → Cutout
          </button>
          <button
            type="button"
            onClick={() => engine.clearPenDraftPath()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <X className="h-3 w-3" /> Cancel
          </button>
        </div>
      </div>
    );
  }

  // 2. Active Selection contextual controls (Phase 4 Pro Pills)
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
            onClick={() => engine.setRefineEdgeModalOpen(true)}
            data-contextual-refine-edge
            className="comic-btn comic-btn-yellow px-2.5 py-1 text-[11px]"
          >
            <Sparkles className="h-3 w-3" /> Refine Hair &amp; Edges
          </button>
          <button
            type="button"
            disabled={snap.retouchBusy}
            onClick={() => void engine.runContentAwareFill()}
            data-contextual-magic-fill
            className="comic-btn comic-btn-pink px-2.5 py-1 text-[11px] disabled:opacity-50"
            title="Fill the selected region seamlessly from surrounding pixels in Web Worker"
          >
            {snap.retouchBusy ? 'Magic Filling...' : 'Magic Fill'}
          </button>
          <button
            type="button"
            onClick={() => engine.invertSelection()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <FlipHorizontal2 className="h-3 w-3" /> Invert Cutout
          </button>
          <button
            type="button"
            onClick={() => engine.clearSelection()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <X className="h-3 w-3" /> Deselect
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
          onClick={() => engine.startFreeTransform()}
          data-contextual-free-transform
          className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
        >
          Transform
        </button>
        <button
          type="button"
          onClick={() => engine.setLiquifyModalOpen(true)}
          data-contextual-liquify
          className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFF0F6]"
        >
          Liquify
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
