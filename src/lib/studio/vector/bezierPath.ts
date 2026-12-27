import type { SelectionMask } from '@/lib/engines/selection';
import type { LayerTransform, VectorPathAnchor, VectorPathData } from '../types';

export interface Vec2 {
  x: number;
  y: number;
}

export type PathBooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

export type BezierHitResult =
  | { type: 'anchor'; index: number; distance: number }
  | { type: 'in-handle'; index: number; distance: number }
  | { type: 'out-handle'; index: number; distance: number }
  | { type: 'segment'; segIndex: number; t: number; point: Vec2; distance: number }
  | null;

export interface PathBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface ArcLengthSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  angle: number;
  dist: number;
}

export interface ArcLengthTable {
  samples: ArcLengthSample[];
  totalLength: number;
}

export function getAnchorIn(a: VectorPathAnchor): Vec2 {
  return { x: a.inX ?? a.x, y: a.inY ?? a.y };
}

export function getAnchorOut(a: VectorPathAnchor): Vec2 {
  return { x: a.outX ?? a.x, y: a.outY ?? a.y };
}

export function hasInHandle(a: VectorPathAnchor, eps = 0.25): boolean {
  return a.inX !== undefined && a.inY !== undefined && Math.hypot(a.inX - a.x, a.inY - a.y) > eps;
}

export function hasOutHandle(a: VectorPathAnchor, eps = 0.25): boolean {
  return a.outX !== undefined && a.outY !== undefined && Math.hypot(a.outX - a.x, a.outY - a.y) > eps;
}

export function evaluateCubicBezier(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const u = 1 - t;
  const uu = u * u;
  const uuu = uu * u;
  const tt = t * t;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

export function evaluateCubicBezierTangent(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const u = 1 - t;
  const dx =
    3 * u * u * (p1.x - p0.x) +
    6 * u * t * (p2.x - p1.x) +
    3 * t * t * (p3.x - p2.x);
  const dy =
    3 * u * u * (p1.y - p0.y) +
    6 * u * t * (p2.y - p1.y) +
    3 * t * t * (p3.y - p2.y);
  const len = Math.hypot(dx, dy);
  if (len < 1e-8) {
    const fx = p3.x - p0.x;
    const fy = p3.y - p0.y;
    const flen = Math.hypot(fx, fy) || 1;
    return { x: fx / flen, y: fy / flen };
  }
  return { x: dx / len, y: dy / len };
}

/**
 * Exact de Casteljau subdivision of cubic Bezier (p0,p1,p2,p3) at parameter t in [0,1].
 */
export function subdivideCubicBezier(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number
): [[Vec2, Vec2, Vec2, Vec2], [Vec2, Vec2, Vec2, Vec2]] {
  const lerp = (a: Vec2, b: Vec2): Vec2 => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  const q0 = lerp(p0, p1);
  const q1 = lerp(p1, p2);
  const q2 = lerp(p2, p3);
  const r0 = lerp(q0, q1);
  const r1 = lerp(q1, q2);
  const s = lerp(r0, r1);
  return [
    [p0, q0, r0, s],
    [s, r1, q2, p3],
  ];
}

export function getSegmentCount(path: VectorPathData): number {
  const n = path.anchors.length;
  if (n < 2) return 0;
  return path.closed ? n : n - 1;
}

export function getSegmentControlPoints(
  path: VectorPathData,
  segIndex: number
): [Vec2, Vec2, Vec2, Vec2] | null {
  const n = path.anchors.length;
  const segCount = getSegmentCount(path);
  if (segIndex < 0 || segIndex >= segCount || n < 2) return null;
  const a0 = path.anchors[segIndex];
  const a1 = path.anchors[(segIndex + 1) % n];
  const p0: Vec2 = { x: a0.x, y: a0.y };
  const p1 = getAnchorOut(a0);
  const p2 = getAnchorIn(a1);
  const p3: Vec2 = { x: a1.x, y: a1.y };
  return [p0, p1, p2, p3];
}

export function clonePathData(path: VectorPathData): VectorPathData {
  return {
    closed: path.closed,
    anchors: path.anchors.map((a) => ({ ...a })),
    svgPath: path.svgPath,
    subPaths: path.subPaths ? path.subPaths.map(clonePathData) : undefined,
  };
}

/**
 * Hit-tests handles first (for active anchor), then anchors, then cubic curve segments.
 */
export function hitTestBezierPath(
  path: VectorPathData,
  pt: Vec2,
  hitRadius = 10,
  selectedAnchorIndex: number | null = null
): BezierHitResult {
  const anchors = path.anchors;
  if (anchors.length === 0) return null;

  // 1. Check handles of selected anchor (or all smooth/broken anchors) first so handles are easy to grab
  const handleIndices =
    selectedAnchorIndex !== null && selectedAnchorIndex >= 0 && selectedAnchorIndex < anchors.length
      ? [selectedAnchorIndex, ...anchors.map((_, i) => i).filter((i) => i !== selectedAnchorIndex)]
      : anchors.map((_, i) => i);

  for (const i of handleIndices) {
    const a = anchors[i];
    if (hasOutHandle(a)) {
      const d = Math.hypot(pt.x - a.outX!, pt.y - a.outY!);
      if (d <= hitRadius) {
        return { type: 'out-handle', index: i, distance: d };
      }
    }
    if (hasInHandle(a)) {
      const d = Math.hypot(pt.x - a.inX!, pt.y - a.inY!);
      if (d <= hitRadius) {
        return { type: 'in-handle', index: i, distance: d };
      }
    }
  }

  // 2. Check anchors
  let bestAnchor: { index: number; distance: number } | null = null;
  for (let i = 0; i < anchors.length; i++) {
    const d = Math.hypot(pt.x - anchors[i].x, pt.y - anchors[i].y);
    if (d <= hitRadius && (!bestAnchor || d < bestAnchor.distance)) {
      bestAnchor = { index: i, distance: d };
    }
  }
  if (bestAnchor) {
    return { type: 'anchor', index: bestAnchor.index, distance: bestAnchor.distance };
  }

  // 3. Check curve segments
  const segCount = getSegmentCount(path);
  let bestSeg: { segIndex: number; t: number; point: Vec2; distance: number } | null = null;
  const steps = 28;
  for (let s = 0; s < segCount; s++) {
    const cps = getSegmentControlPoints(path, s);
    if (!cps) continue;
    const [p0, p1, p2, p3] = cps;
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const ev = evaluateCubicBezier(p0, p1, p2, p3, t);
      const d = Math.hypot(pt.x - ev.x, pt.y - ev.y);
      if (d <= hitRadius && (!bestSeg || d < bestSeg.distance)) {
        bestSeg = { segIndex: s, t, point: ev, distance: d };
      }
    }
  }
  if (bestSeg) {
    return { type: 'segment', ...bestSeg };
  }
  return null;
}

