import React, { useEffect, useRef, useState } from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import type { SelectionCombineMode } from '@/lib/engines/selection';
import { docToScreen, PIXEL_GRID_ZOOM_THRESHOLD, screenToDoc } from '@/lib/studio/camera';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { getLayerDocBounds } from '@/lib/studio/guides/snapping';
import { toolRegistry } from '@/lib/studio/registries';
import { drawSelectionContourAnts } from '@/lib/studio/selection/contourAnts';
import { flattenLayerIdsBottomToTop, isLayerLocked, type VectorPathData } from '@/lib/studio/types';
import {
  getSegmentControlPoints,
  getSegmentCount,
  hasInHandle,
  hasOutHandle,
  hitTestBezierPath,
  inverseTransformPointForLayer,
  transformPathByLayer,
} from '@/lib/studio/vector/bezierPath';
import { resolveVectorShapePath } from '@/lib/studio/vector/shapeGenerators';
import { FreeTransformOverlay } from './transform/FreeTransformOverlay';
import { MeshWarpOverlay } from './transform/MeshWarpOverlay';
import { RULER_THICKNESS, RulersAndGuidesOverlay } from './vector/RulersAndGuidesOverlay';
import { drawSafeZoneOverlay, getDefaultFocalPoint, getMultiCropPreset } from '@/lib/studio/superpowers/multiCrop';
import { CVD_PROFILES } from '@/lib/studio/superpowers/colorIntel';

interface CanvasViewportProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type DragSession =
  | { type: 'pan'; lastX: number; lastY: number }
  | { type: 'move'; startDocX: number; startDocY: number; origX: number; origY: number }
  | { type: 'warp-pin'; pinIdx: number }
  | { type: 'mask-paint'; layerId: string; maskTileId: string; lastX: number; lastY: number }
  | {
      type: 'sel-drag';
      startDocX: number;
      startDocY: number;
      curDocX: number;
      curDocY: number;
      constrainSquare: boolean;
      fromCenter: boolean;
      combineOverride?: SelectionCombineMode;
    }
  | {
      type: 'lasso';
      points: Array<{ x: number; y: number }>;
      combineOverride?: SelectionCombineMode;
    }
  | {
      type: 'quick-select';
      points: Array<{ x: number; y: number }>;
      mode: 'add' | 'subtract';
      combineOverride?: SelectionCombineMode;
    }
  | {
      type: 'crop-handle';
      handle: 'tl' | 'tr' | 'br' | 'bl' | 'move';
      startDocX: number;
      startDocY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | { type: 'split-curtain' }
  | { type: 'guide-move'; guideId: string; axis: 'h' | 'v' }
  | { type: 'pen-handle' }
  | { type: 'vec-anchor'; index: number }
  | { type: 'vec-handle'; index: number; handle: 'in' | 'out' }
  | { type: 'shape-draw'; startDocX: number; startDocY: number; curDocX: number; curDocY: number }
  | { type: 'brush-paint'; mode: 'paint' | 'erase' }
  | {
      type: 'retouch-stroke';
      tool: 'clone-stamp' | 'spot-heal' | 'dodge-burn' | 'smudge-blur';
    }
  | { type: 'gradient-drag'; x0: number; y0: number; x1: number; y1: number }
  | { type: 'eyedropper-drag' };

const BRUSH_RING_TOOLS = new Set([
  'brush',
  'eraser',
  'clone-stamp',
  'spot-heal',
  'dodge-burn',
  'smudge-blur',
  'sel-quick',
  'mask-paint',
]);

function computeMarqueeRect(
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  constrainSquare: boolean,
  fromCenter: boolean,
  docW: number,
  docH: number
): { x: number; y: number; w: number; h: number } {
  let dx = curX - startX;
  let dy = curY - startY;

  if (constrainSquare) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx >= 0 ? 1 : -1) * side;
    dy = (dy >= 0 ? 1 : -1) * side;
  }

  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  if (fromCenter) {
    x0 = startX - dx;
    y0 = startY - dy;
    x1 = startX + dx;
    y1 = startY + dy;
  } else {
    x0 = startX;
    y0 = startY;
    x1 = startX + dx;
    y1 = startY + dy;
  }

  const left = Math.max(0, Math.min(docW, Math.min(x0, x1)));
  const top = Math.max(0, Math.min(docH, Math.min(y0, y1)));
  const right = Math.max(0, Math.min(docW, Math.max(x0, x1)));
  const bottom = Math.max(0, Math.min(docH, Math.max(y0, y1)));

  return { x: left, y: top, w: right - left, h: bottom - top };
}

function resolveCombineModifier(
  e: React.PointerEvent,
  hasExistingSelection: boolean
): SelectionCombineMode | undefined {
  if (!hasExistingSelection) return undefined;
  if (e.shiftKey && e.altKey) return 'intersect';
  if (e.shiftKey) return 'add';
  if (e.altKey) return 'subtract';
  return undefined;
}

