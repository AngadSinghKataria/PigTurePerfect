import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Copy,
  Crop,
  Eye,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  Layers,
  Lock,
  Pipette,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { panelRegistry } from '@/lib/studio/registries';
import {
  BLEND_MODE_META,
  isLayerLocked,
  type BlendMode27,
  type VectorMaskPreset,
} from '@/lib/studio/types';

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

  const activeLayer = engine.getActiveLayer();
  const isPro = snap.workspaceMode === 'pro';
  const blendOptions = BLEND_MODE_META.filter((b) => isPro || !b.proOnly);
  const rootLayersTopDown = [...snap.doc.rootOrder]
    .reverse()
    .map((id) => snap.doc.layersById[id])
    .filter(Boolean);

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

      {/* TAB 1: LAYERS & PROPERTIES */}
      {activeTab === 'layers' && (
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Layers className="h-4 w-4 text-[#FF5470]" /> Layers ({snap.doc.rootOrder.length})
            </p>
            <button
              type="button"
              onClick={() => engine.flattenLayers()}
              className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              title="Merge all visible layers into one single image"
            >
              Merge All
            </button>
          </div>

          {/* Add Layer Kind Buttons */}
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            {(
              [
                ['adjustment', '+ Glow'],
                ['vector', '+ Shape'],
                ['text', '+ Text'],
                ['fill', '+ Fill'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => engine.addLayerKind(k)}
                className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              >
                {lbl}
              </button>
            ))}
          </div>

          {isPro && (
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => engine.addLayerKind('raster')}
                className="rounded-xl border-2 border-[#3B1F16] bg-[#DCFCE7] py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              >
                + Paint Layer
              </button>
              <button
                type="button"
                onClick={() => engine.addLayerKind('group')}
                className="rounded-xl border-2 border-[#3B1F16] bg-[#F3E8FF] py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
              >
                + Layer Folder
              </button>
            </div>
          )}

          {/* Layer Stack List */}
          <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
            {rootLayersTopDown.map((l) => {
              const isSelected = l.id === activeLayer?.id;
              const locked = isLayerLocked(l);
              return (
                <div
                  key={l.id}
                  onClick={() => engine.setActiveLayer(l.id)}
                  className={`flex min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-xl border-2 border-[#3B1F16] px-2 py-1.5 text-xs ${
                    isSelected ? 'bg-[#FFB8D9] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.toggleLayerVisibility(l.id);
                      }}
                      aria-label="Toggle visibility"
                    >
                      {l.visible ? (
                        <Eye className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 shrink-0 opacity-40" />
                      )}
                    </button>
                    <span className="truncate font-extrabold">{l.name}</span>
                    {l.mask?.enabled && (
                      <span className="shrink-0 rounded border border-[#3B1F16]/40 bg-white px-1 text-[9px] font-extrabold">
                        Mask
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.reorderRootLayer(l.id, 'up');
                      }}
                      aria-label="Move layer up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.reorderRootLayer(l.id, 'down');
                      }}
                      aria-label="Move layer down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.toggleLayerLock(l.id);
                      }}
                      aria-label="Toggle lock"
                    >
                      {locked ? (
                        <Lock className="h-3 w-3 text-[#FF5470]" />
                      ) : (
                        <Unlock className="h-3 w-3 opacity-50" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.duplicateLayer(l.id);
                      }}
                      aria-label="Duplicate layer"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.deleteLayer(l.id);
                      }}
                      aria-label="Delete layer"
                    >
                      <Trash2 className="h-3 w-3 text-[#FF5470]" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Layer Properties */}
          {activeLayer && (
            <div className="max-h-[340px] space-y-2.5 overflow-y-auto border-t-2 border-[#3B1F16]/15 pt-2.5 pr-0.5 text-xs">
              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-0.5 block text-[10px] font-extrabold">Blend Style</label>
                  <select
                    value={activeLayer.blendMode}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { blendMode: e.target.value as BlendMode27 },
                        true,
                        'Changed Blend Style'
                      )
                    }
                    className="comic-input w-full min-w-0 py-1 text-xs"
                  >
                    {blendOptions.map((b) => (
                      <option key={b.value} value={b.value}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="text-[10px] font-extrabold">
                    See-Through (Opacity): {activeLayer.opacity}%
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={activeLayer.opacity}
                    onChange={(e) =>
                      engine.updateActiveLayer({ opacity: Number(e.target.value) }, false)
                    }
                    className="pig-slider"
                  />
                </div>
              </div>

              {isPro && (
                <div>
                  <label className="text-[10px] font-extrabold">
                    Layer Body Only (Fill): {activeLayer.fillOpacity}%
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={activeLayer.fillOpacity}
                    onChange={(e) =>
                      engine.updateActiveLayer({ fillOpacity: Number(e.target.value) }, false)
                    }
                    className="pig-slider"
                  />
                </div>
              )}

              {/* Hide / Shape Cutout Mask Controls */}
              <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-display font-extrabold">Hide / Shape Cutout Mask</span>
                  <label className="flex items-center gap-1 text-[10px] font-bold">
                    <input
                      type="checkbox"
                      checked={snap.showMaskOverlay}
                      onChange={(e) => engine.setShowMaskOverlay(e.target.checked)}
                      className="accent-[#FF5470]"
                    />
                    Pink Mask
                  </label>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['none', 'circle', 'rounded', 'star', 'pig'] as VectorMaskPreset[]).map((vm) => (
                    <button
                      key={vm}
                      type="button"
                      onClick={() => engine.setVectorMaskPreset(vm)}
                      className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold capitalize ${
                        (activeLayer.mask?.vectorPreset ?? 'none') === vm ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      {vm}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => engine.setMaskBrushVal(0)}
                    className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${
                      snap.activeTool === 'mask-paint' && snap.maskBrushVal === 0
                        ? 'bg-[#3B1F16] text-white'
                        : 'bg-white'
                    }`}
                  >
                    Hide (Erase)
                  </button>
                  <button
                    type="button"
                    onClick={() => engine.setMaskBrushVal(128)}
                    className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${
                      snap.activeTool === 'mask-paint' && snap.maskBrushVal === 128
                        ? 'bg-gray-600 text-white'
                        : 'bg-white'
                    }`}
                  >
                    Half-Fade
                  </button>
                  <button
                    type="button"
                    onClick={() => engine.setMaskBrushVal(255)}
                    className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${
                      snap.activeTool === 'mask-paint' && snap.maskBrushVal === 255
                        ? 'bg-[#57CC99]'
                        : 'bg-white'
                    }`}
                  >
                    Bring Back
                  </button>
                  <button
                    type="button"
                    onClick={() => engine.invertActiveMask()}
                    className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-bold"
                  >
                    Flip Mask
                  </button>
                  <button
                    type="button"
                    onClick={() => engine.featherActiveMask(6)}
                    className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-bold"
                  >
                    Soft Edge
                  </button>
                </div>
              </div>

              {/* Transform Controls */}
              {activeLayer.kind !== 'adjustment' && activeLayer.kind !== 'fill' && (
                <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-display font-extrabold">Size, Spin &amp; 3D Tilt</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          engine.updateActiveLayer(
                            { transform: { ...activeLayer.transform, flipH: !activeLayer.transform.flipH } },
                            true,
                            'Flipped Horizontally'
                          )
                        }
                        className="rounded border border-[#3B1F16] bg-white p-1"
                        title="Flip Left/Right"
                      >
                        <FlipHorizontal className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          engine.updateActiveLayer(
                            { transform: { ...activeLayer.transform, flipV: !activeLayer.transform.flipV } },
                            true,
                            'Flipped Vertically'
                          )
                        }
                        className="rounded border border-[#3B1F16] bg-white p-1"
                        title="Flip Up/Down"
                      >
                        <FlipVertical className="h-3 w-3" />
                      </button>
                      {activeLayer.kind === 'image' && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextMode =
                              activeLayer.transform.warpMode === 'perspective' ? 'none' : 'perspective';
                            engine.updateActiveLayer(
                              { transform: { ...activeLayer.transform, warpMode: nextMode } },
                              true,
                              nextMode === 'perspective' ? 'Enabled 3D Tilt' : 'Reset 3D Tilt'
                            );
                            if (nextMode === 'perspective') engine.selectTool('perspective');
                          }}
                          className={`rounded border border-[#3B1F16] px-1.5 text-[10px] font-extrabold ${
                            activeLayer.transform.warpMode === 'perspective' ? 'bg-[#FFD23F]' : 'bg-white'
                          }`}
                        >
                          3D Tilt
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold">
                        Size: {Math.round(activeLayer.transform.scaleX * 100)}%
                      </label>
                      <input
                        type="range"
                        min={0.1}
                        max={3}
                        step={0.05}
                        value={activeLayer.transform.scaleX}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          engine.updateActiveLayer(
                            { transform: { ...activeLayer.transform, scaleX: v, scaleY: v } },
                            false
                          );
                        }}
                        className="pig-slider"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold">
                        Spin: {Math.round(activeLayer.transform.rotation)}°
                      </label>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        value={activeLayer.transform.rotation}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { transform: { ...activeLayer.transform, rotation: Number(e.target.value) } },
                            false
                          )
                        }
                        className="pig-slider"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Kind-specific: Adjustment */}
              {activeLayer.kind === 'adjustment' && activeLayer.adjustment?.type === 'basic-glow' && (
                <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <p className="font-display font-extrabold">Color Glow-Up Sliders</p>
                  {(
                    [
                      ['brightness', 'Brightness', 40, 180, '%'],
                      ['contrast', 'Contrast', 40, 200, '%'],
                      ['saturation', 'Color Pop (Sat)', 0, 220, '%'],
                      ['hue', 'Color Shift (Hue)', -180, 180, '°'],
                      ['blur', 'Soft Blur', 0, 12, 'px'],
                    ] as const
                  ).map(([key, lbl, min, max, unit]) => {
                    const adj = activeLayer.adjustment as Extract<
                      NonNullable<typeof activeLayer.adjustment>,
                      { type: 'basic-glow' }
                    >;
                    return (
                      <div key={key}>
                        <label className="text-[10px] font-bold">
                          {lbl}: {adj[key]}
                          {unit}
                        </label>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          value={adj[key]}
                          onChange={(e) =>
                            engine.updateActiveLayer(
                              { adjustment: { ...adj, [key]: Number(e.target.value) } },
                              false
                            )
                          }
                          className="pig-slider"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Kind-specific: Text */}
              {activeLayer.kind === 'text' && activeLayer.text && (
                <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <input
                    type="text"
                    value={activeLayer.text.text}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { text: { ...activeLayer.text!, text: e.target.value } },
                        false
                      )
                    }
                    className="comic-input w-full min-w-0 py-1 text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Fill
                      <input
                        type="color"
                        value={activeLayer.text.fillColor}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { text: { ...activeLayer.text!, fillColor: e.target.value } },
                            false
                          )
                        }
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Outline
                      <input
                        type="color"
                        value={activeLayer.text.strokeColor}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { text: { ...activeLayer.text!, strokeColor: e.target.value } },
                            false
                          )
                        }
                      />
                    </label>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold">Size: {activeLayer.text.fontSize}px</label>
                    <input
                      type="range"
                      min={18}
                      max={220}
                      value={activeLayer.text.fontSize}
                      onChange={(e) =>
                        engine.updateActiveLayer(
                          { text: { ...activeLayer.text!, fontSize: Number(e.target.value) } },
                          false
                        )
                      }
                      className="pig-slider"
                    />
                  </div>
                </div>
              )}

              {/* Kind-specific: Vector Shape */}
              {activeLayer.kind === 'vector' && activeLayer.vector && (
                <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(['rect', 'circle', 'star', 'speech', 'pig'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          engine.updateActiveLayer(
                            { vector: { ...activeLayer.vector!, shapeType: st } },
                            true,
                            `Changed Shape to ${st}`
                          )
                        }
                        className={`rounded border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold capitalize ${
                          activeLayer.vector?.shapeType === st ? 'bg-[#FFD23F]' : 'bg-white'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Fill
                      <input
                        type="color"
                        value={activeLayer.vector.fillColor}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { vector: { ...activeLayer.vector!, fillColor: e.target.value } },
                            false
                          )
                        }
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Outline
                      <input
                        type="color"
                        value={activeLayer.vector.strokeColor}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { vector: { ...activeLayer.vector!, strokeColor: e.target.value } },
                            false
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Kind-specific: Fill / Pattern */}
              {activeLayer.kind === 'fill' && activeLayer.fill && (
                <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(['solid', 'polka', 'stripes', 'gradient', 'radial-gradient'] as const).map((pt) => (
                      <button
                        key={pt}
                        type="button"
                        onClick={() =>
                          engine.updateActiveLayer(
                            { fill: { ...activeLayer.fill!, fillType: pt } },
                            true,
                            `Changed Fill to ${pt}`
                          )
                        }
                        className={`rounded border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold capitalize ${
                          activeLayer.fill?.fillType === pt ? 'bg-[#FFD23F]' : 'bg-white'
                        }`}
                      >
                        {pt}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Color 1
                      <input
                        type="color"
                        value={activeLayer.fill.color1}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { fill: { ...activeLayer.fill!, color1: e.target.value } },
                            false
                          )
                        }
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Color 2
                      <input
                        type="color"
                        value={activeLayer.fill.color2}
                        onChange={(e) =>
                          engine.updateActiveLayer(
                            { fill: { ...activeLayer.fill!, color2: e.target.value } },
                            false
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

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
