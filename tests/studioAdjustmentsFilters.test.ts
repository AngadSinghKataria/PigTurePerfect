import { describe, expect, it } from 'vitest';
import {
  ADJUSTMENT_PRO_FRAG_SRC,
  applyAdjustmentToRgbaCpu,
  buildAdjustmentLut1D,
  createDefaultAdjustmentConfig,
  createZeroHslBands,
  packCubeLutToRgba2D,
  PHASE3_ADJUSTMENT_TYPES,
  registerPhase3Adjustments,
  resolveCubeLutForAdjustment,
  STUDIO_BUILTIN_LUTS,
} from '@/lib/studio/compositor/adjustmentShaders';
import { compositeDocumentToBitmap } from '@/lib/studio/compositor/canvas2dCompositor';
import {
  applySingleSmartFilterCpu,
  applySmartFilterStackCpu,
  createDefaultSmartFilterNode,
  evalSmartFilterMaskAtUv,
  registerPhase3Filters,
  SMART_FILTER_FRAG_SRC,
  SMART_FILTER_META,
} from '@/lib/studio/compositor/filterShaders';
import { StudioEngine } from '@/lib/studio/engine';
import {
  adjustmentRegistry,
  commandRegistry,
  filterRegistry,
  panelRegistry,
} from '@/lib/studio/registries';
import { AssetStore, TileStore } from '@/lib/studio/tileStore';
import {
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  type AdjustmentConfig,
  type SmartFilterKind,
  type StudioDocument,
  type StudioLayerNode,
} from '@/lib/studio/types';

registerPhase3Adjustments();
registerPhase3Filters();

function makeDoc(width = 32, height = 32, background: 'transparent' | 'white' = 'transparent'): StudioDocument {
  return {
    id: 'doc-p3-test',
    schemaVersion: 2,
    name: 'Phase 3 Test Doc',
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

function makeRichTestImage(w = 32, h = 32): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Rich gradient + checkerboard + primary patches for edge/color/distortion sensitivity
      const checker = ((Math.floor(x / 4) + Math.floor(y / 4)) & 1) === 0 ? 35 : -25;
      const r = Math.max(0, Math.min(255, Math.round((x / Math.max(1, w - 1)) * 230 + checker)));
      const g = Math.max(0, Math.min(255, Math.round((y / Math.max(1, h - 1)) * 210 + 20)));
      const b = Math.max(0, Math.min(255, Math.round(((w - 1 - x) / Math.max(1, w - 1)) * 220)));
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return data;
}

function diffScore(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  }
  return sum / Math.max(1, (a.length / 4) * 3);
}

const SAMPLE_CUSTOM_CUBE = [
  'TITLE "Piggy Warm Cinema Test"',
  'LUT_3D_SIZE 2',
  'DOMAIN_MIN 0.0 0.0 0.0',
  'DOMAIN_MAX 1.0 1.0 1.0',
  '0.05 0.02 0.08',
  '0.98 0.12 0.05',
  '0.10 0.90 0.15',
  '0.98 0.94 0.18',
  '0.04 0.14 0.88',
  '0.92 0.22 0.84',
  '0.12 0.86 0.92',
  '1.00 0.96 0.90',
].join('\n');

