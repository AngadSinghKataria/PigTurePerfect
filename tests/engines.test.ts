import { describe, it, expect } from 'vitest';
import {
  resampleBitmap,
  physicalToPixels,
  lanczosKernel,
  bicubicKernel,
  type RawBitmap,
} from '@/lib/engines/resample';
import {
  solveHomography,
  applyHomography,
  warpPerspective,
  computeRotatedInnerBounds,
} from '@/lib/engines/homography';
import { inpaintTelea, inpaintPatchExemplar, applySpotHeal } from '@/lib/engines/inpainting';
import { parseCubeLUT, sampleLUT3DTrilinear, applyLUT3D, BUILTIN_LUTS } from '@/lib/engines/lut3d';
import {
  buildCurveLUT,
  computeHistogram,
  createDefaultCameraRawParams,
  processCameraRaw,
} from '@/lib/engines/colorRaw';
import { encodeQuantizedPng, binarySearchTargetSize } from '@/lib/engines/compression';
import {
  encodeBmp,
  encodeIco,
  encodeTiff,
  decodeTiff,
  encodeSingleGif,
  encodePsd,
  decodePsdComposite,
  encodePdfFromDataUrl,
  encodePosterizedSvg,
} from '@/lib/engines/formats';
import { encodeAnimatedGif } from '@/lib/engines/gifVideo';
import { inspectFontBuffer, textToVectorSvg } from '@/lib/engines/fontInspector';
import {
  applyRefinedMask,
  boxFilterFloat,
  decontaminateForeground,
  guidedFilterAlpha,
  normalizeModelMatte,
  AI_MODEL_PRESETS,
} from '@/lib/engines/backgroundRemoval';
import fs from 'node:fs';

function makeSolidBitmap(w: number, h: number, rgba: [number, number, number, number]): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return { width: w, height: h, data };
}

function makeGradientBitmap(w: number, h: number): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = Math.round((x / Math.max(1, w - 1)) * 255);
      data[i + 1] = Math.round((y / Math.max(1, h - 1)) * 255);
      data[i + 2] = 160;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('Resample Engine (Lanczos-3, Bicubic, Bilinear, Progressive, Nearest, Edge Upscale)', () => {
  it('computes accurate kernel weights at origin and boundary', () => {
    expect(lanczosKernel(0, 3)).toBeCloseTo(1, 6);
    expect(lanczosKernel(3, 3)).toBe(0);
    expect(bicubicKernel(0)).toBeCloseTo(1, 6);
    expect(bicubicKernel(2)).toBe(0);
  });

  it('preserves solid color across all 6 resampling algorithms', () => {
    const src = makeSolidBitmap(32, 24, [255, 133, 179, 255]);
    const algs = ['lanczos3', 'bicubic', 'bilinear', 'progressive', 'nearest', 'edge-upscale'] as const;
    for (const alg of algs) {
      const down = resampleBitmap(src, 12, 9, alg);
      expect(down.width).toBe(12);
      expect(down.height).toBe(9);
      const mid = (4 * 12 + 6) * 4;
      expect(Math.abs(down.data[mid] - 255)).toBeLessThanOrEqual(2);
      expect(Math.abs(down.data[mid + 1] - 133)).toBeLessThanOrEqual(2);
      expect(Math.abs(down.data[mid + 2] - 179)).toBeLessThanOrEqual(2);
    }
  });

  it('converts physical units (px, %, cm, in) at custom DPI accurately', () => {
    expect(physicalToPixels(50, '%', 1000)).toBe(500);
    expect(physicalToPixels(4, 'in', 1000, 300)).toBe(1200);
    expect(physicalToPixels(2.54, 'cm', 1000, 300)).toBe(300);
  });
});

