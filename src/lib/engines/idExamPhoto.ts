import { jsPDF } from 'jspdf';
import type { RawBitmap } from './resample';
import { binarySearchTargetSize } from './compression';

export type DimensionUnit = 'mm' | 'in' | 'px';
export type PresetGroup = 'india-exams' | 'india-id' | 'global-passport' | 'custom';
export type PhotoKind = 'photo' | 'signature';
export type PrintSheetKey = '4x6' | 'a4';

export interface BiometricGuides {
  /** Fraction from top of frame for top of head (e.g. 0.08 = 8% from top) */
  headTopMin: number;
  headTopMax: number;
  /** Fraction from top of frame for chin bottom */
  chinMin: number;
  chinMax: number;
  /** Ideal eye line fraction from top of frame */
  eyeLineMin: number;
  eyeLineMax: number;
}

export interface IdExamPreset {
  id: string;
  name: string;
  shortLabel: string;
  group: PresetGroup;
  kind: PhotoKind;
  countryOrExam: string;
  width: number;
  height: number;
  unit: DimensionUnit;
  dpi: number;
  minKB: number;
  maxKB: number;
  backgroundHex: string;
  supportsNameDate: boolean;
  notes: string;
  guides?: BiometricGuides;
}

const STANDARD_PORTRAIT_GUIDES: BiometricGuides = {
  headTopMin: 0.07,
  headTopMax: 0.14,
  chinMin: 0.72,
  chinMax: 0.84,
  eyeLineMin: 0.36,
  eyeLineMax: 0.46,
};

const US_SQUARE_GUIDES: BiometricGuides = {
  headTopMin: 0.08,
  headTopMax: 0.16,
  chinMin: 0.68,
  chinMax: 0.82,
  eyeLineMin: 0.31,
  eyeLineMax: 0.44,
};

const CANADA_GUIDES: BiometricGuides = {
  headTopMin: 0.14,
  headTopMax: 0.22,
  chinMin: 0.62,
  chinMax: 0.73,
  eyeLineMin: 0.38,
  eyeLineMax: 0.48,
};

