import {
  initializeCanvas,
  readPsd,
  writePsd,
  type BlendMode as PsdBlendMode,
  type Color as PsdColor,
  type Layer as PsdLayer,
  type LayerMaskData,
  type LayerTextData,
  type Psd,
} from 'ag-psd';
import type { RawBitmap } from '@/lib/engines/resample';
import { compositeDocumentToBitmap } from '../compositor/canvas2dCompositor';
import type { AssetStore, TileStore } from '../tileStore';
import {
  BLEND_MODE_META,
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  makeStudioId,
  type BlendMode27,
  type StudioDocument,
  type StudioLayerNode,
} from '../types';
import { parseColorToRgb, rgbToHex } from '../vector/textRenderer';

// --- Bidirectional 27+1 Blend Mode Mapping ---

const STUDIO_TO_PSD_MAP: Record<BlendMode27, PsdBlendMode> = {
  'pass-through': 'pass through',
  normal: 'normal',
  dissolve: 'dissolve',
  darken: 'darken',
  multiply: 'multiply',
  'color-burn': 'color burn',
  'linear-burn': 'linear burn',
  'darker-color': 'darker color',
  lighten: 'lighten',
  screen: 'screen',
  'color-dodge': 'color dodge',
  'linear-dodge': 'linear dodge',
  'lighter-color': 'lighter color',
  overlay: 'overlay',
  'soft-light': 'soft light',
  'hard-light': 'hard light',
  'vivid-light': 'vivid light',
  'linear-light': 'linear light',
  'pin-light': 'pin light',
  'hard-mix': 'hard mix',
  difference: 'difference',
  exclusion: 'exclusion',
  subtract: 'subtract',
  divide: 'divide',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

const PSD_TO_STUDIO_MAP: Record<string, BlendMode27> = Object.fromEntries(
  Object.entries(STUDIO_TO_PSD_MAP).map(([studioMode, psdMode]) => [
    psdMode.toLowerCase(),
    studioMode as BlendMode27,
  ])
);

export function studioBlendToPsd(mode: BlendMode27 | undefined): PsdBlendMode {
  if (!mode) return 'normal';
  return STUDIO_TO_PSD_MAP[mode] ?? 'normal';
}

export function psdBlendToStudio(mode: string | undefined, isGroup = false): BlendMode27 {
  if (!mode) return isGroup ? 'pass-through' : 'normal';
  const normalized = mode.trim().toLowerCase();
  const mapped = PSD_TO_STUDIO_MAP[normalized];
  if (mapped) {
    if (mapped === 'pass-through' && !isGroup) return 'normal';
    return mapped;
  }
  const byMeta = BLEND_MODE_META.find((m) => m.psdName.toLowerCase() === normalized);
  return byMeta ? byMeta.value : isGroup ? 'pass-through' : 'normal';
}

let agPsdShimInstalled = false;

/**
 * Installs a lightweight canvas factory for `ag-psd` when running in headless Node
 * (e.g., Vitest) so `readPsd({ useImageData: true })` and `writePsd` work identically
 * without a browser DOM.
 */
export function ensureAgPsdNodeShim(): void {
  if (agPsdShimInstalled || typeof document !== 'undefined') return;
  agPsdShimInstalled = true;
  initializeCanvas((width, height) => {
    return {
      width,
      height,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        putImageData: () => {},
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
      }),
    } as unknown as HTMLCanvasElement;
  });
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function toPsdImageData(bmp: RawBitmap) {
  return {
    width: bmp.width,
    height: bmp.height,
    data: bmp.data,
  };
}

function psdColorToHex(color: PsdColor | undefined, fallback = '#3B1F16'): string {
  if (!color || typeof color !== 'object') return fallback;
  if ('r' in color && 'g' in color && 'b' in color) {
    return rgbToHex(color.r, color.g, color.b);
  }
  if ('fr' in color && 'fg' in color && 'fb' in color) {
    return rgbToHex(color.fr * 255, color.fg * 255, color.fb * 255);
  }
  if ('k' in color) {
    const v = Math.round((1 - Math.max(0, Math.min(1, color.k / 255))) * 255);
    return rgbToHex(v, v, v);
  }
  return fallback;
}

