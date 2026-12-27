export type BoxMode = 'none' | 'speech' | 'custom';

export type DialogPreset =
  | 'comic-box'
  | 'rounded-dialog'
  | 'rpg-dialog'
  | 'thought-cloud'
  | 'shout-burst';

export type TailDirection =
  | 'bottom-left'
  | 'bottom-right'
  | 'top-left'
  | 'top-right'
  | 'none';

export type DragMode = 'auto' | 'text' | 'box';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type CustomImageFit = 'stretch' | 'contain';

export type HitTarget =
  | { kind: 'handle'; handle: ResizeHandle }
  | { kind: 'text' }
  | { kind: 'box' }
  | { kind: 'none' };

export interface Point2D {
  x: number;
  y: number;
}

export interface DialogBoxGeometry {
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  textOffsetX: number;
  textOffsetY: number;
}

export interface DialogBoxStyle {
  mode: BoxMode;
  preset: DialogPreset;
  tailDirection: TailDirection;
  fillColor: string;
  fillOpacity: number; // 0..1
  borderColor: string;
  borderWidth: number; // 0..16
  cornerRadius: number; // 0..80
  speakerName: string;
  showSpeakerTag: boolean;
  useCustomImage: boolean;
  customImageFit: CustomImageFit;
}

export interface BoxBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface TextMetricsBox {
  width: number;
  height: number;
}

export interface DrawRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DialogPresetDefinition {
  id: DialogPreset;
  label: string;
  description: string;
  defaults: Partial<DialogBoxStyle>;
}

export const MIN_BOX_WIDTH = 120;
export const MIN_BOX_HEIGHT = 72;
export const BOX_CANVAS_MARGIN = 12;
export const BOX_INNER_PADDING = 18;
export const ALL_RESIZE_HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export const DIALOG_PRESETS: DialogPresetDefinition[] = [
  {
    id: 'comic-box',
    label: 'Comic Box',
    description: 'Bold cartoon caption box with crisp ink lines',
    defaults: {
      fillColor: '#FFF8D6',
      fillOpacity: 1,
      borderColor: '#3B1F16',
      borderWidth: 6,
      cornerRadius: 12,
      tailDirection: 'none',
      showSpeakerTag: false,
    },
  },
  {
    id: 'rounded-dialog',
    label: 'Rounded Dialog',
    description: 'Soft, cozy speech card with smooth rounded corners',
    defaults: {
      fillColor: '#FFFFFF',
      fillOpacity: 0.96,
      borderColor: '#3B1F16',
      borderWidth: 5,
      cornerRadius: 34,
      tailDirection: 'bottom-left',
      showSpeakerTag: false,
    },
  },
  {
    id: 'rpg-dialog',
    label: 'RPG / Game Box',
    description: 'Classic adventure game box with a speaker name badge',
    defaults: {
      fillColor: '#1E1B4B',
      fillOpacity: 0.94,
      borderColor: '#FFD23F',
      borderWidth: 6,
      cornerRadius: 18,
      tailDirection: 'none',
      showSpeakerTag: true,
      speakerName: 'Sir Oinks',
    },
  },
  {
    id: 'thought-cloud',
    label: 'Thought Cloud',
    description: 'Fluffy daydream cloud with little trailing bubbles',
    defaults: {
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      borderColor: '#3B1F16',
      borderWidth: 5,
      cornerRadius: 40,
      tailDirection: 'bottom-left',
      showSpeakerTag: false,
    },
  },
  {
    id: 'shout-burst',
    label: 'Shout Burst',
    description: 'Spiky comic action burst for loud exclamations',
    defaults: {
      fillColor: '#FFD23F',
      fillOpacity: 1,
      borderColor: '#3B1F16',
      borderWidth: 6,
      cornerRadius: 0,
      tailDirection: 'none',
      showSpeakerTag: false,
    },
  },
];

export function getDialogPreset(id: DialogPreset): DialogPresetDefinition {
  return DIALOG_PRESETS.find((p) => p.id === id) ?? DIALOG_PRESETS[0];
}

