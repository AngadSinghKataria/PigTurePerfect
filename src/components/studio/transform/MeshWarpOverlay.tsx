import React, { useEffect, useRef, useState } from 'react';
import { Check, Grid, RotateCcw, Sparkles, X } from 'lucide-react';
import { docToScreen, screenToDoc } from '@/lib/studio/camera';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  buildMeshCurvePolylines,
  evaluateMeshWarpUV,
  resolveWarpMeshData,
  WARP_PRESETS,
} from '@/lib/studio/transform/meshWarp';
import { isPositionLocked } from '@/lib/studio/types';

interface MeshWarpOverlayProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type WarpDragState =
  | { type: 'knot'; idx: number }
  | { type: 'tangent'; knotIdx: number; handle: 'inU' | 'outU' | 'inV' | 'outV' };

const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'] as const;

export const MeshWarpOverlay: React.FC<MeshWarpOverlayProps> = ({ engine, snap }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<WarpDragState | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    return engine.subscribeOverlay(() => setTick((t) => (t + 1) & 0xffff));
  }, [engine]);

  if (snap.activeTool !== 'perspective' || snap.freeTransformActive) return null;
  const layer = engine.getActiveLayer();
  if (!layer || layer.kind === 'group' || layer.kind === 'adjustment') return null;

  const tr = layer.transform;
  if (tr.warpMode === 'none') return null;

  const s = engine.getSnapshot();
  const cam = s.camera;
  const docW = s.doc.width;
  const docH = s.doc.height;
  const toScr = (nx: number, ny: number) => docToScreen(cam, nx * docW, ny * docH);

  const getNormPt = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0.5, y: 0.5 };
    const rect = svg.getBoundingClientRect();
    const docPt = screenToDoc(engine.getSnapshot().camera, e.clientX - rect.left, e.clientY - rect.top);
    return {
      x: Math.max(-0.35, Math.min(1.35, docPt.x / Math.max(1, docW))),
      y: Math.max(-0.35, Math.min(1.35, docPt.y / Math.max(1, docH))),
    };
  };

  const startKnotDrag = (idx: number, e: React.PointerEvent) => {
    if (s.spacePanning || isPositionLocked(layer)) return;
    e.stopPropagation();
    e.preventDefault();
    svgRef.current?.setPointerCapture(e.pointerId);
    engine.beginInteractiveTransform(
      tr.warpMode === 'perspective' ? `3D Tilted ${layer.name}` : `Mesh Warped ${layer.name}`
    );
    engine.setActiveWarpKnot(idx);
    dragRef.current = { type: 'knot', idx };
  };

  const startTangentDrag = (
    knotIdx: number,
    handle: 'inU' | 'outU' | 'inV' | 'outV',
    e: React.PointerEvent
  ) => {
    if (s.spacePanning || isPositionLocked(layer)) return;
    e.stopPropagation();
    e.preventDefault();
    svgRef.current?.setPointerCapture(e.pointerId);
    engine.beginInteractiveTransform(`Adjusted Warp Curve on ${layer.name}`);
    dragRef.current = { type: 'tangent', knotIdx, handle };
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const norm = getNormPt(e);
    if (d.type === 'knot') {
      engine.moveWarpKnotImperative(d.idx, norm.x, norm.y);
    } else {
      const freshLayer = engine.getActiveLayer();
      const knot = freshLayer?.transform.warpPoints?.[d.knotIdx];
      if (!knot) return;
      engine.moveWarpTangentImperative(
        d.knotIdx,
        d.handle,
        norm.x - knot.x,
        norm.y - knot.y,
        !e.altKey
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    engine.endInteractiveTransform();
  };

  // --- 4-Corner Perspective Mode ---
  if (tr.warpMode === 'perspective' && tr.warpPoints && tr.warpPoints.length === 4) {
    const scPts = tr.warpPoints.map((p) => toScr(p.x, p.y));
    const poly = scPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    // Subtle 3x3 projective interior helper grid
    const subLines: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    for (const f of [1 / 3, 2 / 3]) {
      const h0 = evaluateMeshWarpUV(tr, 0, f);
      const h1 = evaluateMeshWarpUV(tr, 1, f);
      const v0 = evaluateMeshWarpUV(tr, f, 0);
      const v1 = evaluateMeshWarpUV(tr, f, 1);
      subLines.push({ a: toScr(h0.x, h0.y), b: toScr(h1.x, h1.y) });
      subLines.push({ a: toScr(v0.x, v0.y), b: toScr(v1.x, v1.y) });
    }

    return (
      <div data-mesh-warp-overlay data-warp-mode="perspective" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg
          ref={svgRef}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="h-full w-full overflow-visible"
        >
          {subLines.map((ln, idx) => (
            <line
              key={idx}
              x1={ln.a.x}
              y1={ln.a.y}
              x2={ln.b.x}
              y2={ln.b.y}
              stroke="rgba(255, 255, 255, 0.7)"
              strokeWidth={1.2}
              strokeDasharray="4 4"
            />
          ))}
          <polygon points={poly} fill="none" stroke="#FFFFFF" strokeWidth={3.5} />
          <polygon points={poly} fill="none" stroke="#FF5470" strokeWidth={2} />
          {scPts.map((pt, idx) => (
            <g
              key={idx}
              data-warp-pin={idx}
              className={s.spacePanning ? 'pointer-events-none' : 'pointer-events-auto cursor-grab'}
              onPointerDown={(e) => startKnotDrag(idx, e)}
            >
              <circle cx={pt.x} cy={pt.y} r={16} fill="transparent" />
              <circle cx={pt.x} cy={pt.y} r={9} fill="#FFD23F" stroke="#3B1F16" strokeWidth={2.5} />
              <text
                x={pt.x}
                y={pt.y + 0.5}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={8}
                fontWeight={900}
                fill="#3B1F16"
                className="pointer-events-none select-none"
              >
                {CORNER_LABELS[idx]}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  }

  // --- 3x3 / 4x4 Bicubic Coons-Bezier Mesh Mode ---
  const mesh = resolveWarpMeshData(tr);
  if (!mesh) return null;
  const curves = buildMeshCurvePolylines(tr, 14);
  const { rows, cols, points, tangents } = mesh;
  const activeIdx = Math.max(0, Math.min(points.length - 1, s.activeWarpKnotIdx));
  const activeR = Math.floor(activeIdx / cols);
  const activeC = activeIdx % cols;
  const activeKnot = points[activeIdx];
  const activeTang = tangents[activeIdx];

  const tangentHandlesToShow: Array<{
    handle: 'inU' | 'outU' | 'inV' | 'outV';
    pt: { x: number; y: number };
  }> = [];
  if (s.showWarpTangents && activeKnot && activeTang) {
    if (activeC > 0) {
      tangentHandlesToShow.push({
        handle: 'inU',
        pt: toScr(activeKnot.x + activeTang.inU.x, activeKnot.y + activeTang.inU.y),
      });
    }
    if (activeC < cols - 1) {
      tangentHandlesToShow.push({
        handle: 'outU',
        pt: toScr(activeKnot.x + activeTang.outU.x, activeKnot.y + activeTang.outU.y),
      });
    }
    if (activeR > 0) {
      tangentHandlesToShow.push({
        handle: 'inV',
        pt: toScr(activeKnot.x + activeTang.inV.x, activeKnot.y + activeTang.inV.y),
      });
    }
    if (activeR < rows - 1) {
      tangentHandlesToShow.push({
        handle: 'outV',
        pt: toScr(activeKnot.x + activeTang.outV.x, activeKnot.y + activeTang.outV.y),
      });
    }
  }
  const activeKnotScr = activeKnot ? toScr(activeKnot.x, activeKnot.y) : null;

  return (
    <div
      data-mesh-warp-overlay
      data-warp-mode={tr.warpMode}
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <svg
        ref={svgRef}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="h-full w-full overflow-visible"
      >
        {/* Smooth Cubic Bezier Mesh Curves */}
        {[...curves.horizontal, ...curves.vertical].map((line, li) => {
          const ptsStr = line
            .map((p) => {
              const sp = toScr(p.x, p.y);
              return `${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <g key={`curve-${li}`}>
              <polyline points={ptsStr} fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth={3} />
              <polyline points={ptsStr} fill="none" stroke="#FF5470" strokeWidth={1.6} />
            </g>
          );
        })}

        {/* Active Knot Cubic Bezier Tangent Handles */}
        {activeKnotScr &&
          tangentHandlesToShow.map(({ handle, pt }) => (
            <g key={`tang-${handle}`}>
              <line
                x1={activeKnotScr.x}
                y1={activeKnotScr.y}
                x2={pt.x}
                y2={pt.y}
                stroke="#38BDF8"
                strokeWidth={1.8}
                strokeDasharray="3 2"
              />
              <g
                data-warp-tangent={`${activeIdx}-${handle}`}
                className={s.spacePanning ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'}
                onPointerDown={(e) => startTangentDrag(activeIdx, handle, e)}
              >
                <circle cx={pt.x} cy={pt.y} r={12} fill="transparent" />
                <polygon
                  points={`${pt.x},${pt.y - 5.5} ${pt.x + 5.5},${pt.y} ${pt.x},${pt.y + 5.5} ${pt.x - 5.5},${pt.y}`}
                  fill="#38BDF8"
                  stroke="#3B1F16"
                  strokeWidth={1.8}
                />
              </g>
            </g>
          ))}

        {/* Draggable Grid Knots */}
        {points.map((knot, idx) => {
          const sp = toScr(knot.x, knot.y);
          const isSelected = idx === activeIdx;
          return (
            <g
              key={`knot-${idx}`}
              data-warp-knot={idx}
              className={s.spacePanning ? 'pointer-events-none' : 'pointer-events-auto cursor-grab'}
              onPointerDown={(e) => startKnotDrag(idx, e)}
            >
              <circle cx={sp.x} cy={sp.y} r={14} fill="transparent" />
              <circle
                cx={sp.x}
                cy={sp.y}
                r={isSelected ? 7.5 : 6}
                fill={isSelected ? '#FF5470' : '#FFD23F'}
                stroke="#3B1F16"
                strokeWidth={2}
              />
              {isSelected && <circle cx={sp.x} cy={sp.y} r={2.2} fill="#FFFFFF" />}
            </g>
          );
        })}
      </svg>

      {/* Compact Mesh Warp HUD Pill */}
      <div className="pointer-events-none absolute top-2 left-2 rounded-xl border-2 border-[#3B1F16] bg-[#3B1F16]/95 px-2.5 py-1 text-[10px] font-extrabold text-[#FFD23F] shadow-[2px_2px_0_#FF5470]">
        {tr.warpMode === 'mesh-3x3' ? '3×3 Mesh Warp (9 Knots)' : '4×4 Fine Mesh Warp (16 Knots)'}
        {tr.warpPreset && tr.warpPreset !== 'custom' ? ` • ${tr.warpPreset.toUpperCase()} (${tr.warpBend ?? 0}%)` : ''}
        <span className="hidden text-white/80 sm:inline"> • Drag knots or blue curve diamonds</span>
      </div>
    </div>
  );
};

export const MeshWarpControlBar: React.FC<MeshWarpOverlayProps> = ({ engine, snap }) => {
  const layer = engine.getActiveLayer();
  if (!layer) return null;
  const tr = layer.transform;
  const isMesh = tr.warpMode === 'mesh-3x3' || tr.warpMode === 'mesh-4x4';

  return (
    <div
      data-studio-contextual-bar
      data-mesh-warp-bar
      className="flex min-w-0 max-w-full flex-col gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs shadow-[2px_2px_0_#3B1F16]"
    >
      {/* Row 1: Warp Mode Switcher + Reset + Done */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#3B1F16]">
            <Grid className="h-3.5 w-3.5 text-[#FF5470]" /> Warp &amp; 3D Tilt
          </span>
          <div className="inline-flex flex-wrap gap-1">
            {(
              [
                ['perspective', '4-Corner 3D'],
                ['mesh-3x3', '3×3 Mesh'],
                ['mesh-4x4', '4×4 Mesh'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                data-warp-mode-btn={mode}
                onClick={() => engine.setActiveLayerWarpMode(mode)}
                className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                  tr.warpMode === mode ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white hover:bg-[#FFF8D6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {isMesh && (
            <label className="flex items-center gap-1 text-[10px] font-bold text-[#3B1F16]">
              <input
                type="checkbox"
                checked={snap.showWarpTangents}
                onChange={(e) => engine.setShowWarpTangents(e.target.checked)}
                className="accent-[#FF5470]"
              />
              Curve Handles
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-warp-reset
            onClick={() => engine.resetActiveLayerWarp()}
            className="comic-btn comic-btn-white px-2 py-1 text-[10px]"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
          <button
            type="button"
            onClick={() => engine.setActiveLayerWarpMode('none')}
            className="comic-btn comic-btn-white px-2 py-1 text-[10px]"
            title="Remove warp completely"
          >
            <X className="h-3 w-3" /> Flat
          </button>
          <button
            type="button"
            data-warp-done
            onClick={() => engine.selectTool('move')}
            className="comic-btn comic-btn-green px-2.5 py-1 text-[11px]"
          >
            <Check className="h-3.5 w-3.5" /> Done
          </button>
        </div>
      </div>

      {/* Row 2: 7 One-Click Warp Presets + Bend Slider */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#5C3629]">
            <Sparkles className="h-3 w-3 text-[#FF5470]" /> Presets:
          </span>
          {WARP_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-warp-preset={preset.id}
              title={preset.hint}
              onClick={() => engine.applyWarpPreset(preset.id)}
              className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold transition-colors ${
                tr.warpPreset === preset.id && isMesh
                  ? 'bg-[#FF5470] text-white'
                  : 'bg-white text-[#3B1F16] hover:bg-[#FFD23F]'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-[10px] font-extrabold text-[#3B1F16]">
          <span>Bend: {tr.warpBend ?? 0}%</span>
          <input
            type="range"
            data-warp-bend-slider
            min={-100}
            max={100}
            step={1}
            value={tr.warpBend ?? 0}
            onChange={(e) => engine.setWarpBend(Number(e.target.value), false)}
            onPointerUp={(e) => engine.setWarpBend(Number((e.target as HTMLInputElement).value), true)}
            className="pig-slider w-24 sm:w-28"
          />
        </label>
      </div>
    </div>
  );
};