/**
 * Inserts a new anchor on segment `segIndex` at parameter `t` using de Casteljau
 * subdivision, mathematically preserving the exact Bezier curve shape.
 */
export function insertAnchorOnSegment(
  path: VectorPathData,
  segIndex: number,
  t: number
): VectorPathData {
  const cps = getSegmentControlPoints(path, segIndex);
  if (!cps) return clonePathData(path);
  const clampedT = Math.max(0.02, Math.min(0.98, t));
  const [[, l1, l2, mid], [, r1, r2]] = subdivideCubicBezier(cps[0], cps[1], cps[2], cps[3], clampedT);

  const next = clonePathData(path);
  const n = next.anchors.length;
  const nextIdx = (segIndex + 1) % n;

  next.anchors[segIndex] = {
    ...next.anchors[segIndex],
    outX: l1.x,
    outY: l1.y,
  };
  next.anchors[nextIdx] = {
    ...next.anchors[nextIdx],
    inX: r2.x,
    inY: r2.y,
  };

  const inserted: VectorPathAnchor = {
    x: mid.x,
    y: mid.y,
    inX: l2.x,
    inY: l2.y,
    outX: r1.x,
    outY: r1.y,
    handleMode: 'smooth',
  };

  next.anchors.splice(segIndex + 1, 0, inserted);
  next.svgPath = pathToSvgD(next);
  return next;
}

export function deleteAnchor(path: VectorPathData, index: number): VectorPathData {
  if (index < 0 || index >= path.anchors.length) return clonePathData(path);
  if (path.anchors.length <= 2) return clonePathData(path);
  const next = clonePathData(path);
  next.anchors.splice(index, 1);
  if (next.anchors.length < 3) next.closed = false;
  next.svgPath = pathToSvgD(next);
  return next;
}

export function convertAnchorMode(
  path: VectorPathData,
  index: number,
  mode: 'corner' | 'smooth' | 'broken'
): VectorPathData {
  if (index < 0 || index >= path.anchors.length) return clonePathData(path);
  const next = clonePathData(path);
  const anchors = next.anchors;
  const n = anchors.length;
  const cur = { ...anchors[index] };

  if (mode === 'corner') {
    cur.inX = cur.x;
    cur.inY = cur.y;
    cur.outX = cur.x;
    cur.outY = cur.y;
    cur.handleMode = 'corner';
  } else if (mode === 'smooth') {
    const prev = anchors[(index - 1 + n) % n];
    const nxt = anchors[(index + 1) % n];
    let dx = nxt.x - prev.x;
    let dy = nxt.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) {
      dx = 40;
      dy = 0;
    } else {
      const prevDist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const nextDist = Math.hypot(nxt.x - cur.x, nxt.y - cur.y);
      const handleLen = Math.max(16, Math.min(prevDist, nextDist) * 0.32);
      dx = (dx / len) * handleLen;
      dy = (dy / len) * handleLen;
    }
    cur.inX = cur.x - dx;
    cur.inY = cur.y - dy;
    cur.outX = cur.x + dx;
    cur.outY = cur.y + dy;
    cur.handleMode = 'smooth';
  } else {
    cur.handleMode = 'broken';
  }

  anchors[index] = cur;
  next.svgPath = pathToSvgD(next);
  return next;
}

export function moveAnchor(path: VectorPathData, index: number, x: number, y: number): VectorPathData {
  if (index < 0 || index >= path.anchors.length) return clonePathData(path);
  const next = clonePathData(path);
  const a = next.anchors[index];
  const dx = x - a.x;
  const dy = y - a.y;
  next.anchors[index] = {
    ...a,
    x,
    y,
    inX: a.inX !== undefined ? a.inX + dx : undefined,
    inY: a.inY !== undefined ? a.inY + dy : undefined,
    outX: a.outX !== undefined ? a.outX + dx : undefined,
    outY: a.outY !== undefined ? a.outY + dy : undefined,
  };
  next.svgPath = pathToSvgD(next);
  return next;
}

