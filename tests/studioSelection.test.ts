import { describe, expect, it } from 'vitest';
import type { RawBitmap } from '@/lib/engines/resample';
import {
  buildEllipseSelection,
  buildRectSelection,
  combineSelections,
  type SelectionMask,
} from '@/lib/engines/selection';
import { StudioEngine } from '@/lib/studio/engine';
import { commandRegistry, toolRegistry } from '@/lib/studio/registries';
import {
  buildColorRangeSelection,
  sampleAverageColor,
} from '@/lib/studio/selection/colorRange';
import {
  computeSelectionBounds,
  drawSelectionContourAnts,
  extractSelectionContours,
} from '@/lib/studio/selection/contourAnts';
import {
  computeSobelEdgeCost,
  rasterizePolygonMask,
  snapMagneticPath,
} from '@/lib/studio/selection/magneticLasso';
import {
  borderSelection,
  buildMagicWandSelectionPro,
  contractSelection,
  expandSelection,
  featherSelectionFast,
  growSelection,
  refineSelectionEdge,
  similarSelection,
  smoothSelection,
  transformSelectionMask,
} from '@/lib/studio/selection/modifySelection';
import { applyQuickSelectBrush } from '@/lib/studio/selection/quickSelect';
import { StudioWorkerClient, WorkerCancelledError } from '@/lib/studio/worker/workerClient';

function createBitmap(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number, number]
): RawBitmap {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const p = (y * width + x) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }
  }
  return { width, height, data };
}

function countSelected(mask: SelectionMask, threshold = 128): number {
  let c = 0;
  for (let i = 0; i < mask.data.length; i++) {
    if (mask.data[i] >= threshold) c++;
  }
  return c;
}

describe('Phase 4: Sub-Millisecond Polyline Marching Ants (contourAnts)', () => {
  it('simplifies collinear edges and renders 4K contours in <0.5ms/frame', () => {
    const W = 3840;
    const H = 2160;
    const rectMask = buildRectSelection(W, H, 400, 300, 3000, 1500);

    const tExtract0 = performance.now();
    const contours = extractSelectionContours(rectMask, 128);
    const extractMs = performance.now() - tExtract0;

    expect(contours.isEmpty).toBe(false);
    expect(contours.polylines.length).toBe(1);
    // Collinear collapsing compresses 9000+ boundary cracks down to 4 vertices!
    expect(contours.polylines[0].points.length).toBe(8);
    expect(contours.bounds).toEqual({ x: 400, y: 300, w: 3001, h: 1501 });
    expect(extractMs).toBeLessThan(250);

    // Also benchmark an organic 4K ellipse contour at 60fps viewport stroke cost
    const ellipse4K = buildEllipseSelection(W, H, 600, 250, 2400, 1600);
    const ellipseContours = extractSelectionContours(ellipse4K, 128);
    expect(ellipseContours.polylines.length).toBe(1);
    expect(ellipseContours.totalVertices).toBeGreaterThan(20);

    // Lightweight Canvas2D mock tracking stroke calls
    let strokes = 0;
    let lineTos = 0;
    const mockCtx = {
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {
        lineTos++;
      },
      closePath() {},
      setLineDash() {},
      stroke() {
        strokes++;
      },
      lineWidth: 1,
      lineJoin: 'miter',
      strokeStyle: '#FFFFFF',
      lineDashOffset: 0,
    } as unknown as CanvasRenderingContext2D;

    const cam = { zoom: 0.25, panX: 20, panY: 20 };
    // Warm up JIT (simulating real steady-state 60fps animation loop)
    drawSelectionContourAnts(mockCtx, ellipseContours, cam, 960, 540, 0);
    strokes = 0;
    lineTos = 0;

    const frames = 20;
    const tDraw0 = performance.now();
    for (let f = 0; f < frames; f++) {
      drawSelectionContourAnts(mockCtx, ellipseContours, cam, 960, 540, f * 0.5);
    }
    const avgDrawMs = (performance.now() - tDraw0) / frames;

    expect(strokes).toBe(frames * 2); // White under-stroke + dark dashed over-stroke
    expect(lineTos).toBeGreaterThan(0);
    expect(avgDrawMs).toBeLessThan(0.5);
  });

  it('extracts separate outer and inner hole contours cleanly', () => {
    const outer = buildRectSelection(80, 80, 10, 10, 60, 60);
    const hole = buildRectSelection(80, 80, 28, 28, 24, 24);
    const donut = combineSelections(outer, hole, 'subtract');

    const contours = extractSelectionContours(donut, 128);
    expect(contours.isEmpty).toBe(false);
    expect(contours.polylines.length).toBe(2);
    expect(contours.polylines.every((p) => p.closed)).toBe(true);
  });
});