export function applyDialogPreset(current: DialogBoxStyle, presetId: DialogPreset): DialogBoxStyle {
  const def = getDialogPreset(presetId);
  return {
    ...current,
    mode: 'custom',
    preset: presetId,
    useCustomImage: false,
    ...def.defaults,
    speakerName: current.speakerName || def.defaults.speakerName || 'Sir Oinks',
  };
}

export function createDefaultBoxGeometry(
  canvasWidth: number,
  canvasHeight: number
): DialogBoxGeometry {
  const maxW = Math.max(MIN_BOX_WIDTH, canvasWidth - BOX_CANVAS_MARGIN * 2);
  const maxH = Math.max(MIN_BOX_HEIGHT, canvasHeight - BOX_CANVAS_MARGIN * 2);
  const boxWidth = clamp(Math.round(Math.min(canvasWidth * 0.76, 680)), MIN_BOX_WIDTH, maxW);
  const boxHeight = clamp(Math.round(Math.min(canvasHeight * 0.44, 210)), MIN_BOX_HEIGHT, maxH);
  return {
    boxX: Math.round(canvasWidth / 2),
    boxY: Math.round(canvasHeight / 2 - 10),
    boxWidth,
    boxHeight,
    textOffsetX: 0,
    textOffsetY: 0,
  };
}

export function createDefaultBoxStyle(): DialogBoxStyle {
  return {
    mode: 'speech',
    preset: 'rounded-dialog',
    tailDirection: 'bottom-left',
    fillColor: '#FFFFFF',
    fillOpacity: 1,
    borderColor: '#3B1F16',
    borderWidth: 6,
    cornerRadius: 34,
    speakerName: 'Sir Oinks',
    showSpeakerTag: false,
    useCustomImage: false,
    customImageFit: 'stretch',
  };
}

export function clamp(val: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.max(min, Math.min(max, val));
}

export function getBoxBounds(geom: DialogBoxGeometry): BoxBounds {
  const halfW = geom.boxWidth / 2;
  const halfH = geom.boxHeight / 2;
  return {
    left: geom.boxX - halfW,
    top: geom.boxY - halfH,
    right: geom.boxX + halfW,
    bottom: geom.boxY + halfH,
    width: geom.boxWidth,
    height: geom.boxHeight,
    cx: geom.boxX,
    cy: geom.boxY,
  };
}

export function getMaxBoxDimensions(canvasWidth: number, canvasHeight: number): {
  maxWidth: number;
  maxHeight: number;
} {
  return {
    maxWidth: Math.max(MIN_BOX_WIDTH, Math.round(canvasWidth - BOX_CANVAS_MARGIN * 2)),
    maxHeight: Math.max(MIN_BOX_HEIGHT, Math.round(canvasHeight - BOX_CANVAS_MARGIN * 2)),
  };
}

export function clampBoxSize(
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number
): { boxWidth: number; boxHeight: number } {
  const { maxWidth, maxHeight } = getMaxBoxDimensions(canvasWidth, canvasHeight);
  return {
    boxWidth: Math.round(clamp(width, MIN_BOX_WIDTH, maxWidth)),
    boxHeight: Math.round(clamp(height, MIN_BOX_HEIGHT, maxHeight)),
  };
}

export function clampBoxCenter(
  boxX: number,
  boxY: number,
  boxWidth: number,
  boxHeight: number,
  canvasWidth: number,
  canvasHeight: number
): { boxX: number; boxY: number } {
  const halfW = boxWidth / 2;
  const halfH = boxHeight / 2;
  const minX = Math.min(canvasWidth / 2, BOX_CANVAS_MARGIN + halfW);
  const maxX = Math.max(canvasWidth / 2, canvasWidth - BOX_CANVAS_MARGIN - halfW);
  const minY = Math.min(canvasHeight / 2, BOX_CANVAS_MARGIN + halfH);
  const maxY = Math.max(canvasHeight / 2, canvasHeight - BOX_CANVAS_MARGIN - halfH);
  return {
    boxX: Math.round(clamp(boxX, minX, maxX)),
    boxY: Math.round(clamp(boxY, minY, maxY)),
  };
}

