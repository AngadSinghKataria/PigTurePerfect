import React from 'react';
import { Bookmark, Crop, Scissors, SplitSquareHorizontal } from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { panelRegistry } from '@/lib/studio/registries';
import { LayerStackPanel } from './layers/LayerStackPanel';

interface RightInspectorDockProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const RightInspectorDock: React.FC<RightInspectorDockProps> = ({ engine, snap }) => {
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
      <div className="flex min-w-0 flex-wrap gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1">
        {panels.map((panel) => (
          <button
            key={panel.id}
            type="button"
            onClick={() => engine.setActiveInspectorTab(panel.id)}
            data-inspector-tab={panel.id}
            className={`min-w-0 flex-1 rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors ${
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

      {/* TAB 2: CUTOUT & CANVAS */}
      {activeTab === 'cutout' && (
        <div className="space-y-3 text-xs">
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Scissors className="h-4 w-4 text-[#FF5470]" /> Cutout Settings
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['replace', 'New'],
                  ['add', '+ Add'],
                  ['subtract', '- Cut'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => engine.setSelCombine(m)}
                  className={`rounded-lg border border-[#3B1F16] py-1 text-[11px] font-extrabold ${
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
                max={24}
                value={snap.selFeather}
                onChange={(e) => engine.setSelFeather(Number(e.target.value))}
                className="pig-slider"
              />
            </div>

            <div>
              <label className="font-bold">Magic Wand Color Match: {snap.wandTolerance}%</label>
              <input
                type="range"
                min={5}
                max={80}
                value={snap.wandTolerance}
                onChange={(e) => engine.setWandTolerance(Number(e.target.value))}
                className="pig-slider"
              />
            </div>

            <label className="flex items-center gap-1.5 font-bold">
              <input
                type="checkbox"
                checked={snap.wandContiguous}
                onChange={(e) => engine.setWandContiguous(e.target.checked)}
                className="accent-[#FF5470]"
              />
              Connected Area Only
            </label>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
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
                Clear
              </button>
              <button
                type="button"
                onClick={() => engine.invertSelection()}
                disabled={!snap.hasSelection}
                className="rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[11px] font-extrabold disabled:opacity-50"
              >
                Flip Cutout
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