describe('Phase 4: Intersect & Combine Modes', () => {
  it('supports replace, add, subtract, and intersect accurately (including soft alphas)', () => {
    const a = buildRectSelection(100, 100, 10, 10, 40, 40); // x:10..50, y:10..50
    const b = buildRectSelection(100, 100, 30, 30, 40, 40); // x:30..70, y:30..70

    const inter = combineSelections(a, b, 'intersect');
    const bounds = computeSelectionBounds(inter, 128);
    expect(bounds).toEqual({ x: 30, y: 30, w: 21, h: 21 });
    expect(inter.data[15 * 100 + 15]).toBe(0);
    expect(inter.data[40 * 100 + 40]).toBe(255);
    expect(inter.data[60 * 100 + 60]).toBe(0);

    // Soft feathered intersection takes min(a, b)
    const softA: SelectionMask = { width: 4, height: 1, data: new Uint8Array([0, 120, 200, 255]) };
    const softB: SelectionMask = { width: 4, height: 1, data: new Uint8Array([255, 180, 90, 255]) };
    const softInter = combineSelections(softA, softB, 'intersect');
    expect(Array.from(softInter.data)).toEqual([0, 120, 90, 255]);
  });
});

describe('Phase 4: Magnetic Lasso Edge Snapping', () => {
  it('snaps along a high-contrast curved/stepped edge rather than cutting straight through flat space', () => {
    // White background on top, dark object whose top boundary arches upward at y = 30 - 10 * sin(...)
    const W = 120;
    const H = 80;
    const edgeY = (x: number) => Math.round(45 - 12 * Math.sin(((x - 20) / 80) * Math.PI));
    const bmp = createBitmap(W, H, (x, y) => {
      if (x >= 20 && x <= 100 && y >= edgeY(x)) {
        return [25, 20, 30, 255];
      }
      return [245, 245, 245, 255];
    });

    const edgeMap = computeSobelEdgeCost(bmp);
    // At the midpoint x=60, true edge is at y=33 while straight chord between (20,45) and (100,45) is at y=45!
    const path = snapMagneticPath(edgeMap, { x: 20, y: 45 }, { x: 100, y: 45 }, {
      searchWidth: 24,
      edgeWeight: 0.92,
    });

    expect(path.length).toBeGreaterThan(20);
    // Measure average vertical distance from true arched edge around the middle (x in 45..75)
    const midPoints = path.filter((p) => p.x >= 45 && p.x <= 75);
    expect(midPoints.length).toBeGreaterThan(5);
    const meanErrToEdge =
      midPoints.reduce((acc, p) => acc + Math.abs(p.y - edgeY(p.x)), 0) / midPoints.length;
    const meanErrToChord =
      midPoints.reduce((acc, p) => acc + Math.abs(p.y - 45), 0) / midPoints.length;

    // Path must hug the curved edge tightly (within ~2.5px) instead of hugging the straight chord (12px away)
    expect(meanErrToEdge).toBeLessThan(2.5);
    expect(meanErrToChord).toBeGreaterThan(8);

    // Pure scanline polygon rasterizer fills a square cleanly
    const poly = rasterizePolygonMask(40, 40, [
      { x: 10, y: 10 },
      { x: 30, y: 10 },
      { x: 30, y: 30 },
      { x: 10, y: 30 },
    ]);
    expect(poly[20 * 40 + 20]).toBe(255);
    expect(poly[5 * 40 + 5]).toBe(0);
  });
});

