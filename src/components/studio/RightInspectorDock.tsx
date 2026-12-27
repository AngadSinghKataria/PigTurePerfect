import React, { useState } from 'react';
import {
  Bookmark,
  Crop,
  Pipette,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { registerPhase3Adjustments } from '@/lib/studio/compositor/adjustmentShaders';
import { registerPhase3Filters } from '@/lib/studio/compositor/filterShaders';
import { panelRegistry } from '@/lib/studio/registries';
import { AdjustmentInspector } from './adjustments/AdjustmentInspector';
import { SmartFilterGallery } from './adjustments/SmartFilterGallery';
import { BrushInspector } from './brush/BrushInspector';
import { SeamlessWrapPanel } from './brush/SeamlessWrapPanel';
import { LayerStackPanel } from './layers/LayerStackPanel';
import { GuidesAndAlignInspector } from './vector/RulersAndGuidesOverlay';
import { TextInspector } from './vector/TextInspector';
import { VectorShapeInspector } from './vector/VectorShapeInspector';
import { ColorIntelPanel } from './superpowers/ColorIntelPanel';
import { MacroPanel } from './superpowers/MacroPanel';

registerPhase3Adjustments();
registerPhase3Filters();

interface RightInspectorDockProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const RightInspectorDock: React.FC<RightInspectorDockProps> = ({ engine, snap }) => {
  const [modifyRadius, setModifyRadius] = useState(6);
  const [channelName, setChannelName] = useState('');
  const panels = panelRegistry.list(snap.workspaceMode);
  const activeTab = panels.some((p) => p.id === snap.activeInspectorTab)
    ? snap.activeInspectorTab
    : panels[0]?.id ?? 'layers';

  return (
    <aside
      data-studio-inspector
      className="comic-card order-3 flex min-w-0 max-w-full flex-col gap-3 bg-white p-3 lg:col-span-4"
    >
      {/* Inspector Tab Switcher (Declaratively populated from panelRegistry) */}
      <div className="grid min-w-0 grid-cols-4 gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1">
        {panels.map((panel) => (
          <button
            key={panel.id}
            type="button"
            onClick={() => engine.setActiveInspectorTab(panel.id)}
            data-inspector-tab={panel.id}
            className={`min-w-0 truncate rounded-lg px-1.5 py-1 text-[11px] font-extrabold transition-colors ${
              activeTab === panel.id
                ? 'bg-[#FFD23F] text-[#3B1F16] shadow-[1.5px_1.5px_0_#3B1F16]'
                : 'text-[#5C3629] hover:bg-white'
            }`}
          >
            {panel.shortLabel}
          </button>
        ))}
      </div>

      {/* TAB 1: FULL LAYER STACK, GROUPS, 27 BLEND MODES, MASKS & LIVE FX */}
      {activeTab === 'layers' && <LayerStackPanel engine={engine} snap={snap} />}

      {/* TAB 1b (Phase 3): 15 GPU ADJUSTMENT LAYERS & SMART FILTER GALLERY */}
      {activeTab === 'adjust' && (
        <div data-adjust-scroll-pane className="max-h-[735px] space-y-2 overflow-y-auto pr-0.5">
          <AdjustmentInspector engine={engine} snap={snap} />
          <SmartFilterGallery engine={engine} snap={snap} />
        </div>
      )}

      {/* TAB 1c (Phase 5): PRO BRUSH, SYMMETRY, RETOUCH & GRADIENTS */}
      {activeTab === 'brush' && <BrushInspector engine={engine} snap={snap} />}

      {/* TAB 1d (Phase 5): LIVE 3×3 SEAMLESS TILE WRAP PAINTING */}
      {activeTab === 'wrap' && <SeamlessWrapPanel engine={engine} snap={snap} />}

      {/* TAB: SHAPES, BEZIER PEN & PATH BOOLEANS (Phase 6) */}
      {activeTab === 'vector' && <VectorShapeInspector engine={engine} snap={snap} />}

      {/* TAB: PRO TYPOGRAPHY, TEXT WARP & WCAG (Phase 6) */}
      {activeTab === 'text' && <TextInspector engine={engine} snap={snap} />}

      {/* TAB: RULERS, GUIDES, GRID & ALIGN/DISTRIBUTE (Phase 6) */}
      {activeTab === 'guides' && <GuidesAndAlignInspector engine={engine} snap={snap} />}

      {/* TAB: COLOR INTELLIGENCE SUITE (Phase 8) */}
      {activeTab === 'color-intel' && <ColorIntelPanel engine={engine} snap={snap} />}

      {/* TAB: MACRO / RECIPE RECORDER & BATCH REPLAY (Phase 8) */}
      {activeTab === 'macros' && <MacroPanel engine={engine} snap={snap} />}

      {/* TAB 2: CUTOUT & CANVAS */}
      {activeTab === 'cutout' && (
        <div className="max-h-[560px] space-y-3 overflow-y-auto pr-0.5 text-xs">
          {/* Cutout Settings & Combine Modes */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Scissors className="h-4 w-4 text-[#FF5470]" /> Cutout Settings
            </p>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  ['replace', 'New'],
                  ['add', '+ Add'],
                  ['subtract', '- Cut'],
                  ['intersect', '∩ Overlap'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => engine.setSelCombine(m)}
                  className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                    snap.selCombine === m ? 'bg-[#FF85B3]' : 'bg-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div>
              <label className="font-bold">Soft Edges (Feather): {snap.selFeather}px</label>
              <input
                type="range"
                min={0}
                max={32}
                value={snap.selFeather}
                onChange={(e) => engine.setSelFeather(Number(e.target.value))}
                className="pig-slider"
              />
            </div>

            <div>
              <label className="font-bold">Magic Wand Color Match: {snap.wandTolerance}%</label>
              <input
                type="range"
                min={1}
                max={95}
                value={snap.wandTolerance}
                onChange={(e) => engine.setWandTolerance(Number(e.target.value))}
                className="pig-slider"
              />
            </div>

            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-bold">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={snap.wandContiguous}
                  onChange={(e) => engine.setWandContiguous(e.target.checked)}
                  className="accent-[#FF5470]"
                />
                Connected Only
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={snap.wandAntiAlias}
                  onChange={(e) => engine.setWandAntiAlias(e.target.checked)}
                  className="accent-[#FF5470]"
                />
                Smooth AA
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={snap.wandSampleAllLayers}
                  onChange={(e) => engine.setWandSampleAllLayers(e.target.checked)}
                  className="accent-[#FF5470]"
                />
                All Layers
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => engine.setColorRangeModalOpen(true)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              >
                <Pipette className="h-3.5 w-3.5 text-[#FF5470]" /> Color Range...
              </button>
              <button
                type="button"
                onClick={() => engine.setRefineEdgeModalOpen(true)}
                disabled={!snap.hasSelection}
                className="inline-flex items-center justify-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] py-1 text-[11px] font-extrabold disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" /> Refine Edges...
              </button>
              <button
                type="button"
                onClick={() => engine.selectAll()}
                className="rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => engine.clearSelection()}
                className="rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              >
                Deselect
              </button>
              <button
                type="button"
                onClick={() => engine.invertSelection()}
                disabled={!snap.hasSelection}
                className="rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[11px] font-extrabold disabled:opacity-50"
              >
                Invert Cutout
              </button>
              <button
                type="button"
                onClick={() => engine.applySelectionToLayerMask()}
                disabled={!snap.hasSelection}
                className="rounded-lg border-2 border-[#3B1F16] bg-[#57CC99] py-1 text-[11px] font-extrabold disabled:opacity-50"
              >
                Cutout → Mask
              </button>
            </div>
          </div>

          {/* Modify Selection (Expand / Contract / Border / Smooth / Feather / Grow / Similar / Transform) */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-xs font-extrabold text-[#3B1F16]">
                Modify Cutout Edge
              </p>
              <span className="text-[10px] font-extrabold text-[#FF5470]">{modifyRadius}px</span>
            </div>
            <input
              type="range"
              min={1}
              max={40}
              value={modifyRadius}
              onChange={(e) => setModifyRadius(Number(e.target.value))}
              className="pig-slider"
            />
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['expand', 'Expand +'],
                  ['contract', 'Shrink -'],
                  ['border', 'Border'],
                  ['smooth', 'Smooth'],
                  ['feather', 'Feather'],
                ] as const
              ).map(([op, lbl]) => (
                <button
                  key={op}
                  type="button"
                  disabled={!snap.hasSelection || snap.selectionBusy}
                  data-modify-sel={op}
                  onClick={() => void engine.modifySelection(op, { radius: modifyRadius })}
                  className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F] disabled:opacity-45"
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                disabled={!snap.hasSelection}
                onClick={() => engine.startSelectionTransform()}
                className="rounded-lg border border-[#3B1F16] bg-[#E0F2FE] py-1 text-[10px] font-extrabold hover:bg-[#7DD3FC] disabled:opacity-45"
              >
                Transform
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={!snap.hasSelection || snap.selectionBusy}
                onClick={() => void engine.modifySelection('grow', { tolerance: snap.wandTolerance })}
                className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFF0F6] disabled:opacity-45"
              >
                Grow Nearby Colors
              </button>
              <button
                type="button"
                disabled={!snap.hasSelection || snap.selectionBusy}
                onClick={() => void engine.modifySelection('similar', { tolerance: snap.wandTolerance })}
                className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFF0F6] disabled:opacity-45"
              >
                Select Similar Colors
              </button>
            </div>
          </div>

          {/* Saved Cutout Channels */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#F3E8FF] p-3">
            <p className="font-display text-xs font-extrabold text-[#3B1F16]">
              Saved Cutout Channels ({snap.savedChannels.length})
            </p>
            <div className="flex min-w-0 gap-1">
              <input
                type="text"
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                placeholder="Name (e.g. Sky, Piggy)..."
                className="comic-input min-w-0 flex-1 py-1 text-[11px]"
              />
              <button
                type="button"
                disabled={!snap.hasSelection}
                data-save-selection-channel
                onClick={() => {
                  engine.saveSelectionChannel(channelName);
                  setChannelName('');
                }}
                className="shrink-0 rounded-xl border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-1 text-[10px] font-extrabold disabled:opacity-45"
              >
                Save
              </button>
            </div>
            {snap.savedChannels.length > 0 && (
              <div className="space-y-1">
                {snap.savedChannels.map((ch) => (
                  <div
                    key={ch.id}
                    data-saved-channel-id={ch.id}
                    className="flex items-center justify-between gap-1 rounded-xl border border-[#3B1F16] bg-white px-2 py-1 text-[10px]"
                  >
                    <span className="min-w-0 truncate font-extrabold">{ch.name}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => engine.loadSelectionChannel(ch.id)}
                        className="rounded border border-[#3B1F16] bg-[#E0F2FE] px-1.5 py-0.5 font-extrabold hover:bg-[#7DD3FC]"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => engine.applyChannelToLayerMask(ch.id)}
                        className="rounded border border-[#3B1F16] bg-[#DCFCE7] px-1.5 py-0.5 font-extrabold hover:bg-[#57CC99]"
                      >
                        Mask
                      </button>
                      <button
                        type="button"
                        onClick={() => engine.deleteSelectionChannel(ch.id)}
                        aria-label={`Delete ${ch.name}`}
                        className="rounded p-0.5 text-[#FF5470] hover:bg-[#FFF0F6]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Crop className="h-4 w-4 text-[#FF5470]" /> Canvas Size &amp; Crop
            </p>
            <p className="text-[11px] font-bold text-[#5C3629]">
              Current: {snap.doc.width} × {snap.doc.height} px ({snap.doc.dpi} DPI)
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => engine.setResizeCanvasModalOpen(true)}
                className="comic-btn comic-btn-white py-1.5 text-[11px]"
              >
                Resize Canvas
              </button>
              <button
                type="button"
                onClick={() => engine.startCrop()}
                className="comic-btn comic-btn-yellow py-1.5 text-[11px]"
              >
                Crop &amp; Straighten
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: A/B/C LOOK SNAPSHOTS */}
      {activeTab === 'looks' && (
        <div className="space-y-3 text-xs">
          <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Bookmark className="h-4 w-4 text-[#FF5470]" /> A / B / C Look Snapshots
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#5C3629]">
              Save up to 3 versions of your edit and compare any of them side-by-side using the Split Curtain!
            </p>

            <div className="mt-3 space-y-2">
              {(['A', 'B', 'C'] as const).map((slotId) => {
                const saved = snap.doc.snapshots.find((s) => s.id === slotId);
                const comparing =
                  snap.splitBeforeAfter.enabled && snap.splitBeforeAfter.compareSnapshotId === slotId;
                return (
                  <div
                    key={slotId}
                    className="flex items-center gap-2 rounded-xl border-2 border-[#3B1F16] bg-white p-2"
                  >
                    <div className="checkerboard-bg flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#3B1F16]/40">
                      {saved?.thumbUrl ? (
                        <img src={saved.thumbUrl} alt={`Look ${slotId}`} className="h-full w-full object-contain" />
                      ) : (
                        <span className="font-display text-sm font-extrabold text-[#6B4436]">
                          {slotId}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-xs font-extrabold">Look {slotId}</p>
                      <p className="text-[10px] font-semibold text-[#6B4436]">
                        {saved ? 'Saved & ready to compare' : 'Empty slot'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => engine.saveLookSnapshot(slotId)}
                        className="rounded-lg border border-[#3B1F16] bg-[#FFD23F] px-2 py-1 text-[10px] font-extrabold"
                      >
                        Save
                      </button>
                      {saved && (
                        <>
                          <button
                            type="button"
                            onClick={() => engine.applyLookSnapshot(slotId)}
                            className="rounded-lg border border-[#3B1F16] bg-white px-2 py-1 text-[10px] font-extrabold hover:bg-[#FFF0F6]"
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => engine.setSplitCompareTarget(slotId)}
                            className={`rounded-lg border border-[#3B1F16] px-1.5 py-1 text-[10px] font-extrabold ${
                              comparing ? 'bg-[#57CC99]' : 'bg-white'
                            }`}
                            title={`Compare Look ${slotId} on left side of Split Curtain`}
                          >
                            <SplitSquareHorizontal className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => engine.setSplitCompareTarget('original')}
              className="comic-btn comic-btn-sky mt-3 w-full py-1.5 text-[11px]"
            >
              <SplitSquareHorizontal className="h-3.5 w-3.5" /> Compare Against Original Photo
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
