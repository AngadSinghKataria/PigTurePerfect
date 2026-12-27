import { applyHomography, solveHomography, type Point2D } from '@/lib/engines/homography';
import type { RawBitmap } from '@/lib/engines/resample';
import type { LayerTransform, MeshKnotTangents, WarpPresetId } from '../types';

export interface WarpBoundsNorm {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const DEFAULT_WARP_BOUNDS: WarpBoundsNorm = {
  x0: 0.08,
  y0: 0.08,
  x1: 0.92,
  y1: 0.92,
};

export interface WarpPresetMeta {
  id: Exclude<WarpPresetId, 'custom'>;
  label: string;
  hint: string;
}

export const WARP_PRESETS: ReadonlyArray<WarpPresetMeta> = [
  { id: 'arc', label: 'Arc', hint: 'Rainbow arch curve' },
  { id: 'flag', label: 'Flag', hint: 'Waving S-curve banner' },
  { id: 'cylinder', label: 'Cylinder', hint: '3D bottle / label wrap' },
  { id: 'bulge', label: 'Bulge', hint: 'Puffy pillow pop' },
  { id: 'wave', label: 'Wave', hint: 'Playful double ripple' },
  { id: 'fish', label: 'Fish', hint: 'Pinched tail & puffy nose' },
  { id: 'shell', label: 'Shell', hint: 'Scallop fan flare' },
];

export interface WarpMeshGeometry {
  /** Normalized document coordinates [x0, y0, x1, y1, ...] in 0..1 */
  positions: Float32Array;
  /** Source texture UVs [u0, v0, u1, v1, ...] in 0..1 (top-down v=0 top, v=1 bottom) */
  uvs: Float32Array;
  /** Triangle index buffer (3 indices per triangle) */
  indices: Uint16Array;
  gridCols: number;
  gridRows: number;
  vertexCount: number;
  triangleCount: number;
}

export function getMeshGridDims(mode: LayerTransform['warpMode']): { rows: number; cols: number } {
  if (mode === 'mesh-4x4') return { rows: 4, cols: 4 };
  if (mode === 'mesh-3x3') return { rows: 3, cols: 3 };
  return { rows: 2, cols: 2 };
}

export function createIdentityPerspectivePoints(
  bounds: WarpBoundsNorm = DEFAULT_WARP_BOUNDS
): [Point2D, Point2D, Point2D, Point2D] {
  return [
    { x: bounds.x0, y: bounds.y0 },
    { x: bounds.x1, y: bounds.y0 },
    { x: bounds.x1, y: bounds.y1 },
    { x: bounds.x0, y: bounds.y1 },
  ];
}

export function createIdentityMeshGrid(
  mode: 'mesh-3x3' | 'mesh-4x4',
  bounds: WarpBoundsNorm = DEFAULT_WARP_BOUNDS
): { points: Point2D[]; tangents: MeshKnotTangents[] } {
  const { rows, cols } = getMeshGridDims(mode);
  const points: Point2D[] = [];
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      points.push({
        x: +(bounds.x0 + u * (bounds.x1 - bounds.x0)).toFixed(5),
        y: +(bounds.y0 + v * (bounds.y1 - bounds.y0)).toFixed(5),
      });
    }
  }
  return { points, tangents: computeAutoMeshTangents(points, rows, cols) };
}

/**
 * Computes smooth Catmull-Rom / cubic Bezier tangent handles for every knot
 * in a `rows × cols` mesh grid. All tangent vectors are stored as relative
 * offsets from their owning knot.
 */
