export const TILE_SIZE = 256;

export type BlendMode27 =
  | 'normal'
  | 'dissolve'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'linear-burn'
  | 'darker-color'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'linear-dodge'
  | 'lighter-color'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'vivid-light'
  | 'linear-light'
  | 'pin-light'
  | 'hard-mix'
  | 'difference'
  | 'exclusion'
  | 'subtract'
  | 'divide'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  | 'pass-through';

export interface BlendModeMeta {
  value: BlendMode27;
  label: string;
  plainHint: string;
  group: 'Normal' | 'Darken' | 'Lighten' | 'Contrast' | 'Compare' | 'Color';
  canvas2dOp?: GlobalCompositeOperation;
  psdName: string;
  proOnly?: boolean;
}

export const BLEND_MODE_META: BlendModeMeta[] = [
  { value: 'normal', label: 'Normal', plainHint: 'Standard layer stacking', group: 'Normal', canvas2dOp: 'source-over', psdName: 'normal' },
  { value: 'dissolve', label: 'Dissolve', plainHint: 'Grainy speckled fade', group: 'Normal', psdName: 'dissolve', proOnly: true },
  { value: 'darken', label: 'Darken', plainHint: 'Keeps darker pixels', group: 'Darken', canvas2dOp: 'darken', psdName: 'darken' },
  { value: 'multiply', label: 'Multiply', plainHint: 'Deepens shadows & ink', group: 'Darken', canvas2dOp: 'multiply', psdName: 'multiply' },
  { value: 'color-burn', label: 'Color Burn', plainHint: 'Rich high-contrast darks', group: 'Darken', canvas2dOp: 'color-burn', psdName: 'color burn' },
  { value: 'linear-burn', label: 'Linear Burn', plainHint: 'Strong even darkening', group: 'Darken', psdName: 'linear burn', proOnly: true },
  { value: 'darker-color', label: 'Darker Color', plainHint: 'Picks darker pixel outright', group: 'Darken', psdName: 'darker color', proOnly: true },
  { value: 'lighten', label: 'Lighten', plainHint: 'Keeps brighter pixels', group: 'Lighten', canvas2dOp: 'lighten', psdName: 'lighten' },
  { value: 'screen', label: 'Screen', plainHint: 'Soft dreamy glow', group: 'Lighten', canvas2dOp: 'screen', psdName: 'screen' },
  { value: 'color-dodge', label: 'Color Dodge', plainHint: 'Bright neon highlights', group: 'Lighten', canvas2dOp: 'color-dodge', psdName: 'color dodge' },
  { value: 'linear-dodge', label: 'Linear Dodge (Add)', plainHint: 'Adds light directly', group: 'Lighten', canvas2dOp: 'lighter', psdName: 'linear dodge', proOnly: true },
  { value: 'lighter-color', label: 'Lighter Color', plainHint: 'Picks brighter pixel outright', group: 'Lighten', psdName: 'lighter color', proOnly: true },
  { value: 'overlay', label: 'Overlay', plainHint: 'Boosts punch & contrast', group: 'Contrast', canvas2dOp: 'overlay', psdName: 'overlay' },
  { value: 'soft-light', label: 'Soft Light', plainHint: 'Gentle warm lighting', group: 'Contrast', canvas2dOp: 'soft-light', psdName: 'soft light' },
  { value: 'hard-light', label: 'Hard Light', plainHint: 'Bold dramatic spotlight', group: 'Contrast', canvas2dOp: 'hard-light', psdName: 'hard light' },
  { value: 'vivid-light', label: 'Vivid Light', plainHint: 'Intense burn & dodge mix', group: 'Contrast', psdName: 'vivid light', proOnly: true },
  { value: 'linear-light', label: 'Linear Light', plainHint: 'Punchy linear contrast', group: 'Contrast', psdName: 'linear light', proOnly: true },
  { value: 'pin-light', label: 'Pin Light', plainHint: 'Stylized midtone swap', group: 'Contrast', psdName: 'pin light', proOnly: true },
  { value: 'hard-mix', label: 'Hard Mix', plainHint: 'Posterized comic colors', group: 'Contrast', psdName: 'hard mix', proOnly: true },
  { value: 'difference', label: 'Difference', plainHint: 'Inverts overlapping colors', group: 'Compare', canvas2dOp: 'difference', psdName: 'difference' },
  { value: 'exclusion', label: 'Exclusion', plainHint: 'Softer inverted contrast', group: 'Compare', canvas2dOp: 'exclusion', psdName: 'exclusion' },
  { value: 'subtract', label: 'Subtract', plainHint: 'Subtracts layer brightness', group: 'Compare', psdName: 'subtract', proOnly: true },
  { value: 'divide', label: 'Divide', plainHint: 'Brightens by color ratio', group: 'Compare', psdName: 'divide', proOnly: true },
  { value: 'hue', label: 'Hue', plainHint: 'Swaps color tint only', group: 'Color', canvas2dOp: 'hue', psdName: 'hue' },
  { value: 'saturation', label: 'Saturation', plainHint: 'Changes color richness only', group: 'Color', canvas2dOp: 'saturation', psdName: 'saturation' },
  { value: 'color', label: 'Color', plainHint: 'Tints photo keeping shading', group: 'Color', canvas2dOp: 'color', psdName: 'color' },
  { value: 'luminosity', label: 'Luminosity', plainHint: 'Applies brightness only', group: 'Color', canvas2dOp: 'luminosity', psdName: 'luminosity' },
];

