import type {
  GradientStop,
  LayerTransform,
  PigStickerStyle,
  VectorPathAnchor,
  VectorPathData,
  VectorShapePayload,
} from '../types';
import {
  centerPathAtOrigin,
  computePathBounds,
  parseSvgPathD,
  pathToSvgD,
  traceBezierPathToCanvas2D,
} from './bezierPath';

const KAPPA = 0.5522847498307936;

function makePath(anchors: VectorPathAnchor[], closed = true, subPaths?: VectorPathData[]): VectorPathData {
  const path: VectorPathData = { closed, anchors, subPaths };
  path.svgPath = pathToSvgD(path);
  return path;
}

/**
 * Generates a Rectangle with independent per-corner radii `[TL, TR, BR, BL]`.
 */
export function generateRoundedRectPath(
  width: number,
  height: number,
  cornerRadii: number | [number, number, number, number] = 16
): VectorPathData {
  const hw = Math.max(4, width) / 2;
  const hh = Math.max(4, height) / 2;
  const maxR = Math.min(hw, hh);
  const raw: [number, number, number, number] = Array.isArray(cornerRadii)
    ? cornerRadii
    : [cornerRadii, cornerRadii, cornerRadii, cornerRadii];
  const [tl, tr, br, bl] = raw.map((r) => Math.max(0, Math.min(maxR, r))) as [
    number,
    number,
    number,
    number,
  ];

  if (tl < 0.5 && tr < 0.5 && br < 0.5 && bl < 0.5) {
    return makePath([
      { x: -hw, y: -hh, handleMode: 'corner' },
      { x: hw, y: -hh, handleMode: 'corner' },
      { x: hw, y: hh, handleMode: 'corner' },
      { x: -hw, y: hh, handleMode: 'corner' },
    ]);
  }

  const anchors: VectorPathAnchor[] = [];
  // Top edge -> TR corner
  anchors.push({
    x: -hw + tl,
    y: -hh,
    inX: -hw + tl * (1 - KAPPA),
    inY: -hh,
    outX: -hw + tl,
    outY: -hh,
    handleMode: 'broken',
  });
  anchors.push({
    x: hw - tr,
    y: -hh,
    inX: hw - tr,
    inY: -hh,
    outX: hw - tr * (1 - KAPPA),
    outY: -hh,
    handleMode: 'broken',
  });
  if (tr >= 0.5) {
    anchors.push({
      x: hw,
      y: -hh + tr,
      inX: hw,
      inY: -hh + tr * (1 - KAPPA),
      outX: hw,
      outY: -hh + tr,
      handleMode: 'broken',
    });
  }
  // Right edge -> BR corner
  anchors.push({
    x: hw,
    y: hh - br,
    inX: hw,
    inY: hh - br,
    outX: hw,
    outY: hh - br * (1 - KAPPA),
    handleMode: 'broken',
  });
  if (br >= 0.5) {
    anchors.push({
      x: hw - br,
      y: hh,
      inX: hw - br * (1 - KAPPA),
      inY: hh,
      outX: hw - br,
      outY: hh,
      handleMode: 'broken',
    });
  }
  // Bottom edge -> BL corner
  anchors.push({
    x: -hw + bl,
    y: hh,
    inX: -hw + bl,
    inY: hh,
    outX: -hw + bl * (1 - KAPPA),
    outY: hh,
    handleMode: 'broken',
  });
  if (bl >= 0.5) {
    anchors.push({
      x: -hw,
      y: hh - bl,
      inX: -hw,
      inY: hh - bl * (1 - KAPPA),
      outX: -hw,
      outY: hh - bl,
      handleMode: 'broken',
    });
  }
  // Left edge -> TL corner
  if (tl >= 0.5) {
    anchors.push({
      x: -hw,
      y: -hh + tl,
      inX: -hw,
      inY: -hh + tl,
      outX: -hw,
      outY: -hh + tl * (1 - KAPPA),
      handleMode: 'broken',
    });
  }

  return makePath(anchors, true);
}

/**
 * Generates an exact 4-anchor cubic Bezier ellipse.
 */
