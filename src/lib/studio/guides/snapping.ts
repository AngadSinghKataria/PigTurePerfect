import type { AssetStore } from '../tileStore';
import type {
  RulerUnit,
  StudioDocument,
  StudioGridConfig,
  StudioGuide,
  StudioLayerNode,
} from '../types';
import { computePathBounds } from '../vector/bezierPath';
import { resolveVectorShapePath } from '../vector/shapeGenerators';
import { estimateTextBoxDimensions } from '../vector/textRenderer';

export const DEFAULT_GRID_CONFIG: StudioGridConfig = {
  spacing: 50,
  subdivisions: 2,
  color: '#3B1F16',
  opacity: 0.22,
};

export interface LayerDocBounds {
  layerId: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface SmartGuideLine {
  axis: 'h' | 'v';
  position: number;
  start: number;
  end: number;
  source: 'canvas' | 'guide' | 'sibling' | 'grid';
  label?: string;
}

export interface SpacingIndicator {
  axis: 'h' | 'v';
  start: number;
  end: number;
  crossPos: number;
  gapPx: number;
}

export interface SmartSnapOptions {
  docWidth: number;
  docHeight: number;
  guides: ReadonlyArray<StudioGuide>;
  siblings: ReadonlyArray<LayerDocBounds>;
  thresholdPx?: number;
  snapToCanvas?: boolean;
  snapToGuides?: boolean;
  snapToSiblings?: boolean;
  snapToEqualSpacing?: boolean;
  snapToGrid?: boolean;
  gridSpacing?: number;
}

export interface SmartSnapResult {
  dx: number;
  dy: number;
  snappedBox: LayerDocBounds;
  guideLines: SmartGuideLine[];
  spacingIndicators: SpacingIndicator[];
}

export type AlignMode = 'left' | 'center-h' | 'right' | 'top' | 'middle-v' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

// --- Ruler Unit Conversions & Tick Math ---

export function pxToRulerUnit(px: number, unit: RulerUnit, dpi: number, axisLengthPx: number): number {
  const safeDpi = Math.max(1, dpi || 72);
  switch (unit) {
    case '%':
      return axisLengthPx > 0 ? (px / axisLengthPx) * 100 : 0;
    case 'in':
      return px / safeDpi;
    case 'cm':
      return (px / safeDpi) * 2.54;
    case 'px':
    default:
      return px;
  }
}

export function rulerUnitToPx(val: number, unit: RulerUnit, dpi: number, axisLengthPx: number): number {
  const safeDpi = Math.max(1, dpi || 72);
  switch (unit) {
    case '%':
      return (val / 100) * axisLengthPx;
    case 'in':
      return val * safeDpi;
    case 'cm':
      return (val / 2.54) * safeDpi;
    case 'px':
    default:
      return val;
  }
}

export function formatRulerValue(px: number, unit: RulerUnit, dpi: number, axisLengthPx: number): string {
  const v = pxToRulerUnit(px, unit, dpi, axisLengthPx);
  if (unit === 'px') return `${Math.round(v)}`;
  if (unit === '%') return `${Math.round(v)}%`;
  if (Math.abs(v - Math.round(v)) < 0.05) return `${Math.round(v)}`;
  return v.toFixed(1);
}

export interface RulerTick {
  docPx: number;
  major: boolean;
  label?: string;
}

/**
 * Generates clean major & minor ruler ticks across `[minDocPx, maxDocPx]`
 * so labels never overlap at any zoom level (10%..3200%).
 */
export function computeRulerTicks(
  minDocPx: number,
  maxDocPx: number,
  zoom: number,
  unit: RulerUnit,
  dpi: number,
  axisLengthPx: number
): RulerTick[] {
  const minMajorScreenPx = 56;
  const minMajorDocPx = minMajorScreenPx / Math.max(0.05, zoom);
  const minMajorUnit = pxToRulerUnit(minMajorDocPx, unit, dpi, axisLengthPx);

  // Pick nice 1-2-5 step in current unit
  const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-4, minMajorUnit))));
  let stepUnit = pow10;
  if (minMajorUnit / pow10 > 5) stepUnit = 10 * pow10;
  else if (minMajorUnit / pow10 > 2) stepUnit = 5 * pow10;
  else if (minMajorUnit / pow10 > 1) stepUnit = 2 * pow10;

  if (unit === 'px') stepUnit = Math.max(1, Math.round(stepUnit));

  const minorDivs = stepUnit === 2 * pow10 ? 4 : 5;
  const minorStepUnit = stepUnit / minorDivs;

  const startUnit = Math.floor(pxToRulerUnit(minDocPx, unit, dpi, axisLengthPx) / stepUnit) * stepUnit;
  const endUnit = Math.ceil(pxToRulerUnit(maxDocPx, unit, dpi, axisLengthPx) / stepUnit) * stepUnit;

  const ticks: RulerTick[] = [];
  const maxTicks = 420;
  let count = 0;

  for (let u = startUnit; u <= endUnit + minorStepUnit * 0.25 && count < maxTicks; u += minorStepUnit) {
    count++;
    const docPx = rulerUnitToPx(u, unit, dpi, axisLengthPx);
    if (docPx < minDocPx - 1 || docPx > maxDocPx + 1) continue;
    const ratio = u / stepUnit;
    const major = Math.abs(ratio - Math.round(ratio)) < 0.01;
    ticks.push({
      docPx,
      major,
      label: major ? formatRulerValue(docPx, unit, dpi, axisLengthPx) : undefined,
    });
  }
  return ticks;
}

