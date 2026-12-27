import { describe, expect, it } from 'vitest';
import { StudioEngine } from '@/lib/studio/engine';
import {
  computeAlignDeltas,
  computeDistributeDeltas,
  computeRulerTicks,
  pxToRulerUnit,
  rulerUnitToPx,
  solveSmartSnap,
  type LayerDocBounds,
} from '@/lib/studio/guides/snapping';
import { commandRegistry, panelRegistry, toolRegistry } from '@/lib/studio/registries';
import type { TextLayerPayload, VectorPathData } from '@/lib/studio/types';
import {
  booleanOpPaths,
  buildArcLengthTable,
  computePathBounds,
  computePolygonSignedArea,
  convertAnchorMode,
  deleteAnchor,
  evaluateCubicBezier,
  evaluateCubicBezierTangent,
  flattenBezierPath,
  hitTestBezierPath,
  insertAnchorOnSegment,
  moveAnchor,
  moveHandle,
  parseSvgPathD,
  pathToSvgD,
  pointInPath,
  rasterizeBezierPathToSelection,
  sampleArcLengthTable,
  subdivideCubicBezier,
} from '@/lib/studio/vector/bezierPath';
import {
  generateArrowPath,
  generateEllipsePath,
  generateHeartPath,
  generatePigStickerPath,
  generatePolygonPath,
  generateRoundedRectPath,
  generateSpeechBubblePath,
  generateStarPath,
  importSvgToVectorPayload,
} from '@/lib/studio/vector/shapeGenerators';
import {
  computeWcagContrast,
  convertTextToVectorOutlines,
  evaluateTextWarpPoint,
  evaluateTextWarpSlice,
  suggestAccessibleTextColor,
} from '@/lib/studio/vector/textRenderer';

function makeBoxPath(x0: number, y0: number, x1: number, y1: number): VectorPathData {
  return {
    closed: true,
    anchors: [
      { x: x0, y: y0, handleMode: 'corner' },
      { x: x1, y: y0, handleMode: 'corner' },
      { x: x1, y: y1, handleMode: 'corner' },
      { x: x0, y: y1, handleMode: 'corner' },
    ],
  };
}

function totalPathArea(path: VectorPathData): number {
  const polys = flattenBezierPath(path, 24);
  return polys.reduce((acc, p) => acc + Math.abs(computePolygonSignedArea(p)), 0);
}

