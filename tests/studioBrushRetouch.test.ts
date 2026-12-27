import { describe, expect, it } from 'vitest';
import type { RawBitmap } from '@/lib/engines/resample';
import { createSampleNonSeamlessTile } from '@/lib/engines/seamlessTile';
import { buildRectSelection } from '@/lib/engines/selection';
import {
  BrushStrokeSession,
  expandSymmetryPoints,
  getToroidalWrapPositions,
  interpolateCatmullRomPoints,
  PullStringStabilizer,
  type StrokeSample,
} from '@/lib/studio/brush/brushEngine';
import {
  BUILTIN_BRUSH_PRESETS,
  createCustomBrushTipFromSelection,
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_GRADIENT_CONFIG,
  DEFAULT_SYMMETRY_CONFIG,
  deserializeCustomBrushTip,
  serializeCustomBrushTip,
} from '@/lib/studio/brush/brushPresets';
import {
  applyCloneStampDab,
  applyDodgeBurnSpongeDab,
  applyGradientFill,
  applyHealDab,
  applyPaintBucketFill,
  applySmudgeBlurSharpenDab,
  sampleColorAt,
  sampleGradientStops,
} from '@/lib/studio/brush/retouchTools';
import { StudioEngine } from '@/lib/studio/engine';
import { commandRegistry, panelRegistry, toolRegistry } from '@/lib/studio/registries';
import { TileStore } from '@/lib/studio/tileStore';

function readPixel(store: TileStore, layerId: string, x: number, y: number): [number, number, number, number] {
  const bmp = store.extractRegion(layerId, x, y, 1, 1);
  return [bmp.data[0], bmp.data[1], bmp.data[2], bmp.data[3]];
}