export const CanvasViewport: React.FC<CanvasViewportProps> = ({ engine, snap }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const hoverDocRef = useRef<{ x: number; y: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 640, height: 440 });
  const [rulerCursorPt, setRulerCursorPt] = useState<{ x: number; y: number } | null>(null);
  const [fileDropHover, setFileDropHover] = useState(false);

  const onDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!fileDropHover) setFileDropHover(true);
    }
  };

  const onDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setFileDropHover(false);
    }
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    setFileDropHover(false);
    const files = Array.from(e.dataTransfer.files);
    void (async () => {
      for (const file of files) {
        await engine.openStudioFile(file, null);
      }
    })();
  };

  // Attach & observe responsive viewport size
  useEffect(() => {
    const el = containerRef.current;
    const stage = stageCanvasRef.current;
    if (!el || !stage) return;

    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      setViewportSize({ width: w, height: h });
      engine.attachViewport(stage, w, h);
      const ov = overlayCanvasRef.current;
      if (ov) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        ov.width = Math.max(1, Math.round(w * dpr));
        ov.height = Math.max(1, Math.round(h * dpr));
      }
    };

    syncSize();
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      setViewportSize({ width: w, height: h });
      engine.resizeViewport(w, h);
      const ov = overlayCanvasRef.current;
      if (ov) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        ov.width = Math.max(1, Math.round(w * dpr));
        ov.height = Math.max(1, Math.round(h * dpr));
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      engine.attachViewport(null, 0, 0);
    };
  }, [engine]);

  // Native non-passive wheel listener for smooth cursor-centered zoom (10%..3200%)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      engine.zoomWheel(e.deltaY, sx, sy);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [engine]);

  // Imperative 60fps overlay renderer:
  // helper grid, sub-millisecond polyline marching ants, live marquee/lasso/poly/magnetic/quick-select previews,
  // warp pins, crop box, and live split Before/After curtain
  useEffect(() => {
    let dashOffset = 0;
    let raf = 0;
    let lastTs = 0;

    const drawOverlay = (now: number) => {
      const ov = overlayCanvasRef.current;
      if (!ov) return;
      const ctx = ov.getContext('2d');
      if (!ctx) return;

      const s = engine.getSnapshot();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = ov.width / dpr;
      const cssH = ov.height / dpr;
      const cam = s.camera;
      const docW = s.doc.width;
      const docH = s.doc.height;

      if (lastTs > 0) {
        const dt = Math.min(50, now - lastTs);
        dashOffset = (dashOffset + dt * 0.022) % 10;
      }
      lastTs = now;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.scale(dpr, dpr);

      const docOrigin = docToScreen(cam, 0, 0);
      const docScreenW = docW * cam.zoom;
      const docScreenH = docH * cam.zoom;

      // 1. Customizable Alignment Grid (Phase 6)
      if (s.showGrid) {
        const gc = s.gridConfig;
        ctx.save();
        ctx.beginPath();
        ctx.rect(docOrigin.x, docOrigin.y, docScreenW, docScreenH);
        ctx.clip();
        const step = Math.max(8, gc.spacing || 50);
        ctx.globalAlpha = gc.opacity ?? 0.22;
        ctx.strokeStyle = gc.color || '#3B1F16';
        ctx.lineWidth = 1;
        for (let x = step; x < docW; x += step) {
          const sx = docOrigin.x + x * cam.zoom;
          ctx.beginPath();
          ctx.moveTo(sx, docOrigin.y);
          ctx.lineTo(sx, docOrigin.y + docScreenH);
          ctx.stroke();
        }
        for (let y = step; y < docH; y += step) {
          const sy = docOrigin.y + y * cam.zoom;
          ctx.beginPath();
          ctx.moveTo(docOrigin.x, sy);
          ctx.lineTo(docOrigin.x + docScreenW, sy);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255, 84, 112, 0.55)';
        ctx.beginPath();
        ctx.moveTo(docOrigin.x + docScreenW / 2, docOrigin.y);
        ctx.lineTo(docOrigin.x + docScreenW / 2, docOrigin.y + docScreenH);
        ctx.moveTo(docOrigin.x, docOrigin.y + docScreenH / 2);
        ctx.lineTo(docOrigin.x + docScreenW, docOrigin.y + docScreenH / 2);
        ctx.stroke();
        ctx.restore();
      }

      // 1b. Optional Seamless Tile Seam Heatmap & Center Tile Badge (Phase 5)
      if (s.doc.seamlessWrap.enabled) {
        if (s.showSeamHeatmap) {
          const hm = engine.getSeamHeatmapCanvas();
          if (hm) {
            ctx.save();
            ctx.globalAlpha = 0.82;
            ctx.drawImage(hm, docOrigin.x, docOrigin.y, docScreenW, docScreenH);
            ctx.restore();
          }
        }
        ctx.save();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(docOrigin.x, docOrigin.y, docScreenW, docScreenH);
        const modeText =
          s.doc.seamlessWrap.previewMode === 'half-drop'
            ? 'HALF-DROP WRAP'
            : s.doc.seamlessWrap.previewMode === 'half-brick'
              ? 'BRICK WRAP'
              : '3×3 WRAP TILE';
        ctx.font = '800 9px "Fredoka", sans-serif';
        const bw = ctx.measureText(modeText).width + 12;
        ctx.fillStyle = '#3B1F16';
        ctx.fillRect(docOrigin.x + 6, Math.max(4, docOrigin.y - 19), bw, 16);
        ctx.fillStyle = '#57CC99';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(modeText, docOrigin.x + 6 + bw / 2, Math.max(4, docOrigin.y - 19) + 8);
        ctx.restore();
      }

      // 1c. Live Symmetry Guide Overlay (Phase 5)
      if (s.symmetry.mode !== 'off' && s.symmetry.showGuides) {
        const scx = docOrigin.x + docScreenW * s.symmetry.centerX;
        const scy = docOrigin.y + docScreenH * s.symmetry.centerY;
        ctx.save();
        ctx.beginPath();
        ctx.rect(docOrigin.x, docOrigin.y, docScreenW, docScreenH);
        ctx.clip();
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);

        if (s.symmetry.mode === 'vertical' || s.symmetry.mode === 'quad') {
          ctx.beginPath();
          ctx.moveTo(scx, docOrigin.y);
          ctx.lineTo(scx, docOrigin.y + docScreenH);
          ctx.stroke();
        }
        if (s.symmetry.mode === 'horizontal' || s.symmetry.mode === 'quad') {
          ctx.beginPath();
          ctx.moveTo(docOrigin.x, scy);
          ctx.lineTo(docOrigin.x + docScreenW, scy);
          ctx.stroke();
        }
        if (s.symmetry.mode === 'radial' || s.symmetry.mode === 'mandala') {
          const spokes = Math.max(3, Math.min(16, s.symmetry.spokes));
          const maxLen = Math.hypot(docScreenW, docScreenH);
          const totalAxes = s.symmetry.mode === 'mandala' ? spokes * 2 : spokes;
          for (let k = 0; k < totalAxes; k++) {
            const ang = (k * Math.PI * 2) / totalAxes - Math.PI / 2;
            ctx.strokeStyle =
              s.symmetry.mode === 'mandala' && k % 2 === 1
                ? 'rgba(255, 84, 112, 0.65)'
                : 'rgba(14, 165, 233, 0.85)';
            ctx.beginPath();
            ctx.moveTo(scx, scy);
            ctx.lineTo(scx + Math.cos(ang) * maxLen, scy + Math.sin(ang) * maxLen);
            ctx.stroke();
          }
        }

        // Center pivot ring
        ctx.setLineDash([]);
        ctx.fillStyle = '#FFD23F';
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(scx, scy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 1d. Draggable User Guides (Phase 6)
      if (s.doc.guides.length > 0) {
        ctx.save();
        const rulerOffset = s.showRulers ? RULER_THICKNESS : 0;
        for (const g of s.doc.guides) {
          ctx.strokeStyle = '#0EA5E9';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 3]);
          ctx.beginPath();
          if (g.axis === 'v') {
            const sx = docToScreen(cam, g.position, 0).x;
            ctx.moveTo(sx, rulerOffset);
            ctx.lineTo(sx, cssH);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#0EA5E9';
            ctx.fillRect(sx + 3, rulerOffset + 4, 34, 14);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '800 9px "Nunito", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${Math.round(g.position)}`, sx + 20, rulerOffset + 11);
          } else {
            const sy = docToScreen(cam, 0, g.position).y;
            ctx.moveTo(rulerOffset, sy);
            ctx.lineTo(cssW, sy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#0EA5E9';
            ctx.fillRect(rulerOffset + 4, sy + 3, 34, 14);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '800 9px "Nunito", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${Math.round(g.position)}`, rulerOffset + 21, sy + 10);
          }
        }
        ctx.restore();
      }

      // 1e. Magnetic Smart Guides & Pink Equal-Spacing Distance Badges (Phase 6)
      if (s.activeSmartGuides.length > 0 || s.activeSpacingIndicators.length > 0) {
        ctx.save();
        for (const sg of s.activeSmartGuides) {
          ctx.strokeStyle = '#FF5470';
          ctx.lineWidth = 1.6;
          ctx.setLineDash(sg.source === 'canvas' ? [] : [4, 3]);
          ctx.beginPath();
          if (sg.axis === 'v') {
            const p0 = docToScreen(cam, sg.position, sg.start);
            const p1 = docToScreen(cam, sg.position, sg.end);
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
          } else {
            const p0 = docToScreen(cam, sg.start, sg.position);
            const p1 = docToScreen(cam, sg.end, sg.position);
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
        for (const sp of s.activeSpacingIndicators) {
          ctx.strokeStyle = '#FF5470';
          ctx.lineWidth = 1.8;
          if (sp.axis === 'h') {
            const p0 = docToScreen(cam, sp.start, sp.crossPos);
            const p1 = docToScreen(cam, sp.end, sp.crossPos);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.moveTo(p0.x, p0.y - 5);
            ctx.lineTo(p0.x, p0.y + 5);
            ctx.moveTo(p1.x, p1.y - 5);
            ctx.lineTo(p1.x, p1.y + 5);
            ctx.stroke();
            const mx = (p0.x + p1.x) * 0.5;
            const my = p0.y - 12;
            const badge = `${sp.gapPx}px`;
            ctx.font = '800 9px "Fredoka", sans-serif';
            const bw = ctx.measureText(badge).width + 10;
            ctx.fillStyle = '#FF5470';
            ctx.fillRect(mx - bw / 2, my - 7, bw, 14);
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badge, mx, my);
          } else {
            const p0 = docToScreen(cam, sp.crossPos, sp.start);
            const p1 = docToScreen(cam, sp.crossPos, sp.end);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.moveTo(p0.x - 5, p0.y);
            ctx.lineTo(p0.x + 5, p0.y);
            ctx.moveTo(p1.x - 5, p1.y);
            ctx.lineTo(p1.x + 5, p1.y);
            ctx.stroke();
            const mx = p0.x + 22;
            const my = (p0.y + p1.y) * 0.5;
            const badge = `${sp.gapPx}px`;
            ctx.font = '800 9px "Fredoka", sans-serif';
            const bw = ctx.measureText(badge).width + 10;
            ctx.fillStyle = '#FF5470';
            ctx.fillRect(mx - bw / 2, my - 7, bw, 14);
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badge, mx, my);
          }
        }
        ctx.restore();
      }

      // 2. Sub-Millisecond Precomputed Polyline Marching Ants (<0.5ms/frame at 4K)
      if (s.selectionContours && !s.selectionContours.isEmpty) {
        drawSelectionContourAnts(ctx, s.selectionContours, cam, cssW, cssH, dashOffset);

        // Optional Transform Selection bounding box highlight
        if (s.selectionTransform?.active && s.selectionContours.bounds) {
          const b = s.selectionContours.bounds;
          const tl = docToScreen(cam, b.x, b.y);
          const bw = b.w * cam.zoom;
          const bh = b.h * cam.zoom;
          ctx.save();
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(tl.x, tl.y, bw, bh);
          ctx.restore();
        }
      }

      // 3. Live Marquee / Lasso / Quick Select Drag Previews
      const drag = dragRef.current;
      if (drag?.type === 'sel-drag') {
        const rect = computeMarqueeRect(
          drag.startDocX,
          drag.startDocY,
          drag.curDocX,
          drag.curDocY,
          drag.constrainSquare,
          drag.fromCenter,
          docW,
          docH
        );
        const tl = docToScreen(cam, rect.x, rect.y);
        const rw = rect.w * cam.zoom;
        const rh = rect.h * cam.zoom;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 84, 112, 0.12)';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([]);
        if (s.activeTool === 'sel-ellipse') {
          ctx.beginPath();
          ctx.ellipse(tl.x + rw / 2, tl.y + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#FF5470';
          ctx.setLineDash([6, 4]);
          ctx.stroke();
        } else {
          ctx.fillRect(tl.x, tl.y, rw, rh);
          ctx.strokeRect(tl.x, tl.y, rw, rh);
          ctx.strokeStyle = '#FF5470';
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(tl.x, tl.y, rw, rh);
        }
        // Live dimension HUD pill
        const label = `${Math.round(rect.w)} × ${Math.round(rect.h)} px`;
        ctx.setLineDash([]);
        ctx.font = '800 10px "Fredoka", sans-serif';
        const tw = ctx.measureText(label).width + 12;
        const hx = Math.min(cssW - tw - 6, Math.max(6, tl.x + rw - tw));
        const hy = Math.max(6, tl.y - 22);
        ctx.fillStyle = '#3B1F16';
        ctx.fillRect(hx, hy, tw, 18);
        ctx.fillStyle = '#FFD23F';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, hx + tw / 2, hy + 9);
        ctx.restore();
      } else if (drag?.type === 'lasso' && drag.points.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        const first = docToScreen(cam, drag.points[0].x, drag.points[0].y);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < drag.points.length; i++) {
          const p = docToScreen(cam, drag.points[i].x, drag.points[i].y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.stroke();

        // Start point ring
        ctx.setLineDash([]);
        ctx.fillStyle = '#FFD23F';
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(first.x, first.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (drag?.type === 'quick-select' && drag.points.length > 0) {
        ctx.save();
        ctx.strokeStyle = drag.mode === 'subtract' ? 'rgba(59, 31, 22, 0.55)' : 'rgba(87, 204, 153, 0.65)';
        ctx.lineWidth = Math.max(3, s.quickBrushSize * cam.zoom);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const p0 = docToScreen(cam, drag.points[0].x, drag.points[0].y);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < drag.points.length; i++) {
          const pi = docToScreen(cam, drag.points[i].x, drag.points[i].y);
          ctx.lineTo(pi.x, pi.y);
        }
        if (drag.points.length === 1) ctx.lineTo(p0.x + 0.1, p0.y);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Polygonal / Pen Anchor Path + Live Rubber-Band Cursor Preview
      if (s.polyPoints.length > 0) {
        const hover = hoverDocRef.current;
        ctx.save();
        ctx.strokeStyle = '#FFD23F';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        const p0 = docToScreen(cam, s.polyPoints[0].x, s.polyPoints[0].y);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < s.polyPoints.length; i++) {
          const pi = docToScreen(cam, s.polyPoints[i].x, s.polyPoints[i].y);
          ctx.lineTo(pi.x, pi.y);
        }
        ctx.stroke();

        // Rubber-band preview from last anchor to cursor
        if (hover && (s.activeTool === 'sel-poly' || s.activeTool === 'sel-pen')) {
          const last = docToScreen(
            cam,
            s.polyPoints[s.polyPoints.length - 1].x,
            s.polyPoints[s.polyPoints.length - 1].y
          );
          const cur = docToScreen(cam, hover.x, hover.y);
          ctx.strokeStyle = '#FF5470';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(cur.x, cur.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        for (let i = 0; i < s.polyPoints.length; i++) {
          const sp = docToScreen(cam, s.polyPoints[i].x, s.polyPoints[i].y);
          ctx.fillStyle = i === 0 ? '#57CC99' : '#FF5470';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, i === 0 && s.polyPoints.length >= 3 ? 6.5 : 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4b. Magnetic Lasso Committed Snapped Path + Live Dijkstra Preview + Anchor Pins
      if (s.magneticAnchors.length > 0) {
        const committed = s.magneticCommittedPoints;
        const live = engine.getMagneticLivePreview();
        ctx.save();

        if (committed.length > 1) {
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          const c0 = docToScreen(cam, committed[0].x, committed[0].y);
          ctx.moveTo(c0.x, c0.y);
          for (let i = 1; i < committed.length; i++) {
            const ci = docToScreen(cam, committed[i].x, committed[i].y);
            ctx.lineTo(ci.x, ci.y);
          }
          ctx.stroke();

          ctx.strokeStyle = '#FFD23F';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        if (live.length > 1) {
          ctx.strokeStyle = '#FF5470';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          const l0 = docToScreen(cam, live[0].x, live[0].y);
          ctx.moveTo(l0.x, l0.y);
          for (let i = 1; i < live.length; i++) {
            const li = docToScreen(cam, live[i].x, live[i].y);
            ctx.lineTo(li.x, li.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        for (let i = 0; i < s.magneticAnchors.length; i++) {
          const ap = docToScreen(cam, s.magneticAnchors[i].x, s.magneticAnchors[i].y);
          ctx.fillStyle = i === 0 ? '#57CC99' : '#FFD23F';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ap.x, ap.y, i === 0 && s.magneticAnchors.length >= 3 ? 6.5 : 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4c. Live Brush / Retouch / Quick Select / Mask Cursor Ring + Clone Crosshair + Pull-String + Gradient Line + Eyedropper Loupe
      const hover = hoverDocRef.current;

      // Lazy Nezumi Pull-String Tether during brush stroke
      const pullStr = engine.getActivePullString();
      if (pullStr && drag?.type === 'brush-paint') {
        const sa = docToScreen(cam, pullStr.ax, pullStr.ay);
        const sr = docToScreen(cam, pullStr.rx, pullStr.ry);
        ctx.save();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sr.x, sr.y);
        ctx.stroke();
        ctx.restore();
      }

      // Interactive Gradient Line Preview
      if (drag?.type === 'gradient-drag') {
        const p0 = docToScreen(cam, drag.x0, drag.y0);
        const p1 = docToScreen(cam, drag.x1, drag.y1);
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const [pt, col] of [
          [p0, '#57CC99'],
          [p1, '#FFD23F'],
        ] as const) {
          ctx.fillStyle = col;
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Clone Stamp / Manual Heal Live Offset Crosshair
      if (
        (s.activeTool === 'clone-stamp' || (s.activeTool === 'spot-heal' && s.healMode === 'manual')) &&
        s.cloneSource
      ) {
        const liveOff = engine.getLiveCloneOffset();
        const srcDocX =
          hover && liveOff ? hover.x + liveOff.dx : s.cloneSource.x;
        const srcDocY =
          hover && liveOff ? hover.y + liveOff.dy : s.cloneSource.y;
        const sc = docToScreen(cam, srcDocX, srcDocY);
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, 9, 0, Math.PI * 2);
        ctx.moveTo(sc.x - 13, sc.y);
        ctx.lineTo(sc.x + 13, sc.y);
        ctx.moveTo(sc.x, sc.y - 13);
        ctx.lineTo(sc.x, sc.y + 13);
        ctx.stroke();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, 9, 0, Math.PI * 2);
        ctx.moveTo(sc.x - 13, sc.y);
        ctx.lineTo(sc.x + 13, sc.y);
        ctx.moveTo(sc.x, sc.y - 13);
        ctx.lineTo(sc.x, sc.y + 13);
        ctx.stroke();
        ctx.restore();
      }

      // Live Brush Ring Cursor
      if (hover && BRUSH_RING_TOOLS.has(s.activeTool)) {
        const sc = docToScreen(cam, hover.x, hover.y);
        const brushDiam =
          s.activeTool === 'sel-quick'
            ? s.quickBrushSize
            : s.activeTool === 'mask-paint'
              ? s.maskBrushSize
              : s.brush.size;
        const r = Math.max(3, brushDiam * 0.5 * cam.zoom);
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = s.activeTool === 'eraser' ? '#FF5470' : '#3B1F16';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, r, 0, Math.PI * 2);
        ctx.stroke();

        if (s.activeTool === 'sel-quick') {
          const isSub = s.quickBrushMode === 'subtract';
          ctx.strokeStyle = isSub ? '#FF5470' : '#3B1F16';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(sc.x - 4, sc.y);
          ctx.lineTo(sc.x + 4, sc.y);
          if (!isSub) {
            ctx.moveTo(sc.x, sc.y - 4);
            ctx.lineTo(sc.x, sc.y + 4);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4d. Cubic Bezier Pen Draft Path & Direct Selection (A) Live Anchors/Handles (Phase 6)
      const drawEditableBezierOverlay = (
        docPath: VectorPathData,
        selectedIdx: number | null,
        showRubberBand: boolean
      ) => {
        if (docPath.anchors.length === 0) return;
        ctx.save();
        // Trace cubic Bezier wireframe
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const segCount = getSegmentCount(docPath);
        if (segCount > 0) {
          const firstS = docToScreen(cam, docPath.anchors[0].x, docPath.anchors[0].y);
          ctx.moveTo(firstS.x, firstS.y);
          for (let i = 0; i < segCount; i++) {
            const cps = getSegmentControlPoints(docPath, i);
            if (!cps) continue;
            const c1 = docToScreen(cam, cps[1].x, cps[1].y);
            const c2 = docToScreen(cam, cps[2].x, cps[2].y);
            const p3 = docToScreen(cam, cps[3].x, cps[3].y);
            ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
          }
          if (docPath.closed) ctx.closePath();
          ctx.stroke();
        }

        // Rubber-band line while drawing with Pen tool
        const hoverPt = hoverDocRef.current;
        if (showRubberBand && hoverPt && !docPath.closed) {
          const last = docPath.anchors[docPath.anchors.length - 1];
          const sl = docToScreen(cam, last.x, last.y);
          const sh = docToScreen(cam, hoverPt.x, hoverPt.y);
          ctx.strokeStyle = '#FF5470';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(sl.x, sl.y);
          ctx.lineTo(sh.x, sh.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Draw handles & anchor squares
        for (let i = 0; i < docPath.anchors.length; i++) {
          const a = docPath.anchors[i];
          const sa = docToScreen(cam, a.x, a.y);
          const isSel = selectedIdx === i;

          if (hasInHandle(a)) {
            const si = docToScreen(cam, a.inX!, a.inY!);
            ctx.strokeStyle = '#FF5470';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(sa.x, sa.y);
            ctx.lineTo(si.x, si.y);
            ctx.stroke();
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#FF5470';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(si.x, si.y, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          if (hasOutHandle(a)) {
            const so = docToScreen(cam, a.outX!, a.outY!);
            ctx.strokeStyle = '#FF5470';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(sa.x, sa.y);
            ctx.lineTo(so.x, so.y);
            ctx.stroke();
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#FF5470';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(so.x, so.y, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          const sz = isSel ? 5.5 : 4.2;
          ctx.fillStyle = i === 0 && showRubberBand ? '#57CC99' : isSel ? '#FF5470' : '#FFD23F';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 1.8;
          ctx.fillRect(sa.x - sz, sa.y - sz, sz * 2, sz * 2);
          ctx.strokeRect(sa.x - sz, sa.y - sz, sz * 2, sz * 2);
        }
        ctx.restore();
      };

      if (s.penDraftPath && s.penDraftPath.anchors.length > 0) {
        drawEditableBezierOverlay(s.penDraftPath, s.selectedAnchorIndex, true);
      }

      const activeLayerForVec = engine.getActiveLayer();
      if (
        (s.activeTool === 'direct-select' || (s.activeTool === 'vec-pen' && !s.penDraftPath)) &&
        activeLayerForVec?.kind === 'vector' &&
        activeLayerForVec.vector
      ) {
        const localPath = resolveVectorShapePath(activeLayerForVec.vector);
        const docPath = transformPathByLayer(localPath, activeLayerForVec.transform);
        drawEditableBezierOverlay(docPath, s.selectedAnchorIndex, false);
      }

      if (drag?.type === 'shape-draw') {
        const x0 = Math.min(drag.startDocX, drag.curDocX);
        const y0 = Math.min(drag.startDocY, drag.curDocY);
        const w = Math.abs(drag.curDocX - drag.startDocX);
        const h = Math.abs(drag.curDocY - drag.startDocY);
        const tl = docToScreen(cam, x0, y0);
        ctx.save();
        ctx.fillStyle = 'rgba(255, 133, 179, 0.2)';
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(tl.x, tl.y, w * cam.zoom, h * cam.zoom);
        ctx.strokeRect(tl.x, tl.y, w * cam.zoom, h * cam.zoom);
        ctx.restore();
      }

      // 4e. Eyedropper Live Magnified Color Loupe (Phase 5)
      if (hover && s.activeTool === 'eyedropper') {
        const info = engine.getEyedropperPreviewAt(hover.x, hover.y);
        if (info) {
          const sc = docToScreen(cam, hover.x, hover.y);
          const loupeR = 34;
          const lx = Math.max(loupeR + 6, Math.min(cssW - loupeR - 6, sc.x));
          const ly = sc.y - loupeR - 18 >= 6 ? sc.y - loupeR - 18 : sc.y + loupeR + 18;
          const cellPx = (loupeR * 2) / info.patchSize;

          ctx.save();
          ctx.beginPath();
          ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
          ctx.clip();
          for (let py = 0; py < info.patchSize; py++) {
            for (let px = 0; px < info.patchSize; px++) {
              const i = (py * info.patchSize + px) * 4;
              ctx.fillStyle = `rgb(${info.patch[i]}, ${info.patch[i + 1]}, ${info.patch[i + 2]})`;
              ctx.fillRect(
                lx - loupeR + px * cellPx,
                ly - loupeR + py * cellPx,
                cellPx + 0.5,
                cellPx + 0.5
              );
            }
          }
          // Center target pixel square
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.strokeRect(lx - cellPx / 2, ly - cellPx / 2, cellPx, cellPx);
          ctx.restore();

          // Outer sampled color ring
          ctx.save();
          ctx.strokeStyle = info.hex;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(lx, ly, loupeR + 2, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(lx, ly, loupeR + 5, 0, Math.PI * 2);
          ctx.stroke();

          // Hex pill readout
          ctx.fillStyle = '#3B1F16';
          ctx.fillRect(lx - 30, ly + loupeR + 7, 60, 17);
          ctx.fillStyle = '#FFD23F';
          ctx.font = '800 10px "Fredoka", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(info.hex, lx, ly + loupeR + 15.5);
          ctx.restore();
        }
      }

      // 5. Perspective & Mesh Warp handles are rendered interactively by <MeshWarpOverlay />

      // 6. Interactive Crop & Straighten Box
      if (s.activeTool === 'crop' && s.cropDraft) {
        const cd = s.cropDraft;
        const tl = docToScreen(cam, cd.x, cd.y);
        const cw = cd.width * cam.zoom;
        const ch = cd.height * cam.zoom;

        ctx.save();
        ctx.fillStyle = 'rgba(59, 31, 22, 0.45)';
        ctx.fillRect(0, 0, cssW, tl.y);
        ctx.fillRect(0, tl.y, tl.x, ch);
        ctx.fillRect(tl.x + cw, tl.y, cssW - (tl.x + cw), ch);
        ctx.fillRect(tl.x, tl.y + ch, cssW, cssH - (tl.y + ch));

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tl.x + cw / 3, tl.y);
        ctx.lineTo(tl.x + cw / 3, tl.y + ch);
        ctx.moveTo(tl.x + (cw * 2) / 3, tl.y);
        ctx.lineTo(tl.x + (cw * 2) / 3, tl.y + ch);
        ctx.moveTo(tl.x, tl.y + ch / 3);
        ctx.lineTo(tl.x + cw, tl.y + ch / 3);
        ctx.moveTo(tl.x, tl.y + (ch * 2) / 3);
        ctx.lineTo(tl.x + cw, tl.y + (ch * 2) / 3);
        ctx.stroke();

        ctx.strokeStyle = '#FFD23F';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(tl.x, tl.y, cw, ch);
        const corners = [
          { x: tl.x, y: tl.y },
          { x: tl.x + cw, y: tl.y },
          { x: tl.x + cw, y: tl.y + ch },
          { x: tl.x, y: tl.y + ch },
        ];
        for (const c of corners) {
          ctx.fillStyle = '#FF5470';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(c.x, c.y, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7. Live Split Before/After Curtain Divider
      if (s.splitBeforeAfter.enabled) {
        const splitX = docOrigin.x + docScreenW * s.splitBeforeAfter.splitRatio;
        ctx.save();
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(splitX, docOrigin.y);
        ctx.lineTo(splitX, docOrigin.y + docScreenH);
        ctx.stroke();

        const midY = docOrigin.y + docScreenH * 0.5;
        ctx.fillStyle = '#FFD23F';
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(splitX, midY, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#3B1F16';
        ctx.font = '800 11px "Fredoka", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⇄', splitX, midY);

        const leftLabel =
          s.splitBeforeAfter.compareSnapshotId === 'original'
            ? 'BEFORE'
            : `LOOK ${s.splitBeforeAfter.compareSnapshotId}`;
        ctx.fillStyle = '#3B1F16';
        ctx.fillRect(docOrigin.x + 8, docOrigin.y + 8, 68, 20);
        ctx.fillRect(Math.max(docOrigin.x + 82, docOrigin.x + docScreenW - 64), docOrigin.y + 8, 56, 20);
        ctx.fillStyle = '#FFD23F';
        ctx.font = '800 10px "Fredoka", sans-serif';
        ctx.fillText(leftLabel, docOrigin.x + 42, docOrigin.y + 18);
        ctx.fillStyle = '#57CC99';
        ctx.fillText('AFTER', Math.max(docOrigin.x + 110, docOrigin.x + docScreenW - 36), docOrigin.y + 18);
        ctx.restore();
      }

      // 8. Phase 8 Live Social & Print Safe-Zone Overlay (9:16, 4:5, 1:1, 16:9, Print Bleed)
      if (s.doc.safeZoneOverlay && s.doc.safeZoneOverlay !== 'none') {
        const focal = s.doc.multiCropFocals?.[s.doc.safeZoneOverlay] ?? getDefaultFocalPoint();
        drawSafeZoneOverlay(ctx, cam, docW, docH, s.doc.safeZoneOverlay, focal);
      }

      ctx.restore();
    };

    const tick = (ts: number) => {
      drawOverlay(ts);
      const cur = engine.getSnapshot();
      if (cur.selectionContours && !cur.selectionContours.isEmpty) {
        raf = requestAnimationFrame(tick);
      }
    };

    drawOverlay(performance.now());
    const unsub = engine.subscribeOverlay(() => drawOverlay(performance.now()));
    if (snap.selectionContours && !snap.selectionContours.isEmpty) {
      raf = requestAnimationFrame(tick);
    }

    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [
    engine,
    snap.selectionContours,
    snap.selectionTransform,
    snap.activeTool,
    snap.showGrid,
    snap.splitBeforeAfter,
    snap.cropDraft,
    snap.polyPoints,
    snap.magneticAnchors,
    snap.quickBrushSize,
    snap.quickBrushMode,
    snap.maskBrushSize,
    snap.brush.size,
    snap.symmetry,
    snap.cloneSource,
    snap.healMode,
    snap.doc.seamlessWrap,
    snap.showSeamHeatmap,
    snap.seamScore,
    snap.showRulers,
    snap.gridConfig,
    snap.doc.guides,
    snap.activeSmartGuides,
    snap.activeSpacingIndicators,
    snap.penDraftPath,
    snap.selectedAnchorIndex,
    snap.activeLayerId,
    snap.doc.safeZoneOverlay,
    snap.doc.multiCropFocals,
  ]);

  const getLocalScreenPt = (e: PointerEvent | React.PointerEvent) => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const startRulerGuideDrag = (axis: 'h' | 'v', initialClientX: number, initialClientY: number) => {
    const el = containerRef.current;
    if (!el || snap.doc.guidesLocked) return;
    const rect = el.getBoundingClientRect();
    const s = engine.getSnapshot();
    const docPt = screenToDoc(s.camera, initialClientX - rect.left, initialClientY - rect.top);
    const initialPos = axis === 'v' ? Math.max(0, Math.min(s.doc.width, docPt.x)) : Math.max(0, Math.min(s.doc.height, docPt.y));
    const guideId = engine.addGuide(axis, initialPos);

    const onWinMove = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const cur = engine.getSnapshot();
      const pt = screenToDoc(cur.camera, ev.clientX - r.left, ev.clientY - r.top);
      engine.moveGuide(guideId, axis === 'v' ? pt.x : pt.y, false);
    };

    const onWinUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      const r = el.getBoundingClientRect();
      const localX = ev.clientX - r.left;
      const localY = ev.clientY - r.top;
      // Dropping back onto the ruler band deletes the guide cleanly!
      if ((axis === 'h' && localY <= RULER_THICKNESS + 4) || (axis === 'v' && localX <= RULER_THICKNESS + 4)) {
        engine.removeGuide(guideId);
        return;
      }
      const cur = engine.getSnapshot();
      const pt = screenToDoc(cur.camera, localX, localY);
      engine.moveGuide(guideId, axis === 'v' ? pt.x : pt.y, true);
    };

    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
  };

  const findTopTextLayerAt = (docPt: { x: number; y: number }): string | null => {
    const s = engine.getSnapshot();
    const ids = flattenLayerIdsBottomToTop(s.doc);
    for (let i = ids.length - 1; i >= 0; i--) {
      const l = s.doc.layersById[ids[i]];
      if (!l || !l.visible || l.kind !== 'text') continue;
      const b = getLayerDocBounds(l, s.doc, engine.assetStore);
      if (docPt.x >= b.left - 12 && docPt.x <= b.right + 12 && docPt.y >= b.top - 12 && docPt.y <= b.bottom + 12) {
        return l.id;
      }
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = engine.getSnapshot();
    const sp = getLocalScreenPt(e);
    const docPt = screenToDoc(s.camera, sp.x, sp.y);
    const clampedX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
    const clampedY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
    hoverDocRef.current = { x: clampedX, y: clampedY };

    // Close inline text editor when clicking outside it
    if (s.inlineTextEditLayerId) {
      engine.stopInlineTextEdit();
    }

    // Check existing draggable Guide lines when using Move tool (and guides unlocked)
    if (s.activeTool === 'move' && !s.doc.guidesLocked && s.doc.guides.length > 0) {
      for (const g of s.doc.guides) {
        if (g.axis === 'v') {
          const gx = docToScreen(s.camera, g.position, 0).x;
          if (Math.abs(sp.x - gx) <= 7) {
            dragRef.current = { type: 'guide-move', guideId: g.id, axis: 'v' };
            return;
          }
        } else {
          const gy = docToScreen(s.camera, 0, g.position).y;
          if (Math.abs(sp.y - gy) <= 7) {
            dragRef.current = { type: 'guide-move', guideId: g.id, axis: 'h' };
            return;
          }
        }
      }
    }

    // Check Split Curtain handle first when split view is ON
    if (s.splitBeforeAfter.enabled) {
      const origin = docToScreen(s.camera, 0, 0);
      const splitX = origin.x + s.doc.width * s.camera.zoom * s.splitBeforeAfter.splitRatio;
      if (Math.abs(sp.x - splitX) <= 18) {
        dragRef.current = { type: 'split-curtain' };
        return;
      }
    }

    // Space+drag, middle mouse button, or Hand tool -> Pan!
    if (s.spacePanning || e.button === 1 || s.activeTool === 'hand') {
      dragRef.current = { type: 'pan', lastX: sp.x, lastY: sp.y };
      return;
    }

    if (s.activeTool === 'zoom') {
      engine.zoomStep(e.altKey ? 'out' : 'in', sp.x, sp.y);
      return;
    }

    if (s.activeTool === 'crop' && s.cropDraft) {
      const cd = s.cropDraft;
      const corners: Array<{ id: 'tl' | 'tr' | 'br' | 'bl'; x: number; y: number }> = [
        { id: 'tl', x: cd.x, y: cd.y },
        { id: 'tr', x: cd.x + cd.width, y: cd.y },
        { id: 'br', x: cd.x + cd.width, y: cd.y + cd.height },
        { id: 'bl', x: cd.x, y: cd.y + cd.height },
      ];
      for (const c of corners) {
        const sc = docToScreen(s.camera, c.x, c.y);
        if (Math.hypot(sc.x - sp.x, sc.y - sp.y) <= 18) {
          dragRef.current = {
            type: 'crop-handle',
            handle: c.id,
            startDocX: docPt.x,
            startDocY: docPt.y,
            origX: cd.x,
            origY: cd.y,
            origW: cd.width,
            origH: cd.height,
          };
          return;
        }
      }
      if (
        docPt.x >= cd.x &&
        docPt.x <= cd.x + cd.width &&
        docPt.y >= cd.y &&
        docPt.y <= cd.y + cd.height
      ) {
        dragRef.current = {
          type: 'crop-handle',
          handle: 'move',
          startDocX: docPt.x,
          startDocY: docPt.y,
          origX: cd.x,
          origY: cd.y,
          origW: cd.width,
          origH: cd.height,
        };
        return;
      }
      return;
    }

    const activeLayer = engine.getActiveLayer();
    const combineOverride = resolveCombineModifier(e, s.hasSelection);

    if (s.activeTool === 'move' && activeLayer && !isLayerLocked(activeLayer)) {
      engine.beginInteractiveTransform(`Moved ${activeLayer.name}`);
      dragRef.current = {
        type: 'move',
        startDocX: docPt.x,
        startDocY: docPt.y,
        origX: activeLayer.transform.x,
        origY: activeLayer.transform.y,
      };
    } else if (s.activeTool === 'vec-pen') {
      // Close Bezier path when clicking first anchor with >=2 anchors
      if (s.penDraftPath && s.penDraftPath.anchors.length >= 2) {
        const first = s.penDraftPath.anchors[0];
        const firstSc = docToScreen(s.camera, first.x, first.y);
        if (Math.hypot(firstSc.x - sp.x, firstSc.y - sp.y) <= 13) {
          engine.closePenDraftPath();
          return;
        }
      }
      engine.startOrAddPenAnchor(docPt.x, docPt.y);
      dragRef.current = { type: 'pen-handle' };
    } else if (s.activeTool === 'direct-select' && activeLayer?.kind === 'vector' && activeLayer.vector) {
      const localPath = resolveVectorShapePath(activeLayer.vector);
      const localPt = inverseTransformPointForLayer(docPt, activeLayer.transform);
      const hitRad = 12 / Math.max(0.25, s.camera.zoom * Math.max(Math.abs(activeLayer.transform.scaleX), 0.25));
      const hit = hitTestBezierPath(localPath, localPt, hitRad, s.selectedAnchorIndex);
      if (hit?.type === 'anchor') {
        engine.selectAnchor(hit.index);
        if (e.altKey) {
          const curA = localPath.anchors[hit.index];
          engine.convertSelectedAnchorMode(curA?.handleMode === 'corner' ? 'smooth' : 'corner');
        } else {
          engine.beginInteractiveTransform(`Moved Anchor on ${activeLayer.name}`);
          dragRef.current = { type: 'vec-anchor', index: hit.index };
        }
      } else if (hit?.type === 'in-handle' || hit?.type === 'out-handle') {
        engine.selectAnchor(hit.index);
        engine.beginInteractiveTransform(`Adjusted Bezier Handle on ${activeLayer.name}`);
        dragRef.current = {
          type: 'vec-handle',
          index: hit.index,
          handle: hit.type === 'in-handle' ? 'in' : 'out',
        };
      } else if (hit?.type === 'segment') {
        engine.insertAnchorOnActivePath(hit.segIndex, hit.t);
      } else {
        engine.selectAnchor(null);
      }
    } else if (s.activeTool === 'vec-shape') {
      dragRef.current = {
        type: 'shape-draw',
        startDocX: clampedX,
        startDocY: clampedY,
        curDocX: clampedX,
        curDocY: clampedY,
      };
    } else if (s.activeTool === 'type') {
      const hitTextId = findTopTextLayerAt(docPt);
      if (hitTextId) {
        engine.startInlineTextEdit(hitTextId);
      } else {
        engine.addTextLayerAt(clampedX, clampedY);
      }
    } else if (
      s.activeTool === 'perspective' &&
      activeLayer?.kind === 'image' &&
      activeLayer.transform.warpPoints
    ) {
      const idx = activeLayer.transform.warpPoints.findIndex((p) => {
        const pinScreen = docToScreen(s.camera, p.x * s.doc.width, p.y * s.doc.height);
        return Math.hypot(pinScreen.x - sp.x, pinScreen.y - sp.y) <= 22;
      });
      if (idx >= 0) {
        engine.beginInteractiveTransform(`3D Tilted ${activeLayer.name}`);
        dragRef.current = { type: 'warp-pin', pinIdx: idx };
      }
    } else if (s.activeTool === 'brush' || s.activeTool === 'eraser') {
      const mode = s.activeTool === 'eraser' ? 'erase' : 'paint';
      const sess = engine.beginBrushStroke(mode);
      if (sess) {
        dragRef.current = { type: 'brush-paint', mode };
        const px = s.doc.seamlessWrap.enabled ? docPt.x : clampedX;
        const py = s.doc.seamlessWrap.enabled ? docPt.y : clampedY;
        engine.pushBrushSample({
          x: px,
          y: py,
          pressure: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.85,
          tiltX: e.tiltX || 0,
          tiltY: e.tiltY || 0,
        });
      }
    } else if (
      s.activeTool === 'clone-stamp' ||
      s.activeTool === 'spot-heal' ||
      s.activeTool === 'dodge-burn' ||
      s.activeTool === 'smudge-blur'
    ) {
      const retouchTool = s.activeTool as
        | 'clone-stamp'
        | 'spot-heal'
        | 'dodge-burn'
        | 'smudge-blur';
      if (
        e.altKey &&
        (retouchTool === 'clone-stamp' || (retouchTool === 'spot-heal' && s.healMode === 'manual'))
      ) {
        engine.setCloneSource({ x: clampedX, y: clampedY });
        return;
      }
      const px = s.doc.seamlessWrap.enabled ? docPt.x : clampedX;
      const py = s.doc.seamlessWrap.enabled ? docPt.y : clampedY;
      const started = engine.beginRetouchStroke(retouchTool, px, py);
      if (started) {
        dragRef.current = { type: 'retouch-stroke', tool: retouchTool };
      }
    } else if (s.activeTool === 'paint-bucket') {
      engine.runPaintBucketAt(clampedX, clampedY);
    } else if (s.activeTool === 'gradient') {
      dragRef.current = {
        type: 'gradient-drag',
        x0: clampedX,
        y0: clampedY,
        x1: clampedX,
        y1: clampedY,
      };
      engine.requestRender(true);
    } else if (s.activeTool === 'eyedropper') {
      dragRef.current = { type: 'eyedropper-drag' };
      engine.pickColorAt(clampedX, clampedY);
    } else if (s.activeTool === 'mask-paint') {
      const session = engine.beginMaskStroke();
      if (session) {
        dragRef.current = {
          type: 'mask-paint',
          layerId: session.layerId,
          maskTileId: session.maskTileId,
          lastX: clampedX,
          lastY: clampedY,
        };
        engine.paintMaskStrokeSegment(
          session.maskTileId,
          session.layerId,
          clampedX,
          clampedY,
          clampedX,
          clampedY
        );
      }
    } else if (s.activeTool === 'sel-rect' || s.activeTool === 'sel-ellipse') {
      dragRef.current = {
        type: 'sel-drag',
        startDocX: clampedX,
        startDocY: clampedY,
        curDocX: clampedX,
        curDocY: clampedY,
        constrainSquare: !s.hasSelection && e.shiftKey,
        fromCenter: !s.hasSelection && e.altKey,
        combineOverride,
      };
    } else if (s.activeTool === 'sel-lasso') {
      dragRef.current = {
        type: 'lasso',
        points: [{ x: clampedX, y: clampedY }],
        combineOverride,
      };
    } else if (s.activeTool === 'sel-quick') {
      const mode: 'add' | 'subtract' =
        combineOverride === 'subtract'
          ? 'subtract'
          : combineOverride === 'add'
            ? 'add'
            : s.quickBrushMode;
      dragRef.current = {
        type: 'quick-select',
        points: [{ x: clampedX, y: clampedY }],
        mode,
        combineOverride,
      };
      engine.requestRender(true);
    } else if (s.activeTool === 'sel-magnetic') {
      engine.addMagneticAnchor({ x: Math.round(clampedX), y: Math.round(clampedY) });
    } else if (s.activeTool === 'sel-poly' || s.activeTool === 'sel-pen') {
      // Close shape if user clicks right on the starting pin with >=3 points
      if (s.polyPoints.length >= 3) {
        const firstSc = docToScreen(s.camera, s.polyPoints[0].x, s.polyPoints[0].y);
        if (Math.hypot(firstSc.x - sp.x, firstSc.y - sp.y) <= 13) {
          engine.closePolyPath(false, combineOverride);
          return;
        }
      }
      engine.addPolyPoint({ x: Math.round(clampedX), y: Math.round(clampedY) });
    } else if (s.activeTool === 'sel-wand') {
      void engine.runMagicWandAt(Math.round(clampedX), Math.round(clampedY), combineOverride);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = engine.getSnapshot();
    const sp = getLocalScreenPt(e);
    const docPt = screenToDoc(s.camera, sp.x, sp.y);
    const clampedX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
    const clampedY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
    hoverDocRef.current = s.doc.seamlessWrap.enabled
      ? { x: docPt.x, y: docPt.y }
      : { x: clampedX, y: clampedY };
    if (s.showRulers) {
      setRulerCursorPt({ x: docPt.x, y: docPt.y });
    }

    const drag = dragRef.current;
    if (!drag) {
      // Hover previews for Magnetic Lasso, Polygonal/Pen rubber-band, Brush ring, Clone crosshair, and Eyedropper loupe
      if (s.activeTool === 'sel-magnetic' && s.magneticAnchors.length > 0) {
        engine.updateMagneticPreview({ x: clampedX, y: clampedY });
      } else if (
        BRUSH_RING_TOOLS.has(s.activeTool) ||
        s.activeTool === 'eyedropper' ||
        (s.activeTool === 'vec-pen' && Boolean(s.penDraftPath)) ||
        ((s.activeTool === 'sel-poly' || s.activeTool === 'sel-pen') && s.polyPoints.length > 0)
      ) {
        engine.requestRender(true);
      }
      return;
    }

    const nativeEvt = e.nativeEvent;
    const coalesced =
      typeof nativeEvt.getCoalescedEvents === 'function' && nativeEvt.getCoalescedEvents().length > 0
        ? nativeEvt.getCoalescedEvents()
        : [nativeEvt];

    if (drag.type === 'split-curtain') {
      const origin = docToScreen(s.camera, 0, 0);
      const ratio = (sp.x - origin.x) / Math.max(1, s.doc.width * s.camera.zoom);
      engine.setSplitRatio(ratio, true);
      return;
    }

    if (drag.type === 'pan') {
      engine.panBy(sp.x - drag.lastX, sp.y - drag.lastY, true);
      drag.lastX = sp.x;
      drag.lastY = sp.y;
      return;
    }

    if (drag.type === 'brush-paint') {
      for (const sample of coalesced) {
        const ssp = getLocalScreenPt(sample);
        const sDoc = screenToDoc(s.camera, ssp.x, ssp.y);
        const px = s.doc.seamlessWrap.enabled
          ? sDoc.x
          : Math.max(0, Math.min(s.doc.width - 1, sDoc.x));
        const py = s.doc.seamlessWrap.enabled
          ? sDoc.y
          : Math.max(0, Math.min(s.doc.height - 1, sDoc.y));
        engine.pushBrushSample({
          x: px,
          y: py,
          pressure: sample.pointerType === 'pen' && sample.pressure > 0 ? sample.pressure : 0.85,
          tiltX: sample.tiltX || 0,
          tiltY: sample.tiltY || 0,
        });
      }
      return;
    }

    if (drag.type === 'retouch-stroke') {
      for (const sample of coalesced) {
        const ssp = getLocalScreenPt(sample);
        const sDoc = screenToDoc(s.camera, ssp.x, ssp.y);
        const px = s.doc.seamlessWrap.enabled
          ? sDoc.x
          : Math.max(0, Math.min(s.doc.width - 1, sDoc.x));
        const py = s.doc.seamlessWrap.enabled
          ? sDoc.y
          : Math.max(0, Math.min(s.doc.height - 1, sDoc.y));
        engine.pushRetouchSample(px, py);
      }
      return;
    }

    if (drag.type === 'gradient-drag') {
      drag.x1 = clampedX;
      drag.y1 = clampedY;
      engine.requestRender(true);
      return;
    }

    if (drag.type === 'eyedropper-drag') {
      engine.pickColorAt(clampedX, clampedY);
      return;
    }

    if (drag.type === 'mask-paint') {
      for (const sample of coalesced) {
        const ssp = getLocalScreenPt(sample);
        const sDoc = screenToDoc(s.camera, ssp.x, ssp.y);
        const cx = Math.max(0, Math.min(s.doc.width - 1, sDoc.x));
        const cy = Math.max(0, Math.min(s.doc.height - 1, sDoc.y));
        engine.paintMaskStrokeSegment(drag.maskTileId, drag.layerId, drag.lastX, drag.lastY, cx, cy);
        drag.lastX = cx;
        drag.lastY = cy;
      }
      return;
    }

    if (drag.type === 'lasso' || drag.type === 'quick-select') {
      for (const sample of coalesced) {
        const ssp = getLocalScreenPt(sample);
        const sDoc = screenToDoc(s.camera, ssp.x, ssp.y);
        drag.points.push({
          x: Math.max(0, Math.min(s.doc.width - 1, sDoc.x)),
          y: Math.max(0, Math.min(s.doc.height - 1, sDoc.y)),
        });
      }
      engine.requestRender(true);
      return;
    }

    if (drag.type === 'move') {
      engine.moveActiveLayerWithSnappingImperative(
        drag.origX + (docPt.x - drag.startDocX),
        drag.origY + (docPt.y - drag.startDocY),
        e.altKey
      );
    } else if (drag.type === 'guide-move') {
      engine.moveGuide(drag.guideId, drag.axis === 'v' ? docPt.x : docPt.y, false);
    } else if (drag.type === 'pen-handle') {
      engine.updateLastPenAnchorHandle(docPt.x, docPt.y, e.altKey);
    } else if (drag.type === 'vec-anchor') {
      const layer = engine.getActiveLayer();
      if (layer?.kind === 'vector') {
        const local = inverseTransformPointForLayer(docPt, layer.transform);
        engine.moveActivePathAnchorImperative(drag.index, local.x, local.y);
      }
    } else if (drag.type === 'vec-handle') {
      const layer = engine.getActiveLayer();
      if (layer?.kind === 'vector') {
        const local = inverseTransformPointForLayer(docPt, layer.transform);
        engine.moveActivePathHandleImperative(drag.index, drag.handle, local.x, local.y, e.altKey);
      }
    } else if (drag.type === 'shape-draw') {
      drag.curDocX = clampedX;
      drag.curDocY = clampedY;
      engine.requestRender(true);
    } else if (drag.type === 'warp-pin') {
      engine.moveWarpPinImperative(
        drag.pinIdx,
        Math.max(-0.2, Math.min(1.2, docPt.x / s.doc.width)),
        Math.max(-0.2, Math.min(1.2, docPt.y / s.doc.height))
      );
    } else if (drag.type === 'sel-drag') {
      drag.curDocX = clampedX;
      drag.curDocY = clampedY;
      // Holding Shift while dragging constrains to square/circle; holding Alt draws from center
      drag.constrainSquare = e.shiftKey;
      drag.fromCenter = e.altKey;
      engine.requestRender(true);
    } else if (drag.type === 'crop-handle') {
      const dx = docPt.x - drag.startDocX;
      const dy = docPt.y - drag.startDocY;
      if (drag.handle === 'move') {
        engine.updateCropDraft({ x: drag.origX + dx, y: drag.origY + dy });
      } else if (drag.handle === 'tl') {
        engine.updateCropDraft({
          x: drag.origX + dx,
          y: drag.origY + dy,
          width: drag.origW - dx,
          height: drag.origH - dy,
        });
      } else if (drag.handle === 'tr') {
        engine.updateCropDraft({
          y: drag.origY + dy,
          width: drag.origW + dx,
          height: drag.origH - dy,
        });
      } else if (drag.handle === 'br') {
        engine.updateCropDraft({
          width: drag.origW + dx,
          height: drag.origH + dy,
        });
      } else if (drag.handle === 'bl') {
        engine.updateCropDraft({
          x: drag.origX + dx,
          width: drag.origW - dx,
          height: drag.origH + dy,
        });
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const s = engine.getSnapshot();
    const sp = getLocalScreenPt(e);
    const docPt = screenToDoc(s.camera, sp.x, sp.y);

    if (drag.type === 'pan') {
      engine.commitCameraUi();
    } else if (drag.type === 'split-curtain') {
      engine.setSplitRatio(s.splitBeforeAfter.splitRatio, false);
    } else if (
      drag.type === 'move' ||
      drag.type === 'warp-pin' ||
      drag.type === 'vec-anchor' ||
      drag.type === 'vec-handle'
    ) {
      engine.endInteractiveTransform();
    } else if (drag.type === 'guide-move') {
      const rulerBand = s.showRulers ? RULER_THICKNESS + 4 : 4;
      if (
        (drag.axis === 'h' && (sp.y <= rulerBand || docPt.y < -16 || docPt.y > s.doc.height + 16)) ||
        (drag.axis === 'v' && (sp.x <= rulerBand || docPt.x < -16 || docPt.x > s.doc.width + 16))
      ) {
        engine.removeGuide(drag.guideId);
      } else {
        engine.moveGuide(drag.guideId, drag.axis === 'v' ? docPt.x : docPt.y, true);
      }
    } else if (drag.type === 'pen-handle') {
      engine.requestRender(false);
    } else if (drag.type === 'shape-draw') {
      const w = Math.abs(drag.curDocX - drag.startDocX);
      const h = Math.abs(drag.curDocY - drag.startDocY);
      const cx = (drag.startDocX + drag.curDocX) * 0.5;
      const cy = (drag.startDocY + drag.curDocY) * 0.5;
      engine.addParametricShapeLayer(
        s.shapeToolPreset,
        cx,
        cy,
        w < 16 ? 180 : w,
        h < 16 ? 180 : h
      );
    } else if (drag.type === 'brush-paint') {
      engine.endBrushStroke();
    } else if (drag.type === 'retouch-stroke') {
      engine.endRetouchStroke();
    } else if (drag.type === 'gradient-drag') {
      const endX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
      const endY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
      engine.applyGradientStroke(drag.x0, drag.y0, endX, endY);
    } else if (drag.type === 'eyedropper-drag') {
      engine.pickColorAt(
        Math.max(0, Math.min(s.doc.width - 1, docPt.x)),
        Math.max(0, Math.min(s.doc.height - 1, docPt.y))
      );
    } else if (drag.type === 'mask-paint') {
      engine.endMaskStroke();
    } else if (drag.type === 'sel-drag') {
      const endX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
      const endY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
      const rect = computeMarqueeRect(
        drag.startDocX,
        drag.startDocY,
        endX,
        endY,
        drag.constrainSquare || e.shiftKey,
        drag.fromCenter || e.altKey,
        s.doc.width,
        s.doc.height
      );
      if (s.activeTool === 'sel-rect') {
        engine.selectRect(rect.x, rect.y, rect.w, rect.h, drag.combineOverride);
      } else {
        engine.selectEllipse(rect.x, rect.y, rect.w, rect.h, drag.combineOverride);
      }
    } else if (drag.type === 'lasso') {
      engine.selectLasso(drag.points, drag.combineOverride);
    } else if (drag.type === 'quick-select') {
      void engine.runQuickSelectStroke(drag.points, drag.mode, drag.combineOverride);
    }
  };

  const onPointerLeave = () => {
    hoverDocRef.current = null;
    if (snap.showRulers) setRulerCursorPt(null);
    if (BRUSH_RING_TOOLS.has(snap.activeTool) || snap.activeTool === 'eyedropper') {
      engine.requestRender(false);
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const s = engine.getSnapshot();
    if (s.activeTool === 'sel-magnetic' && s.magneticAnchors.length >= 3) {
      engine.closeMagneticLasso(false);
      return;
    }
    if ((s.activeTool === 'sel-poly' || s.activeTool === 'sel-pen') && s.polyPoints.length >= 3) {
      engine.closePolyPath(false);
      return;
    }
    if (s.activeTool === 'vec-pen' && s.penDraftPath && s.penDraftPath.anchors.length >= 2) {
      engine.commitPenDraftAsVectorLayer('both');
      return;
    }
    // Double-click canvas on a Text layer -> open inline multiline text editor
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      const docPt = screenToDoc(s.camera, e.clientX - rect.left, e.clientY - rect.top);
      const hitTextId = findTopTextLayerAt(docPt);
      if (hitTextId) {
        engine.startInlineTextEdit(hitTextId);
        return;
      }
      const active = engine.getActiveLayer();
      if (active?.kind === 'text') {
        engine.startInlineTextEdit(active.id);
      }
    }
  };

  const inlineEditLayer =
    snap.inlineTextEditLayerId ? snap.doc.layersById[snap.inlineTextEditLayerId] ?? null : null;
  const inlineEditScreenPos =
    inlineEditLayer?.kind === 'text'
      ? docToScreen(snap.camera, inlineEditLayer.transform.x, inlineEditLayer.transform.y)
      : null;

  const cursorStyle = snap.spacePanning
    ? 'grab'
    : BRUSH_RING_TOOLS.has(snap.activeTool)
      ? 'none'
      : (toolRegistry.get(snap.activeTool)?.cursor ?? 'crosshair');

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      {/* Main GPU/Canvas2D Interactive Stage */}
      <div
        ref={containerRef}
        data-studio-viewport
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`relative w-full overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] bg-[#EAE1DA] ${
          snap.fullscreenFocus ? 'min-h-[58vh] flex-1' : 'h-[360px] sm:h-[460px] lg:h-[520px]'
        }`}
      >
        {fileDropHover && (
          <div
            data-studio-drop-overlay
            className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center rounded-2xl border-[3px] border-dashed border-[#FF5470] bg-[#FFF9F2]/90 text-center shadow-[4px_4px_0_#3B1F16]"
          >
            <p className="font-display text-base font-extrabold text-[#3B1F16]">
              Drop your file right here!
            </p>
            <p className="mt-1 text-xs font-bold text-[#6B4436]">
              Opens .pig projects, .pigture.json backups, layered .psd Photoshop files, or adds photos as new layers.
            </p>
          </div>
        )}
        <canvas
          ref={stageCanvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={onPointerLeave}
          onDoubleClick={onDoubleClick}
          style={{ cursor: cursorStyle }}
          className="block h-full w-full touch-none"
        />
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Phase 7 Interactive Free Transform Gizmo & 4-Corner / 3×3 / 4×4 Mesh Warp Overlays */}
        <FreeTransformOverlay engine={engine} snap={snap} />
        <MeshWarpOverlay engine={engine} snap={snap} />

        {/* Interactive Top & Left Rulers + Drag-to-Create Guides Overlay (Phase 6) */}
        <RulersAndGuidesOverlay
          engine={engine}
          snap={snap}
          viewportWidth={viewportSize.width}
          viewportHeight={viewportSize.height}
          cursorDocPt={rulerCursorPt}
          onStartGuideDrag={startRulerGuideDrag}
        />

        {/* Phase 8 Live Superpowers Status Pills (CVD Preview / Safe-Zone Overlay / Macro REC) */}
        {(snap.macroRecording ||
          snap.doc.colorProofing !== 'none' ||
          snap.doc.safeZoneOverlay !== 'none') && (
          <div
            data-superpowers-hud
            className="pointer-events-auto absolute top-2 right-2 z-20 flex max-w-[calc(100%-36px)] flex-wrap items-center justify-end gap-1.5"
          >
            {snap.macroRecording && (
              <button
                type="button"
                onClick={() => engine.stopMacroRecording(true)}
                className="inline-flex items-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FF5470] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-[2px_2px_0_#3B1F16]"
                title="Click to stop & save your recorded Macro Recipe"
              >
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-white" />
                REC Macro ({snap.recordingDraft?.steps.length ?? 0})
              </button>
            )}
            {snap.doc.colorProofing !== 'none' && (
              <div
                data-cvd-active-pill
                className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] px-2 py-0.5 text-[10px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]"
              >
                <span>
                  CVD:{' '}
                  {CVD_PROFILES.find((p) => p.id === snap.doc.colorProofing)?.shortLabel ??
                    snap.doc.colorProofing}{' '}
                  (Preview Only)
                </span>
                <button
                  type="button"
                  onClick={() => engine.setColorProofing('none')}
                  className="rounded border border-[#3B1F16] bg-white px-1 py-0.2 text-[9px] hover:bg-[#FFD23F]"
                >
                  Normal
                </button>
              </div>
            )}
            {snap.doc.safeZoneOverlay !== 'none' && (
              <div
                data-safezone-active-pill
                className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]"
              >
                <span>
                  Safe Zone:{' '}
                  {getMultiCropPreset(snap.doc.safeZoneOverlay)?.shortName ??
                    snap.doc.safeZoneOverlay}
                </span>
                <button
                  type="button"
                  onClick={() => engine.setMultiCropModalOpen(true)}
                  className="rounded border border-[#3B1F16] bg-[#FFD23F] px-1.5 py-0.2 text-[9px] hover:bg-[#FDE047]"
                >
                  Pack ZIP
                </button>
                <button
                  type="button"
                  onClick={() => engine.setSafeZoneOverlay('none')}
                  className="rounded border border-[#3B1F16] bg-white px-1 py-0.2 text-[9px] hover:bg-[#FFF0F6]"
                >
                  Off
                </button>
              </div>
            )}
          </div>
        )}

        {/* Inline Multiline Canvas Text Editor (Double-Click any Text Layer) */}
        {inlineEditLayer && inlineEditLayer.text && inlineEditScreenPos && (
          <div
            data-inline-text-editor
            style={{
              left: Math.max(12, Math.min(viewportSize.width - 230, inlineEditScreenPos.x - 110)),
              top: Math.max(28, Math.min(viewportSize.height - 110, inlineEditScreenPos.y - 42)),
            }}
            className="pointer-events-auto absolute z-20 flex w-56 flex-col gap-1 rounded-2xl border-2 border-[#3B1F16] bg-white/95 p-2 shadow-[4px_4px_0_#3B1F16]"
          >
            <textarea
              autoFocus
              rows={2}
              value={inlineEditLayer.text.text}
              onChange={(e) =>
                engine.updateLayer(
                  inlineEditLayer.id,
                  { text: { ...inlineEditLayer.text!, text: e.target.value } },
                  false
                )
              }
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  engine.stopInlineTextEdit();
                } else if (e.key === 'Escape') {
                  engine.stopInlineTextEdit();
                }
              }}
              className="comic-input w-full py-1 text-xs font-bold"
            />
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="font-bold text-[#5C3629]">⌘+Enter or Done</span>
              <button
                type="button"
                onClick={() => engine.stopInlineTextEdit()}
                className="rounded-lg border border-[#3B1F16] bg-[#57CC99] px-2 py-0.5 font-extrabold text-[#3B1F16]"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Subtle Bottom-Left Zoom & Engine HUD */}
        <div className="pointer-events-auto absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] flex-wrap items-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-white/95 px-2 py-1 text-[10px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
          <button
            type="button"
            onClick={() => engine.zoomStep('out')}
            className="rounded p-0.5 hover:bg-[#FFF0F6]"
            title="Zoom Out (-)"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[38px] text-center" data-studio-zoom-readout>
            {Math.round(snap.camera.zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => engine.zoomStep('in')}
            className="rounded p-0.5 hover:bg-[#FFF0F6]"
            title="Zoom In (+)"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => engine.fitToViewport()}
            className="rounded border border-[#3B1F16]/30 bg-[#FFF9F2] px-1.5 py-0.5 text-[10px] hover:bg-[#FFD23F]"
            title="Fit Canvas to Screen (0)"
          >
            <Maximize className="inline h-3 w-3" /> Fit
          </button>
          {snap.camera.zoom >= PIXEL_GRID_ZOOM_THRESHOLD && (
            <span className="rounded bg-[#FFD23F] px-1.5 py-0.5 text-[9px]">Pixel Grid ON</span>
          )}
          <span
            className="hidden rounded bg-[#DCFCE7] px-1.5 py-0.5 text-[9px] text-[#14532D] sm:inline"
            title="Hardware-accelerated compositor backend"
            data-studio-backend-badge
          >
            {snap.backend === 'webgl2' ? 'WebGL2 GPU' : 'Canvas2D'}
            {snap.workspaceMode === 'pro' ? ` • ${snap.lastFrameMs}ms` : ''}
          </span>
        </div>

        {/* Space+Drag hint on desktop */}
        <div className="pointer-events-none absolute right-2 bottom-2 hidden rounded-lg border border-[#3B1F16]/30 bg-white/85 px-2 py-0.5 text-[9px] font-bold text-[#5C3629] sm:block">
          Scroll to zoom (10%–3200%) • Hold Space + drag to pan
        </div>
      </div>
    </div>
  );
};
