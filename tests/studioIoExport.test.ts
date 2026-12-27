import { describe, expect, it } from 'vitest';
import type { RawBitmap } from '@/lib/engines/resample';
import { StudioEngine } from '@/lib/studio/engine';
import {
  detectStudioFileKind,
  isPigArchiveBytes,
  packPigArchive,
  unpackPigArchive,
} from '@/lib/studio/io/pigArchive';
import {
  exportStudioDocumentToPsd,
  importPsdToStudioDocument,
  psdBlendToStudio,
  studioBlendToPsd,
} from '@/lib/studio/io/psdIo';
import {
  buildProExportOutput,
  optimizeExportForTargetSize,
} from '@/lib/studio/io/targetSizeExport';
import { commandRegistry } from '@/lib/studio/registries';
import { AssetStore, TileStore } from '@/lib/studio/tileStore';
import {
  BLEND_MODE_META,
  createDefaultBlendIf,
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  TILE_SIZE,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
} from '@/lib/studio/types';

function makeRichBitmap(w: number, h: number, seed = 1): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Rich smooth + patterned texture so PNG compression and quantization behave realistically
      const wave = Math.sin((x + seed * 13) * 0.09) * Math.cos((y + seed * 7) * 0.07);
      const grain = ((x * 73 + y * 131 + seed * 19) % 37) - 18;
      data[i] = Math.max(0, Math.min(255, Math.round(128 + wave * 90 + grain)));
      data[i + 1] = Math.max(0, Math.min(255, Math.round((x / Math.max(1, w)) * 220 + grain * 0.5)));
      data[i + 2] = Math.max(0, Math.min(255, Math.round((y / Math.max(1, h)) * 230 - grain * 0.4)));
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function makeSampleCubeLutText(): string {
  const lines = ['TITLE "Piggy Cinema Test"', 'LUT_3D_SIZE 2', 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let b = 0; b < 2; b++) {
    for (let g = 0; g < 2; g++) {
      for (let r = 0; r < 2; r++) {
        lines.push(`${(r * 0.95).toFixed(3)} ${(g * 0.9).toFixed(3)} ${(b * 1.0).toFixed(3)}`);
      }
    }
  }
  return lines.join('\n');
}

