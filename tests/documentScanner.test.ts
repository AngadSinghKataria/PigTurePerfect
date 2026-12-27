import { describe, it, expect } from 'vitest';
import type { RawBitmap } from '@/lib/engines/resample';
import {
  applyBradleyReceiptBw,
  applyMagicDocumentColor,
  applyWhiteboardClean,
  buildMultiPagePdf,
  detectDocumentQuad,
  estimateQuadOutputSize,
  flattenAndEnhanceDocument,
} from '@/lib/engines/documentScanner';

function makeBitmap(width: number, height: number, fill: (x: number, y: number) => [number, number, number, number]): RawBitmap {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const p = (y * width + x) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }
  }
  return { width, height, data };
}

describe('documentScanner engine', () => {
  it('estimates natural aspect ratios and honors presets (A4, Receipt, Whiteboard 16:9, Business Card)', () => {
    // Wide whiteboard trapezoid (~16:9)
    const wideQuad = [
      { x: 140, y: 120 },
      { x: 860, y: 100 },
      { x: 900, y: 510 },
      { x: 100, y: 490 },
    ] as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number }
    ];

    const autoWide = estimateQuadOutputSize(1000, 650, wideQuad, 'auto', 1200);
    expect(autoWide.width).toBeGreaterThan(autoWide.height);
    expect(autoWide.aspectRatio).toBeGreaterThan(1.4);
    expect(autoWide.aspectRatio).toBeLessThan(2.5);

    const wb = estimateQuadOutputSize(1000, 650, wideQuad, 'whiteboard', 1200);
    expect(wb.aspectRatio).toBeCloseTo(16 / 9, 1);

    const receipt = estimateQuadOutputSize(1000, 650, wideQuad, 'receipt', 1200);
    expect(receipt.height).toBeGreaterThan(receipt.width);
    expect(receipt.aspectRatio).toBeCloseTo(0.44, 1);

    // Tall portrait quad with A4 preset stays portrait (~0.707)
    const tallQuad = [
      { x: 250, y: 60 },
      { x: 750, y: 80 },
      { x: 780, y: 820 },
      { x: 220, y: 800 },
    ] as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number }
    ];
    const a4 = estimateQuadOutputSize(1000, 900, tallQuad, 'a4', 1200);
    expect(a4.aspectRatio).toBeCloseTo(210 / 297, 1);
  });

  it('auto-detects a high-contrast white document sheet on a dark desk backdrop', () => {
    const w = 240;
    const h = 180;
    // White rectangle from x=[48..192] (0.20..0.80), y=[27..153] (0.15..0.85) on dark brown desk
    const bmp = makeBitmap(w, h, (x, y) => {
      if (x >= 48 && x <= 192 && y >= 27 && y <= 153) {
        return [242, 240, 234, 255];
      }
      return [54, 36, 26, 255];
    });

    const detected = detectDocumentQuad(bmp);
    expect(detected.confidence).toBe('high');
    expect(detected.corners[0].x).toBeCloseTo(0.2, 1);
    expect(detected.corners[0].y).toBeCloseTo(0.15, 1);
    expect(detected.corners[2].x).toBeCloseTo(0.8, 1);
    expect(detected.corners[2].y).toBeCloseTo(0.85, 1);
  });

  it('Whiteboard Clean flattens heavy illumination shadow gradients while keeping colored marker ink vivid', () => {
    const w = 160;
    const h = 100;
    // Left side shadowed (~130), right side bright (~235), plus a blue marker stripe in the middle
    const bmp = makeBitmap(w, h, (x, y) => {
      const bg = Math.round(130 + (x / (w - 1)) * 105);
      // Blue marker line at y=48..52, x=30..130
      if (y >= 48 && y <= 52 && x >= 30 && x <= 130) {
        return [Math.round(bg * 0.12), Math.round(bg * 0.35), Math.min(255, Math.round(bg * 0.98)), 255];
      }
      return [bg, bg - 4, bg - 10, 255];
    });

    const cleaned = applyWhiteboardClean(bmp, 0.75);
    const px = (x: number, y: number) => {
      const p = (y * w + x) * 4;
      return [cleaned.data[p], cleaned.data[p + 1], cleaned.data[p + 2]];
    };

    // Both left (previously dark shadow 130) and right (previously 235) board areas become clean white!
    const leftBoard = px(15, 15);
    const rightBoard = px(145, 15);
    expect(leftBoard[0]).toBeGreaterThan(240);
    expect(rightBoard[0]).toBeGreaterThan(240);

    // Blue marker stroke remains vividly blue (B >> R)
    const blueInk = px(80, 50);
    expect(blueInk[2]).toBeGreaterThan(blueInk[0] + 90);
    expect(blueInk[0]).toBeLessThan(110);
  });

  it('Bradley local adaptive thresholding turns shadowed receipt text into crisp black ink on #FFFFFF', () => {
    const w = 120;
    const h = 100;
    // Uneven shadowed receipt paper (left=120, right=235) with dark printed bars on both sides
    const bmp = makeBitmap(w, h, (x, y) => {
      const paper = Math.round(120 + (x / (w - 1)) * 115);
      const isLeftText = x >= 22 && x <= 26 && y >= 25 && y <= 75;
      const isRightText = x >= 92 && x <= 96 && y >= 25 && y <= 75;
      if (isLeftText || isRightText) {
        const ink = Math.max(10, paper - 65);
        return [ink, ink, ink, 255];
      }
      return [paper, paper, paper, 255];
    });

    const bw = applyBradleyReceiptBw(bmp, 0.7);
    const at = (x: number, y: number) => bw.data[(y * w + x) * 4];

    // Paper on both dark-shadowed left and bright right becomes spotless 255 white
    expect(at(10, 50)).toBe(255);
    expect(at(110, 50)).toBe(255);
    // Text strokes on BOTH shadowed left and bright right become crisp black
    expect(at(24, 50)).toBeLessThan(40);
    expect(at(94, 50)).toBeLessThan(40);
  });

  it('runs end-to-end flattenAndEnhanceDocument and Magic Color cleanly, and builds a valid multi-page PDF', () => {
    const bmp = makeBitmap(160, 120, (x, y) => [
      Math.min(255, 160 + Math.round((x / 160) * 60)),
      Math.min(255, 155 + Math.round((y / 120) * 60)),
      150,
      255,
    ]);

    const res = flattenAndEnhanceDocument(
      bmp,
      [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.12 },
        { x: 0.88, y: 0.88 },
        { x: 0.12, y: 0.9 },
      ],
      { preset: 'auto', mode: 'magic-color', strength: 0.65, maxSide: 320 }
    );
    expect(res.width).toBeGreaterThanOrEqual(64);
    expect(res.height).toBeGreaterThanOrEqual(64);
    expect(res.bitmap.data.length).toBe(res.width * res.height * 4);

    const magic = applyMagicDocumentColor(bmp, 0.65);
    expect(magic.width).toBe(160);

    // 1x1 white PNG data URI for jsPDF multi-page test
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
    const pdfBytes = buildMultiPagePdf([
      { dataUrl: tinyPng, width: 800, height: 1000, imageType: 'PNG' },
      { dataUrl: tinyPng, width: 1200, height: 675, imageType: 'PNG' },
    ]);
    const pdfHeader = new TextDecoder().decode(pdfBytes.subarray(0, 5));
    expect(pdfHeader).toBe('%PDF-');
    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    expect(pdfText).toContain('/Count 2');
  });
});
