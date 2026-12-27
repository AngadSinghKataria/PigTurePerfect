import React, { useEffect, useRef } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Grid,
  Lock,
  Magnet,
  Plus,
  Ruler,
  Trash2,
  Unlock,
} from 'lucide-react';
import { docToScreen, screenToDoc } from '@/lib/studio/camera';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  computeRulerTicks,
  formatRulerValue,
  type AlignMode,
} from '@/lib/studio/guides/snapping';
import type { RulerUnit } from '@/lib/studio/types';

export const RULER_THICKNESS = 22;

const UNIT_CYCLE: RulerUnit[] = ['px', '%', 'in', 'cm'];

interface RulersOverlayProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
  viewportWidth: number;
  viewportHeight: number;
  cursorDocPt: { x: number; y: number } | null;
  onStartGuideDrag: (axis: 'h' | 'v', initialClientX: number, initialClientY: number) => void;
}

/**
 * Interactive top & left Rulers (`px`, `%`, `in`, `cm`) mounted inside the
 * Studio CanvasViewport. Dragging off the top ruler spawns a horizontal guide;
 * dragging off the left ruler spawns a vertical guide.
 */
export const RulersAndGuidesOverlay: React.FC<RulersOverlayProps> = ({
  engine,
  snap,
  viewportWidth,
  viewportHeight,
  cursorDocPt,
  onStartGuideDrag,
}) => {
  const topCanvasRef = useRef<HTMLCanvasElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);

  const unit = snap.rulerUnit;

  useEffect(() => {
    if (!snap.showRulers) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const cam = snap.camera;

    // Draw top horizontal ruler
    const topC = topCanvasRef.current;
    if (topC && viewportWidth > RULER_THICKNESS) {
      const rw = Math.max(1, viewportWidth - RULER_THICKNESS);
      const rh = RULER_THICKNESS;
      topC.width = Math.round(rw * dpr);
      topC.height = Math.round(rh * dpr);
      const ctx = topC.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.fillStyle = '#FFF9F2';
        ctx.fillRect(0, 0, rw, rh);

        const docMinX = screenToDoc(cam, RULER_THICKNESS, 0).x;
        const docMaxX = screenToDoc(cam, viewportWidth, 0).x;
        const ticks = computeRulerTicks(docMinX, docMaxX, cam.zoom, unit, snap.doc.dpi, snap.doc.width);

        ctx.strokeStyle = '#3B1F16';
        ctx.fillStyle = '#3B1F16';
        ctx.font = '700 9px "Nunito", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        for (const tk of ticks) {
          const sx = docToScreen(cam, tk.docPx, 0).x - RULER_THICKNESS;
          if (sx < 0 || sx > rw) continue;
          ctx.lineWidth = tk.major ? 1.2 : 0.8;
          ctx.beginPath();
          ctx.moveTo(sx, tk.major ? 3 : 13);
          ctx.lineTo(sx, rh);
          ctx.stroke();
          if (tk.major && tk.label) {
            ctx.fillText(tk.label, sx + 2.5, 2);
          }
        }

        // Cursor hairline
        if (cursorDocPt) {
          const cx = docToScreen(cam, cursorDocPt.x, 0).x - RULER_THICKNESS;
          if (cx >= 0 && cx <= rw) {
            ctx.strokeStyle = '#FF5470';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(cx, 0);
            ctx.lineTo(cx, rh);
            ctx.stroke();
          }
        }

        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, rh - 0.75);
        ctx.lineTo(rw, rh - 0.75);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw left vertical ruler
    const leftC = leftCanvasRef.current;
    if (leftC && viewportHeight > RULER_THICKNESS) {
      const rw = RULER_THICKNESS;
      const rh = Math.max(1, viewportHeight - RULER_THICKNESS);
      leftC.width = Math.round(rw * dpr);
      leftC.height = Math.round(rh * dpr);
      const ctx = leftC.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.fillStyle = '#FFF9F2';
        ctx.fillRect(0, 0, rw, rh);

        const docMinY = screenToDoc(cam, 0, RULER_THICKNESS).y;
        const docMaxY = screenToDoc(cam, 0, viewportHeight).y;
        const ticks = computeRulerTicks(docMinY, docMaxY, cam.zoom, unit, snap.doc.dpi, snap.doc.height);

        ctx.strokeStyle = '#3B1F16';
        ctx.fillStyle = '#3B1F16';
        ctx.font = '700 9px "Nunito", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        for (const tk of ticks) {
          const sy = docToScreen(cam, 0, tk.docPx).y - RULER_THICKNESS;
          if (sy < 0 || sy > rh) continue;
          ctx.lineWidth = tk.major ? 1.2 : 0.8;
          ctx.beginPath();
          ctx.moveTo(tk.major ? 3 : 13, sy);
          ctx.lineTo(rw, sy);
          ctx.stroke();
          if (tk.major && tk.label) {
            ctx.save();
            ctx.translate(2, sy + 2.5);
            ctx.rotate(Math.PI / 2);
            ctx.fillText(tk.label, 0, -10);
            ctx.restore();
          }
        }

        if (cursorDocPt) {
          const cy = docToScreen(cam, 0, cursorDocPt.y).y - RULER_THICKNESS;
          if (cy >= 0 && cy <= rh) {
            ctx.strokeStyle = '#FF5470';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(0, cy);
            ctx.lineTo(rw, cy);
            ctx.stroke();
          }
        }

        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rw - 0.75, 0);
        ctx.lineTo(rw - 0.75, rh);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [snap.showRulers, snap.camera, snap.doc.width, snap.doc.height, snap.doc.dpi, unit, viewportWidth, viewportHeight, cursorDocPt]);

  if (!snap.showRulers) return null;

  const cycleUnit = () => {
    const idx = UNIT_CYCLE.indexOf(unit);
    engine.setRulerUnit(UNIT_CYCLE[(idx + 1) % UNIT_CYCLE.length]);
  };

  return (
    <div data-studio-rulers className="pointer-events-none absolute inset-0 z-10 select-none">
      {/* Corner unit badge button (click to cycle px / % / in / cm) */}
      <button
        type="button"
        onClick={cycleUnit}
        data-ruler-unit-toggle
        title="Click to switch ruler units (px / % / in / cm)"
        style={{ width: RULER_THICKNESS, height: RULER_THICKNESS }}
        className="pointer-events-auto absolute top-0 left-0 flex items-center justify-center border-r-[1.5px] border-b-[1.5px] border-[#3B1F16] bg-[#FFD23F] text-[8px] font-extrabold text-[#3B1F16] hover:bg-[#FF85B3]"
      >
        {unit}
      </button>

      {/* Top Horizontal Ruler: drag down to create a Horizontal Guide */}
      <canvas
        ref={topCanvasRef}
        data-ruler-top
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onStartGuideDrag('h', e.clientX, e.clientY);
        }}
        title="Drag down from top ruler to pull out a Horizontal Guide"
        style={{
          left: RULER_THICKNESS,
          top: 0,
          height: RULER_THICKNESS,
          width: `calc(100% - ${RULER_THICKNESS}px)`,
          cursor: 'ns-resize',
        }}
        className="pointer-events-auto absolute block"
      />

      {/* Left Vertical Ruler: drag right to create a Vertical Guide */}
      <canvas
        ref={leftCanvasRef}
        data-ruler-left
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onStartGuideDrag('v', e.clientX, e.clientY);
        }}
        title="Drag right from left ruler to pull out a Vertical Guide"
        style={{
          left: 0,
          top: RULER_THICKNESS,
          width: RULER_THICKNESS,
          height: `calc(100% - ${RULER_THICKNESS}px)`,
          cursor: 'ew-resize',
        }}
        className="pointer-events-auto absolute block"
      />
    </div>
  );
};

interface GuidesAndAlignInspectorProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

/**
 * Right-dock inspector panel for Rulers, Draggable Guides, Customizable Grid,
 * Magnetic Smart Snapping, and the Align & Distribute toolbar.
 */
export const GuidesAndAlignInspector: React.FC<GuidesAndAlignInspectorProps> = ({ engine, snap }) => {
  const alignButtons: Array<{ mode: AlignMode; label: string; icon: React.ReactNode }> = [
    { mode: 'left', label: 'Left', icon: <AlignStartVertical className="h-3.5 w-3.5" /> },
    { mode: 'center-h', label: 'Center', icon: <AlignCenterVertical className="h-3.5 w-3.5" /> },
    { mode: 'right', label: 'Right', icon: <AlignEndVertical className="h-3.5 w-3.5" /> },
    { mode: 'top', label: 'Top', icon: <AlignStartHorizontal className="h-3.5 w-3.5" /> },
    { mode: 'middle-v', label: 'Middle', icon: <AlignCenterHorizontal className="h-3.5 w-3.5" /> },
    { mode: 'bottom', label: 'Bottom', icon: <AlignEndHorizontal className="h-3.5 w-3.5" /> },
  ];

  return (
    <div data-guides-inspector className="max-h-[580px] space-y-3 overflow-y-auto pr-0.5 text-xs">
      {/* 1. Align & Distribute Toolbar */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
        <p className="font-display text-sm font-extrabold text-[#3B1F16]">
          Align &amp; Distribute Toolbar
        </p>
        <div className="grid grid-cols-6 gap-1">
          {alignButtons.map((btn) => (
            <button
              key={btn.mode}
              type="button"
              data-align-btn={btn.mode}
              onClick={() => engine.alignLayers(btn.mode, 'active')}
              title={`Align active layer: ${btn.label}`}
              className="flex flex-col items-center justify-center rounded-xl border border-[#3B1F16] bg-white py-1.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
            >
              {btn.icon}
              <span className="mt-0.5">{btn.label}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <button
            type="button"
            data-distribute-btn="horizontal"
            onClick={() => engine.distributeLayers('horizontal')}
            className="inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-white py-1.5 text-[10px] font-extrabold hover:bg-[#FFF0F6]"
          >
            <AlignHorizontalSpaceAround className="h-3.5 w-3.5 text-[#FF5470]" /> Distribute H
          </button>
          <button
            type="button"
            data-distribute-btn="vertical"
            onClick={() => engine.distributeLayers('vertical')}
            className="inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-white py-1.5 text-[10px] font-extrabold hover:bg-[#FFF0F6]"
          >
            <AlignVerticalSpaceAround className="h-3.5 w-3.5 text-[#FF5470]" /> Distribute V
          </button>
        </div>
      </div>

      {/* 2. Rulers & Magnetic Smart Snapping */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
        <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
          <Ruler className="h-3.5 w-3.5 text-[#FF5470]" /> Rulers &amp; Smart Snapping
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-toggle-rulers-btn
            onClick={() => engine.toggleRulers()}
            className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
              snap.showRulers ? 'bg-[#FFD23F]' : 'bg-white'
            }`}
          >
            {snap.showRulers ? 'Rulers: ON' : 'Show Rulers'}
          </button>
          <button
            type="button"
            data-toggle-snap-btn
            onClick={() => engine.toggleSnapEnabled()}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
              snap.snapEnabled ? 'bg-[#57CC99]' : 'bg-white'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" /> {snap.snapEnabled ? 'Smart Snap ON' : 'Snap OFF'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[10px] font-extrabold text-[#3B1F16]">Ruler Units</span>
          <div className="grid grid-cols-4 gap-1">
            {UNIT_CYCLE.map((u) => (
              <button
                key={u}
                type="button"
                data-ruler-unit={u}
                onClick={() => engine.setRulerUnit(u)}
                className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                  snap.rulerUnit === u ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#3B1F16]">
          <input
            type="checkbox"
            checked={snap.snapToGrid}
            onChange={(e) => engine.setSnapToGrid(e.target.checked)}
            className="accent-[#FF5470]"
          />
          Also snap layers to Grid intersections (hold Alt to bypass snap)
        </label>
      </div>

      {/* 3. Draggable Guides Manager */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-3">
        <div className="flex items-center justify-between gap-1">
          <p className="font-display text-xs font-extrabold text-[#3B1F16]">
            Canvas Guides ({snap.doc.guides.length})
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => engine.toggleGuidesLocked()}
              className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold"
            >
              {snap.doc.guidesLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              {snap.doc.guidesLocked ? 'Locked' : 'Unlocked'}
            </button>
            {snap.doc.guides.length > 0 && (
              <button
                type="button"
                onClick={() => engine.clearGuides()}
                className="rounded-lg border border-[#3B1F16] bg-[#FFE4E6] px-2 py-0.5 text-[10px] font-extrabold text-[#BE123C]"
              >
                Clear
              </button>
            )}
          </div>
        </div>
        <p className="text-[10px] font-semibold text-[#5C3629]">
          Drag off any ruler to create a guide, drag on canvas to slide, or drag back to a ruler to delete!
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-add-guide="h"
            onClick={() => engine.addGuide('h', Math.round(snap.doc.height / 2))}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          >
            <Plus className="h-3 w-3" /> Horizontal Center
          </button>
          <button
            type="button"
            data-add-guide="v"
            onClick={() => engine.addGuide('v', Math.round(snap.doc.width / 2))}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          >
            <Plus className="h-3 w-3" /> Vertical Center
          </button>
        </div>

        {snap.doc.guides.length > 0 && (
          <div className="max-h-32 space-y-1 overflow-y-auto">
            {snap.doc.guides.map((g) => (
              <div
                key={g.id}
                data-guide-row={g.id}
                className="flex items-center justify-between gap-1 rounded-xl border border-[#3B1F16] bg-white px-2 py-1 text-[10px]"
              >
                <span className="font-extrabold">
                  {g.axis === 'h' ? 'Horizontal' : 'Vertical'} •{' '}
                  {formatRulerValue(
                    g.position,
                    snap.rulerUnit,
                    snap.doc.dpi,
                    g.axis === 'v' ? snap.doc.width : snap.doc.height
                  )}
                  {snap.rulerUnit !== '%' ? ` ${snap.rulerUnit}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => engine.removeGuide(g.id)}
                  aria-label="Remove guide"
                  className="rounded p-0.5 text-[#FF5470] hover:bg-[#FFF0F6]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Customizable Grid Settings */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Grid className="h-3.5 w-3.5 text-[#FF5470]" /> Custom Grid
          </p>
          <button
            type="button"
            onClick={() => engine.toggleGrid()}
            className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
              snap.showGrid ? 'bg-[#38BDF8]' : 'bg-white'
            }`}
          >
            {snap.showGrid ? 'Grid: ON' : 'Grid: OFF'}
          </button>
        </div>

        <div>
          <label className="text-[10px] font-bold">Spacing: {snap.gridConfig.spacing}px</label>
          <input
            type="range"
            min={10}
            max={250}
            value={snap.gridConfig.spacing}
            onChange={(e) => engine.setGridConfig({ spacing: Number(e.target.value) })}
            className="pig-slider"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[10px] font-bold">
            Grid Color
            <input
              type="color"
              value={snap.gridConfig.color}
              onChange={(e) => engine.setGridConfig({ color: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-1 text-[10px] font-bold">
            Opacity: {Math.round(snap.gridConfig.opacity * 100)}%
            <input
              type="range"
              min={10}
              max={85}
              value={Math.round(snap.gridConfig.opacity * 100)}
              onChange={(e) => engine.setGridConfig({ opacity: Number(e.target.value) / 100 })}
              className="pig-slider w-20"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
