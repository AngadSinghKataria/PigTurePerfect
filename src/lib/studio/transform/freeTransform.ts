import type { AssetStore, TileStore } from '../tileStore';
import {
  TILE_SIZE,
  type LayerTransform,
  type StudioDocument,
  type StudioLayerNode,
} from '../types';

export interface Point2D {
  x: number;
  y: number;
}

export interface Affine2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export type FreeTransformHandleId =
  | 'tl'
  | 't'
  | 'tr'
  | 'r'
  | 'br'
  | 'b'
  | 'bl'
  | 'l'
  | 'rot'
  | 'pivot'
  | 'body';

export type NinePointAnchor =
  | 'tl'
  | 't'
  | 'tr'
  | 'l'
  | 'c'
  | 'r'
  | 'bl'
  | 'b'
  | 'br';

export const NINE_POINT_ANCHORS: ReadonlyArray<{
  id: NinePointAnchor;
  label: string;
  pivotX: number;
  pivotY: number;
}> = [
  { id: 'tl', label: 'Top Left', pivotX: 0, pivotY: 0 },
  { id: 't', label: 'Top Center', pivotX: 0.5, pivotY: 0 },
  { id: 'tr', label: 'Top Right', pivotX: 1, pivotY: 0 },
  { id: 'l', label: 'Middle Left', pivotX: 0, pivotY: 0.5 },
  { id: 'c', label: 'Center', pivotX: 0.5, pivotY: 0.5 },
  { id: 'r', label: 'Middle Right', pivotX: 1, pivotY: 0.5 },
  { id: 'bl', label: 'Bottom Left', pivotX: 0, pivotY: 1 },
  { id: 'b', label: 'Bottom Center', pivotX: 0.5, pivotY: 1 },
  { id: 'br', label: 'Bottom Right', pivotX: 1, pivotY: 1 },
];

export const HANDLE_NORM_COORDS: Record<
  Exclude<FreeTransformHandleId, 'rot' | 'pivot' | 'body'>,
  { nx: number; ny: number }
> = {
  tl: { nx: -0.5, ny: -0.5 },
  t: { nx: 0, ny: -0.5 },
  tr: { nx: 0.5, ny: -0.5 },
  r: { nx: 0.5, ny: 0 },
  br: { nx: 0.5, ny: 0.5 },
  b: { nx: 0, ny: 0.5 },
  bl: { nx: -0.5, ny: 0.5 },
  l: { nx: -0.5, ny: 0 },
};

const CORNER_NORM_COORDS: ReadonlyArray<{ nx: number; ny: number }> = [
  { nx: -0.5, ny: -0.5 }, // 0: TL
  { nx: 0.5, ny: -0.5 },  // 1: TR
  { nx: 0.5, ny: 0.5 },   // 2: BR
  { nx: -0.5, ny: 0.5 },  // 3: BL
];

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MIN_SCALE = 0.02;
const MAX_SCALE = 25;
const MAX_SKEW_DEG = 75;

export function clampSkewDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.max(-MAX_SKEW_DEG, Math.min(MAX_SKEW_DEG, deg));
}

export function clampScale(s: number): number {
  if (!Number.isFinite(s)) return 1;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
}

export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (Object.is(a, -0) || Math.abs(a) < 1e-9) a = 0;
  return +a.toFixed(2);
}

/**
 * Resolves the untransformed intrinsic pixel width & height of a layer in
 * document coordinates. Pure and SSR/Node-safe.
 */
