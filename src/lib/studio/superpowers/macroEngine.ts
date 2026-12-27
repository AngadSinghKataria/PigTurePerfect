import JSZip from 'jszip';
import type { RawBitmap } from '@/lib/engines/resample';
import { createDefaultAdjustmentConfig } from '../compositor/adjustmentShaders';
import { createDefaultSmartFilterNode } from '../compositor/filterShaders';
import { LAYER_STYLE_PRESETS } from '../compositor/layerStyleShaders';
import { compositeDocumentToBitmap } from '../compositor/canvas2dCompositor';
import { AssetStore, TileStore } from '../tileStore';
import {
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  flattenLayerIdsBottomToTop,
  makeStudioId,
  type AdjustmentConfig,
  type ColorReplacementRule,
  type LayerStylesConfig,
  type MacroStep,
  type MacroStepKind,
  type Phase3AdjustmentType,
  type SmartFilterKind,
  type StudioDocument,
  type StudioLayerNode,
  type StudioMacroRecipe,
  type TextLayerPayload,
  type VectorShapePayload,
} from '../types';
import { createColorReplacementRule } from './colorIntel';

export const PIGRECIPE_FORMAT_TAG = 'pigture-studio-recipe-v1';

export function createMacroStep(
  kind: MacroStepKind,
  label: string,
  params: Record<string, unknown>
): MacroStep {
  return {
    id: makeStudioId('mstep'),
    kind,
    label,
    enabled: true,
    params: JSON.parse(JSON.stringify(params)) as Record<string, unknown>,
  };
}

export function createEmptyMacroRecipe(name = 'My Custom Recipe'): StudioMacroRecipe {
  return {
    id: makeStudioId('macro'),
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name,
    description: 'Recorded sequence of non-destructive PigTure Studio edits.',
    category: 'Custom',
    createdAt: Date.now(),
    steps: [],
  };
}

/**
 * 5 delightful built-in starter recipes covering film grading, social pop,
 * crisp B&W print, playful piggy sticker badge, and clean brand watermarking.
 */