export function generateEllipsePath(width: number, height: number): VectorPathData {
  const rx = Math.max(4, width) / 2;
  const ry = Math.max(4, height) / 2;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return makePath([
    { x: 0, y: -ry, inX: -kx, inY: -ry, outX: kx, outY: -ry, handleMode: 'smooth' },
    { x: rx, y: 0, inX: rx, inY: -ky, outX: rx, outY: ky, handleMode: 'smooth' },
    { x: 0, y: ry, inX: kx, inY: ry, outX: -kx, outY: ry, handleMode: 'smooth' },
    { x: -rx, y: 0, inX: -rx, inY: ky, outX: -rx, outY: -ky, handleMode: 'smooth' },
  ]);
}

/**
 * Generates a regular N-gon polygon (3..24 sides).
 */
export function generatePolygonPath(width: number, height: number, sides = 6): VectorPathData {
  const n = Math.max(3, Math.min(24, Math.round(sides)));
  const rx = Math.max(4, width) / 2;
  const ry = Math.max(4, height) / 2;
  const anchors: VectorPathAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * Math.PI * 2) / n - Math.PI / 2;
    anchors.push({
      x: Math.cos(a) * rx,
      y: Math.sin(a) * ry,
      handleMode: 'corner',
    });
  }
  return makePath(anchors, true);
}

/**
 * Generates a parametric Star with `points` (3..24) and `innerRatio` (0.15..0.9).
 */
export function generateStarPath(
  width: number,
  height: number,
  points = 5,
  innerRatio = 0.46
): VectorPathData {
  const n = Math.max(3, Math.min(24, Math.round(points)));
  const ratio = Math.max(0.15, Math.min(0.9, innerRatio));
  const rx = Math.max(4, width) / 2;
  const ry = Math.max(4, height) / 2;
  const anchors: VectorPathAnchor[] = [];
  for (let i = 0; i < n * 2; i++) {
    const rScale = i % 2 === 0 ? 1 : ratio;
    const a = (i * Math.PI) / n - Math.PI / 2;
    anchors.push({
      x: Math.cos(a) * rx * rScale,
      y: Math.sin(a) * ry * rScale,
      handleMode: 'corner',
    });
  }
  return makePath(anchors, true);
}

/**
 * Generates a parametric Arrow pointing right.
 */
export function generateArrowPath(
  width: number,
  height: number,
  headRatio = 0.42,
  shaftRatio = 0.42
): VectorPathData {
  const hw = Math.max(8, width) / 2;
  const hh = Math.max(8, height) / 2;
  const hr = Math.max(0.18, Math.min(0.75, headRatio));
  const sr = Math.max(0.15, Math.min(0.85, shaftRatio));
  const headX = hw - width * hr;
  const shaftHalfH = hh * sr;

  return makePath([
    { x: -hw, y: -shaftHalfH, handleMode: 'corner' },
    { x: headX, y: -shaftHalfH, handleMode: 'corner' },
    { x: headX, y: -hh, handleMode: 'corner' },
    { x: hw, y: 0, handleMode: 'corner' },
    { x: headX, y: hh, handleMode: 'corner' },
    { x: headX, y: shaftHalfH, handleMode: 'corner' },
    { x: -hw, y: shaftHalfH, handleMode: 'corner' },
  ]);
}

/**
 * Generates a Live-Tail Speech Bubble where the tail tip `(tailX, tailY)` can be
 * moved live in normalized bubble coordinates (`tailX` in -0.5..0.5, `tailY` in 0.25..0.85).
 */
