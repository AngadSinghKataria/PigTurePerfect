import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  FlipHorizontal2,
  FlipVertical2,
  Grid,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import { docToScreen, screenToDoc } from '@/lib/studio/camera';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  distortTransformCorner,
  dragTransformPivotToDoc,
  getFreeTransformHudValues,
  getLayerBaseSize,
  getTransformGizmoGeometry,
  NINE_POINT_ANCHORS,
  rotateTransformAroundPivot,
  scaleTransformFromHandle,
  skewTransformFromEdge,
  type FreeTransformHandleId,
} from '@/lib/studio/transform/freeTransform';
import type { LayerTransform } from '@/lib/studio/types';

interface FreeTransformOverlayProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type ActiveGizmoDrag = {
  handle: FreeTransformHandleId;
  startTransform: LayerTransform;
  startDocX: number;
  startDocY: number;
  baseW: number;
  baseH: number;
  pivotDocX: number;
  pivotDocY: number;
  startAngleRad: number;
};

const RESIZE_HANDLES: ReadonlyArray<
  Exclude<FreeTransformHandleId, 'rot' | 'pivot' | 'body'>
> = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l'];

function handleCursor(h: FreeTransformHandleId): string {
  switch (h) {
    case 'tl':
    case 'br':
      return 'nwse-resize';
    case 'tr':
    case 'bl':
      return 'nesw-resize';
    case 't':
    case 'b':
      return 'ns-resize';
    case 'l':
    case 'r':
      return 'ew-resize';
    case 'rot':
      return 'grab';
    case 'pivot':
      return 'crosshair';
    case 'body':
      return 'move';
  }
}

