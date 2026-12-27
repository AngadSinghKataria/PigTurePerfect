import { describe, expect, it } from 'vitest';
import {
  BLEND_27_FRAG_SRC,
  BLEND_MODE_27_LIST,
  blendModeToShaderInt,
  blendRgb27,
  colorLum,
  colorSat,
  compositeRgbaBuffers,
  evalBlendIfAlpha,
  evalBlendIfRange,
} from '@/lib/studio/compositor/blendShaders';
import { compositeDocumentToBitmap } from '@/lib/studio/compositor/canvas2dCompositor';
import {
  applyLayerStylesCpu,
  createDefaultBevelEmboss,
  createDefaultColorOverlay,
  createDefaultDropShadow,
  createDefaultGradientOverlay,
  createDefaultInnerGlow,
  createDefaultInnerShadow,
  createDefaultOuterGlow,
  createDefaultPatternOverlay,
  createDefaultStroke,
} from '@/lib/studio/compositor/layerStyleShaders';
import { StudioEngine } from '@/lib/studio/engine';
import { AssetStore, TileStore } from '@/lib/studio/tileStore';
import {
  BLEND_MODE_META,
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  type BlendIfConfig,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
} from '@/lib/studio/types';

function makeDoc(width = 32, height = 32, background: 'transparent' | 'white' = 'transparent'): StudioDocument {
  return {
    id: 'doc-p2-test',
    schemaVersion: 2,
    name: 'Phase 2 Test Doc',
    width,
    height,
    dpi: 72,
    background,
    backgroundColor: '#FFFFFF',
    rootOrder: [],
    layersById: {},
    childOrderByGroup: {},
    guides: [],
    seamlessWrap: { enabled: false, previewMode: 'grid' },
    colorProofing: 'none',
    safeZoneOverlay: 'none',
    snapshots: [],
  };
}

function makeFillLayer(id: string, color: string, extra: Partial<StudioLayerNode> = {}): StudioLayerNode {
  return {
    id,
    parentId: null,
    name: id,
    kind: 'fill',
    visible: true,
    locks: createDefaultLocks(),
    opacity: 100,
    fillOpacity: 100,
    blendMode: 'normal',
    clippingMask: false,
    transform: createDefaultTransform(16, 16, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    fill: { fillType: 'solid', color1: color, color2: color },
    ...extra,
  };
}

function makeRectRasterLayer(
  tileStore: TileStore,
  id: string,
  w: number,
  h: number,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
  rgba: [number, number, number, number],
  extra: Partial<StudioLayerNode> = {}
): StudioLayerNode {
  const tileId = `tiles-${id}`;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const i = (y * w + x) * 4;
      buf[i] = rgba[0];
      buf[i + 1] = rgba[1];
      buf[i + 2] = rgba[2];
      buf[i + 3] = rgba[3];
    }
  }
  tileStore.importBitmap(tileId, w, h, buf, true);
  return {
    id,
    parentId: null,
    name: id,
    kind: 'raster',
    visible: true,
    locks: createDefaultLocks(),
    opacity: 100,
    fillOpacity: 100,
    blendMode: 'normal',
    clippingMask: false,
    transform: createDefaultTransform(w / 2, h / 2, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    tileLayerId: tileId,
    ...extra,
  };
}