// --- Layer Document-Space Bounds ---

export function getLayerDocBounds(
  layer: StudioLayerNode,
  doc: StudioDocument,
  assetStore?: AssetStore
): LayerDocBounds {
  const tr = layer.transform;
  const sx = Math.abs(tr.scaleX || 1);
  const sy = Math.abs(tr.scaleY || 1);

  let baseW = doc.width;
  let baseH = doc.height;

  if (layer.kind === 'vector' && layer.vector) {
    if (layer.vector.shapeType === 'path' && layer.vector.path && layer.vector.path.anchors.length > 0) {
      const b = computePathBounds(resolveVectorShapePath(layer.vector));
      baseW = Math.max(12, b.width);
      baseH = Math.max(12, b.height);
    } else {
      baseW = Math.max(12, layer.vector.width);
      baseH = Math.max(12, layer.vector.height);
    }
  } else if (layer.kind === 'text' && layer.text) {
    const est = estimateTextBoxDimensions(layer.text);
    baseW = est.width;
    baseH = est.height;
  } else if (layer.kind === 'image' && layer.imageAssetId) {
    const asset = assetStore?.get(layer.imageAssetId);
    if (asset) {
      baseW = asset.width;
      baseH = asset.height;
    }
  }

  const w = Math.max(8, baseW * sx);
  const h = Math.max(8, baseH * sy);
  const rad = ((tr.rotation || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = w * cos + h * sin;
  const rotH = w * sin + h * cos;

  const cx = tr.x;
  const cy = tr.y;
  return {
    layerId: layer.id,
    left: cx - rotW / 2,
    top: cy - rotH / 2,
    right: cx + rotW / 2,
    bottom: cy + rotH / 2,
    width: rotW,
    height: rotH,
    cx,
    cy,
  };
}

export function shiftBounds(box: LayerDocBounds, dx: number, dy: number): LayerDocBounds {
  return {
    ...box,
    left: box.left + dx,
    right: box.right + dx,
    top: box.top + dy,
    bottom: box.bottom + dy,
    cx: box.cx + dx,
    cy: box.cy + dy,
  };
}

// --- Magnetic Smart Snapping Solver ---

interface AxisSnapCandidate {
  delta: number;
  targetPos: number;
  source: 'canvas' | 'guide' | 'sibling' | 'grid';
  spanStart: number;
  spanEnd: number;
  label?: string;
}

/**
 * Computes magnetic snapping for a moving layer bounding box against:
 * 1. Canvas center & edges
 * 2. User-placed Guides
 * 3. Sibling layer edges & centers
 * 4. Equal-spacing gaps between/beside siblings (returning pink distance badges!)
 * 5. Customizable Grid lines (when enabled)
 */
export function solveSmartSnap(
  movingBox: LayerDocBounds,
  opts: SmartSnapOptions
): SmartSnapResult {
  const threshold = opts.thresholdPx ?? 7;
  const snapCanvas = opts.snapToCanvas !== false;
  const snapGuides = opts.snapToGuides !== false;
  const snapSiblings = opts.snapToSiblings !== false;
  const snapSpacing = opts.snapToEqualSpacing !== false;
  const snapGrid = Boolean(opts.snapToGrid && opts.gridSpacing && opts.gridSpacing >= 4);

  const xPoints = [movingBox.left, movingBox.cx, movingBox.right];
  const yPoints = [movingBox.top, movingBox.cy, movingBox.bottom];

  let bestX: AxisSnapCandidate | null = null;
  let bestY: AxisSnapCandidate | null = null;

  const tryX = (
    movingVal: number,
    targetVal: number,
    source: AxisSnapCandidate['source'],
    spanStart: number,
    spanEnd: number,
    label?: string
  ) => {
    const delta = targetVal - movingVal;
    const dist = Math.abs(delta);
    if (dist > threshold) return;
    if (!bestX || dist < Math.abs(bestX.delta) - 1e-4) {
      bestX = { delta, targetPos: targetVal, source, spanStart, spanEnd, label };
    }
  };

  const tryY = (
    movingVal: number,
    targetVal: number,
    source: AxisSnapCandidate['source'],
    spanStart: number,
    spanEnd: number,
    label?: string
  ) => {
    const delta = targetVal - movingVal;
    const dist = Math.abs(delta);
    if (dist > threshold) return;
    if (!bestY || dist < Math.abs(bestY.delta) - 1e-4) {
      bestY = { delta, targetPos: targetVal, source, spanStart, spanEnd, label };
    }
  };

  // 1. Canvas edges & center
  if (snapCanvas) {
    const canvasXs: Array<[number, string]> = [
      [0, 'Edge'],
      [opts.docWidth / 2, 'Center'],
      [opts.docWidth, 'Edge'],
    ];
    for (const [tx, lbl] of canvasXs) {
      for (const mx of xPoints) {
        tryX(mx, tx, 'canvas', 0, opts.docHeight, lbl);
      }
    }
    const canvasYs: Array<[number, string]> = [
      [0, 'Edge'],
      [opts.docHeight / 2, 'Middle'],
      [opts.docHeight, 'Edge'],
    ];
    for (const [ty, lbl] of canvasYs) {
      for (const my of yPoints) {
        tryY(my, ty, 'canvas', 0, opts.docWidth, lbl);
      }
    }
  }

  // 2. User-placed Guides
  if (snapGuides) {
    for (const g of opts.guides) {
      if (g.axis === 'v') {
        for (const mx of xPoints) {
          tryX(mx, g.position, 'guide', 0, opts.docHeight, 'Guide');
        }
      } else {
        for (const my of yPoints) {
          tryY(my, g.position, 'guide', 0, opts.docWidth, 'Guide');
        }
      }
    }
  }

  // 3. Sibling layer edges & centers
  if (snapSiblings) {
    for (const sib of opts.siblings) {
      if (sib.layerId === movingBox.layerId) continue;
      const sibXs = [sib.left, sib.cx, sib.right];
      const sibYs = [sib.top, sib.cy, sib.bottom];
      const spanY0 = Math.min(movingBox.top, sib.top);
      const spanY1 = Math.max(movingBox.bottom, sib.bottom);
      const spanX0 = Math.min(movingBox.left, sib.left);
      const spanX1 = Math.max(movingBox.right, sib.right);

      for (const sx of sibXs) {
        for (const mx of xPoints) {
          tryX(mx, sx, 'sibling', spanY0, spanY1);
        }
      }
      for (const sy of sibYs) {
        for (const my of yPoints) {
          tryY(my, sy, 'sibling', spanX0, spanX1);
        }
      }
    }
  }

  // 4. Grid snapping (lower priority unless closer)
  if (snapGrid && opts.gridSpacing) {
    const step = opts.gridSpacing;
    for (const mx of xPoints) {
      const gx = Math.round(mx / step) * step;
      tryX(mx, gx, 'grid', 0, opts.docHeight, 'Grid');
    }
    for (const my of yPoints) {
      const gy = Math.round(my / step) * step;
      tryY(my, gy, 'grid', 0, opts.docWidth, 'Grid');
    }
  }

  // 5. Equal-spacing distribution snapping (horizontal & vertical)
  const spacingIndicators: SpacingIndicator[] = [];
  let spacingDx: number | null = null;
  let spacingDy: number | null = null;
  let hSpacingBadges: SpacingIndicator[] = [];
  let vSpacingBadges: SpacingIndicator[] = [];

  if (snapSpacing && opts.siblings.length >= 2) {
    const otherSibs = opts.siblings.filter((s) => s.layerId !== movingBox.layerId);

    // 5a. Horizontal equal spacing
    const byLeft = [...otherSibs].sort((a, b) => a.left - b.left);
    let bestHSpacingDist = threshold + 0.001;

    // Case A: Moving box sits BETWEEN sibling A (on left) and sibling B (on right)
    for (let i = 0; i < byLeft.length; i++) {
      for (let j = i + 1; j < byLeft.length; j++) {
        const leftSib = byLeft[i];
        const rightSib = byLeft[j];
        if (rightSib.left <= leftSib.right + movingBox.width + 2) continue;
        // Center moving box between leftSib.right and rightSib.left
        const targetCx = (leftSib.right + rightSib.left) * 0.5;
        const delta = targetCx - movingBox.cx;
        const dist = Math.abs(delta);
        if (dist <= threshold && dist < bestHSpacingDist) {
          const snappedLeft = movingBox.left + delta;
          const snappedRight = movingBox.right + delta;
          const gap = Math.round(snappedLeft - leftSib.right);
          if (gap >= 2) {
            bestHSpacingDist = dist;
            spacingDx = delta;
            const crossY = (movingBox.cy + leftSib.cy + rightSib.cy) / 3;
            hSpacingBadges = [
              { axis: 'h', start: leftSib.right, end: snappedLeft, crossPos: crossY, gapPx: gap },
              { axis: 'h', start: snappedRight, end: rightSib.left, crossPos: crossY, gapPx: gap },
            ];
          }
        }
      }
    }

    // Case B: Moving box sits to the RIGHT or LEFT of an adjacent pair (A, B) matching gap(A, B)
    for (let i = 0; i < byLeft.length - 1; i++) {
      const a = byLeft[i];
      const b = byLeft[i + 1];
      const pairGap = b.left - a.right;
      if (pairGap < 2) continue;

      // To the right of B
      const targetLeftRightOfB = b.right + pairGap;
      const dRight = targetLeftRightOfB - movingBox.left;
      if (Math.abs(dRight) <= threshold && Math.abs(dRight) < bestHSpacingDist) {
        bestHSpacingDist = Math.abs(dRight);
        spacingDx = dRight;
        const crossY = (a.cy + b.cy + movingBox.cy) / 3;
        const g = Math.round(pairGap);
        hSpacingBadges = [
          { axis: 'h', start: a.right, end: b.left, crossPos: crossY, gapPx: g },
          { axis: 'h', start: b.right, end: movingBox.left + dRight, crossPos: crossY, gapPx: g },
        ];
      }

      // To the left of A
      const targetRightLeftOfA = a.left - pairGap;
      const dLeft = targetRightLeftOfA - movingBox.right;
      if (Math.abs(dLeft) <= threshold && Math.abs(dLeft) < bestHSpacingDist) {
        bestHSpacingDist = Math.abs(dLeft);
        spacingDx = dLeft;
        const crossY = (a.cy + b.cy + movingBox.cy) / 3;
        const g = Math.round(pairGap);
        hSpacingBadges = [
          { axis: 'h', start: movingBox.right + dLeft, end: a.left, crossPos: crossY, gapPx: g },
          { axis: 'h', start: a.right, end: b.left, crossPos: crossY, gapPx: g },
        ];
      }
    }

    // 5b. Vertical equal spacing
    const byTop = [...otherSibs].sort((a, b) => a.top - b.top);
    let bestVSpacingDist = threshold + 0.001;

    for (let i = 0; i < byTop.length; i++) {
      for (let j = i + 1; j < byTop.length; j++) {
        const topSib = byTop[i];
        const botSib = byTop[j];
        if (botSib.top <= topSib.bottom + movingBox.height + 2) continue;
        const targetCy = (topSib.bottom + botSib.top) * 0.5;
        const delta = targetCy - movingBox.cy;
        const dist = Math.abs(delta);
        if (dist <= threshold && dist < bestVSpacingDist) {
          const snappedTop = movingBox.top + delta;
          const snappedBot = movingBox.bottom + delta;
          const gap = Math.round(snappedTop - topSib.bottom);
          if (gap >= 2) {
            bestVSpacingDist = dist;
            spacingDy = delta;
            const crossX = (movingBox.cx + topSib.cx + botSib.cx) / 3;
            vSpacingBadges = [
              { axis: 'v', start: topSib.bottom, end: snappedTop, crossPos: crossX, gapPx: gap },
              { axis: 'v', start: snappedBot, end: botSib.top, crossPos: crossX, gapPx: gap },
            ];
          }
        }
      }
    }

    for (let i = 0; i < byTop.length - 1; i++) {
      const a = byTop[i];
      const b = byTop[i + 1];
      const pairGap = b.top - a.bottom;
      if (pairGap < 2) continue;

      // Below B
      const targetTopBelowB = b.bottom + pairGap;
      const dBelow = targetTopBelowB - movingBox.top;
      if (Math.abs(dBelow) <= threshold && Math.abs(dBelow) < bestVSpacingDist) {
        bestVSpacingDist = Math.abs(dBelow);
        spacingDy = dBelow;
        const crossX = (a.cx + b.cx + movingBox.cx) / 3;
        const g = Math.round(pairGap);
        vSpacingBadges = [
          { axis: 'v', start: a.bottom, end: b.top, crossPos: crossX, gapPx: g },
          { axis: 'v', start: b.bottom, end: movingBox.top + dBelow, crossPos: crossX, gapPx: g },
        ];
      }

      // Above A
      const targetBotAboveA = a.top - pairGap;
      const dAbove = targetBotAboveA - movingBox.bottom;
      if (Math.abs(dAbove) <= threshold && Math.abs(dAbove) < bestVSpacingDist) {
        bestVSpacingDist = Math.abs(dAbove);
        spacingDy = dAbove;
        const crossX = (a.cx + b.cx + movingBox.cx) / 3;
        const g = Math.round(pairGap);
        vSpacingBadges = [
          { axis: 'v', start: movingBox.bottom + dAbove, end: a.top, crossPos: crossX, gapPx: g },
          { axis: 'v', start: a.bottom, end: b.top, crossPos: crossX, gapPx: g },
        ];
      }
    }
  }

  let finalDx = 0;
  let finalDy = 0;
  const guideLines: SmartGuideLine[] = [];

  const bx = bestX as AxisSnapCandidate | null;
  if (spacingDx !== null && (!bx || Math.abs(spacingDx) <= Math.abs(bx.delta) + 0.5)) {
    finalDx = spacingDx;
    spacingIndicators.push(...hSpacingBadges);
  } else if (bx) {
    finalDx = bx.delta;
    guideLines.push({
      axis: 'v',
      position: bx.targetPos,
      start: bx.spanStart,
      end: bx.spanEnd,
      source: bx.source,
      label: bx.label,
    });
  }

  const by = bestY as AxisSnapCandidate | null;
  if (spacingDy !== null && (!by || Math.abs(spacingDy) <= Math.abs(by.delta) + 0.5)) {
    finalDy = spacingDy;
    spacingIndicators.push(...vSpacingBadges);
  } else if (by) {
    finalDy = by.delta;
    guideLines.push({
      axis: 'h',
      position: by.targetPos,
      start: by.spanStart,
      end: by.spanEnd,
      source: by.source,
      label: by.label,
    });
  }

  return {
    dx: finalDx,
    dy: finalDy,
    snappedBox: shiftBounds(movingBox, finalDx, finalDy),
    guideLines,
    spacingIndicators,
  };
}

// --- Align & Distribute Pure Geometry ---

/**
 * Computes `{ layerId -> { dx, dy } }` deltas to align one or more layers to either
 * the canvas bounds (for single layer or `alignToCanvas = true`) or their combined selection bounds.
 */
export function computeAlignDeltas(
  boxes: ReadonlyArray<LayerDocBounds>,
  mode: AlignMode,
  docWidth: number,
  docHeight: number,
  alignToCanvas = false
): Record<string, { dx: number; dy: number }> {
  const result: Record<string, { dx: number; dy: number }> = {};
  if (boxes.length === 0) return result;

  const useCanvas = alignToCanvas || boxes.length === 1;
  const refLeft = useCanvas ? 0 : Math.min(...boxes.map((b) => b.left));
  const refRight = useCanvas ? docWidth : Math.max(...boxes.map((b) => b.right));
  const refTop = useCanvas ? 0 : Math.min(...boxes.map((b) => b.top));
  const refBottom = useCanvas ? docHeight : Math.max(...boxes.map((b) => b.bottom));
  const refCx = (refLeft + refRight) * 0.5;
  const refCy = (refTop + refBottom) * 0.5;

  for (const b of boxes) {
    let dx = 0;
    let dy = 0;
    switch (mode) {
      case 'left':
        dx = refLeft - b.left;
        break;
      case 'center-h':
        dx = refCx - b.cx;
        break;
      case 'right':
        dx = refRight - b.right;
        break;
      case 'top':
        dy = refTop - b.top;
        break;
      case 'middle-v':
        dy = refCy - b.cy;
        break;
      case 'bottom':
        dy = refBottom - b.bottom;
        break;
    }
    result[b.layerId] = { dx, dy };
  }
  return result;
}

/**
 * Computes `{ layerId -> { dx, dy } }` deltas to distribute 3+ layers with equal
 * edge-to-edge gaps along the horizontal or vertical axis while keeping the two outer layers fixed.
 */
export function computeDistributeDeltas(
  boxes: ReadonlyArray<LayerDocBounds>,
  axis: DistributeAxis
): Record<string, { dx: number; dy: number }> {
  const result: Record<string, { dx: number; dy: number }> = {};
  if (boxes.length < 3) return result;

  if (axis === 'horizontal') {
    const sorted = [...boxes].sort((a, b) => a.cx - b.cx);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalSpan = last.right - first.left;
    const sumWidths = sorted.reduce((acc, b) => acc + b.width, 0);
    const gap = (totalSpan - sumWidths) / (sorted.length - 1);

    let cursor = first.left;
    for (const b of sorted) {
      result[b.layerId] = { dx: cursor - b.left, dy: 0 };
      cursor += b.width + gap;
    }
  } else {
    const sorted = [...boxes].sort((a, b) => a.cy - b.cy);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalSpan = last.bottom - first.top;
    const sumHeights = sorted.reduce((acc, b) => acc + b.height, 0);
    const gap = (totalSpan - sumHeights) / (sorted.length - 1);

    let cursor = first.top;
    for (const b of sorted) {
      result[b.layerId] = { dx: 0, dy: cursor - b.top };
      cursor += b.height + gap;
    }
  }

  return result;
}