export function getLayerBaseSize(
  layer: StudioLayerNode,
  doc: StudioDocument,
  tileStore?: TileStore,
  assetStore?: AssetStore
): { width: number; height: number } {
  if (layer.kind === 'image' && layer.imageAssetId && assetStore) {
    const entry = assetStore.get(layer.imageAssetId);
    if (entry && entry.width > 0 && entry.height > 0) {
      return { width: entry.width, height: entry.height };
    }
  }
  if (layer.kind === 'vector' && layer.vector) {
    return {
      width: Math.max(4, layer.vector.width),
      height: Math.max(4, layer.vector.height),
    };
  }
  if (layer.kind === 'text' && layer.text) {
    const t = layer.text;
    const lines = (t.text || 'Oink!').split('\n');
    const lineH = t.fontSize * (t.lineHeight ?? 1.18);
    let maxW = t.fontSize * 1.2;
    if (typeof document !== 'undefined') {
      try {
        const c = document.createElement('canvas');
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.font = `${t.fontStyle ?? 'normal'} ${t.fontWeight ?? 800} ${t.fontSize}px "${t.fontFamily}", sans-serif`;
          for (const line of lines) {
            const w = ctx.measureText(line).width;
            if (w > maxW) maxW = w;
          }
        }
      } catch {
        // fallback below
      }
    } else {
      for (const line of lines) {
        maxW = Math.max(maxW, line.length * t.fontSize * 0.62);
      }
    }
    const pad = (t.strokeWidth ?? 0) * 2 + 12;
    return {
      width: Math.max(24, Math.round(maxW + pad)),
      height: Math.max(24, Math.round(lines.length * lineH + pad)),
    };
  }
  if (layer.kind === 'raster' && layer.tileLayerId && tileStore) {
    const tiles = tileStore.getLayerTiles(layer.tileLayerId);
    if (tiles.length > 0) {
      return { width: doc.width, height: doc.height };
    }
    void TILE_SIZE;
  }
  return { width: doc.width, height: doc.height };
}

/**
 * Builds the 2D affine matrix `M = T(x, y) * R(rotation) * Skew(skewX, skewY) * S(sx, sy)`
 * mapping layer-local coordinates (centered at `(0, 0)`) to document coordinates.
 * Matches `ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty)` identically.
 */
export function buildLayerAffineMatrix(tr: LayerTransform): Affine2D {
  const rad = (tr.rotation || 0) * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tanX = Math.tan(clampSkewDeg(tr.skewX || 0) * DEG_TO_RAD);
  const tanY = Math.tan(clampSkewDeg(tr.skewY || 0) * DEG_TO_RAD);
  const sx = (tr.flipH ? -1 : 1) * (tr.scaleX || 1);
  const sy = (tr.flipV ? -1 : 1) * (tr.scaleY || 1);

  return {
    a: (cos - sin * tanY) * sx,
    b: (sin + cos * tanY) * sx,
    c: (cos * tanX - sin) * sy,
    d: (sin * tanX + cos) * sy,
    tx: tr.x,
    ty: tr.y,
  };
}

/**
 * Builds the unscaled linear part `U = R(rotation) * Skew(skewX, skewY)`.
 */
export function buildUnscaledLinearMatrix(tr: LayerTransform): Affine2D {
  const rad = (tr.rotation || 0) * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tanX = Math.tan(clampSkewDeg(tr.skewX || 0) * DEG_TO_RAD);
  const tanY = Math.tan(clampSkewDeg(tr.skewY || 0) * DEG_TO_RAD);
  return {
    a: cos - sin * tanY,
    b: sin + cos * tanY,
    c: cos * tanX - sin,
    d: sin * tanX + cos,
    tx: 0,
    ty: 0,
  };
}

export function applyAffine(m: Affine2D, p: Point2D): Point2D {
  return {
    x: m.a * p.x + m.c * p.y + m.tx,
    y: m.b * p.x + m.d * p.y + m.ty,
  };
}

export function applyLinear(m: Affine2D, p: Point2D): Point2D {
  return {
    x: m.a * p.x + m.c * p.y,
    y: m.b * p.x + m.d * p.y,
  };
}

export function invertAffine(m: Affine2D): Affine2D | null {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-10) return null;
  const inv = 1 / det;
  const a = m.d * inv;
  const b = -m.b * inv;
  const c = -m.c * inv;
  const d = m.a * inv;
  return {
    a,
    b,
    c,
    d,
    tx: -(a * m.tx + c * m.ty),
    ty: -(b * m.tx + d * m.ty),
  };
}

export function hasActiveDistort(tr: LayerTransform): boolean {
  if (!tr.distortOffsets || tr.distortOffsets.length !== 4) return false;
  return tr.distortOffsets.some((o) => Math.abs(o.x) > 1e-4 || Math.abs(o.y) > 1e-4);
}

/**
 * Returns the 4 layer corners `[TL, TR, BR, BL]` in document coordinates,
 * incorporating affine transform AND optional Cmd/Ctrl free distort offsets.
 */
