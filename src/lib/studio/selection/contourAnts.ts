import type { SelectionMask } from '../../engines/selection';
import type { CameraState } from '../camera';
import type { Rect } from '../types';

export interface ContourPolyline {
  /** Interleaved [x0, y0, x1, y1, ...] in document crack-grid coordinates (0..width, 0..height) */
  points: Int32Array;
  closed: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SelectionContours {
  width: number;
  height: number;
  polylines: ContourPolyline[];
  totalEdges: number;
  totalVertices: number;
  bounds: Rect | null;
  isEmpty: boolean;
}

/**
 * Computes tight pixel bounding box of selected pixels (`>= threshold`).
 */
export function computeSelectionBounds(mask: SelectionMask | null, threshold = 128): Rect | null {
  if (!mask) return null;
  const { width: w, height: h, data } = mask;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x] >= threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Extracts closed, collinear-simplified boundary polylines from a pixel SelectionMask.
 * Runs ONCE when the selection mask changes so 60fps marching ants never rescan mask pixels.
 */
export function extractSelectionContours(mask: SelectionMask, threshold = 128): SelectionContours {
  const { width: w, height: h, data } = mask;
  const stride = w + 1;

  // Directed crack-grid edges keyed by start vertex id (vy * stride + vx).
  // Any vertex on a 2D pixel grid has at most 2 outgoing boundary edges (checkerboard saddle).
  const firstOut = new Map<number, number>();
  const secondOut = new Map<number, number>();

  const addEdge = (from: number, to: number) => {
    if (!firstOut.has(from)) {
      firstOut.set(from, to);
    } else {
      secondOut.set(from, to);
    }
  };

  let totalEdges = 0;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    const vRow = y * stride;
    const vRowNext = (y + 1) * stride;
    const isTopBorder = y === 0;
    const isBotBorder = y === h - 1;

    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      if (data[idx] < threshold) continue;

      const isLeftBorder = x === 0;
      const isRightBorder = x === w - 1;

      // Fast interior skip for non-border pixels surrounded by selected neighbors
      if (
        !isTopBorder &&
        !isBotBorder &&
        !isLeftBorder &&
        !isRightBorder &&
        data[idx - 1] >= threshold &&
        data[idx + 1] >= threshold &&
        data[idx - w] >= threshold &&
        data[idx + w] >= threshold
      ) {
        continue;
      }

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // Clockwise around outer regions, counter-clockwise around holes
      if (isTopBorder || data[idx - w] < threshold) {
        addEdge(vRow + x, vRow + x + 1);
        totalEdges++;
      }
      if (isRightBorder || data[idx + 1] < threshold) {
        addEdge(vRow + x + 1, vRowNext + x + 1);
        totalEdges++;
      }
      if (isBotBorder || data[idx + w] < threshold) {
        addEdge(vRowNext + x + 1, vRowNext + x);
        totalEdges++;
      }
      if (isLeftBorder || data[idx - 1] < threshold) {
        addEdge(vRowNext + x, vRow + x);
        totalEdges++;
      }
    }
  }

  if (totalEdges === 0) {
    return {
      width: w,
      height: h,
      polylines: [],
      totalEdges: 0,
      totalVertices: 0,
      bounds: null,
      isEmpty: true,
    };
  }

  const popNext = (u: number, prevDirX: number, prevDirY: number): number | undefined => {
    const e1 = firstOut.get(u);
    if (e1 === undefined) return undefined;
    const e2 = secondOut.get(u);
    if (e2 === undefined) {
      firstOut.delete(u);
      return e1;
    }

    // At a saddle vertex with 2 outgoing edges, prefer a right turn so loops stay simple
    const ux = u % stride;
    const uy = (u - ux) / stride;
    const d1x = (e1 % stride) - ux;
    const d1y = ((e1 - (e1 % stride)) / stride) - uy;
    const cross1 = prevDirX * d1y - prevDirY * d1x;

    if (cross1 > 0) {
      firstOut.set(u, e2);
      secondOut.delete(u);
      return e1;
    }
    secondOut.delete(u);
    return e2;
  };

  const polylines: ContourPolyline[] = [];
  let totalVertices = 0;

  // Trace all closed contours and collapse collinear grid runs on the fly
  while (firstOut.size > 0) {
    const iter = firstOut.keys().next();
    if (iter.done) break;
    const startV = iter.value;

    const sx = startV % stride;
    const sy = (startV - sx) / stride;
    const firstNext = popNext(startV, 0, 0);
    if (firstNext === undefined) continue;

    const coords: number[] = [sx, sy];
    let pMinX = sx;
    let pMinY = sy;
    let pMaxX = sx;
    let pMaxY = sy;

    let curV = firstNext;
    let prevX = sx;
    let prevY = sy;
    let curX = curV % stride;
    let curY = (curV - curX) / stride;
    let prevDx = curX - prevX;
    let prevDy = curY - prevY;

    coords.push(curX, curY);
    if (curX < pMinX) pMinX = curX;
    if (curX > pMaxX) pMaxX = curX;
    if (curY < pMinY) pMinY = curY;
    if (curY > pMaxY) pMaxY = curY;

    let guard = totalEdges + 4;
    while (curV !== startV && guard-- > 0) {
      const nextV = popNext(curV, prevDx, prevDy);
      if (nextV === undefined) break;

      const nx = nextV % stride;
      const ny = (nextV - nx) / stride;
      const dx = nx - curX;
      const dy = ny - curY;

      if (dx === prevDx && dy === prevDy) {
        // Collinear continuation: extend the last segment in-place
        coords[coords.length - 2] = nx;
        coords[coords.length - 1] = ny;
      } else {
        coords.push(nx, ny);
        prevDx = dx;
        prevDy = dy;
      }

      if (nx < pMinX) pMinX = nx;
      if (nx > pMaxX) pMaxX = nx;
      if (ny < pMinY) pMinY = ny;
      if (ny > pMaxY) pMaxY = ny;

      prevX = curX;
      prevY = curY;
      curX = nx;
      curY = ny;
      curV = nextV;
    }

    const closed = curV === startV;
    // Remove duplicate closing point if it matches the start vertex (ctx.closePath handles it)
    if (closed && coords.length >= 6 && coords[coords.length - 2] === coords[0] && coords[coords.length - 1] === coords[1]) {
      coords.length -= 2;
    }

    if (coords.length >= 4) {
      const arr = new Int32Array(coords);
      polylines.push({
        points: arr,
        closed,
        minX: pMinX,
        minY: pMinY,
        maxX: pMaxX,
        maxY: pMaxY,
      });
      totalVertices += arr.length >> 1;
    }
  }

  return {
    width: w,
    height: h,
    polylines,
    totalEdges,
    totalVertices,
    bounds: maxX >= minX && maxY >= minY ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null,
    isEmpty: polylines.length === 0,
  };
}