describe('Phase 6 — Cubic Bezier Pen, Anchor Editing & Path Boolean Ops', () => {
  it('evaluates cubic Beziers, tangents, and preserves exact curve on de Casteljau subdivision', () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 40, y: 120 };
    const p2 = { x: 160, y: 120 };
    const p3 = { x: 200, y: 0 };

    expect(evaluateCubicBezier(p0, p1, p2, p3, 0)).toEqual(p0);
    expect(evaluateCubicBezier(p0, p1, p2, p3, 1)).toEqual(p3);
    const mid = evaluateCubicBezier(p0, p1, p2, p3, 0.5);
    expect(mid.x).toBeCloseTo(100, 4);
    expect(mid.y).toBeCloseTo(90, 4);

    const tanMid = evaluateCubicBezierTangent(p0, p1, p2, p3, 0.5);
    expect(tanMid.x).toBeCloseTo(1, 4);
    expect(tanMid.y).toBeCloseTo(0, 4);

    const [left, right] = subdivideCubicBezier(p0, p1, p2, p3, 0.35);
    const origAt02 = evaluateCubicBezier(p0, p1, p2, p3, 0.175);
    const leftAt05 = evaluateCubicBezier(left[0], left[1], left[2], left[3], 0.5);
    expect(leftAt05.x).toBeCloseTo(origAt02.x, 4);
    expect(leftAt05.y).toBeCloseTo(origAt02.y, 4);

    // insertAnchorOnSegment mathematically preserves points along the curve
    const basePath: VectorPathData = {
      closed: false,
      anchors: [
        { x: 0, y: 0, outX: 40, outY: 120, handleMode: 'broken' },
        { x: 200, y: 0, inX: 160, inY: 120, handleMode: 'broken' },
      ],
    };
    const splitPath = insertAnchorOnSegment(basePath, 0, 0.5);
    expect(splitPath.anchors.length).toBe(3);
    expect(splitPath.anchors[1].x).toBeCloseTo(100, 4);
    expect(splitPath.anchors[1].y).toBeCloseTo(90, 4);

    const seg2Sample = evaluateCubicBezier(
      { x: splitPath.anchors[1].x, y: splitPath.anchors[1].y },
      { x: splitPath.anchors[1].outX!, y: splitPath.anchors[1].outY! },
      { x: splitPath.anchors[2].inX!, y: splitPath.anchors[2].inY! },
      { x: splitPath.anchors[2].x, y: splitPath.anchors[2].y },
      0.5
    );
    const origAt075 = evaluateCubicBezier(p0, p1, p2, p3, 0.75);
    expect(seg2Sample.x).toBeCloseTo(origAt075.x, 4);
    expect(seg2Sample.y).toBeCloseTo(origAt075.y, 4);
    expect(right[0].x).toBeCloseTo(left[3].x, 4);
  });

  it('hit-tests anchors, tangent handles, and segments, and supports symmetric vs Alt-broken handle editing', () => {
    let path: VectorPathData = {
      closed: true,
      anchors: [
        { x: 0, y: 0, inX: -30, inY: 0, outX: 30, outY: 0, handleMode: 'smooth' },
        { x: 120, y: 0, handleMode: 'corner' },
        { x: 120, y: 120, handleMode: 'corner' },
      ],
    };

    expect(hitTestBezierPath(path, { x: 2, y: 1 }, 8)).toMatchObject({ type: 'anchor', index: 0 });
    expect(hitTestBezierPath(path, { x: 31, y: 0 }, 8, 0)).toMatchObject({
      type: 'out-handle',
      index: 0,
    });
    expect(hitTestBezierPath(path, { x: -29, y: 0 }, 8, 0)).toMatchObject({
      type: 'in-handle',
      index: 0,
    });
    expect(hitTestBezierPath(path, { x: 120, y: 60 }, 8)).toMatchObject({
      type: 'segment',
      segIndex: 1,
    });

    // Smooth handle drag mirrors opposite handle
    path = moveHandle(path, 0, 'out', 45, 15, false);
    expect(path.anchors[0].inX).toBeCloseTo(-45, 4);
    expect(path.anchors[0].inY).toBeCloseTo(-15, 4);

    // Alt-drag breaks tangent handle independently
    path = moveHandle(path, 0, 'out', 50, -25, true);
    expect(path.anchors[0].handleMode).toBe('broken');
    expect(path.anchors[0].outX).toBeCloseTo(50, 4);
    expect(path.anchors[0].inX).toBeCloseTo(-45, 4);

    // Moving anchor translates both anchor and its handles together
    path = moveAnchor(path, 0, 10, 20);
    expect(path.anchors[0].x).toBe(10);
    expect(path.anchors[0].outX).toBeCloseTo(60, 4);
    expect(path.anchors[0].inY).toBeCloseTo(5, 4);

    // Convert anchor to corner collapses handles; deleteAnchor removes anchor cleanly
    path = convertAnchorMode(path, 0, 'corner');
    expect(path.anchors[0].outX).toBe(10);
    expect(path.anchors[0].inX).toBe(10);
    const trimmed = deleteAnchor(path, 1);
    expect(trimmed.anchors.length).toBe(2);
  });

  it('computes Union, Subtract, Intersect, and Exclude boolean operations accurately', () => {
    // Two overlapping 100x100 squares: A = [0..100, 0..100], B = [50..150, 0..100]
    // Overlap area = 50*100 = 5000
    // Union = 15000, Intersect = 5000, Subtract (A-B) = 5000, Exclude (XOR) = 10000
    const a = makeBoxPath(0, 0, 100, 100);
    const b = makeBoxPath(50, 0, 150, 100);

    const union = booleanOpPaths(a, b, 'union');
    expect(totalPathArea(union)).toBeCloseTo(15000, -1);
    expect(pointInPath(union, 25, 50)).toBe(true);
    expect(pointInPath(union, 75, 50)).toBe(true);
    expect(pointInPath(union, 125, 50)).toBe(true);
    expect(pointInPath(union, 175, 50)).toBe(false);

    const inter = booleanOpPaths(a, b, 'intersect');
    expect(totalPathArea(inter)).toBeCloseTo(5000, -1);
    expect(pointInPath(inter, 75, 50)).toBe(true);
    expect(pointInPath(inter, 25, 50)).toBe(false);
    expect(pointInPath(inter, 125, 50)).toBe(false);

    const sub = booleanOpPaths(a, b, 'subtract');
    expect(totalPathArea(sub)).toBeCloseTo(5000, -1);
    expect(pointInPath(sub, 25, 50)).toBe(true);
    expect(pointInPath(sub, 75, 50)).toBe(false);
    expect(pointInPath(sub, 125, 50)).toBe(false);

    const xor = booleanOpPaths(a, b, 'exclude');
    expect(totalPathArea(xor)).toBeCloseTo(10000, -1);
    expect(pointInPath(xor, 25, 50)).toBe(true);
    expect(pointInPath(xor, 75, 50)).toBe(false);
    expect(pointInPath(xor, 125, 50)).toBe(true);
  });

  it('parses SVG path d strings, builds arc-length tables, and rasterizes Bezier paths to SelectionMask', () => {
    const d = 'M 10 10 L 90 10 Q 110 50 90 90 C 60 110 40 110 10 90 Z';
    const parsed = parseSvgPathD(d);
    expect(parsed.closed).toBe(true);
    expect(parsed.anchors.length).toBeGreaterThanOrEqual(4);
    expect(pathToSvgD(parsed)).toContain('M 10 10');

    const lut = buildArcLengthTable(parsed, 24);
    expect(lut.totalLength).toBeGreaterThan(280);
    const midSample = sampleArcLengthTable(lut, lut.totalLength * 0.5);
    expect(midSample).not.toBeNull();

    const mask = rasterizeBezierPathToSelection(parsed, 120, 120);
    expect(mask.width).toBe(120);
    expect(mask.data[50 * 120 + 50]).toBe(255); // interior pixel selected
    expect(mask.data[2 * 120 + 2]).toBe(0); // exterior pixel unselected
  });
});