export function getDistortedDocQuad(
  tr: LayerTransform,
  baseW: number,
  baseH: number
): [Point2D, Point2D, Point2D, Point2D] {
  const m = buildLayerAffineMatrix(tr);
  const offsets = tr.distortOffsets;
  const pts = CORNER_NORM_COORDS.map((c, idx) => {
    const off = offsets && offsets.length === 4 ? offsets[idx] : { x: 0, y: 0 };
    return applyAffine(m, {
      x: (c.nx + off.x) * baseW,
      y: (c.ny + off.y) * baseH,
    });
  });
  return pts as [Point2D, Point2D, Point2D, Point2D];
}

export function getLayerPivotDocPoint(
  tr: LayerTransform,
  baseW: number,
  baseH: number
): Point2D {
  const m = buildLayerAffineMatrix(tr);
  const px = (tr.pivotX ?? 0.5) - 0.5;
  const py = (tr.pivotY ?? 0.5) - 0.5;
  return applyAffine(m, { x: px * baseW, y: py * baseH });
}

/**
 * Adjusts `tr.x, tr.y` so that `localAnchor` maps to the exact same `docAnchor`
 * after modifying rotation, scale, skew, or flip.
 */
function keepAnchorFixed(
  next: LayerTransform,
  localAnchor: Point2D,
  docAnchor: Point2D
): LayerTransform {
  const mNext = buildLayerAffineMatrix(next);
  const mappedOffset = applyLinear(mNext, localAnchor);
  return {
    ...next,
    x: +(docAnchor.x - mappedOffset.x).toFixed(3),
    y: +(docAnchor.y - mappedOffset.y).toFixed(3),
  };
}

/**
 * Sets the layer's normalized pivot `(pivotX, pivotY)` without moving the layer visually.
 */
export function setTransformPivot(
  tr: LayerTransform,
  pivotX: number,
  pivotY: number
): LayerTransform {
  return {
    ...tr,
    pivotX: +Math.max(-1, Math.min(2, pivotX)).toFixed(4),
    pivotY: +Math.max(-1, Math.min(2, pivotY)).toFixed(4),
  };
}

/**
 * Moves the pivot handle to a document-space coordinate without moving the layer.
 */
export function dragTransformPivotToDoc(
  tr: LayerTransform,
  baseW: number,
  baseH: number,
  targetDoc: Point2D,
  snapToNinePoints = true
): LayerTransform {
  const inv = invertAffine(buildLayerAffineMatrix(tr));
  if (!inv) return tr;
  const local = applyAffine(inv, targetDoc);
  let px = local.x / Math.max(1, baseW) + 0.5;
  let py = local.y / Math.max(1, baseH) + 0.5;

  if (snapToNinePoints) {
    const snapVals = [0, 0.5, 1];
    for (const s of snapVals) {
      if (Math.abs(px - s) < 0.045) px = s;
      if (Math.abs(py - s) < 0.045) py = s;
    }
  }
  return setTransformPivot(tr, px, py);
}

/**
 * Rotates a transform around its current pivot point `(pivotX, pivotY)`.
 * Pass `snap15 = true` (Shift held) to snap to 15° increments.
 */
export function rotateTransformAroundPivot(
  baseTr: LayerTransform,
  baseW: number,
  baseH: number,
  deltaDeg: number,
  snap15 = false
): LayerTransform {
  const localPivot: Point2D = {
    x: ((baseTr.pivotX ?? 0.5) - 0.5) * baseW,
    y: ((baseTr.pivotY ?? 0.5) - 0.5) * baseH,
  };
  const docPivot = applyAffine(buildLayerAffineMatrix(baseTr), localPivot);
  let nextRot = baseTr.rotation + deltaDeg;
  if (snap15) {
    nextRot = Math.round(nextRot / 15) * 15;
  }
  const next: LayerTransform = {
    ...baseTr,
    rotation: normalizeAngleDeg(nextRot),
  };
  return keepAnchorFixed(next, localPivot, docPivot);
}

/**
 * Rotates 90° clockwise (`'cw'`) or counter-clockwise (`'ccw'`) around the active pivot.
 */
export function rotateTransform90(
  tr: LayerTransform,
  baseW: number,
  baseH: number,
  direction: 'cw' | 'ccw'
): LayerTransform {
  return rotateTransformAroundPivot(tr, baseW, baseH, direction === 'cw' ? 90 : -90, false);
}