export const FreeTransformOverlay: React.FC<FreeTransformOverlayProps> = ({ engine, snap }) => {
  const overlayRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<ActiveGizmoDrag | null>(null);
  const [, setTick] = useState(0);
  const [liveHint, setLiveHint] = useState<string | null>(null);

  useEffect(() => {
    return engine.subscribeOverlay(() => setTick((t) => (t + 1) & 0xffff));
  }, [engine]);

  if (!snap.freeTransformActive) return null;
  const layerId = snap.freeTransformLayerId ?? snap.activeLayerId;
  const layer = layerId ? engine.doc.layersById[layerId] : null;
  if (!layer) return null;

  const cam = engine.getSnapshot().camera;
  const sz = getLayerBaseSize(layer, engine.doc, engine.tileStore, engine.assetStore);
  const rotOffsetDoc = Math.max(18, 28 / Math.max(0.2, cam.zoom));
  const gizmo = getTransformGizmoGeometry(layer.transform, sz.width, sz.height, rotOffsetDoc);

  const toScr = (p: { x: number; y: number }) => docToScreen(cam, p.x, p.y);
  const scCorners = gizmo.corners.map(toScr);
  const scPivot = toScr(gizmo.pivot);
  const scRot = toScr(gizmo.rotateHandle);
  const scRotStem = toScr(gizmo.rotateStemStart);

  // Outside-corner rotation hit points (placed slightly outside each corner)
  const centerScr = {
    x: (scCorners[0].x + scCorners[2].x) * 0.5,
    y: (scCorners[0].y + scCorners[2].y) * 0.5,
  };
  const outerCornerRotPts = scCorners.map((c) => {
    const dx = c.x - centerScr.x;
    const dy = c.y - centerScr.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: c.x + (dx / len) * 18, y: c.y + (dy / len) * 18 };
  });

  const getLocalDocPt = (e: React.PointerEvent) => {
    const svg = overlayRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return screenToDoc(engine.getSnapshot().camera, e.clientX - rect.left, e.clientY - rect.top);
  };

  const beginHandleDrag = (handle: FreeTransformHandleId, e: React.PointerEvent) => {
    if (snap.spacePanning || e.button === 1) return;
    e.stopPropagation();
    e.preventDefault();
    overlayRef.current?.setPointerCapture(e.pointerId);

    const docPt = getLocalDocPt(e);
    const curTr: LayerTransform = JSON.parse(JSON.stringify(layer.transform));
    const pivotDoc = gizmo.pivot;
    const startAngleRad = Math.atan2(docPt.y - pivotDoc.y, docPt.x - pivotDoc.x);

    dragRef.current = {
      handle,
      startTransform: curTr,
      startDocX: docPt.x,
      startDocY: docPt.y,
      baseW: sz.width,
      baseH: sz.height,
      pivotDocX: pivotDoc.x,
      pivotDocY: pivotDoc.y,
      startAngleRad,
    };
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const docPt = getLocalDocPt(e);
    const mod = e.metaKey || e.ctrlKey;

    if (d.handle === 'body') {
      const next: LayerTransform = {
        ...d.startTransform,
        x: +(d.startTransform.x + (docPt.x - d.startDocX)).toFixed(2),
        y: +(d.startTransform.y + (docPt.y - d.startDocY)).toFixed(2),
      };
      engine.updateFreeTransformImperative(next, false);
      setLiveHint(`X ${Math.round(next.x)} • Y ${Math.round(next.y)}`);
      return;
    }

    if (d.handle === 'pivot') {
      const next = dragTransformPivotToDoc(d.startTransform, d.baseW, d.baseH, docPt, !e.altKey);
      engine.updateFreeTransformImperative(next, false);
      setLiveHint(`Pivot (${Math.round(next.pivotX * 100)}%, ${Math.round(next.pivotY * 100)}%)`);
      return;
    }

    if (d.handle === 'rot') {
      const curAngleRad = Math.atan2(docPt.y - d.pivotDocY, docPt.x - d.pivotDocX);
      const deltaDeg = ((curAngleRad - d.startAngleRad) * 180) / Math.PI;
      const next = rotateTransformAroundPivot(
        d.startTransform,
        d.baseW,
        d.baseH,
        deltaDeg,
        e.shiftKey
      );
      engine.updateFreeTransformImperative(next, false);
      setLiveHint(`${next.rotation.toFixed(1)}°${e.shiftKey ? ' (15° snap)' : ''}`);
      return;
    }

    // Cmd/Ctrl + corner = Free Distort; Cmd/Ctrl + edge = Skew
    if (mod) {
      if (d.handle === 'tl' || d.handle === 'tr' || d.handle === 'br' || d.handle === 'bl') {
        const next = distortTransformCorner(d.startTransform, d.baseW, d.baseH, d.handle, docPt);
        engine.updateFreeTransformImperative(next, false);
        setLiveHint('Free Corner Distort');
        return;
      }
      if (d.handle === 't' || d.handle === 'b' || d.handle === 'l' || d.handle === 'r') {
        const next = skewTransformFromEdge(
          d.startTransform,
          d.baseW,
          d.baseH,
          d.handle,
          { x: d.startDocX, y: d.startDocY },
          docPt
        );
        engine.updateFreeTransformImperative(next, false);
        setLiveHint(`Skew X ${next.skewX}° • Y ${next.skewY}°`);
        return;
      }
    }

    // Standard 8-handle resize (Shift = lock aspect, Alt = scale from pivot)
    const next = scaleTransformFromHandle(
      d.startTransform,
      d.baseW,
      d.baseH,
      d.handle,
      docPt,
      { lockAspect: e.shiftKey, fromPivot: e.altKey }
    );
    engine.updateFreeTransformImperative(next, false);
    setLiveHint(
      `${Math.round(d.baseW * next.scaleX)} × ${Math.round(d.baseH * next.scaleY)} px${
        e.shiftKey ? ' • Lock' : ''
      }${e.altKey ? ' • Pivot' : ''}`
    );
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setLiveHint(null);
    try {
      overlayRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }
    const freshLayer = engine.doc.layersById[layer.id];
    if (freshLayer) {
      engine.updateFreeTransformImperative({ ...freshLayer.transform }, true);
    }
  };

  const polyPoints = scCorners.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div
      data-free-transform-overlay
      className={`absolute inset-0 overflow-hidden ${
        snap.spacePanning ? 'pointer-events-none' : 'pointer-events-none'
      }`}
    >
      <svg
        ref={overlayRef}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="h-full w-full overflow-visible"
      >
        {/* Interactive box interior for moving layer */}
        <polygon
          points={polyPoints}
          fill="rgba(255, 84, 112, 0.05)"
          stroke="#FFFFFF"
          strokeWidth={3.2}
          className={snap.spacePanning ? 'pointer-events-none' : 'pointer-events-auto cursor-move'}
          onPointerDown={(e) => beginHandleDrag('body', e)}
        />
        <polygon
          points={polyPoints}
          fill="none"
          stroke="#FF5470"
          strokeWidth={1.8}
          strokeDasharray="6 3"
          className="pointer-events-none"
        />

        {/* Outside-corner invisible rotation targets */}
        {!snap.spacePanning &&
          outerCornerRotPts.map((pt, idx) => (
            <circle
              key={`outer-rot-${idx}`}
              cx={pt.x}
              cy={pt.y}
              r={13}
              fill="transparent"
              className="pointer-events-auto cursor-grab"
              data-ft-handle={`outer-rot-${idx}`}
              onPointerDown={(e) => beginHandleDrag('rot', e)}
            >
              <title>Drag to rotate (Shift snaps every 15°)</title>
            </circle>
          ))}

        {/* Rotation stem & top lollipop handle */}
        <line
          x1={scRotStem.x}
          y1={scRotStem.y}
          x2={scRot.x}
          y2={scRot.y}
          stroke="#3B1F16"
          strokeWidth={2}
          className="pointer-events-none"
        />
        <g
          className={snap.spacePanning ? 'pointer-events-none' : 'pointer-events-auto cursor-grab'}
          data-ft-handle="rot"
          onPointerDown={(e) => beginHandleDrag('rot', e)}
        >
          <circle cx={scRot.x} cy={scRot.y} r={14} fill="transparent" />
          <circle
            cx={scRot.x}
            cy={scRot.y}
            r={7}
            fill="#57CC99"
            stroke="#3B1F16"
            strokeWidth={2}
          />
          <circle cx={scRot.x} cy={scRot.y} r={2.2} fill="#3B1F16" />
        </g>

        {/* 8 Resize / Skew / Distort Handles */}
        {RESIZE_HANDLES.map((hid) => {
          const sp = toScr(gizmo.handles[hid]);
          const isCorner = hid.length === 2;
          return (
            <g
              key={hid}
              data-ft-handle={hid}
              style={{ cursor: handleCursor(hid) }}
              className={snap.spacePanning ? 'pointer-events-none' : 'pointer-events-auto'}
              onPointerDown={(e) => beginHandleDrag(hid, e)}
            >
              <circle cx={sp.x} cy={sp.y} r={13} fill="transparent" />
              <rect
                x={sp.x - (isCorner ? 5.5 : 4.5)}
                y={sp.y - (isCorner ? 5.5 : 4.5)}
                width={isCorner ? 11 : 9}
                height={isCorner ? 11 : 9}
                rx={isCorner ? 2.5 : 2}
                fill={isCorner ? '#FFD23F' : '#FFFFFF'}
                stroke="#3B1F16"
                strokeWidth={2}
              />
            </g>
          );
        })}

        {/* Draggable Pivot Anchor Crosshair */}
        <g
          data-ft-handle="pivot"
          className={snap.spacePanning ? 'pointer-events-none' : 'pointer-events-auto cursor-crosshair'}
          onPointerDown={(e) => beginHandleDrag('pivot', e)}
        >
          <circle cx={scPivot.x} cy={scPivot.y} r={14} fill="transparent" />
          <circle
            cx={scPivot.x}
            cy={scPivot.y}
            r={6.5}
            fill="rgba(255, 255, 255, 0.92)"
            stroke="#3B1F16"
            strokeWidth={2}
          />
          <line
            x1={scPivot.x - 10}
            y1={scPivot.y}
            x2={scPivot.x + 10}
            y2={scPivot.y}
            stroke="#FF5470"
            strokeWidth={1.8}
          />
          <line
            x1={scPivot.x}
            y1={scPivot.y - 10}
            x2={scPivot.x}
            y2={scPivot.y + 10}
            stroke="#FF5470"
            strokeWidth={1.8}
          />
          <circle cx={scPivot.x} cy={scPivot.y} r={2} fill="#3B1F16" />
        </g>
      </svg>

      {/* Live Numeric HUD Floating Pill */}
      <div
        data-ft-hud
        className="pointer-events-none absolute top-2 left-2 flex max-w-[calc(100%-16px)] flex-wrap items-center gap-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#3B1F16]/95 px-2.5 py-1 text-[10px] font-extrabold text-white shadow-[2px_2px_0_#FFD23F]"
      >
        <span className="text-[#FFD23F]">
          {liveHint ??
            `X ${gizmo.hud.x} • Y ${gizmo.hud.y} • ${gizmo.hud.width}×${gizmo.hud.height}px • ${gizmo.hud.rotation}°`}
        </span>
        {(Math.abs(gizmo.hud.skewX) > 0.1 || Math.abs(gizmo.hud.skewY) > 0.1) && (
          <span className="text-[#7DD3FC]">
            Skew {gizmo.hud.skewX}°/{gizmo.hud.skewY}°
          </span>
        )}
        <span className="hidden text-white/75 md:inline">
          • Shift: Lock/15° • Alt: Pivot • ⌘/Ctrl: Distort
        </span>
      </div>
    </div>
  );
};