export function moveHandle(
  path: VectorPathData,
  index: number,
  handle: 'in' | 'out',
  x: number,
  y: number,
  breakTangent = false
): VectorPathData {
  if (index < 0 || index >= path.anchors.length) return clonePathData(path);
  const next = clonePathData(path);
  const a = { ...next.anchors[index] };

  if (breakTangent) {
    a.handleMode = 'broken';
  }

  const mirror = !breakTangent && a.handleMode !== 'broken';
  const dx = x - a.x;
  const dy = y - a.y;

  if (handle === 'out') {
    a.outX = x;
    a.outY = y;
    if (mirror) {
      a.inX = a.x - dx;
      a.inY = a.y - dy;
      a.handleMode = 'smooth';
    }
  } else {
    a.inX = x;
    a.inY = y;
    if (mirror) {
      a.outX = a.x - dx;
      a.outY = a.y - dy;
      a.handleMode = 'smooth';
    }
  }

  next.anchors[index] = a;
  next.svgPath = pathToSvgD(next);
  return next;
}

export function translatePath(path: VectorPathData, dx: number, dy: number): VectorPathData {
  const translated: VectorPathData = {
    closed: path.closed,
    anchors: path.anchors.map((a) => ({
      ...a,
      x: a.x + dx,
      y: a.y + dy,
      inX: a.inX !== undefined ? a.inX + dx : undefined,
      inY: a.inY !== undefined ? a.inY + dy : undefined,
      outX: a.outX !== undefined ? a.outX + dx : undefined,
      outY: a.outY !== undefined ? a.outY + dy : undefined,
    })),
    subPaths: path.subPaths?.map((sp) => translatePath(sp, dx, dy)),
  };
  translated.svgPath = pathToSvgD(translated);
  return translated;
}

export function transformPathByLayer(
  path: VectorPathData,
  tr: Pick<LayerTransform, 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'flipH' | 'flipV'>
): VectorPathData {
  const rad = ((tr.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = (tr.flipH ? -1 : 1) * (tr.scaleX || 1);
  const sy = (tr.flipV ? -1 : 1) * (tr.scaleY || 1);

  const mapPt = (px: number, py: number): Vec2 => {
    const lx = px * sx;
    const ly = py * sy;
    return {
      x: tr.x + (lx * cos - ly * sin),
      y: tr.y + (lx * sin + ly * cos),
    };
  };

  const out: VectorPathData = {
    closed: path.closed,
    anchors: path.anchors.map((a) => {
      const p = mapPt(a.x, a.y);
      const pin = a.inX !== undefined && a.inY !== undefined ? mapPt(a.inX, a.inY) : undefined;
      const pout = a.outX !== undefined && a.outY !== undefined ? mapPt(a.outX, a.outY) : undefined;
      return {
        x: p.x,
        y: p.y,
        inX: pin?.x,
        inY: pin?.y,
        outX: pout?.x,
        outY: pout?.y,
        handleMode: a.handleMode,
      };
    }),
    subPaths: path.subPaths?.map((sp) => transformPathByLayer(sp, tr)),
  };
  out.svgPath = pathToSvgD(out);
  return out;
}

export function inverseTransformPointForLayer(
  docPt: Vec2,
  tr: Pick<LayerTransform, 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'flipH' | 'flipV'>
): Vec2 {
  const dx = docPt.x - tr.x;
  const dy = docPt.y - tr.y;
  const rad = -((tr.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  const sx = (tr.flipH ? -1 : 1) * (tr.scaleX || 1);
  const sy = (tr.flipV ? -1 : 1) * (tr.scaleY || 1);
  return {
    x: Math.abs(sx) > 1e-6 ? rx / sx : rx,
    y: Math.abs(sy) > 1e-6 ? ry / sy : ry,
  };
}

function flattenSinglePath(path: VectorPathData, stepsPerSeg = 20): Vec2[] {
  const pts: Vec2[] = [];
  const segCount = getSegmentCount(path);
  if (path.anchors.length === 0) return pts;
  if (segCount === 0) {
    return [{ x: path.anchors[0].x, y: path.anchors[0].y }];
  }
  for (let s = 0; s < segCount; s++) {
    const cps = getSegmentControlPoints(path, s);
    if (!cps) continue;
    const [p0, p1, p2, p3] = cps;
    const isStraight =
      Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.05 &&
      Math.hypot(p2.x - p3.x, p2.y - p3.y) < 0.05;
    const segSteps = isStraight ? 1 : Math.max(4, stepsPerSeg);
    if (s === 0) pts.push({ x: p0.x, y: p0.y });
    for (let k = 1; k <= segSteps; k++) {
      const t = k / segSteps;
      pts.push(evaluateCubicBezier(p0, p1, p2, p3, t));
    }
  }
  if (path.closed && pts.length > 1) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-3) {
      pts.pop();
    }
  }
  return pts;
}

/**
 * Flattens a Bezier path (and all subPaths) into polylines.
 */
export function flattenBezierPath(path: VectorPathData, stepsPerSeg = 20): Vec2[][] {
  const out: Vec2[][] = [];
  const primary = flattenSinglePath(path, stepsPerSeg);
  if (primary.length > 0) out.push(primary);
  if (path.subPaths) {
    for (const sp of path.subPaths) {
      out.push(...flattenBezierPath(sp, stepsPerSeg));
    }
  }
  return out;
}

export function computePathBounds(path: VectorPathData): PathBounds {
  const contours = flattenBezierPath(path, 16);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of contours) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function centerPathAtOrigin(path: VectorPathData): {
  path: VectorPathData;
  cx: number;
  cy: number;
  width: number;
  height: number;
} {
  const b = computePathBounds(path);
  return {
    path: translatePath(path, -b.cx, -b.cy),
    cx: b.cx,
    cy: b.cy,
    width: Math.max(12, b.width),
    height: Math.max(12, b.height),
  };
}

/**
 * Builds an arc-length lookup table along a cubic Bezier path for uniform
 * sampling (used by Text-on-Path).
 */
export function buildArcLengthTable(path: VectorPathData, samplesPerSeg = 36): ArcLengthTable {
  const samples: ArcLengthSample[] = [];
  const segCount = getSegmentCount(path);
  if (segCount === 0) {
    return { samples: [], totalLength: 0 };
  }
  let accum = 0;
  let prev: Vec2 | null = null;
  for (let s = 0; s < segCount; s++) {
    const cps = getSegmentControlPoints(path, s);
    if (!cps) continue;
    const [p0, p1, p2, p3] = cps;
    const startK = s === 0 ? 0 : 1;
    for (let k = startK; k <= samplesPerSeg; k++) {
      const t = k / samplesPerSeg;
      const pt = evaluateCubicBezier(p0, p1, p2, p3, t);
      const tan = evaluateCubicBezierTangent(p0, p1, p2, p3, t);
      if (prev) {
        accum += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      }
      samples.push({
        x: pt.x,
        y: pt.y,
        tx: tan.x,
        ty: tan.y,
        angle: Math.atan2(tan.y, tan.x),
        dist: accum,
      });
      prev = pt;
    }
  }
  return { samples, totalLength: accum };
}

export function sampleArcLengthTable(table: ArcLengthTable, targetDist: number): ArcLengthSample | null {
  const { samples, totalLength } = table;
  if (samples.length === 0) return null;
  if (targetDist <= 0) return samples[0];
  if (targetDist >= totalLength) return samples[samples.length - 1];

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].dist <= targetDist) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1e-6, b.dist - a.dist);
  const f = (targetDist - a.dist) / span;
  const tx = a.tx + (b.tx - a.tx) * f;
  const ty = a.ty + (b.ty - a.ty) * f;
  const tlen = Math.hypot(tx, ty) || 1;
  const ntx = tx / tlen;
  const nty = ty / tlen;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    tx: ntx,
    ty: nty,
    angle: Math.atan2(nty, ntx),
    dist: targetDist,
  };
}

