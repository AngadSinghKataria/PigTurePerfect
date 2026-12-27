import { describe, expect, it } from 'vitest';
import {
  clampZoom,
  docToScreen,
  fitDocumentToViewport,
  MAX_ZOOM,
  MIN_ZOOM,
  screenToDoc,
  selectMipLevel,
  stepZoom,
  zoomAtScreenPoint,
} from '@/lib/studio/camera';
import { compositeDocumentToBitmap } from '@/lib/studio/compositor/canvas2dCompositor';
import { applyJsonPatch, computeJsonPatch, HistoryManager } from '@/lib/studio/history';
import {
  adjustmentRegistry,
  commandRegistry,
  filterRegistry,
  panelRegistry,
  registerPhase1Defaults,
  toolRegistry,
} from '@/lib/studio/registries';
import { AssetStore, DirtyRectTracker, TileStore } from '@/lib/studio/tileStore';
import {
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  TILE_SIZE,
  type StudioDocument,
  type StudioLayerNode,
} from '@/lib/studio/types';

function makeTestDoc(width = 64, height = 64): StudioDocument {
  return {
    id: 'doc-test',
    schemaVersion: 2,
    name: 'Unit Test Doc',
    width,
    height,
    dpi: 72,
    background: 'white',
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

describe('TileStore, DirtyRectTracker & Mipmaps', () => {
  it('allocates sparse 256x256 tiles and keeps localized 4K stroke deltas under 1.5 MB', () => {
    const store = new TileStore();
    const layerId = store.createLayer('paint-4k');
    store.beginStroke(layerId);

    // Paint a localized 40px brush stroke near (1000, 1000) on a 3840x2160 canvas
    const dirty = store.paintStrokeSegment(
      layerId,
      980,
      980,
      1040,
      1010,
      20,
      [255, 84, 112, 255],
      { docWidth: 3840, docHeight: 2160, hardness: 0.8 }
    );
    const diffs = store.endStroke();

    expect(dirty).not.toBeNull();
    // Should only touch 1 to 4 tiles (not all 15x9 = 135 tiles of a 4K canvas!)
    expect(store.getTileCount(layerId)).toBeGreaterThanOrEqual(1);
    expect(store.getTileCount(layerId)).toBeLessThanOrEqual(4);
    expect(diffs.length).toBe(store.getTileCount(layerId));

    const deltaBytes = diffs.reduce(
      (sum, d) => sum + (d.before?.byteLength ?? 0) + (d.after?.byteLength ?? 0),
      0
    );
    expect(deltaBytes).toBeLessThan(1.5 * 1024 * 1024);

    // Undo restores completely empty sparse layer; redo brings painted pixels back
    store.applyTileDiffs(diffs, 'undo');
    expect(store.getTileCount(layerId)).toBe(0);
    store.applyTileDiffs(diffs, 'redo');
    expect(store.getTileCount(layerId)).toBe(diffs.length);

    const sample = store.extractRegion(layerId, 1000, 990, 1, 1);
    expect(sample.data[0]).toBe(255);
    expect(sample.data[3]).toBeGreaterThan(200);
  });

  it('generates and invalidates 1x / 0.5x / 0.25x mipmap proxy levels', () => {
    const store = new TileStore();
    store.createLayer('mip-test');
    const tile = store.getOrCreateTile('mip-test', 0, 0, [200, 100, 50, 255]);

    const m1 = store.getTileMip('mip-test', 0, 0, 1)!;
    const m05 = store.getTileMip('mip-test', 0, 0, 0.5)!;
    const m025 = store.getTileMip('mip-test', 0, 0, 0.25)!;

    expect(m1.size).toBe(TILE_SIZE);
    expect(m05.size).toBe(TILE_SIZE / 2);
    expect(m025.size).toBe(TILE_SIZE / 4);
    expect(m025.data[0]).toBe(200);
    expect(m025.data[1]).toBe(100);
    expect(m025.data[2]).toBe(50);

    // Mutate tile via ensureWritableTile -> version increments -> mip invalidates & recomputes
    const prevVer = tile.version;
    const writable = store.ensureWritableTile('mip-test', 0, 0);
    writable.data.fill(255);
    expect(writable.version).toBeGreaterThan(prevVer);

    const refreshed = store.getTileMip('mip-test', 0, 0, 0.25)!;
    expect(refreshed.data[0]).toBe(255);
    expect(refreshed.data[1]).toBe(255);
  });

  it('merges dirty rects cleanly and clears on consume', () => {
    const tracker = new DirtyRectTracker();
    expect(tracker.hasDirty()).toBe(false);
    tracker.markDirty({ x: 10, y: 20, w: 30, h: 40 }, 'layer-a');
    tracker.markDirty({ x: 50, y: 10, w: 20, h: 25 }, 'layer-a');

    expect(tracker.hasDirty()).toBe(true);
    expect(tracker.peekGlobal()).toEqual({ x: 10, y: 10, w: 60, h: 50 });
    expect(tracker.peekLayer('layer-a')).toEqual({ x: 10, y: 10, w: 60, h: 50 });

    const consumed = tracker.consumeGlobal();
    expect(consumed).toEqual({ x: 10, y: 10, w: 60, h: 50 });
    expect(tracker.hasDirty()).toBe(false);
  });

  it('creates 0.5x and 0.25x bitmap proxies in AssetStore', () => {
    const assets = new AssetStore();
    const raw = new Uint8ClampedArray(64 * 32 * 4);
    for (let i = 0; i < raw.length; i += 4) {
      raw[i] = 80;
      raw[i + 1] = 160;
      raw[i + 2] = 240;
      raw[i + 3] = 255;
    }
    assets.registerBitmap('photo-1', { width: 64, height: 32, data: raw });

    const half = assets.getBitmapAtMip('photo-1', 0.5)!;
    const quarter = assets.getBitmapAtMip('photo-1', 0.25)!;
    expect(half.width).toBe(32);
    expect(half.height).toBe(16);
    expect(quarter.width).toBe(16);
    expect(quarter.height).toBe(8);
    expect(quarter.data[0]).toBe(80);
    expect(quarter.data[1]).toBe(160);
    expect(quarter.data[2]).toBe(240);
  });
});

describe('HistoryManager (Tile-Delta + JSON Patch + RAM Budget)', () => {
  it('computes and reverses structural JSON patches accurately', () => {
    const d1 = makeTestDoc(900, 600);
    const d2: StudioDocument = { ...d1, name: 'Renamed 4K', width: 3840, height: 2160 };
    const patch = computeJsonPatch(d1, d2);
    expect(patch.length).toBeGreaterThanOrEqual(3);

    const forward = applyJsonPatch(d1, patch, 'redo');
    expect(forward.name).toBe('Renamed 4K');
    expect(forward.width).toBe(3840);

    const backward = applyJsonPatch(forward, patch, 'undo');
    expect(backward.name).toBe('Unit Test Doc');
    expect(backward.width).toBe(900);
  });

  it('supports undo, redo, jumpTo scrubber, and enforces strict RAM budget eviction', () => {
    const tileStore = new TileStore();
    tileStore.createLayer('L1');

    // Tight 1.2 MB budget to verify LRU eviction of tile deltas
    const history = new HistoryManager(1.2 * 1024 * 1024, 40);
    let doc = makeTestDoc(1024, 1024);
    history.init(doc);

    // Push 10 distinct strokes touching separate tiles (~512 KB each when before+after exist)
    for (let step = 0; step < 10; step++) {
      tileStore.beginStroke('L1');
      tileStore.paintCircleDab('L1', step * 80 + 30, 30, 12, [255, step * 20, 0, 255]);
      const diffs = tileStore.endStroke();
      const nextDoc = { ...doc, name: `Step ${step + 1}` };
      history.push(`Stroke ${step + 1}`, doc, nextDoc, diffs);
      doc = nextDoc;
    }

    expect(history.getMemoryBytes()).toBeLessThanOrEqual(history.getBudgetBytes());
    expect(history.canUndo()).toBe(true);

    const undone = history.undo(tileStore);
    expect(undone).not.toBeNull();
    expect(undone!.name).toBe('Step 9');
    expect(history.canRedo()).toBe(true);

    const redone = history.redo(tileStore);
    expect(redone!.name).toBe('Step 10');

    // Jump straight back to index 0 via scrubber
    const jumped = history.jumpTo(0, tileStore);
    expect(jumped).not.toBeNull();
    expect(history.getCurrentIndex()).toBe(0);
  });
});

describe('Camera Transforms (10%–3200% Cursor-Centered Zoom)', () => {
  it('round-trips doc<->screen coordinates and pins document point under cursor on zoom', () => {
    const cam = { zoom: 1.5, panX: 120, panY: 80 };
    const screenPt = docToScreen(cam, 200, 100);
    expect(screenPt).toEqual({ x: 420, y: 230 });
    expect(screenToDoc(cam, screenPt.x, screenPt.y)).toEqual({ x: 200, y: 100 });

    const beforeDoc = screenToDoc(cam, 310, 195);
    const zoomed = zoomAtScreenPoint(cam, 4.0, 310, 195);
    const afterDoc = screenToDoc(zoomed, 310, 195);
    expect(afterDoc.x).toBeCloseTo(beforeDoc.x, 6);
    expect(afterDoc.y).toBeCloseTo(beforeDoc.y, 6);
  });

  it('clamps zoom to [10%, 3200%], steps smoothly, fits viewport, and picks mip levels', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(stepZoom(1, 'in')).toBeGreaterThan(1);
    expect(stepZoom(1, 'out')).toBeLessThan(1);

    const fitted = fitDocumentToViewport(3840, 2160, 800, 500, 20);
    expect(fitted.zoom).toBeCloseTo(760 / 3840, 4);
    expect(fitted.panX).toBeCloseTo(20, 2);

    expect(selectMipLevel(0.2, 1, false)).toBe(0.25);
    expect(selectMipLevel(0.5, 1, false)).toBe(0.5);
    expect(selectMipLevel(1.5, 1, false)).toBe(1);
  });
});

describe('Canvas2D Pure-RGBA Compositor', () => {
  it('composites background, raster tiles, pixel masks, blend modes, and adjustments', () => {
    const doc = makeTestDoc(16, 16);
    const tileStore = new TileStore();
    const assetStore = new AssetStore();

    // Solid red raster layer
    tileStore.fillSolidLayer('red-tiles', 16, 16, [200, 40, 40, 255]);
    // Mask hiding the left half (x < 8 -> black 0, x >= 8 -> white 255)
    const maskRgba = new Uint8ClampedArray(16 * 16 * 4);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const v = x >= 8 ? 255 : 0;
        const o = (y * 16 + x) * 4;
        maskRgba[o] = v;
        maskRgba[o + 1] = v;
        maskRgba[o + 2] = v;
        maskRgba[o + 3] = 255;
      }
    }
    tileStore.importBitmap('mask-1', 16, 16, maskRgba, true);

    const redLayer: StudioLayerNode = {
      id: 'layer-red',
      parentId: null,
      name: 'Red Paint',
      kind: 'raster',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(8, 8, 1),
      mask: {
        enabled: true,
        linked: true,
        inverted: false,
        density: 100,
        featherPx: 0,
        tileLayerId: 'mask-1',
      },
      styles: createDefaultStyles(),
      smartFilters: [],
      tileLayerId: 'red-tiles',
    };

    // Blue fill layer blended with multiply at 50% opacity
    const blueFill: StudioLayerNode = {
      id: 'layer-blue',
      parentId: null,
      name: 'Blue Multiply',
      kind: 'fill',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 50,
      fillOpacity: 100,
      blendMode: 'multiply',
      clippingMask: false,
      transform: createDefaultTransform(8, 8, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      fill: { fillType: 'solid', color1: '#0000FF', color2: '#0000FF' },
    };

    doc.layersById[redLayer.id] = redLayer;
    doc.layersById[blueFill.id] = blueFill;
    doc.rootOrder = [redLayer.id, blueFill.id];

    const result = compositeDocumentToBitmap(doc, tileStore, assetStore);
    // Left pixel (x=2, y=2): red was masked out -> white backdrop multiplied with 50% blue -> (128, 128, 255)
    const leftIdx = (2 * 16 + 2) * 4;
    expect(result.data[leftIdx]).toBeGreaterThan(110);
    expect(result.data[leftIdx + 2]).toBe(255);

    // Right pixel (x=12, y=2): red visible (200, 40, 40) multiplied with 50% blue -> R drops to ~100
    const rightIdx = (2 * 16 + 12) * 4;
    expect(result.data[rightIdx]).toBeGreaterThan(90);
    expect(result.data[rightIdx]).toBeLessThan(110);
    expect(result.data[rightIdx + 1]).toBeLessThan(30);
  });
});