function buildPsdMaskForLayer(
  layer: StudioLayerNode,
  doc: StudioDocument,
  tileStore: TileStore
): LayerMaskData | undefined {
  if (!layer.mask?.tileLayerId) return undefined;
  const raw = tileStore.extractRegion(
    layer.mask.tileLayerId,
    0,
    0,
    doc.width,
    doc.height,
    [255, 255, 255, 255]
  );

  // If the Studio mask is inverted, bake inversion cleanly into the grayscale PSD mask channel
  const maskRgba = new Uint8ClampedArray(raw.width * raw.height * 4);
  const invert = Boolean(layer.mask.inverted);
  for (let i = 0; i < raw.data.length; i += 4) {
    const v = invert ? 255 - raw.data[i] : raw.data[i];
    maskRgba[i] = v;
    maskRgba[i + 1] = v;
    maskRgba[i + 2] = v;
    maskRgba[i + 3] = 255;
  }

  return {
    top: 0,
    left: 0,
    bottom: doc.height,
    right: doc.width,
    defaultColor: invert ? 0 : 255,
    disabled: !layer.mask.enabled,
    positionRelativeToLayer: layer.mask.linked,
    userMaskDensity: clamp01((layer.mask.density ?? 100) / 100),
    userMaskFeather: Math.max(0, layer.mask.featherPx ?? 0),
    imageData: {
      width: doc.width,
      height: doc.height,
      data: maskRgba,
    },
  };
}

