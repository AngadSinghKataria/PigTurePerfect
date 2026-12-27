import { describe, it, expect } from 'vitest';
import {
  MARKETPLACE_RULESETS,
  getRulesetById,
  auditMarketplaceImage,
  autoFixMarketplaceBitmap,
  rgbToHex,
} from '../src/lib/engines/marketplaceCheck';
import type { RawBitmap } from '../src/lib/engines/resample';

/** Creates a synthetic product bitmap: solid background color + centered/placed colored rectangle product. */
function makeSyntheticProduct(options: {
  width: number;
  height: number;
  bg: [number, number, number, number];
  box: { x: number; y: number; w: number; h: number };
  fg?: [number, number, number];
}): RawBitmap {
  const { width, height, bg, box } = options;
  const fg = options.fg ?? [210, 60, 80];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inBox = x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
      if (inBox) {
        data[i] = fg[0];
        data[i + 1] = fg[1];
        data[i + 2] = fg[2];
        data[i + 3] = 255;
      } else {
        data[i] = bg[0];
        data[i + 1] = bg[1];
        data[i + 2] = bg[2];
        data[i + 3] = bg[3];
      }
    }
  }
  return { width, height, data };
}

describe('marketplaceCheck engine', () => {
  it('includes all 8 curated marketplace rulesets', () => {
    const ids = MARKETPLACE_RULESETS.map((r) => r.id);
    expect(ids).toEqual([
      'amazon-main',
      'amazon-secondary',
      'etsy',
      'shopify',
      'ebay',
      'walmart',
      'google-merchant',
      'poshmark-mercari',
    ]);
  });

  it('scores 100% pure white on #FFFFFF backdrop and flags #EAEAEA off-white gray edges', () => {
    const amazon = getRulesetById('amazon-main');

    const pureWhiteImg = makeSyntheticProduct({
      width: 200,
      height: 200,
      bg: [255, 255, 255, 255],
      box: { x: 12, y: 12, w: 176, h: 176 }, // 88% fill
    });
    const pureRes = auditMarketplaceImage(pureWhiteImg, amazon);
    expect(pureRes.pureWhitePct).toBe(100);
    expect(pureRes.checks.find((c) => c.id === 'white-bg')?.status).toBe('pass');
    expect(pureRes.fillPct).toBeCloseTo(88, 0);
    expect(pureRes.checks.find((c) => c.id === 'fill')?.status).toBe('pass');
    expect(pureRes.clippedEdges).toEqual([]);

    const grayBgImg = makeSyntheticProduct({
      width: 200,
      height: 200,
      bg: [234, 234, 234, 255], // #EAEAEA
      box: { x: 50, y: 50, w: 100, h: 100 }, // 50% fill
    });
    const grayRes = auditMarketplaceImage(grayBgImg, amazon);
    expect(grayRes.pureWhitePct).toBe(0);
    expect(rgbToHex(grayRes.worstBgRgb)).toBe('#EAEAEA');
    expect(grayRes.checks.find((c) => c.id === 'white-bg')?.status).toBe('fail');
    expect(grayRes.fillPct).toBeCloseTo(50, 0);
    expect(grayRes.checks.find((c) => c.id === 'fill')?.status).toBe('fail');
    expect(grayRes.defectHeatmap.width).toBe(200);
    expect(grayRes.defectHeatmap.height).toBe(200);
  });

  it('detects edge clipping and alpha transparency accurately', () => {
    const amazon = getRulesetById('amazon-main');

    // Subject touches left (x=0) and bottom (y+h=height)
    const clippedImg = makeSyntheticProduct({
      width: 160,
      height: 160,
      bg: [255, 255, 255, 255],
      box: { x: 0, y: 40, w: 120, h: 120 },
    });
    const clipRes = auditMarketplaceImage(clippedImg, amazon);
    expect(clipRes.clippedEdges).toContain('left');
    expect(clipRes.clippedEdges).toContain('bottom');
    expect(clipRes.clippedEdges).not.toContain('top');
    expect(clipRes.clippedEdges).not.toContain('right');
    expect(clipRes.checks.find((c) => c.id === 'clipping')?.status).toBe('fail');

    // Transparent background
    const alphaImg = makeSyntheticProduct({
      width: 160,
      height: 160,
      bg: [255, 255, 255, 0],
      box: { x: 16, y: 16, w: 128, h: 128 },
    });
    const alphaRes = auditMarketplaceImage(alphaImg, amazon);
    expect(alphaRes.transparentPixels).toBeGreaterThan(0);
    expect(alphaRes.checks.find((c) => c.id === 'alpha')?.status).toBe('fail');
  });

  it('1-click Auto-Fixer turns off-white, undersized, off-center, transparent product photo 100% compliant', () => {
    const amazon = getRulesetById('amazon-main');
    // Bad input: off-white #E6E2DA backdrop, tiny 50% fill, off-center, non-square 240x180
    const messy = makeSyntheticProduct({
      width: 240,
      height: 180,
      bg: [230, 226, 218, 255],
      box: { x: 10, y: 40, w: 90, h: 90 },
    });

    const before = auditMarketplaceImage(messy, amazon);
    expect(before.passedAll).toBe(false);
    expect(before.failCount).toBeGreaterThanOrEqual(3);

    // Run Auto-Fix targeting 1600x1600 (actually use 300x300 in fast unit test, then also verify default 1600x1600 dims)
    const fixedFast = autoFixMarketplaceBitmap(messy, amazon, {
      targetFillPct: 88,
      outputWidthPx: 300,
      outputHeightPx: 300,
    });
    const afterFast = auditMarketplaceImage(fixedFast.bitmap, amazon);
    expect(afterFast.pureWhitePct).toBe(100);
    expect(afterFast.fillPct).toBeGreaterThanOrEqual(85);
    expect(afterFast.fillPct).toBeLessThanOrEqual(92);
    expect(afterFast.clippedEdges).toEqual([]);
    expect(afterFast.transparentPixels).toBe(0);
    expect(afterFast.checks.find((c) => c.id === 'white-bg')?.status).toBe('pass');
    expect(afterFast.checks.find((c) => c.id === 'fill')?.status).toBe('pass');
    expect(afterFast.checks.find((c) => c.id === 'aspect')?.status).toBe('pass');
    expect(afterFast.checks.find((c) => c.id === 'clipping')?.status).toBe('pass');
    expect(afterFast.checks.find((c) => c.id === 'alpha')?.status).toBe('pass');

    // Verify full default output passes ALL checks including resolution/zoom (1600x1600)
    const fixedFull = autoFixMarketplaceBitmap(messy, amazon);
    expect(fixedFull.outputWidth).toBe(1600);
    expect(fixedFull.outputHeight).toBe(1600);
    const afterFull = auditMarketplaceImage(fixedFull.bitmap, amazon);
    expect(afterFull.passedAll).toBe(true);
    expect(afterFull.score).toBe(100);
  });
});