describe('All 27 Photoshop Blend Modes (GPU Shader + CPU Mathematical Parity)', () => {
  it('registers all 27 blend modes with unique shader indices 0..26 and GLSL coverage', () => {
    expect(BLEND_MODE_27_LIST.length).toBe(27);
    expect(BLEND_MODE_META.length).toBe(27);
    const ids = new Set<number>();
    for (const mode of BLEND_MODE_27_LIST) {
      const idx = blendModeToShaderInt(mode);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThanOrEqual(26);
      ids.add(idx);
    }
    expect(ids.size).toBe(27);
    expect(BLEND_27_FRAG_SRC).toContain('blendRgb27');
    expect(BLEND_27_FRAG_SRC).toContain('dissolveHash');
    expect(BLEND_27_FRAG_SRC).toContain('evalBlendIfRange');
  });

  it('evaluates exact Photoshop mathematics across all 27 modes', () => {
    const d: [number, number, number] = [0.25, 0.5, 0.75];
    const s: [number, number, number] = [0.8, 0.4, 0.2];

    const check = (mode: BlendMode27, expected: [number, number, number], tol = 3) => {
      const [r, g, b] = blendRgb27(mode, d[0], d[1], d[2], s[0], s[1], s[2]);
      expect(r).toBeCloseTo(expected[0], tol);
      expect(g).toBeCloseTo(expected[1], tol);
      expect(b).toBeCloseTo(expected[2], tol);
    };

    // Normal & Dissolve RGB
    check('normal', [0.8, 0.4, 0.2]);
    check('dissolve', [0.8, 0.4, 0.2]);

    // Darken family
    check('darken', [0.25, 0.4, 0.2]);
    check('multiply', [0.25 * 0.8, 0.5 * 0.4, 0.75 * 0.2]);
    check('color-burn', [
      1 - Math.min(1, (1 - 0.25) / 0.8),
      1 - Math.min(1, (1 - 0.5) / 0.4),
      1 - Math.min(1, (1 - 0.75) / 0.2),
    ]);
    check('linear-burn', [
      Math.max(0, 0.25 + 0.8 - 1),
      Math.max(0, 0.5 + 0.4 - 1),
      Math.max(0, 0.75 + 0.2 - 1),
    ]);
    // Darker Color: lum(d)=0.4525, lum(s)=0.498 -> d is darker
    check('darker-color', d);

    // Lighten family
    check('lighten', [0.8, 0.5, 0.75]);
    check('screen', [
      1 - (1 - 0.25) * (1 - 0.8),
      1 - (1 - 0.5) * (1 - 0.4),
      1 - (1 - 0.75) * (1 - 0.2),
    ]);
    check('color-dodge', [
      Math.min(1, 0.25 / (1 - 0.8)),
      Math.min(1, 0.5 / (1 - 0.4)),
      Math.min(1, 0.75 / (1 - 0.2)),
    ]);
    check('linear-dodge', [Math.min(1, 0.25 + 0.8), Math.min(1, 0.5 + 0.4), Math.min(1, 0.75 + 0.2)]);
    // Lighter Color: lum(s)=0.498 > lum(d)=0.4525 -> s is lighter
    check('lighter-color', s);

    // Contrast family
    check('overlay', [
      2 * 0.25 * 0.8,
      1 - 2 * (1 - 0.5) * (1 - 0.4),
      1 - 2 * (1 - 0.75) * (1 - 0.2),
    ]);
    // Soft Light (exact W3C formula)
    const slR = 0.25 + (2 * 0.8 - 1) * ((((16 * 0.25 - 12) * 0.25 + 4) * 0.25) - 0.25);
    const slG = 0.5 - (1 - 2 * 0.4) * 0.5 * (1 - 0.5);
    const slB = 0.75 - (1 - 2 * 0.2) * 0.75 * (1 - 0.75);
    check('soft-light', [slR, slG, slB]);

    check('hard-light', [
      1 - 2 * (1 - 0.25) * (1 - 0.8),
      2 * 0.5 * 0.4,
      2 * 0.75 * 0.2,
    ]);
    // Vivid Light: sR=0.8>0.5 (dodge by 0.6), sG=0.4<=0.5 (burn by 0.8), sB=0.2<=0.5 (burn by 0.4)
    check('vivid-light', [
      Math.min(1, 0.25 / (1 - 0.6)),
      1 - Math.min(1, (1 - 0.5) / 0.8),
      1 - Math.min(1, (1 - 0.75) / 0.4),
    ]);
    check('linear-light', [
      Math.min(1, Math.max(0, 0.25 + 2 * 0.8 - 1)),
      Math.min(1, Math.max(0, 0.5 + 2 * 0.4 - 1)),
      Math.min(1, Math.max(0, 0.75 + 2 * 0.2 - 1)),
    ]);
    check('pin-light', [Math.max(0.25, 2 * 0.8 - 1), Math.min(0.5, 2 * 0.4), Math.min(0.75, 2 * 0.2)]);
    check('hard-mix', [1, 0, 0]);

    // Compare family
    check('difference', [Math.abs(0.25 - 0.8), Math.abs(0.5 - 0.4), Math.abs(0.75 - 0.2)]);
    check('exclusion', [
      0.25 + 0.8 - 2 * 0.25 * 0.8,
      0.5 + 0.4 - 2 * 0.5 * 0.4,
      0.75 + 0.2 - 2 * 0.75 * 0.2,
    ]);
    check('subtract', [0, 0.1, 0.55]);
    check('divide', [0.25 / 0.8, 1, 1]);

    // Non-separable HSL Color family invariants
    const dstLum = colorLum(d[0], d[1], d[2]);
    const srcLum = colorLum(s[0], s[1], s[2]);
    const dstSat = colorSat(d[0], d[1], d[2]);
    const srcSat = colorSat(s[0], s[1], s[2]);

    const hueRes = blendRgb27('hue', d[0], d[1], d[2], s[0], s[1], s[2]);
    expect(colorLum(hueRes[0], hueRes[1], hueRes[2])).toBeCloseTo(dstLum, 2);
    expect(hueRes[0]).toBeGreaterThan(hueRes[2]); // takes source red-dominant hue!

    const satRes = blendRgb27('saturation', d[0], d[1], d[2], s[0], s[1], s[2]);
    expect(colorLum(satRes[0], satRes[1], satRes[2])).toBeCloseTo(dstLum, 2);
    expect(colorSat(satRes[0], satRes[1], satRes[2])).toBeCloseTo(srcSat, 1);

    const colRes = blendRgb27('color', d[0], d[1], d[2], s[0], s[1], s[2]);
    expect(colorLum(colRes[0], colRes[1], colRes[2])).toBeCloseTo(dstLum, 2);
    expect(colRes[0]).toBeGreaterThan(colRes[2]);

    const lumRes = blendRgb27('luminosity', d[0], d[1], d[2], s[0], s[1], s[2]);
    expect(colorLum(lumRes[0], lumRes[1], lumRes[2])).toBeCloseTo(srcLum, 2);
    expect(lumRes[2]).toBeGreaterThan(lumRes[0]); // keeps destination blue-dominant hue!
    expect(dstSat).toBeGreaterThan(0);
  });

  it('renders Dissolve with binary stochastic alpha and ~50% pixel coverage at 50% opacity', () => {
    const w = 40;
    const h = 40;
    const dst = new Uint8ClampedArray(w * h * 4);
    const src = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < src.length; i += 4) {
      src[i] = 255;
      src[i + 1] = 80;
      src[i + 2] = 120;
      src[i + 3] = 255;
    }

    compositeRgbaBuffers({
      dst,
      src,
      width: w,
      height: h,
      opacity01: 0.5,
      blendMode: 'dissolve',
    });

    let opaqueCount = 0;
    let transparentCount = 0;
    for (let i = 0; i < dst.length; i += 4) {
      expect(dst[i + 3] === 0 || dst[i + 3] === 255).toBe(true);
      if (dst[i + 3] === 255) opaqueCount++;
      else transparentCount++;
    }
    const ratio = opaqueCount / (w * h);
    expect(ratio).toBeGreaterThan(0.42);
    expect(ratio).toBeLessThan(0.58);
    expect(transparentCount).toBeGreaterThan(600);
  });
});

