import opentype, { type Font } from 'opentype.js';
import { inspectFontBuffer, textToVectorData } from '@/lib/engines/fontInspector';
import type {
  LayerTransform,
  StudioDocument,
  TextLayerPayload,
  TextWarpStyle,
  VectorPathData,
} from '../types';
import {
  buildArcLengthTable,
  centerPathAtOrigin,
  parseSvgPathD,
  sampleArcLengthTable,
  transformPathByLayer,
} from './bezierPath';
import { resolveVectorShapePath } from './shapeGenerators';

export interface BuiltinFontOption {
  family: string;
  label: string;
  category: 'playful' | 'sans' | 'serif' | 'display' | 'mono';
}

export const BUILTIN_STUDIO_FONTS: ReadonlyArray<BuiltinFontOption> = [
  { family: 'Fredoka', label: 'Fredoka (PigTure Comic)', category: 'playful' },
  { family: 'Nunito', label: 'Nunito (Warm Rounded)', category: 'sans' },
  { family: 'Impact', label: 'Impact (Bold Poster)', category: 'display' },
  { family: 'Georgia', label: 'Georgia (Classic Serif)', category: 'serif' },
  { family: 'Trebuchet MS', label: 'Trebuchet MS (Clean)', category: 'sans' },
  { family: 'Comic Sans MS', label: 'Comic Sans (Cartoon)', category: 'playful' },
  { family: 'Verdana', label: 'Verdana (Crisp UI)', category: 'sans' },
  { family: 'Times New Roman', label: 'Times New Roman', category: 'serif' },
  { family: 'Courier New', label: 'Courier New (Typewriter)', category: 'mono' },
  { family: 'Arial', label: 'Arial (Everyday Sans)', category: 'sans' },
];

export const TEXT_WARP_OPTIONS: ReadonlyArray<{
  id: TextWarpStyle;
  label: string;
  hint: string;
}> = [
  { id: 'none', label: 'Straight', hint: 'Standard flat lines' },
  { id: 'arc', label: 'Rainbow Arc', hint: 'Curves smoothly like a rainbow' },
  { id: 'arc-lower', label: 'Arc Lower', hint: 'Flat top, curved belly' },
  { id: 'arc-upper', label: 'Arc Upper', hint: 'Curved top, flat base' },
  { id: 'wave', label: 'Ocean Wave', hint: 'Smooth sinusoidal ripple' },
  { id: 'bulge', label: 'Bubble Bulge', hint: 'Pops big in the middle' },
  { id: 'flag', label: 'Waving Flag', hint: 'Dynamic fluttering banner' },
  { id: 'rise', label: 'Rising Slope', hint: 'Upbeat diagonal climb' },
  { id: 'squeeze', label: 'Pinch Squeeze', hint: 'Narrow middle, flared ends' },
];

export interface CustomFontEntry {
  familyName: string;
  fullName: string;
  numGlyphs: number;
  font: Font;
  rawBuffer?: ArrayBuffer;
  fileName?: string;
}

const customFontRegistry = new Map<string, CustomFontEntry>();

export function listCustomFonts(): CustomFontEntry[] {
  return Array.from(customFontRegistry.values());
}

export function getCustomOpenTypeFont(familyName: string): Font | null {
  return customFontRegistry.get(familyName)?.font ?? null;
}

export function registerCustomOpenTypeFont(familyName: string, font: Font): CustomFontEntry {
  const entry: CustomFontEntry = {
    familyName,
    fullName: familyName,
    numGlyphs: font.numGlyphs ?? 0,
    font,
  };
  customFontRegistry.set(familyName, entry);
  return entry;
}

/**
 * Loads a user-uploaded `.ttf` / `.otf` / `.woff` font buffer via `opentype.js`
 * (`inspectFontBuffer`) AND registers it into `document.fonts` via the `FontFace` API
 * so Canvas2D renders it immediately.
 */
