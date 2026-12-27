import { describe, expect, it } from 'vitest';
import { compositeDocumentToBitmap } from '@/lib/studio/compositor/canvas2dCompositor';
import { StudioEngine } from '@/lib/studio/engine';
import { commandRegistry, toolRegistry } from '@/lib/studio/registries';
import {
  applyAffine,
  applyNumericHudEdit,
  buildLayerAffineMatrix,
  distortTransformCorner,
  dragTransformPivotToDoc,
  flipTransformAroundPivot,
  getDistortedDocQuad,
  getFreeTransformHudValues,
  getLayerPivotDocPoint,
  getTransformGizmoGeometry,
  hasActiveDistort,
  invertAffine,
  NINE_POINT_ANCHORS,
  rotateTransform90,
  rotateTransformAroundPivot,
  scaleTransformFromHandle,
  setTransformPivot,
  skewTransformFromEdge,
} from '@/lib/studio/transform/freeTransform';
import {
  LiquifyField,
  renderLiquifyToBitmap,
  type LiquifyBrushSettings,
} from '@/lib/studio/transform/liquifyEngine';
import {
  buildMeshCurvePolylines,
  buildPerspectiveMeshGeometry,
  buildWarpMeshGeometry,
  computeAutoMeshTangents,
  createIdentityMeshGrid,
  createIdentityPerspectivePoints,
  evaluateMeshWarpUV,
  generateWarpPreset,
  WARP_PRESETS,
  warpBitmapWithMeshCpu,
} from '@/lib/studio/transform/meshWarp';
import { createDefaultLocks, createDefaultStyles, createDefaultTransform, makeStudioId } from '@/lib/studio/types';
import type { RawBitmap } from '@/lib/engines/resample';