/**
 * Serializes a VectorPathData (including subPaths) to compact SVG path `d` string.
 */
export function pathToSvgD(path: VectorPathData): string {
  const r = (n: number) => Math.round(n * 100) / 100;
  const serializeOne = (p: VectorPathData): string => {
    if (p.anchors.length === 0) return '';
    const a0 = p.anchors[0];
    const parts: string[] = [`M ${r(a0.x)} ${r(a0.y)}`];
    const segCount = getSegmentCount(p);
    for (let s = 0; s < segCount; s++) {
      const cps = getSegmentControlPoints(p, s);
      if (!cps) continue;
      const [p0, p1, p2, p3] = cps;
      const straight =
        Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.05 &&
        Math.hypot(p2.x - p3.x, p2.y - p3.y) < 0.05;
      if (straight) {
        parts.push(`L ${r(p3.x)} ${r(p3.y)}`);
      } else {
        parts.push(`C ${r(p1.x)} ${r(p1.y)} ${r(p2.x)} ${r(p2.y)} ${r(p3.x)} ${r(p3.y)}`);
      }
    }
    if (p.closed) parts.push('Z');
    return parts.join(' ');
  };

  const segments: string[] = [];
  const main = serializeOne(path);
  if (main) segments.push(main);
  if (path.subPaths) {
    for (const sp of path.subPaths) {
      const s = pathToSvgD(sp);
      if (s) segments.push(s);
    }
  }
  return segments.join(' ');
}

/**
 * Converts an SVG elliptical arc command into cubic Bezier segments.
 */
function arcToCubicBeziers(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  angleDeg: number,
  largeArc: number,
  sweep: number,
  x2: number,
  y2: number
): Array<[Vec2, Vec2, Vec2]> {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6)) {
    return [[{ x: x1, y: y1 }, { x: x2, y: y2 }, { x: x2, y: y2 }]];
  }
  const phi = (angleDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const sq = Math.sqrt(lambda);
    rx *= sq;
    ry *= sq;
  }

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;
  const num = Math.max(0, rxSq * rySq - rxSq * y1pSq - rySq * x1pSq);
  const den = Math.max(1e-9, rxSq * y1pSq + rySq * x1pSq);
  const sign = largeArc === sweep ? -1 : 1;
  const coef = sign * Math.sqrt(num / den);
  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    const ang = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  else if (sweep && dTheta < 0) dTheta += Math.PI * 2;

  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segs;
  const alpha = (4 / 3) * Math.tan(delta / 4);

  const mapPt = (px: number, py: number): Vec2 => ({
    x: cosPhi * px * rx - sinPhi * py * ry + cx,
    y: sinPhi * px * rx + cosPhi * py * ry + cy,
  });

  const out: Array<[Vec2, Vec2, Vec2]> = [];
  for (let i = 0; i < segs; i++) {
    const t1 = theta1 + i * delta;
    const t2 = t1 + delta;
    const c1x = Math.cos(t1);
    const s1y = Math.sin(t1);
    const c2x = Math.cos(t2);
    const s2y = Math.sin(t2);
    const cp1 = mapPt(c1x - alpha * s1y, s1y + alpha * c1x);
    const cp2 = mapPt(c2x + alpha * s2y, s2y - alpha * c2x);
    const end = mapPt(c2x, s2y);
    out.push([cp1, cp2, end]);
  }
  return out;
}

/**
 * Parses an SVG path `d` attribute string (M/L/H/V/C/S/Q/T/A/Z, absolute & relative,
 * multi-subpath) into an editable `VectorPathData`.
 */