export interface BlendIfRange {
  blackMin: number; // 0..255
  blackMax: number; // 0..255
  whiteMin: number; // 0..255
  whiteMax: number; // 0..255
}

export interface BlendIfConfig {
  channel: 'gray' | 'r' | 'g' | 'b';
  thisLayer: BlendIfRange;
  underlying: BlendIfRange;
}

export interface LayerLockFlags {
  transparent: boolean;
  pixels: boolean;
  position: boolean;
  all: boolean;
}

export interface GradientStop {
  offset: number; // 0..1
  color: string;
  opacity?: number; // 0..1
}

export interface VectorPathAnchor {
  x: number;
  y: number;
  inX?: number;
  inY?: number;
  outX?: number;
  outY?: number;
  handleMode?: 'corner' | 'smooth' | 'broken';
}

export interface VectorPathData {
  closed: boolean;
  anchors: VectorPathAnchor[];
  svgPath?: string;
  subPaths?: VectorPathData[];
}

export type VectorMaskPreset = 'none' | 'circle' | 'rounded' | 'star' | 'pig';

export type WarpPresetId =
  | 'custom'
  | 'arc'
  | 'flag'
  | 'cylinder'
  | 'bulge'
  | 'wave'
  | 'fish'
  | 'shell';

export interface MeshKnotTangents {
  inU: { x: number; y: number };
  outU: { x: number; y: number };
  inV: { x: number; y: number };
  outV: { x: number; y: number };
}

export interface LayerTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // degrees
  skewX: number;    // degrees (-75..75)
  skewY: number;    // degrees (-75..75)
  pivotX: number;   // 0..1 normalized
  pivotY: number;   // 0..1 normalized
  flipH: boolean;
  flipV: boolean;
  /** Optional 4-corner free distort offsets [TL, TR, BR, BL] in normalized layer space */
  distortOffsets?: Array<{ x: number; y: number }>;
  warpMode: 'none' | 'perspective' | 'mesh-3x3' | 'mesh-4x4';
  warpPoints?: Array<{ x: number; y: number }>;
  warpTangents?: MeshKnotTangents[];
  warpPreset?: WarpPresetId;
  warpBend?: number; // -100..100
}

export interface LayerMaskConfig {
  enabled: boolean;
  linked: boolean;
  inverted: boolean;
  density: number;      // 0..100
  featherPx: number;    // 0..64
  offsetX?: number;     // doc-space offset for linked/unlinked mask transform
  offsetY?: number;
  tileLayerId?: string; // points into TileStore (grayscale in R, full alpha in A)
  vectorPreset?: VectorMaskPreset;
  vectorPath?: VectorPathData;
}