describe('Phase 4: Quick Select Brush Region Growing', () => {
  it('grows across matching object colors, stops at crisp edges, and supports subtract brush', () => {
    const W = 120;
    const H = 120;
    // Bright pink piggy circle at center (60, 60) radius 30 on dark blue background
    const bmp = createBitmap(W, H, (x, y) => {
      const d = Math.hypot(x - 60, y - 60);
      if (d <= 30) {
        // Slight smooth shading inside circle
        const shade = Math.round((x - 30) * 0.15);
        return [255 - shade, 130, 175, 255];
      }
      return [24, 48, 96, 255];
    });

    // Small paint dab near center of circle
    const grown = applyQuickSelectBrush(
      bmp,
      null,
      [
        { x: 56, y: 60 },
        { x: 64, y: 60 },
      ],
      { brushRadius: 6, sensitivity: 38, mode: 'add' }
    );

    // Should have grown to fill almost the entire pink circle (area ~ pi*30^2 ≈ 2827) without leaking outside
    const selectedArea = countSelected(grown);
    expect(selectedArea).toBeGreaterThan(2400);
    expect(selectedArea).toBeLessThan(3100);
    expect(grown.data[60 * W + 60]).toBe(255);
    expect(grown.data[60 * W + 40]).toBe(255);
    expect(grown.data[10 * W + 10]).toBe(0); // Dark blue background untouched

    // Subtract brush removes the pink region cleanly
    const subtracted = applyQuickSelectBrush(
      bmp,
      grown.data,
      [{ x: 60, y: 60 }],
      { brushRadius: 6, sensitivity: 38, mode: 'subtract' }
    );
    expect(countSelected(subtracted)).toBeLessThan(100);
  });
});

describe('Phase 4: Color Range Fuzziness & +/- Eyedroppers', () => {
  it('scales smoothly with fuzziness and honors negative exclude samples', () => {
    const W = 100;
    const H = 60;
    // Left third: pure red; Middle third: warm orange-red; Right third: bright cyan
    const bmp = createBitmap(W, H, (x) => {
      if (x < 33) return [240, 40, 40, 255];
      if (x < 66) return [240, 115, 50, 255];
      return [40, 210, 230, 255];
    });

    const redSample = sampleAverageColor(bmp, 15, 30, 2);
    expect(redSample).toEqual({ r: 240, g: 40, b: 40 });

    const tight = buildColorRangeSelection(bmp, { samples: [redSample], fuzziness: 20 });
    const wide = buildColorRangeSelection(bmp, { samples: [redSample], fuzziness: 110 });

    // Tight fuzziness picks only red third; wide fuzziness also catches orange-red middle third, never cyan
    expect(tight.data[30 * W + 15]).toBe(255);
    expect(tight.data[30 * W + 50]).toBe(0);
    expect(wide.data[30 * W + 50]).toBeGreaterThan(180);
    expect(wide.data[30 * W + 85]).toBe(0);
    expect(countSelected(wide, 100)).toBeGreaterThan(countSelected(tight, 100));

    // Negative '-' eyedropper on orange suppresses middle third even at wide fuzziness
    const orangeSample = sampleAverageColor(bmp, 50, 30, 2);
    const excluded = buildColorRangeSelection(bmp, {
      samples: [redSample],
      excludeSamples: [orangeSample],
      fuzziness: 110,
    });
    expect(excluded.data[30 * W + 15]).toBeGreaterThan(200);
    expect(excluded.data[30 * W + 50]).toBe(0);
  });
});