function makeTestBitmap(w: number, h: number): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inCenterDot = Math.hypot(x - w / 2, y - h / 2) < Math.min(w, h) * 0.22;
      data[i] = inCenterDot ? 255 : Math.round((x / Math.max(1, w - 1)) * 200);
      data[i + 1] = inCenterDot ? 84 : Math.round((y / Math.max(1, h - 1)) * 200);
      data[i + 2] = inCenterDot ? 112 : 180;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('Phase 7 — Free Transform Math (Affine, Pivot, Scale, Rotate, Skew, Distort)', () => {
  it('builds invertible 2D affine matrices matching exact round-trip transforms', () => {
    const tr = {
      ...createDefaultTransform(320, 210, 1.4),
      scaleY: 0.85,
      rotation: 27,
      skewX: 12,
      skewY: -8,
      flipH: true,
    };
    const m = buildLayerAffineMatrix(tr);
    const inv = invertAffine(m);
    expect(inv).not.toBeNull();
    const orig = { x: 45, y: -30 };
    const docPt = applyAffine(m, orig);
    const back = applyAffine(inv!, docPt);
    expect(back.x).toBeCloseTo(orig.x, 4);
    expect(back.y).toBeCloseTo(orig.y, 4);
  });

  it('keeps off-center pivot anchored during rotation, 15° Shift snap, 90° turns, and flips', () => {
    const baseW = 200;
    const baseH = 100;
    // Set pivot to top-left corner (0, 0)
    const tr0 = setTransformPivot(createDefaultTransform(400, 300, 1), 0, 0);
    const pivotBefore = getLayerPivotDocPoint(tr0, baseW, baseH);
    expect(pivotBefore.x).toBeCloseTo(300, 3);
    expect(pivotBefore.y).toBeCloseTo(250, 3);

    // Rotate 38° with 15° snap -> snaps to 45° and keeps TL pivot locked at (300, 250)
    const trSnapped = rotateTransformAroundPivot(tr0, baseW, baseH, 38, true);
    expect(trSnapped.rotation).toBe(45);
    const pivotAfterRot = getLayerPivotDocPoint(trSnapped, baseW, baseH);
    expect(pivotAfterRot.x).toBeCloseTo(pivotBefore.x, 2);
    expect(pivotAfterRot.y).toBeCloseTo(pivotBefore.y, 2);

    // Rotate 90° CW and CCW
    const trCW = rotateTransform90(tr0, baseW, baseH, 'cw');
    expect(trCW.rotation).toBe(90);
    expect(getLayerPivotDocPoint(trCW, baseW, baseH).x).toBeCloseTo(pivotBefore.x, 2);
    expect(getLayerPivotDocPoint(trCW, baseW, baseH).y).toBeCloseTo(pivotBefore.y, 2);

    const trCCW = rotateTransform90(trCW, baseW, baseH, 'ccw');
    expect(trCCW.rotation).toBe(0);

    // Flip H & V around corner pivot keeps pivot locked
    const trFlipH = flipTransformAroundPivot(tr0, baseW, baseH, 'h');
    expect(trFlipH.flipH).toBe(true);
    expect(getLayerPivotDocPoint(trFlipH, baseW, baseH).x).toBeCloseTo(pivotBefore.x, 2);
    const trFlipV = flipTransformAroundPivot(trFlipH, baseW, baseH, 'v');
    expect(trFlipV.flipV).toBe(true);
    expect(getLayerPivotDocPoint(trFlipV, baseW, baseH).y).toBeCloseTo(pivotBefore.y, 2);
  });

  it('scales from opposite handle by default, locks aspect with Shift, and scales from pivot with Alt', () => {
    const baseW = 200;
    const baseH = 100;
    const start = createDefaultTransform(300, 200, 1); // spans x:[200..400], y:[150..250]

    // 1. Drag bottom-right corner from (400, 250) to (500, 350) -> TL (200, 150) stays fixed!
    const scaled = scaleTransformFromHandle(start, baseW, baseH, 'br', { x: 500, y: 350 });
    const [tl, , br] = getDistortedDocQuad(scaled, baseW, baseH);
    expect(tl.x).toBeCloseTo(200, 2);
    expect(tl.y).toBeCloseTo(150, 2);
    expect(br.x).toBeCloseTo(500, 2);
    expect(br.y).toBeCloseTo(350, 2);
    expect(scaled.scaleX).toBeCloseTo(1.5, 3);
    expect(scaled.scaleY).toBeCloseTo(2.0, 3);

    // 2. Shift lock aspect keeps scaleX / scaleY === 1
    const locked = scaleTransformFromHandle(start, baseW, baseH, 'br', { x: 500, y: 350 }, {
      lockAspect: true,
    });
    expect(locked.scaleX).toBeCloseTo(locked.scaleY, 3);

    // 3. Alt scales symmetrically from center pivot (300, 200)
    const fromPivot = scaleTransformFromHandle(start, baseW, baseH, 'br', { x: 500, y: 300 }, {
      fromPivot: true,
    });
    expect(fromPivot.x).toBeCloseTo(300, 2);
    expect(fromPivot.y).toBeCloseTo(200, 2);
    expect(fromPivot.scaleX).toBeCloseTo(2.0, 3);
    expect(fromPivot.scaleY).toBeCloseTo(2.0, 3);
  });

  it('supports Cmd/Ctrl edge skew, Cmd/Ctrl free corner distort, draggable pivot snapping, and numeric HUD edits', () => {
    const baseW = 200;
    const baseH = 100;
    const start = createDefaultTransform(400, 300, 1);

    // Edge skew
    const skewed = skewTransformFromEdge(start, baseW, baseH, 't', { x: 400, y: 250 }, { x: 450, y: 250 });
    expect(Math.abs(skewed.skewX)).toBeGreaterThan(10);

    // Free corner distort moves ONLY the dragged corner (TR = index 1)
    const origQuad = getDistortedDocQuad(start, baseW, baseH);
    const distorted = distortTransformCorner(start, baseW, baseH, 'tr', { x: 560, y: 210 });
    expect(hasActiveDistort(distorted)).toBe(true);
    const newQuad = getDistortedDocQuad(distorted, baseW, baseH);
    expect(newQuad[0].x).toBeCloseTo(origQuad[0].x, 2); // TL unchanged
    expect(newQuad[1].x).toBeCloseTo(560, 2);           // TR moved
    expect(newQuad[1].y).toBeCloseTo(210, 2);
    expect(newQuad[2].x).toBeCloseTo(origQuad[2].x, 2); // BR unchanged
    expect(newQuad[3].x).toBeCloseTo(origQuad[3].x, 2); // BL unchanged

    // Pivot drag snaps to center (0.5, 0.5) when close
    const snappedPivot = dragTransformPivotToDoc(start, baseW, baseH, { x: 403, y: 298 }, true);
    expect(snappedPivot.pivotX).toBe(0.5);
    expect(snappedPivot.pivotY).toBe(0.5);
    expect(NINE_POINT_ANCHORS.length).toBe(9);

    // Numeric HUD edit
    const edited = applyNumericHudEdit(start, baseW, baseH, {
      x: 450,
      y: 320,
      width: 300,
      height: 150,
      rotation: 30,
      skewX: 10,
      skewY: -5,
    });
    const hud = getFreeTransformHudValues(edited, baseW, baseH);
    expect(hud.x).toBe(450);
    expect(hud.y).toBe(320);
    expect(hud.width).toBe(300);
    expect(hud.height).toBe(150);
    expect(hud.rotation).toBe(30);
    expect(hud.skewX).toBe(10);
    expect(hud.skewY).toBe(-5);

    const gizmo = getTransformGizmoGeometry(edited, baseW, baseH, 28);
    expect(Object.keys(gizmo.handles)).toHaveLength(8);
    expect(Number.isFinite(gizmo.rotateHandle.x)).toBe(true);
  });
});

