import { describe, it, expect } from 'vitest';
import {
  ID_EXAM_PRESETS,
  getPresetById,
  physicalSpecToPixels,
  patchJpegDpi,
  readJpegDpi,
  padJpegToMinBytes,
  encodeJpegInKbRange,
  cleanSignatureBitmap,
  computePrintSheetLayout,
  buildPrintSheetPdf,
} from '../src/lib/engines/idExamPhoto';
import type { RawBitmap } from '../src/lib/engines/resample';

/** Builds a minimal valid JPEG byte buffer (SOI + optional JFIF APP0 + SOS + payload + EOI). */
function makeSyntheticJpeg(payloadLen: number, includeApp0 = true, initialDpi = 72): Uint8Array {
  const soi = [0xff, 0xd8];
  const app0 = includeApp0
    ? [
        0xff, 0xe0, 0x00, 0x10,
        0x4a, 0x46, 0x49, 0x46, 0x00,
        0x01, 0x01, 0x01,
        (initialDpi >> 8) & 0xff, initialDpi & 0xff,
        (initialDpi >> 8) & 0xff, initialDpi & 0xff,
        0x00, 0x00,
      ]
    : [];
  const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00];
  const eoi = [0xff, 0xd9];

  const total = soi.length + app0.length + sos.length + payloadLen + eoi.length;
  const out = new Uint8Array(total);
  let pos = 0;
  out.set(soi, pos);
  pos += soi.length;
  if (app0.length) {
    out.set(app0, pos);
    pos += app0.length;
  }
  out.set(sos, pos);
  pos += sos.length;
  out.fill(0x55, pos, pos + payloadLen);
  pos += payloadLen;
  out.set(eoi, pos);
  return out;
}