/**
 * Flips horizontally or vertically while keeping the active pivot anchored in place.
 */
export function flipTransformAroundPivot(
  tr: LayerTransform,
  baseW: number,
  baseH: number,
  axis: 'h' | 'v'
): LayerTransform {
  const localPivot: Point2D = {
    x: ((tr.pivotX ?? 0.5) - 0.5) * baseW,
    y: ((tr.pivotY ?? 0.5) - 0.5) * baseH,
  };
  const docPivot = applyAffine(buildLayerAffineMatrix(tr), localPivot);
  const next: LayerTransform = {
    ...tr,
    flipH: axis === 'h' ? !tr.flipH : tr.flipH,
    flipV: axis === 'v' ? !tr.flipV : tr.flipV,
  };
  return keepAnchorFixed(next, localPivot, docPivot);
}

/**
 * Scales a transform by dragging one of the 8 resize handles.
 * - `lockAspect = true` (Shift): preserves original `scaleX / scaleY` ratio on corner drags.
 * - `fromPivot = true` (Alt): scales symmetrically around `(pivotX, pivotY)` instead of anchoring the opposite handle.
 */
export function scaleTransformFromHandle(
  startTr: LayerTransform,
  baseW: number,
  baseH: number,
  handle: Exclude<FreeTransformHandleId, 'rot' | 'pivot' | 'body'>,
  cursorDoc: Point2D,
  opts: { lockAspect?: boolean; fromPivot?: boolean } = {}
): LayerTransform {
  const { nx: hx, ny: hy } = HANDLE_NORM_COORDS[handle];
  const fromPivot = Boolean(opts.fromPivot);
  const lockAspect = Boolean(opts.lockAspect);

  const ax = fromPivot ? (startTr.pivotX ?? 0.5) - 0.5 : -hx;
  const ay = fromPivot ? (startTr.pivotY ?? 0.5) - 0.5 : -hy;

  const localAnchor: Point2D = { x: ax * baseW, y: ay * baseH };
  const docAnchor = applyAffine(buildLayerAffineMatrix(startTr), localAnchor);

  const unscaled = buildUnscaledLinearMatrix(startTr);
  const invU = invertAffine(unscaled);
  if (!invU) return startTr;

  const deltaUnscaled = applyLinear(invU, {
    x: cursorDoc.x - docAnchor.x,
    y: cursorDoc.y - docAnchor.y,
  });

  const signX = startTr.flipH ? -1 : 1;
  const signY = startTr.flipV ? -1 : 1;
  const baseSpanX = (hx - ax) * baseW * signX;
  const baseSpanY = (hy - ay) * baseH * signY;

  let nextScaleX = startTr.scaleX;
  let nextScaleY = startTr.scaleY;

  if (hx !== 0 && Math.abs(baseSpanX) > 1e-3) {
    nextScaleX = clampScale(deltaUnscaled.x / baseSpanX);
  }
  if (hy !== 0 && Math.abs(baseSpanY) > 1e-3) {
    nextScaleY = clampScale(deltaUnscaled.y / baseSpanY);
  }

  if (lockAspect && hx !== 0 && hy !== 0) {
    const rx = nextScaleX / Math.max(MIN_SCALE, startTr.scaleX);
    const ry = nextScaleY / Math.max(MIN_SCALE, startTr.scaleY);
    const ratio = Math.abs(rx - 1) >= Math.abs(ry - 1) ? rx : ry;
    nextScaleX = clampScale(startTr.scaleX * ratio);
    nextScaleY = clampScale(startTr.scaleY * ratio);
  }

  const next: LayerTransform = {
    ...startTr,
    scaleX: +nextScaleX.toFixed(4),
    scaleY: +nextScaleY.toFixed(4),
  };
  return keepAnchorFixed(next, localAnchor, docAnchor);
}

/**
 * Skews a transform when Cmd/Ctrl-dragging an edge midpoint handle (`t`, `b`, `l`, `r`).
 */