export function computeAutoMeshTangents(
  points: ReadonlyArray<Point2D>,
  rows: number,
  cols: number
): MeshKnotTangents[] {
  const out: MeshKnotTangents[] = [];
  const at = (r: number, c: number) => points[r * cols + c];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = at(r, c);
      let inU = { x: 0, y: 0 };
      let outU = { x: 0, y: 0 };
      let inV = { x: 0, y: 0 };
      let outV = { x: 0, y: 0 };

      if (c > 0 && c < cols - 1) {
        const prev = at(r, c - 1);
        const next = at(r, c + 1);
        const tx = (next.x - prev.x) / 6;
        const ty = (next.y - prev.y) / 6;
        inU = { x: -tx, y: -ty };
        outU = { x: tx, y: ty };
      } else if (c === 0 && cols > 1) {
        const next = at(r, 1);
        outU = { x: (next.x - p.x) / 3, y: (next.y - p.y) / 3 };
        inU = { x: -outU.x, y: -outU.y };
      } else if (c === cols - 1 && cols > 1) {
        const prev = at(r, cols - 2);
        inU = { x: (prev.x - p.x) / 3, y: (prev.y - p.y) / 3 };
        outU = { x: -inU.x, y: -inU.y };
      }

      if (r > 0 && r < rows - 1) {
        const prev = at(r - 1, c);
        const next = at(r + 1, c);
        const tx = (next.x - prev.x) / 6;
        const ty = (next.y - prev.y) / 6;
        inV = { x: -tx, y: -ty };
        outV = { x: tx, y: ty };
      } else if (r === 0 && rows > 1) {
        const next = at(1, c);
        outV = { x: (next.x - p.x) / 3, y: (next.y - p.y) / 3 };
        inV = { x: -outV.x, y: -outV.y };
      } else if (r === rows - 1 && rows > 1) {
        const prev = at(rows - 2, c);
        inV = { x: (prev.x - p.x) / 3, y: (prev.y - p.y) / 3 };
        outV = { x: -inV.x, y: -inV.y };
      }

      out.push({ inU, outU, inV, outV });
    }
  }
  return out;
}

function evaluatePresetPoint(
  preset: Exclude<WarpPresetId, 'custom'>,
  u: number,
  v: number,
  b: number,
  bounds: WarpBoundsNorm
): Point2D {
  const bw = bounds.x1 - bounds.x0;
  const bh = bounds.y1 - bounds.y0;
  const un = (u - 0.5) * 2; // -1..1
  const vn = (v - 0.5) * 2; // -1..1

  let dx = 0;
  let dy = 0;

  switch (preset) {
    case 'arc': {
      // Smooth upward arch along horizontal axis
      dy = -b * 0.24 * Math.sin(Math.PI * u);
      break;
    }
    case 'flag': {
      // Classic S-wave waving flag
      dy = -b * 0.18 * Math.sin(2 * Math.PI * u);
      break;
    }
    case 'cylinder': {
      // Cylindrical foreshortening on X + subtle 3D vertical wrap curve
      const cylX = 0.5 + 0.5 * Math.sin(un * (Math.PI * 0.5));
      dx = (cylX - u) * Math.abs(b) * 0.55;
      dy = b * 0.16 * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.abs(vn));
      break;
    }
    case 'bulge': {
      // Pillow bulge outward from center (or pinch inward when bend < 0)
      const r2 = Math.min(1.4, un * un + vn * vn);
      const falloff = Math.max(0, 1 - r2 * 0.48);
      const dome = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
      dx = b * 0.14 * un * falloff;
      dy = b * 0.22 * vn * Math.sin(Math.PI * u) + b * 0.06 * vn * dome;
      break;
    }
    case 'wave': {
      // Dual-crest playful wave
      dy = -b * 0.14 * Math.sin(2.5 * Math.PI * u + 0.35 * Math.PI * v);
      dx = b * 0.06 * Math.sin(Math.PI * v);
      break;
    }
    case 'fish': {
      // Classic fish silhouette: puffy body on left, pinched tail on right
      const bodyEnv = Math.sin(Math.PI * u) * (1 - 0.55 * u) - 0.35 * u * u;
      dy = b * 0.28 * vn * bodyEnv;
      dx = -b * 0.05 * Math.sin(Math.PI * v) * u;
      break;
    }
    case 'shell': {
      // Scallop shell fan: bottom stays steady while top flares upward & outward
      const topFactor = 1 - v;
      dy = -b * 0.26 * topFactor * Math.sin(Math.PI * u);
      dx = b * 0.12 * topFactor * un;
      break;
    }
  }

  return {
    x: bounds.x0 + (u + dx) * bw,
    y: bounds.y0 + (v + dy) * bh,
  };
}

