import React from 'react';
import {
  Brush,
  Check,
  Magnet,
  Pipette,
  RotateCcw,
  Scissors,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { SelectionCombineMode } from '@/lib/engines/selection';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';

interface SelectionOptionsBarProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

const SELECTION_TOOL_IDS = new Set<string>([
  'sel-rect',
  'sel-ellipse',
  'sel-lasso',
  'sel-poly',
  'sel-magnetic',
  'sel-quick',
  'sel-pen',
  'sel-wand',
]);

const COMBINE_MODES: ReadonlyArray<{
  id: SelectionCombineMode;
  label: string;
  title: string;
}> = [
  { id: 'replace', label: 'New', title: 'Start a fresh cutout (Replace)' },
  { id: 'add', label: '+ Add', title: 'Add to current cutout (Hold Shift)' },
  { id: 'subtract', label: '- Cut', title: 'Subtract from current cutout (Hold Alt)' },
  { id: 'intersect', label: '∩ Overlap', title: 'Keep only overlapping area (Hold Shift+Alt)' },
];

export const SelectionOptionsBar: React.FC<SelectionOptionsBarProps> = ({ engine, snap }) => {
  const isSelectionTool = SELECTION_TOOL_IDS.has(snap.activeTool);
  if (!isSelectionTool && !snap.hasSelection) return null;

  return (
    <div
      data-selection-options-bar
      className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-2.5 py-1.5 text-[11px] shadow-[2px_2px_0_#3B1F16]"
    >
      {/* Left: Combine Mode Switcher + Active Tool Specific Controls */}
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Cutout combine mode"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border-2 border-[#3B1F16] bg-white p-0.5"
        >
          {COMBINE_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              title={m.title}
              data-combine-mode={m.id}
              onClick={() => engine.setSelCombine(m.id)}
              className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold transition-colors ${
                snap.selCombine === m.id
                  ? 'bg-[#FF85B3] text-[#3B1F16]'
                  : 'text-[#5C3629] hover:bg-[#FFF9F2]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Marquee / Lasso / Poly / Pen: Feather + Modifier Tip */}
        {(snap.activeTool === 'sel-rect' ||
          snap.activeTool === 'sel-ellipse' ||
          snap.activeTool === 'sel-lasso' ||
          snap.activeTool === 'sel-poly' ||
          snap.activeTool === 'sel-pen') && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 font-bold text-[#3B1F16]">
              <span>Soft Edge: {snap.selFeather}px</span>
              <input
                type="range"
                min={0}
                max={32}
                value={snap.selFeather}
                onChange={(e) => engine.setSelFeather(Number(e.target.value))}
                className="pig-slider w-20"
              />
            </label>
            {(snap.activeTool === 'sel-rect' || snap.activeTool === 'sel-ellipse') && (
              <span className="hidden text-[10px] font-semibold text-[#6B4436] xl:inline">
                Shift = Square/Circle • Alt = From Center
              </span>
            )}
          </div>
        )}

        {/* Magic Wand controls */}
        {snap.activeTool === 'sel-wand' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#3B1F16]">
              <Wand2 className="h-3.5 w-3.5 text-[#FF5470]" />
            </span>
            <label className="flex items-center gap-1 font-bold">
              <span>Match: {snap.wandTolerance}%</span>
              <input
                type="range"
                min={1}
                max={95}
                value={snap.wandTolerance}
                onChange={(e) => engine.setWandTolerance(Number(e.target.value))}
                className="pig-slider w-20"
              />
            </label>
            <label className="flex items-center gap-1 font-bold">
              <input
                type="checkbox"
                checked={snap.wandContiguous}
                onChange={(e) => engine.setWandContiguous(e.target.checked)}
                className="accent-[#FF5470]"
              />
              Connected
            </label>
            <label className="flex items-center gap-1 font-bold">
              <input
                type="checkbox"
                checked={snap.wandAntiAlias}
                onChange={(e) => engine.setWandAntiAlias(e.target.checked)}
                className="accent-[#FF5470]"
              />
              Smooth AA
            </label>
            <label className="flex items-center gap-1 font-bold">
              <input
                type="checkbox"
                checked={snap.wandSampleAllLayers}
                onChange={(e) => engine.setWandSampleAllLayers(e.target.checked)}
                className="accent-[#FF5470]"
              />
              All Layers
            </label>
          </div>
        )}

        {/* Quick Select Brush controls */}
        {snap.activeTool === 'sel-quick' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#3B1F16]">
              <Brush className="h-3.5 w-3.5 text-[#FF5470]" />
            </span>
            <div className="inline-flex rounded-lg border border-[#3B1F16] bg-white p-0.5">
              <button
                type="button"
                onClick={() => engine.setQuickBrushMode('add')}
                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                  snap.quickBrushMode === 'add' ? 'bg-[#57CC99] text-[#3B1F16]' : 'text-[#5C3629]'
                }`}
              >
                + Select
              </button>
              <button
                type="button"
                onClick={() => engine.setQuickBrushMode('subtract')}
                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                  snap.quickBrushMode === 'subtract' ? 'bg-[#3B1F16] text-white' : 'text-[#5C3629]'
                }`}
              >
                - Erase
              </button>
            </div>
            <label className="flex items-center gap-1 font-bold">
              <span>Brush: {snap.quickBrushSize}px</span>
              <input
                type="range"
                min={8}
                max={120}
                value={snap.quickBrushSize}
                onChange={(e) => engine.setQuickBrushSize(Number(e.target.value))}
                className="pig-slider w-20"
              />
            </label>
            <label className="flex items-center gap-1 font-bold">
              <span>Reach: {snap.quickBrushSensitivity}</span>
              <input
                type="range"
                min={10}
                max={80}
                value={snap.quickBrushSensitivity}
                onChange={(e) => engine.setQuickBrushSensitivity(Number(e.target.value))}
                className="pig-slider w-16"
              />
            </label>
          </div>
        )}

        {/* Magnetic Lasso controls */}
        {snap.activeTool === 'sel-magnetic' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#3B1F16]">
              <Magnet className="h-3.5 w-3.5 text-[#FF5470]" /> Snap
            </span>
            <label className="flex items-center gap-1 font-bold">
              <span>Width: {snap.magneticSearchWidth}px</span>
              <input
                type="range"
                min={10}
                max={44}
                value={snap.magneticSearchWidth}
                onChange={(e) => engine.setMagneticSearchWidth(Number(e.target.value))}
                className="pig-slider w-16"
              />
            </label>
            {snap.magneticAnchors.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => engine.undoMagneticAnchor()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                  title="Undo last anchor pin (Backspace)"
                >
                  <RotateCcw className="h-3 w-3" /> Undo Pin
                </button>
                {snap.magneticAnchors.length >= 3 && (
                  <button
                    type="button"
                    onClick={() => engine.closeMagneticLasso(false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-[#57CC99] px-2 py-0.5 text-[10px] font-extrabold"
                  >
                    <Check className="h-3 w-3" /> Finish ({snap.magneticAnchors.length})
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Right: Pro Selection Dialog Shortcuts */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {snap.selectionBusy && (
          <span className="rounded-lg bg-[#FFD23F] px-2 py-0.5 text-[10px] font-extrabold text-[#3B1F16]">
            Working...
          </span>
        )}
        <button
          type="button"
          onClick={() => engine.setColorRangeModalOpen(true)}
          data-open-color-range
          className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          title="Pick matching colors anywhere on your picture with a smooth Fuzziness slider"
        >
          <Pipette className="h-3 w-3 text-[#FF5470]" /> Color Range
        </button>
        <button
          type="button"
          onClick={() => engine.setRefineEdgeModalOpen(true)}
          disabled={!snap.hasSelection}
          data-open-refine-edge
          className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[10px] font-extrabold text-[#3B1F16] hover:bg-[#FFE27A] disabled:opacity-45"
          title="Select & Mask: smart guided filter for wispy hair, fur, soft edges & halo cleanup"
        >
          <Sparkles className="h-3 w-3" /> Refine Hair &amp; Edges
        </button>
        {!isSelectionTool && snap.hasSelection && (
          <button
            type="button"
            onClick={() => engine.setActiveInspectorTab('cutout')}
            className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFF9F2]"
          >
            <Scissors className="h-3 w-3 text-[#FF5470]" /> Cutout Tools
          </button>
        )}
      </div>
    </div>
  );
};