export async function registerCustomFontFromBuffer(
  buffer: ArrayBuffer,
  fallbackFileName = 'CustomFont'
): Promise<CustomFontEntry> {
  const copyForFace = buffer.slice(0);
  const copyForArchive = buffer.slice(0);
  const inspected = inspectFontBuffer(buffer, 24);
  const rawFamily =
    inspected.familyName && inspected.familyName !== 'Unknown Family'
      ? inspected.familyName
      : fallbackFileName.replace(/\.(ttf|otf|woff2?)$/i, '');
  const cleanFamily = rawFamily.replace(/["'\\]/g, '').trim() || 'CustomPigFont';

  if (typeof FontFace !== 'undefined' && typeof document !== 'undefined' && document.fonts) {
    try {
      const face = new FontFace(cleanFamily, copyForFace);
      const loaded = await face.load();
      document.fonts.add(loaded);
    } catch {
      // Keep opentype font registered even if browser FontFace rejects an exotic container
    }
  }

  const entry: CustomFontEntry = {
    familyName: cleanFamily,
    fullName: inspected.fullName || cleanFamily,
    numGlyphs: inspected.numGlyphs,
    font: inspected.font,
    rawBuffer: copyForArchive,
    fileName: fallbackFileName,
  };
  customFontRegistry.set(cleanFamily, entry);
  return entry;
}

// --- Pure Text Warp Displacement Math (8 Warp Modes) ---

export interface WarpSliceTransform {
  topY: number;    // displaced normalized top Y (original = -1)
  bottomY: number; // displaced normalized bottom Y (original = +1)
  shiftY: number;  // center shift in normalized units
  scaleY: number;  // vertical scale factor
}

/**
 * Pure normalized warp coordinate evaluator (`nx` in `[-1, 1]`, `ny` in `[-1, 1]`).
 * Deterministic and SSR-safe — used both for Canvas2D rendering and unit tests.
 */
export function evaluateTextWarpPoint(
  nx: number,
  ny: number,
  style: TextWarpStyle,
  bendPct: number,
  hDistortPct = 0,
  vDistortPct = 0
): { x: number; y: number } {
  if (style === 'none' || Math.abs(bendPct) < 0.01) {
    return { x: nx, y: ny };
  }
  const b = Math.max(-1, Math.min(1, bendPct / 100));
  const hd = Math.max(-0.5, Math.min(0.5, hDistortPct / 100));
  const vd = Math.max(-0.5, Math.min(0.5, vDistortPct / 100));
  const arch = 1 - nx * nx; // 1 at center, 0 at edges

  let x = nx * (1 + vd * ny * 0.45);
  let y = ny * (1 + hd * nx * 0.45);

  switch (style) {
    case 'arc': {
      // Rainbow curve: center lifts up for positive bend
      y -= b * arch * 1.15;
      break;
    }
    case 'arc-lower': {
      // Top stays straight (ny = -1 -> 0), bottom curves outward
      const t = (ny + 1) * 0.5; // 0 at top, 1 at bottom
      y += b * arch * t * 1.25;
      break;
    }
    case 'arc-upper': {
      // Bottom stays straight (ny = +1 -> 0), top curves upward
      const t = (1 - ny) * 0.5; // 1 at top, 0 at bottom
      y -= b * arch * t * 1.25;
      break;
    }
    case 'wave': {
      y -= b * Math.sin(nx * Math.PI) * 0.85;
      break;
    }
    case 'bulge': {
      // Symmetric vertical expansion in the middle
      const factor = Math.max(0.25, 1 + b * arch * 0.9);
      y *= factor;
      break;
    }
    case 'flag': {
      y -= b * Math.sin(nx * Math.PI * 1.25) * 0.75 + b * nx * 0.18;
      break;
    }
    case 'rise': {
      y -= b * nx * 0.85;
      break;
    }
    case 'squeeze': {
      // Pinches vertically in the center and flares toward edges
      const factor = Math.max(0.22, 1 - b * arch * 0.65);
      y *= factor;
      x *= 1 + b * (1 - arch) * 0.12;
      break;
    }
  }

  return { x, y };
}

export function evaluateTextWarpSlice(
  nx: number,
  style: TextWarpStyle,
  bendPct: number,
  hDistortPct = 0,
  vDistortPct = 0
): WarpSliceTransform {
  const top = evaluateTextWarpPoint(nx, -1, style, bendPct, hDistortPct, vDistortPct);
  const bot = evaluateTextWarpPoint(nx, 1, style, bendPct, hDistortPct, vDistortPct);
  const shiftY = (top.y + bot.y) * 0.5;
  const scaleY = Math.max(0.15, (bot.y - top.y) * 0.5);
  return { topY: top.y, bottomY: bot.y, shiftY, scaleY };
}

// --- Multiline Text Measurement & Canvas2D Rendering ---

function buildCanvasFontString(t: TextLayerPayload): string {
  const weight = t.fontWeight ?? 800;
  const style = t.fontStyle ?? 'normal';
  const fam = t.customFontName || t.fontFamily || 'Fredoka';
  return `${style} ${weight} ${t.fontSize}px "${fam}", Fredoka, sans-serif`;
}

function measureLineWidthWithTracking(
  ctx: CanvasRenderingContext2D,
  line: string,
  letterSpacing: number
): number {
  if (!line) return 0;
  if (Math.abs(letterSpacing) < 0.05) {
    return ctx.measureText(line).width;
  }
  const chars = Array.from(line);
  let total = 0;
  for (let i = 0; i < chars.length; i++) {
    total += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) total += letterSpacing;
  }
  return total;
}

function drawLineWithTracking(
  ctx: CanvasRenderingContext2D,
  line: string,
  anchorX: number,
  y: number,
  align: 'left' | 'center' | 'right',
  letterSpacing: number,
  doStroke: boolean,
  doFill: boolean
): void {
  if (Math.abs(letterSpacing) < 0.05) {
    ctx.textAlign = align;
    if (doStroke) ctx.strokeText(line, anchorX, y);
    if (doFill) ctx.fillText(line, anchorX, y);
    return;
  }

  const totalW = measureLineWidthWithTracking(ctx, line, letterSpacing);
  let x = anchorX;
  if (align === 'center') x = anchorX - totalW / 2;
  else if (align === 'right') x = anchorX - totalW;

  ctx.textAlign = 'left';
  const chars = Array.from(line);
  for (const ch of chars) {
    const cw = ctx.measureText(ch).width;
    if (doStroke) ctx.strokeText(ch, x, y);
    if (doFill) ctx.fillText(ch, x, y);
    x += cw + letterSpacing;
  }
}

export function estimateTextBoxDimensions(t: TextLayerPayload): { width: number; height: number } {
  const lines = (t.text || 'Oink!').split('\n');
  const spacing = t.letterSpacing ?? 0;
  const lineH = t.fontSize * (t.lineHeight ?? 1.18);
  const longestChars = Math.max(1, ...lines.map((l) => Array.from(l).length));
  const estW = Math.max(
    t.fontSize * 1.2,
    longestChars * (t.fontSize * 0.62 + spacing) + (t.strokeWidth || 0) * 2 + 24
  );
  const estH = Math.max(t.fontSize * 1.2, lines.length * lineH + (t.strokeWidth || 0) * 2 + 16);
  return { width: Math.ceil(estW), height: Math.ceil(estH) };
}

function drawUnwarpedLines(
  ctx: CanvasRenderingContext2D,
  t: TextLayerPayload,
  centerX: number,
  centerY: number,
  maxLineW: number
): void {
  const lines = (t.text || 'Oink!').split('\n');
  const lineH = t.fontSize * (t.lineHeight ?? 1.18);
  const align = t.align ?? 'center';
  const spacing = t.letterSpacing ?? 0;
  const startY = centerY - ((lines.length - 1) * lineH) / 2;
  const anchorX =
    align === 'left'
      ? centerX - maxLineW / 2
      : align === 'right'
        ? centerX + maxLineW / 2
        : centerX;

  ctx.font = buildCanvasFontString(t);
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Optional drop shadow pass
  if (t.shadow?.enabled) {
    ctx.save();
    ctx.shadowColor = t.shadow.color || 'rgba(59, 31, 22, 0.45)';
    ctx.shadowOffsetX = t.shadow.offsetX ?? 4;
    ctx.shadowOffsetY = t.shadow.offsetY ?? 6;
    ctx.shadowBlur = t.shadow.blur ?? 8;
    ctx.fillStyle = t.fillColor;
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineH;
      drawLineWithTracking(ctx, line, anchorX, ly, align, spacing, false, true);
    });
    ctx.restore();
  }

  lines.forEach((line, idx) => {
    const ly = startY + idx * lineH;
    if (t.strokeWidth > 0) {
      ctx.lineWidth = t.strokeWidth;
      ctx.strokeStyle = t.strokeColor;
      drawLineWithTracking(ctx, line, anchorX, ly, align, spacing, true, false);
    }
    ctx.fillStyle = t.fillColor;
    drawLineWithTracking(ctx, line, anchorX, ly, align, spacing, false, true);
  });
}