export function generateSpeechBubblePath(
  width: number,
  height: number,
  cornerRadius = 22,
  tailX = -0.26,
  tailY = 0.56,
  tailWidth = 0.18
): VectorPathData {
  const hw = Math.max(16, width) / 2;
  const hh = Math.max(16, height) / 2;
  const bodyBottom = hh * 0.46;
  const bodyTop = -hh;
  const bodyH = bodyBottom - bodyTop;
  const r = Math.max(4, Math.min(cornerRadius, hw * 0.42, bodyH * 0.42));

  const clampedTailX = Math.max(-0.5, Math.min(0.5, tailX));
  const clampedTailY = Math.max(0.28, Math.min(0.88, tailY));
  const tw = Math.max(0.08, Math.min(0.42, tailWidth)) * width;

  const baseCenter = Math.max(-hw + r + tw * 0.5 + 4, Math.min(hw - r - tw * 0.5 - 4, clampedTailX * width * 0.65));
  const baseRight = Math.min(hw - r - 2, baseCenter + tw * 0.5);
  const baseLeft = Math.max(-hw + r + 2, baseCenter - tw * 0.5);
  const tipX = clampedTailX * width;
  const tipY = Math.max(bodyBottom + 10, clampedTailY * height - hh * 0.15);

  const anchors: VectorPathAnchor[] = [
    // TL -> TR
    {
      x: -hw + r,
      y: bodyTop,
      inX: -hw + r * (1 - KAPPA),
      inY: bodyTop,
      outX: -hw + r,
      outY: bodyTop,
      handleMode: 'broken',
    },
    {
      x: hw - r,
      y: bodyTop,
      inX: hw - r,
      inY: bodyTop,
      outX: hw - r * (1 - KAPPA),
      outY: bodyTop,
      handleMode: 'broken',
    },
    // TR -> BR
    {
      x: hw,
      y: bodyTop + r,
      inX: hw,
      inY: bodyTop + r * (1 - KAPPA),
      outX: hw,
      outY: bodyTop + r,
      handleMode: 'broken',
    },
    {
      x: hw,
      y: bodyBottom - r,
      inX: hw,
      inY: bodyBottom - r,
      outX: hw,
      outY: bodyBottom - r * (1 - KAPPA),
      handleMode: 'broken',
    },
    // BR -> Tail base right -> Tail tip -> Tail base left
    {
      x: hw - r,
      y: bodyBottom,
      inX: hw - r * (1 - KAPPA),
      inY: bodyBottom,
      outX: hw - r,
      outY: bodyBottom,
      handleMode: 'broken',
    },
    { x: baseRight, y: bodyBottom, handleMode: 'corner' },
    { x: tipX, y: tipY, handleMode: 'corner' },
    { x: baseLeft, y: bodyBottom, handleMode: 'corner' },
    // BL -> TL
    {
      x: -hw + r,
      y: bodyBottom,
      inX: -hw + r,
      inY: bodyBottom,
      outX: -hw + r * (1 - KAPPA),
      outY: bodyBottom,
      handleMode: 'broken',
    },
    {
      x: -hw,
      y: bodyBottom - r,
      inX: -hw,
      inY: bodyBottom - r * (1 - KAPPA),
      outX: -hw,
      outY: bodyBottom - r,
      handleMode: 'broken',
    },
    {
      x: -hw,
      y: bodyTop + r,
      inX: -hw,
      inY: bodyTop + r,
      outX: -hw,
      outY: bodyTop + r * (1 - KAPPA),
      handleMode: 'broken',
    },
  ];
  return makePath(anchors, true);
}

/**
 * Generates a smooth symmetrical cubic Bezier Heart.
 */
export function generateHeartPath(width: number, height: number): VectorPathData {
  const hw = Math.max(8, width) / 2;
  const hh = Math.max(8, height) / 2;
  return makePath([
    {
      x: 0,
      y: -hh * 0.42,
      inX: -hw * 0.16,
      inY: -hh * 0.96,
      outX: hw * 0.16,
      outY: -hh * 0.96,
      handleMode: 'broken',
    },
    {
      x: hw,
      y: -hh * 0.25,
      inX: hw * 0.92,
      inY: -hh * 0.96,
      outX: hw * 1.04,
      outY: hh * 0.34,
      handleMode: 'smooth',
    },
    {
      x: 0,
      y: hh,
      inX: hw * 0.48,
      inY: hh * 0.72,
      outX: -hw * 0.48,
      outY: hh * 0.72,
      handleMode: 'broken',
    },
    {
      x: -hw,
      y: -hh * 0.25,
      inX: -hw * 1.04,
      inY: hh * 0.34,
      outX: -hw * 0.92,
      outY: -hh * 0.96,
      handleMode: 'smooth',
    },
  ]);
}

/**
 * Generates a Cartoon Pig Sticker silhouette (`snout`, `face`, `crown`, `ears`).
 */
