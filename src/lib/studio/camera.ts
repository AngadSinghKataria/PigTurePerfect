import type { Rect } from './types';

export const MIN_ZOOM = 0.1;  // 10%
export const MAX_ZOOM = 32;   // 3200%
export const PIXEL_GRID_ZOOM_THRESHOLD = 8; // 800%

export const ZOOM_STOPS = [
  0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32,
] as const;

export interface CameraState {
  zoom: number; // document px -> CSS px scale
  panX: number; // CSS px X of document origin (0,0) inside viewport
  panY: number; // CSS px Y of document origin (0,0) inside viewport
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

export function docToScreen(
  cam: CameraState,
  docX: number,
  docY: number
): { x: number; y: number } {
  return {
    x: docX * cam.zoom + cam.panX,
    y: docY * cam.zoom + cam.panY,
  };
}

export function screenToDoc(
  cam: CameraState,
  screenX: number,
  screenY: number
): { x: number; y: number } {
  const z = cam.zoom || 1;
  return {
    x: (screenX - cam.panX) / z,
    y: (screenY - cam.panY) / z,
  };
}

/**
 * Cursor-centered zoom: keeps the document coordinate currently beneath
 * `(screenX, screenY)` locked at the exact same screen pixel after zooming.
 */
export function zoomAtScreenPoint(
  cam: CameraState,
  targetZoom: number,
  screenX: number,
  screenY: number
): CameraState {
  const nextZoom = clampZoom(targetZoom);
  const docPt = screenToDoc(cam, screenX, screenY);
  return {
    zoom: nextZoom,
    panX: screenX - docPt.x * nextZoom,
    panY: screenY - docPt.y * nextZoom,
  };
}

export function stepZoom(currentZoom: number, direction: 'in' | 'out'): number {
  if (direction === 'in') {
    for (const stop of ZOOM_STOPS) {
      if (stop > currentZoom * 1.02) return stop;
    }
    return MAX_ZOOM;
  }
  for (let i = ZOOM_STOPS.length - 1; i >= 0; i--) {
    if (ZOOM_STOPS[i] < currentZoom * 0.98) return ZOOM_STOPS[i];
  }
  return MIN_ZOOM;
}

export function fitDocumentToViewport(
  docW: number,
  docH: number,
  viewportW: number,
  viewportH: number,
  paddingPx = 28
): CameraState {
  const availW = Math.max(40, viewportW - paddingPx * 2);
  const availH = Math.max(40, viewportH - paddingPx * 2);
  const rawZoom = Math.min(availW / Math.max(1, docW), availH / Math.max(1, docH));
  const zoom = clampZoom(Math.min(rawZoom, 4));
  const panX = (viewportW - docW * zoom) * 0.5;
  const panY = (viewportH - docH * zoom) * 0.5;
  return { zoom, panX, panY };
}

export function getVisibleDocRect(
  cam: CameraState,
  viewportW: number,
  viewportH: number,
  docW: number,
  docH: number
): Rect {
  const tl = screenToDoc(cam, 0, 0);
  const br = screenToDoc(cam, viewportW, viewportH);
  const x0 = Math.max(0, Math.floor(tl.x));
  const y0 = Math.max(0, Math.floor(tl.y));
  const x1 = Math.min(docW, Math.ceil(br.x));
  const y1 = Math.min(docH, Math.ceil(br.y));
  return {
    x: x0,
    y: y0,
    w: Math.max(0, x1 - x0),
    h: Math.max(0, y1 - y0),
  };
}

export type MipLevel = 1 | 0.5 | 0.25;

/**
 * Selects optimal mipmap proxy level (1x / 0.5x / 0.25x) based on effective
 * screen scale so 4K documents composite smoothly at >=60fps while zoomed out
 * or actively dragging/scrubbing.
 */
export function selectMipLevel(
  zoom: number,
  dpr: number,
  interactiveProxy: boolean
): MipLevel {
  const effectiveScale = zoom * Math.max(1, dpr) * (interactiveProxy ? 0.72 : 1);
  if (effectiveScale <= 0.3) return 0.25;
  if (effectiveScale <= 0.62) return 0.5;
  return 1;
}
