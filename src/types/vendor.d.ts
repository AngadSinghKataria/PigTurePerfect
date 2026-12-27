/// <reference types="astro/client" />

declare module 'utif' {
  export interface IFD {
    width: number;
    height: number;
    data?: Uint8Array;
    [key: string]: unknown;
  }
  export function decode(buffer: ArrayBuffer): IFD[];
  export function decodeImage(buffer: ArrayBuffer, ifd: IFD): void;
  export function toRGBA8(ifd: IFD): Uint8Array;
  export function encodeImage(
    rgba: ArrayBuffer | Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    metadata?: Record<string, unknown>
  ): ArrayBuffer;
  const UTIF: {
    decode: typeof decode;
    decodeImage: typeof decodeImage;
    toRGBA8: typeof toRGBA8;
    encodeImage: typeof encodeImage;
  };
  export default UTIF;
}

declare module 'upng-js' {
  export interface DecodedPNG {
    width: number;
    height: number;
    depth: number;
    ctype: number;
    data: Uint8Array;
  }
  export function decode(buffer: ArrayBuffer): DecodedPNG;
  export function toRGBA8(img: DecodedPNG): ArrayBuffer[];
  export function encode(
    imgs: ArrayBuffer[],
    w: number,
    h: number,
    cnum: number,
    dels?: number[]
  ): ArrayBuffer;
  const UPNG: {
    decode: typeof decode;
    toRGBA8: typeof toRGBA8;
    encode: typeof encode;
  };
  export default UPNG;
}

declare module 'gifenc' {
  export interface GIFEncoderInstance {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: {
        palette?: number[][];
        delay?: number;
        repeat?: number;
        transparent?: boolean;
        transparentIndex?: number;
        dispose?: number;
      }
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  }
  export function GIFEncoder(): GIFEncoderInstance;
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: { format?: 'rgb565' | 'rgb444' | 'rgba4444'; oneBitAlpha?: boolean }
  ): number[][];
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: number[][],
    format?: 'rgb565' | 'rgb444' | 'rgba4444'
  ): Uint8Array;
}

declare module 'opentype.js' {
  export interface PathCommand {
    type: 'M' | 'L' | 'C' | 'Q' | 'Z';
    x?: number;
    y?: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
  }
  export interface FontPath {
    commands: PathCommand[];
    toPathData(decimalPlaces?: number): string;
    toSVG(decimalPlaces?: number): string;
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
    draw(ctx: CanvasRenderingContext2D): void;
  }
  export interface Glyph {
    index: number;
    name: string;
    unicode?: number;
    unicodes: number[];
    advanceWidth?: number;
    leftSideBearing?: number;
    getPath(x?: number, y?: number, fontSize?: number): FontPath;
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
  }
  export interface GlyphSet {
    length: number;
    get(index: number): Glyph;
  }
  export interface Font {
    names: Record<string, Record<string, string>>;
    unitsPerEm: number;
    ascender: number;
    descender: number;
    numGlyphs: number;
    glyphs: GlyphSet;
    tables: Record<string, Record<string, unknown>>;
    supported: boolean;
    getPath(text: string, x: number, y: number, fontSize: number, options?: Record<string, unknown>): FontPath;
    charToGlyph(char: string): Glyph;
    stringToGlyphs(text: string): Glyph[];
  }
  export function parse(buffer: ArrayBuffer): Font;
}