export const STARTER_MACRO_RECIPES: ReadonlyArray<StudioMacroRecipe> = [
  {
    id: 'starter-warm-film-glow',
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name: 'Warm Film Glow',
    description: 'Cozy golden-hour amber warmth, gentle color pop, soft film grain & dreamy vignette.',
    category: 'Starter',
    badge: 'Film',
    createdAt: 1735689600000,
    steps: [
      {
        id: 'wfg-1',
        kind: 'add-adjustment',
        label: 'Warming Amber Photo Filter (28%)',
        enabled: true,
        params: {
          name: 'Warm Film Tint',
          adjustment: {
            type: 'photo-filter',
            params: { color: '#EC8A00', density: 28, preserveLuminosity: true },
          },
        },
      },
      {
        id: 'wfg-2',
        kind: 'add-adjustment',
        label: 'Gentle Color Pop (+20 Vibrance)',
        enabled: true,
        params: {
          name: 'Warm Glow Pop',
          adjustment: {
            type: 'vibrance',
            params: { vibrance: 20, saturation: 6 },
          },
        },
      },
      {
        id: 'wfg-3',
        kind: 'add-smart-filter',
        label: 'Analog Film Grain (18%)',
        enabled: true,
        params: {
          filterKind: 'grain',
          filterParams: { amount: 18, size: 1.2, monochromatic: true },
        },
      },
      {
        id: 'wfg-4',
        kind: 'add-smart-filter',
        label: 'Cozy Edge Vignette (36%)',
        enabled: true,
        params: {
          filterKind: 'vignette',
          filterParams: { strength: 36, midpoint: 55, feather: 55 },
        },
      },
    ],
  },
  {
    id: 'starter-social-thumbnail-pop',
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name: 'Social Thumbnail Pop',
    description: 'Punchy color vibrance, crisp sharpening & bold high-contrast headline text ready for feeds.',
    category: 'Starter',
    badge: 'Viral',
    createdAt: 1735689600000,
    steps: [
      {
        id: 'stp-1',
        kind: 'add-adjustment',
        label: 'Punchy Vibrance (+38) & Saturation (+12)',
        enabled: true,
        params: {
          name: 'Thumbnail Color Pop',
          adjustment: {
            type: 'vibrance',
            params: { vibrance: 38, saturation: 12 },
          },
        },
      },
      {
        id: 'stp-2',
        kind: 'add-smart-filter',
        label: 'Crisp Unsharp Mask (135%)',
        enabled: true,
        params: {
          filterKind: 'unsharp-mask',
          filterParams: { amount: 135, radius: 1.4, threshold: 3 },
        },
      },
      {
        id: 'stp-3',
        kind: 'add-text-watermark',
        label: 'Bold Top Headline ("MUST SEE!")',
        enabled: true,
        params: {
          name: 'Thumbnail Headline',
          text: 'MUST SEE!',
          fontSizeRatio: 0.11,
          fillColor: '#FFD23F',
          strokeColor: '#3B1F16',
          strokeWidth: 7,
          position: 'top-center',
          opacity: 100,
        },
      },
      {
        id: 'stp-4',
        kind: 'apply-layer-style',
        label: 'Comic Pop Shadow (fx)',
        enabled: true,
        params: { presetId: 'comic-pop' },
      },
    ],
  },
  {
    id: 'starter-crisp-bw-print',
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name: 'Crisp B&W Print',
    description: 'Timeless gallery monochrome with rich contrast, micro-sharpening & subtle print vignette.',
    category: 'Starter',
    badge: 'B&W',
    createdAt: 1735689600000,
    steps: [
      {
        id: 'cbw-1',
        kind: 'add-adjustment',
        label: 'Black & White Studio Mix',
        enabled: true,
        params: {
          name: 'Gallery B&W',
          adjustment: {
            type: 'black-white',
            params: { reds: 52, yellows: 70, greens: 40, cyans: 45, blues: 18, magentas: 65, tintColor: '#FFFFFF', tintStrength: 0 },
          },
        },
      },
      {
        id: 'cbw-2',
        kind: 'add-adjustment',
        label: 'Print Contrast (+22) & Lift (+5)',
        enabled: true,
        params: {
          name: 'Print Contrast',
          adjustment: {
            type: 'brightness-contrast',
            params: { brightness: 5, contrast: 22 },
          },
        },
      },
      {
        id: 'cbw-3',
        kind: 'add-smart-filter',
        label: 'Print Detail Sharpen (115%)',
        enabled: true,
        params: {
          filterKind: 'unsharp-mask',
          filterParams: { amount: 115, radius: 1.2, threshold: 2 },
        },
      },
      {
        id: 'cbw-4',
        kind: 'add-smart-filter',
        label: 'Subtle Frame Vignette (24%)',
        enabled: true,
        params: {
          filterKind: 'vignette',
          filterParams: { strength: 24, midpoint: 60, feather: 60 },
        },
      },
    ],
  },
  {
    id: 'starter-piggy-sticker-badge',
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name: 'Piggy Sticker Badge',
    description: 'Stamps a cute die-cut Piggy corner badge with white sticker outline & friendly caption.',
    category: 'Starter',
    badge: 'Cute',
    createdAt: 1735689600000,
    steps: [
      {
        id: 'psb-1',
        kind: 'add-shape-badge',
        label: 'Stamp Piggy Corner Badge',
        enabled: true,
        params: {
          name: 'Piggy Sticker Badge',
          shapeType: 'pig',
          fillColor: '#FF85B3',
          strokeColor: '#3B1F16',
          sizeRatio: 0.22,
          position: 'bottom-right',
        },
      },
      {
        id: 'psb-2',
        kind: 'apply-layer-style',
        label: 'Die-Cut Sticker Outline (fx)',
        enabled: true,
        params: { presetId: 'sticker-outline' },
      },
      {
        id: 'psb-3',
        kind: 'add-text-watermark',
        label: 'Playful Corner Signature ("Oink-tastic!")',
        enabled: true,
        params: {
          name: 'Piggy Caption',
          text: 'Oink-tastic!',
          fontSizeRatio: 0.065,
          fillColor: '#FFFFFF',
          strokeColor: '#3B1F16',
          strokeWidth: 5,
          position: 'bottom-left',
          opacity: 95,
        },
      },
    ],
  },
  {
    id: 'starter-clean-watermark',
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name: 'Clean Brand Watermark',
    description: 'Gentle glow-up + tidy semi-transparent corner watermark ready for client proofs.',
    category: 'Starter',
    badge: 'Batch',
    createdAt: 1735689600000,
    steps: [
      {
        id: 'cbm-1',
        kind: 'add-adjustment',
        label: 'Subtle Color Glow-Up',
        enabled: true,
        params: {
          name: 'Proof Glow-Up',
          adjustment: {
            type: 'basic-glow',
            brightness: 103,
            contrast: 107,
            saturation: 108,
            hue: 0,
            blur: 0,
          },
        },
      },
      {
        id: 'cbm-2',
        kind: 'add-text-watermark',
        label: 'Corner Watermark ("© PigTure Perfect")',
        enabled: true,
        params: {
          name: 'Brand Watermark',
          text: '© PigTure Perfect',
          fontSizeRatio: 0.045,
          fillColor: '#FFFFFF',
          strokeColor: '#3B1F16',
          strokeWidth: 3,
          position: 'bottom-right',
          opacity: 72,
        },
      },
    ],
  },
];