export const ID_EXAM_PRESETS: IdExamPreset[] = [
  // India Exams
  {
    id: 'upsc-photo',
    name: 'UPSC Photo (CSE / NDA / CDS)',
    shortLabel: 'UPSC Photo',
    group: 'india-exams',
    kind: 'photo',
    countryOrExam: 'India • UPSC',
    width: 500,
    height: 500,
    unit: 'px',
    dpi: 200,
    minKB: 20,
    maxKB: 300,
    backgroundHex: '#FFFFFF',
    supportsNameDate: true,
    notes: 'Square 350–1000 px, 20–300 KB JPG, plain white background. Name + Date optional.',
    guides: US_SQUARE_GUIDES,
  },
  {
    id: 'ssc-photo',
    name: 'SSC Photo (CGL / CHSL / MTS / GD)',
    shortLabel: 'SSC Photo',
    group: 'india-exams',
    kind: 'photo',
    countryOrExam: 'India • SSC',
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 200,
    minKB: 20,
    maxKB: 50,
    backgroundHex: '#FFFFFF',
    supportsNameDate: true,
    notes: '3.5 × 4.5 cm @ 200 DPI, strictly 20–50 KB JPG, front-facing without cap or glasses.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'ssc-signature',
    name: 'SSC Signature',
    shortLabel: 'SSC Sign',
    group: 'india-exams',
    kind: 'signature',
    countryOrExam: 'India • SSC',
    width: 40,
    height: 20,
    unit: 'mm',
    dpi: 200,
    minKB: 10,
    maxKB: 20,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '4.0 × 2.0 cm @ 200 DPI, strictly 10–20 KB JPG, black/dark ink on pure white paper.',
  },
  {
    id: 'neet-jee-photo',
    name: 'NEET UG / JEE Main Passport Photo',
    shortLabel: 'NEET / JEE Photo',
    group: 'india-exams',
    kind: 'photo',
    countryOrExam: 'India • NTA',
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 200,
    minKB: 10,
    maxKB: 200,
    backgroundHex: '#FFFFFF',
    supportsNameDate: true,
    notes: '35 × 45 mm @ 200 DPI, 10–200 KB JPG, 80% face coverage, white background + optional Name/DOP strip.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'neet-postcard',
    name: 'NEET UG Postcard Photo (4×6 in)',
    shortLabel: 'NEET Postcard',
    group: 'india-exams',
    kind: 'photo',
    countryOrExam: 'India • NTA',
    width: 4,
    height: 6,
    unit: 'in',
    dpi: 200,
    minKB: 10,
    maxKB: 200,
    backgroundHex: '#FFFFFF',
    supportsNameDate: true,
    notes: '4 × 6 in @ 200 DPI (800 × 1200 px), 10–200 KB JPG, white background with optional Name + DOP strip.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'neet-jee-signature',
    name: 'NEET UG / JEE Main Signature',
    shortLabel: 'NEET / JEE Sign',
    group: 'india-exams',
    kind: 'signature',
    countryOrExam: 'India • NTA',
    width: 35,
    height: 15,
    unit: 'mm',
    dpi: 200,
    minKB: 4,
    maxKB: 30,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '35 × 15 mm @ 200 DPI, 4–30 KB JPG, running handwriting in black ink on white paper.',
  },
  {
    id: 'gate-photo',
    name: 'GATE Exam Photo',
    shortLabel: 'GATE Photo',
    group: 'india-exams',
    kind: 'photo',
    countryOrExam: 'India • GATE',
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 300,
    minKB: 5,
    maxKB: 200,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '35 × 45 mm @ 300 DPI (413 × 531 px), 5–200 KB JPG, plain white backdrop.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'gate-signature',
    name: 'GATE Exam Signature',
    shortLabel: 'GATE Sign',
    group: 'india-exams',
    kind: 'signature',
    countryOrExam: 'India • GATE',
    width: 70,
    height: 20,
    unit: 'mm',
    dpi: 200,
    minKB: 3,
    maxKB: 30,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '70 × 20 mm @ 200 DPI, 3–30 KB JPG, black/dark-blue pen on clean white background.',
  },
  {
    id: 'ibps-sbi-photo',
    name: 'IBPS / SBI Bank Exam Photo',
    shortLabel: 'IBPS / SBI Photo',
    group: 'india-exams',
    kind: 'photo',
    countryOrExam: 'India • Banking',
    width: 200,
    height: 230,
    unit: 'px',
    dpi: 200,
    minKB: 20,
    maxKB: 50,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '200 × 230 px @ 200 DPI, strictly 20–50 KB JPG, light/white background.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'ibps-sbi-signature',
    name: 'IBPS / SBI Signature',
    shortLabel: 'IBPS / SBI Sign',
    group: 'india-exams',
    kind: 'signature',
    countryOrExam: 'India • Banking',
    width: 140,
    height: 60,
    unit: 'px',
    dpi: 200,
    minKB: 10,
    maxKB: 20,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '140 × 60 px @ 200 DPI, strictly 10–20 KB JPG, black ink on white paper.',
  },
  // India IDs
  {
    id: 'pan-photo',
    name: 'PAN Card Photo (NSDL / UTIITSL)',
    shortLabel: 'PAN Card',
    group: 'india-id',
    kind: 'photo',
    countryOrExam: 'India • PAN',
    width: 25,
    height: 35,
    unit: 'mm',
    dpi: 200,
    minKB: 10,
    maxKB: 50,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '2.5 × 3.5 cm @ 200 DPI, max 50 KB JPG, clear white background.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'passport-seva',
    name: 'India Passport Seva (2×2 in)',
    shortLabel: 'Passport Seva',
    group: 'india-id',
    kind: 'photo',
    countryOrExam: 'India • Passport',
    width: 2,
    height: 2,
    unit: 'in',
    dpi: 300,
    minKB: 20,
    maxKB: 300,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '2 × 2 in (51 × 51 mm) @ 300 DPI (600 × 600 px), plain white background, no shadows.',
    guides: US_SQUARE_GUIDES,
  },
  // Global Passports & Visas
  {
    id: 'us-passport',
    name: 'US Passport & Visa (2×2 in / DS-160)',
    shortLabel: 'US 2×2 in',
    group: 'global-passport',
    kind: 'photo',
    countryOrExam: 'United States',
    width: 2,
    height: 2,
    unit: 'in',
    dpi: 300,
    minKB: 20,
    maxKB: 240,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '2 × 2 in @ 300 DPI (600 × 600 px), <= 240 KB JPG, head 50–69% of height, eyes 56–69% from bottom.',
    guides: US_SQUARE_GUIDES,
  },
  {
    id: 'uk-eu-schengen',
    name: 'UK / EU / Schengen / Australia Passport',
    shortLabel: 'UK / EU / AU',
    group: 'global-passport',
    kind: 'photo',
    countryOrExam: 'UK / EU / AU',
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 300,
    minKB: 20,
    maxKB: 300,
    backgroundHex: '#F7F7F7',
    supportsNameDate: false,
    notes: '35 × 45 mm @ 300 DPI (413 × 531 px), neutral light gray/white background, head 70–80% of frame.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'canada-passport',
    name: 'Canada Passport & Visa (50×70 mm)',
    shortLabel: 'Canada 50×70',
    group: 'global-passport',
    kind: 'photo',
    countryOrExam: 'Canada',
    width: 50,
    height: 70,
    unit: 'mm',
    dpi: 300,
    minKB: 30,
    maxKB: 500,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '50 × 70 mm @ 300 DPI (591 × 827 px), head 31–36 mm (44–51% of height), plain white background.',
    guides: CANADA_GUIDES,
  },
  {
    id: 'japan-passport',
    name: 'Japan Passport & Visa (35×45 mm)',
    shortLabel: 'Japan 35×45',
    group: 'global-passport',
    kind: 'photo',
    countryOrExam: 'Japan',
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 300,
    minKB: 20,
    maxKB: 300,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '35 × 45 mm @ 300 DPI (413 × 531 px), white/plain light backdrop, crown to chin ~32–36 mm.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'china-visa',
    name: 'China Passport & Visa (33×48 mm)',
    shortLabel: 'China 33×48',
    group: 'global-passport',
    kind: 'photo',
    countryOrExam: 'China',
    width: 33,
    height: 48,
    unit: 'mm',
    dpi: 300,
    minKB: 40,
    maxKB: 120,
    backgroundHex: '#FFFFFF',
    supportsNameDate: false,
    notes: '33 × 48 mm @ 300 DPI (390 × 567 px), strictly 40–120 KB JPG, pure white background.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
  {
    id: 'custom',
    name: 'Custom Size (mm / in / px)',
    shortLabel: 'Custom Size',
    group: 'custom',
    kind: 'photo',
    countryOrExam: 'Custom',
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 300,
    minKB: 10,
    maxKB: 200,
    backgroundHex: '#FFFFFF',
    supportsNameDate: true,
    notes: 'Set your own width, height (mm, inches, or pixels), DPI header, and exact KB range.',
    guides: STANDARD_PORTRAIT_GUIDES,
  },
];

export function getPresetById(id: string): IdExamPreset {
  return ID_EXAM_PRESETS.find((p) => p.id === id) ?? ID_EXAM_PRESETS[0];
}

/** Converts a physical or pixel measurement into exact rounded pixel dimensions. */
export function physicalSpecToPixels(
  width: number,
  height: number,
  unit: DimensionUnit,
  dpi: number
): { widthPx: number; heightPx: number; widthMm: number; heightMm: number } {
  const safeDpi = Math.max(72, Math.min(600, Math.round(dpi || 300)));
  const safeW = Math.max(1, Number.isFinite(width) ? width : 35);
  const safeH = Math.max(1, Number.isFinite(height) ? height : 45);

  if (unit === 'px') {
    const widthPx = Math.max(16, Math.round(safeW));
    const heightPx = Math.max(16, Math.round(safeH));
    return {
      widthPx,
      heightPx,
      widthMm: +((widthPx / safeDpi) * 25.4).toFixed(2),
      heightMm: +((heightPx / safeDpi) * 25.4).toFixed(2),
    };
  }

  if (unit === 'in') {
    const widthPx = Math.max(16, Math.round(safeW * safeDpi));
    const heightPx = Math.max(16, Math.round(safeH * safeDpi));
    return {
      widthPx,
      heightPx,
      widthMm: +(safeW * 25.4).toFixed(2),
      heightMm: +(safeH * 25.4).toFixed(2),
    };
  }

  // unit === 'mm'
  const widthPx = Math.max(16, Math.round((safeW / 25.4) * safeDpi));
  const heightPx = Math.max(16, Math.round((safeH / 25.4) * safeDpi));
  return {
    widthPx,
    heightPx,
    widthMm: +safeW.toFixed(2),
    heightMm: +safeH.toFixed(2),
  };
}

/**
 * Patches (or inserts) the JFIF APP0 segment in a JPEG byte buffer so Xdensity and Ydensity
 * match the exact requested DPI (with units = 1, pixels per inch).
 */
export function patchJpegDpi(jpegBytes: Uint8Array, dpi: number): Uint8Array {
  const targetDpi = Math.max(72, Math.min(600, Math.round(dpi)));
  if (jpegBytes.byteLength < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return new Uint8Array(jpegBytes);
  }

  const hiDpi = (targetDpi >> 8) & 0xff;
  const loDpi = targetDpi & 0xff;

  // Walk segments after SOI (0xFF 0xD8) to see if a JFIF APP0 already exists
  let pos = 2;
  while (pos + 3 < jpegBytes.byteLength) {
    if (jpegBytes[pos] !== 0xff) break;
    const marker = jpegBytes[pos + 1];
    // Start of scan or EOI means no APP0 ahead
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const segLen = (jpegBytes[pos + 2] << 8) | jpegBytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > jpegBytes.byteLength) break;

    if (
      marker === 0xe0 &&
      segLen >= 16 &&
      jpegBytes[pos + 4] === 0x4a && // 'J'
      jpegBytes[pos + 5] === 0x46 && // 'F'
      jpegBytes[pos + 6] === 0x49 && // 'I'
      jpegBytes[pos + 7] === 0x46 && // 'F'
      jpegBytes[pos + 8] === 0x00
    ) {
      const out = new Uint8Array(jpegBytes);
      out[pos + 11] = 1; // units = 1 (dots per inch)
      out[pos + 12] = hiDpi;
      out[pos + 13] = loDpi;
      out[pos + 14] = hiDpi;
      out[pos + 15] = loDpi;
      return out;
    }

    pos += 2 + segLen;
  }

  // No JFIF APP0 segment present — insert a valid 18-byte JFIF APP0 segment right after SOI
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01,                   // version 1.1
    0x01,                         // units = 1 (DPI)
    hiDpi, loDpi,                 // Xdensity
    hiDpi, loDpi,                 // Ydensity
    0x00, 0x00,                   // no thumbnail
  ]);

  const out = new Uint8Array(jpegBytes.byteLength + app0.byteLength);
  out[0] = 0xff;
  out[1] = 0xd8;
  out.set(app0, 2);
  out.set(jpegBytes.subarray(2), 2 + app0.byteLength);
  return out;
}