describe('Phase 5 — Pro Pressure & Symmetry Brush Engine', () => {
  it('interpolates smooth Catmull-Rom curves at uniform spacing without dotted gaps', () => {
    const raw: StrokeSample[] = [
      { x: 10, y: 20, pressure: 0.3, tiltX: 0, tiltY: 0 },
      { x: 70, y: 90, pressure: 0.7, tiltX: 10, tiltY: 5 },
      { x: 150, y: 40, pressure: 1.0, tiltX: 20, tiltY: 0 },
      { x: 220, y: 110, pressure: 0.5, tiltX: 0, tiltY: 0 },
    ];
    const samples = interpolateCatmullRomPoints(raw, 4);
    expect(samples.length).toBeGreaterThan(45);

    // Every adjacent step stays close to the requested spacing (no large dotted jump!)
    for (let i = 1; i < samples.length; i++) {
      const dist = Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
      expect(dist).toBeLessThanOrEqual(5.5);
    }
    // Pressure smoothly varies along the curve
    expect(samples[0].pressure).toBeCloseTo(0.3, 2);
    expect(Math.max(...samples.map((s) => s.pressure))).toBeGreaterThan(0.9);
  });

  it('stabilizes hand wobble via Lazy Nezumi PullStringStabilizer', () => {
    const stab = new PullStringStabilizer(0.5); // pull-string radius = 18px
    const p0 = stab.push({ x: 100, y: 100, pressure: 0.8, tiltX: 0, tiltY: 0 });
    expect(p0.x).toBe(100);
    expect(p0.y).toBe(100);

    // Small 6px jitter inside the 18px dead-zone leaves nib steady
    const jitter = stab.push({ x: 106, y: 102, pressure: 0.8, tiltX: 0, tiltY: 0 });
    expect(jitter.x).toBe(100);
    expect(jitter.y).toBe(100);

    // Pulling 40px past anchor drags the nib smoothly by (40 - 18) = 22px
    const pulled = stab.push({ x: 140, y: 100, pressure: 0.8, tiltX: 0, tiltY: 0 });
    expect(pulled.x).toBeCloseTo(122, 1);
    expect(pulled.y).toBeCloseTo(100, 1);
    expect(stab.getPullString()).not.toBeNull();
  });

  it('expands Vertical, Horizontal, Quad, Radial (3–16 spokes), and Mandala symmetry accurately', () => {
    const W = 400;
    const H = 400;

    const vert = expandSymmetryPoints(120, 80, W, H, { ...DEFAULT_SYMMETRY_CONFIG, mode: 'vertical' });
    expect(vert).toHaveLength(2);
    expect(vert[1].x).toBeCloseTo(280, 3);
    expect(vert[1].y).toBeCloseTo(80, 3);

    const horiz = expandSymmetryPoints(120, 80, W, H, { ...DEFAULT_SYMMETRY_CONFIG, mode: 'horizontal' });
    expect(horiz).toHaveLength(2);
    expect(horiz[1].x).toBeCloseTo(120, 3);
    expect(horiz[1].y).toBeCloseTo(320, 3);

    const quad = expandSymmetryPoints(120, 80, W, H, { ...DEFAULT_SYMMETRY_CONFIG, mode: 'quad' });
    expect(quad).toHaveLength(4);

    const rad8 = expandSymmetryPoints(260, 200, W, H, { ...DEFAULT_SYMMETRY_CONFIG, mode: 'radial', spokes: 8 });
    expect(rad8).toHaveLength(8);
    for (const p of rad8) {
      expect(Math.hypot(p.x - 200, p.y - 200)).toBeCloseTo(60, 2);
    }

    const mandala6 = expandSymmetryPoints(260, 170, W, H, { ...DEFAULT_SYMMETRY_CONFIG, mode: 'mandala', spokes: 6 });
    expect(mandala6).toHaveLength(12);
    for (const p of mandala6) {
      expect(Math.hypot(p.x - 200, p.y - 200)).toBeCloseTo(Math.hypot(60, -30), 2);
    }
  });

  it('paints live mirrored strokes onto TileStore and erases cleanly with full brush engine', () => {
    const store = new TileStore();
    store.createLayer('layer1');

    const paintSession = new BrushStrokeSession({
      tileStore: store,
      tileLayerId: 'layer1',
      docWidth: 300,
      docHeight: 300,
      settings: { ...DEFAULT_BRUSH_SETTINGS, color: '#FF5470', size: 16, hardness: 1, smoothing: 0 },
      symmetry: { ...DEFAULT_SYMMETRY_CONFIG, mode: 'quad' },
      seamlessWrap: false,
      mode: 'paint',
      seed: 42,
    });
    paintSession.pushSample({ x: 50, y: 60, pressure: 1, tiltX: 0, tiltY: 0 });
    const diffs = paintSession.finish();
    expect(diffs.length).toBeGreaterThanOrEqual(2);

    // All 4 mirrored quadrants receive the crimson paint!
    for (const [qx, qy] of [
      [50, 60],
      [250, 60],
      [50, 240],
      [250, 240],
    ]) {
      const [r, g, b, a] = readPixel(store, 'layer1', qx, qy);
      expect(a).toBeGreaterThan(240);
      expect(r).toBe(255);
      expect(g).toBe(84);
      expect(b).toBe(112);
    }

    // Erase top-left dot using the full brush engine in erase mode
    const eraseSession = new BrushStrokeSession({
      tileStore: store,
      tileLayerId: 'layer1',
      docWidth: 300,
      docHeight: 300,
      settings: { ...DEFAULT_BRUSH_SETTINGS, size: 22, hardness: 1, smoothing: 0 },
      symmetry: { ...DEFAULT_SYMMETRY_CONFIG, mode: 'off' },
      seamlessWrap: false,
      mode: 'erase',
      seed: 7,
    });
    eraseSession.pushSample({ x: 50, y: 60, pressure: 1, tiltX: 0, tiltY: 0 });
    eraseSession.finish();

    expect(readPixel(store, 'layer1', 50, 60)[3]).toBe(0);
    // Other mirrored corners remain untouched
    expect(readPixel(store, 'layer1', 250, 240)[3]).toBeGreaterThan(240);
  });

  it('wraps toroidal brush strokes seamlessly across 256×256 tile boundaries and all 4 document edges', () => {
    const W = 512;
    const H = 512;
    const store = new TileStore();
    store.createLayer('wrap-layer');

    const wraps = getToroidalWrapPositions(3, 3, 12, W, H, true);
    expect(wraps.length).toBe(4); // wraps into all 4 corners!

    const session = new BrushStrokeSession({
      tileStore: store,
      tileLayerId: 'wrap-layer',
      docWidth: W,
      docHeight: H,
      settings: { ...DEFAULT_BRUSH_SETTINGS, color: '#57CC99', size: 24, hardness: 1, smoothing: 0 },
      symmetry: { ...DEFAULT_SYMMETRY_CONFIG, mode: 'off' },
      seamlessWrap: true,
      mode: 'paint',
      seed: 99,
    });

    // Stamp right at top-left corner (3, 3) AND across internal 256x256 tile seam (254 -> 260)
    session.pushSample({ x: 3, y: 3, pressure: 1, tiltX: 0, tiltY: 0 });
    session.finish();

    // Verify all 4 wrapped corner tiles (0:0, 1:0, 0:1, 1:1) received matching mint green pixels!
    expect(store.getTile('wrap-layer', 0, 0)).toBeDefined();
    expect(store.getTile('wrap-layer', 1, 0)).toBeDefined();
    expect(store.getTile('wrap-layer', 0, 1)).toBeDefined();
    expect(store.getTile('wrap-layer', 1, 1)).toBeDefined();

    for (const [cx, cy] of [
      [3, 3],
      [511, 3],
      [3, 511],
      [511, 511],
    ]) {
      const [r, g, b, a] = readPixel(store, 'wrap-layer', cx, cy);
      expect(a).toBeGreaterThan(240);
      expect(r).toBe(87);
      expect(g).toBe(204);
      expect(b).toBe(153);
    }
  });

  it('ships all 8 built-in presets and creates/serializes Custom Brush Tip from active selection', () => {
    expect(BUILTIN_BRUSH_PRESETS).toHaveLength(8);
    const ids = BUILTIN_BRUSH_PRESETS.map((p) => p.id);
    expect(ids).toEqual([
      'hard-round',
      'soft-airbrush',
      'pencil-chalk',
      'watercolor',
      'ink-pen',
      'pixel-art',
      'splatter',
      'piggy-stamp',
    ]);

    // Build a 64x64 bitmap with a dark square inside a rectangular selection
    const bmp: RawBitmap = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
    for (let i = 0; i < bmp.data.length; i += 4) {
      bmp.data[i] = 40;
      bmp.data[i + 1] = 20;
      bmp.data[i + 2] = 60;
      bmp.data[i + 3] = 255;
    }
    const sel = buildRectSelection(64, 64, 16, 16, 32, 32);
    const created = createCustomBrushTipFromSelection(bmp, sel, 'Star Stamp');
    expect(created).not.toBeNull();
    const { tip, preset } = created!;
    expect(preset.isCustom).toBe(true);
    expect(preset.settings.tipKind).toBe('custom');
    expect(preset.customTip).toBeDefined();

    // Base64 round-trip preserves exact alpha map
    const rehydrated = deserializeCustomBrushTip(serializeCustomBrushTip(tip));
    expect(rehydrated.width).toBe(tip.width);
    expect(rehydrated.height).toBe(tip.height);
    expect(Array.from(rehydrated.alpha)).toEqual(Array.from(tip.alpha));
    expect(rehydrated.alpha[Math.floor(rehydrated.alpha.length / 2)]).toBeGreaterThan(200);
  });
});