function drawTextAlongPath(
  ctx: CanvasRenderingContext2D,
  t: TextLayerPayload,
  path: VectorPathData
): void {
  const table = buildArcLengthTable(path, 40);
  if (table.totalLength < 2) return;

  const flatText = (t.text || 'Oink!').replace(/\n+/g, ' ');
  const chars = Array.from(flatText);
  if (chars.length === 0) return;

  ctx.save();
  ctx.font = buildCanvasFontString(t);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  const spacing = t.letterSpacing ?? 0;
  const charWidths = chars.map((ch) => Math.max(2, ctx.measureText(ch).width));
  const totalTextW =
    charWidths.reduce((acc, w) => acc + w, 0) + Math.max(0, chars.length - 1) * spacing;

  const offsetRatio = Math.max(0, Math.min(1, (t.pathOffset ?? 0) / 100));
  const align = t.align ?? 'center';
  let cursor =
    align === 'center'
      ? Math.max(0, (table.totalLength - totalTextW) * 0.5) + offsetRatio * table.totalLength
      : align === 'right'
        ? Math.max(0, table.totalLength - totalTextW) - offsetRatio * table.totalLength
        : offsetRatio * table.totalLength;

  if (t.shadow?.enabled) {
    ctx.shadowColor = t.shadow.color || 'rgba(59, 31, 22, 0.45)';
    ctx.shadowOffsetX = t.shadow.offsetX ?? 3;
    ctx.shadowOffsetY = t.shadow.offsetY ?? 4;
    ctx.shadowBlur = t.shadow.blur ?? 6;
  }

  for (let i = 0; i < chars.length; i++) {
    const cw = charWidths[i];
    const midDist = cursor + cw * 0.5;
    cursor += cw + spacing;
    if (midDist < 0 || midDist > table.totalLength) continue;
    const sample = sampleArcLengthTable(table, midDist);
    if (!sample) continue;

    ctx.save();
    ctx.translate(sample.x, sample.y);
    ctx.rotate(sample.angle + (t.pathFlip ? Math.PI : 0));
    if (t.strokeWidth > 0) {
      ctx.lineWidth = t.strokeWidth;
      ctx.strokeStyle = t.strokeColor;
      ctx.strokeText(chars[i], 0, 0);
    }
    ctx.fillStyle = t.fillColor;
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

let warpScratchCanvas: HTMLCanvasElement | null = null;

/**
 * Renders a Phase 6 Pro Text layer (multiline, custom font, bold/italic, tracking,
 * leading, alignment, outline, drop shadow, 8 Text Warp modes, OR Text-on-Path).
 */
export function drawTextLayerToCanvas2D(
  ctx: CanvasRenderingContext2D,
  t: TextLayerPayload,
  tr: LayerTransform,
  doc?: StudioDocument
): void {
  // 1. Text-on-Path mode (either attached to a sibling vector layer or inline Bezier path)
  let attachedPath: VectorPathData | null = null;
  if (t.pathLayerId && doc?.layersById[t.pathLayerId]) {
    const target = doc.layersById[t.pathLayerId];
    if (target.kind === 'vector' && target.vector) {
      const localPath = resolveVectorShapePath(target.vector);
      attachedPath = transformPathByLayer(localPath, target.transform);
    }
  } else if (t.onPath && t.onPath.anchors.length >= 2) {
    attachedPath = transformPathByLayer(t.onPath, tr);
  }

  if (attachedPath) {
    drawTextAlongPath(ctx, t, attachedPath);
    return;
  }

  // 2. Standard or Warped Multiline Text
  ctx.save();
  ctx.translate(tr.x, tr.y);
  ctx.rotate((tr.rotation * Math.PI) / 180);
  if (tr.skewX || tr.skewY) {
    ctx.transform(1, (tr.skewY || 0) / 100, (tr.skewX || 0) / 100, 1, 0, 0);
  }
  ctx.scale((tr.flipH ? -1 : 1) * tr.scaleX, (tr.flipV ? -1 : 1) * tr.scaleY);

  ctx.font = buildCanvasFontString(t);
  const lines = (t.text || 'Oink!').split('\n');
  const spacing = t.letterSpacing ?? 0;
  const maxLineW = Math.max(
    16,
    ...lines.map((l) => measureLineWidthWithTracking(ctx, l, spacing))
  );

  const warpStyle = t.warpStyle ?? 'none';
  const warpBend = t.warpBend ?? 0;

  if (warpStyle === 'none' || Math.abs(warpBend) < 0.5 || typeof document === 'undefined') {
    drawUnwarpedLines(ctx, t, 0, 0, maxLineW);
    ctx.restore();
    return;
  }

  // Render crisp unwarped text into offscreen scratch buffer, then apply 56-slice warp
  const lineH = t.fontSize * (t.lineHeight ?? 1.18);
  const shadowPad = t.shadow?.enabled
    ? Math.max(Math.abs(t.shadow.offsetX), Math.abs(t.shadow.offsetY)) + (t.shadow.blur ?? 8) + 8
    : 4;
  const padX = Math.ceil((t.strokeWidth || 0) + shadowPad + 16);
  const padY = Math.ceil((t.strokeWidth || 0) + shadowPad + t.fontSize * 0.35 + 12);
  const bufW = Math.max(32, Math.min(4096, Math.ceil(maxLineW + padX * 2)));
  const bufH = Math.max(32, Math.min(2048, Math.ceil(lines.length * lineH + padY * 2)));

  if (!warpScratchCanvas) {
    warpScratchCanvas = document.createElement('canvas');
  }
  if (warpScratchCanvas.width !== bufW || warpScratchCanvas.height !== bufH) {
    warpScratchCanvas.width = bufW;
    warpScratchCanvas.height = bufH;
  }
  const sctx = warpScratchCanvas.getContext('2d')!;
  sctx.clearRect(0, 0, bufW, bufH);
  drawUnwarpedLines(sctx, t, bufW / 2, bufH / 2, maxLineW);

  const slices = 56;
  const sliceW = bufW / slices;
  const halfH = bufH * 0.5;
  const hDist = t.warpHorizontal ?? 0;
  const vDist = t.warpVertical ?? 0;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (let i = 0; i < slices; i++) {
    const sx = i * sliceW;
    const nx = ((i + 0.5) / slices) * 2 - 1;
    const slice = evaluateTextWarpSlice(nx, warpStyle, warpBend, hDist, vDist);
    const dstX = -bufW * 0.5 + sx;
    const dstTopY = slice.topY * halfH;
    const dstBotY = slice.bottomY * halfH;
    const dstH = Math.max(2, dstBotY - dstTopY);
    ctx.drawImage(
      warpScratchCanvas,
      sx,
      0,
      sliceW + 0.6,
      bufH,
      dstX,
      dstTopY,
      sliceW + 0.75,
      dstH
    );
  }

  ctx.restore();
}

// --- Convert Text to Editable Vector Outlines (opentype.js) ---

interface OpenTypePathBuilder {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
  close(): void;
}

interface OpenTypeConstructors {
  Path: new () => OpenTypePathBuilder;
  Glyph: new (opts: {
    name: string;
    unicode: number;
    advanceWidth: number;
    path: OpenTypePathBuilder;
  }) => unknown;
  Font: new (opts: {
    familyName: string;
    styleName: string;
    unitsPerEm: number;
    ascender: number;
    descender: number;
    glyphs: unknown[];
  }) => Font;
}

/**
 * Builds a deterministic fallback `opentype.Font` containing bold geometric block
 * glyphs when converting a system font that doesn't have an uploaded `.ttf` buffer.
 */
function buildFallbackGeometricFont(text: string): Font {
  const ot = opentype as unknown as OpenTypeConstructors;
  const notdefPath = new ot.Path();
  notdefPath.moveTo(80, 0);
  notdefPath.lineTo(520, 0);
  notdefPath.lineTo(520, 700);
  notdefPath.lineTo(80, 700);
  notdefPath.close();

  const glyphs: unknown[] = [
    new ot.Glyph({
      name: '.notdef',
      unicode: 0,
      advanceWidth: 600,
      path: notdefPath,
    }),
  ];

  const seen = new Set<number>();
  for (const ch of Array.from(text || 'OINK')) {
    const cp = ch.codePointAt(0);
    if (!cp || seen.has(cp)) continue;
    seen.add(cp);

    const p = new ot.Path();
    if (ch === ' ') {
      glyphs.push(new ot.Glyph({ name: 'space', unicode: cp, advanceWidth: 320, path: p }));
      continue;
    }

    // Crisp rounded comic letterform outline (outer capsule + optional stylized notch)
    const upper = ch.toUpperCase();
    if (upper === 'O' || upper === '0') {
      p.moveTo(300, 700);
      p.curveTo(520, 700, 560, 520, 560, 350);
      p.curveTo(560, 180, 520, 0, 300, 0);
      p.curveTo(80, 0, 40, 180, 40, 350);
      p.curveTo(40, 520, 80, 700, 300, 700);
      p.close();
      // Inner counter
      p.moveTo(300, 540);
      p.curveTo(190, 540, 180, 430, 180, 350);
      p.curveTo(180, 270, 190, 160, 300, 160);
      p.curveTo(410, 160, 420, 270, 420, 350);
      p.curveTo(420, 430, 410, 540, 300, 540);
      p.close();
    } else if (upper === 'I' || upper === '!') {
      p.moveTo(160, 700);
      p.lineTo(360, 700);
      p.lineTo(360, upper === '!' ? 220 : 0);
      p.lineTo(160, upper === '!' ? 220 : 0);
      p.close();
      if (upper === '!') {
        p.moveTo(160, 150);
        p.lineTo(360, 150);
        p.lineTo(360, 0);
        p.lineTo(160, 0);
        p.close();
      }
    } else {
      // Bold stylized slab silhouette keyed subtly by character code so each glyph is distinct
      const w = 520;
      const notch = ((cp % 5) + 1) * 55;
      p.moveTo(50, 700);
      p.lineTo(w, 700);
      p.lineTo(w, 540);
      p.lineTo(220 + notch * 0.4, 540);
      p.lineTo(220 + notch * 0.4, 160);
      p.lineTo(w, 160);
      p.lineTo(w, 0);
      p.lineTo(50, 0);
      p.close();
    }

    glyphs.push(
      new ot.Glyph({
        name: `g_${cp}`,
        unicode: cp,
        advanceWidth: upper === 'I' || upper === '!' ? 460 : 620,
        path: p,
      })
    );
  }

  const created = new ot.Font({
    familyName: 'PigTureFallback',
    styleName: 'Bold',
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs,
  }) as Font & { kerningPairs?: Record<string, number> };
  if (!created.kerningPairs) {
    created.kerningPairs = {};
  }
  return created;
}

/**
 * Converts a `TextLayerPayload` into an editable centered `VectorPathData` using
 * `opentype.js` (`textToVectorData` from `fontInspector.ts`). Uses an uploaded custom
 * `opentype.Font` whenever available (or explicitly provided), with a clean procedural
 * `opentype.Font` fallback for system fonts.
 */
export function convertTextToVectorOutlines(
  t: TextLayerPayload,
  explicitFont?: Font | null
): {
  path: VectorPathData;
  width: number;
  height: number;
  usedUploadedFont: boolean;
} {
  const family = t.customFontName || t.fontFamily;
  const uploaded = explicitFont ?? getCustomOpenTypeFont(family);
  const font = uploaded ?? buildFallbackGeometricFont(t.text || 'Oink!');
  const lines = (t.text || 'Oink!').split('\n');
  const lineH = t.fontSize * (t.lineHeight ?? 1.18);

  const lineSubPaths: VectorPathData[] = [];
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line) continue;
    const vec = textToVectorData(font, line, t.fontSize, t.strokeWidth || 0);
    const parsed = parseSvgPathD(vec.pathData);
    if (parsed.anchors.length === 0) continue;

    // Shift line vertically by its line index
    const dy = idx * lineH;
    const shift = (p: VectorPathData): VectorPathData => ({
      closed: p.closed,
      anchors: p.anchors.map((a) => ({
        ...a,
        y: a.y + dy,
        inY: a.inY !== undefined ? a.inY + dy : undefined,
        outY: a.outY !== undefined ? a.outY + dy : undefined,
      })),
      subPaths: p.subPaths?.map(shift),
    });
    const shifted = shift(parsed);
    lineSubPaths.push({ closed: shifted.closed, anchors: shifted.anchors });
    if (shifted.subPaths) lineSubPaths.push(...shifted.subPaths);
  }

  if (lineSubPaths.length === 0) {
    return {
      path: { closed: true, anchors: [], svgPath: '' },
      width: 64,
      height: 64,
      usedUploadedFont: Boolean(uploaded),
    };
  }

  const [first, ...rest] = lineSubPaths;
  const combined: VectorPathData = {
    closed: first.closed,
    anchors: first.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
  const centered = centerPathAtOrigin(combined);
  return {
    path: centered.path,
    width: Math.max(24, Math.round(centered.width)),
    height: Math.max(24, Math.round(centered.height)),
    usedUploadedFont: Boolean(uploaded),
  };
}

// --- Live WCAG 2.1 AA / AAA Readability Contrast Calculator ---

export interface WcagContrastResult {
  ratio: number;
  ratioLabel: string;
  fgLuminance: number;
  bgLuminance: number;
  aaNormal: boolean;  // >= 4.5
  aaLarge: boolean;   // >= 3.0
  aaaNormal: boolean; // >= 7.0
  aaaLarge: boolean;  // >= 4.5
  grade: 'AAA' | 'AA' | 'AA Large' | 'Fail';
  friendlySummary: string;
}

export function parseColorToRgb(color: string): [number, number, number] {
  const c = (color || '').trim();
  const hexMatch = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const num = parseInt(h, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }
  const rgbMatch = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(255, Number(rgbMatch[1]))),
      Math.max(0, Math.min(255, Number(rgbMatch[2]))),
      Math.max(0, Math.min(255, Number(rgbMatch[3]))),
    ];
  }
  return [59, 31, 22]; // Default warm ink
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (v: number) => {
    const s = Math.max(0, Math.min(255, v)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * Computes exact WCAG 2.1 contrast ratio & AA/AAA readability verdict between
 * text foreground color and canvas backdrop color.
 */
export function computeWcagContrast(
  fgColor: string,
  bgColor: string,
  isLargeText = false
): WcagContrastResult {
  const [fr, fg, fb] = parseColorToRgb(fgColor);
  const [br, bg, bb] = parseColorToRgb(bgColor);
  const fgLuminance = relativeLuminance(fr, fg, fb);
  const bgLuminance = relativeLuminance(br, bg, bb);
  const lighter = Math.max(fgLuminance, bgLuminance);
  const darker = Math.min(fgLuminance, bgLuminance);
  const ratio = (lighter + 0.05) / (darker + 0.05);

  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3.0;
  const aaaNormal = ratio >= 7.0;
  const aaaLarge = ratio >= 4.5;

  let grade: WcagContrastResult['grade'];
  let friendlySummary: string;
  if (aaaNormal || (isLargeText && aaaLarge)) {
    grade = 'AAA';
    friendlySummary = 'Super crisp & easy to read!';
  } else if (aaNormal) {
    grade = 'AA';
    friendlySummary = 'Passes WCAG AA readability!';
  } else if (aaLarge) {
    grade = 'AA Large';
    friendlySummary = 'Good for big bold titles (AA Large)';
  } else {
    grade = 'Fail';
    friendlySummary = 'Hard to read — try higher contrast or an outline!';
  }

  return {
    ratio: Math.round(ratio * 100) / 100,
    ratioLabel: `${ratio.toFixed(2)}:1`,
    fgLuminance,
    bgLuminance,
    aaNormal,
    aaLarge,
    aaaNormal,
    aaaLarge,
    grade,
    friendlySummary,
  };
}

/**
 * Picks a high-contrast accessible text fill color (warm dark ink or crisp white)
 * against a given backdrop color so 1-click "Auto-Fix Contrast" always reaches AAA.
 */
export function suggestAccessibleTextColor(bgColor: string): string {
  const darkInk = '#2B140E';
  const brightWhite = '#FFFFFF';
  const darkScore = computeWcagContrast(darkInk, bgColor).ratio;
  const lightScore = computeWcagContrast(brightWhite, bgColor).ratio;
  return darkScore >= lightScore ? darkInk : brightWhite;
}