export function updateBoxDimensions(
  geom: DialogBoxGeometry,
  nextWidth: number,
  nextHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  keepTextInsideBox: boolean,
  textMetrics: TextMetricsBox
): DialogBoxGeometry {
  const { boxWidth, boxHeight } = clampBoxSize(nextWidth, nextHeight, canvasWidth, canvasHeight);
  const { boxX, boxY } = clampBoxCenter(
    geom.boxX,
    geom.boxY,
    boxWidth,
    boxHeight,
    canvasWidth,
    canvasHeight
  );
  const clampedOffset = clampTextOffset(
    geom.textOffsetX,
    geom.textOffsetY,
    boxWidth,
    boxHeight,
    textMetrics,
    keepTextInsideBox,
    canvasWidth,
    canvasHeight,
    boxX,
    boxY
  );
  return {
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    textOffsetX: clampedOffset.textOffsetX,
    textOffsetY: clampedOffset.textOffsetY,
  };
}

export function clampBoxGeometryToCanvas(
  geom: DialogBoxGeometry,
  canvasWidth: number,
  canvasHeight: number,
  keepTextInsideBox = false,
  textMetrics: TextMetricsBox = { width: 0, height: 0 }
): DialogBoxGeometry {
  return updateBoxDimensions(
    geom,
    geom.boxWidth,
    geom.boxHeight,
    canvasWidth,
    canvasHeight,
    keepTextInsideBox,
    textMetrics
  );
}

export function getTextPosition(geom: DialogBoxGeometry): Point2D {
  return {
    x: geom.boxX + geom.textOffsetX,
    y: geom.boxY + geom.textOffsetY,
  };
}

export function getTextBounds(geom: DialogBoxGeometry, textMetrics: TextMetricsBox): BoxBounds {
  const pos = getTextPosition(geom);
  const w = Math.max(24, textMetrics.width);
  const h = Math.max(24, textMetrics.height);
  return {
    left: pos.x - w / 2,
    top: pos.y - h / 2,
    right: pos.x + w / 2,
    bottom: pos.y + h / 2,
    width: w,
    height: h,
    cx: pos.x,
    cy: pos.y,
  };
}

export function getTextOffsetLimits(
  boxWidth: number,
  boxHeight: number,
  textMetrics: TextMetricsBox,
  padding = BOX_INNER_PADDING
): { maxX: number; maxY: number } {
  const innerHalfW = Math.max(0, boxWidth / 2 - padding);
  const innerHalfH = Math.max(0, boxHeight / 2 - padding);
  return {
    maxX: Math.round(Math.max(0, innerHalfW - textMetrics.width / 2)),
    maxY: Math.round(Math.max(0, innerHalfH - textMetrics.height / 2)),
  };
}

export function clampTextOffset(
  offsetX: number,
  offsetY: number,
  boxWidth: number,
  boxHeight: number,
  textMetrics: TextMetricsBox,
  keepTextInsideBox: boolean,
  canvasWidth: number,
  canvasHeight: number,
  boxX: number,
  boxY: number,
  padding = BOX_INNER_PADDING
): { textOffsetX: number; textOffsetY: number } {
  if (keepTextInsideBox) {
    const { maxX, maxY } = getTextOffsetLimits(boxWidth, boxHeight, textMetrics, padding);
    return {
      textOffsetX: Math.round(clamp(offsetX, -maxX, maxX)),
      textOffsetY: Math.round(clamp(offsetY, -maxY, maxY)),
    };
  }
  const minX = BOX_CANVAS_MARGIN - boxX;
  const maxX = canvasWidth - BOX_CANVAS_MARGIN - boxX;
  const minY = BOX_CANVAS_MARGIN - boxY;
  const maxY = canvasHeight - BOX_CANVAS_MARGIN - boxY;
  return {
    textOffsetX: Math.round(clamp(offsetX, minX, maxX)),
    textOffsetY: Math.round(clamp(offsetY, minY, maxY)),
  };
}

export function getHandlePositions(geom: DialogBoxGeometry): Record<ResizeHandle, Point2D> {
  const b = getBoxBounds(geom);
  return {
    nw: { x: b.left, y: b.top },
    n: { x: b.cx, y: b.top },
    ne: { x: b.right, y: b.top },
    e: { x: b.right, y: b.cy },
    se: { x: b.right, y: b.bottom },
    s: { x: b.cx, y: b.bottom },
    sw: { x: b.left, y: b.bottom },
    w: { x: b.left, y: b.cy },
  };
}

