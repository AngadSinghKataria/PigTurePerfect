import React, { useEffect, useRef } from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { drawMarchingAnts, hasActiveSelection } from '@/lib/engines/selection';
import { docToScreen, PIXEL_GRID_ZOOM_THRESHOLD, screenToDoc } from '@/lib/studio/camera';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { toolRegistry } from '@/lib/studio/registries';
import { isLayerLocked } from '@/lib/studio/types';

interface CanvasViewportProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type DragSession =
  | { type: 'pan'; lastX: number; lastY: number }
  | { type: 'move'; startDocX: number; startDocY: number; origX: number; origY: number }
  | { type: 'warp-pin'; pinIdx: number }
  | { type: 'mask-paint'; layerId: string; maskTileId: string; lastX: number; lastY: number }
  | { type: 'sel-drag'; startDocX: number; startDocY: number; curDocX: number; curDocY: number }
  | { type: 'lasso'; points: Array<{ x: number; y: number }> }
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
  | { type: 'split-curtain' };

export const CanvasViewport: React.FC<CanvasViewportProps> = ({ engine, snap }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const antsOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  // Attach & observe responsive viewport size
  useEffect(() => {
    const el = containerRef.current;
    const stage = stageCanvasRef.current;
    if (!el || !stage) return;

    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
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

  // Imperative overlay renderer (helper grid, warp handles, crop handles, poly path, split curtain, live marquee, marching ants)
  useEffect(() => {
    let phase = 0;
    let raf = 0;
    let lastAntsTick = 0;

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

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.scale(dpr, dpr);

      const docOrigin = docToScreen(cam, 0, 0);
      const docScreenW = docW * cam.zoom;
      const docScreenH = docH * cam.zoom;

      // 1. Alignment Grid
      if (s.showGrid) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(docOrigin.x, docOrigin.y, docScreenW, docScreenH);
        ctx.clip();
        const step = Math.max(50, Math.round(Math.min(docW, docH) / 12 / 10) * 10);
        ctx.strokeStyle = 'rgba(59, 31, 22, 0.22)';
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
        ctx.strokeStyle = 'rgba(255, 84, 112, 0.55)';
        ctx.beginPath();
        ctx.moveTo(docOrigin.x + docScreenW / 2, docOrigin.y);
        ctx.lineTo(docOrigin.x + docScreenW / 2, docOrigin.y + docScreenH);
        ctx.moveTo(docOrigin.x, docOrigin.y + docScreenH / 2);
        ctx.lineTo(docOrigin.x + docScreenW, docOrigin.y + docScreenH / 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Active Selection Marching Ants
      if (hasActiveSelection(s.selection) && s.selection) {
        if (!antsOffscreenRef.current) {
          antsOffscreenRef.current = document.createElement('canvas');
        }
        const ac = antsOffscreenRef.current;
        if (ac.width !== s.selection.width || ac.height !== s.selection.height) {
          ac.width = s.selection.width;
          ac.height = s.selection.height;
        }
        if (now - lastAntsTick > 100) {
          lastAntsTick = now;
          phase = (phase + 2) % 32;
          drawMarchingAnts(ac.getContext('2d')!, s.selection, phase);
        }
        ctx.drawImage(ac, docOrigin.x, docOrigin.y, docScreenW, docScreenH);
      }

      // 3. Live Marquee / Lasso preview during drag
      const drag = dragRef.current;
      if (drag?.type === 'sel-drag') {
        const p0 = docToScreen(cam, drag.startDocX, drag.startDocY);
        const p1 = docToScreen(cam, drag.curDocX, drag.curDocY);
        ctx.save();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        if (s.activeTool === 'sel-ellipse') {
          ctx.beginPath();
          ctx.ellipse(
            (p0.x + p1.x) / 2,
            (p0.y + p1.y) / 2,
            Math.abs(p1.x - p0.x) / 2,
            Math.abs(p1.y - p0.y) / 2,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
        } else {
          ctx.strokeRect(
            Math.min(p0.x, p1.x),
            Math.min(p0.y, p1.y),
            Math.abs(p1.x - p0.x),
            Math.abs(p1.y - p0.y)
          );
        }
        ctx.restore();
      } else if (drag?.type === 'lasso' && drag.points.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        const first = docToScreen(cam, drag.points[0].x, drag.points[0].y);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < drag.points.length; i++) {
          const p = docToScreen(cam, drag.points[i].x, drag.points[i].y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 4. Polygonal / Pen anchor path preview
      if (s.polyPoints.length > 0) {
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
        for (const pt of s.polyPoints) {
          const sp = docToScreen(cam, pt.x, pt.y);
          ctx.fillStyle = '#FF5470';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. 4-Corner Perspective Warp Handles (3D Tilt)
      const activeLayer = engine.getActiveLayer();
      if (s.activeTool === 'perspective' && activeLayer?.kind === 'image' && activeLayer.transform.warpPoints) {
        const pts = activeLayer.transform.warpPoints.map((p) =>
          docToScreen(cam, p.x * docW, p.y * docH)
        );
        ctx.save();
        ctx.strokeStyle = '#FF5470';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.closePath();
        ctx.stroke();
        for (const p of pts) {
          ctx.fillStyle = '#FFD23F';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 6. Interactive Crop & Straighten Box
      if (s.activeTool === 'crop' && s.cropDraft) {
        const cd = s.cropDraft;
        const tl = docToScreen(cam, cd.x, cd.y);
        const cw = cd.width * cam.zoom;
        const ch = cd.height * cam.zoom;

        ctx.save();
        // Darken outside crop box
        ctx.fillStyle = 'rgba(59, 31, 22, 0.45)';
        ctx.fillRect(0, 0, cssW, tl.y);
        ctx.fillRect(0, tl.y, tl.x, ch);
        ctx.fillRect(tl.x + cw, tl.y, cssW - (tl.x + cw), ch);
        ctx.fillRect(0, tl.y + ch, cssW, cssH - (tl.y + ch));

        // Rule of thirds inside crop box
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

        // Crop border & 4 corners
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

        // Handle pill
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

        // Labels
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

      ctx.restore();
    };

    const tick = (ts: number) => {
      drawOverlay(ts);
      if (hasActiveSelection(engine.getSnapshot().selection)) {
        raf = requestAnimationFrame(tick);
      }
    };

    drawOverlay(performance.now());
    const unsub = engine.subscribeOverlay(() => drawOverlay(performance.now()));
    if (hasActiveSelection(snap.selection)) {
      raf = requestAnimationFrame(tick);
    }

    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [engine, snap.selection, snap.activeTool, snap.showGrid, snap.splitBeforeAfter, snap.cropDraft, snap.polyPoints]);

  const getLocalScreenPt = (e: PointerEvent | React.PointerEvent) => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = engine.getSnapshot();
    const sp = getLocalScreenPt(e);
    const docPt = screenToDoc(s.camera, sp.x, sp.y);
    const clampedX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
    const clampedY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));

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

    if (s.activeTool === 'move' && activeLayer && !isLayerLocked(activeLayer)) {
      engine.beginInteractiveTransform(`Moved ${activeLayer.name}`);
      dragRef.current = {
        type: 'move',
        startDocX: docPt.x,
        startDocY: docPt.y,
        origX: activeLayer.transform.x,
        origY: activeLayer.transform.y,
      };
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
      };
    } else if (s.activeTool === 'sel-lasso') {
      dragRef.current = { type: 'lasso', points: [{ x: clampedX, y: clampedY }] };
    } else if (s.activeTool === 'sel-poly' || s.activeTool === 'sel-pen') {
      engine.addPolyPoint({ x: Math.round(clampedX), y: Math.round(clampedY) });
    } else if (s.activeTool === 'sel-wand') {
      engine.runMagicWandAt(Math.round(clampedX), Math.round(clampedY));
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const s = engine.getSnapshot();
    const nativeEvt = e.nativeEvent;
    const coalesced =
      typeof nativeEvt.getCoalescedEvents === 'function' && nativeEvt.getCoalescedEvents().length > 0
        ? nativeEvt.getCoalescedEvents()
        : [nativeEvt];

    if (drag.type === 'split-curtain') {
      const sp = getLocalScreenPt(e);
      const origin = docToScreen(s.camera, 0, 0);
      const ratio = (sp.x - origin.x) / Math.max(1, s.doc.width * s.camera.zoom);
      engine.setSplitRatio(ratio, true);
      return;
    }

    if (drag.type === 'pan') {
      const sp = getLocalScreenPt(e);
      engine.panBy(sp.x - drag.lastX, sp.y - drag.lastY, true);
      drag.lastX = sp.x;
      drag.lastY = sp.y;
      return;
    }

    if (drag.type === 'mask-paint') {
      for (const sample of coalesced) {
        const sp = getLocalScreenPt(sample);
        const docPt = screenToDoc(s.camera, sp.x, sp.y);
        const cx = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
        const cy = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
        engine.paintMaskStrokeSegment(drag.maskTileId, drag.layerId, drag.lastX, drag.lastY, cx, cy);
        drag.lastX = cx;
        drag.lastY = cy;
      }
      return;
    }

    if (drag.type === 'lasso') {
      for (const sample of coalesced) {
        const sp = getLocalScreenPt(sample);
        const docPt = screenToDoc(s.camera, sp.x, sp.y);
        drag.points.push({
          x: Math.max(0, Math.min(s.doc.width - 1, docPt.x)),
          y: Math.max(0, Math.min(s.doc.height - 1, docPt.y)),
        });
      }
      engine.requestRender(true);
      return;
    }

    const sp = getLocalScreenPt(e);
    const docPt = screenToDoc(s.camera, sp.x, sp.y);

    if (drag.type === 'move') {
      engine.moveActiveLayerImperative(
        drag.origX + (docPt.x - drag.startDocX),
        drag.origY + (docPt.y - drag.startDocY)
      );
    } else if (drag.type === 'warp-pin') {
      engine.moveWarpPinImperative(
        drag.pinIdx,
        Math.max(-0.2, Math.min(1.2, docPt.x / s.doc.width)),
        Math.max(-0.2, Math.min(1.2, docPt.y / s.doc.height))
      );
    } else if (drag.type === 'sel-drag') {
      drag.curDocX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
      drag.curDocY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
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
    } else if (drag.type === 'move' || drag.type === 'warp-pin') {
      engine.endInteractiveTransform();
    } else if (drag.type === 'mask-paint') {
      engine.endMaskStroke();
    } else if (drag.type === 'sel-drag') {
      const endX = Math.max(0, Math.min(s.doc.width - 1, docPt.x));
      const endY = Math.max(0, Math.min(s.doc.height - 1, docPt.y));
      const w = endX - drag.startDocX;
      const h = endY - drag.startDocY;
      if (s.activeTool === 'sel-rect') engine.selectRect(drag.startDocX, drag.startDocY, w, h);
      else engine.selectEllipse(drag.startDocX, drag.startDocY, w, h);
    } else if (drag.type === 'lasso') {
      engine.selectLasso(drag.points);
    }
  };

  const cursorStyle = snap.spacePanning
    ? 'grab'
    : (toolRegistry.get(snap.activeTool)?.cursor ?? 'crosshair');

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      {/* Main GPU/Canvas2D Interactive Stage */}
      <div
        ref={containerRef}
        data-studio-viewport
        className={`relative w-full overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] bg-[#EAE1DA] ${
          snap.fullscreenFocus ? 'min-h-[58vh] flex-1' : 'h-[360px] sm:h-[460px] lg:h-[520px]'
        }`}
      >
        <canvas
          ref={stageCanvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{ cursor: cursorStyle }}
          className="block h-full w-full touch-none"
        />
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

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