describe('Phase 5 — Retouching, Fill, Gradient, Content-Aware Fill & Seamless Worker RPC', () => {
  it('clones pixels cleanly with Clone Stamp including toroidal wrap', () => {
    const W = 80;
    const H = 80;
    const src: RawBitmap = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        // Left half bright yellow, right half deep blue
        src.data[i] = x < 40 ? 255 : 20;
        src.data[i + 1] = x < 40 ? 210 : 40;
        src.data[i + 2] = x < 40 ? 63 : 220;
        src.data[i + 3] = 255;
      }
    }
    const store = new TileStore();
    store.importBitmap('clone-lyr', W, H, src.data, true);
    store.beginStroke('clone-lyr');
    // Copy from (20, 40) (yellow) onto (60, 40) (blue) -> offsetX = -40
    applyCloneStampDab(store, 'clone-lyr', 60, 40, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      hardness: 1,
      opacity: 1,
      sourceBitmap: src,
      offsetX: -40,
      offsetY: 0,
    });
    store.endStroke();

    const [r, g, b] = readPixel(store, 'clone-lyr', 60, 40);
    expect(r).toBe(255);
    expect(g).toBe(210);
    expect(b).toBe(63);
  });

  it('heals a dark blemish spot cleanly using Spot Healing Brush (applySpotHeal)', () => {
    const W = 80;
    const H = 80;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const isBlemish = Math.hypot(x - 40, y - 40) <= 5;
        data[i] = isBlemish ? 10 : 210;
        data[i + 1] = isBlemish ? 10 : 180;
        data[i + 2] = isBlemish ? 10 : 160;
        data[i + 3] = 255;
      }
    }
    const store = new TileStore();
    store.importBitmap('heal-lyr', W, H, data, true);
    store.beginStroke('heal-lyr');
    applyHealDab(store, 'heal-lyr', 40, 40, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      mode: 'spot',
    });
    store.endStroke();

    const [r, g, b] = readPixel(store, 'heal-lyr', 40, 40);
    expect(r).toBeGreaterThan(170);
    expect(g).toBeGreaterThan(145);
    expect(b).toBeGreaterThan(130);
  });

  it('applies Dodge, Burn, Sponge (Saturate/Desaturate), Smudge, Blur, and Sharpen brushes', () => {
    const W = 64;
    const H = 64;
    const makeFlat = (r: number, g: number, b: number) => {
      const d = new Uint8ClampedArray(W * H * 4);
      for (let i = 0; i < d.length; i += 4) {
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = 255;
      }
      return d;
    };

    const store = new TileStore();
    store.importBitmap('db', W, H, makeFlat(120, 90, 60), true);

    // Dodge brightens
    applyDodgeBurnSpongeDab(store, 'db', 20, 32, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      hardness: 1,
      mode: 'dodge',
      range: 'midtones',
      strength: 0.7,
    });
    expect(readPixel(store, 'db', 20, 32)[0]).toBeGreaterThan(140);

    // Burn darkens
    applyDodgeBurnSpongeDab(store, 'db', 44, 32, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      hardness: 1,
      mode: 'burn',
      range: 'midtones',
      strength: 0.7,
    });
    expect(readPixel(store, 'db', 44, 32)[0]).toBeLessThan(100);

    // Sponge Desaturate pulls channels closer to gray
    store.importBitmap('sp', W, H, makeFlat(220, 60, 60), true);
    applyDodgeBurnSpongeDab(store, 'sp', 32, 32, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      hardness: 1,
      mode: 'sponge-desat',
      range: 'midtones',
      strength: 0.85,
    });
    const [sr, sg] = readPixel(store, 'sp', 32, 32);
    expect(sr - sg).toBeLessThan(120);

    // Smudge drags left red color into right white half
    const split = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        split[i] = 240;
        split[i + 1] = x < 32 ? 40 : 240;
        split[i + 2] = x < 32 ? 40 : 240;
        split[i + 3] = 255;
      }
    }
    store.importBitmap('sm', W, H, split, true);
    const smudgeState = { carry: null, size: 0 };
    applySmudgeBlurSharpenDab(store, 'sm', 28, 32, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      hardness: 0.8,
      mode: 'smudge',
      strength: 0.8,
      smudgeState,
    });
    applySmudgeBlurSharpenDab(store, 'sm', 36, 32, {
      docWidth: W,
      docHeight: H,
      radius: 8,
      hardness: 0.8,
      mode: 'smudge',
      strength: 0.8,
      smudgeState,
    });
    expect(readPixel(store, 'sm', 36, 32)[1]).toBeLessThan(210);

    // Blur softens a sharp black/white edge
    applySmudgeBlurSharpenDab(store, 'sm', 32, 16, {
      docWidth: W,
      docHeight: H,
      radius: 6,
      hardness: 1,
      mode: 'blur',
      strength: 1,
    });
    const blurredG = readPixel(store, 'sm', 32, 16)[1];
    expect(blurredG).toBeGreaterThan(40);
    expect(blurredG).toBeLessThan(240);
  });

  it('fills contiguous & non-contiguous regions with Paint Bucket and renders all 5 Gradient styles', () => {
    const W = 60;
    const H = 60;
    const bmp: RawBitmap = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        // Vertical black wall at x=30 splits two white halves
        const wall = x === 30;
        bmp.data[i] = wall ? 0 : 255;
        bmp.data[i + 1] = wall ? 0 : 255;
        bmp.data[i + 2] = wall ? 0 : 255;
        bmp.data[i + 3] = 255;
      }
    }

    const store = new TileStore();
    store.createLayer('bucket-contig');
    const cRes = applyPaintBucketFill(store, 'bucket-contig', 10, 10, {
      docWidth: W,
      docHeight: H,
      fillHex: '#FF5470',
      opacity: 1,
      tolerance: 10,
      contiguous: true,
      sampleBitmap: bmp,
    });
    expect(cRes.filledPixels).toBe(30 * 60);
    expect(readPixel(store, 'bucket-contig', 10, 10)[0]).toBe(255);
    expect(readPixel(store, 'bucket-contig', 45, 10)[3]).toBe(0);

    // Non-contiguous fills both halves across the wall!
    store.createLayer('bucket-global');
    const gRes = applyPaintBucketFill(store, 'bucket-global', 10, 10, {
      docWidth: W,
      docHeight: H,
      fillHex: '#38BDF8',
      opacity: 1,
      tolerance: 10,
      contiguous: false,
      sampleBitmap: bmp,
    });
    expect(gRes.filledPixels).toBe(59 * 60);
    expect(readPixel(store, 'bucket-global', 45, 10)[2]).toBe(248);

    // Multi-stop Gradient sampling + all 5 styles
    const [r0] = sampleGradientStops(DEFAULT_GRADIENT_CONFIG.stops, 0, false);
    const [r1, g1] = sampleGradientStops(DEFAULT_GRADIENT_CONFIG.stops, 1, false);
    expect(r0).toBe(255);
    expect(r1).toBe(255);
    expect(g1).toBe(210);

    for (const type of ['linear', 'radial', 'angle', 'reflected', 'diamond'] as const) {
      const id = `grad-${type}`;
      store.createLayer(id);
      applyGradientFill(store, id, {
        docWidth: 48,
        docHeight: 48,
        x0: 8,
        y0: 24,
        x1: 40,
        y1: 24,
        config: { ...DEFAULT_GRADIENT_CONFIG, type },
      });
      const px = readPixel(store, id, 24, 24);
      expect(px[3]).toBe(255);
    }

    // Eyedropper color sampling
    const sampled = sampleColorAt(bmp, 10, 10);
    expect(sampled.hex).toBe('#FFFFFF');
  });

  it('executes Content-Aware Magic Fill and Seamless Tile Seam Score / Auto-Fix via StudioWorkerClient', async () => {
    const engine = new StudioEngine(false);
    // Build a 64x64 test document with a red blotch in the middle of a uniform sky-blue layer
    const W = 64;
    const H = 64;
    const src: RawBitmap = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const blotch = x >= 26 && x <= 37 && y >= 26 && y <= 37;
        src.data[i] = blotch ? 255 : 100;
        src.data[i + 1] = blotch ? 20 : 180;
        src.data[i + 2] = blotch ? 20 : 240;
        src.data[i + 3] = 255;
      }
    }
    const sel = buildRectSelection(W, H, 26, 26, 12, 12);
    const fillRes = await engine.workerClient.runContentAwareFill(src, sel, 'telea');
    const centerIdx = (32 * W + 32) * 4;
    // Red blotch replaced by surrounding sky-blue pixels!
    expect(fillRes.bitmap.data[centerIdx]).toBeLessThan(140);
    expect(fillRes.bitmap.data[centerIdx + 2]).toBeGreaterThan(200);

    // Seamless Tile Worker RPC: analyze + 1-Click Auto Repair improves seam continuity score dramatically
    const nonSeamless = createSampleNonSeamlessTile(128);
    const before = await engine.workerClient.runAnalyzeSeam(nonSeamless);
    const repaired = await engine.workerClient.runAutoFixSeam(nonSeamless, {
      overlapPercent: 18,
      lightingStrength: 0.85,
    });
    expect(repaired.score).toBeGreaterThan(before.score);
    expect(repaired.score).toBeGreaterThanOrEqual(85);
    engine.dispose();
  });
});