function isPointInRect(p: Point2D, rect: BoxBounds, pad = 0): boolean {
  return (
    p.x >= rect.left - pad &&
    p.x <= rect.right + pad &&
    p.y >= rect.top - pad &&
    p.y <= rect.bottom + pad
  );
}

export function hitTestDialogCanvas(
  point: Point2D,
  geom: DialogBoxGeometry,
  textMetrics: TextMetricsBox,
  mode: BoxMode,
  dragMode: DragMode,
  handleRadius = 18
): HitTarget {
  const textBounds = getTextBounds(geom, textMetrics);

  if (mode === 'none') {
    if (dragMode === 'text' || isPointInRect(point, textBounds, 18)) {
      return { kind: 'text' };
    }
    return { kind: 'none' };
  }

  // 1. Resize handles always win so users can resize cleanly in any drag mode
  const handles = getHandlePositions(geom);
  let bestHandle: ResizeHandle | null = null;
  let bestDistSq = handleRadius * handleRadius;
  for (const h of ALL_RESIZE_HANDLES) {
    const hp = handles[h];
    const dx = point.x - hp.x;
    const dy = point.y - hp.y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      bestHandle = h;
    }
  }
  if (bestHandle) {
    return { kind: 'handle', handle: bestHandle };
  }

  const boxBounds = getBoxBounds(geom);
  const insideBox = isPointInRect(point, boxBounds, 6);
  const insideText = isPointInRect(point, textBounds, 8);

  // 2. Explicit drag modes for touch/mobile and precision work
  if (dragMode === 'text') {
    if (insideText || insideBox) return { kind: 'text' };
    return { kind: 'none' };
  }

  if (dragMode === 'box') {
    if (insideBox || insideText) return { kind: 'box' };
    return { kind: 'none' };
  }

  // 3. Smart Auto mode: keep a grabbable outer rim for moving the box even when text is wide,
  // while clicking directly on the text moves the text inside the box.
  if (insideBox) {
    const rim = 14;
    const onBoxBorderRim =
      point.x <= boxBounds.left + rim ||
      point.x >= boxBounds.right - rim ||
      point.y <= boxBounds.top + rim ||
      point.y >= boxBounds.bottom - rim;
    if (insideText && !onBoxBorderRim) {
      return { kind: 'text' };
    }
    return { kind: 'box' };
  }

  // Text dragged outside the box when "Keep Text Inside Box" is off remains draggable
  if (insideText) {
    return { kind: 'text' };
  }

  return { kind: 'none' };
}

export function resizeBoxByHandle(
  startGeom: DialogBoxGeometry,
  handle: ResizeHandle,
  deltaX: number,
  deltaY: number,
  canvasWidth: number,
  canvasHeight: number,
  keepTextInsideBox: boolean,
  textMetrics: TextMetricsBox
): DialogBoxGeometry {
  const startBounds = getBoxBounds(startGeom);
  let left = startBounds.left;
  let right = startBounds.right;
  let top = startBounds.top;
  let bottom = startBounds.bottom;

  const minBoundX = BOX_CANVAS_MARGIN;
  const maxBoundX = Math.max(minBoundX + MIN_BOX_WIDTH, canvasWidth - BOX_CANVAS_MARGIN);
  const minBoundY = BOX_CANVAS_MARGIN;
  const maxBoundY = Math.max(minBoundY + MIN_BOX_HEIGHT, canvasHeight - BOX_CANVAS_MARGIN);

  if (handle.includes('w')) {
    left = clamp(startBounds.left + deltaX, minBoundX, right - MIN_BOX_WIDTH);
  }
  if (handle.includes('e')) {
    right = clamp(startBounds.right + deltaX, left + MIN_BOX_WIDTH, maxBoundX);
  }
  if (handle.includes('n')) {
    top = clamp(startBounds.top + deltaY, minBoundY, bottom - MIN_BOX_HEIGHT);
  }
  if (handle.includes('s')) {
    bottom = clamp(startBounds.bottom + deltaY, top + MIN_BOX_HEIGHT, maxBoundY);
  }

  const boxWidth = Math.round(right - left);
  const boxHeight = Math.round(bottom - top);
  const boxX = Math.round((left + right) / 2);
  const boxY = Math.round((top + bottom) / 2);

  const clampedOffset = clampTextOffset(
    startGeom.textOffsetX,
    startGeom.textOffsetY,
    boxWidth,
    boxHeight,
    textMetrics,
    keepTextInsideBox,
    canvasWidth,
    canvasHeight,
    boxX,
    boxY
  );

  return {
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    textOffsetX: clampedOffset.textOffsetX,
    textOffsetY: clampedOffset.textOffsetY,
  };
}