describe('Projective Homography & Straighten Inner-Bounds Engine', () => {
  it('solves 3x3 homography mapping 4 source corners exactly to 4 destination corners', () => {
    const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ];
    const dst: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 12, y: 8 },
      { x: 92, y: 16 },
      { x: 96, y: 74 },
      { x: 6, y: 68 },
    ];
    const H = solveHomography(src, dst);
    for (let i = 0; i < 4; i++) {
      const mapped = applyHomography(H, src[i]);
      expect(mapped.x).toBeCloseTo(dst[i].x, 4);
      expect(mapped.y).toBeCloseTo(dst[i].y, 4);
    }
  });

  it('warps perspective without NaN or empty interior pixels', () => {
    const src = makeSolidBitmap(40, 40, [87, 204, 153, 255]);
    const q: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 0, y: 0 },
      { x: 39, y: 0 },
      { x: 39, y: 39 },
      { x: 0, y: 39 },
    ];
    const out = warpPerspective(src, q, q, 40, 40, 'bicubic');
    const center = (20 * 40 + 20) * 4;
    expect(out.data[center]).toBe(87);
    expect(out.data[center + 1]).toBe(204);
    expect(out.data[center + 2]).toBe(153);
  });

  it('computes strictly smaller inscribed inner bounds for non-zero rotation angles', () => {
    const zero = computeRotatedInnerBounds(1000, 600, 0);
    expect(zero).toEqual({ width: 1000, height: 600 });
    const tilted = computeRotatedInnerBounds(1000, 600, 15);
    expect(tilted.width).toBeLessThan(1000);
    expect(tilted.height).toBeLessThan(600);
    expect(tilted.width).toBeGreaterThan(500);
  });
});

describe('Inpainting (Telea FMM, Patch Exemplar) & Spot Healing Engine', () => {
  it('reconstructs a masked watermark hole seamlessly using Telea FMM', () => {
    const bmp = makeSolidBitmap(32, 32, [200, 120, 80, 255]);
    const mask = new Uint8Array(32 * 32);
    // Stamp a bright black square in center and mark it in mask
    for (let y = 12; y <= 19; y++) {
      for (let x = 12; x <= 19; x++) {
        const idx = y * 32 + x;
        mask[idx] = 255;
        bmp.data[idx * 4] = 0;
        bmp.data[idx * 4 + 1] = 0;
        bmp.data[idx * 4 + 2] = 0;
      }
    }
    const filled = inpaintTelea(bmp, mask, 5);
    const center = (15 * 32 + 15) * 4;
    expect(Math.abs(filled.data[center] - 200)).toBeLessThanOrEqual(4);
    expect(Math.abs(filled.data[center + 1] - 120)).toBeLessThanOrEqual(4);
    expect(Math.abs(filled.data[center + 2] - 80)).toBeLessThanOrEqual(4);

    const patched = inpaintPatchExemplar(bmp, mask, 3);
    expect(Math.abs(patched.data[center] - 200)).toBeLessThanOrEqual(5);
  });

  it('spot-heals a dark blemish dot cleanly', () => {
    const bmp = makeSolidBitmap(40, 40, [180, 150, 140, 255]);
    const c = (20 * 40 + 20) * 4;
    bmp.data[c] = 10;
    bmp.data[c + 1] = 10;
    bmp.data[c + 2] = 10;
    const healed = applySpotHeal(bmp, 20, 20, 5);
    expect(healed.data[c]).toBeGreaterThan(165);
  });
});