// =========================================================================
// Portable .pigrecipe.json Serialization & Validation
// =========================================================================

export function serializeMacroRecipe(recipe: StudioMacroRecipe): string {
  const payload = {
    format: PIGRECIPE_FORMAT_TAG,
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    id: recipe.id,
    name: recipe.name,
    description: recipe.description,
    category: recipe.category,
    badge: recipe.badge,
    createdAt: recipe.createdAt,
    steps: recipe.steps.map((s) => ({
      id: s.id,
      kind: s.kind,
      label: s.label,
      enabled: s.enabled !== false,
      params: s.params ?? {},
    })),
  };
  return JSON.stringify(payload, null, 2);
}

const VALID_STEP_KINDS = new Set<MacroStepKind>([
  'add-adjustment',
  'add-smart-filter',
  'apply-layer-style',
  'add-color-swap',
  'add-text-watermark',
  'add-shape-badge',
  'crop-aspect',
  'resize-canvas',
]);

export function parseMacroRecipe(jsonText: string): StudioMacroRecipe {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    throw new Error('Could not read recipe file — please pick a valid .pigrecipe.json file.');
  }

  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.steps)) {
    throw new Error('This file is missing recipe steps. Please pick a valid .pigrecipe.json file.');
  }

  const steps: MacroStep[] = [];
  for (const item of raw.steps as Array<Record<string, unknown>>) {
    if (!item || typeof item !== 'object') continue;
    const kind = String(item.kind ?? '') as MacroStepKind;
    if (!VALID_STEP_KINDS.has(kind)) continue;
    steps.push({
      id: typeof item.id === 'string' && item.id ? item.id : makeStudioId('mstep'),
      kind,
      label: typeof item.label === 'string' && item.label ? item.label : `Step: ${kind}`,
      enabled: item.enabled !== false,
      params:
        item.params && typeof item.params === 'object'
          ? (item.params as Record<string, unknown>)
          : {},
    });
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeStudioId('macro'),
    schemaVersion: 1,
    app: 'PigTure Studio Pro',
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Imported Recipe',
    description:
      typeof raw.description === 'string'
        ? raw.description
        : 'Imported portable .pigrecipe.json recipe.',
    category: 'Custom',
    badge: typeof raw.badge === 'string' ? raw.badge : 'Imported',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    steps,
  };
}

// =========================================================================
// Deterministic Macro Replay Engine (Single Doc + Batch Photos)
// =========================================================================

function resolvePlacementCoords(
  position: string,
  docW: number,
  docH: number,
  padX = 0.14,
  padY = 0.13
): { x: number; y: number } {
  switch (position) {
    case 'top-left':
      return { x: Math.round(docW * padX), y: Math.round(docH * padY) };
    case 'top-center':
      return { x: Math.round(docW * 0.5), y: Math.round(docH * padY) };
    case 'top-right':
      return { x: Math.round(docW * (1 - padX)), y: Math.round(docH * padY) };
    case 'bottom-left':
      return { x: Math.round(docW * (padX + 0.06)), y: Math.round(docH * (1 - padY)) };
    case 'bottom-center':
      return { x: Math.round(docW * 0.5), y: Math.round(docH * (1 - padY)) };
    case 'bottom-right':
      return { x: Math.round(docW * (1 - padX - 0.04)), y: Math.round(docH * (1 - padY)) };
    case 'center':
    default:
      return { x: Math.round(docW * 0.5), y: Math.round(docH * 0.5) };
  }
}

