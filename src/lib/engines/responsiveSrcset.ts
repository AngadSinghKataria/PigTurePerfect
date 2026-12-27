import { resampleBitmap, type RawBitmap } from './resample';

// ============================================================================
// Spec-Compliant Wolt BlurHash Encoder & Decoder (Pure TypeScript, Zero Deps)
// Reference: https://github.com/woltapp/blurhash/blob/master/Algorithm.md
// ============================================================================

const BASE83_CHARS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

const BASE83_MAP: Record<string, number> = Object.fromEntries(
  Array.from(BASE83_CHARS).map((ch, idx) => [ch, idx])
);

export function encodeBase83(value: number, length: number): string {
  let result = '';
  const safeVal = Math.max(0, Math.floor(value));
  for (let i = 1; i <= length; i++) {
    const digit = Math.floor(safeVal / Math.pow(83, length - i)) % 83;
    result += BASE83_CHARS[digit];
  }
  return result;
}

export function decodeBase83(str: string): number {
  let value = 0;
  for (let i = 0; i < str.length; i++) {
    const digit = BASE83_MAP[str[i]];
    if (digit === undefined) {
      throw new Error(`Invalid Base83 character "${str[i]}" in BlurHash.`);
    }
    value = value * 83 + digit;
  }
  return value;
}