describe('idExamPhoto engine', () => {
  it('contains verified India exam/ID and global passport presets', () => {
    const ids = ID_EXAM_PRESETS.map((p) => p.id);
    expect(ids).toContain('upsc-photo');
    expect(ids).toContain('ssc-photo');
    expect(ids).toContain('ssc-signature');
    expect(ids).toContain('neet-jee-photo');
    expect(ids).toContain('neet-postcard');
    expect(ids).toContain('neet-jee-signature');
    expect(ids).toContain('gate-photo');
    expect(ids).toContain('ibps-sbi-photo');
    expect(ids).toContain('ibps-sbi-signature');
    expect(ids).toContain('pan-photo');
    expect(ids).toContain('passport-seva');
    expect(ids).toContain('us-passport');
    expect(ids).toContain('uk-eu-schengen');
    expect(ids).toContain('canada-passport');
    expect(ids).toContain('japan-passport');
    expect(ids).toContain('china-visa');
    expect(ids).toContain('custom');
    expect(getPresetById('us-passport').dpi).toBe(300);
  });

  it('converts mm, inches, and px physical specs to exact pixels accurately', () => {
    // US 2x2 in @ 300 DPI = 600x600 px
    const us = physicalSpecToPixels(2, 2, 'in', 300);
    expect(us.widthPx).toBe(600);
    expect(us.heightPx).toBe(600);
    expect(us.widthMm).toBeCloseTo(50.8, 1);

    // UK/EU 35x45 mm @ 300 DPI = 413x531 px
    const eu = physicalSpecToPixels(35, 45, 'mm', 300);
    expect(eu.widthPx).toBe(413);
    expect(eu.heightPx).toBe(531);

    // SSC 35x45 mm @ 200 DPI = 276x354 px
    const ssc = physicalSpecToPixels(35, 45, 'mm', 200);
    expect(ssc.widthPx).toBe(276);
    expect(ssc.heightPx).toBe(354);

    // Pixel preset passthrough
    const px = physicalSpecToPixels(200, 230, 'px', 200);
    expect(px.widthPx).toBe(200);
    expect(px.heightPx).toBe(230);
  });

  it('patches JFIF APP0 DPI bytes in-place and inserts APP0 when missing', () => {
    const withApp0 = makeSyntheticJpeg(256, true, 72);
    expect(readJpegDpi(withApp0)?.xDpi).toBe(72);

    const patched300 = patchJpegDpi(withApp0, 300);
    expect(readJpegDpi(patched300)).toEqual({ xDpi: 300, yDpi: 300, units: 1 });
    expect(patched300.byteLength).toBe(withApp0.byteLength);

    const patched200 = patchJpegDpi(withApp0, 200);
    expect(readJpegDpi(patched200)).toEqual({ xDpi: 200, yDpi: 200, units: 1 });

    // Without APP0 segment — inserts valid JFIF APP0 right after SOI
    const noApp0 = makeSyntheticJpeg(256, false);
    expect(readJpegDpi(noApp0)).toBeNull();
    const inserted = patchJpegDpi(noApp0, 300);
    expect(readJpegDpi(inserted)).toEqual({ xDpi: 300, yDpi: 300, units: 1 });
    expect(inserted.byteLength).toBe(noApp0.byteLength + 18);
  });

  it('pads small JPEGs cleanly with COM segments while keeping valid SOI/APP0/EOI structure', () => {
    const small = patchJpegDpi(makeSyntheticJpeg(4000, true, 72), 200);
    const padded = padJpegToMinBytes(small, 20 * 1024);
    expect(padded.byteLength).toBeGreaterThanOrEqual(20 * 1024);
    expect(padded[0]).toBe(0xff);
    expect(padded[1]).toBe(0xd8);
    expect(padded[padded.byteLength - 2]).toBe(0xff);
    expect(padded[padded.byteLength - 1]).toBe(0xd9);
    // DPI header must remain intact after padding
    expect(readJpegDpi(padded)).toEqual({ xDpi: 200, yDpi: 200, units: 1 });
  });

  it('solves [minKB, maxKB] range via binary search and pads safely when Q=98 is still below minKB', async () => {
    // Case A: Large image that must shrink under maxKB=50 (stays >= 20 KB)
    const shrunk = await encodeJpegInKbRange({
      minKB: 20,
      maxKB: 50,
      dpi: 200,
      encodeAtQuality: async (q) => {
        // Monotonic synthetic encoder: q=0.15 -> 15 KB, q=0.98 -> 120 KB
        const payload = Math.round((10 + q * 110) * 1024);
        return makeSyntheticJpeg(payload, true, 72);
      },
    });
    expect(shrunk.inRange).toBe(true);
    expect(shrunk.padded).toBe(false);
    expect(shrunk.sizeBytes).toBeGreaterThanOrEqual(20 * 1024);
    expect(shrunk.sizeBytes).toBeLessThanOrEqual(50 * 1024);
    expect(readJpegDpi(shrunk.bytes)?.xDpi).toBe(200);

    // Case B: Clean simple photo where even Q=0.98 is only 12 KB, below strict 20 KB floor
    const floored = await encodeJpegInKbRange({
      minKB: 20,
      maxKB: 50,
      dpi: 300,
      encodeAtQuality: async (q) => {
        const payload = Math.round((4 + q * 8) * 1024);
        return makeSyntheticJpeg(payload, true, 72);
      },
    });
    expect(floored.inRange).toBe(true);
    expect(floored.padded).toBe(true);
    expect(floored.sizeBytes).toBeGreaterThanOrEqual(20 * 1024);
    expect(floored.sizeBytes).toBeLessThanOrEqual(50 * 1024);
    expect(readJpegDpi(floored.bytes)?.xDpi).toBe(300);
  });

  it('cleans off-white signature paper to pure #FFFFFF while darkening ink strokes', () => {
    const w = 40;
    const h = 20;
    const data = new Uint8ClampedArray(w * h * 4);
    // Fill grayish paper (218, 214, 206) and draw a dark stroke at y=10
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const isInk = y === 10 && x >= 8 && x <= 32;
        data[i] = isInk ? 70 : 218;
        data[i + 1] = isInk ? 72 : 214;
        data[i + 2] = isInk ? 85 : 206;
        data[i + 3] = 255;
      }
    }
    const bmp: RawBitmap = { width: w, height: h, data };
    const cleaned = cleanSignatureBitmap(bmp, { whiteLift: 70, inkDarkness: 80, inkTone: 'black' });

    // Corner paper pixel should be pure #FFFFFF
    expect(cleaned.data[0]).toBe(255);
    expect(cleaned.data[1]).toBe(255);
    expect(cleaned.data[2]).toBe(255);

    // Ink pixel should be significantly darkened
    const inkIdx = (10 * w + 15) * 4;
    expect(cleaned.data[inkIdx]).toBeLessThan(65);
    expect(cleaned.data[inkIdx + 1]).toBeLessThan(65);
    expect(cleaned.data[inkIdx + 2]).toBeLessThan(65);
  });

  it('computes non-clipping 4x6 and A4 printable photo sheet layouts and valid PDF output', () => {
    // 35x45 mm on 4x6 in (152.4 x 101.6 mm landscape) should fit 8 copies (4x2) with zero clipping
    const sheet4x6 = computePrintSheetLayout({
      photoWidthMm: 35,
      photoHeightMm: 45,
      sheet: '4x6',
      dpi: 300,
    });
    expect(sheet4x6.totalCopies).toBeGreaterThanOrEqual(6);
    for (const p of sheet4x6.placements) {
      expect(p.xMm).toBeGreaterThanOrEqual(0);
      expect(p.yMm).toBeGreaterThanOrEqual(0);
      expect(p.xMm + p.widthMm).toBeLessThanOrEqual(sheet4x6.sheetWidthMm + 0.01);
      expect(p.yMm + p.heightMm).toBeLessThanOrEqual(sheet4x6.sheetHeightMm + 0.01);
      expect(p.xPx + p.widthPx).toBeLessThanOrEqual(sheet4x6.sheetWidthPx + 1);
      expect(p.yPx + p.heightPx).toBeLessThanOrEqual(sheet4x6.sheetHeightPx + 1);
    }

    // US 2x2 in (50.8 x 50.8 mm) on A4 should fit cleanly with maxCopies=8
    const sheetA4 = computePrintSheetLayout({
      photoWidthMm: 50.8,
      photoHeightMm: 50.8,
      sheet: 'a4',
      dpi: 300,
      maxCopies: 8,
    });
    expect(sheetA4.totalCopies).toBe(8);
    for (const p of sheetA4.placements) {
      expect(p.xMm + p.widthMm).toBeLessThanOrEqual(sheetA4.sheetWidthMm + 0.01);
      expect(p.yMm + p.heightMm).toBeLessThanOrEqual(sheetA4.sheetHeightMm + 0.01);
    }

    // Verify jsPDF export starts with valid %PDF header
    // Tiny 1x1 white PNG data URL
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
    const pdfBytes = buildPrintSheetPdf(tinyPng, sheet4x6, 'PNG');
    const pdfHeader = new TextDecoder().decode(pdfBytes.subarray(0, 5));
    expect(pdfHeader).toBe('%PDF-');
  });
});