/**
 * Generates knot positions & analytical cubic Bezier tangents for all 7 built-in
 * Warp Presets (`arc`, `flag`, `cylinder`, `bulge`, `wave`, `fish`, `shell`)
 * scaled by `bend` in `-100..100`.
 */
export function generateWarpPreset(
  preset: Exclude<WarpPresetId, 'custom'>,
  mode: 'mesh-3x3' | 'mesh-4x4',
  bend = 40,
  bounds: WarpBoundsNorm = DEFAULT_WARP_BOUNDS
): { points: Point2D[]; tangents: MeshKnotTangents[] } {
  const { rows, cols } = getMeshGridDims(mode);
  const b = Math.max(-100, Math.min(100, bend)) / 100; // -1..1
  const segU = 1 / (cols - 1);
  const segV = 1 / (rows - 1);
  const eps = 1e-4;

  const points: Point2D[] = [];
  const tangents: MeshKnotTangents[] = [];

  for (let r = 0; r < rows; r++) {
    const v = r * segV;
    for (let c = 0; c < cols; c++) {
      const u = c * segU;
      const p = evaluatePresetPoint(preset, u, v, b, bounds);
      points.push({ x: +p.x.toFixed(5), y: +p.y.toFixed(5) });

      // Central finite-difference partial derivatives -> exact cubic Bezier handle scale (seg / 3)
      const pUm = evaluatePresetPoint(preset, u - eps, v, b, bounds);
      const pUp = evaluatePresetPoint(preset, u + eps, v, b, bounds);
      const dFduX = (pUp.x - pUm.x) / (2 * eps);
      const dFduY = (pUp.y - pUm.y) / (2 * eps);

      const pVm = evaluatePresetPoint(preset, u, v - eps, b, bounds);
      const pVp = evaluatePresetPoint(preset, u, v + eps, b, bounds);
      const dFdvX = (pVp.x - pVm.x) / (2 * eps);
      const dFdvY = (pVp.y - pVm.y) / (2 * eps);

      const outU = { x: +(dFduX * (segU / 3)).toFixed(5), y: +(dFduY * (segU / 3)).toFixed(5) };
      const outV = { x: +(dFdvX * (segV / 3)).toFixed(5), y: +(dFdvY * (segV / 3)).toFixed(5) };

      tangents.push({
        inU: { x: -outU.x, y: -outU.y },
        outU,
        inV: { x: -outV.x, y: -outV.y },
        outV,
      });
    }
  }

  return { points, tangents };
}

/**
 * Evaluates a cubic Bezier curve `B(t)` for `t ∈ [0, 1]`.
 */
export function evalCubicBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number
): Point2D {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const b0 = mt2 * mt;
  const b1 = 3 * mt2 * t;
  const b2 = 3 * mt * t2;
  const b3 = t2 * t;
  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
  };
}

/**
 * Evaluates a bicubic Coons-Bezier patch at local `(s, t) ∈ [0, 1]^2`.
 * Interpolates all 4 corner knots AND all 4 cubic Bezier boundary curves exactly!
 */
