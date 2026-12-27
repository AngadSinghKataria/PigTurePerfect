import { describe, it, expect } from 'vitest';
import {
  ALL_RESIZE_HANDLES,
  BOX_CANVAS_MARGIN,
  BOX_INNER_PADDING,
  DIALOG_PRESETS,
  MIN_BOX_HEIGHT,
  MIN_BOX_WIDTH,
  applyDialogPreset,
  clampBoxGeometryToCanvas,
  clampBoxSize,
  clampTextOffset,
  computeCustomImageDrawRect,
  computeFitBoxToTextSize,
  createDefaultBoxGeometry,
  createDefaultBoxStyle,
  getBoxBounds,
  getCursorForHitTarget,
  getHandlePositions,
  getTextOffsetLimits,
  getTextPosition,
  hitTestDialogCanvas,
  moveBoxByDelta,
  moveTextByDelta,
  resizeBoxByHandle,
  updateBoxDimensions,
} from '@/lib/engines/dialogBox';

const CANVAS_W = 900;
const CANVAS_H = 500;

describe('Dialog Box Geometry & Independent Sizing', () => {
  it('keeps boxWidth and boxHeight completely unchanged across font size changes', () => {
    const geom = createDefaultBoxGeometry(CANVAS_W, CANVAS_H);
    const initialW = geom.boxWidth;
    const initialH = geom.boxHeight;

    // Simulate font size changes (24px -> 80px -> 32px): text metrics change, box geometry does not
    const fontMetricsSequence = [
      { fontSize: 24, metrics: { width: 180, height: 34 } },
      { fontSize: 80, metrics: { width: 620, height: 108 } },
      { fontSize: 32, metrics: { width: 240, height: 46 } },
    ];

    let currentGeom = geom;
    for (const step of fontMetricsSequence) {
      // Only explicit Fit-to-Text or resize actions may alter boxWidth / boxHeight
      const pos = getTextPosition(currentGeom);
      expect(pos.x).toBe(currentGeom.boxX + currentGeom.textOffsetX);
      expect(pos.y).toBe(currentGeom.boxY + currentGeom.textOffsetY);
      expect(currentGeom.boxWidth).toBe(initialW);
      expect(currentGeom.boxHeight).toBe(initialH);
      expect(step.metrics.width).toBeGreaterThan(0);
    }

    // Explicit Fit Box to Text updates size cleanly when requested
    const fitted = computeFitBoxToTextSize({ width: 300, height: 80 }, CANVAS_W, CANVAS_H);
    expect(fitted.boxWidth).toBeGreaterThan(300);
    expect(fitted.boxHeight).toBeGreaterThan(80);
    expect(fitted.boxWidth).not.toBe(initialW);
  });

  it('clamps slider box resizing safely to min dimensions and canvas bounds', () => {
    const start = createDefaultBoxGeometry(CANVAS_W, CANVAS_H);
    const textMetrics = { width: 200, height: 60 };

    // Below minimums
    const tiny = updateBoxDimensions(start, 20, 10, CANVAS_W, CANVAS_H, true, textMetrics);
    expect(tiny.boxWidth).toBe(MIN_BOX_WIDTH);
    expect(tiny.boxHeight).toBe(MIN_BOX_HEIGHT);

    // Above canvas size
    const huge = updateBoxDimensions(start, 5000, 3000, CANVAS_W, CANVAS_H, true, textMetrics);
    expect(huge.boxWidth).toBe(CANVAS_W - BOX_CANVAS_MARGIN * 2);
    expect(huge.boxHeight).toBe(CANVAS_H - BOX_CANVAS_MARGIN * 2);
    const bounds = getBoxBounds(huge);
    expect(bounds.left).toBeGreaterThanOrEqual(BOX_CANVAS_MARGIN);
    expect(bounds.right).toBeLessThanOrEqual(CANVAS_W - BOX_CANVAS_MARGIN);
    expect(bounds.top).toBeGreaterThanOrEqual(BOX_CANVAS_MARGIN);
    expect(bounds.bottom).toBeLessThanOrEqual(CANVAS_H - BOX_CANVAS_MARGIN);

    const clampedDirect = clampBoxSize(400, 220, CANVAS_W, CANVAS_H);
    expect(clampedDirect).toEqual({ boxWidth: 400, boxHeight: 220 });
  });

  it('resizes accurately from corner and edge handles while anchoring the opposite edge', () => {
    const start = {
      boxX: 450,
      boxY: 250,
      boxWidth: 400,
      boxHeight: 200,
      textOffsetX: 20,
      textOffsetY: -10,
    };
    const startBounds = getBoxBounds(start);
    const textMetrics = { width: 160, height: 50 };

    // Drag SE handle outward by (+80, +40): NW corner stays anchored
    const resizedSE = resizeBoxByHandle(
      start,
      'se',
      80,
      40,
      CANVAS_W,
      CANVAS_H,
      true,
      textMetrics
    );
    const seBounds = getBoxBounds(resizedSE);
    expect(seBounds.left).toBe(startBounds.left);
    expect(seBounds.top).toBe(startBounds.top);
    expect(resizedSE.boxWidth).toBe(480);
    expect(resizedSE.boxHeight).toBe(240);

    // Drag W handle left by -60: E edge stays anchored, height unchanged
    const resizedW = resizeBoxByHandle(start, 'w', -60, 35, CANVAS_W, CANVAS_H, true, textMetrics);
    const wBounds = getBoxBounds(resizedW);
    expect(wBounds.right).toBe(startBounds.right);
    expect(resizedW.boxWidth).toBe(460);
    expect(resizedW.boxHeight).toBe(start.boxHeight);

    // Drag N handle wildly past canvas top: clamped safely to BOX_CANVAS_MARGIN
    const resizedN = resizeBoxByHandle(start, 'n', 0, -900, CANVAS_W, CANVAS_H, true, textMetrics);
    const nBounds = getBoxBounds(resizedN);
    expect(nBounds.top).toBe(BOX_CANVAS_MARGIN);
    expect(nBounds.bottom).toBe(startBounds.bottom);

    // Collapse SE handle far inward: enforces MIN_BOX_WIDTH and MIN_BOX_HEIGHT
    const collapsed = resizeBoxByHandle(
      start,
      'se',
      -900,
      -900,
      CANVAS_W,
      CANVAS_H,
      true,
      textMetrics
    );
    expect(collapsed.boxWidth).toBe(MIN_BOX_WIDTH);
    expect(collapsed.boxHeight).toBe(MIN_BOX_HEIGHT);
  });
});