export function parseSvgPathD(d: string): VectorPathData {
  const tokenRe = /([a-zA-Z])|([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/g;
  const tokens: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(d)) !== null) {
    tokens.push(match[0]);
  }

  const subPaths: VectorPathData[] = [];
  let curAnchors: VectorPathAnchor[] = [];
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let lastCmd = '';
  let lastCp2: Vec2 | null = null;
  let lastQuadCp: Vec2 | null = null;

  const finishSubPath = (closed: boolean) => {
    if (curAnchors.length === 0) return;
    // Merge closing duplicate anchor if it lands right on the first anchor
    if (closed && curAnchors.length > 1) {
      const first = curAnchors[0];
      const last = curAnchors[curAnchors.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < 0.05) {
        if (last.inX !== undefined && last.inY !== undefined) {
          first.inX = last.inX;
          first.inY = last.inY;
        }
        curAnchors.pop();
      }
    }
    subPaths.push({ closed, anchors: curAnchors });
    curAnchors = [];
  };

  const pushCubic = (cp1: Vec2, cp2: Vec2, end: Vec2) => {
    if (curAnchors.length === 0) {
      curAnchors.push({ x: curX, y: curY, handleMode: 'corner' });
    }
    const prev = curAnchors[curAnchors.length - 1];
    prev.outX = cp1.x;
    prev.outY = cp1.y;
    if (hasOutHandle(prev)) prev.handleMode = hasInHandle(prev) ? 'broken' : 'smooth';
    curAnchors.push({
      x: end.x,
      y: end.y,
      inX: cp2.x,
      inY: cp2.y,
      handleMode: Math.hypot(cp2.x - end.x, cp2.y - end.y) > 0.25 ? 'smooth' : 'corner',
    });
    curX = end.x;
    curY = end.y;
    lastCp2 = cp2;
    lastQuadCp = null;
  };

  const pushLine = (x: number, y: number) => {
    if (curAnchors.length === 0) {
      curAnchors.push({ x: curX, y: curY, handleMode: 'corner' });
    }
    curAnchors.push({ x, y, handleMode: 'corner' });
    curX = x;
    curY = y;
    lastCp2 = null;
    lastQuadCp = null;
  };

  let i = 0;
  let cmd = '';
  const isCmd = (tok: string) => /^[a-zA-Z]$/.test(tok);
  const nextNum = (): number => {
    if (i >= tokens.length || isCmd(tokens[i])) return 0;
    return parseFloat(tokens[i++]);
  };
  const hasMoreNums = () => i < tokens.length && !isCmd(tokens[i]);

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
    } else if (!cmd) {
      i++;
      continue;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      finishSubPath(false);
      const x = nextNum() + (rel ? curX : 0);
      const y = nextNum() + (rel ? curY : 0);
      curX = x;
      curY = y;
      startX = x;
      startY = y;
      curAnchors = [{ x, y, handleMode: 'corner' }];
      lastCp2 = null;
      lastQuadCp = null;
      lastCmd = cmd;
      // Subsequent coordinate pairs after M/m are treated as implicit L/l
      cmd = rel ? 'l' : 'L';
    } else if (upper === 'L') {
      do {
        const x = nextNum() + (rel ? curX : 0);
        const y = nextNum() + (rel ? curY : 0);
        pushLine(x, y);
      } while (hasMoreNums());
      lastCmd = cmd;
    } else if (upper === 'H') {
      do {
        const x = nextNum() + (rel ? curX : 0);
        pushLine(x, curY);
      } while (hasMoreNums());
      lastCmd = cmd;
    } else if (upper === 'V') {
      do {
        const y = nextNum() + (rel ? curY : 0);
        pushLine(curX, y);
      } while (hasMoreNums());
      lastCmd = cmd;
    } else if (upper === 'C') {
      do {
        const x1 = nextNum() + (rel ? curX : 0);
        const y1 = nextNum() + (rel ? curY : 0);
        const x2 = nextNum() + (rel ? curX : 0);
        const y2 = nextNum() + (rel ? curY : 0);
        const x = nextNum() + (rel ? curX : 0);
        const y = nextNum() + (rel ? curY : 0);
        pushCubic({ x: x1, y: y1 }, { x: x2, y: y2 }, { x, y });
      } while (hasMoreNums());
      lastCmd = cmd;
    } else if (upper === 'S') {
      do {
        const prevUpper = lastCmd.toUpperCase();
        const prevCp2 = lastCp2 as Vec2 | null;
        const cp1 =
          (prevUpper === 'C' || prevUpper === 'S') && prevCp2
            ? { x: 2 * curX - prevCp2.x, y: 2 * curY - prevCp2.y }
            : { x: curX, y: curY };
        const x2 = nextNum() + (rel ? curX : 0);
        const y2 = nextNum() + (rel ? curY : 0);
        const x = nextNum() + (rel ? curX : 0);
        const y = nextNum() + (rel ? curY : 0);
        pushCubic(cp1, { x: x2, y: y2 }, { x, y });
        lastCmd = cmd;
      } while (hasMoreNums());
    } else if (upper === 'Q') {
      do {
        const qx = nextNum() + (rel ? curX : 0);
        const qy = nextNum() + (rel ? curY : 0);
        const x = nextNum() + (rel ? curX : 0);
        const y = nextNum() + (rel ? curY : 0);
        const cp1 = { x: curX + (2 / 3) * (qx - curX), y: curY + (2 / 3) * (qy - curY) };
        const cp2 = { x: x + (2 / 3) * (qx - x), y: y + (2 / 3) * (qy - y) };
        pushCubic(cp1, cp2, { x, y });
        lastQuadCp = { x: qx, y: qy };
        lastCmd = cmd;
      } while (hasMoreNums());
    } else if (upper === 'T') {
      do {
        const prevUpper = lastCmd.toUpperCase();
        const prevQuad = lastQuadCp as Vec2 | null;
        const q =
          (prevUpper === 'Q' || prevUpper === 'T') && prevQuad
            ? { x: 2 * curX - prevQuad.x, y: 2 * curY - prevQuad.y }
            : { x: curX, y: curY };
        const x = nextNum() + (rel ? curX : 0);
        const y = nextNum() + (rel ? curY : 0);
        const cp1 = { x: curX + (2 / 3) * (q.x - curX), y: curY + (2 / 3) * (q.y - curY) };
        const cp2 = { x: x + (2 / 3) * (q.x - x), y: y + (2 / 3) * (q.y - y) };
        pushCubic(cp1, cp2, { x, y });
        lastQuadCp = q;
        lastCmd = cmd;
      } while (hasMoreNums());
    } else if (upper === 'A') {
      do {
        const rx = nextNum();
        const ry = nextNum();
        const rot = nextNum();
        const largeArc = nextNum();
        const sweep = nextNum();
        const x = nextNum() + (rel ? curX : 0);
        const y = nextNum() + (rel ? curY : 0);
        const cubics = arcToCubicBeziers(curX, curY, rx, ry, rot, largeArc, sweep, x, y);
        for (const [c1, c2, end] of cubics) {
          pushCubic(c1, c2, end);
        }
      } while (hasMoreNums());
      lastCmd = cmd;
    } else if (upper === 'Z') {
      finishSubPath(true);
      curX = startX;
      curY = startY;
      lastCp2 = null;
      lastQuadCp = null;
      lastCmd = cmd;
    } else {
      break;
    }
  }
  finishSubPath(false);

  if (subPaths.length === 0) {
    return { closed: false, anchors: [], svgPath: '' };
  }
  const [first, ...rest] = subPaths;
  const result: VectorPathData = {
    closed: first.closed,
    anchors: first.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
  result.svgPath = pathToSvgD(result);
  return result;
}