export function evaluateCoonsPatch(
  p00: Point2D,
  p10: Point2D,
  p01: Point2D,
  p11: Point2D,
  t00: MeshKnotTangents,
  t10: MeshKnotTangents,
  t01: MeshKnotTangents,
  t11: MeshKnotTangents,
  s: number,
  t: number
): Point2D {
  const cTop = evalCubicBezier(
    p00,
    { x: p00.x + t00.outU.x, y: p00.y + t00.outU.y },
    { x: p10.x + t10.inU.x, y: p10.y + t10.inU.y },
    p10,
    s
  );
  const cBot = evalCubicBezier(
    p01,
    { x: p01.x + t01.outU.x, y: p01.y + t01.outU.y },
    { x: p11.x + t11.inU.x, y: p11.y + t11.inU.y },
    p11,
    s
  );
  const cLeft = evalCubicBezier(
    p00,
    { x: p00.x + t00.outV.x, y: p00.y + t00.outV.y },
    { x: p01.x + t01.inV.x, y: p01.y + t01.inV.y },
    p01,
    t
  );
  const cRight = evalCubicBezier(
    p10,
    { x: p10.x + t10.outV.x, y: p10.y + t10.outV.y },
    { x: p11.x + t11.inV.x, y: p11.y + t11.inV.y },
    p11,
    t
  );

  const ms = 1 - s;
  const mt = 1 - t;
  const bx = ms * mt * p00.x + s * mt * p10.x + ms * t * p01.x + s * t * p11.x;
  const by = ms * mt * p00.y + s * mt * p10.y + ms * t * p01.y + s * t * p11.y;

  return {
    x: mt * cTop.x + t * cBot.x + ms * cLeft.x + s * cRight.x - bx,
    y: mt * cTop.y + t * cBot.y + ms * cLeft.y + s * cRight.y - by,
  };
}

/**
 * Ensures valid mesh knot array + tangents for the transform's current `warpMode`.
 */
export function resolveWarpMeshData(tr: LayerTransform): {
  rows: number;
  cols: number;
  points: Point2D[];
  tangents: MeshKnotTangents[];
} | null {
  if (tr.warpMode === 'mesh-3x3' || tr.warpMode === 'mesh-4x4') {
    const { rows, cols } = getMeshGridDims(tr.warpMode);
    const expected = rows * cols;
    const points =
      tr.warpPoints && tr.warpPoints.length === expected
        ? tr.warpPoints
        : createIdentityMeshGrid(tr.warpMode).points;
    const tangents =
      tr.warpTangents && tr.warpTangents.length === expected
        ? tr.warpTangents
        : computeAutoMeshTangents(points, rows, cols);
    return { rows, cols, points, tangents };
  }
  return null;
}

/**
 * Maps a normalized source UV `(u, v) ∈ [0, 1]^2` to normalized document
 * coordinates `{ x, y }` for `perspective`, `mesh-3x3`, or `mesh-4x4` warps.
 */
export function evaluateMeshWarpUV(
  tr: LayerTransform,
  u: number,
  v: number
): Point2D {
  const cu = Math.max(0, Math.min(1, u));
  const cv = Math.max(0, Math.min(1, v));

  if (tr.warpMode === 'perspective' && tr.warpPoints && tr.warpPoints.length === 4) {
    const unitQuad: [Point2D, Point2D, Point2D, Point2D] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const H = solveHomography(unitQuad, tr.warpPoints as [Point2D, Point2D, Point2D, Point2D]);
    return applyHomography(H, { x: cu, y: cv });
  }

  const mesh = resolveWarpMeshData(tr);
  if (!mesh) return { x: cu, y: cv };

  const { rows, cols, points, tangents } = mesh;
  const patchCols = cols - 1;
  const patchRows = rows - 1;
  const scaledU = cu * patchCols;
  const scaledV = cv * patchRows;
  const pc = Math.min(patchCols - 1, Math.floor(scaledU));
  const pr = Math.min(patchRows - 1, Math.floor(scaledV));
  const s = scaledU - pc;
  const t = scaledV - pr;

  const i00 = pr * cols + pc;
  const i10 = pr * cols + (pc + 1);
  const i01 = (pr + 1) * cols + pc;
  const i11 = (pr + 1) * cols + (pc + 1);

  return evaluateCoonsPatch(
    points[i00],
    points[i10],
    points[i01],
    points[i11],
    tangents[i00],
    tangents[i10],
    tangents[i01],
    tangents[i11],
    s,
    t
  );
}

