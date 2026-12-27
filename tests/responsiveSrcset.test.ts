import { describe, it, expect } from 'vitest';
import {
  buildLqipBitmap,
  buildVariantFilename,
  computeResponsiveWidths,
  decodeBase83,
  decodeBlurHash,
  encodeBase83,
  encodeBlurHash,
  extractDominantColor,
  generateCssBlurUpSnippet,
  generateImgSrcsetHtml,
  generateManifestJson,
  generatePictureHtml,
  isValidBlurHash,
  parseBreakpointsInput,
  resizeForBreakpoint,
  type ResponsiveVariantMeta,
} from '@/lib/engines/responsiveSrcset';
import type { RawBitmap } from '@/lib/engines/resample';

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

function makeSplitGradientBitmap(w: number, h: number): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Left half warm coral-pink, right half sky blue with vertical gradient
      const tX = x / Math.max(1, w - 1);
      const tY = y / Math.max(1, h - 1);
      data[idx] = Math.round(255 * (1 - tX) + 56 * tX);
      data[idx + 1] = Math.round(84 * (1 - tY) + 189 * tY);
      data[idx + 2] = Math.round(112 * (1 - tX) + 248 * tX);
      data[idx + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('Responsive Srcset Engine — Spec-Compliant Wolt BlurHash', () => {
  it('round-trips Base83 encoding and decoding accurately', () => {
    for (const [val, len] of [
      [0, 1],
      [82, 1],
      [1234, 2],
      [0xff5470, 4],
      [42, 3],
    ]) {
      const encoded = encodeBase83(val, len);
      expect(encoded.length).toBe(len);
      expect(decodeBase83(encoded)).toBe(val);
    }
  });

  it('encodes & decodes a solid color bitmap with high color fidelity', () => {
    const src = makeSolidBitmap(24, 18, 255, 84, 112); // #FF5470
    const hash = encodeBlurHash(src, 4, 3);

    const validation = isValidBlurHash(hash);
    expect(validation).toEqual({ valid: true, componentX: 4, componentY: 3 });
    expect(hash.length).toBe(4 + 2 * 4 * 3); // 28 chars for 4x3

    const decoded = decodeBlurHash(hash, 16, 12);
    expect(decoded.width).toBe(16);
    expect(decoded.height).toBe(12);

    // Check center pixel closely matches #FF5470
    const centerIdx = (6 * 16 + 8) * 4;
    expect(Math.abs(decoded.data[centerIdx] - 255)).toBeLessThanOrEqual(4);
    expect(Math.abs(decoded.data[centerIdx + 1] - 84)).toBeLessThanOrEqual(4);
    expect(Math.abs(decoded.data[centerIdx + 2] - 112)).toBeLessThanOrEqual(4);
    expect(decoded.data[centerIdx + 3]).toBe(255);
  });

  it('preserves left-to-right color contrast on a gradient bitmap across 3x3..6x6 components', () => {
    const src = makeSplitGradientBitmap(64, 48);
    const hash = encodeBlurHash(src, 5, 4);
    expect(isValidBlurHash(hash)).toEqual({ valid: true, componentX: 5, componentY: 4 });

    const decoded = decodeBlurHash(hash, 32, 24);
    const leftIdx = (12 * 32 + 2) * 4;
    const rightIdx = (12 * 32 + 29) * 4;

    // Left should be much redder than right; right should be much bluer than left
    expect(decoded.data[leftIdx]).toBeGreaterThan(decoded.data[rightIdx] + 80);
    expect(decoded.data[rightIdx + 2]).toBeGreaterThan(decoded.data[leftIdx + 2] + 60);
  });

  it('rejects malformed BlurHash strings cleanly', () => {
    expect(isValidBlurHash('').valid).toBe(false);
    expect(isValidBlurHash('abc').valid).toBe(false);
    expect(isValidBlurHash('L6PZfSi_.AyE_3t7t7R**0o#DgR4X').valid).toBe(false); // wrong length
    expect(() => decodeBlurHash('invalid', 16, 16)).toThrow();
  });
});

describe('Responsive Srcset Engine — Breakpoints, Dominant Color & Snippets', () => {
  it('filters breakpoints so variants NEVER upscale above source width', () => {
    const ladder = computeResponsiveWidths(1000, 500, [320, 640, 960, 1280, 1920]);
    expect(ladder).toEqual([
      { width: 320, height: 160, descriptor: '320w' },
      { width: 640, height: 320, descriptor: '640w' },
      { width: 960, height: 480, descriptor: '960w' },
    ]);

    // When all requested widths exceed source width, falls back to source width
    const smallFallback = computeResponsiveWidths(240, 180, [320, 640, 1280]);
    expect(smallFallback).toEqual([{ width: 240, height: 180, descriptor: '240w' }]);
  });

  it('parses user breakpoint inputs cleanly and resizes via Lanczos-3', () => {
    expect(parseBreakpointsInput('1280, 320, 640, 640, abc, 10, 960')).toEqual([320, 640, 960, 1280]);

    const src = makeSplitGradientBitmap(80, 60);
    const resized = resizeForBreakpoint(src, 40, 30);
    expect(resized.width).toBe(40);
    expect(resized.height).toBe(30);

    const lqip = buildLqipBitmap(src, 24);
    expect(lqip.width).toBe(24);
    expect(lqip.height).toBe(18);
  });

  it('extracts exact dominant Hex & RGB color on solid bitmaps', () => {
    const coral = extractDominantColor(makeSolidBitmap(16, 16, 255, 84, 112));
    expect(coral.hex).toBe('#FF5470');
    expect(coral.rgb).toBe('rgb(255, 84, 112)');
    expect(coral.r).toBe(255);
    expect(coral.g).toBe(84);
    expect(coral.b).toBe(112);

    const cream = extractDominantColor(makeSolidBitmap(10, 10, 255, 249, 242));
    expect(cream.isLight).toBe(true);
    expect(cream.contrastText).toBe('#3B1F16');
  });

  it('generates clean <picture>, <img srcset>, CSS blur-up, and manifest.json', () => {
    const variants: ResponsiveVariantMeta[] = [
      { width: 320, height: 240, format: 'webp', filename: buildVariantFilename('Hero Photo.png', 320, 'webp'), bytes: 8200 },
      { width: 640, height: 480, format: 'webp', filename: buildVariantFilename('Hero Photo.png', 640, 'webp'), bytes: 19400 },
      { width: 320, height: 240, format: 'jpeg', filename: buildVariantFilename('Hero Photo.png', 320, 'jpeg'), bytes: 11500 },
      { width: 640, height: 480, format: 'jpeg', filename: buildVariantFilename('Hero Photo.png', 640, 'jpeg'), bytes: 28100 },
    ];

    const opts = {
      variants,
      sourceWidth: 1200,
      sourceHeight: 900,
      alt: 'Cute piggy in a sunlit barn',
      sizes: '(max-width: 640px) 100vw, 640px',
      pathPrefix: '/images',
      dominantHex: '#FF85B3',
      lqipDataUri: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
      blurHash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4',
      blurHashComponents: { x: 4, y: 3 },
      baseName: 'Hero Photo.png',
    };

    const picture = generatePictureHtml(opts);
    expect(picture).toContain('<picture>');
    expect(picture).toContain('type="image/webp"');
    expect(picture).toContain('/images/hero-photo-320w.webp 320w');
    expect(picture).toContain('/images/hero-photo-640w.webp 640w');
    expect(picture).toContain('/images/hero-photo-640w.jpg');
    expect(picture).toContain('width="640"');
    expect(picture).toContain('height="480"');
    expect(picture).toContain('loading="lazy"');

    const imgHtml = generateImgSrcsetHtml(opts);
    expect(imgHtml).toContain('<img');
    expect(imgHtml).toContain('320w');
    expect(imgHtml).toContain('640w');

    const css = generateCssBlurUpSnippet(opts);
    expect(css).toContain('aspect-ratio: 1200 / 900;');
    expect(css).toContain('background-color: #FF85B3;');
    expect(css).toContain('filter: blur(18px);');

    const manifest = JSON.parse(generateManifestJson(opts));
    expect(manifest.name).toBe('hero-photo');
    expect(manifest.placeholder.blurhash).toBe('L6PZfSi_.AyE_3t7t7R**0o#DgR4');
    expect(manifest.placeholder.dominantColor).toBe('#FF85B3');
    expect(manifest.variants).toHaveLength(4);
  });
});