/** Reads the JFIF APP0 DPI values from a JPEG byte buffer (returns null if absent or unitless). */
export function readJpegDpi(jpegBytes: Uint8Array): { xDpi: number; yDpi: number; units: number } | null {
  if (jpegBytes.byteLength < 18 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return null;
  }

  let pos = 2;
  while (pos + 3 < jpegBytes.byteLength) {
    if (jpegBytes[pos] !== 0xff) break;
    const marker = jpegBytes[pos + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const segLen = (jpegBytes[pos + 2] << 8) | jpegBytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > jpegBytes.byteLength) break;

    if (
      marker === 0xe0 &&
      segLen >= 16 &&
      jpegBytes[pos + 4] === 0x4a &&
      jpegBytes[pos + 5] === 0x46 &&
      jpegBytes[pos + 6] === 0x49 &&
      jpegBytes[pos + 7] === 0x46 &&
      jpegBytes[pos + 8] === 0x00
    ) {
      const units = jpegBytes[pos + 11];
      const xRaw = (jpegBytes[pos + 12] << 8) | jpegBytes[pos + 13];
      const yRaw = (jpegBytes[pos + 14] << 8) | jpegBytes[pos + 15];
      if (units === 1) {
        return { xDpi: xRaw, yDpi: yRaw, units };
      }
      if (units === 2) {
        // dots per cm -> convert to DPI
        return {
          xDpi: Math.round(xRaw * 2.54),
          yDpi: Math.round(yRaw * 2.54),
          units,
        };
      }
      return { xDpi: xRaw, yDpi: yRaw, units };
    }

    pos += 2 + segLen;
  }

  return null;
}