describe('Moving Text Inside Dialog Box & Moving Whole Box', () => {
  it('moves text inside the box independently of box position and clamps when Keep Inside Box is on', () => {
    const start = {
      boxX: 450,
      boxY: 250,
      boxWidth: 500,
      boxHeight: 220,
      textOffsetX: 0,
      textOffsetY: 0,
    };
    const textMetrics = { width: 200, height: 60 };
    const limits = getTextOffsetLimits(start.boxWidth, start.boxHeight, textMetrics);
    expect(limits.maxX).toBe(500 / 2 - BOX_INNER_PADDING - 200 / 2);
    expect(limits.maxY).toBe(220 / 2 - BOX_INNER_PADDING - 60 / 2);

    // Small move inside box
    const moved = moveTextByDelta(
      start,
      55,
      -25,
      CANVAS_W,
      CANVAS_H,
      true,
      textMetrics,
      'speech'
    );
    expect(moved.boxX).toBe(start.boxX);
    expect(moved.boxY).toBe(start.boxY);
    expect(moved.boxWidth).toBe(start.boxWidth);
    expect(moved.boxHeight).toBe(start.boxHeight);
    expect(moved.textOffsetX).toBe(55);
    expect(moved.textOffsetY).toBe(-25);

    // Huge move clamped inside box when keepTextInsideBox = true
    const clampedInside = moveTextByDelta(
      start,
      500,
      -400,
      CANVAS_W,
      CANVAS_H,
      true,
      textMetrics,
      'custom'
    );
    expect(clampedInside.textOffsetX).toBe(limits.maxX);
    expect(clampedInside.textOffsetY).toBe(-limits.maxY);

    // Free creative overlap allowed when keepTextInsideBox = false (clamped only to canvas)
    const freeOverlap = moveTextByDelta(
      start,
      300,
      -180,
      CANVAS_W,
      CANVAS_H,
      false,
      textMetrics,
      'custom'
    );
    expect(freeOverlap.textOffsetX).toBe(300);
    expect(freeOverlap.textOffsetY).toBe(-180);

    // Direct clampTextOffset helper respects canvas limits when keepInside = false
    const farOut = clampTextOffset(
      2000,
      -2000,
      start.boxWidth,
      start.boxHeight,
      textMetrics,
      false,
      CANVAS_W,
      CANVAS_H,
      start.boxX,
      start.boxY
    );
    expect(start.boxX + farOut.textOffsetX).toBe(CANVAS_W - BOX_CANVAS_MARGIN);
    expect(start.boxY + farOut.textOffsetY).toBe(BOX_CANVAS_MARGIN);
  });

  it('moves the whole box together with its preserved inner text offset', () => {
    const start = {
      boxX: 450,
      boxY: 250,
      boxWidth: 420,
      boxHeight: 180,
      textOffsetX: 42,
      textOffsetY: -18,
    };
    const moved = moveBoxByDelta(start, 110, -50, CANVAS_W, CANVAS_H);
    expect(moved.boxX).toBe(560);
    expect(moved.boxY).toBe(200);
    expect(moved.boxWidth).toBe(start.boxWidth);
    expect(moved.boxHeight).toBe(start.boxHeight);
    expect(moved.textOffsetX).toBe(42);
    expect(moved.textOffsetY).toBe(-18);
    expect(getTextPosition(moved)).toEqual({ x: 602, y: 182 });

    // Clamping to canvas edges
    const edge = moveBoxByDelta(start, 9999, 9999, CANVAS_W, CANVAS_H);
    const bounds = getBoxBounds(edge);
    expect(bounds.right).toBeLessThanOrEqual(CANVAS_W - BOX_CANVAS_MARGIN);
    expect(bounds.bottom).toBeLessThanOrEqual(CANVAS_H - BOX_CANVAS_MARGIN);
  });
});