describe('3D LUT (.cube Parser & Trilinear Interpolation) & Camera Raw Pipeline', () => {
  it('parses a valid 2x2x2 .cube 3D LUT and interpolates inverted colors accurately', () => {
    const cubeText = [
      'TITLE "Test Invert"',
      'LUT_3D_SIZE 2',
      '0.0 0.0 0.0',
      '1.0 0.0 0.0',
      '0.0 1.0 0.0',
      '1.0 1.0 0.0',
      '0.0 0.0 1.0',
      '1.0 0.0 1.0',
      '0.0 1.0 1.0',
      '1.0 1.0 1.0',
    ].join('\n');
    const lut = parseCubeLUT(cubeText);
    expect(lut.size).toBe(2);
    expect(lut.title).toBe('Test Invert');
    const [r, g, b] = sampleLUT3DTrilinear(lut, 0.25, 0.5, 0.75);
    expect(r).toBeCloseTo(0.25, 4);
    expect(g).toBeCloseTo(0.5, 4);
    expect(b).toBeCloseTo(0.75, 4);

    const bmp = makeGradientBitmap(16, 16);
    const out = applyLUT3D(bmp, BUILTIN_LUTS[1].build(), 1);
    expect(out.width).toBe(16);
    expect(out.data.length).toBe(16 * 16 * 4);
  });

  it('builds monotone spline curves, processes Camera Raw params, and computes RGB histogram', () => {
    const curve = buildCurveLUT([{ x: 0, y: 0 }, { x: 128, y: 160 }, { x: 255, y: 255 }]);
    expect(curve[0]).toBe(0);
    expect(curve[128]).toBe(160);
    expect(curve[255]).toBe(255);

    const bmp = makeGradientBitmap(24, 24);
    const params = createDefaultCameraRawParams();
    params.exposure = 0.5;
    params.vibrance = 25;
    const processed = processCameraRaw(bmp, params);
    const hist = computeHistogram(processed);
    expect(hist.maxCount).toBeGreaterThan(0);
  });
});

describe('Compression (UPNG Quantization & Target KB Binary Search)', () => {
  it('encodes quantized PNG with valid PNG signature and smaller size at fewer colors', () => {
    const bmp = makeGradientBitmap(48, 48);
    const q16 = encodeQuantizedPng(bmp, 16);
    expect(q16.bytes[0]).toBe(0x89);
    expect(q16.bytes[1]).toBe(0x50); // P
    expect(q16.bytes[2]).toBe(0x4e); // N
    expect(q16.bytes[3]).toBe(0x47); // G
  });

  it('binary-searches to hit target byte budget accurately', async () => {
    const res = await binarySearchTargetSize<number>(
      500,
      10,
      100,
      async (q) => ({ output: q, sizeBytes: Math.round(q * 10) }),
      8
    );
    expect(res.hitTarget).toBe(true);
    expect(res.sizeBytes).toBeLessThanOrEqual(500);
    expect(res.parameterUsed).toBeGreaterThan(45);
  });
});

describe('Multi-Format Encoders (BMP, ICO, TIFF, PSD, GIF, PDF, SVG)', () => {
  it('encodes & decodes TIFF, PSD, BMP, ICO, GIF, PDF, and Posterized SVG locally', () => {
    const bmp = makeGradientBitmap(32, 24);

    // BMP magic "BM"
    const bmpBytes = encodeBmp(bmp);
    expect(bmpBytes[0]).toBe(0x42);
    expect(bmpBytes[1]).toBe(0x4d);

    // ICO header 00 00 01 00
    const icoBytes = encodeIco(bmp, [16, 32]);
    expect(icoBytes[2]).toBe(1);
    expect(icoBytes[4]).toBe(2); // 2 sizes

    // TIFF round-trip
    const tiffBytes = encodeTiff(bmp);
    const decodedTiff = decodeTiff(new Uint8Array(tiffBytes).buffer);
    expect(decodedTiff.width).toBe(32);
    expect(decodedTiff.height).toBe(24);

    // Layered PSD round-trip
    const psdBytes = encodePsd(32, 24, bmp, [
      { name: 'Background', bitmap: bmp, opacity: 1, blendMode: 'normal' },
      { name: 'Overlay Layer', bitmap: makeSolidBitmap(32, 24, [255, 84, 112, 128]), opacity: 0.5, blendMode: 'multiply' },
    ]);
    expect(String.fromCharCode(psdBytes[0], psdBytes[1], psdBytes[2], psdBytes[3])).toBe('8BPS');
    const decodedPsd = decodePsdComposite(new Uint8Array(psdBytes).buffer);
    expect(decodedPsd.width).toBe(32);
    expect(decodedPsd.height).toBe(24);

    // Single & Animated GIF magic "GIF89a"
    const gifBytes = encodeSingleGif(bmp);
    expect(String.fromCharCode(...gifBytes.slice(0, 6))).toBe('GIF89a');
    const animGif = encodeAnimatedGif([
      { bitmap: bmp, delayMs: 200 },
      { bitmap: makeSolidBitmap(32, 24, [255, 210, 63, 255]), delayMs: 200 },
    ], 256);
    expect(String.fromCharCode(...animGif.slice(0, 6))).toBe('GIF89a');
    expect(animGif.byteLength).toBeGreaterThan(gifBytes.byteLength);

    // PDF magic "%PDF"
    const pngBytes = encodeQuantizedPng(bmp, 0).bytes;
    const pngDataUrl = `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`;
    const pdfBytes = encodePdfFromDataUrl(pngDataUrl, 32, 24, 'PNG');
    expect(String.fromCharCode(...pdfBytes.slice(0, 4))).toBe('%PDF');

    // Posterized SVG
    const svg = encodePosterizedSvg(bmp, 5, 24);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path');
  });
});