/**
 * Cleanly pads a JPEG buffer with minimal standards-compliant COM (0xFF 0xFE) comment segment(s)
 * right before SOS (or after APP0) so strict exam portals that enforce a minimum KB floor accept it.
 */
export function padJpegToMinBytes(jpegBytes: Uint8Array, targetMinBytes: number): Uint8Array {
  if (jpegBytes.byteLength >= targetMinBytes) {
    return new Uint8Array(jpegBytes);
  }
  if (jpegBytes.byteLength < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return new Uint8Array(jpegBytes);
  }

  // Locate insertion point right after APP0 (or right after SOI if no APP0)
  let insertAt = 2;
  if (
    jpegBytes.byteLength >= 6 &&
    jpegBytes[2] === 0xff &&
    jpegBytes[3] === 0xe0
  ) {
    const app0Len = (jpegBytes[4] << 8) | jpegBytes[5];
    if (2 + 2 + app0Len <= jpegBytes.byteLength) {
      insertAt = 2 + 2 + app0Len;
    }
  }

  const needed = targetMinBytes - jpegBytes.byteLength;
  const segments: Uint8Array[] = [];
  let remaining = needed;

  // Each COM segment adds (4 + payloadLen) bytes; max payloadLen is 65533 (0xFFFF - 2)
  const MAX_PAYLOAD = 60000;
  while (remaining > 0) {
    const totalSegBytes = Math.min(remaining, MAX_PAYLOAD + 4);
    const payloadLen = Math.max(0, totalSegBytes - 4);
    const segLenField = payloadLen + 2;
    const seg = new Uint8Array(4 + payloadLen);
    seg[0] = 0xff;
    seg[1] = 0xfe; // COM marker
    seg[2] = (segLenField >> 8) & 0xff;
    seg[3] = segLenField & 0xff;
    // Fill payload with clean ASCII spaces (0x20)
    seg.fill(0x20, 4);
    segments.push(seg);
    remaining -= seg.byteLength;
  }

  const totalPad = segments.reduce((sum, s) => sum + s.byteLength, 0);
  const out = new Uint8Array(jpegBytes.byteLength + totalPad);
  out.set(jpegBytes.subarray(0, insertAt), 0);
  let offset = insertAt;
  for (const seg of segments) {
    out.set(seg, offset);
    offset += seg.byteLength;
  }
  out.set(jpegBytes.subarray(insertAt), offset);
  return out;
}