describe('Fill Opacity vs Layer Opacity + All 9 Live Layer Styles (fx)', () => {
  it('keeps Drop Shadow and Outside Stroke visible when Fill = 0% and Layer Opacity = 100%', () => {
    const doc = makeDoc(48, 48, 'transparent');
    const tiles = new TileStore();
    const assets = new AssetStore();

    // Red square centered at (16..32, 16..32) with Fill = 0% and Opacity = 100%
    const layer = makeRectRasterLayer(tiles, 'hollow', 48, 48, 16, 16, 32, 32, [255, 0, 0, 255], {
      opacity: 100,
      fillOpacity: 0,
      styles: {
        enabled: true,
        stroke: {
          enabled: true,
          color: '#FFFFFF',
          opacity: 100,
          size: 4,
          position: 'outside',
          blendMode: 'normal',
        },
        dropShadow: {
          enabled: true,
          color: '#112233',
          opacity: 100,
          angle: 0, // +X offset
          distance: 10,
          spread: 0,
          blur: 1,
          blendMode: 'normal',
        },
      },
    });

    doc.layersById[layer.id] = layer;
    doc.rootOrder = [layer.id];

    const out = compositeDocumentToBitmap(doc, tiles, assets);

    // 1) Inside left side of square (x=18, y=24): Fill=0% so red body must NOT be drawn!
    const insideIdx = (24 * 48 + 18) * 4;
    expect(out.data[insideIdx]).toBe(0);
    expect(out.data[insideIdx + 3]).toBe(0);

    // 2) Outside left edge (x=14, y=24): White Outside Stroke MUST be crisp & fully visible!
    const strokeIdx = (24 * 48 + 14) * 4;
    expect(out.data[strokeIdx]).toBe(255);
    expect(out.data[strokeIdx + 1]).toBe(255);
    expect(out.data[strokeIdx + 2]).toBe(255);
    expect(out.data[strokeIdx + 3]).toBe(255);

    // 3) Shadow offset to the right (x=39, y=24): Drop Shadow MUST be visible!
    const shadowIdx = (24 * 48 + 39) * 4;
    expect(out.data[shadowIdx + 3]).toBeGreaterThan(200);
    expect(out.data[shadowIdx + 2]).toBeGreaterThan(35); // #112233 blue channel = 51

    // 4) Dropping Layer Opacity to 50% scales BOTH stroke & shadow down uniformly
    layer.opacity = 50;
    const half = compositeDocumentToBitmap(doc, tiles, assets);
    expect(half.data[strokeIdx + 3]).toBeGreaterThan(115);
    expect(half.data[strokeIdx + 3]).toBeLessThan(140);
  });

  it('evaluates all 9 Layer Styles (Drop/Inner Shadow, Outer/Inner Glow, Stroke, Bevel, Color/Gradient/Pattern Overlays)', () => {
    const w = 40;
    const h = 40;
    const body = new Uint8ClampedArray(w * h * 4);
    for (let y = 10; y < 30; y++) {
      for (let x = 10; x < 30; x++) {
        const i = (y * w + x) * 4;
        body[i] = 120;
        body[i + 1] = 120;
        body[i + 2] = 120;
        body[i + 3] = 255;
      }
    }

    const stylesToCheck = [
      { name: 'dropShadow', cfg: { enabled: true, dropShadow: createDefaultDropShadow() } },
      { name: 'innerShadow', cfg: { enabled: true, innerShadow: createDefaultInnerShadow() } },
      { name: 'outerGlow', cfg: { enabled: true, outerGlow: createDefaultOuterGlow() } },
      { name: 'innerGlow', cfg: { enabled: true, innerGlow: createDefaultInnerGlow() } },
      { name: 'stroke-outside', cfg: { enabled: true, stroke: { ...createDefaultStroke(), position: 'outside' as const } } },
      { name: 'stroke-center', cfg: { enabled: true, stroke: { ...createDefaultStroke(), position: 'center' as const } } },
      { name: 'stroke-inside', cfg: { enabled: true, stroke: { ...createDefaultStroke(), position: 'inside' as const } } },
      { name: 'bevelEmboss', cfg: { enabled: true, bevelEmboss: createDefaultBevelEmboss() } },
      { name: 'colorOverlay', cfg: { enabled: true, colorOverlay: createDefaultColorOverlay() } },
      { name: 'gradientOverlay', cfg: { enabled: true, gradientOverlay: createDefaultGradientOverlay() } },
      { name: 'patternOverlay', cfg: { enabled: true, patternOverlay: createDefaultPatternOverlay() } },
    ];

    for (const s of stylesToCheck) {
      const styled = applyLayerStylesCpu(body, w, h, s.cfg, 1, 1);
      let diffPixels = 0;
      for (let i = 0; i < body.length; i += 4) {
        if (
          Math.abs(styled[i] - body[i]) > 3 ||
          Math.abs(styled[i + 1] - body[i + 1]) > 3 ||
          Math.abs(styled[i + 2] - body[i + 2]) > 3 ||
          Math.abs(styled[i + 3] - body[i + 3]) > 3
        ) {
          diffPixels++;
        }
      }
      expect(diffPixels, `Expected style "${s.name}" to visibly modify pixels`).toBeGreaterThan(20);
    }
  });
});