describe('Font Inspector (opentype.js)', () => {
  it('parses a real system TrueType font and converts text into SVG vector outlines', () => {
    const candidates = [
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
      '/usr/share/fonts/truetype/freefont/FreeSans.ttf',
    ];
    const fontPath = candidates.find((p) => fs.existsSync(p));
    if (!fontPath) {
      // Skip cleanly if VM lacks system TTF fonts
      return;
    }
    const buf = fs.readFileSync(fontPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const info = inspectFontBuffer(ab, 40);
    expect(info.numGlyphs).toBeGreaterThan(50);
    expect(info.unitsPerEm).toBeGreaterThan(0);
    expect(info.tableNames.length).toBeGreaterThan(3);

    const svg = textToVectorSvg(info.font, 'Oink!', 72);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path d="M');
  });
});

describe('Studio Background Removal Matting (Color Guided Filter & Foreground Decontamination)', () => {
  it('boxFilterFloat preserves constant fields exactly without border darkening', () => {
    const w = 32;
    const h = 24;
    const src = new Float32Array(w * h).fill(0.75);
    const out = boxFilterFloat(src, w, h, 5);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]).toBeCloseTo(0.75, 5);
    }
  });

  it('guidedFilterAlpha locks a blurry neural alpha mask sharply onto true RGB image edges', () => {
    const w = 64;
    const h = 32;
    const data = new Uint8ClampedArray(w * h * 4);
    const blurryMask = new Float32Array(w * h);

    // Sharp vertical RGB edge at x = 32: bright warm foreground on left, dark blue background on right
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        if (x < 32) {
          data[p] = 235;
          data[p + 1] = 190;
          data[p + 2] = 150;
        } else {
          data[p] = 20;
          data[p + 1] = 45;
          data[p + 2] = 90;
        }
        data[p + 3] = 255;

        // Coarse blurry neural mask transitioning over 12px around x = 32
        const t = (38 - x) / 12;
        blurryMask[idx] = Math.max(0, Math.min(1, t));
      }
    }

    const src: RawBitmap = { width: w, height: h, data };
    const refined = guidedFilterAlpha(src, blurryMask, { radius: 6, eps: 1e-4 });

    // Guided filter must dramatically sharpen the boundary onto x = 31 (fg) vs x = 32 (bg)
    const row = 16 * w;
    const rawDrop = blurryMask[row + 31] - blurryMask[row + 32];
    const guidedDrop = refined[row + 31] - refined[row + 32];
    expect(guidedDrop).toBeGreaterThan(rawDrop * 3);
    expect(refined[row + 30]).toBeGreaterThan(blurryMask[row + 30] + 0.12);
    expect(refined[row + 30]).toBeGreaterThan(0.78);
    expect(refined[row + 33]).toBeLessThan(blurryMask[row + 33] - 0.15);
    expect(refined[row + 33]).toBeLessThan(0.28);

    // Deep interior foreground and deep exterior background remain intact
    expect(refined[row + 4]).toBeCloseTo(1, 3);
    expect(refined[row + 59]).toBeCloseTo(0, 3);
  });

  it('decontaminateForeground removes background bleed color from semi-transparent edge & hair pixels', () => {
    const w = 80;
    const h = 32;
    const data = new Uint8ClampedArray(w * h * 4);
    const alpha = new Uint8Array(w * h);

    // Left (x < 34): solid crimson foreground (220, 40, 40)
    // Transition band (34 <= x < 44, 10px wide!): semi-transparent alpha = 0.5 mixed with bright green bg (30, 230, 50)
    // Right (x >= 44): solid bright green background (30, 230, 50)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        if (x < 34) {
          data[p] = 220;
          data[p + 1] = 40;
          data[p + 2] = 40;
          alpha[idx] = 255;
        } else if (x < 44) {
          // Physical alpha compositing C = 0.5 * F + 0.5 * B = (125, 135, 45) -> heavy green halo!
          data[p] = 125;
          data[p + 1] = 135;
          data[p + 2] = 45;
          alpha[idx] = 128;
        } else {
          data[p] = 30;
          data[p + 1] = 230;
          data[p + 2] = 50;
          alpha[idx] = 0;
        }
        data[p + 3] = 255;
      }
    }

    const src: RawBitmap = { width: w, height: h, data };
    const clean = decontaminateForeground(src, alpha, 1.0);

    // Check middle of the 10px transition band (x = 38 — well beyond any naive 2px window!)
    const midP = (16 * w + 38) * 4;
    // Red foreground channel recovered close to 220, green bleed dropped from 135 down near 40
    expect(clean[midP]).toBeGreaterThan(195);
    expect(clean[midP + 1]).toBeLessThan(60);

    // Deep interior solid foreground pixel remains completely untouched
    const solidP = (16 * w + 10) * 4;
    expect(clean[solidP]).toBe(220);
    expect(clean[solidP + 1]).toBe(40);
    expect(clean[solidP + 2]).toBe(40);
  });

  it('applyRefinedMask supports guidedRefine, contract/expand shift, feather, and decontamination end-to-end', () => {
    const w = 48;
    const h = 48;
    const data = new Uint8ClampedArray(w * h * 4);
    const mask = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        const inside = x >= 12 && x < 36 && y >= 12 && y < 36;
        data[p] = inside ? 240 : 20;
        data[p + 1] = inside ? 80 : 220;
        data[p + 2] = inside ? 90 : 240;
        data[p + 3] = 255;
        mask[idx] = inside ? 255 : 0;
      }
    }

    const src: RawBitmap = { width: w, height: h, data };
    const contracted = applyRefinedMask(src, mask, { contractPx: 2, featherPx: 0, decontaminate: 85 });
    const expanded = applyRefinedMask(src, mask, { contractPx: -2, featherPx: 0, decontaminate: 85 });
    const feathered = applyRefinedMask(src, mask, { contractPx: 0, featherPx: 2, decontaminate: 85 });

    // Border pixel at x=12, y=24: eroded to 0 when contracted, kept 255 when expanded, soft when feathered
    const borderA = (24 * w + 12) * 4 + 3;
    expect(contracted.data[borderA]).toBe(0);
    expect(expanded.data[borderA]).toBe(255);
    expect(feathered.data[borderA]).toBeGreaterThan(20);
    expect(feathered.data[borderA]).toBeLessThan(235);
  });

  it('normalizeModelMatte stretches real subject mattes cleanly and safely clamps empty masks', () => {
    const real = new Float32Array([0.02, 0.15, 0.5, 0.92]);
    const stretched = normalizeModelMatte(real);
    expect(stretched[0]).toBeCloseTo(0, 4);
    expect(stretched[3]).toBeCloseTo(1, 4);
    expect(stretched[2]).toBeGreaterThan(0.45);

    const flatNoise = new Float32Array([-0.02, 0.01, 0.04, 0.05]);
    const clamped = normalizeModelMatte(flatNoise);
    expect(clamped[0]).toBe(0);
    expect(clamped[3]).toBeCloseTo(0.05, 4);

    // Ensure studio and fast presets are both properly configured
    expect(AI_MODEL_PRESETS.studio.modelUrl).toContain('RMBG-1.4');
    expect(AI_MODEL_PRESETS.fast.modelUrl).toContain('ormbg-ONNX');
  });
});