describe('Phase 4: Modify Selection (Expand / Contract / Border / Smooth / Feather / Grow / Similar / Transform / Wand AA)', () => {
  it('performs O(N) expand, contract, border, smooth, feather, and transform accurately', () => {
    const base = buildRectSelection(100, 100, 30, 30, 40, 40); // 41x41 box
    const baseCount = countSelected(base);

    const expanded = expandSelection(base, 6);
    expect(countSelected(expanded)).toBeGreaterThan(baseCount);
    expect(expanded.data[25 * 100 + 50]).toBe(255); // 5px outside top edge now selected

    const contracted = contractSelection(base, 6);
    expect(countSelected(contracted)).toBeLessThan(baseCount);
    expect(contracted.data[32 * 100 + 50]).toBe(0); // 2px inside top edge now unselected
    expect(contracted.data[50 * 100 + 50]).toBe(255); // Deep center remains selected

    const ring = borderSelection(base, 8);
    expect(ring.data[50 * 100 + 50]).toBe(0); // Center hollow
    expect(ring.data[5 * 100 + 5]).toBe(0); // Far exterior unselected
    expect(ring.data[30 * 100 + 50]).toBe(255); // On original boundary selected

    const smoothed = smoothSelection(base, 4);
    expect(countSelected(smoothed)).toBeGreaterThan(1000);

    const feathered = featherSelectionFast(base, 6);
    // Boundary should contain smooth intermediate alpha values (not strictly binary 0/255)
    let semiTransparent = 0;
    for (let i = 0; i < feathered.data.length; i++) {
      if (feathered.data[i] > 10 && feathered.data[i] < 245) semiTransparent++;
    }
    expect(semiTransparent).toBeGreaterThan(300);

    // Transform selection shifts bounding box by (+15, -10)
    const shifted = transformSelectionMask(base, {
      offsetX: 15,
      offsetY: -10,
      scaleX: 1,
      scaleY: 1,
      rotationDeg: 0,
    });
    const sb = computeSelectionBounds(shifted, 128)!;
    expect(Math.abs(sb.x - 45)).toBeLessThanOrEqual(1);
    expect(Math.abs(sb.y - 20)).toBeLessThanOrEqual(1);
  });

  it('supports Grow, Similar, and Magic Wand anti-aliasing', () => {
    const W = 80;
    const H = 60;
    // Two disjoint green patches on white background + gradient edge
    const bmp = createBitmap(W, H, (x, y) => {
      if (x >= 10 && x <= 25 && y >= 15 && y <= 45) return [40, 200, 90, 255];
      if (x === 26 && y >= 15 && y <= 45) return [110, 215, 140, 255]; // transitional AA edge
      if (x >= 55 && x <= 70 && y >= 15 && y <= 45) return [45, 198, 92, 255];
      return [250, 250, 250, 255];
    });

    const wandAa = buildMagicWandSelectionPro(bmp, 15, 30, {
      tolerance: 18,
      contiguous: true,
      antiAlias: true,
    });
    expect(wandAa.data[30 * W + 15]).toBe(255);
    expect(wandAa.data[30 * W + 60]).toBe(0); // Contiguous stops at left patch
    // Transitional edge column (x=26) gets soft AA alpha or selection
    expect(wandAa.data[30 * W + 26]).toBeGreaterThan(0);

    // Seed small selection inside left patch -> Grow fills left patch; Similar also catches right patch!
    const seed = buildRectSelection(W, H, 14, 25, 4, 4);
    const grown = growSelection(bmp, seed, 20);
    expect(grown.data[30 * W + 11]).toBe(255);
    expect(grown.data[30 * W + 62]).toBe(0);

    const sim = similarSelection(bmp, seed, 20);
    expect(sim.data[30 * W + 62]).toBe(255);
    expect(sim.data[5 * W + 5]).toBe(0);
  });
});

describe('Phase 4: Refine Edge (Guided Filter + Foreground Decontamination)', () => {
  it('snaps a rough mask to true RGB edges via guidedFilterAlpha and removes background color halo', () => {
    const W = 96;
    const H = 64;
    // Left half (x < 48): bright green background; Right half (x >= 48): pure red foreground
    // Column x=48 is a 50% mixed green/red halo pixel
    const bmp = createBitmap(W, H, (x) => {
      if (x < 48) return [20, 230, 40, 255];
      if (x === 48) return [130, 125, 35, 255];
      return [240, 20, 30, 255];
    });

    // Rough initial mask shifted 3px too far left (starts at x=45 instead of x=48)
    const roughMask = buildRectSelection(W, H, 45, 0, 51, 64);

    const refined = refineSelectionEdge(bmp, roughMask, {
      edgeRadius: 6,
      smooth: 1,
      feather: 0,
      contrast: 20,
      shiftEdge: 0,
      decontaminate: true,
      decontaminateAmount: 85,
    });

    // Guided filter should suppress the wrongly-included green background at x=46 while keeping red at x=52 solid!
    expect(refined.mask.data[32 * W + 46]).toBeLessThan(120);
    expect(refined.mask.data[32 * W + 52]).toBeGreaterThan(240);

    // Decontaminated RGBA buffer must exist and pull green halo down / red foreground up on semi-transparent edge
    expect(refined.decontaminatedRgba).toBeDefined();
    // Check any semi-transparent pixel near the boundary (x in 47..49)
    let foundCleanedEdge = false;
    for (let x = 47; x <= 49; x++) {
      const a = refined.mask.data[32 * W + x];
      if (a > 10 && a < 250) {
        const p = (32 * W + x) * 4;
        const origG = bmp.data[p + 1];
        const cleanG = refined.decontaminatedRgba![p + 1];
        const cleanR = refined.decontaminatedRgba![p];
        if (cleanG < origG || cleanR > bmp.data[p]) {
          foundCleanedEdge = true;
        }
      }
    }
    expect(foundCleanedEdge).toBe(true);
  });
});