describe('Blend If Smooth Split-Feather Ramp', () => {
  it('computes exact linear split-feather alpha ramps for dark and bright ranges', () => {
    const range = { blackMin: 50, blackMax: 150, whiteMin: 180, whiteMax: 230 };

    expect(evalBlendIfRange(20 / 255, range)).toBeCloseTo(0, 5);
    expect(evalBlendIfRange(50 / 255, range)).toBeCloseTo(0, 5);
    expect(evalBlendIfRange(100 / 255, range)).toBeCloseTo(0.5, 5);
    expect(evalBlendIfRange(150 / 255, range)).toBeCloseTo(1, 5);
    expect(evalBlendIfRange(165 / 255, range)).toBeCloseTo(1, 5);
    expect(evalBlendIfRange(205 / 255, range)).toBeCloseTo(0.5, 5);
    expect(evalBlendIfRange(230 / 255, range)).toBeCloseTo(0, 5);
    expect(evalBlendIfRange(250 / 255, range)).toBeCloseTo(0, 5);
  });

  it('evaluates This Layer + Underlying Layer Blend If across Gray and RGB channels in full composite', () => {
    const doc = makeDoc(16, 4, 'transparent');
    const tiles = new TileStore();
    const assets = new AssetStore();

    // Underlying layer: red ramp from 0..255 left to right
    const underBuf = new Uint8ClampedArray(16 * 4 * 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4;
        underBuf[i] = Math.round((x / 15) * 255);
        underBuf[i + 1] = 0;
        underBuf[i + 2] = 0;
        underBuf[i + 3] = 255;
      }
    }
    tiles.importBitmap('under', 16, 4, underBuf, true);

    const underLayer: StudioLayerNode = {
      id: 'under-layer',
      parentId: null,
      name: 'Red Ramp',
      kind: 'raster',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(8, 2, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      tileLayerId: 'under',
    };

    const blendIf: BlendIfConfig = {
      channel: 'r',
      thisLayer: { blackMin: 0, blackMax: 0, whiteMin: 255, whiteMax: 255 },
      underlying: { blackMin: 0, blackMax: 0, whiteMin: 80, whiteMax: 180 },
    };

    // Bright green top layer that fades out where underlying Red > 80..180
    const topLayer = makeFillLayer('top-green', '#00FF00', { blendIf });

    doc.layersById[underLayer.id] = underLayer;
    doc.layersById[topLayer.id] = topLayer;
    doc.rootOrder = [underLayer.id, topLayer.id];

    const out = compositeDocumentToBitmap(doc, tiles, assets);

    // x=0 (underlying R=0): top green stays 100% opaque -> G=255
    expect(out.data[(1 * 16 + 0) * 4 + 1]).toBe(255);
    // x=8 (underlying R~136, midway through 80..180): smooth partial green (~110..150)
    const midG = out.data[(1 * 16 + 8) * 4 + 1];
    expect(midG).toBeGreaterThan(80);
    expect(midG).toBeLessThan(180);
    // x=15 (underlying R=255): top green completely hidden -> G=0, R=255
    expect(out.data[(1 * 16 + 15) * 4 + 1]).toBe(0);
    expect(out.data[(1 * 16 + 15) * 4]).toBe(255);

    // Verify helper directly
    expect(evalBlendIfAlpha(blendIf, 0, 1, 0, 130 / 255, 0, 0)).toBeCloseTo(0.5, 2);
  });
});