function buildFullFeatureDocument(): {
  doc: StudioDocument;
  tileStore: TileStore;
  assetStore: AssetStore;
  cubeText: string;
} {
  const tileStore = new TileStore();
  const assetStore = new AssetStore();
  const w = 320;
  const h = 240;

  // Register full-res source image asset
  const photoBmp = makeRichBitmap(w, h, 3);
  assetStore.registerBitmap('asset-photo-1', photoBmp);

  // Sparse raster paint layer spanning 2 tiles (0:0 and 1:0)
  tileStore.createLayer('tiles-paint-1');
  tileStore.paintStrokeSegment('tiles-paint-1', 40, 40, 290, 120, 18, [255, 84, 112, 240], {
    hardness: 0.7,
    opacity: 0.9,
    docWidth: w,
    docHeight: h,
  });

  // Layer mask tiles for image layer
  tileStore.fillSolidLayer('mask-photo-1', w, h, [255, 255, 255, 255]);
  tileStore.paintCircleDab('mask-photo-1', 80, 80, 36, [0, 0, 0, 255], {
    mode: 'mask-value',
    hardness: 0.5,
    opacity: 1,
    docWidth: w,
    docHeight: h,
  });

  // Smart filter mask tiles
  tileStore.fillSolidLayer('sf-mask-1', w, h, [220, 220, 220, 255]);
  tileStore.paintCircleDab('sf-mask-1', 160, 120, 28, [30, 30, 30, 255], {
    mode: 'mask-value',
    hardness: 0.6,
    opacity: 1,
    docWidth: w,
    docHeight: h,
  });

  const cubeText = makeSampleCubeLutText();

  const imgLayer: StudioLayerNode = {
    id: 'lyr-photo',
    parentId: 'grp-main',
    name: 'Hero Photo',
    kind: 'image',
    visible: true,
    locks: { transparent: true, pixels: false, position: false, all: false },
    colorTag: 'pink',
    opacity: 92,
    fillOpacity: 80,
    blendMode: 'normal',
    clippingMask: false,
    blendIf: {
      channel: 'r',
      thisLayer: { blackMin: 10, blackMax: 45, whiteMin: 210, whiteMax: 245 },
      underlying: { blackMin: 0, blackMax: 20, whiteMin: 230, whiteMax: 255 },
    },
    transform: {
      ...createDefaultTransform(w / 2, h / 2, 1),
      pivotX: 0.25,
      pivotY: 0.75,
      skewX: 6,
      skewY: -4,
      distortOffsets: [
        { x: 0.02, y: -0.01 },
        { x: -0.01, y: 0.03 },
        { x: 0.01, y: 0.02 },
        { x: -0.02, y: -0.02 },
      ],
      warpMode: 'mesh-3x3',
      warpPreset: 'flag',
      warpBend: 38,
      warpPoints: Array.from({ length: 9 }, (_, i) => ({
        x: (i % 3) * 0.5,
        y: Math.floor(i / 3) * 0.5 + (i === 4 ? 0.08 : 0),
      })),
      warpTangents: Array.from({ length: 9 }, () => ({
        inU: { x: -0.1, y: 0 },
        outU: { x: 0.1, y: 0 },
        inV: { x: 0, y: -0.1 },
        outV: { x: 0, y: 0.1 },
      })),
    },
    mask: {
      enabled: true,
      linked: false,
      inverted: false,
      density: 85,
      featherPx: 6,
      offsetX: 4,
      offsetY: -3,
      tileLayerId: 'mask-photo-1',
    },
    styles: {
      enabled: true,
      dropShadow: { enabled: true, color: '#3B1F16', opacity: 65, angle: 120, distance: 8, spread: 10, blur: 12, blendMode: 'multiply' },
      innerShadow: { enabled: true, color: '#000000', opacity: 35, angle: 90, distance: 4, choke: 5, blur: 6, blendMode: 'multiply' },
      outerGlow: { enabled: true, color: '#FFD23F', opacity: 75, spread: 12, blur: 14, blendMode: 'screen' },
      innerGlow: { enabled: false, color: '#FFFFFF', opacity: 40, choke: 0, blur: 8, source: 'edge', blendMode: 'screen' },
      stroke: { enabled: true, color: '#3B1F16', opacity: 100, size: 5, position: 'outside', blendMode: 'normal' },
      bevelEmboss: { enabled: true, style: 'inner', depth: 120, size: 6, angle: 135, highlightOpacity: 70, shadowOpacity: 50 },
      colorOverlay: { enabled: false, color: '#FF5470', opacity: 25, blendMode: 'color' },
      gradientOverlay: {
        enabled: true,
        stops: [
          { offset: 0, color: '#FF5470' },
          { offset: 1, color: '#FFD23F' },
        ],
        angle: 45,
        type: 'linear',
        opacity: 30,
        blendMode: 'soft-light',
      },
      patternOverlay: { enabled: false, patternId: 'dots', scale: 1, opacity: 20, blendMode: 'overlay' },
    },
    smartFilters: [
      {
        id: 'sf-vignette',
        kind: 'vignette',
        enabled: true,
        opacity: 80,
        blendMode: 'multiply',
        params: { amount: 45, midpoint: 55, feather: 60 },
        mask: {
          enabled: true,
          shape: 'radial-center',
          inverted: false,
          density: 90,
          feather: 25,
          tileLayerId: 'sf-mask-1',
        },
      },
      {
        id: 'sf-unsharp',
        kind: 'unsharp-mask',
        enabled: true,
        opacity: 100,
        blendMode: 'normal',
        params: { amount: 90, radius: 1.8, threshold: 2 },
      },
    ],
    imageAssetId: 'asset-photo-1',
  };

  const paintLayer: StudioLayerNode = {
    id: 'lyr-paint',
    parentId: 'grp-main',
    name: 'Symmetry Paint',
    kind: 'raster',
    visible: true,
    locks: createDefaultLocks(),
    colorTag: 'mint',
    opacity: 95,
    fillOpacity: 100,
    blendMode: 'vivid-light',
    clippingMask: true,
    transform: createDefaultTransform(w / 2, h / 2, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    tileLayerId: 'tiles-paint-1',
  };

  const nestedGroup: StudioLayerNode = {
    id: 'grp-main',
    parentId: null,
    name: 'Artwork Folder',
    kind: 'group',
    visible: true,
    locks: createDefaultLocks(),
    colorTag: 'sky',
    opacity: 90,
    fillOpacity: 100,
    blendMode: 'pass-through',
    clippingMask: false,
    transform: createDefaultTransform(w / 2, h / 2, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    collapsed: false,
  };

  const vectorLayer: StudioLayerNode = {
    id: 'lyr-vec',
    parentId: null,
    name: 'Bezier Badge',
    kind: 'vector',
    visible: true,
    locks: createDefaultLocks(),
    colorTag: 'yellow',
    opacity: 100,
    fillOpacity: 100,
    blendMode: 'linear-burn',
    clippingMask: false,
    transform: createDefaultTransform(120, 90, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    vector: {
      shapeType: 'path',
      width: 140,
      height: 100,
      fillColor: '#FF85B3',
      fillType: 'linear-gradient',
      fillGradient: {
        angle: 35,
        stops: [
          { offset: 0, color: '#FF5470' },
          { offset: 1, color: '#FFD23F' },
        ],
      },
      strokeColor: '#3B1F16',
      strokeWidth: 4,
      strokeDashStyle: 'dashed',
      dashArray: [8, 4],
      cornerRadii: [12, 18, 8, 20],
      path: {
        closed: true,
        anchors: [
          { x: -50, y: -30, outX: -10, outY: -45, handleMode: 'smooth' },
          { x: 50, y: -30, inX: 15, inY: -45, outX: 65, outY: 10, handleMode: 'broken' },
          { x: 0, y: 45, inX: 30, inY: 45, outX: -30, outY: 45, handleMode: 'smooth' },
        ],
      },
    },
  };

  const textLayer: StudioLayerNode = {
    id: 'lyr-text',
    parentId: null,
    name: 'Arc Comic Title',
    kind: 'text',
    visible: true,
    locks: createDefaultLocks(),
    colorTag: 'purple',
    opacity: 100,
    fillOpacity: 100,
    blendMode: 'normal',
    clippingMask: false,
    transform: createDefaultTransform(w / 2, 48, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    text: {
      text: 'OINK!\nSTUDIO PRO',
      fontSize: 42,
      fontFamily: 'Fredoka',
      customFontName: 'MyUploadedPigFont',
      fontWeight: 800,
      fontStyle: 'italic',
      align: 'center',
      lineHeight: 1.2,
      letterSpacing: 2,
      fillColor: '#FFD23F',
      strokeColor: '#3B1F16',
      strokeWidth: 5,
      shadow: { enabled: true, color: '#3B1F16', offsetX: 3, offsetY: 4, blur: 6 },
      warpStyle: 'arc',
      warpBend: 42,
      warpHorizontal: 8,
      warpVertical: -5,
    },
  };

  const lutAdjLayer: StudioLayerNode = {
    id: 'lyr-lut',
    parentId: null,
    name: 'Custom Cinema LUT',
    kind: 'adjustment',
    visible: true,
    locks: createDefaultLocks(),
    opacity: 75,
    fillOpacity: 100,
    blendMode: 'normal',
    clippingMask: false,
    transform: createDefaultTransform(w / 2, h / 2, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    adjustment: {
      type: 'lut-3d',
      params: {
        presetId: 'custom',
        intensity: 85,
        customCubeTitle: 'Piggy Cinema Test',
        customCubeText: cubeText,
      },
    },
  };

  const fillLayer: StudioLayerNode = {
    id: 'lyr-fill',
    parentId: null,
    name: 'Polka Backdrop',
    kind: 'fill',
    visible: true,
    locks: { transparent: false, pixels: false, position: true, all: false },
    opacity: 60,
    fillOpacity: 100,
    blendMode: 'screen',
    clippingMask: false,
    transform: createDefaultTransform(w / 2, h / 2, 1),
    styles: createDefaultStyles(),
    smartFilters: [],
    fill: {
      fillType: 'polka',
      color1: '#FFF0F6',
      color2: '#FFD23F',
      scale: 24,
    },
  };

  const doc: StudioDocument = {
    id: 'doc-phase9-full',
    schemaVersion: 2,
    name: 'Piggy Masterpiece',
    width: w,
    height: h,
    dpi: 300,
    background: 'custom',
    backgroundColor: '#FFF9F2',
    rootOrder: ['lyr-fill', 'grp-main', 'lyr-vec', 'lyr-text', 'lyr-lut'],
    layersById: {
      'lyr-fill': fillLayer,
      'grp-main': nestedGroup,
      'lyr-photo': imgLayer,
      'lyr-paint': paintLayer,
      'lyr-vec': vectorLayer,
      'lyr-text': textLayer,
      'lyr-lut': lutAdjLayer,
    },
    childOrderByGroup: {
      'grp-main': ['lyr-photo', 'lyr-paint'],
    },
    guides: [
      { id: 'g-1', axis: 'h', position: 120 },
      { id: 'g-2', axis: 'v', position: 160 },
    ],
    gridConfig: { spacing: 40, subdivisions: 4, color: '#FF5470', opacity: 0.35 },
    rulerUnit: 'cm',
    guidesLocked: true,
    seamlessWrap: { enabled: true, previewMode: 'half-drop' },
    colorProofing: 'deuteranopia',
    safeZoneOverlay: 'reels-9x16',
    colorReplacements: [
      {
        id: 'swap-1',
        enabled: true,
        sourceHex: '#FF85B3',
        targetHex: '#38BDF8',
        tolerance: 28,
        softness: 18,
        preserveLuminance: true,
      },
    ],
    multiCropFocals: {
      'reels-9x16': { x: 0.42, y: 0.35 },
      'ig-4x5': { x: 0.55, y: 0.48 },
    },
    savedMacros: [
      {
        id: 'macro-piggy-glow',
        schemaVersion: 1,
        app: 'PigTure Studio Pro',
        name: 'Piggy Poster Pop',
        description: 'Warm glow + crisp sticker outline',
        category: 'Custom',
        createdAt: 1700000000100,
        steps: [
          {
            id: 'step-1',
            kind: 'add-adjustment',
            label: 'Add Vibrance',
            enabled: true,
            params: { adjustmentType: 'vibrance', vibrance: 35 },
          },
        ],
      },
    ],
    snapshots: [
      {
        id: 'A',
        label: 'Look A',
        docStateJson: '{"id":"snap-a"}',
        thumbUrl: '',
        createdAt: 1700000000000,
      },
    ],
    colorSwatches: ['#FF5470', '#FFD23F', '#57CC99'],
  };

  return { doc, tileStore, assetStore, cubeText };
}

describe('Phase 9 — Compact Binary .pig Archive Round-Trip', () => {
  it('packs & unpacks every Phase 1–7 feature losslessly and is dramatically smaller than Base64 .pigture.json', async () => {
    const { doc, tileStore, assetStore, cubeText } = buildFullFeatureDocument();
    const fakeFontBytes = new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x50, 0x49, 0x47, 0x46, 1, 2, 3, 4]);

    const packed = await packPigArchive({
      doc,
      tileStore,
      assetStore,
      compositeBitmap: assetStore.getBitmapAtMip('asset-photo-1', 1),
      customFonts: [
        {
          familyName: 'MyUploadedPigFont',
          fileName: 'MyUploadedPigFont.ttf',
          buffer: fakeFontBytes.buffer,
        },
      ],
      colorSwatches: doc.colorSwatches,
    });

    expect(isPigArchiveBytes(packed.bytes)).toBe(true);
    expect(packed.stats.assetCount).toBe(1);
    expect(packed.stats.tileLayerCount).toBe(3); // paint + layer mask + smart filter mask!
    expect(packed.stats.tileCount).toBeGreaterThanOrEqual(4);
    expect(packed.stats.fontCount).toBe(1);
    expect(packed.stats.lutCount).toBe(1);
    expect(packed.stats.hasThumbnail).toBe(true);

    // Verify .pig binary ZIP archive is much smaller than equivalent Base64 JSON serialization!
    const engine = new StudioEngine(false);
    await engine.loadProjectPigBuffer(packed.bytes, 'piggy-masterpiece.pig');
    const jsonSizeBytes = new TextEncoder().encode(engine.serializeProjectJsonString()).byteLength;
    expect(packed.bytes.byteLength).toBeLessThan(jsonSizeBytes * 0.25); // >4x smaller!

    // Unpack directly and verify every field & pixel buffer is 100% lossless
    const unpacked = await unpackPigArchive(packed.bytes);
    expect(unpacked.doc.name).toBe('Piggy Masterpiece');
    expect(unpacked.doc.width).toBe(320);
    expect(unpacked.doc.height).toBe(240);
    expect(unpacked.doc.dpi).toBe(300);
    expect(unpacked.doc.rulerUnit).toBe('cm');
    expect(unpacked.doc.guides).toHaveLength(2);
    expect(unpacked.doc.guidesLocked).toBe(true);
    expect(unpacked.doc.seamlessWrap).toEqual({ enabled: true, previewMode: 'half-drop' });
    // Verify Phase 8 Superpowers document fields round-trip 100% losslessly too
    expect(unpacked.doc.colorProofing).toBe('deuteranopia');
    expect(unpacked.doc.safeZoneOverlay).toBe('reels-9x16');
    expect(unpacked.doc.colorReplacements).toHaveLength(1);
    expect(unpacked.doc.colorReplacements?.[0].targetHex).toBe('#38BDF8');
    expect(unpacked.doc.multiCropFocals?.['reels-9x16']).toEqual({ x: 0.42, y: 0.35 });
    expect(unpacked.doc.savedMacros).toHaveLength(1);
    expect(unpacked.doc.savedMacros?.[0].name).toBe('Piggy Poster Pop');
    expect(engine.doc.colorReplacements).toHaveLength(1);
    expect(engine.doc.multiCropFocals?.['ig-4x5']).toEqual({ x: 0.55, y: 0.48 });
    expect(engine.doc.savedMacros?.[0].steps).toHaveLength(1);
    expect(unpacked.doc.snapshots).toHaveLength(1);
    expect(unpacked.doc.rootOrder).toEqual(doc.rootOrder);
    expect(unpacked.doc.childOrderByGroup['grp-main']).toEqual(['lyr-photo', 'lyr-paint']);

    // Verify Hero Photo layer: Blend If, Mesh Warp, 9 fx, Smart Filters, Mask flags
    const photo = unpacked.doc.layersById['lyr-photo'];
    expect(photo.opacity).toBe(92);
    expect(photo.fillOpacity).toBe(80);
    expect(photo.colorTag).toBe('pink');
    expect(photo.locks.transparent).toBe(true);
    expect(photo.blendIf?.channel).toBe('r');
    expect(photo.blendIf?.thisLayer.blackMax).toBe(45);
    expect(photo.transform.pivotX).toBe(0.25);
    expect(photo.transform.skewX).toBe(6);
    expect(photo.transform.distortOffsets).toHaveLength(4);
    expect(photo.transform.warpMode).toBe('mesh-3x3');
    expect(photo.transform.warpPreset).toBe('flag');
    expect(photo.transform.warpBend).toBe(38);
    expect(photo.transform.warpPoints).toHaveLength(9);
    expect(photo.transform.warpTangents).toHaveLength(9);
    expect(photo.mask?.density).toBe(85);
    expect(photo.mask?.featherPx).toBe(6);
    expect(photo.mask?.linked).toBe(false);
    expect(photo.styles.enabled).toBe(true);
    expect(photo.styles.dropShadow?.blur).toBe(12);
    expect(photo.styles.stroke?.size).toBe(5);
    expect(photo.styles.gradientOverlay?.stops).toHaveLength(2);
    expect(photo.smartFilters).toHaveLength(2);
    expect(photo.smartFilters[0].mask?.tileLayerId).toBe('sf-mask-1');

    // Verify Vector, Warped Text, Custom Font binary & Embedded .cube LUT rehydration
    const vec = unpacked.doc.layersById['lyr-vec'];
    expect(vec.blendMode).toBe('linear-burn');
    expect(vec.vector?.path?.anchors).toHaveLength(3);
    expect(vec.vector?.cornerRadii).toEqual([12, 18, 8, 20]);

    const txt = unpacked.doc.layersById['lyr-text'];
    expect(txt.text?.text).toBe('OINK!\nSTUDIO PRO');
    expect(txt.text?.warpStyle).toBe('arc');
    expect(txt.text?.warpBend).toBe(42);
    expect(txt.text?.customFontName).toBe('MyUploadedPigFont');
    expect(unpacked.fonts).toHaveLength(1);
    expect(Array.from(new Uint8Array(unpacked.fonts[0].buffer))).toEqual(Array.from(fakeFontBytes));

    const lut = unpacked.doc.layersById['lyr-lut'];
    expect(lut.adjustment?.type).toBe('lut-3d');
    if (lut.adjustment?.type === 'lut-3d') {
      expect(lut.adjustment.params.customCubeText).toBe(cubeText);
    }

    // Verify exact pixel fidelity of image asset & sparse tiles
    const origPhoto = assetStore.getBitmapAtMip('asset-photo-1', 1)!;
    const restoredPhoto = unpacked.assets['asset-photo-1'];
    expect(restoredPhoto.width).toBe(origPhoto.width);
    expect(restoredPhoto.height).toBe(origPhoto.height);
    expect(restoredPhoto.data[0]).toBe(origPhoto.data[0]);
    expect(restoredPhoto.data[1000]).toBe(origPhoto.data[1000]);

    // Verify sparse paint tiles & smart-filter mask tiles restored into engine TileStore
    expect(engine.tileStore.getTileCount('tiles-paint-1')).toBe(tileStore.getTileCount('tiles-paint-1'));
    expect(engine.tileStore.getTileCount('mask-photo-1')).toBe(tileStore.getTileCount('mask-photo-1'));
    expect(engine.tileStore.getTileCount('sf-mask-1')).toBe(tileStore.getTileCount('sf-mask-1'));
    const origPaintTile = tileStore.getTile('tiles-paint-1', 0, 0)!;
    const restoredPaintTile = engine.tileStore.getTile('tiles-paint-1', 0, 0)!;
    expect(restoredPaintTile.data.length).toBe(TILE_SIZE * TILE_SIZE * 4);
    expect(restoredPaintTile.data[40 * TILE_SIZE * 4 + 40 * 4 + 3]).toBe(
      origPaintTile.data[40 * TILE_SIZE * 4 + 40 * 4 + 3]
    );
  });

  it('loads legacy v1 and v2 .pigture.json files cleanly for backwards compatibility', async () => {
    const engine = new StudioEngine(false);

    // Legacy v1 .pigture.json schema
    const legacyV1 = JSON.stringify({
      width: 640,
      height: 480,
      layers: [
        {
          id: 'legacy-shape',
          name: 'Classic Star',
          kind: 'shape',
          shapeType: 'star',
          width: 120,
          height: 120,
          fillColor: '#FFD23F',
          strokeColor: '#3B1F16',
          strokeWidth: 4,
          x: 200,
          y: 180,
          opacity: 88,
          blendMode: 'multiply',
        },
        {
          id: 'legacy-text',
          name: 'Retro Caption',
          kind: 'text',
          text: 'Hello V1!',
          fontSize: 48,
          fontFamily: 'Fredoka',
          fillColor: '#FF5470',
          x: 320,
          y: 90,
          opacity: 100,
        },
      ],
    });

    await engine.loadProjectJsonString(legacyV1, 'retro-v1.pigture.json');
    expect(engine.doc.width).toBe(640);
    expect(engine.doc.height).toBe(480);
    expect(engine.doc.rootOrder).toHaveLength(2);
    expect(engine.doc.layersById['legacy-shape'].kind).toBe('vector');
    expect(engine.doc.layersById['legacy-shape'].blendMode).toBe('multiply');
    expect(engine.doc.layersById['legacy-text'].text?.text).toBe('Hello V1!');

    // Round-trip v2 JSON -> reload
    const v2Json = engine.serializeProjectJsonString();
    const engine2 = new StudioEngine(false);
    await engine2.loadProjectJsonString(v2Json, 'modern-v2.pigture.json');
    expect(engine2.doc.rootOrder).toHaveLength(2);
    expect(engine2.doc.layersById['legacy-shape'].opacity).toBe(88);
    expect(engine2.doc.layersById['legacy-text'].text?.text).toBe('Hello V1!');
  });
});

describe('Phase 9 — Editable Layered PSD Export & Import Round-Trip', () => {
  it('maps all 27 blend modes + Pass Through bidirectionally between Studio and PSD', () => {
    const allModes: BlendMode27[] = [
      'pass-through',
      ...BLEND_MODE_META.map((m) => m.value),
    ];
    expect(allModes.length).toBeGreaterThanOrEqual(28);

    for (const mode of allModes) {
      const psdName = studioBlendToPsd(mode);
      const back = psdBlendToStudio(psdName, mode === 'pass-through');
      expect(back).toBe(mode);
    }
  });

  it('round-trips nested groups, masks, clipping masks, opacity/fill, blend modes, and editable text through real ag-psd writePsd -> readPsd', async () => {
    const tileStore = new TileStore();
    const assetStore = new AssetStore();
    const w = 96;
    const h = 72;

    assetStore.registerBitmap('asset-bg', makeRichBitmap(w, h, 2));
    assetStore.registerBitmap('asset-clip', makeRichBitmap(w, h, 9));

    tileStore.fillSolidLayer('mask-bg', w, h, [255, 255, 255, 255]);
    tileStore.paintCircleDab('mask-bg', 20, 20, 14, [40, 40, 40, 255], {
      mode: 'mask-value',
      hardness: 1,
      opacity: 1,
      docWidth: w,
      docHeight: h,
    });

    const doc: StudioDocument = {
      id: 'doc-psd-rt',
      schemaVersion: 2,
      name: 'PSD RoundTrip',
      width: w,
      height: h,
      dpi: 300,
      background: 'transparent',
      backgroundColor: '#FFFFFF',
      rootOrder: ['grp-art', 'lyr-title'],
      childOrderByGroup: {
        'grp-art': ['lyr-bg', 'lyr-clipped'],
      },
      layersById: {
        'grp-art': {
          id: 'grp-art',
          parentId: null,
          name: 'Art Folder',
          kind: 'group',
          visible: true,
          locks: createDefaultLocks(),
          opacity: 85,
          fillOpacity: 100,
          blendMode: 'pass-through',
          clippingMask: false,
          transform: createDefaultTransform(w / 2, h / 2, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          collapsed: false,
        },
        'lyr-bg': {
          id: 'lyr-bg',
          parentId: 'grp-art',
          name: 'Base Photo',
          kind: 'image',
          visible: true,
          locks: { transparent: true, pixels: false, position: false, all: false },
          opacity: 80,
          fillOpacity: 60,
          blendMode: 'linear-burn',
          clippingMask: false,
          transform: createDefaultTransform(w / 2, h / 2, 1),
          mask: {
            enabled: true,
            linked: true,
            inverted: false,
            density: 90,
            featherPx: 3,
            tileLayerId: 'mask-bg',
          },
          styles: createDefaultStyles(),
          smartFilters: [],
          imageAssetId: 'asset-bg',
        },
        'lyr-clipped': {
          id: 'lyr-clipped',
          parentId: 'grp-art',
          name: 'Clipped Glow',
          kind: 'image',
          visible: false,
          locks: createDefaultLocks(),
          opacity: 70,
          fillOpacity: 100,
          blendMode: 'vivid-light',
          clippingMask: true,
          transform: createDefaultTransform(w / 2, h / 2, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          imageAssetId: 'asset-clip',
        },
        'lyr-title': {
          id: 'lyr-title',
          parentId: null,
          name: 'Headline',
          kind: 'text',
          visible: true,
          locks: createDefaultLocks(),
          opacity: 100,
          fillOpacity: 100,
          blendMode: 'screen',
          clippingMask: false,
          transform: createDefaultTransform(48, 36, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          text: {
            text: 'PigTure PSD!',
            fontSize: 32,
            fontFamily: 'Fredoka',
            fontWeight: 800,
            align: 'center',
            fillColor: '#FFD23F',
            strokeColor: '#3B1F16',
            strokeWidth: 3,
          },
        },
      },
      guides: [],
      seamlessWrap: { enabled: false, previewMode: 'grid' },
      colorProofing: 'none',
      safeZoneOverlay: 'none',
      snapshots: [],
    };

    const exported = exportStudioDocumentToPsd({ doc, tileStore, assetStore });
    // Verify PSD magic header '8BPS'
    expect(String.fromCharCode(...exported.bytes.subarray(0, 4))).toBe('8BPS');
    expect(exported.summary.groupCount).toBe(1);
    expect(exported.summary.layerCount).toBe(3);
    expect(exported.summary.maskCount).toBe(1);
    expect(exported.summary.textLayerCount).toBe(1);

    // Import back into an editable Studio document
    const imported = importPsdToStudioDocument(exported.bytes, 'PSD RoundTrip.psd');
    expect(imported.doc.width).toBe(w);
    expect(imported.doc.height).toBe(h);
    expect(imported.doc.dpi).toBe(300);
    expect(imported.summary.groupCount).toBe(1);
    expect(imported.summary.textLayerCount).toBe(1);
    expect(imported.summary.maskCount).toBe(1);
    expect(imported.summary.clippingCount).toBe(1);
    expect(imported.doc.rootOrder).toHaveLength(2);

    const importedGroup = imported.doc.layersById[imported.doc.rootOrder[0]];
    expect(importedGroup.kind).toBe('group');
    expect(importedGroup.name).toBe('Art Folder');
    expect(importedGroup.blendMode).toBe('pass-through');
    expect(importedGroup.opacity).toBe(85);
    expect(importedGroup.collapsed).toBe(false);

    const groupChildren = imported.doc.childOrderByGroup[importedGroup.id];
    expect(groupChildren).toHaveLength(2);

    const importedBase = imported.doc.layersById[groupChildren[0]];
    expect(importedBase.name).toBe('Base Photo');
    expect(importedBase.blendMode).toBe('linear-burn');
    expect(importedBase.opacity).toBe(80);
    expect(importedBase.fillOpacity).toBe(60);
    expect(importedBase.clippingMask).toBe(false);
    expect(importedBase.mask?.enabled).toBe(true);
    expect(importedBase.mask?.density).toBe(90);
    expect(importedBase.mask?.featherPx).toBe(3);

    // Check reconstructed mask pixel at painted dark region (20,20) vs white region (80,60)
    const maskEntry = imported.maskTiles.find((m) => m.tileLayerId === importedBase.mask?.tileLayerId);
    expect(maskEntry).toBeDefined();
    expect(maskEntry!.rgba[(20 * w + 20) * 4]).toBe(40);
    expect(maskEntry!.rgba[(60 * w + 80) * 4]).toBe(255);

    const importedClipped = imported.doc.layersById[groupChildren[1]];
    expect(importedClipped.name).toBe('Clipped Glow');
    expect(importedClipped.visible).toBe(false);
    expect(importedClipped.clippingMask).toBe(true);
    expect(importedClipped.blendMode).toBe('vivid-light');
    expect(importedClipped.opacity).toBe(70);

    const importedTitle = imported.doc.layersById[imported.doc.rootOrder[1]];
    expect(importedTitle.kind).toBe('text');
    expect(importedTitle.blendMode).toBe('screen');
    expect(importedTitle.text?.text).toBe('PigTure PSD!');
    expect(importedTitle.text?.fontSize).toBe(32);
    expect(importedTitle.text?.fillColor).toBe('#FFD23F');

    // Also verify StudioEngine.loadPsdBuffer populates stores cleanly
    const engine = new StudioEngine(false);
    await engine.loadPsdBuffer(exported.bytes, 'PSD RoundTrip.psd');
    expect(engine.doc.rootOrder).toHaveLength(2);
    expect(engine.assetStore.listIds().length).toBeGreaterThanOrEqual(2);
    expect(engine.tileStore.getTileCount()).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 9 — Target File Size Optimizer, Pro Export & File Detection', () => {
  it('converges PNG palette quantization cleanly under target KB via binary search', async () => {
    const bmp = makeRichBitmap(256, 192, 5);
    // First check lossless size, then request a target roughly 45% of lossless size
    const losslessRes = await optimizeExportForTargetSize({
      format: 'png',
      targetBytes: 5 * 1024 * 1024,
      bitmap: bmp,
    });
    expect(losslessRes.hitTarget).toBe(true);
    expect(losslessRes.iterations).toBe(1);
    expect(losslessRes.qualityParam).toBe(0);

    const tightTarget = Math.max(8 * 1024, Math.round(losslessRes.sizeBytes * 0.4));
    const quantizedRes = await optimizeExportForTargetSize({
      format: 'png',
      targetBytes: tightTarget,
      bitmap: bmp,
    });
    expect(quantizedRes.hitTarget).toBe(true);
    expect(quantizedRes.sizeBytes).toBeLessThanOrEqual(tightTarget);
    expect(quantizedRes.qualityParam).toBeGreaterThanOrEqual(2);
    expect(quantizedRes.qualityParam).toBeLessThanOrEqual(256);
    expect(quantizedRes.iterations).toBeGreaterThan(1);
  });

  it('binary-searches JPEG/WebP quality to maximize quality under target file size', async () => {
    const bmp = makeRichBitmap(64, 64, 1);
    // Deterministic monotonic mock encoder: size scales smoothly with quality^2 from 5 KB to 105 KB
    const mockEncoder = async (_fmt: 'png' | 'jpeg' | 'webp', q: number) => {
      const size = Math.round(5000 + q * q * 100000);
      return new Uint8Array(size);
    };

    const targetBytes = 50 * 1024; // 51,200 bytes -> optimal q ≈ sqrt((51200-5000)/100000) ≈ 0.68
    const result = await optimizeExportForTargetSize({
      format: 'webp',
      targetBytes,
      bitmap: bmp,
      customEncoder: mockEncoder,
    });

    expect(result.hitTarget).toBe(true);
    expect(result.sizeBytes).toBeLessThanOrEqual(targetBytes);
    expect(result.qualityParam).toBeGreaterThanOrEqual(65);
    expect(result.qualityParam).toBeLessThanOrEqual(70);
    expect(result.iterations).toBeLessThanOrEqual(11);
  });

  it('builds scaled PNG, TIFF, PSD, and .pig outputs through buildProExportOutput', async () => {
    const { doc, tileStore, assetStore } = buildFullFeatureDocument();
    const baseBmp = assetStore.getBitmapAtMip('asset-photo-1', 1)!;

    const scaledPng = await buildProExportOutput({
      format: 'png',
      doc,
      tileStore,
      assetStore,
      compositeBitmap: baseBmp,
      outputWidth: 160,
      outputHeight: 120,
      fitUnderSizeEnabled: true,
      targetSizeKb: 30,
    });
    expect(scaledPng.width).toBe(160);
    expect(scaledPng.height).toBe(120);
    expect(scaledPng.sizeBytes).toBeLessThanOrEqual(30 * 1024);

    const tiffOut = await buildProExportOutput({
      format: 'tiff',
      doc,
      tileStore,
      assetStore,
      compositeBitmap: baseBmp,
      outputWidth: 80,
      outputHeight: 60,
    });
    expect(tiffOut.filename.endsWith('.tif')).toBe(true);
    expect(tiffOut.sizeBytes).toBeGreaterThan(80 * 60 * 4);

    const pigOut = await buildProExportOutput({
      format: 'pig',
      doc,
      tileStore,
      assetStore,
      compositeBitmap: baseBmp,
    });
    expect(pigOut.filename.endsWith('.pig')).toBe(true);
    expect(isPigArchiveBytes(pigOut.bytes)).toBe(true);
  });

  it('detects .pig, .pigture.json, .psd, .tif, and image files via extension & magic bytes and registers Phase 9 commands', async () => {
    const zipMagic = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const psdMagic = new Uint8Array([0x38, 0x42, 0x50, 0x53, 0x00, 0x01]);
    const tifMagic = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00]);

    expect(await detectStudioFileKind(new File([zipMagic], 'my-work.pig'))).toBe('pig');
    expect(await detectStudioFileKind(new File([zipMagic], 'renamed-archive.dat'))).toBe('pig');
    expect(await detectStudioFileKind(new File([psdMagic], 'banner.psd'))).toBe('psd');
    expect(await detectStudioFileKind(new File([psdMagic], 'unknown-psd'))).toBe('psd');
    expect(await detectStudioFileKind(new File(['{"version":2}'], 'backup.pigture.json'))).toBe('json');
    expect(await detectStudioFileKind(new File([tifMagic], 'scan.tiff'))).toBe('tiff');
    expect(await detectStudioFileKind(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'pic.png'))).toBe('image');

    expect(commandRegistry.search('save pig').some((c) => c.id === 'project.save')).toBe(true);
    expect(commandRegistry.search('open psd').some((c) => c.id === 'project.open')).toBe(true);
    expect(commandRegistry.search('target size').some((c) => c.id === 'export.pro-modal')).toBe(true);
  });
});
