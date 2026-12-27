import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { RawBitmap } from '@/lib/engines/resample';
import { compositeDocumentToBitmap } from '@/lib/studio/compositor/canvas2dCompositor';
import { StudioEngine } from '@/lib/studio/engine';
import {
  applyColorReplacementsToRgba,
  applyCvdMatrixToRgb,
  applyCvdToRgba,
  createColorReplacementRule,
  CVD_PROFILES,
  evaluateTextLayerContrast,
  extractDominantPalette,
  formatPaletteCssVariables,
  formatPaletteHexList,
  getCvdMatrix,
  sampleBackdropHexFromBitmap,
} from '@/lib/studio/superpowers/colorIntel';
import {
  applyMacroToDocument,
  createMacroStep,
  parseMacroRecipe,
  runBatchMacroExport,
  serializeMacroRecipe,
  STARTER_MACRO_RECIPES,
} from '@/lib/studio/superpowers/macroEngine';
import {
  buildMultiCropZipPack,
  computeFocalCropRect,
  MULTI_CROP_PRESETS,
  renderFocalCroppedBitmap,
} from '@/lib/studio/superpowers/multiCrop';
import { StudioWorkerClient } from '@/lib/studio/worker/workerClient';

function makeSolidBitmap(w: number, h: number, r: number, g: number, b: number, a = 255): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return { width: w, height: h, data };
}

function makeThreeStripeBitmap(w: number, h: number): RawBitmap {
  // 50% Coral Red (#FF5470), 30% Sky Blue (#38BDF8), 20% Buttercup Gold (#FFD23F)
  const data = new Uint8ClampedArray(w * h * 4);
  const split1 = Math.floor(w * 0.5);
  const split2 = Math.floor(w * 0.8);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x < split1) {
        data[i] = 255;
        data[i + 1] = 84;
        data[i + 2] = 112;
        data[i + 3] = 255;
      } else if (x < split2) {
        data[i] = 56;
        data[i + 1] = 189;
        data[i + 2] = 248;
        data[i + 3] = 255;
      } else {
        data[i] = 255;
        data[i + 1] = 210;
        data[i + 2] = 63;
        data[i + 3] = 255;
      }
    }
  }
  return { width: w, height: h, data };
}