/**
 * Traces a VectorPathData (and all subPaths) onto a CanvasRenderingContext2D.
 */
export function traceBezierPathToCanvas2D(ctx: CanvasRenderingContext2D, path: VectorPathData): void {
  const traceOne = (p: VectorPathData) => {
    if (p.anchors.length === 0) return;
    ctx.moveTo(p.anchors[0].x, p.anchors[0].y);
    const segCount = getSegmentCount(p);
    for (let s = 0; s < segCount; s++) {
      const cps = getSegmentControlPoints(p, s);
      if (!cps) continue;
      const [p0, p1, p2, p3] = cps;
      const straight =
        Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.05 &&
        Math.hypot(p2.x - p3.x, p2.y - p3.y) < 0.05;
      if (straight) {
        ctx.lineTo(p3.x, p3.y);
      } else {
        ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
      }
    }
    if (p.closed) ctx.closePath();
  };

  ctx.beginPath();
  traceOne(path);
  if (path.subPaths) {
    for (const sp of path.subPaths) {
      traceOne(sp);
    }
  }
}

// --- 2D Geometry & Analytical Boolean Operations (Union, Subtract, Intersect, Exclude) ---

export function computePolygonSignedArea(poly: Vec2[]): number {
  let area = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

export function pointInPolygonEvenOdd(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPolygons(pt: Vec2, polys: Vec2[][]): boolean {
  let inside = false;
  for (const poly of polys) {
    if (poly.length >= 3 && pointInPolygonEvenOdd(pt, poly)) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointInPath(path: VectorPathData, x: number, y: number): boolean {
  const polys = flattenBezierPath(path, 20);
  return pointInPolygons({ x, y }, polys);
}

interface DirectedEdge {
  a: Vec2;
  b: Vec2;
}

function segmentIntersectionParams(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2
): { t: number; u: number; pt: Vec2 } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-10) return null;
  const sdx = b1.x - a1.x;
  const sdy = b1.y - a1.y;
  const t = (sdx * dby - sdy * dbx) / denom;
  const u = (sdx * day - sdy * dax) / denom;
  const eps = 1e-7;
  if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
    const ct = Math.max(0, Math.min(1, t));
    return {
      t: ct,
      u: Math.max(0, Math.min(1, u)),
      pt: { x: a1.x + dax * ct, y: a1.y + day * ct },
    };
  }
  return null;
}

function normalizePolygonsOrientation(polys: Vec2[][]): Vec2[][] {
  // Orient outer loops CCW (positive area) and hole loops CW (negative area) based on nesting depth
  const clean = polys
    .map((poly) => {
      const dedup: Vec2[] = [];
      for (const p of poly) {
        const prev = dedup[dedup.length - 1];
        if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) {
          dedup.push({ x: p.x, y: p.y });
        }
      }
      if (dedup.length > 1) {
        const first = dedup[0];
        const last = dedup[dedup.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) dedup.pop();
      }
      return dedup;
    })
    .filter((p) => p.length >= 3 && Math.abs(computePolygonSignedArea(p)) > 1e-3);

  return clean.map((poly, idx) => {
    let depth = 0;
    const probe = poly[0];
    for (let j = 0; j < clean.length; j++) {
      if (j === idx) continue;
      if (pointInPolygonEvenOdd(probe, clean[j])) depth++;
    }
    const wantPositive = depth % 2 === 0;
    const area = computePolygonSignedArea(poly);
    if ((wantPositive && area < 0) || (!wantPositive && area > 0)) {
      return [...poly].reverse();
    }
    return poly;
  });
}