describe('Phase 7 — 4-Corner Perspective & 3×3 / 4×4 Coons-Bezier Mesh Warp', () => {
  it('evaluates exact identity UV mapping and exact knot interpolation for 3×3 and 4×4 grids', () => {
    for (const mode of ['mesh-3x3', 'mesh-4x4'] as const) {
      const bounds = { x0: 0.1, y0: 0.2, x1: 0.9, y1: 0.8 };
      const grid = createIdentityMeshGrid(mode, bounds);
      const tr = {
        ...createDefaultTransform(450, 300, 1),
        warpMode: mode,
        warpPoints: grid.points,
        warpTangents: grid.tangents,
      };

      // Check arbitrary interior points match linear mapping exactly
      for (const [u, v] of [
        [0, 0],
        [0.5, 0.5],
        [0.25, 0.75],
        [1, 1],
      ]) {
        const pt = evaluateMeshWarpUV(tr, u, v);
        expect(pt.x).toBeCloseTo(bounds.x0 + u * (bounds.x1 - bounds.x0), 4);
        expect(pt.y).toBeCloseTo(bounds.y0 + v * (bounds.y1 - bounds.y0), 4);
      }

      // Move center knot and verify Coons patch interpolates it exactly
      const rows = mode === 'mesh-3x3' ? 3 : 4;
      const centerIdx = 1 * rows + 1;
      const shiftedPts = grid.points.map((p, idx) =>
        idx === centerIdx ? { x: p.x + 0.09, y: p.y - 0.07 } : { ...p }
      );
      const shiftedTr = {
        ...tr,
        warpPoints: shiftedPts,
        warpTangents: computeAutoMeshTangents(shiftedPts, rows, rows),
      };
      const uKnot = 1 / (rows - 1);
      const vKnot = 1 / (rows - 1);
      const evalKnot = evaluateMeshWarpUV(shiftedTr, uKnot, vKnot);
      expect(evalKnot.x).toBeCloseTo(shiftedPts[centerIdx].x, 4);
      expect(evalKnot.y).toBeCloseTo(shiftedPts[centerIdx].y, 4);

      const curves = buildMeshCurvePolylines(shiftedTr, 10);
      expect(curves.horizontal).toHaveLength(rows);
      expect(curves.vertical).toHaveLength(rows);
    }
  });

  it('deforms patch interior smoothly when dragging cubic Bezier tangent handles', () => {
    const grid = createIdentityMeshGrid('mesh-3x3', { x0: 0, y0: 0, x1: 1, y1: 1 });
    const flatTr = {
      ...createDefaultTransform(200, 200, 1),
      warpMode: 'mesh-3x3' as const,
      warpPoints: grid.points,
      warpTangents: grid.tangents,
    };
    const beforeMid = evaluateMeshWarpUV(flatTr, 0.25, 0.25);

    // Pull knot 0's outU tangent downward sharply
    const bentTangents = grid.tangents.map((t, idx) =>
      idx === 0 ? { ...t, outU: { x: t.outU.x, y: t.outU.y + 0.25 } } : t
    );
    const bentTr = { ...flatTr, warpTangents: bentTangents };
    const afterMid = evaluateMeshWarpUV(bentTr, 0.25, 0.25);

    // Corner knot stays pinned at (0, 0), interior curves downward by exact Coons-Bernstein weight
    // (1 - t) * 3*(1-s)^2*s * 0.25 = 0.5 * 0.375 * 0.25 = 0.046875 -> 0.296875
    const corner0 = evaluateMeshWarpUV(bentTr, 0, 0);
    expect(corner0.x).toBeCloseTo(0, 5);
    expect(corner0.y).toBeCloseTo(0, 5);
    expect(afterMid.y).toBeCloseTo(beforeMid.y + 0.046875, 5);
  });

  it('generates all 7 Warp Presets cleanly with Bend scaling and valid CPU/WebGL geometry', () => {
    expect(WARP_PRESETS.map((p) => p.id)).toEqual([
      'arc',
      'flag',
      'cylinder',
      'bulge',
      'wave',
      'fish',
      'shell',
    ]);

    const flat3 = createIdentityMeshGrid('mesh-3x3');
    const srcBmp = makeTestBitmap(48, 36);

    for (const preset of WARP_PRESETS) {
      // Bend = 0 produces exact flat grid
      const zero = generateWarpPreset(preset.id, 'mesh-3x3', 0);
      expect(zero.points).toHaveLength(9);
      expect(zero.points[4].x).toBeCloseTo(flat3.points[4].x, 4);
      expect(zero.points[4].y).toBeCloseTo(flat3.points[4].y, 4);

      // Bend = 60 produces measurable deformation without NaN
      const bent = generateWarpPreset(preset.id, 'mesh-4x4', 60);
      expect(bent.points).toHaveLength(16);
      expect(bent.tangents).toHaveLength(16);
      let maxDelta = 0;
      const flat4 = createIdentityMeshGrid('mesh-4x4');
      for (let i = 0; i < 16; i++) {
        expect(Number.isFinite(bent.points[i].x)).toBe(true);
        expect(Number.isFinite(bent.points[i].y)).toBe(true);
        maxDelta = Math.max(
          maxDelta,
          Math.hypot(bent.points[i].x - flat4.points[i].x, bent.points[i].y - flat4.points[i].y)
        );
      }
      expect(maxDelta).toBeGreaterThan(0.03);

      // Geometry tessellation & CPU triangle rasterization succeed
      const tr = {
        ...createDefaultTransform(32, 24, 1),
        warpMode: 'mesh-4x4' as const,
        warpPoints: bent.points,
        warpTangents: bent.tangents,
        warpPreset: preset.id,
        warpBend: 60,
      };
      const geom = buildWarpMeshGeometry(tr, 4);
      expect(geom).not.toBeNull();
      expect(geom!.triangleCount).toBeGreaterThan(100);
      const out = warpBitmapWithMeshCpu(srcBmp, geom!, 48, 36);
      let opaqueCount = 0;
      for (let p = 3; p < out.data.length; p += 4) {
        if (out.data[p] > 200) opaqueCount++;
      }
      expect(opaqueCount).toBeGreaterThan(400);
    }

    // 3×3 Flag preset must visibly S-curve via analytical cubic Bezier tangents even when knots sit at u=0,0.5,1
    const flag3 = generateWarpPreset('flag', 'mesh-3x3', 60);
    const flag3Tr = {
      ...createDefaultTransform(32, 24, 1),
      warpMode: 'mesh-3x3' as const,
      warpPoints: flag3.points,
      warpTangents: flag3.tangents,
    };
    const leftCrest = evaluateMeshWarpUV(flag3Tr, 0.25, 0.5);
    const rightTrough = evaluateMeshWarpUV(flag3Tr, 0.75, 0.5);
    expect(leftCrest.y).toBeLessThan(0.45);
    expect(rightTrough.y).toBeGreaterThan(0.55);

    // 4-corner perspective mesh geometry
    const perspQuad = createIdentityPerspectivePoints();
    perspQuad[1] = { x: 0.85, y: 0.18 };
    const pGeom = buildPerspectiveMeshGeometry(perspQuad, 6);
    expect(pGeom.triangleCount).toBe(72);
    const pOut = warpBitmapWithMeshCpu(srcBmp, pGeom, 48, 36);
    expect(pOut.data[(18 * 48 + 24) * 4 + 3]).toBeGreaterThan(200);
  });
});