export function moveBoxByDelta(
  startGeom: DialogBoxGeometry,
  deltaX: number,
  deltaY: number,
  canvasWidth: number,
  canvasHeight: number
): DialogBoxGeometry {
  const { boxX, boxY } = clampBoxCenter(
    startGeom.boxX + deltaX,
    startGeom.boxY + deltaY,
    startGeom.boxWidth,
    startGeom.boxHeight,
    canvasWidth,
    canvasHeight
  );
  return {
    ...startGeom,
    boxX,
    boxY,
  };
}

export function moveTextByDelta(
  startGeom: DialogBoxGeometry,
  deltaX: number,
  deltaY: number,
  canvasWidth: number,
  canvasHeight: number,
  keepTextInsideBox: boolean,
  textMetrics: TextMetricsBox,
  mode: BoxMode
): DialogBoxGeometry {
  const effectiveKeepInside = keepTextInsideBox && mode !== 'none';
  const clamped = clampTextOffset(
    startGeom.textOffsetX + deltaX,
    startGeom.textOffsetY + deltaY,
    startGeom.boxWidth,
    startGeom.boxHeight,
    textMetrics,
    effectiveKeepInside,
    canvasWidth,
    canvasHeight,
    startGeom.boxX,
    startGeom.boxY
  );
  return {
    ...startGeom,
    textOffsetX: clamped.textOffsetX,
    textOffsetY: clamped.textOffsetY,
  };
}

export function computeFitBoxToTextSize(
  textMetrics: TextMetricsBox,
  canvasWidth: number,
  canvasHeight: number,
  extraPadX = 76,
  extraPadY = 58
): { boxWidth: number; boxHeight: number } {
  return clampBoxSize(
    Math.ceil(textMetrics.width + extraPadX),
    Math.ceil(textMetrics.height + extraPadY),
    canvasWidth,
    canvasHeight
  );
}

export function computeCustomImageDrawRect(
  boxBounds: BoxBounds,
  imageNaturalWidth: number,
  imageNaturalHeight: number,
  fit: CustomImageFit
): DrawRect {
  if (
    fit === 'stretch' ||
    !Number.isFinite(imageNaturalWidth) ||
    !Number.isFinite(imageNaturalHeight) ||
    imageNaturalWidth <= 0 ||
    imageNaturalHeight <= 0
  ) {
    return {
      x: boxBounds.left,
      y: boxBounds.top,
      width: boxBounds.width,
      height: boxBounds.height,
    };
  }

  const scale = Math.min(
    boxBounds.width / imageNaturalWidth,
    boxBounds.height / imageNaturalHeight
  );
  const width = imageNaturalWidth * scale;
  const height = imageNaturalHeight * scale;
  return {
    x: boxBounds.cx - width / 2,
    y: boxBounds.cy - height / 2,
    width,
    height,
  };
}

export function getCursorForHitTarget(target: HitTarget, isDragging: boolean): string {
  if (target.kind === 'handle') {
    switch (target.handle) {
      case 'nw':
      case 'se':
        return 'nwse-resize';
      case 'ne':
      case 'sw':
        return 'nesw-resize';
      case 'n':
      case 's':
        return 'ns-resize';
      case 'e':
      case 'w':
        return 'ew-resize';
    }
  }
  if (target.kind === 'text') {
    return isDragging ? 'grabbing' : 'grab';
  }
  if (target.kind === 'box') {
    return isDragging ? 'grabbing' : 'move';
  }
  return 'default';
}