function buildSplitEdges(subjectPolys: Vec2[][], clipPolys: Vec2[][]): DirectedEdge[] {
  const clipEdges: DirectedEdge[] = [];
  for (const cp of clipPolys) {
    for (let i = 0; i < cp.length; i++) {
      clipEdges.push({ a: cp[i], b: cp[(i + 1) % cp.length] });
    }
  }

  const out: DirectedEdge[] = [];
  for (const sp of subjectPolys) {
    for (let i = 0; i < sp.length; i++) {
      const a = sp[i];
      const b = sp[(i + 1) % sp.length];
      const ts: number[] = [0, 1];
      for (const ce of clipEdges) {
        const hit = segmentIntersectionParams(a, b, ce.a, ce.b);
        if (hit && hit.t > 1e-6 && hit.t < 1 - 1e-6) {
          ts.push(hit.t);
        }
      }
      ts.sort((x, y) => x - y);
      const uniqueTs: number[] = [ts[0]];
      for (let k = 1; k < ts.length; k++) {
        if (ts[k] - uniqueTs[uniqueTs.length - 1] > 1e-6) {
          uniqueTs.push(ts[k]);
        }
      }
      for (let k = 0; k < uniqueTs.length - 1; k++) {
        const t0 = uniqueTs[k];
        const t1 = uniqueTs[k + 1];
        const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
        const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1e-5) {
          out.push({ a: p0, b: p1 });
        }
      }
    }
  }
  return out;
}

function stitchDirectedEdges(edges: DirectedEdge[]): Vec2[][] {
  if (edges.length === 0) return [];
  const QUANT = 500; // 0.002px snap tolerance
  const keyOf = (p: Vec2) => `${Math.round(p.x * QUANT)},${Math.round(p.y * QUANT)}`;

  const used = new Uint8Array(edges.length);
  const byStart = new Map<string, number[]>();
  for (let i = 0; i < edges.length; i++) {
    const k = keyOf(edges[i].a);
    let list = byStart.get(k);
    if (!list) {
      list = [];
      byStart.set(k, list);
    }
    list.push(i);
  }

  const loops: Vec2[][] = [];
  for (let startIdx = 0; startIdx < edges.length; startIdx++) {
    if (used[startIdx]) continue;
    const loop: Vec2[] = [];
    let curIdx = startIdx;
    const startPt = edges[startIdx].a;
    let guard = 0;

    while (curIdx >= 0 && !used[curIdx] && guard < edges.length + 2) {
      guard++;
      used[curIdx] = 1;
      const e = edges[curIdx];
      loop.push(e.a);

      // Check if closed
      if (loop.length >= 3 && Math.hypot(e.b.x - startPt.x, e.b.y - startPt.y) < 0.05) {
        break;
      }

      // Find next unused outgoing edge from e.b
      const candidates: number[] = [];
      const qx = Math.round(e.b.x * QUANT);
      const qy = Math.round(e.b.y * QUANT);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = byStart.get(`${qx + ox},${qy + oy}`);
          if (!bucket) continue;
          for (const idx of bucket) {
            if (!used[idx] && Math.hypot(edges[idx].a.x - e.b.x, edges[idx].a.y - e.b.y) < 0.05) {
              candidates.push(idx);
            }
          }
        }
      }

      if (candidates.length === 0) {
        // Fallback nearest unused start within 0.5px
        let bestIdx = -1;
        let bestDist = 0.5;
        for (let j = 0; j < edges.length; j++) {
          if (used[j]) continue;
          const d = Math.hypot(edges[j].a.x - e.b.x, edges[j].a.y - e.b.y);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = j;
          }
        }
        curIdx = bestIdx;
      } else if (candidates.length === 1) {
        curIdx = candidates[0];
      } else {
        // Pick sharpest right-most turn to stay on clean boundary cycles
        const inAngle = Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
        let bestIdx = candidates[0];
        let bestTurn = Infinity;
        for (const c of candidates) {
          const outAngle = Math.atan2(edges[c].b.y - edges[c].a.y, edges[c].b.x - edges[c].a.x);
          let turn = outAngle - inAngle;
          while (turn <= -Math.PI) turn += Math.PI * 2;
          while (turn > Math.PI) turn -= Math.PI * 2;
          if (turn < bestTurn) {
            bestTurn = turn;
            bestIdx = c;
          }
        }
        curIdx = bestIdx;
      }
    }

    if (loop.length >= 3 && Math.abs(computePolygonSignedArea(loop)) > 0.5) {
      loops.push(loop);
    }
  }
  return loops;
}

function simplifyClosedPolygon(poly: Vec2[], eps = 0.2): Vec2[] {
  if (poly.length <= 4) return poly;
  const out: Vec2[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const dist = Math.abs((cur.x - prev.x) * dy - (cur.y - prev.y) * dx) / len;
    if (dist > eps) {
      out.push(cur);
    }
  }
  return out.length >= 3 ? out : poly;
}

/**
 * Analytical 2D Path Boolean operations (Union, Subtract, Intersect, Exclude)
 * supporting arbitrary concave/convex closed cubic Bezier paths and multi-contour results.
 */