/**
 * Builds an indexed triangle mesh for a 4-corner projective quad `[TL, TR, BR, BL]`
 * in normalized document coordinates (`0..1`).
 */
export function buildPerspectiveMeshGeometry(
  dstQuadNorm: [Point2D, Point2D, Point2D, Point2D],
  subdivisions = 12
): WarpMeshGeometry {
  const segs = Math.max(2, Math.min(32, Math.round(subdivisions)));
  const unitQuad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const H = solveHomography(unitQuad, dstQuadNorm);
  const gridCols = segs + 1;
  const gridRows = segs + 1;
  const vertexCount = gridCols * gridRows;
  const positions = new Float32Array(vertexCount * 2);
  const uvs = new Float32Array(vertexCount * 2);

  let vi = 0;
  for (let r = 0; r <= segs; r++) {
    const v = r / segs;
    for (let c = 0; c <= segs; c++) {
      const u = c / segs;
      const p = applyHomography(H, { x: u, y: v });
      positions[vi * 2] = p.x;
      positions[vi * 2 + 1] = p.y;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
      vi++;
    }
  }

  const triangleCount = segs * segs * 2;
  const indices = new Uint16Array(triangleCount * 3);
  let ii = 0;
  for (let r = 0; r < segs; r++) {
    for (let c = 0; c < segs; c++) {
      const a = r * gridCols + c;
      const b = a + 1;
      const d = (r + 1) * gridCols + c;
      const e = d + 1;
      indices[ii++] = a;
      indices[ii++] = b;
      indices[ii++] = e;
      indices[ii++] = a;
      indices[ii++] = e;
      indices[ii++] = d;
    }
  }

  return { positions, uvs, indices, gridCols, gridRows, vertexCount, triangleCount };
}

/**
 * Tessellates a `perspective`, `mesh-3x3`, or `mesh-4x4` transform into an indexed
 * triangle mesh suitable for both 60fps WebGL2 rendering and Canvas2D triangle subdivision.
 */
export function buildWarpMeshGeometry(
  tr: LayerTransform,
  subdivisionsPerPatch = 10
): WarpMeshGeometry | null {
  if (tr.warpMode === 'perspective' && tr.warpPoints && tr.warpPoints.length === 4) {
    return buildPerspectiveMeshGeometry(
      tr.warpPoints as [Point2D, Point2D, Point2D, Point2D],
      Math.max(8, subdivisionsPerPatch)
    );
  }

  const mesh = resolveWarpMeshData(tr);
  if (!mesh) return null;

  const { rows, cols, points, tangents } = mesh;
  const patchRows = rows - 1;
  const patchCols = cols - 1;
  const sub = Math.max(2, Math.min(20, Math.round(subdivisionsPerPatch)));
  const totalCols = patchCols * sub;
  const totalRows = patchRows * sub;
  const gridCols = totalCols + 1;
  const gridRows = totalRows + 1;
  const vertexCount = gridCols * gridRows;

  const positions = new Float32Array(vertexCount * 2);
  const uvs = new Float32Array(vertexCount * 2);

  let vi = 0;
  for (let gr = 0; gr <= totalRows; gr++) {
    const v = gr / totalRows;
    const pr = Math.min(patchRows - 1, Math.floor(gr / sub));
    const t = (gr - pr * sub) / sub;
    for (let gc = 0; gc <= totalCols; gc++) {
      const u = gc / totalCols;
      const pc = Math.min(patchCols - 1, Math.floor(gc / sub));
      const s = (gc - pc * sub) / sub;

      const i00 = pr * cols + pc;
      const i10 = pr * cols + (pc + 1);
      const i01 = (pr + 1) * cols + pc;
      const i11 = (pr + 1) * cols + (pc + 1);

      const p = evaluateCoonsPatch(
        points[i00],
        points[i10],
        points[i01],
        points[i11],
        tangents[i00],
        tangents[i10],
        tangents[i01],
        tangents[i11],
        s,
        t
      );
      positions[vi * 2] = p.x;
      positions[vi * 2 + 1] = p.y;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
      vi++;
    }
  }

  const triangleCount = totalRows * totalCols * 2;
  const indices = new Uint16Array(triangleCount * 3);
  let ii = 0;
  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < totalCols; c++) {
      const a = r * gridCols + c;
      const b = a + 1;
      const d = (r + 1) * gridCols + c;
      const e = d + 1;
      indices[ii++] = a;
      indices[ii++] = b;
      indices[ii++] = e;
      indices[ii++] = a;
      indices[ii++] = e;
      indices[ii++] = d;
    }
  }

  return { positions, uvs, indices, gridCols, gridRows, vertexCount, triangleCount };
}