describe('Phase 7 — GPU Liquify Displacement Field (All 6 Brushes + Freeze/Thaw + Reconstruct)', () => {
  it('applies Forward Push, Twirl CW/CCW, Pucker, Bloat, Freeze/Thaw, and Reconstruct accurately', () => {
    const field = new LiquifyField(200, 200, 100);
    const baseSettings = (brush: LiquifyBrushSettings['brush']): LiquifyBrushSettings => ({
      brush,
      sizePx: 80,
      strength: 0.85,
      density: 0.6,
    });

    // 1. Forward Push right (+du) -> inverse displacement at center is negative dx (samples from left)
    field.applyStrokeSegment(0.4, 0.5, 0.6, 0.5, baseSettings('push'));
    const pushed = field.sampleDisplacement(0.5, 0.5);
    expect(pushed.dx).toBeLessThan(-0.02);
    expect(Math.abs(pushed.dy)).toBeLessThan(0.01);
    expect(field.hasChanges()).toBe(true);

    // 2. Reconstruct reduces displacement back toward zero
    const beforeRecon = Math.abs(pushed.dx);
    for (let i = 0; i < 6; i++) {
      field.applyDab(0.5, 0.5, 0, 0, baseSettings('reconstruct'));
    }
    expect(Math.abs(field.sampleDisplacement(0.5, 0.5).dx)).toBeLessThan(beforeRecon * 0.4);

    // 3. Pucker (shrink) samples outward (+du on right of center); Bloat (pop) samples inward (-du on right)
    field.resetDisplacement();
    field.applyDab(0.5, 0.5, 0, 0, baseSettings('pucker'));
    expect(field.sampleDisplacement(0.58, 0.5).dx).toBeGreaterThan(0.002);

    field.resetDisplacement();
    field.applyDab(0.5, 0.5, 0, 0, baseSettings('bloat'));
    expect(field.sampleDisplacement(0.58, 0.5).dx).toBeLessThan(-0.002);

    // 4. Twirl CW vs Twirl CCW rotate tangentially in opposite vertical directions at (0.58, 0.5)
    field.resetDisplacement();
    field.applyDab(0.5, 0.5, 0, 0, baseSettings('twirl-cw'));
    const cwDisp = field.sampleDisplacement(0.58, 0.5);

    field.resetDisplacement();
    field.applyDab(0.5, 0.5, 0, 0, baseSettings('twirl-ccw'));
    const ccwDisp = field.sampleDisplacement(0.58, 0.5);

    expect(Math.abs(cwDisp.dy)).toBeGreaterThan(0.002);
    expect(cwDisp.dy * ccwDisp.dy).toBeLessThan(0); // strictly opposite sign!

    // 5. Freeze Mask blocks distortion completely; Thaw unprotects it
    field.resetDisplacement();
    for (let i = 0; i < 5; i++) {
      field.applyDab(0.5, 0.5, 0, 0, baseSettings('freeze'));
    }
    expect(field.sampleFreeze(0.5, 0.5)).toBeGreaterThan(0.95);
    field.applyStrokeSegment(0.45, 0.5, 0.55, 0.5, baseSettings('push'));
    expect(Math.abs(field.sampleDisplacement(0.5, 0.5).dx)).toBeLessThan(0.001);

    for (let i = 0; i < 6; i++) {
      field.applyDab(0.5, 0.5, 0, 0, baseSettings('thaw'));
    }
    expect(field.sampleFreeze(0.5, 0.5)).toBeLessThan(0.05);
    field.applyStrokeSegment(0.45, 0.5, 0.55, 0.5, baseSettings('push'));
    expect(field.sampleDisplacement(0.5, 0.5).dx).toBeLessThan(-0.01);

    // 6. Full-res inverse-bilinear render shifts center dot pixels cleanly
    field.applyStrokeSegment(0.32, 0.5, 0.72, 0.5, baseSettings('push'));
    const src = makeTestBitmap(80, 80);
    const out = renderLiquifyToBitmap(src, field, 80, 80);
    let diffPixels = 0;
    for (let i = 0; i < src.data.length; i += 4) {
      if (Math.abs(src.data[i] - out.data[i]) > 10) diffPixels++;
    }
    expect(diffPixels).toBeGreaterThan(50);
  });
});