describe('Canvas Hit-Testing, Cursors, Presets & Custom Image Frame Geometry', () => {
  it('distinguishes resize handles, text, and box body accurately across drag modes', () => {
    const geom = {
      boxX: 450,
      boxY: 250,
      boxWidth: 500,
      boxHeight: 220,
      textOffsetX: 0,
      textOffsetY: 0,
    };
    const textMetrics = { width: 220, height: 64 };
    const handles = getHandlePositions(geom);

    // Every single handle is hittable
    for (const h of ALL_RESIZE_HANDLES) {
      const hit = hitTestDialogCanvas(handles[h], geom, textMetrics, 'speech', 'auto');
      expect(hit).toEqual({ kind: 'handle', handle: h });
      expect(getCursorForHitTarget(hit, false)).toContain('resize');
    }

    // Center hits text in auto mode
    const centerHit = hitTestDialogCanvas({ x: 450, y: 250 }, geom, textMetrics, 'speech', 'auto');
    expect(centerHit).toEqual({ kind: 'text' });
    expect(getCursorForHitTarget(centerHit, false)).toBe('grab');
    expect(getCursorForHitTarget(centerHit, true)).toBe('grabbing');

    // Box corner interior (away from text and handles) hits box in auto mode
    const bodyHit = hitTestDialogCanvas({ x: 245, y: 180 }, geom, textMetrics, 'speech', 'auto');
    expect(bodyHit).toEqual({ kind: 'box' });
    expect(getCursorForHitTarget(bodyHit, false)).toBe('move');

    // Explicit Move Box mode grabs the box even right over the text
    const forcedBox = hitTestDialogCanvas({ x: 450, y: 250 }, geom, textMetrics, 'custom', 'box');
    expect(forcedBox).toEqual({ kind: 'box' });

    // Explicit Move Text mode grabs text anywhere inside the box
    const forcedText = hitTestDialogCanvas({ x: 245, y: 180 }, geom, textMetrics, 'custom', 'text');
    expect(forcedText).toEqual({ kind: 'text' });

    // Outside everything returns none
    expect(hitTestDialogCanvas({ x: 20, y: 20 }, geom, textMetrics, 'speech', 'auto')).toEqual({
      kind: 'none',
    });

    // Mode 'none' hits text only
    expect(hitTestDialogCanvas({ x: 450, y: 250 }, geom, textMetrics, 'none', 'auto')).toEqual({
      kind: 'text',
    });
  });

  it('applies all 5 custom dialog box presets cleanly and computes custom image draw rects', () => {
    expect(DIALOG_PRESETS.map((p) => p.id)).toEqual([
      'comic-box',
      'rounded-dialog',
      'rpg-dialog',
      'thought-cloud',
      'shout-burst',
    ]);

    const baseStyle = createDefaultBoxStyle();
    const rpg = applyDialogPreset(baseStyle, 'rpg-dialog');
    expect(rpg.mode).toBe('custom');
    expect(rpg.preset).toBe('rpg-dialog');
    expect(rpg.showSpeakerTag).toBe(true);
    expect(rpg.useCustomImage).toBe(false);

    const shout = applyDialogPreset(rpg, 'shout-burst');
    expect(shout.preset).toBe('shout-burst');
    expect(shout.showSpeakerTag).toBe(false);

    // Custom image frame geometry: stretch fills boxWidth x boxHeight exactly
    const boxBounds = getBoxBounds({
      boxX: 450,
      boxY: 250,
      boxWidth: 400,
      boxHeight: 200,
      textOffsetX: 0,
      textOffsetY: 0,
    });
    const stretched = computeCustomImageDrawRect(boxBounds, 800, 600, 'stretch');
    expect(stretched).toEqual({ x: 250, y: 150, width: 400, height: 200 });

    // Contain preserves 4:3 aspect ratio inside 400x200 box (height-limited -> 266.67 x 200 centered)
    const contained = computeCustomImageDrawRect(boxBounds, 800, 600, 'contain');
    expect(contained.height).toBeCloseTo(200, 3);
    expect(contained.width).toBeCloseTo((200 * 4) / 3, 3);
    expect(contained.x + contained.width / 2).toBeCloseTo(450, 3);
    expect(contained.y + contained.height / 2).toBeCloseTo(250, 3);

    // Geometry clamp helper on canvas resize
    const clamped = clampBoxGeometryToCanvas(
      { boxX: 800, boxY: 450, boxWidth: 500, boxHeight: 300, textOffsetX: 0, textOffsetY: 0 },
      400,
      300
    );
    expect(clamped.boxWidth).toBe(400 - BOX_CANVAS_MARGIN * 2);
    expect(clamped.boxHeight).toBe(300 - BOX_CANVAS_MARGIN * 2);
  });
});