export function srgbToLinear(value: number): number {
  const v = Math.max(0, Math.min(255, value)) / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(value: number): number {
  const v = Math.max(0, Math.min(1, value));
  if (v <= 0.0031308) {
    return Math.round(v * 12.92 * 255 + 0.5);
  }
  return Math.round((1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255 + 0.5);
}

function signPow(val: number, exp: number): number {
  return Math.sign(val) * Math.pow(Math.abs(val), exp);
}

function encodeDC(r: number, g: number, b: number): number {
  const roundedR = Math.min(255, Math.max(0, linearToSrgb(r)));
  const roundedG = Math.min(255, Math.max(0, linearToSrgb(g)));
  const roundedB = Math.min(255, Math.max(0, linearToSrgb(b)));
  return (roundedR << 16) + (roundedG << 8) + roundedB;
}

function decodeDC(value: number): [number, number, number] {
  const intR = value >> 16;
  const intG = (value >> 8) & 255;
  const intB = value & 255;
  return [srgbToLinear(intR), srgbToLinear(intG), srgbToLinear(intB)];
}

function encodeAC(r: number, g: number, b: number, maximumValue: number): number {
  const quantR = Math.floor(Math.max(0, Math.min(18, Math.floor(signPow(r / maximumValue, 0.5) * 9 + 9.5))));
  const quantG = Math.floor(Math.max(0, Math.min(18, Math.floor(signPow(g / maximumValue, 0.5) * 9 + 9.5))));
  const quantB = Math.floor(Math.max(0, Math.min(18, Math.floor(signPow(b / maximumValue, 0.5) * 9 + 9.5))));
  return quantR * 19 * 19 + quantG * 19 + quantB;
}

function decodeAC(value: number, maximumValue: number): [number, number, number] {
  const quantR = Math.floor(value / (19 * 19));
  const quantG = Math.floor(value / 19) % 19;
  const quantB = value % 19;
  return [
    signPow((quantR - 9) / 9, 2.0) * maximumValue,
    signPow((quantG - 9) / 9, 2.0) * maximumValue,
    signPow((quantB - 9) / 9, 2.0) * maximumValue,
  ];
}

export interface BlurHashValidation {
  valid: boolean;
  reason?: string;
  componentX?: number;
  componentY?: number;
}

export function isValidBlurHash(blurHash: string): BlurHashValidation {
  if (!blurHash || blurHash.length < 6) {
    return { valid: false, reason: 'BlurHash string must be at least 6 characters.' };
  }
  for (let i = 0; i < blurHash.length; i++) {
    if (BASE83_MAP[blurHash[i]] === undefined) {
      return { valid: false, reason: `Invalid Base83 character "${blurHash[i]}" at index ${i}.` };
    }
  }
  const sizeFlag = decodeBase83(blurHash[0]);
  const numY = Math.floor(sizeFlag / 9) + 1;
  const numX = (sizeFlag % 9) + 1;
  const expectedLength = 4 + 2 * numX * numY;
  if (blurHash.length !== expectedLength) {
    return {
      valid: false,
      reason: `BlurHash length mismatch: expected ${expectedLength} characters for ${numX}×${numY}, got ${blurHash.length}.`,
    };
  }
  return { valid: true, componentX: numX, componentY: numY };
}

/**
 * Encodes an RGBA bitmap into a spec-compliant Wolt BlurHash string.
 * Automatically downscales bitmaps larger than 48px on the longest side for <10ms encoding.
 */
export function encodeBlurHash(
  bitmap: RawBitmap,
  componentX = 4,
  componentY = 3
): string {
  const cx = Math.max(1, Math.min(9, Math.round(componentX)));
  const cy = Math.max(1, Math.min(9, Math.round(componentY)));

  let work = bitmap;
  const maxEncodeDim = 48;
  if (Math.max(bitmap.width, bitmap.height) > maxEncodeDim) {
    const scale = maxEncodeDim / Math.max(bitmap.width, bitmap.height);
    const dstW = Math.max(1, Math.round(bitmap.width * scale));
    const dstH = Math.max(1, Math.round(bitmap.height * scale));
    work = resampleBitmap(bitmap, dstW, dstH, 'bilinear');
  }

  const { width, height, data } = work;

  // Precompute linear RGB values & cosine tables for speed
  const linearR = new Float32Array(width * height);
  const linearG = new Float32Array(width * height);
  const linearB = new Float32Array(width * height);
  for (let p = 0; p < width * height; p++) {
    const idx = p * 4;
    const alpha = data[idx + 3] / 255;
    // Composite transparent pixels over crisp white so transparent PNGs blur cleanly
    const r = data[idx] * alpha + 255 * (1 - alpha);
    const g = data[idx + 1] * alpha + 255 * (1 - alpha);
    const b = data[idx + 2] * alpha + 255 * (1 - alpha);
    linearR[p] = srgbToLinear(r);
    linearG[p] = srgbToLinear(g);
    linearB[p] = srgbToLinear(b);
  }

  const cosX = new Float64Array(cx * width);
  for (let i = 0; i < cx; i++) {
    for (let x = 0; x < width; x++) {
      cosX[i * width + x] = Math.cos((Math.PI * i * x) / width);
    }
  }
  const cosY = new Float64Array(cy * height);
  for (let j = 0; j < cy; j++) {
    for (let y = 0; y < height; y++) {
      cosY[j * height + y] = Math.cos((Math.PI * j * y) / height);
    }
  }

  const factors: Array<[number, number, number]> = [];
  const invPixels = 1 / (width * height);

  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const normalisation = i === 0 && j === 0 ? 1 : 2;
      let r = 0;
      let g = 0;
      let b = 0;

      for (let y = 0; y < height; y++) {
        const basisY = cosY[j * height + y];
        const rowOffset = y * width;
        for (let x = 0; x < width; x++) {
          const basis = normalisation * cosX[i * width + x] * basisY;
          const p = rowOffset + x;
          r += basis * linearR[p];
          g += basis * linearG[p];
          b += basis * linearB[p];
        }
      }

      factors.push([r * invPixels, g * invPixels, b * invPixels]);
    }
  }

  const dc = factors[0];
  const ac = factors.slice(1);

  let hash = '';
  const sizeFlag = cx - 1 + (cy - 1) * 9;
  hash += encodeBase83(sizeFlag, 1);

  let maximumValue = 1;
  if (ac.length > 0) {
    let actualMax = 0;
    for (let k = 0; k < ac.length; k++) {
      actualMax = Math.max(actualMax, Math.abs(ac[k][0]), Math.abs(ac[k][1]), Math.abs(ac[k][2]));
    }
    const quantisedMax = Math.floor(Math.max(0, Math.min(82, Math.floor(actualMax * 166 - 0.5))));
    maximumValue = (quantisedMax + 1) / 166;
    hash += encodeBase83(quantisedMax, 1);
  } else {
    hash += encodeBase83(0, 1);
  }

  hash += encodeBase83(encodeDC(dc[0], dc[1], dc[2]), 4);

  for (let k = 0; k < ac.length; k++) {
    hash += encodeBase83(encodeAC(ac[k][0], ac[k][1], ac[k][2], maximumValue), 2);
  }

  return hash;
}

/**
 * Decodes a spec-compliant Wolt BlurHash string into an RGBA RawBitmap.
 */