describe('Nested Layer Groups (Pass Through vs Isolated) & Clipping Masks', () => {
  it('applies adjustments inside Pass Through groups to backdrop, but isolates them in Normal groups', () => {
    const doc = makeDoc(16, 16, 'transparent');
    const tiles = new TileStore();
    const assets = new AssetStore();

    const base = makeFillLayer('base-mid', '#808080');
    const adj: StudioLayerNode = {
      id: 'adj-bright',
      parentId: 'grp-1',
      name: 'Brighten',
      kind: 'adjustment',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(8, 8, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      adjustment: {
        type: 'basic-glow',
        brightness: 160,
        contrast: 100,
        saturation: 100,
        hue: 0,
        blur: 0,
      },
    };
    const group: StudioLayerNode = {
      id: 'grp-1',
      parentId: null,
      name: 'Folder',
      kind: 'group',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'pass-through',
      clippingMask: false,
      transform: createDefaultTransform(8, 8, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      collapsed: false,
    };

    doc.layersById[base.id] = base;
    doc.layersById[adj.id] = adj;
    doc.layersById[group.id] = group;
    doc.childOrderByGroup[group.id] = [adj.id];
    doc.rootOrder = [base.id, group.id];

    // 1) Pass Through group -> brightens base #808080 (128) to ~205!
    const passOut = compositeDocumentToBitmap(doc, tiles, assets);
    expect(passOut.data[0]).toBeGreaterThan(190);

    // 2) Switch same group to Normal (isolated) -> base stays untouched at 128!
    group.blendMode = 'normal';
    const normOut = compositeDocumentToBitmap(doc, tiles, assets);
    expect(normOut.data[0]).toBe(128);
  });

  it('clips upper layers to the base layer alpha and hides clipped layers when base is hidden', () => {
    const doc = makeDoc(24, 24, 'transparent');
    const tiles = new TileStore();
    const assets = new AssetStore();

    // Base square only occupies x=8..16, y=8..16
    const base = makeRectRasterLayer(tiles, 'base-box', 24, 24, 8, 8, 16, 16, [255, 0, 0, 255]);
    // Full-canvas bright blue fill clipped to base-box
    const clipped = makeFillLayer('clipped-blue', '#0000FF', { clippingMask: true });

    doc.layersById[base.id] = base;
    doc.layersById[clipped.id] = clipped;
    doc.rootOrder = [base.id, clipped.id];

    const out = compositeDocumentToBitmap(doc, tiles, assets);

    // Inside base square (12, 12): blue clipped layer shows!
    const inIdx = (12 * 24 + 12) * 4;
    expect(out.data[inIdx]).toBe(0);
    expect(out.data[inIdx + 2]).toBe(255);
    expect(out.data[inIdx + 3]).toBe(255);

    // Outside base square (2, 2): MUST remain completely transparent!
    const outIdx = (2 * 24 + 2) * 4;
    expect(out.data[outIdx + 3]).toBe(0);

    // Hiding the base layer also hides clipped layers
    base.visible = false;
    const hiddenOut = compositeDocumentToBitmap(doc, tiles, assets);
    expect(hiddenOut.data[inIdx + 3]).toBe(0);
  });
});

describe('Enhanced Layer Masks (Density, Live Non-Destructive Feather, Invert, Disable, Offset)', () => {
  it('applies Mask Density, Live Feather, Invert, Disable, and Unlinked Offset without mutating tiles', () => {
    const doc = makeDoc(32, 16, 'transparent');
    const tiles = new TileStore();
    const assets = new AssetStore();

    // Left half black (0), right half white (255)
    const maskRgba = new Uint8ClampedArray(32 * 16 * 4);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 32; x++) {
        const v = x >= 16 ? 255 : 0;
        const i = (y * 32 + x) * 4;
        maskRgba[i] = v;
        maskRgba[i + 1] = v;
        maskRgba[i + 2] = v;
        maskRgba[i + 3] = 255;
      }
    }
    tiles.importBitmap('hard-mask', 32, 16, maskRgba, true);

    const layer = makeFillLayer('red-masked', '#FF0000', {
      mask: {
        enabled: true,
        linked: true,
        inverted: false,
        density: 100,
        featherPx: 0,
        offsetX: 0,
        offsetY: 0,
        tileLayerId: 'hard-mask',
      },
    });
    doc.layersById[layer.id] = layer;
    doc.rootOrder = [layer.id];

    // 1) Sharp mask, density 100%
    const sharp = compositeDocumentToBitmap(doc, tiles, assets);
    expect(sharp.data[(8 * 32 + 4) * 4 + 3]).toBe(0);
    expect(sharp.data[(8 * 32 + 24) * 4 + 3]).toBe(255);

    // 2) Density 50% -> hidden side becomes 50% visible (~128)
    layer.mask!.density = 50;
    const halfDens = compositeDocumentToBitmap(doc, tiles, assets);
    expect(halfDens.data[(8 * 32 + 4) * 4 + 3]).toBeGreaterThan(120);
    expect(halfDens.data[(8 * 32 + 4) * 4 + 3]).toBeLessThan(136);

    // 3) Live non-destructive Feather = 5px -> smooth gradient near x=15..16
    layer.mask!.density = 100;
    layer.mask!.featherPx = 5;
    const feathered = compositeDocumentToBitmap(doc, tiles, assets);
    const edgeAlpha = feathered.data[(8 * 32 + 15) * 4 + 3];
    expect(edgeAlpha).toBeGreaterThan(40);
    expect(edgeAlpha).toBeLessThan(215);

    // Resetting featherPx back to 0 restores exact hard edge (proving non-destructiveness!)
    layer.mask!.featherPx = 0;
    const restored = compositeDocumentToBitmap(doc, tiles, assets);
    expect(restored.data[(8 * 32 + 15) * 4 + 3]).toBe(0);
    expect(restored.data[(8 * 32 + 16) * 4 + 3]).toBe(255);

    // 4) Invert mask
    layer.mask!.inverted = true;
    const invOut = compositeDocumentToBitmap(doc, tiles, assets);
    expect(invOut.data[(8 * 32 + 4) * 4 + 3]).toBe(255);
    expect(invOut.data[(8 * 32 + 24) * 4 + 3]).toBe(0);

    // 5) Disable mask
    layer.mask!.enabled = false;
    const disOut = compositeDocumentToBitmap(doc, tiles, assets);
    expect(disOut.data[(8 * 32 + 24) * 4 + 3]).toBe(255);

    // 6) Offset mask by +6px
    layer.mask!.enabled = true;
    layer.mask!.inverted = false;
    layer.mask!.offsetX = 6;
    const shiftedOut = compositeDocumentToBitmap(doc, tiles, assets);
    expect(shiftedOut.data[(8 * 32 + 19) * 4 + 3]).toBe(0);
    expect(shiftedOut.data[(8 * 32 + 23) * 4 + 3]).toBe(255);
  });
});