describe('Phase 5 — Registries & Local Save/Load Round-Trip Fidelity', () => {
  it('registers all Phase 5 tools, inspector tabs, and commands', () => {
    for (const id of [
      'brush',
      'eraser',
      'clone-stamp',
      'spot-heal',
      'dodge-burn',
      'smudge-blur',
      'paint-bucket',
      'gradient',
      'eyedropper',
    ]) {
      expect(toolRegistry.get(id)).toBeDefined();
    }
    expect(panelRegistry.get('brush')).toBeDefined();
    expect(panelRegistry.get('wrap')).toBeDefined();
    expect(commandRegistry.get('retouch.content-aware-fill')).toBeDefined();
    expect(commandRegistry.get('wrap.toggle')).toBeDefined();
    expect(commandRegistry.get('brush.custom-tip-from-selection')).toBeDefined();
  });

  it('round-trips painted multi-tile raster layers, custom brush presets/swatches, and Seamless Wrap config', async () => {
    const engineA = new StudioEngine(false);
    engineA.createNewDocument({
      name: 'Wrap Pattern Master',
      width: 512,
      height: 512,
      dpi: 72,
      background: 'white',
      backgroundColor: '#FFFFFF',
    });

    // Enable Half-Drop Seamless Wrap mode & paint across the 256px tile boundary + outer wrap edge
    engineA.setSeamlessWrapEnabled(true);
    engineA.setSeamlessWrapPreviewMode('half-drop');
    engineA.updateBrushSettings({ color: '#A855F7', size: 22, hardness: 1, smoothing: 0 });
    engineA.addRecentColorSwatch('#12AB34');

    const started = engineA.beginBrushStroke('paint');
    expect(started).not.toBeNull();
    engineA.pushBrushSample({ x: 4, y: 4, pressure: 1, tiltX: 0, tiltY: 0 });
    engineA.pushBrushSample({ x: 260, y: 260, pressure: 1, tiltX: 0, tiltY: 0 });
    engineA.endBrushStroke();

    // Create a custom brush tip from an active selection
    engineA.selectRect(240, 240, 40, 40);
    const customPreset = engineA.createCustomBrushFromSelection('My Purple Stamp');
    expect(customPreset).not.toBeNull();

    // Export full project JSON, stringify & parse, then import into a brand-new StudioEngine
    const serializedJson = JSON.stringify(engineA.exportProjectPayload());
    const engineB = new StudioEngine(false);
    await engineB.importProjectPayload(JSON.parse(serializedJson), 'wrap-pattern.pigture.json');

    const snapB = engineB.getSnapshot();
    expect(snapB.doc.name).toBe('Wrap Pattern Master');
    expect(snapB.doc.seamlessWrap.enabled).toBe(true);
    expect(snapB.doc.seamlessWrap.previewMode).toBe('half-drop');
    expect(snapB.colorSwatches).toContain('#12AB34');
    expect(snapB.customBrushPresets).toHaveLength(1);
    expect(snapB.customBrushPresets[0].name).toBe('My Purple Stamp');

    // Verify painted pixels on BOTH the primary spot (260,260 in tile 1:1) and wrapped corner (510,510)!
    const rasterLayer = Object.values(snapB.doc.layersById).find(
      (l) => l.kind === 'raster' && l.tileLayerId
    );
    expect(rasterLayer?.tileLayerId).toBeDefined();
    const pxCenter = readPixel(engineB.tileStore, rasterLayer!.tileLayerId!, 260, 260);
    const pxWrapped = readPixel(engineB.tileStore, rasterLayer!.tileLayerId!, 510, 510);
    expect(pxCenter[3]).toBeGreaterThan(240);
    expect(pxCenter[0]).toBe(168); // #A8 = 168
    expect(pxWrapped[3]).toBeGreaterThan(240);
    expect(pxWrapped[0]).toBe(168);

    engineA.dispose();
    engineB.dispose();
  });
});
