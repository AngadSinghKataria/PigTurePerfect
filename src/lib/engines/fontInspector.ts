import opentype, { type Font } from 'opentype.js';

export interface FontInspectionResult {
  font: Font;
  familyName: string;
  subfamilyName: string;
  fullName: string;
  version: string;
  copyright: string;
  designer: string;
  unitsPerEm: number;
  ascender: number;
  descender: number;
  numGlyphs: number;
  tableNames: string[];
  glyphs: GlyphSummary[];
}

export interface GlyphSummary {
  index: number;
  name: string;
  unicode?: number;
  char: string;
  advanceWidth: number;
  pathData: string;
  viewBox: string;
}

function readLangName(entry?: Record<string, string>): string {
  if (!entry) return '';
  return entry.en ?? Object.values(entry)[0] ?? '';
}

export function inspectFontBuffer(buffer: ArrayBuffer, maxGlyphs = 180): FontInspectionResult {
  const font = opentype.parse(buffer);
  const tableNames = Object.keys(font.tables ?? {}).sort();
  const count = Math.min(font.numGlyphs, maxGlyphs);
  const glyphs: GlyphSummary[] = [];

  for (let i = 0; i < count; i++) {
    const g = font.glyphs.get(i);
    if (!g) continue;
    const p = g.getPath(0, 72, 72);
    const bbox = p.getBoundingBox();
    const pad = 8;
    const w = Math.max(24, Math.ceil(bbox.x2 - bbox.x1 + pad * 2));
    const h = Math.max(24, Math.ceil(bbox.y2 - bbox.y1 + pad * 2));
    const x1 = Number.isFinite(bbox.x1) ? Math.floor(bbox.x1 - pad) : 0;
    const y1 = Number.isFinite(bbox.y1) ? Math.floor(bbox.y1 - pad) : 0;
    glyphs.push({
      index: g.index,
      name: g.name || `glyph_${i}`,
      unicode: g.unicode,
      char: g.unicode ? String.fromCodePoint(g.unicode) : '',
      advanceWidth: g.advanceWidth ?? 0,
      pathData: p.toPathData(2),
      viewBox: `${x1} ${y1} ${w} ${h}`,
    });
  }

  return {
    font,
    familyName: readLangName(font.names.fontFamily) || 'Unknown Family',
    subfamilyName: readLangName(font.names.fontSubfamily) || 'Regular',
    fullName: readLangName(font.names.fullName) || 'Untitled Font',
    version: readLangName(font.names.version) || '1.0',
    copyright: readLangName(font.names.copyright) || '—',
    designer: readLangName(font.names.designer) || '—',
    unitsPerEm: font.unitsPerEm,
    ascender: font.ascender,
    descender: font.descender,
    numGlyphs: font.numGlyphs,
    tableNames,
    glyphs,
  };
}

export function textToVectorData(
  font: Font,
  text: string,
  fontSize = 96,
  strokeWidth = 0
): { viewBox: string; width: number; height: number; pathData: string } {
  const path = font.getPath(text || 'Oink!', 24, fontSize + 24, fontSize);
  const bbox = path.getBoundingBox();
  const pad = 20 + strokeWidth;
  const x = Math.floor((Number.isFinite(bbox.x1) ? bbox.x1 : 0) - pad);
  const y = Math.floor((Number.isFinite(bbox.y1) ? bbox.y1 : 0) - pad);
  const w = Math.max(40, Math.ceil((Number.isFinite(bbox.x2) ? bbox.x2 : fontSize * 3) - x + pad));
  const h = Math.max(40, Math.ceil((Number.isFinite(bbox.y2) ? bbox.y2 : fontSize) - y + pad));
  return {
    viewBox: `${x} ${y} ${w} ${h}`,
    width: w,
    height: h,
    pathData: path.toPathData(2),
  };
}

export function textToVectorSvg(
  font: Font,
  text: string,
  fontSize = 96,
  fillColor = '#3B1F16',
  strokeColor = '#FF5470',
  strokeWidth = 0
): string {
  const { viewBox, width, height, pathData } = textToVectorData(font, text, fontSize, strokeWidth);
  const strokeAttr = strokeWidth > 0 ? ` stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}">\n  <path d="${pathData}" fill="${fillColor}"${strokeAttr}/>\n</svg>`;
}

export function glyphToSvg(glyph: GlyphSummary, fillColor = '#3B1F16'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${glyph.viewBox}" width="256" height="256">\n  <path d="${glyph.pathData}" fill="${fillColor}"/>\n</svg>`;
}