export function generatePigStickerPath(
  width: number,
  height: number,
  style: PigStickerStyle = 'face'
): VectorPathData {
  const hw = Math.max(12, width) / 2;
  const hh = Math.max(12, height) / 2;

  if (style === 'crown') {
    return makePath([
      { x: -hw * 0.85, y: hh * 0.65, handleMode: 'corner' },
      { x: -hw * 0.95, y: -hh * 0.45, handleMode: 'corner' },
      { x: -hw * 0.38, y: hh * 0.05, handleMode: 'corner' },
      { x: 0, y: -hh * 0.85, handleMode: 'corner' },
      { x: hw * 0.38, y: hh * 0.05, handleMode: 'corner' },
      { x: hw * 0.95, y: -hh * 0.45, handleMode: 'corner' },
      { x: hw * 0.85, y: hh * 0.65, handleMode: 'corner' },
    ]);
  }

  if (style === 'snout') {
    return generateEllipsePath(width * 0.9, height * 0.76);
  }

  // 'face' or 'ears': rounded piggy head with two cute perky ears
  const rx = hw * 0.84;
  const ry = hh * 0.76;
  return makePath([
    { x: 0, y: -ry * 0.88, inX: -rx * 0.28, inY: -ry * 0.92, outX: rx * 0.28, outY: -ry * 0.92, handleMode: 'smooth' },
    // Right ear
    { x: rx * 0.56, y: -ry * 0.78, handleMode: 'corner' },
    { x: hw * 0.96, y: -hh * 0.98, inX: hw * 0.72, inY: -hh * 1.04, outX: hw * 1.04, outY: -hh * 0.74, handleMode: 'smooth' },
    { x: rx * 0.94, y: -ry * 0.24, handleMode: 'corner' },
    // Right cheek -> chin -> left cheek
    { x: rx, y: ry * 0.18, inX: rx * 1.04, inY: -ry * 0.05, outX: rx * 0.98, outY: ry * 0.68, handleMode: 'smooth' },
    { x: 0, y: ry * 1.02, inX: rx * 0.62, inY: ry * 1.04, outX: -rx * 0.62, outY: ry * 1.04, handleMode: 'smooth' },
    { x: -rx, y: ry * 0.18, inX: -rx * 0.98, inY: ry * 0.68, outX: -rx * 1.04, outY: -ry * 0.05, handleMode: 'smooth' },
    // Left ear
    { x: -rx * 0.94, y: -ry * 0.24, handleMode: 'corner' },
    { x: -hw * 0.96, y: -hh * 0.98, inX: -hw * 1.04, inY: -hh * 0.74, outX: -hw * 0.72, outY: -hh * 1.04, handleMode: 'smooth' },
    { x: -rx * 0.56, y: -ry * 0.78, handleMode: 'corner' },
  ]);
}

export function generateLinePath(width: number, height: number): VectorPathData {
  const hw = Math.max(8, width) / 2;
  const hh = Math.max(0, height) / 2;
  return makePath(
    [
      { x: -hw, y: hh * 0.1, handleMode: 'corner' },
      { x: hw, y: -hh * 0.1, handleMode: 'corner' },
    ],
    false
  );
}

/**
 * Resolves any `VectorShapePayload` into an editable `VectorPathData` in local coordinates.
 */
export function resolveVectorShapePath(v: VectorShapePayload): VectorPathData {
  if (v.shapeType === 'path' && v.path && v.path.anchors.length > 0) {
    return v.path;
  }
  switch (v.shapeType) {
    case 'circle':
      return generateEllipsePath(v.width, v.height);
    case 'polygon':
      return generatePolygonPath(v.width, v.height, v.sides ?? 6);
    case 'star':
      return generateStarPath(v.width, v.height, v.sides ?? 5, v.innerRatio ?? 0.46);
    case 'arrow':
      return generateArrowPath(v.width, v.height, v.arrowHeadRatio ?? 0.42, v.arrowShaftRatio ?? 0.42);
    case 'speech':
      return generateSpeechBubblePath(
        v.width,
        v.height,
        v.cornerRadius ?? 22,
        v.tailX ?? -0.26,
        v.tailY ?? 0.56,
        v.tailWidth ?? 0.18
      );
    case 'heart':
      return generateHeartPath(v.width, v.height);
    case 'pig':
      return generatePigStickerPath(v.width, v.height, v.pigStyle ?? 'face');
    case 'line':
      return generateLinePath(v.width, v.height);
    case 'rect':
    default:
      return generateRoundedRectPath(v.width, v.height, v.cornerRadii ?? v.cornerRadius ?? 16);
  }
}

function readXmlAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tag.match(re);
  return m ? m[1].trim() : null;
}

/**
 * Parses either a raw SVG path `d="..."` string OR a full `.svg` markup document
 * into a centered, editable `VectorShapePayload`.
 */