export interface RangeEncodeResult {
  bytes: Uint8Array;
  sizeBytes: number;
  sizeKB: number;
  qualityUsed: number;
  dpi: number;
  padded: boolean;
  inRange: boolean;
  iterations: number;
}

/**
 * Finds the sharpest JPEG quality in [0.15, 0.98] whose DPI-patched size fits within [minKB, maxKB].
 * If even Q=0.98 falls under strict `minKB`, safely pads a minimal JPEG COM segment to hit the floor.
 */
export async function encodeJpegInKbRange(options: {
  minKB: number;
  maxKB: number;
  dpi: number;
  encodeAtQuality: (quality: number) => Promise<Uint8Array>;
}): Promise<RangeEncodeResult> {
  const safeMinKB = Math.max(0, options.minKB);
  const safeMaxKB = Math.max(safeMinKB > 0 ? safeMinKB : 1, options.maxKB);
  const minBytes = Math.round(safeMinKB * 1024);
  const maxBytes = Math.round(safeMaxKB * 1024);
  const dpi = Math.max(72, Math.min(600, Math.round(options.dpi || 300)));

  const search = await binarySearchTargetSize<Uint8Array>(
    maxBytes,
    0.15,
    0.98,
    async (q) => {
      const raw = await options.encodeAtQuality(q);
      const patched = patchJpegDpi(raw, dpi);
      return { output: patched, sizeBytes: patched.byteLength };
    },
    9
  );

  let finalBytes = search.output;
  let padded = false;

  // Handle strict minimum KB floor
  if (minBytes > 0 && finalBytes.byteLength < minBytes && minBytes <= maxBytes) {
    const headroom = Math.max(0, maxBytes - minBytes);
    const cushion = Math.min(512, Math.floor(headroom * 0.1));
    const targetPad = Math.min(maxBytes, minBytes + cushion);
    finalBytes = padJpegToMinBytes(finalBytes, targetPad);
    padded = finalBytes.byteLength > search.output.byteLength;
  }

  const sizeBytes = finalBytes.byteLength;
  return {
    bytes: finalBytes,
    sizeBytes,
    sizeKB: +(sizeBytes / 1024).toFixed(1),
    qualityUsed: +search.parameterUsed.toFixed(2),
    dpi,
    padded,
    inRange: sizeBytes >= minBytes && sizeBytes <= maxBytes,
    iterations: search.iterations,
  };
}

export type SignatureInkTone = 'black' | 'blue-black' | 'original';