export const FreeTransformControlBar: React.FC<FreeTransformOverlayProps> = ({ engine, snap }) => {
  const layerId = snap.freeTransformLayerId ?? snap.activeLayerId;
  const layer = layerId ? snap.doc.layersById[layerId] : null;
  if (!layer) return null;

  const sz = getLayerBaseSize(layer, snap.doc, engine.tileStore, engine.assetStore);
  const hud = getFreeTransformHudValues(layer.transform, sz.width, sz.height);

  const numInputClass =
    'w-14 rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]';

  return (
    <div
      data-studio-contextual-bar
      data-free-transform-bar
      className="flex min-w-0 max-w-full flex-col gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display font-extrabold text-[#3B1F16]">
            Free Transform
          </span>

          {/* 9-Point Quick Pivot Anchor Selector */}
          <div
            className="inline-grid grid-cols-3 gap-0.5 rounded-lg border border-[#3B1F16] bg-white p-0.5"
            title="Pick quick Pivot Anchor point (or drag the pink crosshair on canvas)"
            data-ft-pivot-grid
          >
            {NINE_POINT_ANCHORS.map((a) => {
              const isSelected =
                Math.abs(hud.pivotX - a.pivotX) < 0.05 &&
                Math.abs(hud.pivotY - a.pivotY) < 0.05;
              return (
                <button
                  key={a.id}
                  type="button"
                  data-ft-pivot={a.id}
                  title={`Anchor: ${a.label}`}
                  onClick={() => engine.setActiveLayerPivot(a.pivotX, a.pivotY)}
                  className={`h-2.5 w-2.5 rounded-xs border border-[#3B1F16]/50 transition-colors ${
                    isSelected ? 'bg-[#FF5470]' : 'bg-[#FFF9F2] hover:bg-[#FFD23F]'
                  }`}
                />
              );
            })}
          </div>

          {/* Flip H / V & Rotate 90 CCW / CW */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-ft-flip-h
              onClick={() => engine.flipActiveLayer('h')}
              className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              title="Flip Sideways (Horizontal)"
            >
              <FlipHorizontal2 className="inline h-3 w-3" /> Flip H
            </button>
            <button
              type="button"
              data-ft-flip-v
              onClick={() => engine.flipActiveLayer('v')}
              className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              title="Flip Upside Down (Vertical)"
            >
              <FlipVertical2 className="inline h-3 w-3" /> Flip V
            </button>
            <button
              type="button"
              data-ft-rot-ccw
              onClick={() => engine.rotateActiveLayer90('ccw')}
              className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              title="Rotate 90° Counter-Clockwise"
            >
              <RotateCcw className="inline h-3 w-3" /> 90°
            </button>
            <button
              type="button"
              data-ft-rot-cw
              onClick={() => engine.rotateActiveLayer90('cw')}
              className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              title="Rotate 90° Clockwise"
            >
              <RotateCw className="inline h-3 w-3" /> 90°
            </button>
            {hud.hasDistort && (
              <button
                type="button"
                onClick={() => engine.resetActiveLayerDistort()}
                className="rounded-lg border border-[#3B1F16] bg-[#FFE4EC] px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                title="Clear free corner distortion"
              >
                <Undo2 className="inline h-3 w-3" /> Reset Distort
              </button>
            )}
            <button
              type="button"
              onClick={() => engine.setActiveLayerWarpMode('mesh-3x3')}
              className="rounded-lg border border-[#3B1F16] bg-[#E0F2FE] px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#7DD3FC]"
              title="Switch to curvy 3×3 / 4×4 Mesh Warp"
            >
              <Grid className="inline h-3 w-3" /> Warp
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-ft-commit
            onClick={() => engine.commitFreeTransform()}
            className="comic-btn comic-btn-green px-2.5 py-1 text-[11px]"
          >
            <Check className="h-3.5 w-3.5" /> Apply (Enter)
          </button>
          <button
            type="button"
            data-ft-cancel
            onClick={() => engine.cancelFreeTransform()}
            className="comic-btn comic-btn-white px-2 py-1 text-[11px]"
          >
            <X className="h-3.5 w-3.5" /> Cancel (Esc)
          </button>
        </div>
      </div>

      {/* Live Numeric HUD Inputs: X, Y, W, H, Angle, Skew X, Skew Y */}
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[10px] font-bold text-[#3B1F16]">
        <label className="flex items-center gap-1">
          <span>X</span>
          <input
            type="number"
            data-ft-input="x"
            value={hud.x}
            onChange={(e) => engine.applyFreeTransformHudEdit({ x: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
        <label className="flex items-center gap-1">
          <span>Y</span>
          <input
            type="number"
            data-ft-input="y"
            value={hud.y}
            onChange={(e) => engine.applyFreeTransformHudEdit({ y: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
        <label className="flex items-center gap-1">
          <span>W</span>
          <input
            type="number"
            min={4}
            data-ft-input="w"
            value={hud.width}
            onChange={(e) => engine.applyFreeTransformHudEdit({ width: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
        <label className="flex items-center gap-1">
          <span>H</span>
          <input
            type="number"
            min={4}
            data-ft-input="h"
            value={hud.height}
            onChange={(e) => engine.applyFreeTransformHudEdit({ height: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
        <label className="flex items-center gap-1">
          <span>Angle°</span>
          <input
            type="number"
            step={1}
            data-ft-input="angle"
            value={hud.rotation}
            onChange={(e) => engine.applyFreeTransformHudEdit({ rotation: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
        <label className="flex items-center gap-1">
          <span>Skew X°</span>
          <input
            type="number"
            min={-75}
            max={75}
            step={1}
            data-ft-input="skewX"
            value={hud.skewX}
            onChange={(e) => engine.applyFreeTransformHudEdit({ skewX: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
        <label className="flex items-center gap-1">
          <span>Skew Y°</span>
          <input
            type="number"
            min={-75}
            max={75}
            step={1}
            data-ft-input="skewY"
            value={hud.skewY}
            onChange={(e) => engine.applyFreeTransformHudEdit({ skewY: Number(e.target.value) })}
            className={numInputClass}
          />
        </label>
      </div>
    </div>
  );
};