describe('Phase 4: Transferable Worker RPC Client & StudioEngine Integration', () => {
  it('runs all selection RPC tasks via automatic main-thread fallback and cancels stale channel jobs', async () => {
    const client = new StudioWorkerClient();
    const bmp = createBitmap(48, 48, (x, y) =>
      x >= 12 && x <= 36 && y >= 12 && y <= 36 ? [255, 84, 112, 255] : [255, 255, 255, 255]
    );

    // 1. Magic Wand RPC
    const wand = await client.runMagicWand(bmp, 24, 24, {
      tolerance: 20,
      contiguous: true,
      antiAlias: true,
    });
    expect(wand.mask.data[24 * 48 + 24]).toBe(255);
    expect(wand.mask.data[2 * 48 + 2]).toBe(0);

    // 2. Per-channel cancellation: launch 2 rapid color-range jobs on the same channel; first rejects as cancelled!
    const p1 = client.runColorRange(
      bmp,
      { samples: [{ r: 255, g: 84, b: 112 }], fuzziness: 20 },
      'color-range-preview'
    );
    const p2 = client.runColorRange(
      bmp,
      { samples: [{ r: 255, g: 84, b: 112 }], fuzziness: 40 },
      'color-range-preview'
    );

    await expect(p1).rejects.toBeInstanceOf(WorkerCancelledError);
    const r2 = await p2;
    expect(r2.mask.data[24 * 48 + 24]).toBe(255);

    // 3. Modify Selection RPC
    const expanded = await client.runModifySelection(wand.mask, 'expand', { radius: 4 });
    expect(countSelected(expanded.mask)).toBeGreaterThan(countSelected(wand.mask));

    // 4. Magnetic edges RPC
    const edges = await client.computeMagneticEdges(bmp);
    expect(edges.edgeMap.cost.length).toBe(48 * 48);

    client.dispose();
  });

  it('registers Phase 4 tools/commands and supports SSR-safe saved selection channels in StudioEngine', () => {
    const engine = new StudioEngine(false);
    expect(toolRegistry.get('sel-magnetic')).toBeDefined();
    expect(toolRegistry.get('sel-quick')).toBeDefined();
    expect(commandRegistry.search('refine edge').some((c) => c.id === 'selection.refine-edge')).toBe(true);
    expect(commandRegistry.search('color range').some((c) => c.id === 'selection.color-range')).toBe(true);

    // Select a rect, save as channel, clear, reload with intersect/replace
    engine.selectRect(100, 100, 200, 150);
    expect(engine.getSnapshot().hasSelection).toBe(true);
    expect(engine.getSnapshot().selectionContours?.polylines.length).toBe(1);

    const ch = engine.saveSelectionChannel('Hero Box');
    expect(ch).not.toBeNull();
    expect(engine.getSnapshot().savedChannels.length).toBe(1);

    engine.clearSelection();
    expect(engine.getSnapshot().hasSelection).toBe(false);

    engine.loadSelectionChannel(ch!.id, 'replace');
    expect(engine.getSnapshot().hasSelection).toBe(true);
    expect(engine.getSnapshot().selectionContours?.bounds).toEqual({
      x: 100,
      y: 100,
      w: 201,
      h: 151,
    });

    engine.dispose();
  });
});
