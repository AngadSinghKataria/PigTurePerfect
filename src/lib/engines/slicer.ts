export type SliceFormat = 'png' | 'jpeg' | 'webp';

export interface CustomSlice {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  format: SliceFormat;
  scales: number[];
}

export interface SliceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GridSliceTile extends SliceRect {
  row: number;
  col: number;
  index: number;
}

export interface Point2D {
  x: number;
  y: number;
}

const ALLOWED_SCALES = [1, 2, 3] as const;
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function clampSliceRect(
  rect: Partial<SliceRect>,
  canvasWidth: number,
  canvasHeight: number
): SliceRect {
  const maxW = Math.max(1, Math.floor(Number.isFinite(canvasWidth) ? canvasWidth : 1));
  const maxH = Math.max(1, Math.floor(Number.isFinite(canvasHeight) ? canvasHeight : 1));

  const rawX = typeof rect.x === 'number' && Number.isFinite(rect.x) ? Math.round(rect.x) : 0;
  const rawY = typeof rect.y === 'number' && Number.isFinite(rect.y) ? Math.round(rect.y) : 0;

  const x = Math.max(0, Math.min(maxW - 1, rawX));
  const y = Math.max(0, Math.min(maxH - 1, rawY));

  const rawW = typeof rect.w === 'number' && Number.isFinite(rect.w) ? Math.round(rect.w) : 1;
  const rawH = typeof rect.h === 'number' && Number.isFinite(rect.h) ? Math.round(rect.h) : 1;

  const w = Math.max(1, Math.min(maxW - x, rawW));
  const h = Math.max(1, Math.min(maxH - y, rawH));

  return { x, y, w, h };
}

export function pointerToCanvasPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  canvasWidth: number,
  canvasHeight: number
): Point2D | null {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return null;
  }

  const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

  return {
    x: Math.round(nx * canvasWidth),
    y: Math.round(ny * canvasHeight),
  };
}

export function computeDragRect(
  start: Point2D | null | undefined,
  end: Point2D | null | undefined,
  canvasWidth: number,
  canvasHeight: number,
  minSize = 12
): SliceRect | null {
  if (
    !start ||
    !end ||
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.y) ||
    !Number.isFinite(end.x) ||
    !Number.isFinite(end.y) ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return null;
  }

  const maxW = Math.max(1, Math.floor(canvasWidth));
  const maxH = Math.max(1, Math.floor(canvasHeight));

  const sx = Math.max(0, Math.min(maxW, start.x));
  const sy = Math.max(0, Math.min(maxH, start.y));
  const ex = Math.max(0, Math.min(maxW, end.x));
  const ey = Math.max(0, Math.min(maxH, end.y));

  const x1 = Math.round(Math.min(sx, ex));
  const y1 = Math.round(Math.min(sy, ey));
  const x2 = Math.round(Math.max(sx, ex));
  const y2 = Math.round(Math.max(sy, ey));

  const w = x2 - x1;
  const h = y2 - y1;
  const threshold = Math.max(1, Math.floor(Number.isFinite(minSize) ? minSize : 1));

  if (w < threshold || h < threshold) {
    return null;
  }

  return clampSliceRect({ x: x1, y: y1, w, h }, maxW, maxH);
}

export function normalizeScales(scales: number[] | null | undefined): number[] {
  if (!Array.isArray(scales)) return [1];
  const valid = new Set<number>();
  for (const s of scales) {
    if ((ALLOWED_SCALES as readonly number[]).includes(s)) {
      valid.add(s);
    }
  }
  if (valid.size === 0) return [1];
  return Array.from(valid).sort((a, b) => a - b);
}

export function toggleSliceScale(scales: number[], scale: number): number[] {
  const current = normalizeScales(scales);
  if (!(ALLOWED_SCALES as readonly number[]).includes(scale)) {
    return current;
  }
  if (current.includes(scale)) {
    return current.length > 1 ? current.filter((s) => s !== scale) : current;
  }
  return [...current, scale].sort((a, b) => a - b);
}

export function nextUniqueSliceName(
  existingSlices: ReadonlyArray<Pick<CustomSlice, 'name'>>,
  prefix = 'slice'
): string {
  const used = new Set(existingSlices.map((s) => s.name.trim().toLowerCase()));
  let idx = 1;
  while (used.has(`${prefix}_${idx}`.toLowerCase())) {
    idx++;
  }
  return `${prefix}_${idx}`;
}