/**
 * Generates smooth sampled horizontal & vertical Bezier grid curves for the
 * interactive `MeshWarpOverlay` SVG.
 */
export function buildMeshCurvePolylines(
  tr: LayerTransform,
  samplesPerSegment = 14
): { horizontal: Point2D[][]; vertical: Point2D[][] } {
  const mesh = resolveWarpMeshData(tr);
  if (!mesh) return { horizontal: [], vertical: [] };
  const { rows, cols, points, tangents } = mesh;

  const horizontal: Point2D[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: Point2D[] = [];
    for (let c = 0; c < cols - 1; c++) {
      const i0 = r * cols + c;
      const i1 = i0 + 1;
      const p0 = points[i0];
      const p3 = points[i1];
      const p1 = { x: p0.x + tangents[i0].outU.x, y: p0.y + tangents[i0].outU.y };
      const p2 = { x: p3.x + tangents[i1].inU.x, y: p3.y + tangents[i1].inU.y };
      const start = c === 0 ? 0 : 1;
      for (let k = start; k <= samplesPerSegment; k++) {
        line.push(evalCubicBezier(p0, p1, p2, p3, k / samplesPerSegment));
      }
    }
    horizontal.push(line);
  }

  const vertical: Point2D[][] = [];
  for (let c = 0; c < cols; c++) {
    const line: Point2D[] = [];
    for (let r = 0; r < rows - 1; r++) {
      const i0 = r * cols + c;
      const i1 = (r + 1) * cols + c;
      const p0 = points[i0];
      const p3 = points[i1];
      const p1 = { x: p0.x + tangents[i0].outV.x, y: p0.y + tangents[i0].outV.y };
      const p2 = { x: p3.x + tangents[i1].inV.x, y: p3.y + tangents[i1].inV.y };
      const start = r === 0 ? 0 : 1;
      for (let k = start; k <= samplesPerSegment; k++) {
        line.push(evalCubicBezier(p0, p1, p2, p3, k / samplesPerSegment));
      }
    }
    vertical.push(line);
  }

  return { horizontal, vertical };
}

/**
 * Fast, crack-free Canvas2D triangle-subdivision renderer for Perspective,
 * 3×3/4×4 Mesh Warp, and Free Transform Distort. Replaces slow 600px CPU pixel loops.
 */