function buildPsdTextData(layer: StudioLayerNode): LayerTextData | undefined {
  if (layer.kind !== 'text' || !layer.text) return undefined;
  const t = layer.text;
  const [r, g, b] = parseColorToRgb(t.fillColor || '#3B1F16');
  const [sr, sg, sb] = parseColorToRgb(t.strokeColor || '#3B1F16');
  const sx = (layer.transform.flipH ? -1 : 1) * (layer.transform.scaleX || 1);
  const sy = (layer.transform.flipV ? -1 : 1) * (layer.transform.scaleY || 1);
  const rad = ((layer.transform.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const justification =
    t.align === 'left' ? 'left' : t.align === 'right' ? 'right' : 'center';

  return {
    text: (t.text || 'Oink!').replace(/\n/g, '\r'),
    transform: [
      sx * cos,
      sx * sin,
      -sy * sin,
      sy * cos,
      layer.transform.x,
      layer.transform.y,
    ],
    style: {
      font: { name: t.customFontName || t.fontFamily || 'Fredoka' },
      fontSize: Math.max(6, t.fontSize || 48),
      fauxBold: (t.fontWeight ?? 700) >= 700,
      fauxItalic: t.fontStyle === 'italic',
      tracking: Math.round((t.letterSpacing ?? 0) * 10),
      fillFlag: true,
      fillColor: { r, g, b },
      strokeFlag: (t.strokeWidth ?? 0) > 0,
      strokeColor: { r: sr, g: sg, b: sb },
      outlineWidth: t.strokeWidth ?? 0,
    },
    paragraphStyle: {
      justification,
    },
  };
}

export interface ExportStudioPsdOptions {
  doc: StudioDocument;
  tileStore: TileStore;
  assetStore: AssetStore;
  /** Optional pre-rendered full-resolution composite bitmap. */
  compositeBitmap?: RawBitmap;
  /**
   * Optional custom per-layer full-resolution renderer. When `ignoreMask` is true,
   * the layer body should be rendered WITHOUT its raster mask applied so the mask
   * stays editable in Photoshop without being double-applied.
   */
  renderLayerBitmap?: (layerId: string, opts: { ignoreMask: boolean }) => RawBitmap;
}

export interface ExportStudioPsdResult {
  bytes: Uint8Array;
  summary: {
    width: number;
    height: number;
    layerCount: number;
    groupCount: number;
    maskCount: number;
    textLayerCount: number;
  };
}

/**
 * Renders a single non-group layer in full resolution using the pure Canvas2D/software
 * compositor, optionally bypassing its raster mask so the mask exports separately.
 */
function renderSingleLayerDefault(
  layerId: string,
  doc: StudioDocument,
  tileStore: TileStore,
  assetStore: AssetStore,
  ignoreMask: boolean
): RawBitmap {
  const original = doc.layersById[layerId];
  if (!original) {
    return { width: doc.width, height: doc.height, data: new Uint8ClampedArray(doc.width * doc.height * 4) };
  }
  const clonedLayer: StudioLayerNode = JSON.parse(JSON.stringify(original)) as StudioLayerNode;
  clonedLayer.visible = true;
  clonedLayer.opacity = 100;
  clonedLayer.fillOpacity = 100;
  clonedLayer.blendMode = 'normal';
  clonedLayer.clippingMask = false;
  if (ignoreMask && clonedLayer.mask) {
    clonedLayer.mask = { ...clonedLayer.mask, enabled: false };
  }

  const singleDoc: StudioDocument = {
    ...doc,
    background: 'transparent',
    rootOrder: [layerId],
    layersById: { [layerId]: clonedLayer },
    childOrderByGroup: {},
  };
  return compositeDocumentToBitmap(singleDoc, tileStore, assetStore);
}

/**
 * Exports a full PigTure Studio Pro document into an editable, multi-layer Adobe PSD
 * (`ag-psd` `writePsd`), preserving nested Layer Groups (`Pass Through` & isolated),
 * raster/image/vector/fill/text layers, editable Text metadata, Layer Masks,
 * Clipping Masks, Opacity & Fill Opacity, Lock flags, and all 27 blend modes.
 */
export function exportStudioDocumentToPsd(opts: ExportStudioPsdOptions): ExportStudioPsdResult {
  ensureAgPsdNodeShim();
  const { doc, tileStore, assetStore } = opts;

  const composite =
    opts.compositeBitmap ?? compositeDocumentToBitmap(doc, tileStore, assetStore);

  const stats = {
    layerCount: 0,
    groupCount: 0,
    maskCount: 0,
    textLayerCount: 0,
  };

  const renderLayer = (layerId: string, ignoreMask: boolean): RawBitmap => {
    if (opts.renderLayerBitmap) {
      return opts.renderLayerBitmap(layerId, { ignoreMask });
    }
    return renderSingleLayerDefault(layerId, doc, tileStore, assetStore, ignoreMask);
  };

  const convertNodeList = (ids: string[]): PsdLayer[] => {
    const out: PsdLayer[] = [];
    for (const id of ids) {
      const node = doc.layersById[id];
      if (!node) continue;

      const psdMask = buildPsdMaskForLayer(node, doc, tileStore);
      if (psdMask) stats.maskCount++;

      const protectedFlags =
        node.locks.all || node.locks.pixels || node.locks.position || node.locks.transparent
          ? {
              transparency: Boolean(node.locks.transparent || node.locks.all),
              composite: Boolean(node.locks.pixels || node.locks.all),
              position: Boolean(node.locks.position || node.locks.all),
            }
          : undefined;

      if (node.kind === 'group') {
        stats.groupCount++;
        const childIds = doc.childOrderByGroup[node.id] ?? [];
        const psdGroup: PsdLayer = {
          name: node.name || 'Group',
          opened: !node.collapsed,
          hidden: !node.visible,
          opacity: clamp01((node.opacity ?? 100) / 100),
          blendMode: studioBlendToPsd(node.blendMode || 'pass-through'),
          protected: protectedFlags,
          mask: psdMask,
          children: convertNodeList(childIds),
        };
        out.push(psdGroup);
        continue;
      }

      if (node.kind === 'adjustment') {
        // Export adjustment layers as named transparent placeholder layers with opacity/mask preserved
        // so PSD readers never crash on custom Studio shaders while keeping stack structure intact
        stats.layerCount++;
        const emptyBmp: RawBitmap = {
          width: 1,
          height: 1,
          data: new Uint8ClampedArray(4),
        };
        out.push({
          name: `${node.name || 'Adjustment'} [Studio Adjustment]`,
          left: 0,
          top: 0,
          right: 1,
          bottom: 1,
          hidden: !node.visible,
          opacity: clamp01((node.opacity ?? 100) / 100),
          fillOpacity: clamp01((node.fillOpacity ?? 100) / 100),
          blendMode: studioBlendToPsd(node.blendMode),
          clipping: Boolean(node.clippingMask),
          protected: protectedFlags,
          mask: psdMask,
          imageData: toPsdImageData(emptyBmp),
        });
        continue;
      }

      stats.layerCount++;
      const hasRasterMask = Boolean(psdMask);
      const bmp = renderLayer(node.id, hasRasterMask);
      const textData = buildPsdTextData(node);
      if (textData) stats.textLayerCount++;

      const psdLayer: PsdLayer = {
        name: node.name || 'Layer',
        left: 0,
        top: 0,
        right: bmp.width,
        bottom: bmp.height,
        hidden: !node.visible,
        opacity: clamp01((node.opacity ?? 100) / 100),
        fillOpacity: clamp01((node.fillOpacity ?? 100) / 100),
        blendMode: studioBlendToPsd(node.blendMode),
        clipping: Boolean(node.clippingMask),
        protected: protectedFlags,
        mask: psdMask,
        text: textData,
        imageData: toPsdImageData(bmp),
      };
      out.push(psdLayer);
    }
    return out;
  };

  const psdDoc: Psd = {
    width: doc.width,
    height: doc.height,
    channels: 4,
    bitsPerChannel: 8,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: doc.dpi || 72,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: doc.dpi || 72,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
    imageData: toPsdImageData(composite),
    children: convertNodeList(doc.rootOrder),
  };

  const buffer = writePsd(psdDoc, { noBackground: true });
  return {
    bytes: new Uint8Array(buffer),
    summary: {
      width: doc.width,
      height: doc.height,
      ...stats,
    },
  };
}

// --- Editable Layered PSD Import (`ag-psd` `readPsd`) ---

export interface ImportPsdResult {
  doc: StudioDocument;
  assets: Record<string, RawBitmap>;
  maskTiles: Array<{ tileLayerId: string; width: number; height: number; rgba: Uint8ClampedArray }>;
  summary: {
    width: number;
    height: number;
    dpi: number;
    layerCount: number;
    groupCount: number;
    textLayerCount: number;
    maskCount: number;
    clippingCount: number;
    usedCompositeFallback: boolean;
  };
}

function extractPsdPixelData(layer: PsdLayer): RawBitmap | null {
  if (layer.imageData && layer.imageData.width > 0 && layer.imageData.height > 0) {
    const src = layer.imageData.data;
    const clamped =
      src instanceof Uint8ClampedArray
        ? new Uint8ClampedArray(src)
        : new Uint8ClampedArray(src.length);
    if (!(src instanceof Uint8ClampedArray)) {
      for (let i = 0; i < src.length; i++) {
        clamped[i] = Math.max(0, Math.min(255, Math.round(src[i])));
      }
    }
    return {
      width: layer.imageData.width,
      height: layer.imageData.height,
      data: clamped,
    };
  }
  if (layer.canvas && typeof document !== 'undefined') {
    const ctx = layer.canvas.getContext('2d');
    if (ctx && layer.canvas.width > 0 && layer.canvas.height > 0) {
      const id = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
      return { width: id.width, height: id.height, data: id.data };
    }
  }
  return null;
}

function reconstructPsdMaskBitmap(
  mask: LayerMaskData,
  docW: number,
  docH: number
): Uint8ClampedArray | null {
  const fillVal = Math.max(0, Math.min(255, Math.round(mask.defaultColor ?? 255)));
  const out = new Uint8ClampedArray(docW * docH * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = fillVal;
    out[i + 1] = fillVal;
    out[i + 2] = fillVal;
    out[i + 3] = 255;
  }

  let maskBmp: RawBitmap | null = null;
  if (mask.imageData && mask.imageData.width > 0 && mask.imageData.height > 0) {
    maskBmp = {
      width: mask.imageData.width,
      height: mask.imageData.height,
      data: new Uint8ClampedArray(mask.imageData.data),
    };
  } else if (mask.canvas && typeof document !== 'undefined') {
    const ctx = mask.canvas.getContext('2d');
    if (ctx && mask.canvas.width > 0 && mask.canvas.height > 0) {
      const id = ctx.getImageData(0, 0, mask.canvas.width, mask.canvas.height);
      maskBmp = { width: id.width, height: id.height, data: id.data };
    }
  }

  if (!maskBmp) return out;

  const left = Math.round(mask.left ?? 0);
  const top = Math.round(mask.top ?? 0);
  for (let y = 0; y < maskBmp.height; y++) {
    const dy = top + y;
    if (dy < 0 || dy >= docH) continue;
    for (let x = 0; x < maskBmp.width; x++) {
      const dx = left + x;
      if (dx < 0 || dx >= docW) continue;
      const si = (y * maskBmp.width + x) * 4;
      const di = (dy * docW + dx) * 4;
      const v = maskBmp.data[si];
      out[di] = v;
      out[di + 1] = v;
      out[di + 2] = v;
      out[di + 3] = 255;
    }
  }
  return out;
}

/**
 * Imports a multi-layer Adobe `.psd` file 100% client-side via `ag-psd` (`readPsd`),
 * reconstructing nested Layer Groups, editable Text layers, raster/image layers at
 * their exact bounds, Layer Masks, Clipping Masks, Opacity & Fill Opacity, Lock flags,
 * and all 27+1 Blend Modes (with graceful composite/raster fallback for Photoshop-only FX).
 */
export function importPsdToStudioDocument(
  buffer: ArrayBuffer | Uint8Array,
  fileName = 'Imported.psd'
): ImportPsdResult {
  ensureAgPsdNodeShim();
  const psd = readPsd(buffer, { useImageData: true });
  const width = Math.max(1, Math.round(psd.width || 900));
  const height = Math.max(1, Math.round(psd.height || 600));
  const dpi = Math.max(
    72,
    Math.round(psd.imageResources?.resolutionInfo?.horizontalResolution || 72)
  );
  const cleanName = fileName.replace(/\.(psd|psb)$/i, '').trim() || 'Imported PSD';

  const doc: StudioDocument = {
    id: makeStudioId('doc'),
    schemaVersion: 2,
    name: cleanName,
    width,
    height,
    dpi,
    background: 'transparent',
    backgroundColor: '#FFFFFF',
    rootOrder: [],
    layersById: {},
    childOrderByGroup: {},
    guides: [],
    seamlessWrap: { enabled: false, previewMode: 'grid' },
    colorProofing: 'none',
    safeZoneOverlay: 'none',
    snapshots: [],
  };

  const assets: Record<string, RawBitmap> = {};
  const maskTiles: Array<{ tileLayerId: string; width: number; height: number; rgba: Uint8ClampedArray }> = [];
  const summary = {
    width,
    height,
    dpi,
    layerCount: 0,
    groupCount: 0,
    textLayerCount: 0,
    maskCount: 0,
    clippingCount: 0,
    usedCompositeFallback: false,
  };

  const attachMaskIfPresent = (psdLayer: PsdLayer) => {
    if (!psdLayer.mask) return undefined;
    const rgba = reconstructPsdMaskBitmap(psdLayer.mask, width, height);
    if (!rgba) return undefined;
    const tileLayerId = makeStudioId('mask');
    maskTiles.push({ tileLayerId, width, height, rgba });
    summary.maskCount++;

    const rawDensity = psdLayer.mask.userMaskDensity;
    const densityPct =
      rawDensity === undefined
        ? 100
        : rawDensity <= 1
          ? Math.round(rawDensity * 100)
          : Math.round((rawDensity / 255) * 100);

    return {
      enabled: !psdLayer.mask.disabled,
      linked: psdLayer.mask.positionRelativeToLayer !== false,
      inverted: false,
      density: Math.max(0, Math.min(100, densityPct)),
      featherPx: Math.max(0, Math.min(64, Math.round(psdLayer.mask.userMaskFeather ?? 0))),
      tileLayerId,
    };
  };

  const mapLocks = (psdLayer: PsdLayer) => {
    const p = psdLayer.protected;
    if (!p) return createDefaultLocks();
    const all = Boolean(p.transparency && p.composite && p.position);
    return {
      transparent: Boolean(p.transparency || psdLayer.transparencyProtected),
      pixels: Boolean(p.composite),
      position: Boolean(p.position),
      all,
    };
  };

  const visitChildren = (children: PsdLayer[], parentId: string | null): string[] => {
    const order: string[] = [];
    for (const child of children) {
      const opacityPct = Math.round(clamp01(child.opacity ?? 1) * 100);
      const fillOpacityPct = Math.round(clamp01(child.fillOpacity ?? 1) * 100);
      const visible = !child.hidden;
      const clippingMask = Boolean(child.clipping);
      if (clippingMask) summary.clippingCount++;

      // 1. Nested Layer Group
      if (Array.isArray(child.children)) {
        const groupId = makeStudioId('grp');
        summary.groupCount++;
        const groupNode: StudioLayerNode = {
          id: groupId,
          parentId,
          name: child.name || 'Folder',
          kind: 'group',
          visible,
          locks: mapLocks(child),
          opacity: opacityPct,
          fillOpacity: 100,
          blendMode: psdBlendToStudio(child.blendMode, true),
          clippingMask,
          transform: createDefaultTransform(width / 2, height / 2, 1),
          mask: attachMaskIfPresent(child),
          styles: createDefaultStyles(),
          smartFilters: [],
          collapsed: child.opened === false,
        };
        doc.layersById[groupId] = groupNode;
        doc.childOrderByGroup[groupId] = visitChildren(child.children, groupId);
        order.push(groupId);
        continue;
      }

      // 2. Editable Text Layer
      if (child.text && typeof child.text.text === 'string' && child.text.text.trim().length > 0) {
        const textId = makeStudioId('txt');
        summary.layerCount++;
        summary.textLayerCount++;

        const firstRunStyle = child.text.styleRuns?.[0]?.style;
        const style = child.text.style ?? firstRunStyle ?? {};
        const tr = child.text.transform;
        const left = child.left ?? 0;
        const top = child.top ?? 0;
        const right = child.right ?? left + 200;
        const bottom = child.bottom ?? top + 60;

        let cx = (left + right) * 0.5;
        let cy = (top + bottom) * 0.5;
        let rotation = 0;
        let scaleX = 1;
        let scaleY = 1;
        if (Array.isArray(tr) && tr.length >= 6) {
          const [a, b, c, d, tx, ty] = tr;
          if (Number.isFinite(tx) && Number.isFinite(ty)) {
            cx = tx;
            cy = ty;
          }
          scaleX = Math.max(0.05, Math.hypot(a, b) || 1);
          scaleY = Math.max(0.05, Math.hypot(c, d) || 1);
          rotation = Math.round((Math.atan2(b, a) * 180) / Math.PI);
        }

        const just = child.text.paragraphStyle?.justification ?? 'center';
        const align: 'left' | 'center' | 'right' =
          just.includes('left') ? 'left' : just.includes('right') ? 'right' : 'center';

        const fontSize = Math.max(8, Math.min(400, Math.round(style.fontSize ?? 42)));
        const fontFamily = style.font?.name || 'Fredoka';
        const fillColor = psdColorToHex(style.fillColor, '#3B1F16');
        const strokeColor = psdColorToHex(style.strokeColor, '#3B1F16');
        const strokeWidth = style.strokeFlag ? Math.max(0, Math.round(style.outlineWidth ?? 0)) : 0;

        const textNode: StudioLayerNode = {
          id: textId,
          parentId,
          name: child.name || 'Text Layer',
          kind: 'text',
          visible,
          locks: mapLocks(child),
          opacity: opacityPct,
          fillOpacity: fillOpacityPct,
          blendMode: psdBlendToStudio(child.blendMode, false),
          clippingMask,
          transform: {
            ...createDefaultTransform(cx, cy, 1),
            scaleX,
            scaleY,
            rotation,
          },
          mask: attachMaskIfPresent(child),
          styles: createDefaultStyles(),
          smartFilters: [],
          text: {
            text: child.text.text.replace(/\r\n?/g, '\n'),
            fontSize,
            fontFamily,
            fontWeight: style.fauxBold ? 800 : 600,
            fontStyle: style.fauxItalic ? 'italic' : 'normal',
            align,
            lineHeight: 1.18,
            letterSpacing: style.tracking ? Math.round(style.tracking / 10) : 0,
            fillColor,
            strokeColor,
            strokeWidth,
          },
        };
        doc.layersById[textId] = textNode;
        order.push(textId);
        continue;
      }

      // 3. Raster / Pixel / Fallback Layer
      const bmp = extractPsdPixelData(child);
      if (bmp && bmp.width > 0 && bmp.height > 0) {
        const layerId = makeStudioId('img');
        const assetId = makeStudioId('asset');
        assets[assetId] = bmp;
        summary.layerCount++;

        const left = child.left ?? 0;
        const top = child.top ?? 0;
        const cx = left + bmp.width * 0.5;
        const cy = top + bmp.height * 0.5;

        const imgNode: StudioLayerNode = {
          id: layerId,
          parentId,
          name: child.name || 'Layer',
          kind: 'image',
          visible,
          locks: mapLocks(child),
          opacity: opacityPct,
          fillOpacity: fillOpacityPct,
          blendMode: psdBlendToStudio(child.blendMode, false),
          clippingMask,
          transform: createDefaultTransform(cx, cy, 1),
          mask: attachMaskIfPresent(child),
          styles: createDefaultStyles(),
          smartFilters: [],
          imageAssetId: assetId,
        };
        doc.layersById[layerId] = imgNode;
        order.push(layerId);
      }
    }
    return order;
  };

  if (Array.isArray(psd.children) && psd.children.length > 0) {
    doc.rootOrder = visitChildren(psd.children, null);
  }

  // Graceful fallback to flattened composite if the PSD had no readable child layers
  if (doc.rootOrder.length === 0) {
    const compBmp = extractPsdPixelData(psd as unknown as PsdLayer);
    if (compBmp) {
      const layerId = makeStudioId('img');
      const assetId = makeStudioId('asset');
      assets[assetId] = compBmp;
      summary.layerCount = 1;
      summary.usedCompositeFallback = true;
      doc.layersById[layerId] = {
        id: layerId,
        parentId: null,
        name: cleanName,
        kind: 'image',
        visible: true,
        locks: createDefaultLocks(),
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(width * 0.5, height * 0.5, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        imageAssetId: assetId,
      };
      doc.rootOrder.push(layerId);
    }
  }

  return { doc, assets, maskTiles, summary };
}