export function importSvgToVectorPayload(
  input: string,
  targetMaxDim = 280
): { payload: VectorShapePayload; name: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let fillColor = '#FF85B3';
  let strokeColor = '#3B1F16';
  let strokeWidth = 4;
  const collectedPaths: VectorPathData[] = [];

  if (trimmed.includes('<')) {
    // Full SVG markup: extract <path>, <rect>, <circle>, <ellipse>, <polygon>, <polyline>
    const elemRe = /<(path|rect|circle|ellipse|polygon|polyline)\b[^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = elemRe.exec(trimmed)) !== null) {
      const tag = m[0];
      const kind = m[1].toLowerCase();
      const fill = readXmlAttr(tag, 'fill');
      const stroke = readXmlAttr(tag, 'stroke');
      const sw = readXmlAttr(tag, 'stroke-width');
      if (fill && fill !== 'none' && !fill.startsWith('url(')) fillColor = fill;
      if (stroke && stroke !== 'none' && !stroke.startsWith('url(')) strokeColor = stroke;
      if (sw && Number.isFinite(parseFloat(sw))) strokeWidth = Math.max(0, parseFloat(sw));

      if (kind === 'path') {
        const d = readXmlAttr(tag, 'd');
        if (d) {
          const parsed = parseSvgPathD(d);
          if (parsed.anchors.length > 0) collectedPaths.push(parsed);
        }
      } else if (kind === 'rect') {
        const x = parseFloat(readXmlAttr(tag, 'x') ?? '0') || 0;
        const y = parseFloat(readXmlAttr(tag, 'y') ?? '0') || 0;
        const w = parseFloat(readXmlAttr(tag, 'width') ?? '100') || 100;
        const h = parseFloat(readXmlAttr(tag, 'height') ?? '100') || 100;
        const rx = parseFloat(readXmlAttr(tag, 'rx') ?? '0') || 0;
        const p = generateRoundedRectPath(w, h, rx);
        collectedPaths.push({
          ...p,
          anchors: p.anchors.map((a) => ({
            ...a,
            x: a.x + x + w / 2,
            y: a.y + y + h / 2,
            inX: a.inX !== undefined ? a.inX + x + w / 2 : undefined,
            inY: a.inY !== undefined ? a.inY + y + h / 2 : undefined,
            outX: a.outX !== undefined ? a.outX + x + w / 2 : undefined,
            outY: a.outY !== undefined ? a.outY + y + h / 2 : undefined,
          })),
        });
      } else if (kind === 'circle' || kind === 'ellipse') {
        const cx = parseFloat(readXmlAttr(tag, 'cx') ?? '0') || 0;
        const cy = parseFloat(readXmlAttr(tag, 'cy') ?? '0') || 0;
        const rx =
          kind === 'circle'
            ? parseFloat(readXmlAttr(tag, 'r') ?? '50') || 50
            : parseFloat(readXmlAttr(tag, 'rx') ?? '50') || 50;
        const ry =
          kind === 'circle' ? rx : parseFloat(readXmlAttr(tag, 'ry') ?? String(rx)) || rx;
        const p = generateEllipsePath(rx * 2, ry * 2);
        collectedPaths.push({
          ...p,
          anchors: p.anchors.map((a) => ({
            ...a,
            x: a.x + cx,
            y: a.y + cy,
            inX: a.inX !== undefined ? a.inX + cx : undefined,
            inY: a.inY !== undefined ? a.inY + cy : undefined,
            outX: a.outX !== undefined ? a.outX + cx : undefined,
            outY: a.outY !== undefined ? a.outY + cy : undefined,
          })),
        });
      } else if (kind === 'polygon' || kind === 'polyline') {
        const ptsRaw = readXmlAttr(tag, 'points') ?? '';
        const nums = ptsRaw
          .trim()
          .split(/[\s,]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n));
        const anchors: VectorPathAnchor[] = [];
        for (let k = 0; k + 1 < nums.length; k += 2) {
          anchors.push({ x: nums[k], y: nums[k + 1], handleMode: 'corner' });
        }
        if (anchors.length >= 2) {
          collectedPaths.push(makePath(anchors, kind === 'polygon'));
        }
      }
    }
  } else {
    // Raw `d="..."` or bare SVG path data string
    const dMatch = trimmed.match(/d\s*=\s*["']([^"']+)["']/i);
    const dStr = dMatch ? dMatch[1] : trimmed;
    const parsed = parseSvgPathD(dStr);
    if (parsed.anchors.length > 0) collectedPaths.push(parsed);
  }

  if (collectedPaths.length === 0) return null;

  // Combine collected paths into one VectorPathData with subPaths
  const [first, ...rest] = collectedPaths;
  const allSubPaths: VectorPathData[] = [
    ...(first.subPaths ?? []),
    ...rest.flatMap((p) => [{ closed: p.closed, anchors: p.anchors }, ...(p.subPaths ?? [])]),
  ];
  const combined: VectorPathData = {
    closed: first.closed,
    anchors: first.anchors,
    subPaths: allSubPaths.length > 0 ? allSubPaths : undefined,
  };

  // Center at origin and normalize scale if path is tiny or huge
  const centered = centerPathAtOrigin(combined);
  const maxSpan = Math.max(centered.width, centered.height, 1);
  const scale = maxSpan > targetMaxDim * 1.4 || maxSpan < 48 ? targetMaxDim / maxSpan : 1;

  const scalePath = (p: VectorPathData): VectorPathData => {
    const out: VectorPathData = {
      closed: p.closed,
      anchors: p.anchors.map((a) => ({
        ...a,
        x: a.x * scale,
        y: a.y * scale,
        inX: a.inX !== undefined ? a.inX * scale : undefined,
        inY: a.inY !== undefined ? a.inY * scale : undefined,
        outX: a.outX !== undefined ? a.outX * scale : undefined,
        outY: a.outY !== undefined ? a.outY * scale : undefined,
      })),
      subPaths: p.subPaths?.map(scalePath),
    };
    out.svgPath = pathToSvgD(out);
    return out;
  };

  const finalPath = scale === 1 ? centered.path : scalePath(centered.path);
  const bounds = computePathBounds(finalPath);

  return {
    name: trimmed.includes('<svg') ? 'Imported SVG Vector' : 'Imported SVG Path',
    payload: {
      shapeType: 'path',
      width: Math.max(24, Math.round(bounds.width)),
      height: Math.max(24, Math.round(bounds.height)),
      fillColor,
      fillType: 'solid',
      strokeColor,
      strokeWidth,
      strokeDashStyle: 'solid',
      strokeAlign: 'center',
      strokeCap: 'round',
      strokeJoin: 'round',
      path: finalPath,
    },
  };
}