export function drawWarpedMeshToCanvas2D(
  ctx: CanvasRenderingContext2D,
  srcCanvas: HTMLCanvasElement,
  geom: WarpMeshGeometry,
  docW: number,
  docH: number
): void {
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  if (sw <= 0 || sh <= 0 || docW <= 0 || docH <= 0) return;

  const { positions, uvs, indices } = geom;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 2;
    const i1 = indices[i + 1] * 2;
    const i2 = indices[i + 2] * 2;

    const x0 = positions[i0] * docW;
    const y0 = positions[i0 + 1] * docH;
    const x1 = positions[i1] * docW;
    const y1 = positions[i1 + 1] * docH;
    const x2 = positions[i2] * docW;
    const y2 = positions[i2 + 1] * docH;

    const u0 = uvs[i0] * sw;
    const v0 = uvs[i0 + 1] * sh;
    const u1 = uvs[i1] * sw;
    const v1 = uvs[i1 + 1] * sh;
    const u2 = uvs[i2] * sw;
    const v2 = uvs[i2 + 1] * sh;

    // Solve affine mapping from source triangle (u, v) -> destination triangle (x, y)
    const denom = u0 * (v1 - v2) - v0 * (u1 - u2) + (u1 * v2 - u2 * v1);
    if (Math.abs(denom) < 1e-6) continue;

    const a = (x0 * (v1 - v2) - v0 * (x1 - x2) + (x1 * v2 - x2 * v1)) / denom;
    const c = (u0 * (x1 - x2) - x0 * (u1 - u2) + (u1 * x2 - u2 * x1)) / denom;
    const e = (u0 * (v1 * x2 - v2 * x1) - v0 * (u1 * x2 - u2 * x1) + x0 * (u1 * v2 - u2 * v1)) / denom;

    const b = (y0 * (v1 - v2) - v0 * (y1 - y2) + (y1 * v2 - y2 * v1)) / denom;
    const d = (u0 * (y1 - y2) - y0 * (u1 - u2) + (u1 * y2 - u2 * y1)) / denom;
    const f = (u0 * (v1 * y2 - v2 * y1) - v0 * (u1 * y2 - u2 * y1) + y0 * (u1 * v2 - u2 * v1)) / denom;

    // Expand clip triangle outward by ~0.55px from centroid to eliminate anti-aliasing seams
    const cx = (x0 + x1 + x2) / 3;
    const cy = (y0 + y1 + y2) / 3;
    const expand = (px: number, py: number) => {
      const dx = px - cx;
      const dy = py - cy;
      const len = Math.hypot(dx, dy) || 1;
      return [px + (dx / len) * 0.55, py + (dy / len) * 0.55] as const;
    };
    const [ex0, ey0] = expand(x0, y0);
    const [ex1, ey1] = expand(x1, y1);
    const [ex2, ey2] = expand(x2, y2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ex0, ey0);
    ctx.lineTo(ex1, ey1);
    ctx.lineTo(ex2, ey2);
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(srcCanvas, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Pure-JS CPU barycentric triangle rasterizer + bilinear texture sampler for
 * headless Node tests (`compositeDocumentToBitmap`) and deterministic verification.
 */
export function warpBitmapWithMeshCpu(
  src: RawBitmap,
  geom: WarpMeshGeometry,
  outW: number,
  outH: number
): RawBitmap {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const { positions, uvs, indices } = geom;
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 2;
    const i1 = indices[i + 1] * 2;
    const i2 = indices[i + 2] * 2;

    const x0 = positions[i0] * outW;
    const y0 = positions[i0 + 1] * outH;
    const x1 = positions[i1] * outW;
    const y1 = positions[i1 + 1] * outH;
    const x2 = positions[i2] * outW;
    const y2 = positions[i2 + 1] * outH;

    const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (Math.abs(area) < 1e-6) continue;
    const invArea = 1 / area;

    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(outW - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(outH - 1, Math.ceil(Math.max(y0, y1, y2)));

    const u0 = uvs[i0];
    const v0 = uvs[i0 + 1];
    const u1 = uvs[i1];
    const v1 = uvs[i1 + 1];
    const u2 = uvs[i2];
    const v2 = uvs[i2 + 1];

    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const w0 = ((x1 - cx) * (y2 - cy) - (y1 - cy) * (x2 - cx)) * invArea;
        const w1 = ((x2 - cx) * (y0 - cy) - (y2 - cy) * (x0 - cx)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;

        const u = Math.max(0, Math.min(1, w0 * u0 + w1 * u1 + w2 * u2));
        const v = Math.max(0, Math.min(1, w0 * v0 + w1 * v1 + w2 * v2));
        const sx = u * (sw - 1);
        const sy = v * (sh - 1);
        const sx0 = Math.floor(sx);
        const sy0 = Math.floor(sy);
        const sx1 = Math.min(sw - 1, sx0 + 1);
        const sy1 = Math.min(sh - 1, sy0 + 1);
        const fx = sx - sx0;
        const fy = sy - sy0;

        const o00 = (sy0 * sw + sx0) * 4;
        const o10 = (sy0 * sw + sx1) * 4;
        const o01 = (sy1 * sw + sx0) * 4;
        const o11 = (sy1 * sw + sx1) * 4;
        const di = (py * outW + px) * 4;

        for (let ch = 0; ch < 4; ch++) {
          const top = sd[o00 + ch] * (1 - fx) + sd[o10 + ch] * fx;
          const bot = sd[o01 + ch] * (1 - fx) + sd[o11 + ch] * fx;
          out[di + ch] = Math.round(top * (1 - fy) + bot * fy);
        }
      }
    }
  }

  return { width: outW, height: outH, data: out };
}

const MESH_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
out vec2 v_uv;
void main() {
  // Convert normalized doc coords [0..1] (top-down) to WebGL NDC [-1..1] (bottom-up)
  vec2 ndc = vec2(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  // Source canvas uploaded with UNPACK_FLIP_Y_WEBGL = 1 -> v=0 is top => texCoord.y = 1 - v
  v_uv = vec2(a_uv.x, 1.0 - a_uv.y);
}
`;

const MESH_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_srcTex;
out vec4 outColor;
void main() {
  if (v_uv.x < 0.0 || v_uv.x > 1.0 || v_uv.y < 0.0 || v_uv.y > 1.0) {
    outColor = vec4(0.0);
    return;
  }
  outColor = texture(u_srcTex, v_uv);
}
`;

/**
 * Self-contained 60fps WebGL2 GPU triangle-mesh renderer used by `WebGL2Compositor`
 * to render `mesh-3x3`, `mesh-4x4`, `perspective`, and Free Transform `distortOffsets`.
 */
export class WebGL2WarpMeshRenderer {
  private prog: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private posBuf: WebGLBuffer | null = null;
  private uvBuf: WebGLBuffer | null = null;
  private idxBuf: WebGLBuffer | null = null;
  private srcTexLoc: WebGLUniformLocation | null = null;

  constructor(private gl: WebGL2RenderingContext) {
    this.init();
  }

  private init(): void {
    const gl = this.gl;
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vs || !fs) return;
    gl.shaderSource(vs, MESH_VERT_SRC);
    gl.compileShader(vs);
    gl.shaderSource(fs, MESH_FRAG_SRC);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) || !gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }
    this.prog = prog;
    this.srcTexLoc = gl.getUniformLocation(prog, 'u_srcTex');

    const vao = gl.createVertexArray();
    const posBuf = gl.createBuffer();
    const uvBuf = gl.createBuffer();
    const idxBuf = gl.createBuffer();
    gl.bindVertexArray(vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bindVertexArray(null);

    this.vao = vao;
    this.posBuf = posBuf;
    this.uvBuf = uvBuf;
    this.idxBuf = idxBuf;
  }

  public isReady(): boolean {
    return Boolean(this.prog && this.vao && this.posBuf && this.uvBuf && this.idxBuf);
  }

  public drawMeshToFbo(
    srcTex: WebGLTexture,
    geom: WarpMeshGeometry,
    targetFbo: WebGLFramebuffer,
    width: number,
    height: number
  ): void {
    if (!this.isReady()) return;
    const gl = this.gl;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(this.srcTexLoc, 0);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.positions, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.uvs, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.indices, gl.DYNAMIC_DRAW);

    gl.drawElements(gl.TRIANGLES, geom.indices.length, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }

  public dispose(): void {
    const gl = this.gl;
    if (this.prog) gl.deleteProgram(this.prog);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.posBuf) gl.deleteBuffer(this.posBuf);
    if (this.uvBuf) gl.deleteBuffer(this.uvBuf);
    if (this.idxBuf) gl.deleteBuffer(this.idxBuf);
    this.prog = null;
    this.vao = null;
    this.posBuf = null;
    this.uvBuf = null;
    this.idxBuf = null;
  }
}