describe('StudioEngine Phase 2 Layer Stack, Locks, Groups & Style Copy/Paste', () => {
  it('supports nesting, cycle prevention, granular locks, clipping, and fx copy/paste/presets', () => {
    const engine = new StudioEngine(false);
    engine.addLayerKind('vector');
    const shapeId = engine.getActiveLayer()!.id;
    engine.addLayerKind('text');
    const textId = engine.getActiveLayer()!.id;
    engine.addLayerKind('group');
    const grpId = engine.getActiveLayer()!.id;

    // Nest shape & text inside group
    engine.moveLayerTo(shapeId, grpId, 0);
    engine.moveLayerTo(textId, grpId, 1);
    expect(engine.doc.childOrderByGroup[grpId]).toEqual([shapeId, textId]);
    expect(engine.doc.layersById[textId].parentId).toBe(grpId);

    // Cycle guard: moving a group into itself must be ignored
    engine.moveLayerTo(grpId, grpId, 0);
    expect(engine.doc.layersById[grpId].parentId).toBeNull();

    // Clip text to shape inside the group
    engine.toggleClippingMask(textId);
    expect(engine.doc.layersById[textId].clippingMask).toBe(true);

    // Apply fx preset, copy style, paste onto shape, then clear
    engine.applyLayerStylePreset(textId, 'sticker-outline');
    expect(engine.doc.layersById[textId].styles.enabled).toBe(true);
    expect(engine.doc.layersById[textId].styles.stroke?.enabled).toBe(true);

    engine.copyLayerStyle(textId);
    expect(engine.getSnapshot().hasCopiedStyle).toBe(true);
    engine.pasteLayerStyle(shapeId);
    expect(engine.doc.layersById[shapeId].styles.stroke?.color).toBe('#FFFFFF');

    // Granular lock: locking Position blocks moveActiveLayerImperative, but allows color tag change
    engine.setActiveLayer(shapeId);
    const origX = engine.doc.layersById[shapeId].transform.x;
    engine.toggleLayerLockFlag(shapeId, 'position');
    engine.moveActiveLayerImperative(origX + 50, 200);
    expect(engine.doc.layersById[shapeId].transform.x).toBe(origX);
    engine.setLayerColorTag(shapeId, 'mint');
    expect(engine.doc.layersById[shapeId].colorTag).toBe('mint');

    // Ungroup restores children cleanly to rootOrder
    engine.ungroupLayer(grpId);
    expect(engine.doc.layersById[grpId]).toBeUndefined();
    expect(engine.doc.layersById[shapeId].parentId).toBeNull();
    expect(engine.doc.layersById[textId].parentId).toBeNull();

    engine.dispose();
  });
});
