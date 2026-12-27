import React, { useState } from 'react';
import {
  Combine,
  FileCode2,
  MousePointer2,
  PenTool,
  Scissors,
  Shapes,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  flattenLayerIdsBottomToTop,
  type PigStickerStyle,
  type StudioLayerNode,
  type VectorFillType,
  type VectorShapePayload,
  type VectorStrokeAlign,
  type VectorStrokeCap,
  type VectorStrokeDashStyle,
  type VectorStrokeJoin,
} from '@/lib/studio/types';
import type { PathBooleanOp } from '@/lib/studio/vector/bezierPath';

interface VectorShapeInspectorProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

const SHAPE_GALLERY: ReadonlyArray<{
  type: VectorShapePayload['shapeType'];
  label: string;
}> = [
  { type: 'rect', label: 'Rect' },
  { type: 'circle', label: 'Ellipse' },
  { type: 'polygon', label: 'Polygon' },
  { type: 'star', label: 'Star' },
  { type: 'arrow', label: 'Arrow' },
  { type: 'speech', label: 'Bubble' },
  { type: 'heart', label: 'Heart' },
  { type: 'pig', label: 'Piggy' },
];

export const VectorShapeInspector: React.FC<VectorShapeInspectorProps> = ({ engine, snap }) => {
  const [svgInput, setSvgInput] = useState('');
  const [booleanPartnerId, setBooleanPartnerId] = useState<string>('');

  const activeLayer = engine.getActiveLayer();
  const vecLayer = activeLayer?.kind === 'vector' && activeLayer.vector ? activeLayer : null;
  const v = vecLayer?.vector ?? null;

  const otherVectorLayers: StudioLayerNode[] = flattenLayerIdsBottomToTop(snap.doc)
    .map((id) => snap.doc.layersById[id])
    .filter((l): l is StudioLayerNode => Boolean(l && l.kind === 'vector' && l.id !== vecLayer?.id));

  const patchVector = (patch: Partial<VectorShapePayload>, recordHistory = false, label = 'Edited Vector Shape') => {
    if (!vecLayer || !v) return;
    engine.updateLayer(vecLayer.id, { vector: { ...v, ...patch } }, recordHistory, label);
  };

  const corners: [number, number, number, number] = v?.cornerRadii ?? [
    v?.cornerRadius ?? 16,
    v?.cornerRadius ?? 16,
    v?.cornerRadius ?? 16,
    v?.cornerRadius ?? 16,
  ];

  const gradStops = v?.fillGradient?.stops ?? [
    { offset: 0, color: v?.fillColor ?? '#FF85B3' },
    { offset: 1, color: '#FFD23F' },
  ];

  const handleSvgFileUpload = async (file: File) => {
    const text = await file.text();
    engine.importSvgVectorLayer(text);
  };

  return (
    <div data-vector-inspector className="max-h-[580px] space-y-3 overflow-y-auto pr-0.5 text-xs">
      {/* 1. Parametric Shape Creator & Bezier Pen Launcher */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Shapes className="h-4 w-4 text-[#FF5470]" /> Shapes &amp; Stickers
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => engine.selectTool('vec-pen')}
              data-vector-start-pen
              className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                snap.activeTool === 'vec-pen' ? 'bg-[#FF5470] text-white' : 'bg-white hover:bg-[#FFD23F]'
              }`}
              title="Click corners, drag smooth curves, Alt-drag to break handles (P)"
            >
              <PenTool className="h-3 w-3" /> Pen (P)
            </button>
            <button
              type="button"
              onClick={() => engine.selectTool('direct-select')}
              data-vector-start-direct
              className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                snap.activeTool === 'direct-select' ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white hover:bg-[#FFF0F6]'
              }`}
              title="Drag individual Bezier anchors & curve handles live on canvas (A)"
            >
              <MousePointer2 className="h-3 w-3" /> Points (A)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1">
          {SHAPE_GALLERY.map((item) => {
            const isCurrent = v?.shapeType === item.type;
            return (
              <button
                key={item.type}
                type="button"
                data-add-shape={item.type}
                onClick={() => {
                  engine.setShapeToolPreset(item.type);
                  engine.addParametricShapeLayer(item.type);
                }}
                className={`rounded-xl border-2 border-[#3B1F16] px-1.5 py-1 text-[10px] font-extrabold transition-colors ${
                  isCurrent ? 'bg-[#FFD23F]' : 'bg-white hover:bg-[#FFF0F6]'
                }`}
              >
                + {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Active Bezier Pen Draft Controls */}
      {snap.penDraftPath && snap.penDraftPath.anchors.length > 0 && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
          <p className="font-display text-xs font-extrabold text-[#3B1F16]">
            Active Bezier Pen Path ({snap.penDraftPath.anchors.length} anchors)
          </p>
          <p className="text-[10px] font-semibold text-[#5C3629]">
            Click for sharp corners, click-drag for smooth Bezier handles, Alt-drag to break tangents.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => engine.commitPenDraftAsVectorLayer('both')}
              disabled={snap.penDraftPath.anchors.length < 2}
              className="rounded-lg border-2 border-[#3B1F16] bg-[#57CC99] py-1 text-[10px] font-extrabold disabled:opacity-45"
            >
              Finish Vector Path
            </button>
            <button
              type="button"
              onClick={() => engine.commitPenDraftAsVectorLayer('stroke')}
              disabled={snap.penDraftPath.anchors.length < 2}
              className="rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F] disabled:opacity-45"
            >
              Stroke Path
            </button>
            <button
              type="button"
              onClick={() => engine.commitPenDraftAsVectorLayer('fill')}
              disabled={snap.penDraftPath.anchors.length < 3}
              className="rounded-lg border-2 border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F] disabled:opacity-45"
            >
              Fill Path
            </button>
            <button
              type="button"
              onClick={() => engine.penDraftToSelection()}
              disabled={snap.penDraftPath.anchors.length < 3}
              className="rounded-lg border-2 border-[#3B1F16] bg-[#E0F2FE] py-1 text-[10px] font-extrabold disabled:opacity-45"
            >
              Path → Selection
            </button>
            <button
              type="button"
              onClick={() => engine.penDraftToVectorMask()}
              disabled={snap.penDraftPath.anchors.length < 3}
              className="rounded-lg border-2 border-[#3B1F16] bg-[#F3E8FF] py-1 text-[10px] font-extrabold disabled:opacity-45"
            >
              Path → Vector Mask
            </button>
            <button
              type="button"
              onClick={() => engine.clearPenDraftPath()}
              className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-bold text-[#FF5470]"
            >
              Discard Draft
            </button>
          </div>
        </div>
      )}

      {/* 3. Selected Vector Layer Properties */}
      {vecLayer && v ? (
        <>
          <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <p className="min-w-0 truncate font-display text-xs font-extrabold text-[#3B1F16]">
                Selected: {vecLayer.name}
              </p>
              {v.shapeType !== 'path' ? (
                <button
                  type="button"
                  data-convert-shape-to-path
                  onClick={() => {
                    engine.convertActiveShapeToPath();
                    engine.selectTool('direct-select');
                  }}
                  className="rounded-lg border border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[10px] font-extrabold"
                >
                  Unlock Bezier Points
                </button>
              ) : (
                <span className="rounded-full border border-[#3B1F16]/30 bg-[#DCFCE7] px-2 py-0.5 text-[9px] font-extrabold text-[#14532D]">
                  {v.path?.anchors.length ?? 0} Bezier Anchors
                </span>
              )}
            </div>

            {/* Parametric Controls */}
            {v.shapeType !== 'path' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold">Width: {Math.round(v.width)}px</label>
                  <input
                    type="range"
                    min={24}
                    max={Math.max(900, snap.doc.width)}
                    value={Math.round(v.width)}
                    onChange={(e) => patchVector({ width: Number(e.target.value) })}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold">Height: {Math.round(v.height)}px</label>
                  <input
                    type="range"
                    min={24}
                    max={Math.max(900, snap.doc.height)}
                    value={Math.round(v.height)}
                    onChange={(e) => patchVector({ height: Number(e.target.value) })}
                    className="pig-slider"
                  />
                </div>
              </div>
            )}

            {/* Rectangle Per-Corner Radii */}
            {v.shapeType === 'rect' && (
              <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
                <p className="text-[10px] font-extrabold text-[#3B1F16]">Per-Corner Roundness (px)</p>
                <div className="grid grid-cols-4 gap-1">
                  {(['TL', 'TR', 'BR', 'BL'] as const).map((lbl, idx) => (
                    <label key={lbl} className="flex flex-col text-[9px] font-bold">
                      <span>{lbl}</span>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        value={corners[idx]}
                        onChange={(e) => {
                          const next = [...corners] as [number, number, number, number];
                          next[idx] = Math.max(0, Number(e.target.value) || 0);
                          patchVector({ cornerRadii: next, cornerRadius: next[0] });
                        }}
                        className="comic-input min-w-0 px-1 py-0.5 text-[10px]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Polygon & Star Controls */}
            {(v.shapeType === 'polygon' || v.shapeType === 'star') && (
              <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
                <div>
                  <label className="text-[10px] font-bold">
                    {v.shapeType === 'star' ? 'Star Points' : 'Polygon Sides'}: {v.sides ?? 5}
                  </label>
                  <input
                    type="range"
                    min={3}
                    max={18}
                    value={v.sides ?? (v.shapeType === 'polygon' ? 6 : 5)}
                    onChange={(e) => patchVector({ sides: Number(e.target.value) })}
                    className="pig-slider"
                  />
                </div>
                {v.shapeType === 'star' && (
                  <div>
                    <label className="text-[10px] font-bold">
                      Inner Ratio: {Math.round((v.innerRatio ?? 0.46) * 100)}%
                    </label>
                    <input
                      type="range"
                      min={18}
                      max={85}
                      value={Math.round((v.innerRatio ?? 0.46) * 100)}
                      onChange={(e) => patchVector({ innerRatio: Number(e.target.value) / 100 })}
                      className="pig-slider"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Arrow Controls */}
            {v.shapeType === 'arrow' && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
                <div>
                  <label className="text-[10px] font-bold">
                    Head: {Math.round((v.arrowHeadRatio ?? 0.42) * 100)}%
                  </label>
                  <input
                    type="range"
                    min={20}
                    max={70}
                    value={Math.round((v.arrowHeadRatio ?? 0.42) * 100)}
                    onChange={(e) => patchVector({ arrowHeadRatio: Number(e.target.value) / 100 })}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold">
                    Shaft: {Math.round((v.arrowShaftRatio ?? 0.42) * 100)}%
                  </label>
                  <input
                    type="range"
                    min={15}
                    max={75}
                    value={Math.round((v.arrowShaftRatio ?? 0.42) * 100)}
                    onChange={(e) => patchVector({ arrowShaftRatio: Number(e.target.value) / 100 })}
                    className="pig-slider"
                  />
                </div>
              </div>
            )}

            {/* Speech Bubble Live Tail Controls */}
            {v.shapeType === 'speech' && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
                <div>
                  <label className="text-[10px] font-bold">
                    Tail Swing: {Math.round((v.tailX ?? -0.26) * 100)}%
                  </label>
                  <input
                    type="range"
                    min={-48}
                    max={48}
                    value={Math.round((v.tailX ?? -0.26) * 100)}
                    onChange={(e) => patchVector({ tailX: Number(e.target.value) / 100 })}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold">
                    Tail Reach: {Math.round((v.tailY ?? 0.58) * 100)}%
                  </label>
                  <input
                    type="range"
                    min={30}
                    max={85}
                    value={Math.round((v.tailY ?? 0.58) * 100)}
                    onChange={(e) => patchVector({ tailY: Number(e.target.value) / 100 })}
                    className="pig-slider"
                  />
                </div>
              </div>
            )}

            {/* Piggy Sticker Variant */}
            {v.shapeType === 'pig' && (
              <div className="flex flex-wrap gap-1 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
                {(['face', 'snout', 'crown', 'ears'] as PigStickerStyle[]).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => patchVector({ pigStyle: style }, true, `Changed Pig Sticker to ${style}`)}
                    className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold capitalize ${
                      (v.pigStyle ?? 'face') === style ? 'bg-[#FFB8D9]' : 'bg-[#FFF9F2]'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            )}

            {/* Fill Style: Solid / Linear / Radial / None */}
            <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
              <p className="text-[10px] font-extrabold text-[#3B1F16]">Fill Color &amp; Gradient</p>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['solid', 'Solid'],
                    ['linear-gradient', 'Linear'],
                    ['radial-gradient', 'Radial'],
                    ['none', 'None'],
                  ] as Array<[VectorFillType, string]>
                ).map(([ft, lbl]) => (
                  <button
                    key={ft}
                    type="button"
                    onClick={() => patchVector({ fillType: ft }, true, `Fill: ${lbl}`)}
                    className={`rounded-lg border border-[#3B1F16] py-0.5 text-[10px] font-extrabold ${
                      (v.fillType ?? 'solid') === ft ? 'bg-[#FFD23F]' : 'bg-[#FFF9F2]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {(v.fillType ?? 'solid') === 'solid' && (
                <label className="flex items-center gap-2 text-[10px] font-bold">
                  <span>Color</span>
                  <input
                    type="color"
                    value={v.fillColor}
                    onChange={(e) => patchVector({ fillColor: e.target.value })}
                  />
                  <span className="font-mono text-[9px] text-[#5C3629]">{v.fillColor}</span>
                </label>
              )}

              {(v.fillType === 'linear-gradient' || v.fillType === 'radial-gradient') && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      Start
                      <input
                        type="color"
                        value={gradStops[0]?.color ?? '#FF85B3'}
                        onChange={(e) =>
                          patchVector({
                            fillGradient: {
                              angle: v.fillGradient?.angle ?? 45,
                              stops: [
                                { offset: 0, color: e.target.value },
                                { offset: 1, color: gradStops[1]?.color ?? '#FFD23F' },
                              ],
                            },
                          })
                        }
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[10px] font-bold">
                      End
                      <input
                        type="color"
                        value={gradStops[1]?.color ?? '#FFD23F'}
                        onChange={(e) =>
                          patchVector({
                            fillGradient: {
                              angle: v.fillGradient?.angle ?? 45,
                              stops: [
                                { offset: 0, color: gradStops[0]?.color ?? '#FF85B3' },
                                { offset: 1, color: e.target.value },
                              ],
                            },
                          })
                        }
                      />
                    </label>
                  </div>
                  {v.fillType === 'linear-gradient' && (
                    <div>
                      <label className="text-[10px] font-bold">
                        Angle: {v.fillGradient?.angle ?? 45}°
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        value={v.fillGradient?.angle ?? 45}
                        onChange={(e) =>
                          patchVector({
                            fillGradient: {
                              angle: Number(e.target.value),
                              stops: gradStops,
                            },
                          })
                        }
                        className="pig-slider"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Stroke Style: Color, Width, Dash, Align, Cap & Join */}
            <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-extrabold text-[#3B1F16]">Outline (Stroke)</p>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  <input
                    type="color"
                    value={v.strokeColor}
                    onChange={(e) => patchVector({ strokeColor: e.target.value })}
                  />
                  <span>{v.strokeWidth}px</span>
                </label>
              </div>
              <input
                type="range"
                min={0}
                max={36}
                value={v.strokeWidth}
                onChange={(e) => patchVector({ strokeWidth: Number(e.target.value) })}
                className="pig-slider"
              />
              <div className="grid grid-cols-3 gap-1">
                {(['solid', 'dashed', 'dotted'] as VectorStrokeDashStyle[]).map((ds) => (
                  <button
                    key={ds}
                    type="button"
                    onClick={() => patchVector({ strokeDashStyle: ds }, true, `Stroke: ${ds}`)}
                    className={`rounded-lg border border-[#3B1F16] py-0.5 text-[10px] font-extrabold capitalize ${
                      (v.strokeDashStyle ?? 'solid') === ds ? 'bg-[#FFD23F]' : 'bg-[#FFF9F2]'
                    }`}
                  >
                    {ds}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['inside', 'center', 'outside'] as VectorStrokeAlign[]).map((al) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => patchVector({ strokeAlign: al }, true, `Stroke align: ${al}`)}
                    className={`rounded-lg border border-[#3B1F16] py-0.5 text-[9px] font-extrabold capitalize ${
                      (v.strokeAlign ?? 'center') === al ? 'bg-[#E0F2FE]' : 'bg-white'
                    }`}
                  >
                    {al}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col text-[9px] font-bold">
                  <span>Line Cap</span>
                  <select
                    value={v.strokeCap ?? 'round'}
                    onChange={(e) => patchVector({ strokeCap: e.target.value as VectorStrokeCap }, true)}
                    className="comic-input py-0.5 text-[10px]"
                  >
                    <option value="round">Round</option>
                    <option value="butt">Flat (Butt)</option>
                    <option value="square">Square</option>
                  </select>
                </label>
                <label className="flex flex-col text-[9px] font-bold">
                  <span>Corner Join</span>
                  <select
                    value={v.strokeJoin ?? 'round'}
                    onChange={(e) => patchVector({ strokeJoin: e.target.value as VectorStrokeJoin }, true)}
                    className="comic-input py-0.5 text-[10px]"
                  >
                    <option value="round">Round</option>
                    <option value="miter">Sharp (Miter)</option>
                    <option value="bevel">Bevel</option>
                  </select>
                </label>
              </div>
            </div>

            {/* Direct Anchor Point Controls */}
            {v.shapeType === 'path' && snap.selectedAnchorIndex !== null && (
              <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/30 bg-[#FFF0F6] p-2">
                <p className="text-[10px] font-extrabold text-[#3B1F16]">
                  Selected Anchor #{snap.selectedAnchorIndex + 1}
                </p>
                <div className="grid grid-cols-4 gap-1">
                  {(['corner', 'smooth', 'broken'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => engine.convertSelectedAnchorMode(m)}
                      className="rounded-lg border border-[#3B1F16] bg-white py-0.5 text-[9px] font-extrabold capitalize hover:bg-[#FFD23F]"
                    >
                      {m}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => engine.deleteSelectedAnchorFromActivePath()}
                    className="rounded-lg border border-[#3B1F16] bg-[#FFE4E6] py-0.5 text-[9px] font-extrabold text-[#BE123C]"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}

            {/* Path Actions */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => engine.strokeActiveVectorPath()}
                className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              >
                Stroke Path
              </button>
              <button
                type="button"
                onClick={() => engine.fillActiveVectorPath()}
                className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              >
                Fill Path
              </button>
              <button
                type="button"
                onClick={() => engine.activeVectorPathToSelection()}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#3B1F16] bg-[#E0F2FE] py-1 text-[10px] font-extrabold hover:bg-[#7DD3FC]"
              >
                <Scissors className="h-3 w-3" /> Path → Cutout
              </button>
              <button
                type="button"
                onClick={() => engine.activeVectorPathToVectorMask()}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#3B1F16] bg-[#F3E8FF] py-1 text-[10px] font-extrabold hover:bg-[#E9D5FF]"
              >
                <Sparkles className="h-3 w-3" /> Path → Mask
              </button>
            </div>
          </div>

          {/* 4. Path Boolean Operations */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-3">
            <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
              <Combine className="h-3.5 w-3.5 text-[#FF5470]" /> Combine Shapes (Path Booleans)
            </p>
            {otherVectorLayers.length > 0 ? (
              <>
                <select
                  value={booleanPartnerId || otherVectorLayers[otherVectorLayers.length - 1].id}
                  onChange={(e) => setBooleanPartnerId(e.target.value)}
                  className="comic-input w-full py-1 text-[10px]"
                >
                  {otherVectorLayers.map((l) => (
                    <option key={l.id} value={l.id}>
                      Combine with: {l.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['union', 'Union'],
                      ['subtract', 'Subtract'],
                      ['intersect', 'Intersect'],
                      ['exclude', 'Exclude'],
                    ] as Array<[PathBooleanOp, string]>
                  ).map(([op, lbl]) => (
                    <button
                      key={op}
                      type="button"
                      data-path-boolean={op}
                      onClick={() =>
                        engine.runPathBooleanOp(
                          op,
                          booleanPartnerId || otherVectorLayers[otherVectorLayers.length - 1].id
                        )
                      }
                      className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[10px] font-semibold text-[#5C3629]">
                Add a second Vector Shape above to unlock Union, Subtract, Intersect &amp; Exclude!
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-2xl border-2 border-dashed border-[#3B1F16]/35 bg-[#FFF9F2] p-3 text-center text-[11px] font-bold text-[#5C3629]">
          Click any shape above or pick the <span className="text-[#FF5470]">Bezier Pen (P)</span> to draw custom curves!
        </div>
      )}

      {/* 5. SVG Path / .svg File Import */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#F3E8FF] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <FileCode2 className="h-3.5 w-3.5 text-[#FF5470]" /> Import SVG Path / File
          </p>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]">
            <Upload className="h-3 w-3" /> .svg File
            <input
              type="file"
              accept=".svg,image/svg+xml"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleSvgFileUpload(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <textarea
          rows={2}
          value={svgInput}
          onChange={(e) => setSvgInput(e.target.value)}
          placeholder='Paste d="M 10 80 C 40 10, 65 10, 95 80 Z" or <svg>...'
          className="comic-input w-full min-w-0 py-1 font-mono text-[10px]"
        />
        <button
          type="button"
          data-import-svg-btn
          disabled={!svgInput.trim()}
          onClick={() => {
            if (engine.importSvgVectorLayer(svgInput)) {
              setSvgInput('');
            }
          }}
          className="comic-btn comic-btn-yellow w-full py-1 text-[11px] disabled:opacity-45"
        >
          Import as Editable Vector Layer
        </button>
      </div>
    </div>
  );
};