describe('Declarative Extension Registries & Command Palette Search', () => {
  it('registers Phase 1 tools/panels/adjustments and fuzzy-matches plain English + PS terms', () => {
    registerPhase1Defaults();

    const simpleTools = toolRegistry.list('simple');
    const proTools = toolRegistry.list('pro');
    expect(proTools.length).toBeGreaterThan(simpleTools.length);
    expect(panelRegistry.list('pro').length).toBeGreaterThanOrEqual(3);
    expect(adjustmentRegistry.get('basic-glow')).toBeDefined();

    // Verify filterRegistry is cleanly extensible for Wave 3 (Phase 3)
    filterRegistry.register({
      kind: 'gaussian-blur',
      label: 'Soft Blur (Gaussian)',
      description: 'Smooth blur filter',
      category: 'Blur',
      defaultParams: { radius: 4 },
      order: 1,
    });
    expect(filterRegistry.get('gaussian-blur')?.label).toContain('Soft Blur');

    // Command Palette fuzzy search checks
    const k4 = commandRegistry.search('4k');
    expect(k4.some((c) => c.id === 'doc.new-4k')).toBe(true);

    const beforeAfter = commandRegistry.search('before after');
    expect(beforeAfter[0]?.id).toBe('view.split-before-after');

    const psd = commandRegistry.search('photoshop');
    expect(psd.some((c) => c.id === 'export.psd')).toBe(true);

    const fuzzy = commandRegistry.search('fltn');
    expect(fuzzy.some((c) => c.id === 'layer.flatten')).toBe(true);
  });
});