export interface LayerStylesConfig {
  enabled: boolean;
  dropShadow?: { enabled: boolean; color: string; opacity: number; angle: number; distance: number; spread: number; blur: number; blendMode: BlendMode27 };
  innerShadow?: { enabled: boolean; color: string; opacity: number; angle: number; distance: number; choke: number; blur: number; blendMode: BlendMode27 };
  outerGlow?: { enabled: boolean; color: string; opacity: number; spread: number; blur: number; blendMode: BlendMode27 };
  innerGlow?: { enabled: boolean; color: string; opacity: number; choke: number; blur: number; source: 'edge' | 'center'; blendMode: BlendMode27 };
  stroke?: { enabled: boolean; color: string; opacity: number; size: number; position: 'inside' | 'center' | 'outside'; blendMode: BlendMode27 };
  bevelEmboss?: { enabled: boolean; style: 'inner' | 'outer' | 'emboss'; depth: number; size: number; angle: number; highlightOpacity: number; shadowOpacity: number };
  colorOverlay?: { enabled: boolean; color: string; opacity: number; blendMode: BlendMode27 };
  gradientOverlay?: { enabled: boolean; stops: GradientStop[]; angle: number; type: 'linear' | 'radial'; opacity: number; blendMode: BlendMode27 };
  patternOverlay?: { enabled: boolean; patternId: string; scale: number; opacity: number; blendMode: BlendMode27 };
}

export type SmartFilterKind =
  | 'gaussian-blur'
  | 'motion-blur'
  | 'radial-blur'
  | 'surface-blur'
  | 'unsharp-mask'
  | 'high-pass'
  | 'denoise'
  | 'grain'
  | 'halftone'
  | 'pixelate'
  | 'oil-paint'
  | 'emboss'
  | 'chromatic-aberration'
  | 'vignette'
  | 'ripple'
  | 'swirl'
  | 'pinch-spherize';

export type SmartFilterMaskShape =
  | 'none'
  | 'radial-center'
  | 'radial-edge'
  | 'linear-top'
  | 'linear-bottom'
  | 'linear-left'
  | 'linear-right';

export interface SmartFilterMaskConfig {
  enabled: boolean;
  shape: SmartFilterMaskShape;
  inverted: boolean;
  density: number;      // 0..100
  feather: number;      // 0..100
  centerX?: number;     // 0..1 normalized
  centerY?: number;     // 0..1 normalized
  radius?: number;      // 0.05..1 normalized
  tileLayerId?: string;
}

export interface SmartFilterNode {
  id: string;
  kind: SmartFilterKind;
  enabled: boolean;
  opacity: number;
  blendMode: BlendMode27;
  params: Record<string, number | string | boolean>;
  mask?: SmartFilterMaskConfig;
}

export type Phase3AdjustmentType =
  | 'brightness-contrast'
  | 'levels'
  | 'curves'
  | 'exposure'
  | 'vibrance'
  | 'hue-saturation'
  | 'color-balance'
  | 'black-white'
  | 'photo-filter'
  | 'channel-mixer'
  | 'gradient-map'
  | 'posterize'
  | 'threshold'
  | 'invert'
  | 'lut-3d';

export type AdjustmentParamValue =
  | number
  | string
  | boolean
  | number[]
  | GradientStop[]
  | Array<{ x: number; y: number }>
  | Record<string, { hue: number; sat: number; lum: number }>;

/**
 * Discriminated union of non-destructive Adjustment Layer payloads.
 * Phase 1 ships `'basic-glow'` (brightness, contrast, saturation, hue, blur);
 * Phase 3 registers the full 15-type GPU adjustment suite without schema breaking changes.
 */
export type AdjustmentConfig =
  | {
      type: 'basic-glow';
      brightness: number; // 40..180 (100 neutral)
      contrast: number;   // 40..200 (100 neutral)
      saturation: number; // 0..220 (100 neutral)
      hue: number;        // -180..180 (0 neutral)
      blur: number;       // 0..12
    }
  | {
      type: Phase3AdjustmentType | 'selective-color';
      params: Record<string, AdjustmentParamValue>;
    };

export type VectorFillType = 'solid' | 'linear-gradient' | 'radial-gradient' | 'none';
export type VectorStrokeDashStyle = 'solid' | 'dashed' | 'dotted' | 'custom';
export type VectorStrokeAlign = 'center' | 'inside' | 'outside';
export type VectorStrokeCap = 'butt' | 'round' | 'square';
export type VectorStrokeJoin = 'miter' | 'round' | 'bevel';
export type PigStickerStyle = 'snout' | 'face' | 'crown' | 'ears';