function buildFillStyle(
  ctx: CanvasRenderingContext2D,
  v: VectorShapePayload,
  minX: number,
  minY: number,
  width: number,
  height: number
): string | CanvasGradient | null {
  const fillType = v.fillType ?? 'solid';
  if (fillType === 'none') return null;
  if (fillType === 'solid') return v.fillColor;

  const stops: GradientStop[] =
    v.fillGradient?.stops && v.fillGradient.stops.length >= 2
      ? v.fillGradient.stops
      : [
          { offset: 0, color: v.fillColor || '#FF85B3' },
          { offset: 1, color: '#FFD23F' },
        ];

  const cx = minX + width / 2;
  const cy = minY + height / 2;

  if (fillType === 'radial-gradient') {
    const r = Math.max(8, Math.hypot(width, height) * 0.5);
    const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    for (const s of stops) {
      g.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color);
    }
    return g;
  }

  const angleRad = (((v.fillGradient?.angle ?? 45) - 90) * Math.PI) / 180;
  const halfLen = Math.max(8, (Math.abs(Math.cos(angleRad)) * width + Math.abs(Math.sin(angleRad)) * height) / 2);
  const dx = Math.cos(angleRad) * halfLen;
  const dy = Math.sin(angleRad) * halfLen;
  const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  for (const s of stops) {
    g.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color);
  }
  return g;
}

function resolveDashPattern(v: VectorShapePayload): number[] {
  const sw = Math.max(1, v.strokeWidth || 1);
  if (v.strokeDashStyle === 'dashed') return [sw * 3.2, sw * 2.2];
  if (v.strokeDashStyle === 'dotted') return [sw * 0.3, sw * 2.1];
  if (v.strokeDashStyle === 'custom' && v.dashArray && v.dashArray.length > 0) return v.dashArray;
  return v.dashArray && v.dashArray.length > 0 ? v.dashArray : [];
}

/**
 * Renders any Phase 6 rich parametric Vector Shape or editable Cubic Bezier Path
 * onto a Canvas2D context (used by both Canvas2DCompositor and WebGL2Compositor).
 */