export function decodeBlurHash(
  blurHash: string,
  width: number,
  height: number,
  punch = 1
): RawBitmap {
  const check = isValidBlurHash(blurHash);
  if (!check.valid || !check.componentX || !check.componentY) {
    throw new Error(check.reason || 'Invalid BlurHash string.');
  }

  const dstW = Math.max(1, Math.round(width));
  const dstH = Math.max(1, Math.round(height));
  const numX = check.componentX;
  const numY = check.componentY;

  const quantisedMax = decodeBase83(blurHash[1]);
  const maximumValue = ((quantisedMax + 1) / 166) * Math.max(0.1, punch);

  const colors: Array<[number, number, number]> = new Array(numX * numY);
  for (let k = 0; k < colors.length; k++) {
    if (k === 0) {
      colors[k] = decodeDC(decodeBase83(blurHash.slice(2, 6)));
    } else {
      colors[k] = decodeAC(decodeBase83(blurHash.slice(4 + k * 2, 6 + k * 2)), maximumValue);
    }
  }

  const cosX = new Float64Array(numX * dstW);
  for (let i = 0; i < numX; i++) {
    for (let x = 0; x < dstW; x++) {
      cosX[i * dstW + x] = Math.cos((Math.PI * x * i) / dstW);
    }
  }
  const cosY = new Float64Array(numY * dstH);
  for (let j = 0; j < numY; j++) {
    for (let y = 0; y < dstH; y++) {
      cosY[j * dstH + y] = Math.cos((Math.PI * y * j) / dstH);
    }
  }

  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;

      for (let j = 0; j < numY; j++) {
        const basisY = cosY[j * dstH + y];
        for (let i = 0; i < numX; i++) {
          const basis = cosX[i * dstW + x] * basisY;
          const color = colors[i + j * numX];
          r += color[0] * basis;
          g += color[1] * basis;
          b += color[2] * basis;
        }
      }

      const idx = (y * dstW + x) * 4;
      out[idx] = Math.min(255, Math.max(0, linearToSrgb(r)));
      out[idx + 1] = Math.min(255, Math.max(0, linearToSrgb(g)));
      out[idx + 2] = Math.min(255, Math.max(0, linearToSrgb(b)));
      out[idx + 3] = 255;
    }
  }

  return { width: dstW, height: dstH, data: out };
}

// ============================================================================
// Responsive Breakpoint Ladder, Dominant Color, LQIP & Code Generators
// ============================================================================

export const DEFAULT_BREAKPOINTS = [320, 640, 960, 1280, 1920];

export interface ResponsiveDimension {
  width: number;
  height: number;
  descriptor: string;
}

export interface DominantColorInfo {
  r: number;
  g: number;
  b: number;
  hex: string;
  rgb: string;
  isLight: boolean;
  contrastText: '#3B1F16' | '#FFFFFF';
}

export type ResponsiveFormat = 'webp' | 'jpeg' | 'png';

export interface ResponsiveVariantMeta {
  width: number;
  height: number;
  format: ResponsiveFormat;
  filename: string;
  bytes: number;
}