describe('Phase 7 — StudioEngine Undo/Redo, Compositor & Local Save/Load Round-Trip Fidelity', () => {
  it('commits/cancels Free Transform, warps layers, commits Liquify undoably, and round-trips .pigture.json losslessly', async () => {
    const engine = new StudioEngine(false);
    const bmp = makeTestBitmap(64, 48);
    const assetId = makeStudioId('asset');
    engine.assetStore.registerBitmap(assetId, bmp);

    const layerId = makeStudioId('img');
    engine.doc.width = 128;
    engine.doc.height = 96;
    engine.doc.layersById[layerId] = {
      id: layerId,
      parentId: null,
      name: 'Piggy Photo',
      kind: 'image',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(64, 48, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      imageAssetId: assetId,
    };
    engine.doc.rootOrder = [layerId];
    engine.history.init(engine.doc);
    engine.setActiveLayer(layerId);

    // 1. Free Transform Cancel restores original transform
    engine.startFreeTransform(layerId);
    expect(engine.getSnapshot().freeTransformActive).toBe(true);
    engine.applyFreeTransformHudEdit({ rotation: 45, skewX: 15, width: 96 });
    expect(engine.doc.layersById[layerId].transform.rotation).toBe(45);
    engine.cancelFreeTransform();
    expect(engine.getSnapshot().freeTransformActive).toBe(false);
    expect(engine.doc.layersById[layerId].transform.rotation).toBe(0);

    // 2. Free Transform Commit with pivot + skew + flip + distort is undoable
    engine.startFreeTransform(layerId);
    engine.setActiveLayerPivot(0, 1);
    engine.applyFreeTransformHudEdit({ rotation: 22, skewX: 14, skewY: -6 });
    engine.flipActiveLayer('h');
    const curTr = engine.doc.layersById[layerId].transform;
    engine.updateFreeTransformImperative(
      distortTransformCorner(curTr, 64, 48, 'tr', { x: 110, y: 12 }),
      true
    );
    engine.commitFreeTransform();
    expect(engine.doc.layersById[layerId].transform.rotation).toBe(22);
    expect(hasActiveDistort(engine.doc.layersById[layerId].transform)).toBe(true);
    expect(engine.getSnapshot().canUndo).toBe(true);

    // 3. Add second layer with 3x3 Mesh Warp Flag Preset & verify pure-JS composite succeeds
    const warpAssetId = makeStudioId('asset');
    engine.assetStore.registerBitmap(warpAssetId, makeTestBitmap(48, 36));
    const warpLayerId = makeStudioId('img');
    engine.doc.layersById[warpLayerId] = {
      id: warpLayerId,
      parentId: null,
      name: 'Warped Banner',
      kind: 'image',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(64, 48, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      imageAssetId: warpAssetId,
    };
    engine.doc.rootOrder.push(warpLayerId);
    engine.setActiveLayer(warpLayerId);
    // Switch between perspective, mesh-3x3, mesh-4x4, reset warp, and reset distort cleanly without history JSON errors
    engine.setActiveLayerWarpMode('perspective');
    engine.setActiveLayerWarpMode('mesh-4x4');
    engine.setActiveLayerWarpMode('perspective');
    engine.resetActiveLayerWarp();
    engine.applyWarpPreset('flag', 55);
    expect(engine.doc.layersById[warpLayerId].transform.warpMode).toBe('mesh-3x3');
    expect(engine.doc.layersById[warpLayerId].transform.warpPoints).toHaveLength(9);
    expect(engine.doc.layersById[warpLayerId].transform.warpTangents).toHaveLength(9);

    const compBeforeSave = compositeDocumentToBitmap(engine.doc, engine.tileStore, engine.assetStore);
    expect(compBeforeSave.width).toBe(128);

    // 4. Commit Liquify on layerId -> verify Undo restores original asset & Redo restores liquified asset
    engine.setActiveLayer(layerId);
    const liqField = new LiquifyField(64, 48, 64);
    liqField.applyDab(0.5, 0.5, 0, 0, { brush: 'bloat', sizePx: 30, strength: 0.9, density: 0.6 });
    const liquifiedBmp = renderLiquifyToBitmap(bmp, liqField, 64, 48);
    const origAssetId = engine.doc.layersById[layerId].imageAssetId;
    engine.commitLiquifyBitmap(liquifiedBmp, layerId);
    const liqAssetId = engine.doc.layersById[layerId].imageAssetId;
    expect(liqAssetId).not.toBe(origAssetId);

    engine.undo();
    expect(engine.doc.layersById[layerId].imageAssetId).toBe(origAssetId);
    engine.redo();
    expect(engine.doc.layersById[layerId].imageAssetId).toBe(liqAssetId);

    // 5. Save & Reload local .pigture.json into a brand-new StudioEngine!
    const savedJson = engine.serializeProjectJsonString();
    const reloaded = new StudioEngine(false);
    await reloaded.deserializeProjectJsonString(savedJson, 'phase7-roundtrip.pigture.json');

    const rLayer = reloaded.doc.layersById[layerId];
    const rWarp = reloaded.doc.layersById[warpLayerId];
    expect(rLayer).toBeDefined();
    expect(rLayer.transform.rotation).toBe(22);
    expect(rLayer.transform.skewX).toBe(14);
    expect(rLayer.transform.skewY).toBe(-6);
    expect(rLayer.transform.pivotX).toBe(0);
    expect(rLayer.transform.pivotY).toBe(1);
    expect(rLayer.transform.flipH).toBe(true);
    expect(rLayer.transform.distortOffsets).toHaveLength(4);
    expect(hasActiveDistort(rLayer.transform)).toBe(true);

    // Mesh Warp knots, tangents, preset & bend survived round-trip identically
    expect(rWarp.transform.warpMode).toBe('mesh-3x3');
    expect(rWarp.transform.warpPreset).toBe('flag');
    expect(rWarp.transform.warpBend).toBe(55);
    expect(rWarp.transform.warpPoints).toEqual(engine.doc.layersById[warpLayerId].transform.warpPoints);
    expect(rWarp.transform.warpTangents).toEqual(engine.doc.layersById[warpLayerId].transform.warpTangents);

    // Committed Liquify pixels survived round-trip bit-for-bit!
    const reloadedBmp = reloaded.assetStore.getBitmapAtMip(rLayer.imageAssetId!, 1);
    expect(reloadedBmp).toBeDefined();
    expect(reloadedBmp!.data).toEqual(liquifiedBmp.data);

    // 6. Phase 7 tools & commands are cleanly registered
    expect(toolRegistry.get('free-transform')).toBeDefined();
    expect(toolRegistry.get('perspective')).toBeDefined();
    expect(toolRegistry.get('liquify')).toBeDefined();
    expect(commandRegistry.get('transform.free')).toBeDefined();
    expect(commandRegistry.get('transform.mesh-3x3')).toBeDefined();
    expect(commandRegistry.get('transform.liquify')).toBeDefined();

    engine.dispose();
    reloaded.dispose();
  });
});