export function drawVectorLayerToCanvas2D(
  ctx: CanvasRenderingContext2D,
  v: VectorShapePayload,
  tr: LayerTransform
): void {
  const path = resolveVectorShapePath(v);
  if (path.anchors.length === 0) return;

  ctx.save();
  ctx.translate(tr.x, tr.y);
  ctx.rotate((tr.rotation * Math.PI) / 180);
  if (tr.skewX || tr.skewY) {
    ctx.transform(1, (tr.skewY || 0) / 100, (tr.skewX || 0) / 100, 1, 0, 0);
  }
  ctx.scale((tr.flipH ? -1 : 1) * tr.scaleX, (tr.flipV ? -1 : 1) * tr.scaleY);

  const bounds = computePathBounds(path);
  const bw = Math.max(1, bounds.width || v.width);
  const bh = Math.max(1, bounds.height || v.height);

  const fillStyle = path.closed ? buildFillStyle(ctx, v, bounds.minX, bounds.minY, bw, bh) : null;
  const hasStroke = v.strokeWidth > 0 && v.strokeColor !== 'none';
  const strokeAlign = v.strokeAlign ?? 'center';
  const dash = resolveDashPattern(v);

  const applyStrokeProps = (widthMult = 1) => {
    ctx.strokeStyle = v.strokeColor;
    ctx.lineWidth = v.strokeWidth * widthMult;
    ctx.lineCap = v.strokeCap ?? 'round';
    ctx.lineJoin = v.strokeJoin ?? 'round';
    ctx.setLineDash(dash);
  };

  if (strokeAlign === 'outside' && hasStroke && path.closed) {
    // Draw double-width stroke first, then paint fill cleanly on top (for solid/opaque fills)
    // or erase inner region via offscreen when fill is 'none'.
    traceBezierPathToCanvas2D(ctx, path);
    applyStrokeProps(2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (fillStyle) {
      traceBezierPathToCanvas2D(ctx, path);
      ctx.fillStyle = fillStyle;
      ctx.fill('evenodd');
    }
  } else {
    if (fillStyle) {
      traceBezierPathToCanvas2D(ctx, path);
      ctx.fillStyle = fillStyle;
      ctx.fill('evenodd');
    }

    if (hasStroke) {
      if (strokeAlign === 'inside' && path.closed) {
        ctx.save();
        traceBezierPathToCanvas2D(ctx, path);
        ctx.clip('evenodd');
        traceBezierPathToCanvas2D(ctx, path);
        applyStrokeProps(2);
        ctx.stroke();
        ctx.restore();
      } else {
        traceBezierPathToCanvas2D(ctx, path);
        applyStrokeProps(1);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }

  // Adorable Cartoon Pig Sticker accents when shapeType === 'pig'
  if (v.shapeType === 'pig') {
    const style = v.pigStyle ?? 'face';
    const vw = v.width;
    const vh = v.height;
    const ink = v.strokeColor || '#3B1F16';

    if (style === 'snout') {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(-vw * 0.15, 0, vw * 0.08, vh * 0.13, 0, 0, Math.PI * 2);
      ctx.ellipse(vw * 0.15, 0, vw * 0.08, vh * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'face' || style === 'ears') {
      // Rosy inner snout + nostrils + cute eyes
      ctx.fillStyle = '#FFB8D9';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, v.strokeWidth * 0.65);
      ctx.beginPath();
      ctx.ellipse(0, vh * 0.1, vw * 0.21, vh * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(-vw * 0.065, vh * 0.1, vw * 0.032, vh * 0.055, 0, 0, Math.PI * 2);
      ctx.ellipse(vw * 0.065, vh * 0.1, vw * 0.032, vh * 0.055, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sparkling eyes
      ctx.beginPath();
      ctx.arc(-vw * 0.16, -vh * 0.1, vw * 0.042, 0, Math.PI * 2);
      ctx.arc(vw * 0.16, -vh * 0.1, vw * 0.042, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-vw * 0.172, -vh * 0.114, vw * 0.015, 0, Math.PI * 2);
      ctx.arc(vw * 0.148, -vh * 0.114, vw * 0.015, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'crown') {
      // Little crown gems
      ctx.fillStyle = '#FF5470';
      ctx.beginPath();
      ctx.arc(0, vh * 0.14, vw * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(-vw * 0.24, vh * 0.16, vw * 0.042, 0, Math.PI * 2);
      ctx.arc(vw * 0.24, vh * 0.16, vw * 0.042, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}