export function skewTransformFromEdge(
  startTr: LayerTransform,
  baseW: number,
  baseH: number,
  handle: 't' | 'b' | 'l' | 'r',
  startCursorDoc: Point2D,
  cursorDoc: Point2D
): LayerTransform {
  const rad = -(startTr.rotation || 0) * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dxDoc = cursorDoc.x - startCursorDoc.x;
  const dyDoc = cursorDoc.y - startCursorDoc.y;
  // Rotate delta into layer-aligned (unrotated) axes
  const dx = dxDoc * cos - dyDoc * sin;
  const dy = dxDoc * sin + dyDoc * cos;

  const localPivot: Point2D = {
    x: ((startTr.pivotX ?? 0.5) - 0.5) * baseW,
    y: ((startTr.pivotY ?? 0.5) - 0.5) * baseH,
  };
  const docPivot = applyAffine(buildLayerAffineMatrix(startTr), localPivot);

  const effH = Math.max(20, baseH * Math.abs(startTr.scaleY || 1));
  const effW = Math.max(20, baseW * Math.abs(startTr.scaleX || 1));

  let skewX = startTr.skewX || 0;
  let skewY = startTr.skewY || 0;

  if (handle === 't' || handle === 'b') {
    const dir = handle === 't' ? -1 : 1;
    const baseTan = Math.tan(clampSkewDeg(startTr.skewX || 0) * DEG_TO_RAD);
    const nextTan = baseTan + (dir * dx) / (effH * 0.5);
    skewX = clampSkewDeg(Math.atan(nextTan) * RAD_TO_DEG);
  } else {
    const dir = handle === 'l' ? -1 : 1;
    const baseTan = Math.tan(clampSkewDeg(startTr.skewY || 0) * DEG_TO_RAD);
    const nextTan = baseTan + (dir * dy) / (effW * 0.5);
    skewY = clampSkewDeg(Math.atan(nextTan) * RAD_TO_DEG);
  }

  const next: LayerTransform = {
    ...startTr,
    skewX: +skewX.toFixed(2),
    skewY: +skewY.toFixed(2),
  };
  return keepAnchorFixed(next, localPivot, docPivot);
}

/**
 * Free-distorts a single corner (`tl=0`, `tr=1`, `br=2`, `bl=3`) when Cmd/Ctrl-dragging
 * a corner handle in Free Transform mode.
 */
export function distortTransformCorner(
  startTr: LayerTransform,
  baseW: number,
  baseH: number,
  handle: 'tl' | 'tr' | 'br' | 'bl',
  cursorDoc: Point2D
): LayerTransform {
  const cornerIdx = handle === 'tl' ? 0 : handle === 'tr' ? 1 : handle === 'br' ? 2 : 3;
  const inv = invertAffine(buildLayerAffineMatrix(startTr));
  if (!inv) return startTr;

  const localCursor = applyAffine(inv, cursorDoc);
  const c = CORNER_NORM_COORDS[cornerIdx];
  const offX = (localCursor.x - c.nx * baseW) / Math.max(1, baseW);
  const offY = (localCursor.y - c.ny * baseH) / Math.max(1, baseH);

  const prev =
    startTr.distortOffsets && startTr.distortOffsets.length === 4
      ? startTr.distortOffsets.map((p) => ({ ...p }))
      : [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ];

  prev[cornerIdx] = {
    x: +Math.max(-2.5, Math.min(2.5, offX)).toFixed(4),
    y: +Math.max(-2.5, Math.min(2.5, offY)).toFixed(4),
  };

  return {
    ...startTr,
    distortOffsets: prev,
  };
}

export interface FreeTransformHudValues {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  skewX: number;
  skewY: number;
  pivotX: number;
  pivotY: number;
  flipH: boolean;
  flipV: boolean;
  hasDistort: boolean;
}

export function getFreeTransformHudValues(
  tr: LayerTransform,
  baseW: number,
  baseH: number
): FreeTransformHudValues {
  const pivotDoc = getLayerPivotDocPoint(tr, baseW, baseH);
  return {
    x: Math.round(pivotDoc.x),
    y: Math.round(pivotDoc.y),
    width: Math.max(1, Math.round(baseW * Math.abs(tr.scaleX || 1))),
    height: Math.max(1, Math.round(baseH * Math.abs(tr.scaleY || 1))),
    rotation: +normalizeAngleDeg(tr.rotation || 0).toFixed(1),
    skewX: +clampSkewDeg(tr.skewX || 0).toFixed(1),
    skewY: +clampSkewDeg(tr.skewY || 0).toFixed(1),
    pivotX: tr.pivotX ?? 0.5,
    pivotY: tr.pivotY ?? 0.5,
    flipH: Boolean(tr.flipH),
    flipV: Boolean(tr.flipV),
    hasDistort: hasActiveDistort(tr),
  };
}