function findPrimaryVisualLayer(doc: StudioDocument): StudioLayerNode | null {
  const ordered = flattenLayerIdsBottomToTop(doc);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const l = doc.layersById[ordered[i]];
    if (l && (l.kind === 'image' || l.kind === 'raster')) return l;
  }
  for (let i = ordered.length - 1; i >= 0; i--) {
    const l = doc.layersById[ordered[i]];
    if (l && l.kind !== 'adjustment' && l.kind !== 'group') return l;
  }
  return null;
}

export interface MacroReplayResult {
  appliedSteps: number;
  lastCreatedLayerId: string | null;
  summary: string;
}

/**
 * Replays every enabled step of a `StudioMacroRecipe` onto `doc` in-place
 * (mutating a cloned draft inside `commitDoc` or a fresh batch document).
 */
export function applyMacroToDocument(
  doc: StudioDocument,
  recipe: StudioMacroRecipe
): MacroReplayResult {
  let appliedSteps = 0;
  let lastTargetLayerId: string | null = null;

  for (const step of recipe.steps) {
    if (!step.enabled) continue;
    const p = step.params ?? {};

    switch (step.kind) {
      case 'add-adjustment': {
        let adj: AdjustmentConfig;
        if (p.adjustment && typeof p.adjustment === 'object') {
          adj = JSON.parse(JSON.stringify(p.adjustment)) as AdjustmentConfig;
        } else {
          const adjType = (p.adjustmentType as Phase3AdjustmentType | 'basic-glow') || 'vibrance';
          adj =
            adjType === 'basic-glow'
              ? {
                  type: 'basic-glow',
                  brightness: Number(p.brightness ?? 105),
                  contrast: Number(p.contrast ?? 112),
                  saturation: Number(p.saturation ?? 115),
                  hue: Number(p.hue ?? 0),
                  blur: Number(p.blur ?? 0),
                }
              : createDefaultAdjustmentConfig(adjType);
        }
        const id = makeStudioId('adj');
        const node: StudioLayerNode = {
          id,
          parentId: null,
          name: typeof p.name === 'string' && p.name ? p.name : step.label,
          kind: 'adjustment',
          visible: true,
          locks: createDefaultLocks(),
          colorTag: 'yellow',
          opacity: typeof p.opacity === 'number' ? Math.max(0, Math.min(100, p.opacity)) : 100,
          fillOpacity: 100,
          blendMode: 'normal',
          clippingMask: false,
          transform: createDefaultTransform(doc.width / 2, doc.height / 2, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          adjustment: adj,
        };
        doc.layersById[id] = node;
        doc.rootOrder.push(id);
        lastTargetLayerId = id;
        appliedSteps++;
        break;
      }

      case 'add-smart-filter': {
        const target =
          (lastTargetLayerId &&
          doc.layersById[lastTargetLayerId] &&
          doc.layersById[lastTargetLayerId].kind !== 'adjustment'
            ? doc.layersById[lastTargetLayerId]
            : null) ?? findPrimaryVisualLayer(doc);
        if (!target) break;
        const kind = (p.filterKind as SmartFilterKind) || 'vignette';
        const filterNode = createDefaultSmartFilterNode(kind);
        if (p.filterParams && typeof p.filterParams === 'object') {
          filterNode.params = {
            ...filterNode.params,
            ...(p.filterParams as Record<string, number | string | boolean>),
          };
        }
        if (typeof p.opacity === 'number') {
          filterNode.opacity = Math.max(0, Math.min(100, p.opacity));
        }
        target.smartFilters = [...(target.smartFilters ?? []), filterNode];
        appliedSteps++;
        break;
      }

      case 'apply-layer-style': {
        const target =
          (lastTargetLayerId &&
          doc.layersById[lastTargetLayerId] &&
          doc.layersById[lastTargetLayerId].kind !== 'adjustment'
            ? doc.layersById[lastTargetLayerId]
            : null) ?? findPrimaryVisualLayer(doc);
        if (!target) break;
        if (p.styles && typeof p.styles === 'object') {
          target.styles = JSON.parse(JSON.stringify(p.styles)) as LayerStylesConfig;
          appliedSteps++;
        } else {
          const presetId = typeof p.presetId === 'string' ? p.presetId : 'sticker-outline';
          const preset = LAYER_STYLE_PRESETS.find((pr) => pr.id === presetId) ?? LAYER_STYLE_PRESETS[0];
          if (preset) {
            target.styles = JSON.parse(JSON.stringify(preset.styles)) as LayerStylesConfig;
            appliedSteps++;
          }
        }
        break;
      }

      case 'add-color-swap': {
        const srcHex = typeof p.sourceHex === 'string' ? p.sourceHex : '#FF5470';
        const dstHex = typeof p.targetHex === 'string' ? p.targetHex : '#38BDF8';
        const tol = typeof p.tolerance === 'number' ? p.tolerance : 28;
        const soft = typeof p.softness === 'number' ? p.softness : 22;
        const rule: ColorReplacementRule = createColorReplacementRule(srcHex, dstHex, tol, soft);
        if (typeof p.preserveLuminance === 'boolean') {
          rule.preserveLuminance = p.preserveLuminance;
        }
        doc.colorReplacements = [...(doc.colorReplacements ?? []), rule];
        appliedSteps++;
        break;
      }

      case 'add-text-watermark': {
        const minDim = Math.min(doc.width, doc.height);
        const fontSizeRatio = typeof p.fontSizeRatio === 'number' ? p.fontSizeRatio : 0.065;
        const fontSize = Math.max(
          16,
          Math.round(typeof p.fontSize === 'number' ? p.fontSize : minDim * fontSizeRatio)
        );
        const pos = resolvePlacementCoords(
          typeof p.position === 'string' ? p.position : 'bottom-right',
          doc.width,
          doc.height
        );
        const id = makeStudioId('txt');
        const textPayload: TextLayerPayload = {
          text: typeof p.text === 'string' && p.text ? p.text : 'PigTure Perfect',
          fontSize,
          fontFamily: typeof p.fontFamily === 'string' ? p.fontFamily : 'Fredoka',
          fontWeight: typeof p.fontWeight === 'number' ? p.fontWeight : 800,
          align: 'center',
          fillColor: typeof p.fillColor === 'string' ? p.fillColor : '#FFFFFF',
          strokeColor: typeof p.strokeColor === 'string' ? p.strokeColor : '#3B1F16',
          strokeWidth: typeof p.strokeWidth === 'number' ? p.strokeWidth : Math.max(2, Math.round(fontSize * 0.11)),
        };
        const node: StudioLayerNode = {
          id,
          parentId: null,
          name: typeof p.name === 'string' && p.name ? p.name : 'Recipe Text',
          kind: 'text',
          visible: true,
          locks: createDefaultLocks(),
          colorTag: 'pink',
          opacity: typeof p.opacity === 'number' ? Math.max(5, Math.min(100, p.opacity)) : 100,
          fillOpacity: 100,
          blendMode: 'normal',
          clippingMask: false,
          transform: createDefaultTransform(pos.x, pos.y, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          text: textPayload,
        };
        doc.layersById[id] = node;
        doc.rootOrder.push(id);
        lastTargetLayerId = id;
        appliedSteps++;
        break;
      }

      case 'add-shape-badge': {
        const minDim = Math.min(doc.width, doc.height);
        const sizeRatio = typeof p.sizeRatio === 'number' ? p.sizeRatio : 0.22;
        const size = Math.max(40, Math.round(minDim * sizeRatio));
        const pos = resolvePlacementCoords(
          typeof p.position === 'string' ? p.position : 'bottom-right',
          doc.width,
          doc.height,
          0.14,
          0.16
        );
        const id = makeStudioId('vec');
        const vecPayload: VectorShapePayload = {
          shapeType: (p.shapeType as VectorShapePayload['shapeType']) || 'pig',
          width: size,
          height: size,
          fillColor: typeof p.fillColor === 'string' ? p.fillColor : '#FF85B3',
          fillType: 'solid',
          strokeColor: typeof p.strokeColor === 'string' ? p.strokeColor : '#3B1F16',
          strokeWidth: Math.max(3, Math.round(size * 0.04)),
        };
        const node: StudioLayerNode = {
          id,
          parentId: null,
          name: typeof p.name === 'string' && p.name ? p.name : 'Recipe Sticker',
          kind: 'vector',
          visible: true,
          locks: createDefaultLocks(),
          colorTag: 'sky',
          opacity: typeof p.opacity === 'number' ? Math.max(5, Math.min(100, p.opacity)) : 100,
          fillOpacity: 100,
          blendMode: 'normal',
          clippingMask: false,
          transform: createDefaultTransform(pos.x, pos.y, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          vector: vecPayload,
        };
        doc.layersById[id] = node;
        doc.rootOrder.push(id);
        lastTargetLayerId = id;
        appliedSteps++;
        break;
      }

      case 'resize-canvas': {
        const targetW = Math.max(16, Math.min(8192, Math.round(Number(p.width ?? doc.width))));
        const targetH = Math.max(16, Math.min(8192, Math.round(Number(p.height ?? doc.height))));
        const scaleLayers = p.scaleLayers !== false;
        if (scaleLayers) {
          const sx = targetW / Math.max(1, doc.width);
          const sy = targetH / Math.max(1, doc.height);
          const avg = (sx + sy) * 0.5;
          for (const l of Object.values(doc.layersById)) {
            l.transform.x = Math.round(l.transform.x * sx);
            l.transform.y = Math.round(l.transform.y * sy);
            l.transform.scaleX *= sx;
            l.transform.scaleY *= sy;
            if (l.text) l.text.fontSize = Math.max(10, Math.round(l.text.fontSize * avg));
          }
        }
        doc.width = targetW;
        doc.height = targetH;
        appliedSteps++;
        break;
      }

      case 'crop-aspect': {
        const ratioW = Math.max(0.1, Number(p.ratioW ?? 1));
        const ratioH = Math.max(0.1, Number(p.ratioH ?? 1));
        const targetAspect = ratioW / ratioH;
        const curAspect = doc.width / Math.max(1, doc.height);
        let newW = doc.width;
        let newH = doc.height;
        if (curAspect > targetAspect) {
          newW = Math.max(16, Math.round(doc.height * targetAspect));
        } else {
          newH = Math.max(16, Math.round(doc.width / targetAspect));
        }
        const dx = Math.round((doc.width - newW) * 0.5);
        const dy = Math.round((doc.height - newH) * 0.5);
        for (const l of Object.values(doc.layersById)) {
          l.transform.x -= dx;
          l.transform.y -= dy;
        }
        doc.width = newW;
        doc.height = newH;
        appliedSteps++;
        break;
      }
    }
  }

  return {
    appliedSteps,
    lastCreatedLayerId: lastTargetLayerId,
    summary: `Applied "${recipe.name}" (${appliedSteps} step${appliedSteps === 1 ? '' : 's'})!`,
  };
}

export interface BatchPhotoInput {
  name: string;
  canvas?: HTMLCanvasElement;
  bitmap?: RawBitmap;
}

export interface BatchMacroExportOptions {
  format: 'png' | 'jpeg' | 'webp';
  quality?: number; // 0.6..1.0
  onProgress?: (done: number, total: number, currentFile: string) => void;
  encodeCanvas?: (
    canvas: HTMLCanvasElement,
    format: 'png' | 'jpeg' | 'webp',
    quality: number
  ) => Promise<Uint8Array>;
}

export interface BatchMacroExportResult {
  zipBytes: Uint8Array;
  fileNames: string[];
  processedCount: number;
}

function slugifyFileBase(name: string): string {
  const base = name.replace(/\.[^.]+$/, '');
  return (base.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '') || 'photo');
}

/**
 * Replays a Macro Recipe across a batch of local photos and packages every
 * processed image into a single downloadable ZIP archive via existing `jszip`.
 * Works both in the browser (full Canvas2D/WebGL render) and in headless Node tests.
 */
export async function runBatchMacroExport(
  photos: ReadonlyArray<BatchPhotoInput>,
  recipe: StudioMacroRecipe,
  renderDocCanvas: ((doc: StudioDocument, tileStore: TileStore, assetStore: AssetStore) => HTMLCanvasElement) | null,
  options: BatchMacroExportOptions = { format: 'png', quality: 0.92 }
): Promise<BatchMacroExportResult> {
  const zip = new JSZip();
  const format = options.format ?? 'png';
  const ext = format === 'jpeg' ? 'jpg' : format;
  const quality = Math.max(0.5, Math.min(1, options.quality ?? 0.92));
  const recipeSlug = slugifyFileBase(recipe.name);
  const fileNames: string[] = [];

  for (let i = 0; i < photos.length; i++) {
    const item = photos[i];
    options.onProgress?.(i, photos.length, item.name);

    const w = item.canvas ? item.canvas.width : item.bitmap?.width ?? 0;
    const h = item.canvas ? item.canvas.height : item.bitmap?.height ?? 0;
    if (w <= 0 || h <= 0) continue;

    const tileStore = new TileStore();
    const assetStore = new AssetStore();
    const assetId = makeStudioId('batch-asset');
    if (item.canvas) {
      assetStore.registerCanvas(assetId, item.canvas);
    } else if (item.bitmap) {
      assetStore.registerBitmap(assetId, item.bitmap);
    }

    const baseLayerId = makeStudioId('batch-lyr');
    const doc: StudioDocument = {
      id: makeStudioId('batch-doc'),
      schemaVersion: 2,
      name: item.name,
      width: w,
      height: h,
      dpi: 72,
      background: 'white',
      backgroundColor: '#FFFFFF',
      rootOrder: [baseLayerId],
      layersById: {
        [baseLayerId]: {
          id: baseLayerId,
          parentId: null,
          name: item.name,
          kind: 'image',
          visible: true,
          locks: createDefaultLocks(),
          opacity: 100,
          fillOpacity: 100,
          blendMode: 'normal',
          clippingMask: false,
          transform: createDefaultTransform(w / 2, h / 2, 1),
          styles: createDefaultStyles(),
          smartFilters: [],
          imageAssetId: assetId,
        },
      },
      childOrderByGroup: {},
      guides: [],
      seamlessWrap: { enabled: false, previewMode: 'grid' },
      colorProofing: 'none',
      safeZoneOverlay: 'none',
      snapshots: [],
    };

    applyMacroToDocument(doc, recipe);

    const outName = `${String(i + 1).padStart(2, '0')}-${slugifyFileBase(item.name)}-${recipeSlug}.${ext}`;

    if (renderDocCanvas && typeof document !== 'undefined') {
      const rendered = renderDocCanvas(doc, tileStore, assetStore);
      let bytes: Uint8Array;
      if (options.encodeCanvas) {
        bytes = await options.encodeCanvas(rendered, format, quality);
      } else {
        const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
        const blob = await new Promise<Blob>((resolve, reject) =>
          rendered.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas encode failed'))), mime, quality)
        );
        bytes = new Uint8Array(await blob.arrayBuffer());
      }
      zip.file(outName, bytes);
    } else {
      // Pure-JS headless fallback (used in Vitest Node environment)
      const bmp = compositeDocumentToBitmap(doc, tileStore, assetStore);
      const header = new TextEncoder().encode(
        JSON.stringify({ width: bmp.width, height: bmp.height, format, pixels: bmp.data.length })
      );
      const combined = new Uint8Array(header.length + bmp.data.length);
      combined.set(header, 0);
      combined.set(bmp.data, header.length);
      zip.file(outName, combined);
    }
    fileNames.push(outName);
    options.onProgress?.(i + 1, photos.length, item.name);
  }

  zip.file(
    'recipe.pigrecipe.json',
    serializeMacroRecipe(recipe)
  );

  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return {
    zipBytes,
    fileNames,
    processedCount: fileNames.length,
  };
}