/**
 * Cleans up a photographed or scanned signature by lifting off-white paper pixels cleanly to #FFFFFF
 * and boosting ink stroke contrast for crisp exam portal uploads.
 */
export function cleanSignatureBitmap(
  src: RawBitmap,
  options?: {
    whiteLift?: number; // 0..100, default 65
    inkDarkness?: number; // 0..100, default 75
    inkTone?: SignatureInkTone;
  }
): RawBitmap {
  const { width, height, data } = src;
  const whiteLift = Math.max(0, Math.min(100, options?.whiteLift ?? 65));
  const inkDarkness = Math.max(0, Math.min(100, options?.inkDarkness ?? 75));
  const inkTone: SignatureInkTone = options?.inkTone ?? 'black';

  // Estimate paper background luminance from top 20% brightest pixels
  const hist = new Uint32Array(256);
  const totalPixels = width * height;
  for (let i = 0; i < data.length; i += 4) {
    const luma = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    hist[luma]++;
  }

  let acc = 0;
  let paperLuma = 235;
  const targetRank = Math.floor(totalPixels * 0.85);
  for (let l = 0; l < 256; l++) {
    acc += hist[l];
    if (acc >= targetRank) {
      paperLuma = l;
      break;
    }
  }

  // White threshold adapts to actual paper brightness + user whiteLift slider
  const whiteThreshold = Math.max(110, Math.min(250, paperLuma - 10 - (whiteLift - 50) * 0.85));
  const gamma = 1 + (inkDarkness / 100) * 1.4;

  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // Composite any transparent pixel over white first
    const alphaF = a / 255;
    const cr = r * alphaF + 255 * (1 - alphaF);
    const cg = g * alphaF + 255 * (1 - alphaF);
    const cb = b * alphaF + 255 * (1 - alphaF);

    const luma = 0.299 * cr + 0.587 * cg + 0.114 * cb;

    if (luma >= whiteThreshold) {
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
      out[i + 3] = 255;
    } else {
      // Smooth normalized darkness in [0..1] (0 = darkest ink, 1 = paper edge)
      const norm = Math.max(0, Math.min(1, luma / whiteThreshold));
      const shaped = Math.pow(norm, gamma);

      if (inkTone === 'black') {
        const v = Math.round(14 + shaped * 241);
        out[i] = v;
        out[i + 1] = v;
        out[i + 2] = v;
      } else if (inkTone === 'blue-black') {
        out[i] = Math.round(15 + shaped * 240);
        out[i + 1] = Math.round(32 + shaped * 223);
        out[i + 2] = Math.round(92 + shaped * 163);
      } else {
        // Keep hue, boost contrast cleanly toward white paper
        const scale = luma > 1 ? (shaped * 255) / luma : 0;
        out[i] = Math.max(0, Math.min(255, Math.round(cr * scale)));
        out[i + 1] = Math.max(0, Math.min(255, Math.round(cg * scale)));
        out[i + 2] = Math.max(0, Math.min(255, Math.round(cb * scale)));
      }
      out[i + 3] = 255;
    }
  }

  return { width, height, data: out };
}

export interface SheetPhotoPlacement {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  xPx: number;
  yPx: number;
  widthPx: number;
  heightPx: number;
}

export interface PrintSheetLayout {
  sheet: PrintSheetKey;
  orientation: 'portrait' | 'landscape';
  dpi: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  photoWidthMm: number;
  photoHeightMm: number;
  photoWidthPx: number;
  photoHeightPx: number;
  cols: number;
  rows: number;
  totalCopies: number;
  placements: SheetPhotoPlacement[];
}

const SHEET_MM: Record<PrintSheetKey, { shortMm: number; longMm: number }> = {
  '4x6': { shortMm: 101.6, longMm: 152.4 },
  a4: { shortMm: 210, longMm: 297 },
};

/**
 * Calculates a centered, zero-clipping multi-copy printable photo grid for 4×6 in or A4 paper.
 */