export interface VectorGradientConfig {
  stops: GradientStop[];
  angle: number; // degrees for linear gradient
}

export interface VectorShapePayload {
  shapeType:
    | 'rect'
    | 'circle'
    | 'star'
    | 'speech'
    | 'pig'
    | 'polygon'
    | 'line'
    | 'arrow'
    | 'heart'
    | 'path';
  width: number;
  height: number;
  fillColor: string;
  fillType?: VectorFillType;
  fillGradient?: VectorGradientConfig;
  strokeColor: string;
  strokeWidth: number;
  strokeDashStyle?: VectorStrokeDashStyle;
  strokeAlign?: VectorStrokeAlign;
  strokeCap?: VectorStrokeCap;
  strokeJoin?: VectorStrokeJoin;
  cornerRadius?: number;
  cornerRadii?: [number, number, number, number]; // TL, TR, BR, BL
  sides?: number;
  innerRatio?: number; // star inner radius ratio 0.15..0.9
  arrowHeadRatio?: number; // 0.2..0.7
  arrowShaftRatio?: number; // 0.15..0.75
  tailX?: number; // speech bubble tail tip normalized X (-0.5..0.5)
  tailY?: number; // speech bubble tail tip normalized Y (0.25..0.85)
  tailWidth?: number; // speech bubble tail base width ratio (0.1..0.45)
  pigStyle?: PigStickerStyle;
  dashArray?: number[];
  path?: VectorPathData;
}

export type TextWarpStyle =
  | 'none'
  | 'arc'
  | 'arc-lower'
  | 'arc-upper'
  | 'wave'
  | 'bulge'
  | 'flag'
  | 'rise'
  | 'squeeze';

export interface TextDropShadowConfig {
  enabled: boolean;
  color: string;
  offsetX: number;
  offsetY: number;
  blur: number;
}

export interface TextLayerPayload {
  text: string;
  fontSize: number;
  fontFamily: string;
  customFontName?: string;
  fontWeight?: number;
  fontStyle?: 'normal' | 'italic';
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
  letterSpacing?: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  shadow?: TextDropShadowConfig;
  warpStyle?: TextWarpStyle;
  warpBend?: number;       // -100..100
  warpHorizontal?: number; // -50..50
  warpVertical?: number;   // -50..50
  pathLayerId?: string;    // attach text along another vector layer's path
  onPath?: VectorPathData; // inline Bezier path for text-on-path
  pathOffset?: number;     // 0..100% along path
  pathFlip?: boolean;      // flip text upside-down on path
}

export interface FillLayerPayload {
  fillType: 'solid' | 'polka' | 'stripes' | 'gradient' | 'radial-gradient' | 'pattern';
  color1: string;
  color2: string;
  angle?: number;
  scale?: number;
  stops?: GradientStop[];
}

export type LayerKind = 'image' | 'raster' | 'group' | 'adjustment' | 'vector' | 'text' | 'fill';

export type LayerColorTag =
  | 'none'
  | 'pink'
  | 'coral'
  | 'yellow'
  | 'green'
  | 'mint'
  | 'sky'
  | 'purple';

export const LAYER_COLOR_TAGS: ReadonlyArray<{
  id: LayerColorTag;
  label: string;
  swatch: string;
}> = [
  { id: 'none', label: 'No Tag', swatch: 'transparent' },
  { id: 'pink', label: 'Bubblegum Pink', swatch: '#FFB8D9' },
  { id: 'coral', label: 'Peach Coral', swatch: '#FDBA74' },
  { id: 'yellow', label: 'Buttercup Yellow', swatch: '#FDE047' },
  { id: 'green', label: 'Meadow Green', swatch: '#86EFAC' },
  { id: 'mint', label: 'Mint Cream', swatch: '#99F6E4' },
  { id: 'sky', label: 'Sky Blue', swatch: '#93C5FD' },
  { id: 'purple', label: 'Lavender', swatch: '#D8B4FE' },
];