export function booleanOpPaths(
  pathA: VectorPathData,
  pathB: VectorPathData,
  op: PathBooleanOp
): VectorPathData {
  const polysA = normalizePolygonsOrientation(flattenBezierPath(pathA, 24));
  // Apply microscopic deterministic perturbation (1.7e-4 px) to B to break exact collinearity cleanly
  const rawPolysB = flattenBezierPath(pathB, 24).map((poly) =>
    poly.map((p, idx) => ({
      x: p.x + 1.7e-4 * Math.cos(idx * 1.13 + 0.3),
      y: p.y + 1.7e-4 * Math.sin(idx * 1.13 + 0.3),
    }))
  );
  const polysB = normalizePolygonsOrientation(rawPolysB);

  if (polysA.length === 0 && polysB.length === 0) {
    return { closed: true, anchors: [], svgPath: '' };
  }

  const edgesA = buildSplitEdges(polysA, polysB);
  const edgesB = buildSplitEdges(polysB, polysA);

  const kept: DirectedEdge[] = [];
  const midpoint = (e: DirectedEdge): Vec2 => ({
    x: (e.a.x + e.b.x) * 0.5,
    y: (e.a.y + e.b.y) * 0.5,
  });

  if (op === 'exclude') {
    // Mathematically A XOR B = (A - B) ∪ (B - A). Stitching each difference separately
    // prevents degree-4 intersection vertices from cross-linking loops!
    const diffAB: DirectedEdge[] = [];
    const diffBA: DirectedEdge[] = [];
    for (const e of edgesA) {
      const insideB = pointInPolygons(midpoint(e), polysB);
      if (!insideB) diffAB.push(e);
      else diffBA.push({ a: e.b, b: e.a });
    }
    for (const e of edgesB) {
      const insideA = pointInPolygons(midpoint(e), polysA);
      if (!insideA) diffBA.push(e);
      else diffAB.push({ a: e.b, b: e.a });
    }
    const loopsAB = stitchDirectedEdges(diffAB).map((l) => simplifyClosedPolygon(l, 0.25));
    const loopsBA = stitchDirectedEdges(diffBA).map((l) => simplifyClosedPolygon(l, 0.25));
    const allLoops = [...loopsAB, ...loopsBA];
    if (allLoops.length === 0) {
      return { closed: true, anchors: [], svgPath: '' };
    }
    const toPath = (loop: Vec2[]): VectorPathData => ({
      closed: true,
      anchors: loop.map((p) => ({ x: p.x, y: p.y, handleMode: 'corner' as const })),
    });
    const [first, ...rest] = allLoops.map(toPath);
    const xorResult: VectorPathData = {
      closed: true,
      anchors: first.anchors,
      subPaths: rest.length > 0 ? rest : undefined,
    };
    xorResult.svgPath = pathToSvgD(xorResult);
    return xorResult;
  }

  for (const e of edgesA) {
    const insideB = pointInPolygons(midpoint(e), polysB);
    if (op === 'union' && !insideB) kept.push(e);
    else if (op === 'intersect' && insideB) kept.push(e);
    else if (op === 'subtract' && !insideB) kept.push(e);
  }

  for (const e of edgesB) {
    const insideA = pointInPolygons(midpoint(e), polysA);
    if (op === 'union' && !insideA) kept.push(e);
    else if (op === 'intersect' && insideA) kept.push(e);
    else if (op === 'subtract' && insideA) kept.push({ a: e.b, b: e.a });
  }

  const stitched = stitchDirectedEdges(kept).map((loop) => simplifyClosedPolygon(loop, 0.25));
  if (stitched.length === 0) {
    return { closed: true, anchors: [], svgPath: '' };
  }

  const toPath = (loop: Vec2[]): VectorPathData => ({
    closed: true,
    anchors: loop.map((p) => ({ x: p.x, y: p.y, handleMode: 'corner' as const })),
  });

  const [first, ...rest] = stitched.map(toPath);
  const result: VectorPathData = {
    closed: true,
    anchors: first.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
  result.svgPath = pathToSvgD(result);
  return result;
}

/**
 * Rasterizes a cubic Bezier path (with optional layer transform) into an
 * anti-aliased `SelectionMask` (pure TypeScript — works in both Node/Vitest and browser).
 */
export function rasterizeBezierPathToSelection(
  path: VectorPathData,
  width: number,
  height: number,
  transform?: Pick<LayerTransform, 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'flipH' | 'flipV'>
): SelectionMask {
  const effectivePath = transform ? transformPathByLayer(path, transform) : path;
  const polys = flattenBezierPath(effectivePath, 24).filter((p) => p.length >= 3);
  const data = new Uint8Array(width * height);
  if (polys.length === 0) {
    return { width, height, data };
  }

  // Compute clamped vertical bounds
  let minY = height;
  let maxY = 0;
  for (const poly of polys) {
    for (const p of poly) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(height - 1, Math.ceil(maxY));

  // 2x2 subpixel scanline anti-aliasing
  const subOffsets = [0.25, 0.75];
  const xHits: number[] = [];

  for (let y = yStart; y <= yEnd; y++) {
    const rowOff = y * width;
    for (const sy of subOffsets) {
      const scanY = y + sy;
      xHits.length = 0;
      for (const poly of polys) {
        const n = poly.length;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const yi = poly[i].y;
          const yj = poly[j].y;
          if ((yi <= scanY && yj > scanY) || (yj <= scanY && yi > scanY)) {
            const x = poly[i].x + ((scanY - yi) / (yj - yi)) * (poly[j].x - poly[i].x);
            xHits.push(x);
          }
        }
      }
      if (xHits.length < 2) continue;
      xHits.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xHits.length; k += 2) {
        const x0 = Math.max(0, Math.floor(xHits[k]));
        const x1 = Math.min(width - 1, Math.ceil(xHits[k + 1]));
        for (let x = x0; x <= x1; x++) {
          let hits = 0;
          if (x + 0.25 >= xHits[k] && x + 0.25 <= xHits[k + 1]) hits++;
          if (x + 0.75 >= xHits[k] && x + 0.75 <= xHits[k + 1]) hits++;
          const add = hits * 64;
          const cur = data[rowOff + x];
          data[rowOff + x] = cur + add > 255 ? 255 : cur + add;
        }
      }
    }
  }

  return { width, height, data };
}