export function parseBreakpointsInput(raw: string): number[] {
  const tokens = raw.split(/[\s,;]+/).filter(Boolean);
  const unique = new Set<number>();
  for (const tok of tokens) {
    const n = Number.parseInt(tok, 10);
    if (Number.isFinite(n) && n >= 32 && n <= 8192) {
      unique.add(n);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Filters requested widths so variants NEVER upscale above `sourceWidth`.
 * Always returns at least one entry (falling back to `sourceWidth` when all requested
 * breakpoints exceed the source photo's width).
 */
export function computeResponsiveWidths(
  sourceWidth: number,
  sourceHeight: number,
  requestedWidths: number[]
): ResponsiveDimension[] {
  const safeW = Math.max(1, Math.round(sourceWidth));
  const safeH = Math.max(1, Math.round(sourceHeight));

  const cleaned = Array.from(
    new Set(
      requestedWidths
        .map((w) => Math.round(w))
        .filter((w) => Number.isFinite(w) && w >= 1 && w <= safeW)
    )
  ).sort((a, b) => a - b);

  const widths = cleaned.length > 0 ? cleaned : [safeW];

  return widths.map((width) => ({
    width,
    height: Math.max(1, Math.round((safeH * width) / safeW)),
    descriptor: `${width}w`,
  }));
}

/**
 * Resizes a source bitmap to a breakpoint width/height using Lanczos-3 from `resample.ts`.
 */
export function resizeForBreakpoint(
  src: RawBitmap,
  targetWidth: number,
  targetHeight: number
): RawBitmap {
  return resampleBitmap(src, targetWidth, targetHeight, 'lanczos3');
}

/**
 * Produces a tiny bitmap for base64 LQIP (Low-Quality Image Placeholder) encoding.
 */
export function buildLqipBitmap(src: RawBitmap, maxWidth = 24): RawBitmap {
  const dstW = Math.max(1, Math.min(src.width, Math.round(maxWidth)));
  const dstH = Math.max(1, Math.round((src.height * dstW) / src.width));
  return resampleBitmap(src, dstW, dstH, 'lanczos3');
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

/**
 * Extracts the average/dominant RGB & Hex color from an RGBA bitmap (ignoring transparent pixels).
 */
export function extractDominantColor(bitmap: RawBitmap): DominantColorInfo {
  const { data } = bitmap;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 16) continue;
    const weight = a / 255;
    sumR += data[i] * weight;
    sumG += data[i + 1] * weight;
    sumB += data[i + 2] * weight;
    count += weight;
  }

  const r = count > 0 ? Math.round(sumR / count) : 255;
  const g = count > 0 ? Math.round(sumG / count) : 240;
  const b = count > 0 ? Math.round(sumB / count) : 246;
  const hex = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  const rgb = `rgb(${r}, ${g}, ${b})`;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isLight = luminance > 0.62;

  return {
    r,
    g,
    b,
    hex,
    rgb,
    isLight,
    contrastText: isLight ? '#3B1F16' : '#FFFFFF',
  };
}

export function sanitizeBaseName(name: string): string {
  const withoutExt = name.replace(/\.[^/.]+$/, '');
  const clean = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'photo';
}

export function formatExtension(format: ResponsiveFormat): string {
  return format === 'jpeg' ? 'jpg' : format;
}

export function buildVariantFilename(
  baseName: string,
  width: number,
  format: ResponsiveFormat
): string {
  return `${sanitizeBaseName(baseName)}-${width}w.${formatExtension(format)}`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface SnippetOptions {
  variants: ResponsiveVariantMeta[];
  sourceWidth: number;
  sourceHeight: number;
  alt: string;
  sizes: string;
  pathPrefix?: string;
  dominantHex?: string;
  lqipDataUri?: string;
  blurHash?: string;
  blurHashComponents?: { x: number; y: number };
  baseName?: string;
}

function formatSrcsetList(variants: ResponsiveVariantMeta[], pathPrefix: string): string {
  const prefix = pathPrefix ? (pathPrefix.endsWith('/') ? pathPrefix : `${pathPrefix}/`) : '';
  return variants
    .slice()
    .sort((a, b) => a.width - b.width)
    .map((v) => `${prefix}${v.filename} ${v.width}w`)
    .join(',\n      ');
}

export function generatePictureHtml(opts: SnippetOptions): string {
  const prefix = opts.pathPrefix
    ? opts.pathPrefix.endsWith('/')
      ? opts.pathPrefix
      : `${opts.pathPrefix}/`
    : '';
  const webpVariants = opts.variants
    .filter((v) => v.format === 'webp')
    .sort((a, b) => a.width - b.width);
  const fallbackVariants = opts.variants
    .filter((v) => v.format !== 'webp')
    .sort((a, b) => a.width - b.width);

  const imgVariants = fallbackVariants.length > 0 ? fallbackVariants : webpVariants;
  const largest = imgVariants[imgVariants.length - 1];
  const fallbackSrc = largest ? `${prefix}${largest.filename}` : '';
  const widthAttr = largest ? largest.width : opts.sourceWidth;
  const heightAttr = largest ? largest.height : opts.sourceHeight;
  const safeAlt = escapeHtmlAttr(opts.alt || 'Responsive image');
  const safeSizes = escapeHtmlAttr(opts.sizes || '(max-width: 768px) 100vw, 960px');

  const bgParts: string[] = [];
  if (opts.dominantHex) bgParts.push(`background-color: ${opts.dominantHex}`);
  if (opts.lqipDataUri) {
    bgParts.push(`background-image: url('${opts.lqipDataUri}')`);
    bgParts.push('background-size: cover');
  }
  const styleLine = bgParts.length > 0 ? `\n    style="${bgParts.join('; ')};"` : '';

  const sources: string[] = [];
  if (webpVariants.length > 0 && fallbackVariants.length > 0) {
    sources.push(
      `  <source\n    type="image/webp"\n    srcset="\n      ${formatSrcsetList(webpVariants, prefix)}\n    "\n    sizes="${safeSizes}"\n  />`
    );
  }

  const imgBlock = [
    '  <img',
    `    src="${fallbackSrc}"`,
    `    srcset="\n      ${formatSrcsetList(imgVariants, prefix)}\n    "`,
    `    sizes="${safeSizes}"`,
    `    width="${widthAttr}"`,
    `    height="${heightAttr}"`,
    `    alt="${safeAlt}"`,
    '    loading="lazy"',
    `    decoding="async"${styleLine}`,
    '  />',
  ].join('\n');

  return `<picture>\n${sources.length > 0 ? `${sources.join('\n')}\n` : ''}${imgBlock}\n</picture>`;
}

export function generateImgSrcsetHtml(opts: SnippetOptions): string {
  const prefix = opts.pathPrefix
    ? opts.pathPrefix.endsWith('/')
      ? opts.pathPrefix
      : `${opts.pathPrefix}/`
    : '';
  const preferredFormat: ResponsiveFormat = opts.variants.some((v) => v.format === 'webp')
    ? 'webp'
    : opts.variants[0]?.format ?? 'jpeg';
  const chosen = opts.variants
    .filter((v) => v.format === preferredFormat)
    .sort((a, b) => a.width - b.width);
  const largest = chosen[chosen.length - 1];
  const src = largest ? `${prefix}${largest.filename}` : '';
  const widthAttr = largest ? largest.width : opts.sourceWidth;
  const heightAttr = largest ? largest.height : opts.sourceHeight;
  const safeAlt = escapeHtmlAttr(opts.alt || 'Responsive image');
  const safeSizes = escapeHtmlAttr(opts.sizes || '(max-width: 768px) 100vw, 960px');

  return [
    '<img',
    `  src="${src}"`,
    `  srcset="\n    ${formatSrcsetList(chosen, prefix).replace(/\n      /g, '\n    ')}\n  "`,
    `  sizes="${safeSizes}"`,
    `  width="${widthAttr}"`,
    `  height="${heightAttr}"`,
    `  alt="${safeAlt}"`,
    '  loading="lazy"',
    '  decoding="async"',
    '/>',
  ].join('\n');
}

export function generateCssBlurUpSnippet(opts: SnippetOptions): string {
  const bgColor = opts.dominantHex || '#FFF0F6';
  const lqipLine = opts.lqipDataUri
    ? `  background-image: url("${opts.lqipDataUri}");\n  background-size: cover;\n  background-position: center;\n`
    : '';

  return [
    '/* Instant Blur-Up Placeholder Wrapper */',
    '.blur-up-frame {',
    '  position: relative;',
    '  overflow: hidden;',
    `  aspect-ratio: ${opts.sourceWidth} / ${opts.sourceHeight};`,
    `  background-color: ${bgColor};`,
    lqipLine.trimEnd(),
    '}',
    '',
    '.blur-up-frame img {',
    '  display: block;',
    '  width: 100%;',
    '  height: 100%;',
    '  object-fit: cover;',
    '  filter: blur(18px);',
    '  transform: scale(1.06);',
    '  transition: filter 0.45s ease-out, transform 0.45s ease-out;',
    '}',
    '',
    '.blur-up-frame img.is-loaded {',
    '  filter: blur(0);',
    '  transform: scale(1);',
    '}',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export function generateManifestJson(opts: SnippetOptions): string {
  const manifest = {
    name: sanitizeBaseName(opts.baseName || 'photo'),
    source: {
      width: opts.sourceWidth,
      height: opts.sourceHeight,
      aspectRatio: Number((opts.sourceWidth / Math.max(1, opts.sourceHeight)).toFixed(4)),
    },
    placeholder: {
      blurhash: opts.blurHash || '',
      components: opts.blurHashComponents || { x: 4, y: 3 },
      dominantColor: opts.dominantHex || '#FFF0F6',
      lqipDataUri: opts.lqipDataUri || '',
    },
    sizes: opts.sizes || '(max-width: 768px) 100vw, 960px',
    variants: opts.variants.map((v) => ({
      filename: v.filename,
      format: v.format,
      width: v.width,
      height: v.height,
      bytes: v.bytes,
    })),
  };

  return JSON.stringify(manifest, null, 2);
}