describe('Phase 8 — Color Intelligence Suite', () => {
  it('extracts dominant color palette accurately with ordered percentages & CSS/Hex formatting', () => {
    const bmp = makeThreeStripeBitmap(100, 40);
    const swatches = extractDominantPalette(bmp, 4);
    expect(swatches.length).toBe(3);
    expect(swatches[0].hex).toBe('#FF5470');
    expect(swatches[0].percentage).toBeCloseTo(50, 0);
    expect(swatches[1].hex).toBe('#38BDF8');
    expect(swatches[1].percentage).toBeCloseTo(30, 0);
    expect(swatches[2].hex).toBe('#FFD23F');
    expect(swatches[2].percentage).toBeCloseTo(20, 0);

    const css = formatPaletteCssVariables(swatches);
    expect(css).toContain(':root {');
    expect(css).toContain('--pigture-color-1: #FF5470;');
    expect(formatPaletteHexList(swatches)).toBe('#FF5470, #38BDF8, #FFD23F');
  });

  it('skips transparent pixels during palette extraction and runs cleanly through WorkerClient', async () => {
    const bmp = makeSolidBitmap(20, 20, 12, 180, 90, 0);
    expect(extractDominantPalette(bmp, 5)).toEqual([]);

    const solid = makeThreeStripeBitmap(40, 20);
    const worker = new StudioWorkerClient();
    const res = await worker.runExtractPalette(solid, 4);
    worker.dispose();
    expect(res.swatches.length).toBe(3);
    expect(res.swatches[0].hex).toBe('#FF5470');
  });

  it('applies live non-destructive color replacement respecting tolerance, softness, luminance & alpha', () => {
    const bmp = makeThreeStripeBitmap(30, 10);
    // Replace Coral Red (#FF5470) with Meadow Green (#22C55E), keep Sky Blue (#38BDF8) untouched
    const rule = createColorReplacementRule('#FF5470', '#22C55E', 24, 15);
    rule.preserveLuminance = false;
    applyColorReplacementsToRgba(bmp.data, [rule]);

    // Pixel at x=2 (was #FF5470) should now be #22C55E (34, 197, 94)
    const leftIdx = (5 * 30 + 2) * 4;
    expect(bmp.data[leftIdx]).toBe(34);
    expect(bmp.data[leftIdx + 1]).toBe(197);
    expect(bmp.data[leftIdx + 2]).toBe(94);
    expect(bmp.data[leftIdx + 3]).toBe(255);

    // Pixel at x=20 (Sky Blue #38BDF8) should remain completely unchanged
    const midIdx = (5 * 30 + 20) * 4;
    expect(bmp.data[midIdx]).toBe(56);
    expect(bmp.data[midIdx + 1]).toBe(189);
    expect(bmp.data[midIdx + 2]).toBe(248);

    // Disabled rule should be a no-op
    const bmp2 = makeSolidBitmap(8, 8, 255, 0, 0, 128);
    const offRule = { ...createColorReplacementRule('#FF0000', '#0000FF', 50, 10), enabled: false };
    applyColorReplacementsToRgba(bmp2.data, [offRule]);
    expect(bmp2.data[0]).toBe(255);
    expect(bmp2.data[2]).toBe(0);
    expect(bmp2.data[3]).toBe(128);
  });

  it('simulates all 4 colorblindness (CVD) profiles accurately without altering exported document pixels', () => {
    expect(CVD_PROFILES.length).toBe(5);
    expect(getCvdMatrix('none')).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);

    // Normal is exact identity
    expect(applyCvdMatrixToRgb(255, 84, 112, 'none')).toEqual([255, 84, 112]);

    // Achromatopsia produces exact monochrome grayscale R === G === B
    const [ar, ag, ab] = applyCvdMatrixToRgb(255, 84, 112, 'achromatopsia');
    expect(ar).toBe(ag);
    expect(ag).toBe(ab);

    // Protanopia & Deuteranopia shift pure red significantly toward yellow/olive
    const [pr, pg] = applyCvdMatrixToRgb(240, 30, 30, 'protanopia');
    const [dr, dg] = applyCvdMatrixToRgb(240, 30, 30, 'deuteranopia');
    const [, , tb] = applyCvdMatrixToRgb(30, 80, 240, 'tritanopia');
    expect(pr).toBeLessThan(200);
    expect(pg).toBeGreaterThan(50);
    expect(dr).toBeLessThan(210);
    expect(dg).toBeGreaterThan(90);
    expect(tb).toBeLessThan(220);

    // applyCvdToRgba preserves alpha
    const buf = new Uint8ClampedArray([255, 0, 0, 200]);
    applyCvdToRgba(buf, 'achromatopsia');
    expect(buf[0]).toBe(buf[1]);
    expect(buf[1]).toBe(buf[2]);
    expect(buf[3]).toBe(200);

    // Exported bitmap via compositeDocumentToBitmap MUST ignore doc.colorProofing (viewport-only!)
    // while honoring doc.colorReplacements!
    const engine = new StudioEngine(false);
    engine.createNewDocument({ name: 'CVD Test', width: 24, height: 24, dpi: 72, background: 'custom', backgroundColor: '#FF5470' });
    engine.setColorProofing('achromatopsia');
    const exportedBeforeSwap = compositeDocumentToBitmap(engine.doc, engine.tileStore, engine.assetStore);
    expect(exportedBeforeSwap.data[0]).toBe(255);
    expect(exportedBeforeSwap.data[1]).toBe(84);
    expect(exportedBeforeSwap.data[2]).toBe(112);

    const rule = engine.addColorReplacement('#FF5470', '#00B4D8', 30, 10);
    engine.updateColorReplacement(rule.id, { preserveLuminance: false }, true);
    const exportedAfterSwap = compositeDocumentToBitmap(engine.doc, engine.tileStore, engine.assetStore);
    expect(exportedAfterSwap.data[0]).toBe(0);
    expect(exportedAfterSwap.data[1]).toBe(180);
    expect(exportedAfterSwap.data[2]).toBe(216);
    engine.dispose();
  });

  it('audits WCAG AA/AAA text contrast against rendered backdrop pixels and 1-click auto-fixes low contrast', () => {
    const darkBg = makeSolidBitmap(60, 40, 20, 24, 34, 255);
    const sampled = sampleBackdropHexFromBitmap(darkBg, { x: 10, y: 10, w: 30, h: 15 });
    expect(sampled).toBe('#141822');

    const engine = new StudioEngine(false);
    engine.createNewDocument({ name: 'WCAG Test', width: 200, height: 120, dpi: 72, background: 'white', backgroundColor: '#FFFFFF' });
    engine.addLayerKind('text');
    const textLayer = engine.getActiveLayer()!;
    // Make text pale yellow on white background -> Low Contrast (Fail)
    engine.updateLayer(
      textLayer.id,
      { text: { ...textLayer.text!, text: 'Barely Visible', fillColor: '#FFF5B8', fontSize: 16 } },
      true
    );

    const directEval = evaluateTextLayerContrast(engine.getActiveLayer()!, '#FFFFFF')!;
    expect(directEval.wcag.grade).toBe('Fail');
    expect(directEval.plainBadge).toBe('Low Contrast');
    expect(directEval.wcag.ratio).toBeLessThan(2);
    expect(directEval.suggestedRatio).toBeGreaterThanOrEqual(7);

    const audits = engine.auditAllTextContrast();
    expect(audits.length).toBe(1);
    expect(audits[0].wcag.grade).toBe('Fail');

    const fixedCount = engine.autoFixAllLowContrastText();
    expect(fixedCount).toBe(1);

    const afterAudits = engine.auditAllTextContrast();
    expect(afterAudits[0].wcag.grade).toBe('AAA');
    expect(afterAudits[0].wcag.ratio).toBeGreaterThanOrEqual(7);
    engine.dispose();
  });
});