export function computePrintSheetLayout(options: {
  photoWidthMm: number;
  photoHeightMm: number;
  sheet: PrintSheetKey;
  dpi?: number;
  marginMm?: number;
  gapMm?: number;
  maxCopies?: number;
}): PrintSheetLayout {
  const dpi = Math.max(150, Math.min(600, Math.round(options.dpi ?? 300)));
  const marginMm = Math.max(2, options.marginMm ?? 4);
  const gapMm = Math.max(1, options.gapMm ?? 3);
  const dims = SHEET_MM[options.sheet];

  const evalOrientation = (sheetW: number, sheetH: number, orientation: 'portrait' | 'landscape') => {
    const usableW = Math.max(1, sheetW - marginMm * 2);
    const usableH = Math.max(1, sheetH - marginMm * 2);
    // Clamp photo to fit inside usable area if user enters a huge custom photo
    const fitScale = Math.min(1, usableW / options.photoWidthMm, usableH / options.photoHeightMm);
    const pw = +(options.photoWidthMm * fitScale).toFixed(2);
    const ph = +(options.photoHeightMm * fitScale).toFixed(2);

    const cols = Math.max(1, Math.floor((usableW + gapMm) / (pw + gapMm)));
    const rows = Math.max(1, Math.floor((usableH + gapMm) / (ph + gapMm)));
    return { sheetW, sheetH, orientation, pw, ph, cols, rows, capacity: cols * rows };
  };

  const portrait = evalOrientation(dims.shortMm, dims.longMm, 'portrait');
  const landscape = evalOrientation(dims.longMm, dims.shortMm, 'landscape');

  // Pick orientation that fits the most copies; on tie, prefer landscape for 4x6 and portrait for A4
  const chosen =
    landscape.capacity > portrait.capacity
      ? landscape
      : portrait.capacity > landscape.capacity
        ? portrait
        : options.sheet === '4x6'
          ? landscape
          : portrait;

  const limit =
    options.maxCopies && options.maxCopies > 0
      ? Math.min(chosen.capacity, Math.round(options.maxCopies))
      : chosen.capacity;

  const usedRows = Math.ceil(limit / chosen.cols);
  const usedCols = Math.min(chosen.cols, limit);

  const gridW = usedCols * chosen.pw + (usedCols - 1) * gapMm;
  const gridH = usedRows * chosen.ph + (usedRows - 1) * gapMm;
  const startX = (chosen.sheetW - gridW) / 2;
  const startY = (chosen.sheetH - gridH) / 2;

  const mmToPx = (mm: number) => Math.round((mm / 25.4) * dpi);
  const sheetWidthPx = mmToPx(chosen.sheetW);
  const sheetHeightPx = mmToPx(chosen.sheetH);
  const photoWidthPx = mmToPx(chosen.pw);
  const photoHeightPx = mmToPx(chosen.ph);

  const placements: SheetPhotoPlacement[] = [];
  for (let r = 0; r < usedRows; r++) {
    for (let c = 0; c < usedCols; c++) {
      if (placements.length >= limit) break;
      const xMm = +(startX + c * (chosen.pw + gapMm)).toFixed(2);
      const yMm = +(startY + r * (chosen.ph + gapMm)).toFixed(2);
      placements.push({
        xMm,
        yMm,
        widthMm: chosen.pw,
        heightMm: chosen.ph,
        xPx: mmToPx(xMm),
        yPx: mmToPx(yMm),
        widthPx: photoWidthPx,
        heightPx: photoHeightPx,
      });
    }
  }

  return {
    sheet: options.sheet,
    orientation: chosen.orientation,
    dpi,
    sheetWidthMm: chosen.sheetW,
    sheetHeightMm: chosen.sheetH,
    sheetWidthPx,
    sheetHeightPx,
    photoWidthMm: chosen.pw,
    photoHeightMm: chosen.ph,
    photoWidthPx,
    photoHeightPx,
    cols: usedCols,
    rows: usedRows,
    totalCopies: placements.length,
    placements,
  };
}

/**
 * Generates a print-scaled PDF (exact mm page size) with faint trim crop marks for every copy.
 */
export function buildPrintSheetPdf(
  photoDataUrl: string,
  layout: PrintSheetLayout,
  imageType: 'JPEG' | 'PNG' = 'JPEG'
): Uint8Array {
  const doc = new jsPDF({
    orientation: layout.orientation,
    unit: 'mm',
    format: [layout.sheetWidthMm, layout.sheetHeightMm],
  });

  // Subtle trim guide ticks around each copy
  doc.setDrawColor(185, 185, 185);
  doc.setLineWidth(0.2);

  for (const p of layout.placements) {
    doc.addImage(photoDataUrl, imageType, p.xMm, p.yMm, p.widthMm, p.heightMm);
    doc.rect(p.xMm, p.yMm, p.widthMm, p.heightMm);
  }

  return new Uint8Array(doc.output('arraybuffer'));
}