export function createNewCustomSlice(
  existingSlices: ReadonlyArray<CustomSlice>,
  canvasWidth: number,
  canvasHeight: number,
  id: string,
  rect?: Partial<SliceRect>,
  name?: string
): CustomSlice {
  const maxW = Math.max(1, Math.floor(Number.isFinite(canvasWidth) ? canvasWidth : 1));
  const maxH = Math.max(1, Math.floor(Number.isFinite(canvasHeight) ? canvasHeight : 1));

  let resolvedRect: SliceRect;
  if (rect) {
    resolvedRect = clampSliceRect(rect, maxW, maxH);
  } else {
    const step = existingSlices.length % 6;
    const defaultW = Math.max(1, Math.round(maxW * 0.35));
    const defaultH = Math.max(1, Math.round(maxH * 0.3));
    const maxOffsetX = Math.max(0, maxW - defaultW);
    const maxOffsetY = Math.max(0, maxH - defaultH);
    const defaultX = Math.min(maxOffsetX, Math.round(maxW * (0.08 + step * 0.08)));
    const defaultY = Math.min(maxOffsetY, Math.round(maxH * (0.08 + step * 0.08)));
    resolvedRect = clampSliceRect(
      { x: defaultX, y: defaultY, w: defaultW, h: defaultH },
      maxW,
      maxH
    );
  }

  return {
    id,
    name: name ?? nextUniqueSliceName(existingSlices),
    ...resolvedRect,
    format: 'png',
    scales: [1, 2],
  };
}

export function updateSliceRectField(
  slice: CustomSlice,
  field: 'x' | 'y' | 'w' | 'h',
  rawValue: string | number,
  canvasWidth: number,
  canvasHeight: number
): CustomSlice {
  const parsed =
    typeof rawValue === 'number'
      ? rawValue
      : rawValue.trim() === ''
        ? Number.NaN
        : Number(rawValue.trim());

  const fallback = field === 'x' || field === 'y' ? 0 : 1;
  const numericValue = Number.isFinite(parsed) ? parsed : fallback;

  const nextRect = clampSliceRect(
    {
      x: slice.x,
      y: slice.y,
      w: slice.w,
      h: slice.h,
      [field]: numericValue,
    },
    canvasWidth,
    canvasHeight
  );

  return {
    ...slice,
    ...nextRect,
  };
}

export function removeCustomSlice(
  slices: ReadonlyArray<CustomSlice>,
  idToRemove: string,
  currentSelectedId: string | null
): { slices: CustomSlice[]; selectedId: string | null } {
  const idx = slices.findIndex((s) => s.id === idToRemove);
  if (idx === -1) {
    const validSelected =
      currentSelectedId && slices.some((s) => s.id === currentSelectedId)
        ? currentSelectedId
        : slices[0]?.id ?? null;
    return { slices: [...slices], selectedId: validSelected };
  }

  const nextSlices = slices.filter((s) => s.id !== idToRemove);
  if (nextSlices.length === 0) {
    return { slices: [], selectedId: null };
  }

  if (currentSelectedId === idToRemove) {
    const nextIdx = Math.min(idx, nextSlices.length - 1);
    return { slices: nextSlices, selectedId: nextSlices[nextIdx].id };
  }

  const validSelected =
    currentSelectedId && nextSlices.some((s) => s.id === currentSelectedId)
      ? currentSelectedId
      : nextSlices[0].id;
  return { slices: nextSlices, selectedId: validSelected };
}

export function findSliceAtPoint(
  slices: ReadonlyArray<CustomSlice>,
  point: Point2D | null
): CustomSlice | null {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  for (let i = slices.length - 1; i >= 0; i--) {
    const s = slices[i];
    if (
      point.x >= s.x &&
      point.x <= s.x + s.w &&
      point.y >= s.y &&
      point.y <= s.y + s.h
    ) {
      return s;
    }
  }
  return null;
}