/**
 * Applies a direct numeric HUD edit (`x`, `y`, `width`, `height`, `rotation`, `skewX`, `skewY`)
 * while preserving the active pivot anchor!
 */
export function applyNumericHudEdit(
  tr: LayerTransform,
  baseW: number,
  baseH: number,
  patch: Partial<{
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    skewX: number;
    skewY: number;
  }>
): LayerTransform {
  const localPivot: Point2D = {
    x: ((tr.pivotX ?? 0.5) - 0.5) * baseW,
    y: ((tr.pivotY ?? 0.5) - 0.5) * baseH,
  };
  let docPivot = applyAffine(buildLayerAffineMatrix(tr), localPivot);
  if (patch.x !== undefined && Number.isFinite(patch.x)) {
    docPivot = { ...docPivot, x: patch.x };
  }
  if (patch.y !== undefined && Number.isFinite(patch.y)) {
    docPivot = { ...docPivot, y: patch.y };
  }

  const next: LayerTransform = {
    ...tr,
    scaleX:
      patch.width !== undefined && Number.isFinite(patch.width)
        ? clampScale(patch.width / Math.max(1, baseW))
        : tr.scaleX,
    scaleY:
      patch.height !== undefined && Number.isFinite(patch.height)
        ? clampScale(patch.height / Math.max(1, baseH))
        : tr.scaleY,
    rotation:
      patch.rotation !== undefined && Number.isFinite(patch.rotation)
        ? normalizeAngleDeg(patch.rotation)
        : tr.rotation,
    skewX:
      patch.skewX !== undefined && Number.isFinite(patch.skewX)
        ? clampSkewDeg(patch.skewX)
        : tr.skewX,
    skewY:
      patch.skewY !== undefined && Number.isFinite(patch.skewY)
        ? clampSkewDeg(patch.skewY)
        : tr.skewY,
  };
  return keepAnchorFixed(next, localPivot, docPivot);
}

export interface FreeTransformGizmoGeometry {
  corners: [Point2D, Point2D, Point2D, Point2D];
  handles: Record<Exclude<FreeTransformHandleId, 'rot' | 'pivot' | 'body'>, Point2D>;
  rotateHandle: Point2D;
  rotateStemStart: Point2D;
  pivot: Point2D;
  hud: FreeTransformHudValues;
}

/**
 * Computes all document-space coordinates for rendering the Free Transform gizmo.
 */
export function getTransformGizmoGeometry(
  tr: LayerTransform,
  baseW: number,
  baseH: number,
  rotateHandleOffsetDoc = 30
): FreeTransformGizmoGeometry {
  const [tl, trPt, br, bl] = getDistortedDocQuad(tr, baseW, baseH);
  const mid = (p: Point2D, q: Point2D): Point2D => ({ x: (p.x + q.x) * 0.5, y: (p.y + q.y) * 0.5 });

  const t = mid(tl, trPt);
  const r = mid(trPt, br);
  const b = mid(br, bl);
  const l = mid(bl, tl);

  // Outward unit normal from top edge
  const edgeX = trPt.x - tl.x;
  const edgeY = trPt.y - tl.y;
  const edgeLen = Math.hypot(edgeX, edgeY) || 1;
  // Perpendicular pointing "up" in doc coordinates (where Y grows downward)
  let nx = edgeY / edgeLen;
  let ny = -edgeX / edgeLen;
  // Ensure normal points away from bottom midpoint
  const toBottomX = b.x - t.x;
  const toBottomY = b.y - t.y;
  if (nx * toBottomX + ny * toBottomY > 0) {
    nx = -nx;
    ny = -ny;
  }

  const rotateHandle: Point2D = {
    x: t.x + nx * rotateHandleOffsetDoc,
    y: t.y + ny * rotateHandleOffsetDoc,
  };

  return {
    corners: [tl, trPt, br, bl],
    handles: { tl, t, tr: trPt, r, br, b, bl, l },
    rotateHandle,
    rotateStemStart: t,
    pivot: getLayerPivotDocPoint(tr, baseW, baseH),
    hud: getFreeTransformHudValues(tr, baseW, baseH),
  };
}