/**
 * Strokes only viewport-visible marching-ants segments from precomputed SelectionContours.
 * Designed for <0.5ms/frame at 60fps even on 4K (3840x2160) documents.
 */
export function drawSelectionContourAnts(
  ctx: CanvasRenderingContext2D,
  contours: SelectionContours,
  camera: CameraState,
  viewportCssW: number,
  viewportCssH: number,
  dashOffset: number
): number {
  if (contours.isEmpty || contours.polylines.length === 0) return 0;

  const zoom = camera.zoom || 1;
  const panX = camera.panX;
  const panY = camera.panY;

  // Visible document bounds with 3px screen margin
  const margin = 3 / zoom;
  const visMinX = -panX / zoom - margin;
  const visMinY = -panY / zoom - margin;
  const visMaxX = (viewportCssW - panX) / zoom + margin;
  const visMaxY = (viewportCssH - panY) / zoom + margin;

  // Decimate sub-pixel jags in screen space when zoomed out
  const minScreenStepSq = 1.44; // 1.2px squared
  // On dense curved 4K contours zoomed out, skip guaranteed sub-pixel staircase steps
  const zoomStride = zoom < 0.75 ? Math.max(1, Math.floor(0.95 / zoom)) : 1;
  let drawnSegments = 0;

  ctx.save();
  ctx.beginPath();

  for (let p = 0; p < contours.polylines.length; p++) {
    const poly = contours.polylines[p];
    if (
      poly.maxX < visMinX ||
      poly.minX > visMaxX ||
      poly.maxY < visMinY ||
      poly.minY > visMaxY
    ) {
      continue;
    }

    const pts = poly.points;
    const count = pts.length >> 1;
    if (count < 2) continue;

    // Only apply vertex stride on dense organic curves (> 128 vertices), never on crisp polygons/rects
    const step = count > 128 ? zoomStride : 1;

    // Fast path: entire polyline fits inside viewport
    const fullyInside =
      poly.minX >= visMinX &&
      poly.maxX <= visMaxX &&
      poly.minY >= visMinY &&
      poly.maxY <= visMaxY;

    if (fullyInside) {
      const x0 = pts[0] * zoom + panX;
      const y0 = pts[1] * zoom + panY;
      ctx.moveTo(x0, y0);
      let lastSx = x0;
      let lastSy = y0;

      for (let i = step; i < count; i += step) {
        const sx = pts[i * 2] * zoom + panX;
        const sy = pts[i * 2 + 1] * zoom + panY;
        const dx = sx - lastSx;
        const dy = sy - lastSy;
        if (dx * dx + dy * dy >= minScreenStepSq || i + step >= count) {
          ctx.lineTo(sx, sy);
          lastSx = sx;
          lastSy = sy;
          drawnSegments++;
        }
      }
      if (poly.closed) {
        ctx.closePath();
        drawnSegments++;
      }
    } else {
      // Viewport-culled segment emission for zoomed-in 4K panning
      const segCount = poly.closed ? count : count - 1;
      let penDown = false;
      let lastSx = 0;
      let lastSy = 0;

      for (let i = 0; i < segCount; i += step) {
        const nextIdx = i + step;
        const j = nextIdx < count ? nextIdx : poly.closed ? 0 : count - 1;
        const ax = pts[i * 2];
        const ay = pts[i * 2 + 1];
        const bx = pts[j * 2];
        const by = pts[j * 2 + 1];

        const segMinX = ax < bx ? ax : bx;
        const segMaxX = ax > bx ? ax : bx;
        const segMinY = ay < by ? ay : by;
        const segMaxY = ay > by ? ay : by;

        if (segMaxX < visMinX || segMinX > visMaxX || segMaxY < visMinY || segMinY > visMaxY) {
          penDown = false;
          continue;
        }

        const sax = ax * zoom + panX;
        const say = ay * zoom + panY;
        const sbx = bx * zoom + panX;
        const sby = by * zoom + panY;

        if (!penDown) {
          ctx.moveTo(sax, say);
          lastSx = sax;
          lastSy = say;
          penDown = true;
        }

        const dx = sbx - lastSx;
        const dy = sby - lastSy;
        if (dx * dx + dy * dy >= minScreenStepSq || i === segCount - 1) {
          ctx.lineTo(sbx, sby);
          lastSx = sbx;
          lastSy = sby;
          drawnSegments++;
        }
      }
    }
  }

  if (drawnSegments > 0) {
    ctx.lineWidth = 1.35;
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = '#FFFFFF';
    ctx.setLineDash([]);
    ctx.stroke();

    ctx.strokeStyle = '#3B1F16';
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -(dashOffset % 10);
    ctx.stroke();
  }

  ctx.restore();
  return drawnSegments;
}