export interface StudioLayerNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locks: LayerLockFlags;
  colorTag?: LayerColorTag;
  opacity: number;     // 0..100 (affects layer + styles)
  fillOpacity: number; // 0..100 (affects layer body only)
  blendMode: BlendMode27;
  clippingMask: boolean;
  blendIf?: BlendIfConfig;
  transform: LayerTransform;
  mask?: LayerMaskConfig;
  styles: LayerStylesConfig;
  smartFilters: SmartFilterNode[];

  // Kind-specific payloads
  imageAssetId?: string;
  tileLayerId?: string;
  collapsed?: boolean;
  adjustment?: AdjustmentConfig;
  vector?: VectorShapePayload;
  text?: TextLayerPayload;
  fill?: FillLayerPayload;
}

export interface StudioSnapshotSlot {
  id: 'A' | 'B' | 'C';
  label: string;
  docStateJson: string;
  thumbUrl: string;
  createdAt: number;
}

export type RulerUnit = 'px' | '%' | 'in' | 'cm';

export interface StudioGridConfig {
  spacing: number;      // document px between major grid lines (10..400)
  subdivisions: number; // 1..8
  color: string;        // hex color
  opacity: number;      // 0.05..0.9
}

export interface StudioGuide {
  id: string;
  axis: 'h' | 'v';
  position: number;
}

export type ColorProofingMode =
  | 'none'
  | 'protanopia'
  | 'deuteranopia'
  | 'tritanopia'
  | 'achromatopsia';

export type SafeZoneOverlayId =
  | 'none'
  | 'reels-9x16'
  | 'ig-4x5'
  | 'ig-1x1'
  | 'yt-16x9'
  | 'print-bleed';

export interface ColorReplacementRule {
  id: string;
  enabled: boolean;
  sourceHex: string;
  targetHex: string;
  tolerance: number; // 1..100
  softness: number; // 0..100
  preserveLuminance: boolean;
}

export interface MultiCropFocalPoint {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
}

export type MacroStepKind =
  | 'add-adjustment'
  | 'add-smart-filter'
  | 'apply-layer-style'
  | 'add-color-swap'
  | 'add-text-watermark'
  | 'add-shape-badge'
  | 'crop-aspect'
  | 'resize-canvas';

export interface MacroStep {
  id: string;
  kind: MacroStepKind;
  label: string;
  enabled: boolean;
  params: Record<string, unknown>;
}

export interface StudioMacroRecipe {
  id: string;
  schemaVersion: 1;
  app: 'PigTure Studio Pro';
  name: string;
  description: string;
  category: 'Starter' | 'Custom';
  badge?: string;
  createdAt: number;
  steps: MacroStep[];
}

export interface StudioDocument {
  id: string;
  schemaVersion: 2;
  name: string;
  width: number;
  height: number;
  dpi: number;
  background: 'transparent' | 'white' | 'custom';
  backgroundColor: string;
  rootOrder: string[];
  layersById: Record<string, StudioLayerNode>;
  childOrderByGroup: Record<string, string[]>;
  guides: StudioGuide[];
  gridConfig?: StudioGridConfig;
  rulerUnit?: RulerUnit;
  guidesLocked?: boolean;
  seamlessWrap: { enabled: boolean; previewMode: 'grid' | 'half-drop' | 'half-brick' };
  colorProofing: ColorProofingMode;
  safeZoneOverlay: SafeZoneOverlayId;
  colorReplacements?: ColorReplacementRule[];
  multiCropFocals?: Record<string, MultiCropFocalPoint>;
  savedMacros?: StudioMacroRecipe[];
  snapshots: StudioSnapshotSlot[];
  customBrushPresets?: SerializedBrushPreset[];
  colorSwatches?: string[];
}

export type BrushTipKind =
  | 'round'
  | 'soft-airbrush'
  | 'chalk'
  | 'watercolor'
  | 'ink'
  | 'pixel'
  | 'splatter'
  | 'piggy'
  | 'custom';

export type SymmetryMode = 'off' | 'vertical' | 'horizontal' | 'quad' | 'radial' | 'mandala';

export interface SymmetryConfig {
  mode: SymmetryMode;
  spokes: number; // 3..16 for radial & mandala
  centerX: number; // 0..1 normalized document coordinate
  centerY: number; // 0..1 normalized document coordinate
  showGuides: boolean;
}

export interface SerializedCustomBrushTip {
  id: string;
  name: string;
  width: number;
  height: number;
  alphaBase64: string;
}