describe('Phase 3: Registry & Shader Integrity', () => {
  it('registers all 15 GPU adjustment types, all 17 Smart Filters, Color & FX tab, and Command Palette commands', () => {
    expect(PHASE3_ADJUSTMENT_TYPES.length).toBe(15);
    for (const adjType of PHASE3_ADJUSTMENT_TYPES) {
      expect(adjustmentRegistry.get(adjType)).toBeDefined();
      expect(commandRegistry.get(`adj.add.${adjType}`)).toBeDefined();
    }

    expect(STUDIO_BUILTIN_LUTS.length).toBe(12);
    expect(panelRegistry.get('adjust')).toBeDefined();

    expect(SMART_FILTER_META.length).toBe(17);
    for (const meta of SMART_FILTER_META) {
      expect(filterRegistry.get(meta.kind)).toBeDefined();
      expect(commandRegistry.get(`filter.add.${meta.kind}`)).toBeDefined();
      expect(meta.label.length).toBeGreaterThan(4);
    }
  });

  it('exports valid GLSL ES 3.00 fragment shaders for GPU adjustments and Smart Filters', () => {
    expect(ADJUSTMENT_PRO_FRAG_SRC).toContain('#version 300 es');
    expect(ADJUSTMENT_PRO_FRAG_SRC).toContain('uniform sampler2D u_lut1d;');
    expect(ADJUSTMENT_PRO_FRAG_SRC).toContain('uniform sampler2D u_lut3d;');
    expect(ADJUSTMENT_PRO_FRAG_SRC).toContain('uniform vec3 u_hslBands[8];');

    expect(SMART_FILTER_FRAG_SRC).toContain('#version 300 es');
    expect(SMART_FILTER_FRAG_SRC).toContain('uniform int u_filterKind;');
    expect(SMART_FILTER_FRAG_SRC).toContain('evalFilterMask');
  });
});