describe('Phase 6 — Parametric Vector Shapes & SVG Import', () => {
  it('generates all parametric vector shapes with accurate geometry and live speech tail', () => {
    const rect = generateRoundedRectPath(200, 120, [0, 30, 10, 40]);
    expect(rect.closed).toBe(true);
    expect(computePathBounds(rect).width).toBeCloseTo(200, 0);

    const ellipse = generateEllipsePath(180, 100);
    expect(ellipse.anchors.length).toBe(4);
    expect(computePathBounds(ellipse).height).toBeCloseTo(100, 0);

    const hex = generatePolygonPath(160, 160, 6);
    expect(hex.anchors.length).toBe(6);

    const star = generateStarPath(180, 180, 7, 0.35);
    expect(star.anchors.length).toBe(14);

    const arrow = generateArrowPath(220, 120, 0.4, 0.45);
    expect(arrow.anchors.length).toBe(7);

    const speechLeft = generateSpeechBubblePath(240, 160, 20, -0.35, 0.65);
    const speechRight = generateSpeechBubblePath(240, 160, 20, 0.35, 0.65);
    // Tail tip is anchor #6 — moving tailX swings it from negative X to positive X
    expect(speechLeft.anchors[6].x).toBeLessThan(-40);
    expect(speechRight.anchors[6].x).toBeGreaterThan(40);

    const heart = generateHeartPath(160, 160);
    expect(heart.closed).toBe(true);
    expect(pointInPath(heart, 0, 0)).toBe(true);

    const pigFace = generatePigStickerPath(180, 180, 'face');
    const pigCrown = generatePigStickerPath(180, 180, 'crown');
    expect(pigFace.anchors.length).toBeGreaterThanOrEqual(8);
    expect(pigCrown.anchors.length).toBe(7);
  });

  it('imports raw SVG d strings and full .svg markup as editable vector layers', () => {
    const fromD = importSvgToVectorPayload('d="M 0 0 L 100 0 L 50 90 Z"');
    expect(fromD).not.toBeNull();
    expect(fromD!.payload.shapeType).toBe('path');
    expect(fromD!.payload.path!.anchors.length).toBe(3);

    const svgDoc = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
        <path d="M 20 20 L 180 20 L 180 180 L 20 180 Z" fill="#38BDF8" stroke="#3B1F16" stroke-width="6"/>
        <circle cx="100" cy="100" r="35"/>
      </svg>
    `;
    const fromSvg = importSvgToVectorPayload(svgDoc);
    expect(fromSvg).not.toBeNull();
    expect(fromSvg!.payload.fillColor).toBe('#38BDF8');
    expect(fromSvg!.payload.strokeWidth).toBe(6);
    expect(fromSvg!.payload.path!.subPaths?.length).toBe(1);
  });
});

describe('Phase 6 — Text Warp, Vector Outlines & WCAG 2.1 Contrast Math', () => {
  it('computes distinct non-trivial displacements for all 8 Text Warp modes', () => {
    const styles = [
      'arc',
      'arc-lower',
      'arc-upper',
      'wave',
      'bulge',
      'flag',
      'rise',
      'squeeze',
    ] as const;

    for (const style of styles) {
      const sCenter = evaluateTextWarpSlice(0, style, 60);
      const sRight = evaluateTextWarpSlice(0.8, style, 60);
      const changed =
        Math.abs(sCenter.topY - -1) > 0.01 ||
        Math.abs(sCenter.bottomY - 1) > 0.01 ||
        Math.abs(sRight.topY - -1) > 0.01;
      expect(changed).toBe(true);
    }

    // Arc lifts center above edges; Bulge expands vertical scale at center; Squeeze pinches vertical scale at center
    expect(evaluateTextWarpPoint(0, 0, 'arc', 60).y).toBeLessThan(0);
    expect(evaluateTextWarpSlice(0, 'bulge', 60).scaleY).toBeGreaterThan(1.2);
    expect(evaluateTextWarpSlice(0, 'squeeze', 60).scaleY).toBeLessThan(0.8);
    expect(evaluateTextWarpPoint(1, 0, 'rise', 60).y).toBeLessThan(
      evaluateTextWarpPoint(-1, 0, 'rise', 60).y
    );
  });

  it('converts multiline text to editable Bezier vector outlines via opentype.js', () => {
    const payload: TextLayerPayload = {
      text: 'OINK!\nPRO',
      fontSize: 64,
      fontFamily: 'Fredoka',
      fillColor: '#FFD23F',
      strokeColor: '#3B1F16',
      strokeWidth: 4,
    };
    const res = convertTextToVectorOutlines(payload);
    expect(res.path.anchors.length).toBeGreaterThanOrEqual(4);
    expect(res.width).toBeGreaterThan(40);
    expect(res.height).toBeGreaterThan(60);
  });

  it('calculates exact WCAG 2.1 contrast ratios, AA/AAA verdicts, and accessible color suggestions', () => {
    const maxContrast = computeWcagContrast('#000000', '#FFFFFF');
    expect(maxContrast.ratio).toBeCloseTo(21, 1);
    expect(maxContrast.aaaNormal).toBe(true);
    expect(maxContrast.grade).toBe('AAA');

    const minContrast = computeWcagContrast('#777777', '#777777');
    expect(minContrast.ratio).toBeCloseTo(1, 2);
    expect(minContrast.aaLarge).toBe(false);
    expect(minContrast.grade).toBe('Fail');

    // Accessible color suggestion always yields AAA >= 7:1 on both dark and light backdrops
    const onDark = suggestAccessibleTextColor('#1A1A2E');
    expect(computeWcagContrast(onDark, '#1A1A2E').ratio).toBeGreaterThanOrEqual(7);
    const onLight = suggestAccessibleTextColor('#FFF9F2');
    expect(computeWcagContrast(onLight, '#FFF9F2').ratio).toBeGreaterThanOrEqual(7);
  });
});

describe('Phase 6 — Rulers, Magnetic Smart Snapping & Align/Distribute', () => {
  it('converts ruler units accurately across px, %, in, and cm at 300 DPI', () => {
    expect(pxToRulerUnit(300, 'in', 300, 1200)).toBeCloseTo(1, 4);
    expect(rulerUnitToPx(2.54, 'cm', 300, 1200)).toBeCloseTo(300, 3);
    expect(pxToRulerUnit(600, '%', 72, 1200)).toBeCloseTo(50, 4);
    const ticks = computeRulerTicks(0, 900, 0.8, 'px', 72, 900);
    expect(ticks.some((t) => t.major && t.label === '0')).toBe(true);
  });

  it('snaps to canvas center, guides, sibling edges, and equal-spacing gaps with pink badges', () => {
    const moving: LayerDocBounds = {
      layerId: 'm',
      left: 396,
      top: 247,
      right: 496,
      bottom: 347,
      width: 100,
      height: 100,
      cx: 446,
      cy: 297,
    };

    // Snap to canvas center (450, 300)
    const centerSnap = solveSmartSnap(moving, {
      docWidth: 900,
      docHeight: 600,
      guides: [],
      siblings: [],
      thresholdPx: 8,
    });
    expect(centerSnap.dx).toBeCloseTo(4, 4);
    expect(centerSnap.dy).toBeCloseTo(3, 4);
    expect(centerSnap.guideLines.length).toBe(2);

    // Snap to user guide
    const guideSnap = solveSmartSnap(
      { ...moving, left: 197, right: 297, cx: 247, top: 80, bottom: 180, cy: 130 },
      {
        docWidth: 900,
        docHeight: 600,
        guides: [{ id: 'g1', axis: 'v', position: 200 }],
        siblings: [],
        thresholdPx: 6,
      }
    );
    expect(guideSnap.dx).toBeCloseTo(3, 4);
    expect(guideSnap.guideLines[0]?.source).toBe('guide');

    // Equal-spacing snap between sibling A [100..200] and sibling B [400..500]
    // Exact center between right(A)=200 and left(B)=400 is cx=300 -> equal 50px gaps!
    const sibA: LayerDocBounds = {
      layerId: 'a',
      left: 100,
      right: 200,
      top: 200,
      bottom: 300,
      width: 100,
      height: 100,
      cx: 150,
      cy: 250,
    };
    const sibB: LayerDocBounds = {
      layerId: 'b',
      left: 400,
      right: 500,
      top: 200,
      bottom: 300,
      width: 100,
      height: 100,
      cx: 450,
      cy: 250,
    };
    const between: LayerDocBounds = {
      layerId: 'm',
      left: 253,
      right: 353,
      top: 200,
      bottom: 300,
      width: 100,
      height: 100,
      cx: 303,
      cy: 250,
    };
    const eqSnap = solveSmartSnap(between, {
      docWidth: 900,
      docHeight: 600,
      guides: [],
      siblings: [sibA, sibB],
      thresholdPx: 8,
    });
    expect(eqSnap.dx).toBeCloseTo(-3, 4);
    expect(eqSnap.spacingIndicators.length).toBe(2);
    expect(eqSnap.spacingIndicators[0].gapPx).toBe(50);
    expect(eqSnap.spacingIndicators[1].gapPx).toBe(50);
  });

  it('computes exact Align and Distribute deltas across 3 layers', () => {
    const boxes: LayerDocBounds[] = [
      { layerId: 'l1', left: 50, right: 150, top: 40, bottom: 100, width: 100, height: 60, cx: 100, cy: 70 },
      { layerId: 'l2', left: 190, right: 290, top: 120, bottom: 180, width: 100, height: 60, cx: 240, cy: 150 },
      { layerId: 'l3', left: 550, right: 650, top: 400, bottom: 460, width: 100, height: 60, cx: 600, cy: 430 },
    ];

    const alignCenter = computeAlignDeltas([boxes[0]], 'center-h', 900, 600, true);
    expect(boxes[0].cx + alignCenter.l1.dx).toBeCloseTo(450, 4);

    const distH = computeDistributeDeltas(boxes, 'horizontal');
    // Total span 50..650 = 600, sumWidths = 300 -> gap = 150 -> l2 left should move to 150+150 = 300
    expect(boxes[0].left + distH.l1.dx).toBeCloseTo(50, 4);
    expect(boxes[1].left + distH.l2.dx).toBeCloseTo(300, 4);
    expect(boxes[2].left + distH.l3.dx).toBeCloseTo(550, 4);

    const distV = computeDistributeDeltas(boxes, 'vertical');
    // Total span 40..460 = 420, sumHeights = 180 -> gap = 120 -> l2 top should move to 100+120 = 220
    expect(boxes[1].top + distV.l2.dy).toBeCloseTo(220, 4);
  });
});

describe('Phase 6 — StudioEngine SSR-Safety, Registries & Local Save/Load Round-Trip', () => {
  it('registers Phase 6 tools, panels, and commands and round-trips Bezier, Shape, Warped Text, Guides & Grid in JSON', () => {
    expect(toolRegistry.get('vec-pen')).toBeDefined();
    expect(toolRegistry.get('direct-select')).toBeDefined();
    expect(toolRegistry.get('vec-shape')).toBeDefined();
    expect(toolRegistry.get('type')).toBeDefined();
    expect(panelRegistry.get('vector')).toBeDefined();
    expect(panelRegistry.get('text')).toBeDefined();
    expect(panelRegistry.get('guides')).toBeDefined();
    expect(commandRegistry.get('view.rulers')).toBeDefined();
    expect(commandRegistry.get('vector.boolean-union')).toBeDefined();
    expect(commandRegistry.get('text.to-outlines')).toBeDefined();

    // Instantiate StudioEngine in Node (SSR-safe!)
    const engine = new StudioEngine(false);

    // 1. Add Cubic Bezier Pen path
    engine.startOrAddPenAnchor(120, 140, 160, 100, false);
    engine.startOrAddPenAnchor(320, 140, 360, 180, true);
    engine.startOrAddPenAnchor(220, 300);
    const penLayer = engine.commitPenDraftAsVectorLayer('both');
    expect(penLayer).not.toBeNull();
    expect(penLayer!.vector!.path!.anchors.length).toBe(3);

    // 2. Add Parametric Star & Live-Tail Speech Bubble & run Path Boolean Union
    const star = engine.addParametricShapeLayer('star', 420, 300, 180, 180);
    const bubble = engine.addParametricShapeLayer('speech', 480, 300, 200, 150);
    const unionLayer = engine.runPathBooleanOp('union', star.id);
    expect(unionLayer).not.toBeNull();
    expect(unionLayer!.vector!.shapeType).toBe('path');
    expect(bubble.kind).toBe('vector');

    // 3. Add Multiline Warped Text layer & Text-on-Path layer
    const warpedText = engine.addTextLayerAt(450, 120);
    engine.updateLayer(
      warpedText.id,
      {
        text: {
          ...warpedText.text!,
          text: 'SUPER PIGGY\nSTUDIO PRO',
          warpStyle: 'arc',
          warpBend: 55,
          letterSpacing: 3,
          lineHeight: 1.25,
          shadow: { enabled: true, color: '#3B1F16', offsetX: 4, offsetY: 6, blur: 8 },
        },
      },
      true
    );

    const pathText = engine.addTextLayerAt(450, 420);
    engine.updateLayer(
      pathText.id,
      {
        text: {
          ...pathText.text!,
          text: 'FOLLOWING THE CURVE',
          pathLayerId: penLayer!.id,
          pathOffset: 15,
        },
      },
      true
    );

    // 4. Add Guides, set Ruler unit & custom Grid config
    engine.setRulerUnit('in');
    engine.setGridConfig({ spacing: 75, color: '#FF5470', opacity: 0.4 });
    engine.addGuide('h', 240);
    engine.addGuide('v', 450);

    // 5. Serialize and reload into a brand-new StudioEngine
    const json = engine.serializeDocumentJson();
    const reloaded = new StudioEngine(false);
    reloaded.loadDocumentJsonString(json);

    expect(reloaded.doc.rulerUnit).toBe('in');
    expect(reloaded.doc.gridConfig?.spacing).toBe(75);
    expect(reloaded.doc.gridConfig?.color).toBe('#FF5470');
    expect(reloaded.doc.guides.length).toBe(2);
    expect(reloaded.doc.guides[0]).toMatchObject({ axis: 'h', position: 240 });
    expect(reloaded.doc.guides[1]).toMatchObject({ axis: 'v', position: 450 });

    const reloadedPen = reloaded.doc.layersById[penLayer!.id];
    expect(reloadedPen.vector?.shapeType).toBe('path');
    expect(reloadedPen.vector?.path?.anchors.length).toBe(3);

    const reloadedWarped = reloaded.doc.layersById[warpedText.id];
    expect(reloadedWarped.text?.text).toBe('SUPER PIGGY\nSTUDIO PRO');
    expect(reloadedWarped.text?.warpStyle).toBe('arc');
    expect(reloadedWarped.text?.warpBend).toBe(55);
    expect(reloadedWarped.text?.shadow?.enabled).toBe(true);

    const reloadedPathText = reloaded.doc.layersById[pathText.id];
    expect(reloadedPathText.text?.pathLayerId).toBe(penLayer!.id);
    expect(reloadedPathText.text?.pathOffset).toBe(15);

    engine.dispose();
    reloaded.dispose();
  });
});