export interface BrushSettings {
  presetId: string;
  color: string;
  secondaryColor: string;
  size: number; // 1..300 px
  hardness: number; // 0..1
  opacity: number; // 0.01..1
  flow: number; // 0.02..1
  buildup: boolean;
  spacing: number; // 0.05..2.0
  smoothing: number; // 0..1 (Lazy Nezumi pull-string stabilizer)
  scatter: number; // 0..2.0
  scatterCount: number; // 1..6
  sizeJitter: number; // 0..1
  angleJitter: number; // 0..1
  hueJitter: number; // 0..1
  pressureSize: boolean;
  pressureOpacity: boolean;
  tiltShading: boolean;
  tipKind: BrushTipKind;
  customTipId?: string;
}

export interface SerializedBrushPreset {
  id: string;
  name: string;
  plainHint: string;
  badge?: string;
  isCustom?: boolean;
  settings: Partial<BrushSettings>;
  customTip?: SerializedCustomBrushTip;
}

export type GradientToolType = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';

export interface GradientToolConfig {
  type: GradientToolType;
  stops: GradientStop[];
  reverse: boolean;
  opacity: number; // 0..100
}

export type DodgeBurnMode = 'dodge' | 'burn' | 'sponge-sat' | 'sponge-desat';
export type TonalRange = 'shadows' | 'midtones' | 'highlights';
export type SmudgeBlurMode = 'smudge' | 'blur' | 'sharpen';
export type HealMode = 'spot' | 'manual';

export type WorkspaceMode = 'simple' | 'pro';

export type BuiltinToolId =
  | 'move'
  | 'free-transform'
  | 'direct-select'
  | 'vec-pen'
  | 'vec-shape'
  | 'type'
  | 'crop'
  | 'perspective'
  | 'liquify'
  | 'brush'
  | 'eraser'
  | 'clone-stamp'
  | 'spot-heal'
  | 'dodge-burn'
  | 'smudge-blur'
  | 'paint-bucket'
  | 'gradient'
  | 'eyedropper'
  | 'mask-paint'
  | 'sel-rect'
  | 'sel-ellipse'
  | 'sel-lasso'
  | 'sel-poly'
  | 'sel-magnetic'
  | 'sel-quick'
  | 'sel-pen'
  | 'sel-wand'
  | 'hand'
  | 'zoom';

export interface SavedSelectionChannel {
  id: string;
  name: string;
  width: number;
  height: number;
  data: Uint8Array;
  createdAt: number;
}

export interface SelectionTransformDraft {
  active: boolean;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
}

export type ToolId = BuiltinToolId | (string & {});

export type InspectorTabId = 'layers' | 'brush' | 'wrap' | 'cutout' | 'looks' | (string & {});

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CropStraightenDraft {
  active: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  angleDeg: number; // -45..45 straighten rotation
  aspectLock: 'free' | '1:1' | '4:5' | '16:9' | '9:16' | '4:3';
}

export type CanvasAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface DocumentPreset {
  id: string;
  name: string;
  subtitle: string;
  category: 'social' | 'video' | 'print' | 'classic';
  width: number;
  height: number;
  dpi: number;
  background: 'transparent' | 'white' | 'custom';
  backgroundColor: string;
  badge?: string;
}