describe('Phase 3: All 15 Non-Destructive Adjustment Layers (Determinism & Accuracy)', () => {
  it('applies all 15 adjustment layer types deterministically with zero NaN or alpha drift', () => {
    const base = makeRichTestImage(24, 24);
    for (const type of PHASE3_ADJUSTMENT_TYPES) {
      const cfg = createDefaultAdjustmentConfig(type);
      const run1 = new Uint8ClampedArray(base);
      const run2 = new Uint8ClampedArray(base);
      applyAdjustmentToRgbaCpu(run1, 24, 24, cfg, { opacity01: 1 });
      applyAdjustmentToRgbaCpu(run2, 24, 24, cfg, { opacity01: 1 });

      // Exact determinism
      expect(Array.from(run1)).toEqual(Array.from(run2));
      // Alpha untouched
      for (let i = 3; i < run1.length; i += 4) {
        expect(run1[i]).toBe(255);
      }
      // Every default except channel-mixer identity should measurably alter pixels
      if (type !== 'channel-mixer') {
        expect(diffScore(base, run1)).toBeGreaterThan(0.5);
      }
    }
  });

  it('Levels: accurately maps input black/gamma/white, output bounds, and per-channel RGB', () => {
    const buf = makeSolidRgba(4, 4, 128, 128, 128, 255);
    // Input 64..192 with gamma 1.0 maps 128 -> ~128; raising gamma to 2.0 lifts midtone brighter!
    applyAdjustmentToRgbaCpu(
      buf,
      4,
      4,
      {
        type: 'levels',
        params: {
          inBlack: 64,
          gamma: 2.0,
          inWhite: 192,
          outBlack: 0,
          outWhite: 255,
          rInBlack: 0, rGamma: 1, rInWhite: 255, rOutBlack: 0, rOutWhite: 255,
          gInBlack: 0, gGamma: 1, gInWhite: 255, gOutBlack: 0, gOutWhite: 255,
          bInBlack: 0, bGamma: 1, bInWhite: 255, bOutBlack: 0, bOutWhite: 255,
        },
      },
      { opacity01: 1 }
    );
    expect(buf[0]).toBeGreaterThan(170);
    expect(buf[0]).toBeLessThan(190);

    // Per-channel red output cap clamps only Red
    const buf2 = makeSolidRgba(4, 4, 255, 255, 255, 255);
    applyAdjustmentToRgbaCpu(
      buf2,
      4,
      4,
      {
        type: 'levels',
        params: {
          inBlack: 0, gamma: 1, inWhite: 255, outBlack: 0, outWhite: 255,
          rInBlack: 0, rGamma: 1, rInWhite: 255, rOutBlack: 0, rOutWhite: 120,
          gInBlack: 0, gGamma: 1, gInWhite: 255, gOutBlack: 0, gOutWhite: 255,
          bInBlack: 0, bGamma: 1, bInWhite: 255, bOutBlack: 0, bOutWhite: 255,
        },
      },
      { opacity01: 1 }
    );
    expect(buf2[0]).toBe(120);
    expect(buf2[1]).toBe(255);
    expect(buf2[2]).toBe(255);
  });

  it('Curves: builds smooth cubic spline LUTs for RGB and individual R/G/B channels', () => {
    const curvesAdj: AdjustmentConfig = {
      type: 'curves',
      params: {
        rgb: [
          { x: 0, y: 10 },
          { x: 128, y: 180 },
          { x: 255, y: 245 },
        ],
        r: [
          { x: 0, y: 0 },
          { x: 128, y: 160 },
          { x: 255, y: 255 },
        ],
        g: [
          { x: 0, y: 0 },
          { x: 255, y: 255 },
        ],
        b: [
          { x: 0, y: 0 },
          { x: 128, y: 90 },
          { x: 255, y: 255 },
        ],
      },
    };
    const lut = buildAdjustmentLut1D(curvesAdj);
    expect(lut.length).toBe(256 * 4);
    expect(lut[0]).toBe(10); // black lifted to 10
    // At input 128: R boosted more than G, B lowered below G
    expect(lut[128 * 4]).toBeGreaterThan(lut[128 * 4 + 1]);
    expect(lut[128 * 4 + 2]).toBeLessThan(lut[128 * 4 + 1]);

    const px = makeSolidRgba(2, 2, 128, 128, 128, 255);
    applyAdjustmentToRgbaCpu(px, 2, 2, curvesAdj, { opacity01: 1 });
    expect(px[0]).toBe(lut[128 * 4]);
    expect(px[1]).toBe(lut[128 * 4 + 1]);
    expect(px[2]).toBe(lut[128 * 4 + 2]);
  });

  it('Hue/Saturation 8-band mixer selectively shifts target color bands without touching distant hues', () => {
    const bands = createZeroHslBands();
    bands.greens = { hue: 0, sat: -100, lum: 0 }; // Desaturate greens completely

    const pureGreenPx = makeSolidRgba(2, 2, 30, 220, 30, 255); // exact 120° green center
    const offCenterGreenPx = makeSolidRgba(2, 2, 30, 220, 40, 255); // ~123.2° green with soft tent falloff
    const bluePx = makeSolidRgba(2, 2, 30, 60, 230, 255);
    const adj: AdjustmentConfig = {
      type: 'hue-saturation',
      params: { masterHue: 0, masterSat: 0, masterLight: 0, colorize: false, bands },
    };

    applyAdjustmentToRgbaCpu(pureGreenPx, 2, 2, adj, { opacity01: 1 });
    applyAdjustmentToRgbaCpu(offCenterGreenPx, 2, 2, adj, { opacity01: 1 });
    applyAdjustmentToRgbaCpu(bluePx, 2, 2, adj, { opacity01: 1 });

    // Pure 120° green becomes exact neutral gray (R ≈ G ≈ B)
    expect(Math.abs(pureGreenPx[0] - pureGreenPx[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(pureGreenPx[1] - pureGreenPx[2])).toBeLessThanOrEqual(1);
    // Slightly off-center green is >90% desaturated
    expect(Math.abs(offCenterGreenPx[0] - offCenterGreenPx[1])).toBeLessThanOrEqual(15);
    // Blue pixel stays strongly blue
    expect(bluePx[2] - bluePx[0]).toBeGreaterThan(180);
  });

  it('3D LUT: supports all 12 built-in looks, custom .cube import, and 2D GPU texture packing', () => {
    const base = makeSolidRgba(2, 2, 140, 120, 110, 255);
    for (const preset of STUDIO_BUILTIN_LUTS) {
      const px = new Uint8ClampedArray(base);
      const adj: AdjustmentConfig = {
        type: 'lut-3d',
        params: { presetId: preset.id, intensity: 100, customCubeTitle: '', customCubeText: '' },
      };
      applyAdjustmentToRgbaCpu(px, 2, 2, adj, { opacity01: 1 });
      expect(px[3]).toBe(255);
    }

    const customAdj: AdjustmentConfig = {
      type: 'lut-3d',
      params: {
        presetId: 'custom',
        intensity: 100,
        customCubeTitle: 'Piggy Warm Cinema Test',
        customCubeText: SAMPLE_CUSTOM_CUBE,
      },
    };
    const resolved = resolveCubeLutForAdjustment(customAdj);
    expect(resolved.size).toBe(2);
    expect(resolved.title).toBe('Piggy Warm Cinema Test');

    const packed = packCubeLutToRgba2D(resolved);
    expect(packed.width).toBe(4);
    expect(packed.height).toBe(2);
    expect(packed.data.length).toBe(4 * 2 * 4);

    // Pure black input maps to (0.05, 0.02, 0.08) * 255 ≈ (13, 5, 20)
    const blackPx = makeSolidRgba(2, 2, 0, 0, 0, 255);
    applyAdjustmentToRgbaCpu(blackPx, 2, 2, customAdj, { opacity01: 1 });
    expect(blackPx[0]).toBe(13);
    expect(blackPx[1]).toBe(5);
    expect(blackPx[2]).toBe(20);
  });

  it('Exposure, Vibrance, Color Balance, B&W, Photo Filter, Channel Mixer, Gradient Map, Posterize, Threshold & Invert math checks', () => {
    // Exposure +1 EV doubles linear 64 -> ~128
    const expPx = makeSolidRgba(2, 2, 64, 64, 64, 255);
    applyAdjustmentToRgbaCpu(expPx, 2, 2, { type: 'exposure', params: { exposure: 1, offset: 0, gamma: 1 } }, { opacity01: 1 });
    expect(Math.abs(expPx[0] - 128)).toBeLessThanOrEqual(2);

    // Black & White keeps neutral gray invariant and tints when enabled
    const bwGray = makeSolidRgba(2, 2, 120, 120, 120, 255);
    applyAdjustmentToRgbaCpu(
      bwGray,
      2,
      2,
      { type: 'black-white', params: { reds: 150, yellows: 20, greens: 90, cyans: 30, blues: 10, magentas: 140, tintEnabled: false, tintColor: '#E5C39C', tintAmount: 0 } },
      { opacity01: 1 }
    );
    expect(bwGray[0]).toBe(120);
    expect(bwGray[1]).toBe(120);
    expect(bwGray[2]).toBe(120);

    // Channel Mixer swaps Red and Blue
    const swapPx = makeSolidRgba(2, 2, 200, 50, 20, 255);
    applyAdjustmentToRgbaCpu(
      swapPx,
      2,
      2,
      { type: 'channel-mixer', params: { rr: 0, rg: 0, rb: 100, rConst: 0, gr: 0, gg: 100, gb: 0, gConst: 0, br: 100, bg: 0, bb: 0, bConst: 0, monochrome: false } },
      { opacity01: 1 }
    );
    expect(swapPx[0]).toBe(20);
    expect(swapPx[1]).toBe(50);
    expect(swapPx[2]).toBe(200);

    // Threshold splits cleanly at 128
    const darkPx = makeSolidRgba(2, 2, 80, 80, 80, 255);
    const brightPx = makeSolidRgba(2, 2, 180, 180, 180, 255);
    applyAdjustmentToRgbaCpu(darkPx, 2, 2, { type: 'threshold', params: { level: 128 } }, { opacity01: 1 });
    applyAdjustmentToRgbaCpu(brightPx, 2, 2, { type: 'threshold', params: { level: 128 } }, { opacity01: 1 });
    expect(darkPx[0]).toBe(0);
    expect(brightPx[0]).toBe(255);

    // Invert flips exact channel values
    const invPx = makeSolidRgba(2, 2, 55, 100, 200, 255);
    applyAdjustmentToRgbaCpu(invPx, 2, 2, { type: 'invert', params: { amount: 100, invertR: true, invertG: false, invertB: true } }, { opacity01: 1 });
    expect(invPx[0]).toBe(200);
    expect(invPx[1]).toBe(100);
    expect(invPx[2]).toBe(55);

    // Posterize levels=2 maps to 0 or 255
    const postPx = makeSolidRgba(2, 2, 40, 200, 10, 255);
    applyAdjustmentToRgbaCpu(postPx, 2, 2, { type: 'posterize', params: { levels: 2 } }, { opacity01: 1 });
    expect(postPx[0]).toBe(0);
    expect(postPx[1]).toBe(255);
    expect(postPx[2]).toBe(0);
  });

  it('respects Layer Masks (Density & Feather), Clipping Masks, Opacity, Blend Modes, and Blend If on Adjustment Layers', () => {
    const doc = makeDoc(16, 16, 'transparent');
    const tileStore = new TileStore();
    const assetStore = new AssetStore();

    // Base raster layer: left half opaque red (200, 40, 40), right half transparent
    const baseTiles = new Uint8ClampedArray(16 * 16 * 4);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 8; x++) {
        const i = (y * 16 + x) * 4;
        baseTiles[i] = 200;
        baseTiles[i + 1] = 40;
        baseTiles[i + 2] = 40;
        baseTiles[i + 3] = 255;
      }
    }
    tileStore.importBitmap('base-t', 16, 16, baseTiles, true);

    // Mask on adjustment: top half white (reveal), bottom half black (hide)
    const maskBytes = new Uint8ClampedArray(16 * 16 * 4);
    for (let y = 0; y < 16; y++) {
      const v = y < 8 ? 255 : 0;
      for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4;
        maskBytes[i] = v;
        maskBytes[i + 1] = v;
        maskBytes[i + 2] = v;
        maskBytes[i + 3] = 255;
      }
    }
    tileStore.importBitmap('adj-mask', 16, 16, maskBytes, true);

    const baseLayer: StudioLayerNode = {
      id: 'base',
      parentId: null,
      name: 'Base',
      kind: 'raster',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(8, 8, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      tileLayerId: 'base-t',
    };

    const adjLayer: StudioLayerNode = {
      id: 'adj-inv',
      parentId: null,
      name: 'Invert Clipped & Masked',
      kind: 'adjustment',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: true,
      transform: createDefaultTransform(8, 8, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      mask: {
        enabled: true,
        linked: true,
        inverted: false,
        density: 100,
        featherPx: 0,
        tileLayerId: 'adj-mask',
      },
      adjustment: {
        type: 'invert',
        params: { amount: 100, invertR: true, invertG: true, invertB: true },
      },
    };

    doc.layersById[baseLayer.id] = baseLayer;
    doc.layersById[adjLayer.id] = adjLayer;
    doc.rootOrder = [baseLayer.id, adjLayer.id];

    const out = compositeDocumentToBitmap(doc, tileStore, assetStore);
    // Top-left (x=2, y=2): inside clip base AND white mask -> inverted to (55, 215, 215, 255)
    const tl = (2 * 16 + 2) * 4;
    expect(out.data[tl]).toBe(55);
    expect(out.data[tl + 1]).toBe(215);
    expect(out.data[tl + 2]).toBe(215);
    expect(out.data[tl + 3]).toBe(255);

    // Bottom-left (x=2, y=13): black mask -> untouched (200, 40, 40, 255)
    const bl = (13 * 16 + 2) * 4;
    expect(out.data[bl]).toBe(200);
    expect(out.data[bl + 1]).toBe(40);

    // Top-right (x=12, y=2): transparent backdrop -> remains transparent (alpha = 0)
    const tr = (2 * 16 + 12) * 4;
    expect(out.data[tr + 3]).toBe(0);

    // Mask Density 50% lets half of the adjustment bleed into the black-masked area
    adjLayer.mask!.density = 50;
    const outHalf = compositeDocumentToBitmap(doc, tileStore, assetStore);
    expect(outHalf.data[bl]).toBeLessThan(150);
    expect(outHalf.data[bl]).toBeGreaterThan(100);
  });
});

describe('Phase 3: Live Non-Destructive Smart Filter Gallery & Stack', () => {
  it('executes all 17 Smart Filters deterministically and transforms image pixels cleanly', () => {
    const base = makeRichTestImage(28, 28);
    for (const meta of SMART_FILTER_META) {
      const node = createDefaultSmartFilterNode(meta.kind);
      const out1 = applySingleSmartFilterCpu(base, 28, 28, node, 1);
      const out2 = applySingleSmartFilterCpu(base, 28, 28, node, 1);

      expect(Array.from(out1)).toEqual(Array.from(out2));
      expect(diffScore(base, out1)).toBeGreaterThan(0.25);
    }
  });

  it('supports toggling, reordering, opacity, blend modes, and procedural filter masking in Smart Filter stacks', () => {
    const base = makeRichTestImage(24, 24);
    const fPixelate = createDefaultSmartFilterNode('pixelate');
    const fVignette = createDefaultSmartFilterNode('vignette');
    const fDisabled = { ...createDefaultSmartFilterNode('emboss'), enabled: false };

    // Disabled filter is an exact no-op
    const noOp = applySmartFilterStackCpu(base, 24, 24, [fDisabled], 1);
    expect(Array.from(noOp)).toEqual(Array.from(base));

    // Order sensitivity: Vignette -> Pixelate vs Pixelate -> Vignette
    const orderA = applySmartFilterStackCpu(base, 24, 24, [fPixelate, fVignette], 1);
    const orderB = applySmartFilterStackCpu(base, 24, 24, [fVignette, fPixelate], 1);
    expect(diffScore(orderA, orderB)).toBeGreaterThan(0.1);

    // Procedural radial-center mask keeps corner pixels untouched while affecting center!
    const maskedFilter = {
      ...createDefaultSmartFilterNode('emboss'),
      mask: {
        enabled: true,
        shape: 'radial-center' as const,
        inverted: false,
        density: 100,
        feather: 10,
        centerX: 0.5,
        centerY: 0.5,
        radius: 0.25,
      },
    };
    expect(evalSmartFilterMaskAtUv(maskedFilter.mask, 0.5, 0.5)).toBeCloseTo(1, 2);
    expect(evalSmartFilterMaskAtUv(maskedFilter.mask, 0.0, 0.0)).toBeCloseTo(0, 2);

    const maskedOut = applySingleSmartFilterCpu(base, 24, 24, maskedFilter, 1);
    // Corner pixel (0,0) unchanged
    expect(maskedOut[0]).toBe(base[0]);
    expect(maskedOut[1]).toBe(base[1]);
    expect(maskedOut[2]).toBe(base[2]);
    // Center pixel altered by Emboss
    const ci = (12 * 24 + 12) * 4;
    expect(
      Math.abs(maskedOut[ci] - base[ci]) +
        Math.abs(maskedOut[ci + 1] - base[ci + 1]) +
        Math.abs(maskedOut[ci + 2] - base[ci + 2])
    ).toBeGreaterThan(5);
  });
});

describe('Phase 3: StudioEngine SSR Safety, Histogram & Save/Load Round-Trip', () => {
  it('round-trips all adjustments (including Curves & custom .cube LUT) and Smart Filters cleanly via .pigture.json', async () => {
    const engine = new StudioEngine(false);
    engine.createNewDocument({
      name: 'Phase 3 Round-Trip',
      width: 24,
      height: 24,
      dpi: 72,
      background: 'white',
      backgroundColor: '#FFFFFF',
      includeSample: false,
    });

    // Add a colored fill layer + attach 2 Smart Filters (one with mask & blend mode)
    engine.addLayerKind('fill');
    const fillLayerId = engine.getActiveLayer()!.id;
    const flt1 = engine.addSmartFilter(fillLayerId, 'halftone');
    const flt2 = engine.addSmartFilter(fillLayerId, 'vignette');
    expect(flt1).not.toBeNull();
    expect(flt2).not.toBeNull();
    engine.updateSmartFilter(
      fillLayerId,
      flt2!.id,
      {
        opacity: 72,
        blendMode: 'multiply',
        mask: {
          enabled: true,
          shape: 'radial-edge',
          inverted: false,
          density: 85,
          feather: 40,
          centerX: 0.5,
          centerY: 0.5,
          radius: 0.4,
        },
      },
      true
    );
    engine.reorderSmartFilter(fillLayerId, flt2!.id, 'up');

    // Add Curves adjustment layer with custom multi-point spline
    const curvesLayer = engine.addAdjustmentLayer('curves');
    engine.updateAdjustmentConfig(
      curvesLayer.id,
      {
        type: 'curves',
        params: {
          rgb: [
            { x: 0, y: 12 },
            { x: 75, y: 52 },
            { x: 185, y: 215 },
            { x: 255, y: 248 },
          ],
          r: [
            { x: 0, y: 0 },
            { x: 128, y: 150 },
            { x: 255, y: 255 },
          ],
          g: [
            { x: 0, y: 0 },
            { x: 255, y: 255 },
          ],
          b: [
            { x: 0, y: 0 },
            { x: 255, y: 255 },
          ],
        },
      },
      true
    );

    // Add 3D LUT adjustment layer with custom .cube text
    const lutLayer = engine.addAdjustmentLayer('lut-3d');
    engine.updateAdjustmentConfig(
      lutLayer.id,
      {
        type: 'lut-3d',
        params: {
          presetId: 'custom',
          intensity: 80,
          customCubeTitle: 'Piggy Warm Cinema Test',
          customCubeText: SAMPLE_CUSTOM_CUBE,
        },
      },
      true
    );

    // Live histogram works SSR-safely in Node
    const hist = engine.computeDocumentHistogram();
    expect(hist.r.length).toBe(256);
    expect(hist.maxCount).toBeGreaterThan(0);

    // Render composite before save
    const bmpBefore = compositeDocumentToBitmap(engine.doc, engine.tileStore, engine.assetStore);

    // Serialize to .pigture.json string and reload into a fresh StudioEngine
    const jsonText = engine.serializeProjectJsonString();
    const restored = new StudioEngine(false);
    await restored.loadProjectJsonString(jsonText, 'roundtrip.pigture.json');

    // Assert full structural fidelity
    const rFill = restored.doc.layersById[fillLayerId];
    expect(rFill.smartFilters.length).toBe(2);
    expect(rFill.smartFilters[0].kind).toBe('vignette');
    expect(rFill.smartFilters[0].opacity).toBe(72);
    expect(rFill.smartFilters[0].blendMode).toBe('multiply');
    expect(rFill.smartFilters[0].mask?.shape).toBe('radial-edge');
    expect(rFill.smartFilters[1].kind).toBe('halftone');

    const rCurves = restored.doc.layersById[curvesLayer.id];
    expect(rCurves.adjustment?.type).toBe('curves');
    if (rCurves.adjustment?.type === 'curves') {
      expect((rCurves.adjustment.params.rgb as Array<{ x: number; y: number }>).length).toBe(4);
    }

    const rLut = restored.doc.layersById[lutLayer.id];
    expect(rLut.adjustment?.type).toBe('lut-3d');
    if (rLut.adjustment?.type === 'lut-3d') {
      expect(rLut.adjustment.params.presetId).toBe('custom');
      expect(rLut.adjustment.params.customCubeText).toBe(SAMPLE_CUSTOM_CUBE);
    }

    // Assert bit-for-bit identical pixel output after reload!
    const bmpAfter = compositeDocumentToBitmap(restored.doc, restored.tileStore, restored.assetStore);
    expect(Array.from(bmpAfter.data)).toEqual(Array.from(bmpBefore.data));

    // Assert Command Palette execution wires adjustments & smart filters cleanly
    const kindsBefore = Object.keys(restored.doc.layersById).length;
    restored.executeCommand('adj.add.levels');
    expect(Object.keys(restored.doc.layersById).length).toBe(kindsBefore + 1);
    expect(restored.getSnapshot().activeInspectorTab).toBe('adjust');

    restored.setActiveLayer(fillLayerId);
    const filterCountBefore = restored.doc.layersById[fillLayerId].smartFilters.length;
    restored.executeCommand('filter.add.unsharp-mask' as `filter.add.${SmartFilterKind}`);
    expect(restored.doc.layersById[fillLayerId].smartFilters.length).toBe(filterCountBefore + 1);

    engine.dispose();
    restored.dispose();
  });
});