export function sanitizeFilename(raw: string, fallback = 'slice'): string {
  const clean = (input: string) =>
    input
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
      .replace(/\.+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[_-]+|[_-]+$/g, '')
      .slice(0, 64);

  let safe = clean(raw);
  if (!safe) {
    safe = clean(fallback) || 'slice';
  }
  if (WINDOWS_RESERVED_RE.test(safe)) {
    safe = `slice_${safe}`;
  }
  return safe;
}

export function sliceFormatMeta(format: SliceFormat): { mime: string; ext: string } {
  if (format === 'jpeg') return { mime: 'image/jpeg', ext: 'jpg' };
  if (format === 'webp') return { mime: 'image/webp', ext: 'webp' };
  return { mime: 'image/png', ext: 'png' };
}

export function formatSliceFilename(baseName: string, scale: number, format: SliceFormat): string {
  const { ext } = sliceFormatMeta(format);
  const suffix = scale === 1 ? '' : `@${scale}x`;
  return `${baseName}${suffix}.${ext}`;
}

export function allocateUniqueSliceFilenames(
  rawBaseName: string,
  format: SliceFormat,
  scales: number[],
  usedLowerNames: Set<string>,
  fallback = 'slice'
): Array<{ scale: number; filename: string }> {
  const safeBase = sanitizeFilename(rawBaseName, fallback);
  const normalizedScales = normalizeScales(scales);

  let suffixIndex = 1;
  let candidateBase = safeBase;

  while (true) {
    const candidates = normalizedScales.map((scale) =>
      formatSliceFilename(candidateBase, scale, format)
    );
    const hasCollision = candidates.some((fname) => usedLowerNames.has(fname.toLowerCase()));
    if (!hasCollision) {
      for (const fname of candidates) {
        usedLowerNames.add(fname.toLowerCase());
      }
      return normalizedScales.map((scale, i) => ({
        scale,
        filename: candidates[i],
      }));
    }
    suffixIndex++;
    candidateBase = `${safeBase}_${suffixIndex}`;
  }
}

export function updateDividerPosition(
  dividers: ReadonlyArray<number>,
  index: number,
  normalizedPos: number,
  minGap = 0.03
): number[] {
  if (index < 0 || index >= dividers.length || !Number.isFinite(normalizedPos)) {
    return [...dividers];
  }
  const gap = Math.max(0.01, Math.min(0.2, minGap));
  const clamped = Math.max(gap, Math.min(1 - gap, normalizedPos));
  return dividers.map((v, i) => (i === index ? clamped : v));
}

export function buildGridSlices(
  canvasWidth: number,
  canvasHeight: number,
  colDividers: ReadonlyArray<number>,
  rowDividers: ReadonlyArray<number>
): GridSliceTile[] {
  const maxW = Math.max(1, Math.floor(Number.isFinite(canvasWidth) ? canvasWidth : 1));
  const maxH = Math.max(1, Math.floor(Number.isFinite(canvasHeight) ? canvasHeight : 1));

  const normalizeDividers = (divs: ReadonlyArray<number>): number[] => {
    const sorted = divs
      .filter((d) => Number.isFinite(d) && d > 0 && d < 1)
      .sort((a, b) => a - b);
    const deduped: number[] = [];
    for (const d of sorted) {
      if (deduped.length === 0 || d - deduped[deduped.length - 1] >= 0.002) {
        deduped.push(d);
      }
    }
    return [0, ...deduped, 1];
  };

  const xs = normalizeDividers(colDividers);
  const ys = normalizeDividers(rowDividers);

  const tiles: GridSliceTile[] = [];
  let index = 1;
  for (let ry = 0; ry < ys.length - 1; ry++) {
    const y1 = Math.round(ys[ry] * maxH);
    const y2 = Math.round(ys[ry + 1] * maxH);
    if (y2 <= y1) continue;

    for (let cx = 0; cx < xs.length - 1; cx++) {
      const x1 = Math.round(xs[cx] * maxW);
      const x2 = Math.round(xs[cx + 1] * maxW);
      if (x2 <= x1) continue;

      const rect = clampSliceRect(
        { x: x1, y: y1, w: x2 - x1, h: y2 - y1 },
        maxW,
        maxH
      );
      tiles.push({
        ...rect,
        row: ry + 1,
        col: cx + 1,
        index: index++,
      });
    }
  }

  return tiles;
}