export const DOCUMENT_PRESETS: DocumentPreset[] = [
  {
    id: 'comic-classic',
    name: 'Classic PigTure Canvas',
    subtitle: 'Fast & snappy for quick edits',
    category: 'classic',
    width: 900,
    height: 600,
    dpi: 72,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: 'Quick',
  },
  {
    id: 'ig-square',
    name: 'Instagram Square (1:1)',
    subtitle: '1080 × 1080 px • Social Post',
    category: 'social',
    width: 1080,
    height: 1080,
    dpi: 72,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: 'Social',
  },
  {
    id: 'ig-portrait',
    name: 'Instagram Portrait (4:5)',
    subtitle: '1080 × 1350 px • Best Feed Reach',
    category: 'social',
    width: 1080,
    height: 1350,
    dpi: 72,
    background: 'white',
    backgroundColor: '#FFFFFF',
  },
  {
    id: 'reels-tiktok',
    name: 'Reels / TikTok / Story (9:16)',
    subtitle: '1080 × 1920 px • Vertical Video Cover',
    category: 'social',
    width: 1080,
    height: 1920,
    dpi: 72,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: '9:16',
  },
  {
    id: 'hd-1080p',
    name: 'Full HD 1080p (YouTube)',
    subtitle: '1920 × 1080 px • Widescreen',
    category: 'video',
    width: 1920,
    height: 1080,
    dpi: 72,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: '1080p',
  },
  {
    id: 'uhd-4k',
    name: '4K Ultra HD Pro Canvas',
    subtitle: '3840 × 2160 px • Crisp 4K Master',
    category: 'video',
    width: 3840,
    height: 2160,
    dpi: 72,
    background: 'transparent',
    backgroundColor: '#FFFFFF',
    badge: '4K UHD',
  },
  {
    id: 'print-4x6',
    name: '4×6 Photo Print (300 DPI)',
    subtitle: '1800 × 1200 px • Print-Ready',
    category: 'print',
    width: 1800,
    height: 1200,
    dpi: 300,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: '300 DPI',
  },
  {
    id: 'print-a4',
    name: 'A4 Poster / Flyer (300 DPI)',
    subtitle: '2480 × 3508 px • International Print',
    category: 'print',
    width: 2480,
    height: 3508,
    dpi: 300,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: '300 DPI',
  },
  {
    id: 'print-letter',
    name: 'US Letter (8.5×11" • 300 DPI)',
    subtitle: '2550 × 3300 px • Standard Print',
    category: 'print',
    width: 2550,
    height: 3300,
    dpi: 300,
    background: 'white',
    backgroundColor: '#FFFFFF',
    badge: '300 DPI',
  },
];

export function createDefaultLocks(): LayerLockFlags {
  return { transparent: false, pixels: false, position: false, all: false };
}

export function createDefaultTransform(x: number, y: number, scale = 1): LayerTransform {
  return {
    x,
    y,
    scaleX: scale,
    scaleY: scale,
    rotation: 0,
    skewX: 0,
    skewY: 0,
    pivotX: 0.5,
    pivotY: 0.5,
    flipH: false,
    flipV: false,
    warpMode: 'none',
    warpPoints: [
      { x: 0.08, y: 0.08 },
      { x: 0.92, y: 0.08 },
      { x: 0.92, y: 0.92 },
      { x: 0.08, y: 0.92 },
    ],
  };
}

export function createDefaultStyles(): LayerStylesConfig {
  return { enabled: false };
}

export function createDefaultBlendIf(): BlendIfConfig {
  return {
    channel: 'gray',
    thisLayer: { blackMin: 0, blackMax: 0, whiteMin: 255, whiteMax: 255 },
    underlying: { blackMin: 0, blackMax: 0, whiteMin: 255, whiteMax: 255 },
  };
}

export function isBlendIfActive(blendIf?: BlendIfConfig): boolean {
  if (!blendIf) return false;
  const t = blendIf.thisLayer;
  const u = blendIf.underlying;
  return (
    t.blackMin > 0 ||
    t.blackMax > 0 ||
    t.whiteMin < 255 ||
    t.whiteMax < 255 ||
    u.blackMin > 0 ||
    u.blackMax > 0 ||
    u.whiteMin < 255 ||
    u.whiteMax < 255
  );
}

export function isPositionLocked(layer: StudioLayerNode): boolean {
  return layer.locks.all || layer.locks.position;
}

export function isPixelsLocked(layer: StudioLayerNode): boolean {
  return layer.locks.all || layer.locks.pixels;
}

export function isTransparentLocked(layer: StudioLayerNode): boolean {
  return layer.locks.all || layer.locks.transparent;
}

export function isLayerLocked(layer: StudioLayerNode): boolean {
  return layer.locks.all || layer.locks.pixels || layer.locks.position;
}

export function makeStudioId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Returns flattened bottom-to-top render order of layers, respecting nested groups.
 */
export function flattenLayerIdsBottomToTop(doc: StudioDocument): string[] {
  const result: string[] = [];
  const visit = (ids: string[]) => {
    for (const id of ids) {
      const node = doc.layersById[id];
      if (!node) continue;
      if (node.kind === 'group') {
        const children = doc.childOrderByGroup[id] ?? [];
        visit(children);
      } else {
        result.push(id);
      }
    }
  };
  visit(doc.rootOrder);
  return result;
}