describe('Phase 8 — 1-Click Macro / Recipe Recorder & Batch Replay', () => {
  it('records Studio edits into editable, reorderable steps and replays in 1 undoable step', () => {
    const engine = new StudioEngine(false);
    engine.createNewDocument({ name: 'Macro Test', width: 300, height: 200, dpi: 72, background: 'white', backgroundColor: '#FFFFFF' });

    engine.startMacroRecording('My Glow Look');
    engine.addAdjustmentLayer('vibrance');
    engine.addColorReplacement('#FF5470', '#38BDF8', 25, 18);
    engine.addLayerKind('text');

    expect(engine.getSnapshot().macroRecording).toBe(true);
    expect(engine.getSnapshot().recordingDraft?.steps.length).toBe(3);

    // Reorder step 2 up to position 0
    const secondStepId = engine.getSnapshot().recordingDraft!.steps[1].id;
    engine.moveMacroStep('draft', secondStepId, 'up');
    expect(engine.getSnapshot().recordingDraft!.steps[0].id).toBe(secondStepId);

    const saved = engine.stopMacroRecording(true);
    expect(saved).not.toBeNull();
    expect(saved!.steps.length).toBe(3);
    expect(engine.doc.savedMacros?.length).toBe(1);

    // Replay on a fresh document and verify 1-click Undo reverts the whole replay
    engine.createNewDocument({ name: 'Fresh Canvas', width: 400, height: 300, dpi: 72, background: 'white', backgroundColor: '#FFFFFF' });
    const countBefore = engine.doc.rootOrder.length;
    const applied = engine.replayMacro(saved!);
    expect(applied).toBe(3);
    expect(engine.doc.rootOrder.length).toBe(countBefore + 2); // adjustment + text
    expect(engine.doc.colorReplacements?.length).toBe(1);

    engine.undo();
    expect(engine.doc.rootOrder.length).toBe(countBefore);
    expect(engine.doc.colorReplacements?.length ?? 0).toBe(0);
    engine.dispose();
  });

  it('round-trips portable .pigrecipe.json cleanly and rejects malformed files', () => {
    const starter = STARTER_MACRO_RECIPES[0];
    const json = serializeMacroRecipe(starter);
    expect(json).toContain('pigture-studio-recipe-v1');

    const parsed = parseMacroRecipe(json);
    expect(parsed.name).toBe(starter.name);
    expect(parsed.steps.length).toBe(starter.steps.length);
    expect(parsed.steps[0].kind).toBe(starter.steps[0].kind);

    expect(() => parseMacroRecipe('{ not valid json')).toThrow();
    expect(() => parseMacroRecipe('{"name":"Missing Steps"}')).toThrow();
  });

  it('ships 5 starter recipes that all replay cleanly and batch-exports a valid ZIP via jszip', async () => {
    expect(STARTER_MACRO_RECIPES.length).toBeGreaterThanOrEqual(4);

    for (const recipe of STARTER_MACRO_RECIPES) {
      const engine = new StudioEngine(false);
      engine.createNewDocument({ name: 'Starter Test', width: 320, height: 240, dpi: 72, background: 'white', backgroundColor: '#FFFFFF' });
      engine.addLayerKind('vector');
      const res = applyMacroToDocument(engine.doc, recipe);
      expect(res.appliedSteps).toBeGreaterThanOrEqual(2);
      engine.dispose();
    }

    // Batch apply to 2 local photos and inspect the generated ZIP archive
    const photoA = makeSolidBitmap(40, 30, 220, 120, 90);
    const photoB = makeSolidBitmap(32, 32, 90, 160, 240);
    const customRecipe = {
      ...STARTER_MACRO_RECIPES[0],
      steps: [
        createMacroStep('add-color-swap', 'Swap Coral -> Teal', {
          sourceHex: '#DC785A',
          targetHex: '#14B8A6',
          tolerance: 35,
          softness: 10,
        }),
      ],
    };

    const batch = await runBatchMacroExport(
      [
        { name: 'Vacation 01.png', bitmap: photoA },
        { name: 'Studio Portrait.jpg', bitmap: photoB },
      ],
      customRecipe,
      null,
      { format: 'png' }
    );

    expect(batch.processedCount).toBe(2);
    expect(batch.fileNames.length).toBe(2);
    const zip = await JSZip.loadAsync(batch.zipBytes);
    expect(zip.file(batch.fileNames[0])).not.toBeNull();
    expect(zip.file(batch.fileNames[1])).not.toBeNull();
    expect(zip.file('recipe.pigrecipe.json')).not.toBeNull();
  });
});

describe('Phase 8 — Multi-Ratio Social & Print Safe-Zones + Multi-Crop Export Pack', () => {
  it('computes focal-point crops clamped inside source bounds with exact target aspect ratio', () => {
    expect(MULTI_CROP_PRESETS.map((p) => p.id)).toEqual([
      'reels-9x16',
      'ig-4x5',
      'ig-1x1',
      'yt-16x9',
      'print-bleed',
    ]);

    // Landscape 1600×900 -> 9:16 vertical crop should have height 900 and width ~506
    const centerCrop = computeFocalCropRect(1600, 900, 1080, 1920, { x: 0.5, y: 0.5 });
    expect(centerCrop.h).toBe(900);
    expect(centerCrop.w).toBeCloseTo(506, 0);
    expect(centerCrop.x).toBeGreaterThan(500);

    // Extreme left focal (0.02, 0.5) clamps cleanly to x=0
    const leftCrop = computeFocalCropRect(1600, 900, 1080, 1920, { x: 0.02, y: 0.5 });
    expect(leftCrop.x).toBe(0);
    expect(leftCrop.x + leftCrop.w).toBeLessThanOrEqual(1600);

    // Extreme right focal (0.99, 0.5) clamps cleanly to right edge
    const rightCrop = computeFocalCropRect(1600, 900, 1080, 1920, { x: 0.99, y: 0.5 });
    expect(rightCrop.x + rightCrop.w).toBeLessThanOrEqual(1600);
    expect(rightCrop.x).toBeGreaterThan(centerCrop.x);
  });

  it('renders focal-cropped bitmaps and builds a multi-ratio ZIP pack with manifest.json', async () => {
    const src = makeThreeStripeBitmap(120, 60);
    // Left-focused 1:1 crop should contain mostly Coral Red (#FF5470)
    const leftSquare = renderFocalCroppedBitmap(src, 32, 32, { x: 0.1, y: 0.5 });
    expect(leftSquare.width).toBe(32);
    expect(leftSquare.height).toBe(32);
    expect(leftSquare.data[0]).toBe(255);
    expect(leftSquare.data[1]).toBe(84);
    expect(leftSquare.data[2]).toBe(112);

    // Right-focused 1:1 crop should include Buttercup Gold (#FFD23F) on its right edge
    const rightSquare = renderFocalCroppedBitmap(src, 32, 32, { x: 0.95, y: 0.5 });
    const rightEdgeIdx = (16 * 32 + 30) * 4;
    expect(rightSquare.data[rightEdgeIdx]).toBe(255);
    expect(rightSquare.data[rightEdgeIdx + 1]).toBe(210);
    expect(rightSquare.data[rightEdgeIdx + 2]).toBe(63);

    // Build Multi-Crop ZIP Pack for 3 ratios
    const pack = await buildMultiCropZipPack({
      docName: 'Piggy Poster',
      ratioIds: ['reels-9x16', 'ig-1x1', 'print-bleed'],
      focals: {
        'reels-9x16': { x: 0.25, y: 0.4 },
        'ig-1x1': { x: 0.7, y: 0.5 },
      },
      format: 'png',
      srcBitmap: src,
    });

    expect(pack.entries.length).toBe(3);
    const zip = await JSZip.loadAsync(pack.zipBytes);
    for (const entry of pack.entries) {
      expect(zip.file(entry.fileName)).not.toBeNull();
    }
    const manifestText = await zip.file('manifest.json')!.async('string');
    const manifest = JSON.parse(manifestText) as { crops: Array<{ ratioId: string; focal: { x: number; y: number } }> };
    expect(manifest.crops.length).toBe(3);
    expect(manifest.crops[0].focal.x).toBe(0.25);
    expect(manifest.crops[1].focal.x).toBe(0.7);
  });

  it('serializes and restores all Phase 8 state cleanly in .pigture.json round-trip', async () => {
    const engine = new StudioEngine(false);
    engine.createNewDocument({ name: 'Phase 8 Roundtrip', width: 600, height: 400, dpi: 72, background: 'white', backgroundColor: '#FFFFFF' });
    engine.addColorReplacement('#FF5470', '#38BDF8', 32, 18);
    engine.setColorProofing('deuteranopia');
    engine.setSafeZoneOverlay('reels-9x16');
    engine.setMultiCropFocal('reels-9x16', { x: 0.35, y: 0.62 }, true);
    engine.saveMacroRecipe({
      ...STARTER_MACRO_RECIPES[0],
      id: 'custom-roundtrip',
      name: 'My Saved Look',
      category: 'Custom',
    });

    const jsonStr = engine.serializeProjectJsonString();

    const reloaded = new StudioEngine(false);
    await reloaded.loadProjectJsonString(jsonStr, 'phase8.pigture.json');

    expect(reloaded.doc.colorReplacements?.length).toBe(1);
    expect(reloaded.doc.colorReplacements?.[0].targetHex).toBe('#38BDF8');
    expect(reloaded.doc.colorProofing).toBe('deuteranopia');
    expect(reloaded.doc.safeZoneOverlay).toBe('reels-9x16');
    expect(reloaded.doc.multiCropFocals?.['reels-9x16']).toEqual({ x: 0.35, y: 0.62 });
    expect(reloaded.doc.savedMacros?.length).toBe(1);
    expect(reloaded.doc.savedMacros?.[0].name).toBe('My Saved Look');

    engine.dispose();
    reloaded.dispose();
  });
});
