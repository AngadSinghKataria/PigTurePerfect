import { useSyncExternalStore } from 'react';
import { bytesToBlob, canvasToBlob, downloadBlob, formatBytes, loadImageFromBlob } from '@/lib/download';
import {
  bitmapToCanvas,
  canvasToBitmap,
  decodeTiff,
  encodePdfFromDataUrl,
  encodeTiff,
} from '@/lib/engines/formats';
import {
  buildAiSubjectSelection,
  buildBezierSelection,
  buildEllipseSelection,
  buildRectSelection,
  combineSelections,
  createFullSelection,
  hasActiveSelection,
  invertSelection,
  type SelectionCombineMode,
  type SelectionMask,
} from '@/lib/engines/selection';
import type { RawBitmap } from '@/lib/engines/resample';
import { computeHistogram, type HistogramData } from '@/lib/engines/colorRaw';
import { createSampleCanvas } from '@/lib/sampleImages';
import {
  clampZoom,
  fitDocumentToViewport,
  stepZoom,
  zoomAtScreenPoint,
  type CameraState,
} from './camera';
import {
  createDefaultAdjustmentConfig,
  registerPhase3Adjustments,
} from './compositor/adjustmentShaders';
import {
  createDefaultSmartFilterNode,
  getSmartFilterMeta,
  registerPhase3Filters,
} from './compositor/filterShaders';
import type { StudioCompositor } from './compositor/interface';
import { createStudioCompositor } from './compositor/webgl2Compositor';
import { HistoryManager, type HistoryEntry } from './history';
import {
  clearRecoverySnapshot,
  DebouncedRecoverySaver,
  loadRecoverySnapshot,
  peekRecoveryMeta,
  type RecoveryMeta,
} from './persistence/idbRecovery';
import { adjustmentRegistry, registerPhase1Defaults } from './registries';
import { extractSelectionContours, type SelectionContours } from './selection/contourAnts';
import {
  rasterizePolygonMask,
  snapMagneticPath,
  type MagneticEdgeMap,
} from './selection/magneticLasso';
import { featherSelectionFast, transformSelectionMask } from './selection/modifySelection';
import { AssetStore, TileStore, type TileDiff } from './tileStore';
import {
  BLEND_MODE_META,
  createDefaultLocks,
  createDefaultStyles,
  createDefaultTransform,
  flattenLayerIdsBottomToTop,
  isLayerLocked,
  isPixelsLocked,
  isPositionLocked,
  isTransparentLocked,
  makeStudioId,
  type AdjustmentConfig,
  type BlendIfConfig,
  type BlendMode27,
  type BrushSettings,
  type CanvasAnchor,
  type CropStraightenDraft,
  type DodgeBurnMode,
  type GradientToolConfig,
  type HealMode,
  type InspectorTabId,
  type LayerColorTag,
  type LayerKind,
  type LayerLockFlags,
  type LayerStylesConfig,
  type RulerUnit,
  type SavedSelectionChannel,
  type SelectionTransformDraft,
  type SerializedBrushPreset,
  type SmartFilterKind,
  type SmartFilterNode,
  type SmudgeBlurMode,
  type StudioDocument,
  type StudioGridConfig,
  type StudioLayerNode,
  type SymmetryConfig,
  type TonalRange,
  type ToolId,
  type VectorPathData,
  type VectorShapePayload,
  type WorkspaceMode,
} from './types';
import {
  booleanOpPaths,
  centerPathAtOrigin,
  convertAnchorMode,
  deleteAnchor,
  insertAnchorOnSegment,
  moveAnchor,
  moveHandle,
  pathToSvgD,
  rasterizeBezierPathToSelection,
  transformPathByLayer,
  type PathBooleanOp,
} from './vector/bezierPath';
import { importSvgToVectorPayload, resolveVectorShapePath } from './vector/shapeGenerators';
import {
  convertTextToVectorOutlines,
  listCustomFonts,
  registerCustomFontFromBuffer,
  rgbToHex,
} from './vector/textRenderer';
import {
  computeAlignDeltas,
  computeDistributeDeltas,
  DEFAULT_GRID_CONFIG,
  getLayerDocBounds,
  solveSmartSnap,
  type AlignMode,
  type DistributeAxis,
  type SmartGuideLine,
  type SpacingIndicator,
} from './guides/snapping';
import { LAYER_STYLE_PRESETS } from './compositor/layerStyleShaders';
import {
  applyNumericHudEdit,
  flipTransformAroundPivot,
  getLayerBaseSize,
  rotateTransform90,
  setTransformPivot,
} from './transform/freeTransform';
import {
  computeAutoMeshTangents,
  createIdentityMeshGrid,
  createIdentityPerspectivePoints,
  generateWarpPreset,
  getMeshGridDims,
} from './transform/meshWarp';
import type { LayerTransform, WarpPresetId } from './types';
import type { ModifySelectionOp } from './worker/protocol';
import { StudioWorkerClient, WorkerCancelledError } from './worker/workerClient';
import {
  BUILTIN_BRUSH_PRESETS,
  createCustomBrushTipFromSelection,
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_COLOR_SWATCHES,
  DEFAULT_GRADIENT_CONFIG,
  DEFAULT_SYMMETRY_CONFIG,
  deserializeCustomBrushTip,
  type CustomBrushTipData,
} from './brush/brushPresets';
import { BrushStrokeSession, type StrokeSample } from './brush/brushEngine';
import {
  applyCloneStampDab,
  applyDodgeBurnSpongeDab,
  applyGradientFill,
  applyHealDab,
  applyPaintBucketFill,
  applySmudgeBlurSharpenDab,
  sampleColorAt,
  type SampledColor,
  type SmudgeState,
} from './brush/retouchTools';
import {
  restoreSparseTiles,
  serializeReferencedSparseTiles,
  type SerializedPhase5Project,
} from './brush/projectPersistence';
import { toroidalOffset } from '@/lib/engines/seamlessTile';
import { compositeDocumentToBitmap } from './compositor/canvas2dCompositor';
import {
  detectStudioFileKind,
  isPigArchiveBytes,
  packPigArchive,
  pickLocalPigSaveHandle,
  pickLocalStudioOpenFile,
  PIG_ARCHIVE_MIME,
  unpackPigArchive,
  writeBlobToLocalHandle,
  type LocalFileHandle,
} from './io/pigArchive';
import { exportStudioDocumentToPsd, importPsdToStudioDocument } from './io/psdIo';
import {
  buildExportSlug,
  buildProExportOutput,
  type ProExportBuildRequest,
  type ProExportBuildResult,
  type ProExportFormat,
} from './io/targetSizeExport';
import {
  createColorReplacementRule,
  evaluateTextLayerContrast,
  listVisibleTextLayers,
  type ExtractedSwatch,
  type TextContrastAuditItem,
} from './superpowers/colorIntel';
import {
  applyMacroToDocument,
  createEmptyMacroRecipe,
  createMacroStep,
  parseMacroRecipe,
  runBatchMacroExport,
  serializeMacroRecipe,
  type BatchPhotoInput,
} from './superpowers/macroEngine';
import {
  buildMultiCropZipPack,
  getDefaultFocalPoint,
  getMultiCropPreset,
  type MultiCropRatioId,
} from './superpowers/multiCrop';
import type {
  ColorProofingMode,
  ColorReplacementRule,
  MacroStep,
  MacroStepKind,
  MultiCropFocalPoint,
  SafeZoneOverlayId,
  StudioMacroRecipe,
} from './types';

export interface SplitViewState {
  enabled: boolean;
  splitRatio: number;
  compareSnapshotId: 'original' | 'A' | 'B' | 'C';
}

export interface StudioUISnapshot {
  version: number;
  doc: StudioDocument;
  activeLayerId: string | null;
  activeTool: ToolId;
  workspaceMode: WorkspaceMode;
  fullscreenFocus: boolean;
  camera: CameraState;
  showGrid: boolean;
  showMaskOverlay: boolean;
  splitBeforeAfter: SplitViewState;
  selection: SelectionMask | null;
  selectionContours: SelectionContours | null;
  hasSelection: boolean;
  selCombine: SelectionCombineMode;
  wandTolerance: number;
  wandContiguous: boolean;
  wandAntiAlias: boolean;
  wandSampleAllLayers: boolean;
  selFeather: number;
  quickBrushSize: number;
  quickBrushMode: 'add' | 'subtract';
  quickBrushSensitivity: number;
  quickSampleAllLayers: boolean;
  magneticSearchWidth: number;
  magneticEdgeWeight: number;
  magneticAnchors: Array<{ x: number; y: number }>;
  magneticCommittedPoints: Array<{ x: number; y: number }>;
  polyPoints: Array<{ x: number; y: number }>;
  savedChannels: ReadonlyArray<SavedSelectionChannel>;
  selectionTransform: SelectionTransformDraft | null;
  selectionBusy: boolean;
  colorRangeModalOpen: boolean;
  refineEdgeModalOpen: boolean;
  maskBrushVal: 0 | 128 | 255;
  maskBrushSize: number;
  maskBrushHardness: number;
  blendIfModalLayerId: string | null;
  hasCopiedStyle: boolean;
  cropDraft: CropStraightenDraft | null;
  freeTransformActive: boolean;
  freeTransformLayerId: string | null;
  showWarpTangents: boolean;
  activeWarpKnotIdx: number;
  liquifyModalOpen: boolean;
  commandPaletteOpen: boolean;
  newDocModalOpen: boolean;
  resizeCanvasModalOpen: boolean;
  activeInspectorTab: InspectorTabId;
  statusMessage: string;
  subjectBusy: boolean;
  spacePanning: boolean;
  historyEntries: ReadonlyArray<HistoryEntry>;
  historyIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  historyBytes: number;
  historyBudgetBytes: number;
  tileMemoryBytes: number;
  backend: 'webgl2' | 'canvas2d';
  lastFrameMs: number;
  recoveryMeta: RecoveryMeta | null;
  // Phase 5: Pro Brush, Retouch & Seamless Wrap state
  brush: BrushSettings;
  symmetry: SymmetryConfig;
  customBrushPresets: ReadonlyArray<SerializedBrushPreset>;
  colorSwatches: ReadonlyArray<string>;
  cloneSource: { x: number; y: number } | null;
  cloneAligned: boolean;
  cloneSampleAllLayers: boolean;
  healMode: HealMode;
  dodgeBurnMode: DodgeBurnMode;
  dodgeBurnRange: TonalRange;
  dodgeBurnStrength: number;
  smudgeBlurMode: SmudgeBlurMode;
  smudgeBlurStrength: number;
  bucketTolerance: number;
  bucketContiguous: boolean;
  bucketSampleAllLayers: boolean;
  gradientConfig: GradientToolConfig;
  gradientModalOpen: boolean;
  contentAwareMethod: 'telea' | 'patch';
  retouchBusy: boolean;
  seamScore: { score: number; horizontalScore: number; verticalScore: number } | null;
  seamBusy: boolean;
  showSeamHeatmap: boolean;
  seamOverlapPercent: number;
  seamLightingStrength: number;
  // Phase 6: Vector Pen, Direct Anchor Editor, Typography, Rulers & Magnetic Smart Snapping
  showRulers: boolean;
  rulerUnit: RulerUnit;
  gridConfig: StudioGridConfig;
  snapEnabled: boolean;
  snapToGrid: boolean;
  activeSmartGuides: ReadonlyArray<SmartGuideLine>;
  activeSpacingIndicators: ReadonlyArray<SpacingIndicator>;
  penDraftPath: VectorPathData | null;
  selectedAnchorIndex: number | null;
  inlineTextEditLayerId: string | null;
  shapeToolPreset: VectorShapePayload['shapeType'];
  customFontFamilies: ReadonlyArray<string>;
  // Phase 8: Beyond-Photoshop Superpowers
  extractedPalette: ReadonlyArray<ExtractedSwatch>;
  paletteBusy: boolean;
  macroRecording: boolean;
  recordingDraft: StudioMacroRecipe | null;
  multiCropModalOpen: boolean;
  // Phase 9: Local .pig Project I/O, Editable PSD & Unified Pro Export Modal
  proExportModalOpen: boolean;
  proExportInitialFormat: ProExportFormat;
  linkedFileName: string | null;
  hasLinkedFileHandle: boolean;
  ioBusy: boolean;
}

function deepCloneDoc(doc: StudioDocument): StudioDocument {
  return JSON.parse(JSON.stringify(doc)) as StudioDocument;
}

function mapLegacyBlendMode(raw?: string): BlendMode27 {
  if (!raw || raw === 'source-over') return 'normal';
  const match = BLEND_MODE_META.find((b) => b.value === raw);
  return match ? match.value : 'normal';
}

function createEmptyDocument(opts: {
  name: string;
  width: number;
  height: number;
  dpi?: number;
  background?: 'transparent' | 'white' | 'custom';
  backgroundColor?: string;
}): StudioDocument {
  return {
    id: makeStudioId('doc'),
    schemaVersion: 2,
    name: opts.name,
    width: Math.max(16, Math.min(8192, Math.round(opts.width))),
    height: Math.max(16, Math.min(8192, Math.round(opts.height))),
    dpi: opts.dpi ?? 72,
    background: opts.background ?? 'white',
    backgroundColor: opts.backgroundColor ?? '#FFFFFF',
    rootOrder: [],
    layersById: {},
    childOrderByGroup: {},
    guides: [],
    gridConfig: { ...DEFAULT_GRID_CONFIG },
    rulerUnit: 'px',
    guidesLocked: false,
    seamlessWrap: { enabled: false, previewMode: 'grid' },
    colorProofing: 'none',
    safeZoneOverlay: 'none',
    colorReplacements: [],
    multiCropFocals: {},
    savedMacros: [],
    snapshots: [],
  };
}

export class StudioEngine {
  public doc: StudioDocument;
  public readonly tileStore = new TileStore();
  public readonly assetStore = new AssetStore();
  public readonly history = new HistoryManager();
  public readonly workerClient = new StudioWorkerClient();
  public compositor: StudioCompositor;

  private targetCanvas: HTMLCanvasElement | null = null;
  private viewportCssW = 640;
  private viewportCssH = 440;
  private dpr = 1;

  private activeLayerId: string | null = null;
  private activeTool: ToolId = 'move';
  private workspaceMode: WorkspaceMode = 'simple';
  private fullscreenFocus = false;
  private camera: CameraState = { zoom: 0.65, panX: 24, panY: 24 };
  private showGrid = false;
  private showMaskOverlay = false;
  private splitBeforeAfter: SplitViewState = {
    enabled: false,
    splitRatio: 0.5,
    compareSnapshotId: 'original',
  };

  private selection: SelectionMask | null = null;
  private selectionContours: SelectionContours | null = null;
  private selCombine: SelectionCombineMode = 'replace';
  private wandTolerance = 32;
  private wandContiguous = true;
  private wandAntiAlias = true;
  private wandSampleAllLayers = true;
  private selFeather = 0;
  private quickBrushSize = 28;
  private quickBrushMode: 'add' | 'subtract' = 'add';
  private quickBrushSensitivity = 36;
  private quickSampleAllLayers = true;
  private magneticSearchWidth = 22;
  private magneticEdgeWeight = 0.85;
  private magneticAnchors: Array<{ x: number; y: number }> = [];
  private magneticCommittedPoints: Array<{ x: number; y: number }> = [];
  private magneticSegmentCounts: number[] = [];
  private magneticLivePreview: Array<{ x: number; y: number }> = [];
  private magneticEdgeMap: MagneticEdgeMap | null = null;
  private magneticEdgeLoading = false;
  private polyPoints: Array<{ x: number; y: number }> = [];
  private savedChannels: SavedSelectionChannel[] = [];
  private selectionTransform: SelectionTransformDraft | null = null;
  private selectionTransformBaseMask: SelectionMask | null = null;
  private selectionBusy = false;
  private colorRangeModalOpen = false;
  private refineEdgeModalOpen = false;

  private maskBrushVal: 0 | 128 | 255 = 0;
  private maskBrushSize = 36;
  private maskBrushHardness = 0.35;
  private blendIfModalLayerId: string | null = null;
  private copiedLayerStyle: LayerStylesConfig | null = null;
  private cropDraft: CropStraightenDraft | null = null;
  private freeTransformActive = false;
  private freeTransformLayerId: string | null = null;
  private freeTransformStartDoc: StudioDocument | null = null;
  private showWarpTangents = true;
  private activeWarpKnotIdx = 4;
  private liquifyModalOpen = false;

  private commandPaletteOpen = false;
  private newDocModalOpen = false;
  private resizeCanvasModalOpen = false;
  private activeInspectorTab: InspectorTabId = 'layers';
  private statusMessage =
    'PigTure Studio is ready! Press Cmd/Ctrl+K to search any tool, or start editing in layers.';
  private subjectBusy = false;
  private spacePanning = false;
  private lastFrameMs = 0;
  private recoveryMeta: RecoveryMeta | null = null;

  // Phase 6 state
  private showRulers = false;
  private snapEnabled = true;
  private snapToGrid = false;
  private activeSmartGuides: SmartGuideLine[] = [];
  private activeSpacingIndicators: SpacingIndicator[] = [];
  private penDraftPath: VectorPathData | null = null;
  private selectedAnchorIndex: number | null = null;
  private inlineTextEditLayerId: string | null = null;
  private shapeToolPreset: VectorShapePayload['shapeType'] = 'rect';

  // Phase 9: Local .pig / PSD I/O & Pro Export Modal state
  private proExportModalOpen = false;
  private proExportInitialFormat: ProExportFormat = 'png';
  private linkedFileHandle: LocalFileHandle | null = null;
  private linkedFileName: string | null = null;
  private ioBusy = false;

  private listeners = new Set<() => void>();
  private snapshotVersion = 0;
  private cachedSnapshot: StudioUISnapshot | null = null;

  private rafId: number | null = null;
  private pendingInteractiveProxy = false;
  private recoverySaver = new DebouncedRecoverySaver(1500);
  private overlayListeners = new Set<() => void>();
  private thumbCanvas: HTMLCanvasElement | null = null;

  // CoW drag/stroke undo anchor
  private dragStartDoc: StudioDocument | null = null;
  private dragLabel = '';

  private preferWebGL2: boolean;
  private mountedClient = false;

  // --- Phase 5: Pro Brush, Retouch & Seamless Wrap State ---
  private brush: BrushSettings = { ...DEFAULT_BRUSH_SETTINGS };
  private symmetry: SymmetryConfig = { ...DEFAULT_SYMMETRY_CONFIG };
  private customBrushPresets: SerializedBrushPreset[] = [];
  private customTipsById = new Map<string, CustomBrushTipData>();
  private colorSwatches: string[] = [...DEFAULT_COLOR_SWATCHES];
  private cloneSource: { x: number; y: number } | null = null;
  private cloneAligned = true;
  private cloneSampleAllLayers = true;
  private cloneStrokeOffset: { dx: number; dy: number } | null = null;
  private healMode: HealMode = 'spot';
  private dodgeBurnMode: DodgeBurnMode = 'dodge';
  private dodgeBurnRange: TonalRange = 'midtones';
  private dodgeBurnStrength = 0.45;
  private smudgeBlurMode: SmudgeBlurMode = 'smudge';
  private smudgeBlurStrength = 0.55;
  private bucketTolerance = 28;
  private bucketContiguous = true;
  private bucketSampleAllLayers = true;
  private gradientConfig: GradientToolConfig = {
    ...DEFAULT_GRADIENT_CONFIG,
    stops: DEFAULT_GRADIENT_CONFIG.stops.map((s) => ({ ...s })),
  };
  private gradientModalOpen = false;
  private contentAwareMethod: 'telea' | 'patch' = 'telea';
  private retouchBusy = false;

  private activeBrushSession: {
    session: BrushStrokeSession;
    layerId: string;
    mode: 'paint' | 'erase';
  } | null = null;
  private activeRetouchSession: {
    tool: 'clone-stamp' | 'spot-heal' | 'dodge-burn' | 'smudge-blur';
    layerId: string;
    tileLayerId: string;
    sourceBitmap?: RawBitmap;
    offsetX: number;
    offsetY: number;
    lastX: number;
    lastY: number;
    smudgeState?: SmudgeState;
  } | null = null;
  private eyedropperCache: { version: number; bitmap: RawBitmap } | null = null;
  private seamScore: { score: number; horizontalScore: number; verticalScore: number } | null = null;
  private seamHeatmapCanvas: HTMLCanvasElement | null = null;
  private seamBusy = false;
  private showSeamHeatmap = false;
  private seamOverlapPercent = 18;
  private seamLightingStrength = 0.85;
  private seamRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  // Phase 8: Beyond-Photoshop Superpowers state
  private extractedPalette: ExtractedSwatch[] = [];
  private paletteBusy = false;
  private macroRecording = false;
  private recordingDraft: StudioMacroRecipe | null = null;
  private multiCropModalOpen = false;

  constructor(preferWebGL2 = true) {
    registerPhase1Defaults();
    registerPhase3Adjustments();
    registerPhase3Filters();
    this.preferWebGL2 = preferWebGL2;
    // Start deterministically with Canvas2D & empty doc so Astro SSR and first client hydration render match identically
    this.compositor = createStudioCompositor(false);
    this.doc = createEmptyDocument({
      name: 'Barn Portrait Studio',
      width: 900,
      height: 600,
      dpi: 72,
      background: 'white',
    });
    this.history.init(this.doc);
  }

  /**
   * Called once on client mount (`useEffect`) to upgrade to WebGL2, populate the
   * initial sample document, and check IndexedDB crash recovery without SSR mismatch.
   */
  public mountClient(): void {
    if (this.mountedClient || typeof document === 'undefined') return;
    this.mountedClient = true;
    if (this.preferWebGL2) {
      const upgraded = createStudioCompositor(true);
      if (upgraded.backend === 'webgl2') {
        this.compositor.dispose();
        this.compositor = upgraded;
      } else {
        upgraded.dispose();
      }
    }
    if (this.doc.rootOrder.length === 0) {
      this.initSampleDocument();
    } else {
      this.emitUiChange();
      this.requestRender(false);
    }
    void this.checkRecoveryAvailable();
  }

  private async checkRecoveryAvailable(): Promise<void> {
    const meta = await peekRecoveryMeta();
    if (meta && meta.layerCount > 0) {
      this.recoveryMeta = meta;
      this.emitUiChange();
    }
  }

  public initSampleDocument(): void {
    const w = 900;
    const h = 600;
    this.tileStore.clear();
    this.assetStore.clear();
    this.doc = createEmptyDocument({
      name: 'Barn Portrait Studio',
      width: w,
      height: h,
      dpi: 72,
      background: 'white',
    });

    const sampleCanvas = createSampleCanvas('barn-portrait', w, h);
    const baseLayer = this.buildImageLayerNode(sampleCanvas, 'Barn Portrait (Source)', w, h);
    const titleLayer: StudioLayerNode = {
      id: makeStudioId('txt'),
      parentId: null,
      name: 'Comic Title',
      kind: 'text',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'yellow',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: { ...createDefaultTransform(w / 2, 74, 1), rotation: -2 },
      styles: createDefaultStyles(),
      smartFilters: [],
      text: {
        text: 'PIGTURE STUDIO!',
        fontSize: 54,
        fontFamily: 'Fredoka',
        fontWeight: 800,
        align: 'center',
        fillColor: '#FFD23F',
        strokeColor: '#3B1F16',
        strokeWidth: 7,
      },
    };

    this.doc.layersById[baseLayer.id] = baseLayer;
    this.doc.layersById[titleLayer.id] = titleLayer;
    this.doc.rootOrder = [baseLayer.id, titleLayer.id];
    this.activeLayerId = baseLayer.id;
    this.setSelectionInternal(null);
    this.polyPoints = [];
    this.resetMagneticState();
    this.magneticEdgeMap = null;
    this.savedChannels = [];
    this.cropDraft = null;

    const thumb = this.captureThumbnail();
    this.history.init(this.doc, thumb);
    this.fitToViewport();
    this.emitUiChange();
    this.requestRender(false);
  }

  public attachViewport(canvas: HTMLCanvasElement | null, cssWidth: number, cssHeight: number): void {
    this.targetCanvas = canvas;
    if (cssWidth > 0 && cssHeight > 0) {
      const wasUnset = this.viewportCssW === 640 && this.viewportCssH === 440;
      this.viewportCssW = cssWidth;
      this.viewportCssH = cssHeight;
      this.dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
      if (canvas) {
        const bw = Math.max(1, Math.round(cssWidth * this.dpr));
        const bh = Math.max(1, Math.round(cssHeight * this.dpr));
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
      }
      if (wasUnset) {
        this.fitToViewport();
      }
    }
    this.requestRender(false);
  }

  public resizeViewport(cssWidth: number, cssHeight: number): void {
    if (cssWidth <= 0 || cssHeight <= 0) return;
    const prevW = this.viewportCssW;
    const prevH = this.viewportCssH;
    this.viewportCssW = cssWidth;
    this.viewportCssH = cssHeight;
    this.dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    if (this.targetCanvas) {
      const bw = Math.max(1, Math.round(cssWidth * this.dpr));
      const bh = Math.max(1, Math.round(cssHeight * this.dpr));
      if (this.targetCanvas.width !== bw || this.targetCanvas.height !== bh) {
        this.targetCanvas.width = bw;
        this.targetCanvas.height = bh;
      }
    }
    // Keep document centered when viewport container changes dramatically
    if (Math.abs(prevW - cssWidth) > 20 || Math.abs(prevH - cssHeight) > 20) {
      this.fitToViewport();
    } else {
      this.requestRender(false);
    }
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public subscribeOverlay = (listener: () => void): (() => void) => {
    this.overlayListeners.add(listener);
    return () => this.overlayListeners.delete(listener);
  };

  public getSnapshot = (): StudioUISnapshot => {
    if (this.cachedSnapshot && this.cachedSnapshot.version === this.snapshotVersion) {
      return this.cachedSnapshot;
    }
    this.cachedSnapshot = {
      version: this.snapshotVersion,
      doc: this.doc,
      activeLayerId: this.getActiveLayer()?.id ?? null,
      activeTool: this.activeTool,
      workspaceMode: this.workspaceMode,
      fullscreenFocus: this.fullscreenFocus,
      camera: { ...this.camera },
      showGrid: this.showGrid,
      showMaskOverlay: this.showMaskOverlay,
      splitBeforeAfter: { ...this.splitBeforeAfter },
      selection: this.selection,
      selectionContours: this.selectionContours,
      hasSelection: Boolean(this.selectionContours && !this.selectionContours.isEmpty),
      selCombine: this.selCombine,
      wandTolerance: this.wandTolerance,
      wandContiguous: this.wandContiguous,
      wandAntiAlias: this.wandAntiAlias,
      wandSampleAllLayers: this.wandSampleAllLayers,
      selFeather: this.selFeather,
      quickBrushSize: this.quickBrushSize,
      quickBrushMode: this.quickBrushMode,
      quickBrushSensitivity: this.quickBrushSensitivity,
      quickSampleAllLayers: this.quickSampleAllLayers,
      magneticSearchWidth: this.magneticSearchWidth,
      magneticEdgeWeight: this.magneticEdgeWeight,
      magneticAnchors: this.magneticAnchors,
      magneticCommittedPoints: this.magneticCommittedPoints,
      polyPoints: this.polyPoints,
      savedChannels: this.savedChannels,
      selectionTransform: this.selectionTransform ? { ...this.selectionTransform } : null,
      selectionBusy: this.selectionBusy,
      colorRangeModalOpen: this.colorRangeModalOpen,
      refineEdgeModalOpen: this.refineEdgeModalOpen,
      maskBrushVal: this.maskBrushVal,
      maskBrushSize: this.maskBrushSize,
      maskBrushHardness: this.maskBrushHardness,
      blendIfModalLayerId: this.blendIfModalLayerId,
      hasCopiedStyle: this.copiedLayerStyle !== null,
      cropDraft: this.cropDraft ? { ...this.cropDraft } : null,
      freeTransformActive: this.freeTransformActive,
      freeTransformLayerId: this.freeTransformLayerId,
      showWarpTangents: this.showWarpTangents,
      activeWarpKnotIdx: this.activeWarpKnotIdx,
      liquifyModalOpen: this.liquifyModalOpen,
      commandPaletteOpen: this.commandPaletteOpen,
      newDocModalOpen: this.newDocModalOpen,
      resizeCanvasModalOpen: this.resizeCanvasModalOpen,
      activeInspectorTab: this.activeInspectorTab,
      statusMessage: this.statusMessage,
      subjectBusy: this.subjectBusy,
      spacePanning: this.spacePanning,
      historyEntries: this.history.getEntries(),
      historyIndex: this.history.getCurrentIndex(),
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      historyBytes: this.history.getMemoryBytes(),
      historyBudgetBytes: this.history.getBudgetBytes(),
      tileMemoryBytes: this.tileStore.getMemoryBytes(),
      backend: this.compositor.backend,
      lastFrameMs: this.lastFrameMs,
      recoveryMeta: this.recoveryMeta,
      brush: { ...this.brush },
      symmetry: { ...this.symmetry },
      customBrushPresets: this.customBrushPresets,
      colorSwatches: this.colorSwatches,
      cloneSource: this.cloneSource ? { ...this.cloneSource } : null,
      cloneAligned: this.cloneAligned,
      cloneSampleAllLayers: this.cloneSampleAllLayers,
      healMode: this.healMode,
      dodgeBurnMode: this.dodgeBurnMode,
      dodgeBurnRange: this.dodgeBurnRange,
      dodgeBurnStrength: this.dodgeBurnStrength,
      smudgeBlurMode: this.smudgeBlurMode,
      smudgeBlurStrength: this.smudgeBlurStrength,
      bucketTolerance: this.bucketTolerance,
      bucketContiguous: this.bucketContiguous,
      bucketSampleAllLayers: this.bucketSampleAllLayers,
      gradientConfig: {
        ...this.gradientConfig,
        stops: this.gradientConfig.stops.map((s) => ({ ...s })),
      },
      gradientModalOpen: this.gradientModalOpen,
      contentAwareMethod: this.contentAwareMethod,
      retouchBusy: this.retouchBusy,
      seamScore: this.seamScore ? { ...this.seamScore } : null,
      seamBusy: this.seamBusy,
      showSeamHeatmap: this.showSeamHeatmap,
      seamOverlapPercent: this.seamOverlapPercent,
      seamLightingStrength: this.seamLightingStrength,
      showRulers: this.showRulers,
      rulerUnit: this.doc.rulerUnit ?? 'px',
      gridConfig: this.doc.gridConfig ?? DEFAULT_GRID_CONFIG,
      snapEnabled: this.snapEnabled,
      snapToGrid: this.snapToGrid,
      activeSmartGuides: this.activeSmartGuides,
      activeSpacingIndicators: this.activeSpacingIndicators,
      penDraftPath: this.penDraftPath,
      selectedAnchorIndex: this.selectedAnchorIndex,
      inlineTextEditLayerId: this.inlineTextEditLayerId,
      shapeToolPreset: this.shapeToolPreset,
      customFontFamilies: listCustomFonts().map((f) => f.familyName),
      extractedPalette: this.extractedPalette,
      paletteBusy: this.paletteBusy,
      macroRecording: this.macroRecording,
      recordingDraft: this.recordingDraft ? { ...this.recordingDraft, steps: [...this.recordingDraft.steps] } : null,
      multiCropModalOpen: this.multiCropModalOpen,
      proExportModalOpen: this.proExportModalOpen,
      proExportInitialFormat: this.proExportInitialFormat,
      linkedFileName: this.linkedFileName,
      hasLinkedFileHandle: this.linkedFileHandle !== null,
      ioBusy: this.ioBusy,
    };
    return this.cachedSnapshot;
  };

  private emitUiChange(): void {
    this.snapshotVersion += 1;
    this.cachedSnapshot = null;
    for (const l of this.listeners) l();
    for (const ol of this.overlayListeners) ol();
  }

  private emitOverlayOnly(): void {
    for (const ol of this.overlayListeners) ol();
  }

  /**
   * Coalesces high-frequency pointermove / zoom / scrub calls into a single
   * animation frame composite.
   */
  public requestRender(interactiveProxy = false): void {
    if (interactiveProxy) this.pendingInteractiveProxy = true;
    if (this.rafId !== null || typeof requestAnimationFrame === 'undefined') {
      if (typeof requestAnimationFrame === 'undefined') this.renderNow(interactiveProxy);
      return;
    }
    this.rafId = requestAnimationFrame(() => {
      const useProxy = this.pendingInteractiveProxy;
      this.rafId = null;
      this.pendingInteractiveProxy = false;
      this.renderNow(useProxy);
    });
  }

  public renderNow(interactiveProxy = false): void {
    if (!this.targetCanvas) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

    let compareDoc: StudioDocument | undefined;
    if (this.splitBeforeAfter.enabled && this.splitBeforeAfter.compareSnapshotId !== 'original') {
      const slot = this.doc.snapshots.find((s) => s.id === this.splitBeforeAfter.compareSnapshotId);
      if (slot) {
        try {
          compareDoc = JSON.parse(slot.docStateJson) as StudioDocument;
        } catch {
          compareDoc = undefined;
        }
      }
    }

    this.compositor.renderViewport({
      targetCanvas: this.targetCanvas,
      doc: this.doc,
      tileStore: this.tileStore,
      assetStore: this.assetStore,
      viewport: {
        zoom: this.camera.zoom,
        panX: this.camera.panX,
        panY: this.camera.panY,
        dpr: this.dpr,
        interactiveProxy,
      },
      splitBeforeAfter: this.splitBeforeAfter.enabled
        ? {
            enabled: true,
            splitRatio: this.splitBeforeAfter.splitRatio,
            compareSnapshotId: this.splitBeforeAfter.compareSnapshotId,
            compareDoc,
          }
        : undefined,
      showMaskOverlay:
        this.showMaskOverlay && this.getActiveLayer()
          ? { layerId: this.getActiveLayer()!.id }
          : undefined,
      dirtyRect: this.tileStore.dirtyTracker.consumeGlobal() ?? undefined,
    });

    if (typeof performance !== 'undefined') {
      this.lastFrameMs = +(performance.now() - t0).toFixed(2);
    }
    this.emitOverlayOnly();
  }

  private captureThumbnail(): string | undefined {
    if (typeof document === 'undefined') return undefined;
    try {
      const tw = 88;
      const th = 56;
      if (!this.thumbCanvas) {
        this.thumbCanvas = document.createElement('canvas');
        this.thumbCanvas.width = tw;
        this.thumbCanvas.height = th;
      }
      const ctx = this.thumbCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, tw, th);
      ctx.fillStyle = '#F8F5F2';
      ctx.fillRect(0, 0, tw, th);
      if (this.targetCanvas && this.targetCanvas.width > 0 && this.targetCanvas.height > 0) {
        ctx.drawImage(this.targetCanvas, 0, 0, tw, th);
      } else {
        const fit = fitDocumentToViewport(this.doc.width, this.doc.height, tw, th, 2);
        this.compositor.renderViewport({
          targetCanvas: this.thumbCanvas,
          doc: this.doc,
          tileStore: this.tileStore,
          assetStore: this.assetStore,
          viewport: { ...fit, dpr: 1, interactiveProxy: true },
        });
      }
      return this.thumbCanvas.toDataURL('image/webp', 0.65);
    } catch {
      return undefined;
    }
  }

  private commitDoc(label: string, mutator: (draft: StudioDocument) => void, tileDiffs: TileDiff[] = []): void {
    const prev = deepCloneDoc(this.doc);
    const next = deepCloneDoc(this.doc);
    mutator(next);
    const normalized = deepCloneDoc(next);
    this.doc = normalized;
    this.magneticEdgeMap = null;
    this.renderNow(false);
    const thumb = this.captureThumbnail();
    this.history.push(label, prev, normalized, tileDiffs, thumb);
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  public getActiveLayer(): StudioLayerNode | null {
    if (this.activeLayerId && this.doc.layersById[this.activeLayerId]) {
      return this.doc.layersById[this.activeLayerId];
    }
    const flat = flattenLayerIdsBottomToTop(this.doc);
    const lastId = flat[flat.length - 1] ?? this.doc.rootOrder[this.doc.rootOrder.length - 1];
    return lastId ? this.doc.layersById[lastId] ?? null : null;
  }

  // --- Camera & Viewport Actions ---

  public fitToViewport(): void {
    this.camera = fitDocumentToViewport(
      this.doc.width,
      this.doc.height,
      this.viewportCssW,
      this.viewportCssH,
      24
    );
    this.requestRender(false);
    this.emitUiChange();
  }

  public setZoom(nextZoom: number, anchorScreenX?: number, anchorScreenY?: number): void {
    const sx = anchorScreenX ?? this.viewportCssW * 0.5;
    const sy = anchorScreenY ?? this.viewportCssH * 0.5;
    this.camera = zoomAtScreenPoint(this.camera, clampZoom(nextZoom), sx, sy);
    this.requestRender(false);
    this.emitUiChange();
  }

  public zoomStep(dir: 'in' | 'out', anchorScreenX?: number, anchorScreenY?: number): void {
    const next = stepZoom(this.camera.zoom, dir);
    this.setZoom(next, anchorScreenX, anchorScreenY);
  }

  public zoomWheel(deltaY: number, screenX: number, screenY: number): void {
    const factor = deltaY < 0 ? 1.14 : 1 / 1.14;
    this.camera = zoomAtScreenPoint(this.camera, this.camera.zoom * factor, screenX, screenY);
    this.requestRender(true);
    this.emitUiChange();
  }

  public panBy(dxCss: number, dyCss: number, interactive = true): void {
    this.camera = {
      ...this.camera,
      panX: this.camera.panX + dxCss,
      panY: this.camera.panY + dyCss,
    };
    this.requestRender(interactive);
    this.emitOverlayOnly();
  }

  public commitCameraUi(): void {
    this.requestRender(false);
    this.emitUiChange();
  }

  public setSpacePanning(active: boolean): void {
    if (this.spacePanning === active) return;
    this.spacePanning = active;
    this.emitUiChange();
  }

  // --- Workspace Mode, Focus, Modals & Split View ---

  public setWorkspaceMode(mode: WorkspaceMode): void {
    this.workspaceMode = mode;
    this.statusMessage =
      mode === 'pro'
        ? 'Pro Mode ON — full blend styles, Fill opacity, extra tools, and live RAM stats unlocked!'
        : 'Simple Mode ON — clean, cozy everyday controls ready to go!';
    this.emitUiChange();
  }

  public toggleWorkspaceMode(): void {
    this.setWorkspaceMode(this.workspaceMode === 'simple' ? 'pro' : 'simple');
  }

  public setFullscreenFocus(active: boolean): void {
    this.fullscreenFocus = active;
    this.statusMessage = active
      ? 'Fullscreen Focus Mode — press Esc anytime to return to the page.'
      : 'Back to normal page view.';
    this.emitUiChange();
  }

  public setCommandPaletteOpen(open: boolean): void {
    this.commandPaletteOpen = open;
    this.emitUiChange();
  }

  public setNewDocModalOpen(open: boolean): void {
    this.newDocModalOpen = open;
    this.emitUiChange();
  }

  public setResizeCanvasModalOpen(open: boolean): void {
    this.resizeCanvasModalOpen = open;
    this.emitUiChange();
  }

  public setActiveInspectorTab(tab: InspectorTabId): void {
    this.activeInspectorTab = tab;
    this.emitUiChange();
  }

  public toggleGrid(): void {
    this.showGrid = !this.showGrid;
    this.emitUiChange();
  }

  public setShowMaskOverlay(show: boolean): void {
    this.showMaskOverlay = show;
    this.requestRender(false);
    this.emitUiChange();
  }

  public toggleSplitBeforeAfter(): void {
    this.splitBeforeAfter = {
      ...this.splitBeforeAfter,
      enabled: !this.splitBeforeAfter.enabled,
    };
    this.statusMessage = this.splitBeforeAfter.enabled
      ? 'Drag the split curtain left & right to compare Before vs After!'
      : 'Closed Before/After curtain.';
    this.requestRender(false);
    this.emitUiChange();
  }

  public setSplitRatio(ratio: number, interactive = true): void {
    this.splitBeforeAfter = {
      ...this.splitBeforeAfter,
      splitRatio: Math.max(0.02, Math.min(0.98, ratio)),
    };
    this.requestRender(interactive);
    if (!interactive) this.emitUiChange();
  }

  public setSplitCompareTarget(target: 'original' | 'A' | 'B' | 'C'): void {
    this.splitBeforeAfter = {
      ...this.splitBeforeAfter,
      enabled: true,
      compareSnapshotId: target,
    };
    this.requestRender(false);
    this.emitUiChange();
  }

  // --- A/B/C Look Snapshots ---

  public saveLookSnapshot(slotId: 'A' | 'B' | 'C'): void {
    this.renderNow(false);
    const thumbUrl = this.captureThumbnail() ?? '';
    // Strip nested snapshots so JSON stays tiny
    const docForSlot: StudioDocument = { ...deepCloneDoc(this.doc), snapshots: [] };
    const docStateJson = JSON.stringify(docForSlot);
    const nextSnapshots = this.doc.snapshots.filter((s) => s.id !== slotId);
    nextSnapshots.push({
      id: slotId,
      label: `Look ${slotId}`,
      docStateJson,
      thumbUrl,
      createdAt: Date.now(),
    });
    nextSnapshots.sort((a, b) => a.id.localeCompare(b.id));
    this.doc = { ...this.doc, snapshots: nextSnapshots };
    this.statusMessage = `Saved Look ${slotId}! Compare it live anytime with the Split Curtain.`;
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  public applyLookSnapshot(slotId: 'A' | 'B' | 'C'): void {
    const slot = this.doc.snapshots.find((s) => s.id === slotId);
    if (!slot) return;
    try {
      const parsed = JSON.parse(slot.docStateJson) as StudioDocument;
      const keepSnapshots = [...this.doc.snapshots];
      this.commitDoc(`Loaded Look ${slotId}`, (draft) => {
        Object.assign(draft, parsed, { snapshots: keepSnapshots });
      });
      this.statusMessage = `Switched canvas to Look ${slotId}!`;
      this.emitUiChange();
    } catch {
      this.statusMessage = `Could not load Look ${slotId}.`;
      this.emitUiChange();
    }
  }

  // --- Document Creation, Resize & Crop/Straighten ---

  public createNewDocument(opts: {
    name: string;
    width: number;
    height: number;
    dpi: number;
    background: 'transparent' | 'white' | 'custom';
    backgroundColor: string;
    includeSample?: boolean;
    matchPhotoCanvas?: HTMLCanvasElement;
    matchPhotoName?: string;
  }): void {
    this.tileStore.clear();
    this.assetStore.clear();
    this.linkedFileHandle = null;
    this.linkedFileName = null;
    this.doc = createEmptyDocument(opts);

    if (opts.matchPhotoCanvas) {
      const layer = this.buildImageLayerNode(
        opts.matchPhotoCanvas,
        opts.matchPhotoName || 'Matched Photo',
        this.doc.width,
        this.doc.height
      );
      this.doc.layersById[layer.id] = layer;
      this.doc.rootOrder = [layer.id];
      this.activeLayerId = layer.id;
    } else if (opts.includeSample) {
      const sampleW = Math.min(this.doc.width, 1920);
      const sampleH = Math.min(this.doc.height, 1080);
      const sample = createSampleCanvas('barn-portrait', sampleW, sampleH);
      const layer = this.buildImageLayerNode(sample, 'Barn Portrait (Source)', this.doc.width, this.doc.height);
      const fit = Math.min(this.doc.width / sampleW, this.doc.height / sampleH);
      layer.transform.scaleX = fit;
      layer.transform.scaleY = fit;
      this.doc.layersById[layer.id] = layer;
      this.doc.rootOrder = [layer.id];
      this.activeLayerId = layer.id;
    } else {
      // Blank raster paint layer ready to draw on
      const tileLayerId = makeStudioId('tiles');
      this.tileStore.createLayer(tileLayerId);
      const paintLayer: StudioLayerNode = {
        id: makeStudioId('rst'),
        parentId: null,
        name: 'Layer 1',
        kind: 'raster',
        visible: true,
        locks: createDefaultLocks(),
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        tileLayerId,
      };
      this.doc.layersById[paintLayer.id] = paintLayer;
      this.doc.rootOrder = [paintLayer.id];
      this.activeLayerId = paintLayer.id;
    }

    this.setSelectionInternal(null);
    this.polyPoints = [];
    this.resetMagneticState();
    this.magneticEdgeMap = null;
    this.savedChannels = [];
    this.cropDraft = null;
    this.newDocModalOpen = false;
    this.fitToViewport();
    this.renderNow(false);
    this.history.init(this.doc, this.captureThumbnail());
    this.statusMessage = `Created "${this.doc.name}" (${this.doc.width}×${this.doc.height}px @ ${this.doc.dpi} DPI)!`;
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  public resizeCanvas(
    newWidth: number,
    newHeight: number,
    anchor: CanvasAnchor = 'center',
    scaleLayers = false
  ): void {
    const nw = Math.max(16, Math.min(8192, Math.round(newWidth)));
    const nh = Math.max(16, Math.min(8192, Math.round(newHeight)));
    const oldW = this.doc.width;
    const oldH = this.doc.height;
    if (nw === oldW && nh === oldH) {
      this.resizeCanvasModalOpen = false;
      this.emitUiChange();
      return;
    }

    const sx = nw / oldW;
    const sy = nh / oldH;
    const anchorXFactor = anchor.includes('left') ? 0 : anchor.includes('right') ? 1 : 0.5;
    const anchorYFactor = anchor.includes('top') ? 0 : anchor.includes('bottom') ? 1 : 0.5;
    const dx = (nw - oldW) * anchorXFactor;
    const dy = (nh - oldH) * anchorYFactor;

    this.commitDoc(`Resized Canvas (${nw}×${nh})`, (draft) => {
      draft.width = nw;
      draft.height = nh;
      for (const layer of Object.values(draft.layersById)) {
        if (scaleLayers) {
          layer.transform.x *= sx;
          layer.transform.y *= sy;
          layer.transform.scaleX *= sx;
          layer.transform.scaleY *= sy;
        } else {
          layer.transform.x += dx;
          layer.transform.y += dy;
        }
      }
    });

    this.setSelectionInternal(null);
    this.resizeCanvasModalOpen = false;
    this.fitToViewport();
    this.recordMacroStepIfActive('resize-canvas', `Resize Canvas (${nw}×${nh}px)`, {
      width: nw,
      height: nh,
      scaleLayers,
    });
    this.statusMessage = `Canvas resized to ${nw}×${nh}px!`;
    this.emitUiChange();
  }

  public startCrop(): void {
    const padX = Math.round(this.doc.width * 0.06);
    const padY = Math.round(this.doc.height * 0.06);
    this.cropDraft = {
      active: true,
      x: padX,
      y: padY,
      width: Math.max(16, this.doc.width - padX * 2),
      height: Math.max(16, this.doc.height - padY * 2),
      angleDeg: 0,
      aspectLock: 'free',
    };
    this.activeTool = 'crop';
    this.statusMessage = 'Drag the crop box corners or tilt the Straighten slider, then click Apply Crop!';
    this.emitUiChange();
  }

  public updateCropDraft(patch: Partial<CropStraightenDraft>): void {
    if (!this.cropDraft) this.startCrop();
    if (!this.cropDraft) return;
    const next = { ...this.cropDraft, ...patch };
    next.width = Math.max(16, Math.min(this.doc.width, Math.round(next.width)));
    next.height = Math.max(16, Math.min(this.doc.height, Math.round(next.height)));
    next.x = Math.max(0, Math.min(this.doc.width - next.width, Math.round(next.x)));
    next.y = Math.max(0, Math.min(this.doc.height - next.height, Math.round(next.y)));
    if (patch.aspectLock && patch.aspectLock !== 'free') {
      const ratios: Record<string, number> = {
        '1:1': 1,
        '4:5': 4 / 5,
        '16:9': 16 / 9,
        '9:16': 9 / 16,
        '4:3': 4 / 3,
      };
      const ratio = ratios[patch.aspectLock];
      if (ratio) {
        const cx = next.x + next.width / 2;
        const cy = next.y + next.height / 2;
        let w = next.width;
        let h = Math.round(w / ratio);
        if (h > this.doc.height) {
          h = this.doc.height;
          w = Math.round(h * ratio);
        }
        next.width = Math.max(16, w);
        next.height = Math.max(16, h);
        next.x = Math.max(0, Math.min(this.doc.width - next.width, Math.round(cx - next.width / 2)));
        next.y = Math.max(0, Math.min(this.doc.height - next.height, Math.round(cy - next.height / 2)));
      }
    }
    this.cropDraft = next;
    this.emitUiChange();
  }

  public applyCrop(): void {
    const draft = this.cropDraft;
    if (!draft) return;
    const cx = draft.x + draft.width / 2;
    const cy = draft.y + draft.height / 2;
    const rad = (draft.angleDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    this.commitDoc(`Cropped Canvas (${draft.width}×${draft.height})`, (doc) => {
      doc.width = Math.max(16, Math.round(draft.width));
      doc.height = Math.max(16, Math.round(draft.height));
      for (const layer of Object.values(doc.layersById)) {
        const relX = layer.transform.x - cx;
        const relY = layer.transform.y - cy;
        layer.transform.x = draft.width / 2 + (relX * cosA - relY * sinA);
        layer.transform.y = draft.height / 2 + (relX * sinA + relY * cosA);
        layer.transform.rotation = +(layer.transform.rotation + draft.angleDeg).toFixed(1);
      }
    });

    this.cropDraft = null;
    this.setSelectionInternal(null);
    this.activeTool = 'move';
    this.fitToViewport();
    this.recordMacroStepIfActive('crop-aspect', `Crop Aspect (${this.doc.width}×${this.doc.height})`, {
      ratioW: this.doc.width,
      ratioH: this.doc.height,
    });
    this.statusMessage = `Cropped canvas to ${this.doc.width}×${this.doc.height}px!`;
    this.emitUiChange();
  }

  public cancelCrop(): void {
    this.cropDraft = null;
    if (this.activeTool === 'crop') this.activeTool = 'move';
    this.statusMessage = 'Crop cancelled.';
    this.emitUiChange();
  }

  // --- Tool & Selection Configuration ---

  public selectTool(tool: ToolId): void {
    if (tool === 'liquify') {
      if (this.freeTransformActive) this.commitFreeTransform();
      this.setLiquifyModalOpen(true);
      return;
    }
    if (tool === 'free-transform') {
      this.startFreeTransform();
      return;
    }
    if (this.freeTransformActive) {
      this.commitFreeTransform();
    }
    if (this.activeTool === 'crop' && tool !== 'crop') {
      this.cropDraft = null;
    }
    if (this.activeTool === 'sel-magnetic' && tool !== 'sel-magnetic') {
      this.resetMagneticState();
    }
    this.activeTool = tool;
    if (tool === 'crop' && !this.cropDraft) {
      this.startCrop();
      return;
    }
    if (tool === 'perspective') {
      const layer = this.findTransformableLayer();
      if (layer) {
        this.activeLayerId = layer.id;
        if (layer.transform.warpMode === 'none') {
          this.setActiveLayerWarpMode('perspective');
        }
      }
    }
    if (tool === 'sel-magnetic') {
      void this.ensureMagneticEdgeMap();
    }
    if (
      (tool === 'brush' ||
        tool === 'eraser' ||
        tool === 'clone-stamp' ||
        tool === 'spot-heal' ||
        tool === 'dodge-burn' ||
        tool === 'smudge-blur' ||
        tool === 'paint-bucket' ||
        tool === 'gradient' ||
        tool === 'eyedropper') &&
      this.activeInspectorTab !== 'wrap'
    ) {
      this.activeInspectorTab = 'brush';
    }
    this.emitUiChange();
  }

  public setSelCombine(mode: SelectionCombineMode): void {
    this.selCombine = mode;
    this.emitUiChange();
  }

  public setWandTolerance(val: number): void {
    this.wandTolerance = Math.max(1, Math.min(100, val));
    this.emitUiChange();
  }

  public setWandContiguous(contiguous: boolean): void {
    this.wandContiguous = contiguous;
    this.emitUiChange();
  }

  public setWandAntiAlias(antiAlias: boolean): void {
    this.wandAntiAlias = antiAlias;
    this.emitUiChange();
  }

  public setWandSampleAllLayers(sampleAll: boolean): void {
    this.wandSampleAllLayers = sampleAll;
    this.emitUiChange();
  }

  public setSelFeather(px: number): void {
    this.selFeather = Math.max(0, Math.min(32, px));
    this.emitUiChange();
  }

  public setQuickBrushSize(size: number): void {
    this.quickBrushSize = Math.max(6, Math.min(160, Math.round(size)));
    this.emitUiChange();
  }

  public setQuickBrushMode(mode: 'add' | 'subtract'): void {
    this.quickBrushMode = mode;
    this.emitUiChange();
  }

  public setQuickBrushSensitivity(val: number): void {
    this.quickBrushSensitivity = Math.max(5, Math.min(90, Math.round(val)));
    this.emitUiChange();
  }

  public setQuickSampleAllLayers(sampleAll: boolean): void {
    this.quickSampleAllLayers = sampleAll;
    this.emitUiChange();
  }

  public setMagneticSearchWidth(width: number): void {
    this.magneticSearchWidth = Math.max(8, Math.min(48, Math.round(width)));
    this.emitUiChange();
  }

  public setMagneticEdgeWeight(weight: number): void {
    this.magneticEdgeWeight = Math.max(0.2, Math.min(1, weight));
    this.emitUiChange();
  }

  public setColorRangeModalOpen(open: boolean): void {
    this.colorRangeModalOpen = open;
    if (!open) this.workerClient.cancelChannel('color-range-preview');
    this.emitUiChange();
  }

  public setRefineEdgeModalOpen(open: boolean): void {
    if (open && !hasActiveSelection(this.selection)) {
      this.statusMessage = 'Make a cutout selection first, then click Refine Hair & Edges!';
      this.emitUiChange();
      return;
    }
    this.refineEdgeModalOpen = open;
    if (!open) this.workerClient.cancelChannel('refine-edge-preview');
    this.emitUiChange();
  }

  public setMaskBrushVal(val: 0 | 128 | 255): void {
    this.maskBrushVal = val;
    this.activeTool = 'mask-paint';
    this.emitUiChange();
  }

  public setMaskBrushSize(size: number): void {
    this.maskBrushSize = Math.max(4, Math.min(200, Math.round(size)));
    this.emitUiChange();
  }

  public setMaskBrushHardness(hardness: number): void {
    this.maskBrushHardness = Math.max(0, Math.min(1, hardness));
    this.emitUiChange();
  }

  public openBlendIfModal(layerId: string | null): void {
    this.blendIfModalLayerId = layerId && this.doc.layersById[layerId] ? layerId : null;
    this.emitUiChange();
  }

  public setLayerBlendIf(
    layerId: string,
    blendIf: BlendIfConfig | undefined,
    recordHistory = false
  ): void {
    const existing = this.doc.layersById[layerId];
    if (!existing || existing.locks.all) return;
    this.updateLayer(layerId, { blendIf }, recordHistory, `Updated Blend If on ${existing.name}`);
  }

  public setActiveLayer(layerId: string): void {
    if (this.doc.layersById[layerId]) {
      this.activeLayerId = layerId;
      this.emitUiChange();
      this.requestRender(false);
    }
  }

  // --- Layer CRUD ---

  private buildImageLayerNode(
    srcCanvas: HTMLCanvasElement,
    name: string,
    docW: number,
    docH: number
  ): StudioLayerNode {
    const assetId = makeStudioId('asset');
    this.assetStore.registerCanvas(assetId, srcCanvas);
    const fit = Math.min(docW / Math.max(1, srcCanvas.width), docH / Math.max(1, srcCanvas.height), 1);
    return {
      id: makeStudioId('img'),
      parentId: null,
      name,
      kind: 'image',
      visible: true,
      locks: createDefaultLocks(),
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(docW / 2, docH / 2, fit),
      styles: createDefaultStyles(),
      smartFilters: [],
      imageAssetId: assetId,
    };
  }

  public addImageCanvasLayer(canvas: HTMLCanvasElement, name: string): void {
    const layer = this.buildImageLayerNode(canvas, name, this.doc.width, this.doc.height);
    this.commitDoc(`Added Photo "${name}"`, (draft) => {
      draft.layersById[layer.id] = layer;
      draft.rootOrder.push(layer.id);
    });
    this.activeLayerId = layer.id;
    this.statusMessage = `Added "${name}" as its own layer (${canvas.width}×${canvas.height}px) — your original stays safe!`;
    this.emitUiChange();
  }

  public async addImageFileLayer(file: File): Promise<void> {
    const img = await loadImageFromBlob(file);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    this.addImageCanvasLayer(c, file.name);
  }

  public addLayerKind(kind: Exclude<LayerKind, 'image'>): void {
    const cx = this.doc.width / 2;
    const cy = this.doc.height / 2;
    const scaleFactor = Math.max(1, Math.min(this.doc.width, this.doc.height) / 600);
    let created: StudioLayerNode;

    if (kind === 'adjustment') {
      created = {
        id: makeStudioId('adj'),
        parentId: null,
        name: 'Color Glow-Up',
        kind: 'adjustment',
        visible: true,
        locks: createDefaultLocks(),
        colorTag: 'pink',
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(cx, cy, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        adjustment: {
          type: 'basic-glow',
          brightness: 106,
          contrast: 112,
          saturation: 118,
          hue: 0,
          blur: 0,
        },
      };
    } else if (kind === 'vector') {
      const sz = Math.round(180 * scaleFactor);
      created = {
        id: makeStudioId('vec'),
        parentId: null,
        name: 'Cartoon Sticker Shape',
        kind: 'vector',
        visible: true,
        locks: createDefaultLocks(),
        colorTag: 'sky',
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(cx, cy, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        vector: {
          shapeType: 'star',
          width: sz,
          height: sz,
          fillColor: '#FF85B3',
          strokeColor: '#3B1F16',
          strokeWidth: Math.round(5 * scaleFactor),
        },
      };
    } else if (kind === 'text') {
      created = {
        id: makeStudioId('txt'),
        parentId: null,
        name: 'Text Layer',
        kind: 'text',
        visible: true,
        locks: createDefaultLocks(),
        colorTag: 'yellow',
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(cx, cy, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        text: {
          text: 'OINK!',
          fontSize: Math.round(64 * scaleFactor),
          fontFamily: 'Fredoka',
          fontWeight: 800,
          align: 'center',
          fillColor: '#FFD23F',
          strokeColor: '#3B1F16',
          strokeWidth: Math.round(7 * scaleFactor),
        },
      };
    } else if (kind === 'raster') {
      const tileLayerId = makeStudioId('tiles');
      this.tileStore.createLayer(tileLayerId);
      created = {
        id: makeStudioId('rst'),
        parentId: null,
        name: 'Paint Layer',
        kind: 'raster',
        visible: true,
        locks: createDefaultLocks(),
        colorTag: 'green',
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(cx, cy, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        tileLayerId,
      };
    } else if (kind === 'group') {
      created = {
        id: makeStudioId('grp'),
        parentId: null,
        name: 'Layer Folder',
        kind: 'group',
        visible: true,
        locks: createDefaultLocks(),
        colorTag: 'purple',
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'pass-through',
        clippingMask: false,
        transform: createDefaultTransform(cx, cy, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        collapsed: false,
      };
    } else {
      created = {
        id: makeStudioId('fil'),
        parentId: null,
        name: 'Pattern Fill',
        kind: 'fill',
        visible: true,
        locks: createDefaultLocks(),
        opacity: 38,
        fillOpacity: 100,
        blendMode: 'overlay',
        clippingMask: false,
        transform: createDefaultTransform(cx, cy, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        fill: {
          fillType: 'polka',
          color1: '#FF85B3',
          color2: '#FFD23F',
        },
      };
    }

    this.commitDoc(`Added ${created.name}`, (draft) => {
      draft.layersById[created.id] = created;
      if (created.kind === 'group') draft.childOrderByGroup[created.id] = [];
      const active = this.activeLayerId ? draft.layersById[this.activeLayerId] : null;
      if (active && active.kind === 'group' && created.kind !== 'group') {
        created.parentId = active.id;
        draft.childOrderByGroup[active.id] = [...(draft.childOrderByGroup[active.id] ?? []), created.id];
      } else if (active && active.parentId && draft.layersById[active.parentId]) {
        created.parentId = active.parentId;
        const sibs = [...(draft.childOrderByGroup[active.parentId] ?? [])];
        const idx = sibs.indexOf(active.id);
        if (idx >= 0) sibs.splice(idx + 1, 0, created.id);
        else sibs.push(created.id);
        draft.childOrderByGroup[active.parentId] = sibs;
      } else {
        draft.rootOrder.push(created.id);
      }
    });
    this.activeLayerId = created.id;
    if (created.kind === 'text' && created.text) {
      this.recordMacroStepIfActive('add-text-watermark', `Add Text "${created.text.text}"`, {
        name: created.name,
        text: created.text.text,
        fontSize: created.text.fontSize,
        fillColor: created.text.fillColor,
        strokeColor: created.text.strokeColor,
        strokeWidth: created.text.strokeWidth,
        position: 'center',
        opacity: created.opacity,
      });
    } else if (created.kind === 'vector' && created.vector) {
      this.recordMacroStepIfActive('add-shape-badge', `Add ${created.name}`, {
        name: created.name,
        shapeType: created.vector.shapeType,
        fillColor: created.vector.fillColor,
        strokeColor: created.vector.strokeColor,
        sizeRatio: 0.24,
        position: 'center',
      });
    } else if (created.kind === 'adjustment' && created.adjustment) {
      this.recordMacroStepIfActive('add-adjustment', `Add ${created.name}`, {
        name: created.name,
        adjustment: created.adjustment,
        opacity: created.opacity,
      });
    }
    this.statusMessage = `Added "${created.name}" to your layer stack!`;
    this.emitUiChange();
  }

  public updateLayer(
    layerId: string,
    patch: Partial<StudioLayerNode>,
    recordHistory = false,
    label = 'Edited Layer'
  ): void {
    const existing = this.doc.layersById[layerId];
    if (!existing) return;
    const isMetaOnly =
      patch.locks !== undefined ||
      patch.visible !== undefined ||
      patch.collapsed !== undefined ||
      patch.colorTag !== undefined ||
      patch.name !== undefined;
    if (existing.locks.all && !isMetaOnly) return;
    if (patch.transform !== undefined && isPositionLocked(existing) && !isMetaOnly) return;
    if (
      (patch.mask !== undefined || patch.styles !== undefined || patch.fill !== undefined || patch.vector !== undefined || patch.text !== undefined) &&
      isPixelsLocked(existing) &&
      !isMetaOnly
    ) {
      return;
    }

    if (recordHistory) {
      this.commitDoc(label, (draft) => {
        draft.layersById[layerId] = { ...draft.layersById[layerId], ...patch };
      });
      this.compositor.invalidateLayer(layerId);
    } else {
      this.doc = {
        ...this.doc,
        layersById: {
          ...this.doc.layersById,
          [layerId]: { ...existing, ...patch },
        },
      };
      this.compositor.invalidateLayer(layerId);
      this.requestRender(true);
      this.emitUiChange();
    }
  }

  public updateActiveLayer(
    patch: Partial<StudioLayerNode>,
    recordHistory = false,
    label = 'Edited Layer'
  ): void {
    const active = this.getActiveLayer();
    if (!active) return;
    this.updateLayer(active.id, patch, recordHistory, label);
  }

  public toggleLayerVisibility(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer) return;
    this.commitDoc(layer.visible ? `Hid ${layer.name}` : `Showed ${layer.name}`, (draft) => {
      draft.layersById[layerId].visible = !draft.layersById[layerId].visible;
    });
  }

  public toggleLayerLock(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer) return;
    const nextLocked = !isLayerLocked(layer);
    this.commitDoc(nextLocked ? `Locked ${layer.name}` : `Unlocked ${layer.name}`, (draft) => {
      draft.layersById[layerId].locks = {
        transparent: nextLocked,
        pixels: nextLocked,
        position: nextLocked,
        all: nextLocked,
      };
    });
  }

  public toggleLayerLockFlag(layerId: string, flag: keyof LayerLockFlags): void {
    const layer = this.doc.layersById[layerId];
    if (!layer) return;
    const nextVal = !layer.locks[flag];
    const flagLabel: Record<keyof LayerLockFlags, string> = {
      transparent: 'Transparent Pixels Lock',
      pixels: 'Image Pixels Lock',
      position: 'Position Lock',
      all: 'Lock All',
    };
    this.commitDoc(
      `${nextVal ? 'Enabled' : 'Disabled'} ${flagLabel[flag]} on ${layer.name}`,
      (draft) => {
        const l = draft.layersById[layerId];
        if (flag === 'all') {
          l.locks = {
            transparent: nextVal,
            pixels: nextVal,
            position: nextVal,
            all: nextVal,
          };
        } else {
          l.locks = {
            ...l.locks,
            [flag]: nextVal,
            all: nextVal ? l.locks.all : false,
          };
        }
      }
    );
  }

  public setLayerColorTag(layerId: string, colorTag: LayerColorTag): void {
    const layer = this.doc.layersById[layerId];
    if (!layer) return;
    this.commitDoc(`Tagged ${layer.name}`, (draft) => {
      draft.layersById[layerId].colorTag = colorTag;
    });
  }

  public renameLayer(layerId: string, nextName: string): void {
    const layer = this.doc.layersById[layerId];
    const trimmed = nextName.trim();
    if (!layer || !trimmed || trimmed === layer.name) return;
    this.commitDoc(`Renamed layer to "${trimmed}"`, (draft) => {
      draft.layersById[layerId].name = trimmed;
    });
  }

  public toggleGroupCollapsed(groupId: string): void {
    const group = this.doc.layersById[groupId];
    if (!group || group.kind !== 'group') return;
    this.doc = {
      ...this.doc,
      layersById: {
        ...this.doc.layersById,
        [groupId]: { ...group, collapsed: !group.collapsed },
      },
    };
    this.emitUiChange();
  }

  private isDescendantOf(candidateId: string, ancestorId: string): boolean {
    let cur = this.doc.layersById[candidateId];
    while (cur && cur.parentId) {
      if (cur.parentId === ancestorId) return true;
      cur = this.doc.layersById[cur.parentId];
    }
    return false;
  }

  public moveLayerTo(layerId: string, targetParentId: string | null, targetIndex?: number): void {
    const node = this.doc.layersById[layerId];
    if (!node) return;
    if (targetParentId === layerId) return;
    if (targetParentId && this.isDescendantOf(targetParentId, layerId)) return;
    if (targetParentId && this.doc.layersById[targetParentId]?.kind !== 'group') return;

    this.commitDoc(`Moved ${node.name}`, (draft) => {
      const moving = draft.layersById[layerId];
      const oldParent = moving.parentId;
      if (oldParent && draft.childOrderByGroup[oldParent]) {
        draft.childOrderByGroup[oldParent] = draft.childOrderByGroup[oldParent].filter((id) => id !== layerId);
      } else {
        draft.rootOrder = draft.rootOrder.filter((id) => id !== layerId);
      }

      moving.parentId = targetParentId;
      const list = targetParentId
        ? [...(draft.childOrderByGroup[targetParentId] ?? [])]
        : [...draft.rootOrder];
      const clampedIdx =
        targetIndex === undefined
          ? list.length
          : Math.max(0, Math.min(list.length, targetIndex));
      list.splice(clampedIdx, 0, layerId);

      if (clampedIdx === 0 && moving.clippingMask) {
        moving.clippingMask = false;
      }

      if (targetParentId) {
        draft.childOrderByGroup[targetParentId] = list;
        if (draft.layersById[targetParentId]) {
          draft.layersById[targetParentId].collapsed = false;
        }
      } else {
        draft.rootOrder = list;
      }
    });
    this.statusMessage = targetParentId
      ? `Nested "${node.name}" inside "${this.doc.layersById[targetParentId]?.name ?? 'Folder'}"!`
      : `Moved "${node.name}" in the layer stack.`;
    this.emitUiChange();
  }

  public unnestLayer(layerId: string): void {
    const node = this.doc.layersById[layerId];
    if (!node || !node.parentId) return;
    const parent = this.doc.layersById[node.parentId];
    if (!parent) return;
    const grandParentId = parent.parentId;
    const grandList = grandParentId
      ? this.doc.childOrderByGroup[grandParentId] ?? []
      : this.doc.rootOrder;
    const pIdx = grandList.indexOf(parent.id);
    this.moveLayerTo(layerId, grandParentId, pIdx >= 0 ? pIdx + 1 : undefined);
  }

  public groupLayer(layerId: string): void {
    const node = this.doc.layersById[layerId];
    if (!node) return;
    const groupId = makeStudioId('grp');
    const groupNode: StudioLayerNode = {
      id: groupId,
      parentId: node.parentId,
      name: `${node.name} Folder`,
      kind: 'group',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'purple',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'pass-through',
      clippingMask: false,
      transform: createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      collapsed: false,
    };

    this.commitDoc(`Grouped ${node.name}`, (draft) => {
      const parentId = draft.layersById[layerId].parentId;
      const list = parentId ? [...(draft.childOrderByGroup[parentId] ?? [])] : [...draft.rootOrder];
      const idx = list.indexOf(layerId);
      if (idx >= 0) list.splice(idx, 1, groupId);
      else list.push(groupId);

      if (parentId) draft.childOrderByGroup[parentId] = list;
      else draft.rootOrder = list;

      draft.layersById[groupId] = groupNode;
      draft.layersById[layerId].parentId = groupId;
      draft.layersById[layerId].clippingMask = false;
      draft.childOrderByGroup[groupId] = [layerId];
    });
    this.activeLayerId = groupId;
    this.statusMessage = `Wrapped "${node.name}" into a new Layer Folder!`;
    this.emitUiChange();
  }

  public ungroupLayer(groupId: string): void {
    const group = this.doc.layersById[groupId];
    if (!group || group.kind !== 'group') return;
    const children = this.doc.childOrderByGroup[groupId] ?? [];
    this.commitDoc(`Ungrouped ${group.name}`, (draft) => {
      const parentId = draft.layersById[groupId].parentId;
      const list = parentId ? [...(draft.childOrderByGroup[parentId] ?? [])] : [...draft.rootOrder];
      const idx = list.indexOf(groupId);
      const kids = draft.childOrderByGroup[groupId] ?? [];
      for (const kid of kids) {
        if (draft.layersById[kid]) draft.layersById[kid].parentId = parentId;
      }
      if (idx >= 0) list.splice(idx, 1, ...kids);
      if (parentId) draft.childOrderByGroup[parentId] = list;
      else draft.rootOrder = list;
      delete draft.childOrderByGroup[groupId];
      delete draft.layersById[groupId];
    });
    this.activeLayerId = children[children.length - 1] ?? this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    this.statusMessage = `Ungrouped "${group.name}" — all layers kept safely in order!`;
    this.emitUiChange();
  }

  public toggleClippingMask(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all) return;
    const list = layer.parentId
      ? this.doc.childOrderByGroup[layer.parentId] ?? []
      : this.doc.rootOrder;
    const idx = list.indexOf(layerId);
    if (!layer.clippingMask && idx <= 0) {
      this.statusMessage = 'Put another layer underneath first so this layer has a shape to clip into!';
      this.emitUiChange();
      return;
    }
    const next = !layer.clippingMask;
    this.commitDoc(
      next ? `Clipped ${layer.name} to Layer Below` : `Released Clipping Mask on ${layer.name}`,
      (draft) => {
        draft.layersById[layerId].clippingMask = next;
      }
    );
    this.statusMessage = next
      ? `Clipped "${layer.name}" to the shape of the layer right below it!`
      : `Released clipping mask on "${layer.name}".`;
    this.emitUiChange();
  }

  public reorderRootLayer(layerId: string, direction: 'up' | 'down'): void {
    const layer = this.doc.layersById[layerId];
    if (!layer) return;
    const parentId = layer.parentId;
    const currentOrder = parentId ? this.doc.childOrderByGroup[parentId] ?? [] : this.doc.rootOrder;
    const idx = currentOrder.indexOf(layerId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx + 1 : idx - 1;
    if (swapIdx < 0 || swapIdx >= currentOrder.length) return;
    this.commitDoc(`Moved Layer ${direction === 'up' ? 'Up' : 'Down'}`, (draft) => {
      const order = parentId
        ? [...(draft.childOrderByGroup[parentId] ?? [])]
        : [...draft.rootOrder];
      [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
      if (order[0] && draft.layersById[order[0]]?.clippingMask) {
        draft.layersById[order[0]].clippingMask = false;
      }
      if (parentId) draft.childOrderByGroup[parentId] = order;
      else draft.rootOrder = order;
    });
  }

  private cloneLayerTree(
    srcId: string,
    targetParentId: string | null,
    draft: StudioDocument,
    isRootClone: boolean
  ): string {
    const src = this.doc.layersById[srcId];
    const copy: StudioLayerNode = JSON.parse(JSON.stringify(src));
    copy.id = makeStudioId(src.kind);
    copy.parentId = targetParentId;
    copy.name = isRootClone ? `${src.name} Copy` : src.name;
    if (isRootClone && src.kind !== 'group') {
      copy.transform.x += 18;
      copy.transform.y += 18;
    }
    if (src.tileLayerId) {
      copy.tileLayerId = this.tileStore.cloneLayer(src.tileLayerId, makeStudioId('tiles'));
    }
    if (src.mask?.tileLayerId) {
      copy.mask = {
        ...copy.mask!,
        tileLayerId: this.tileStore.cloneLayer(src.mask.tileLayerId, makeStudioId('mask')),
      };
    }
    draft.layersById[copy.id] = copy;
    if (src.kind === 'group') {
      const kids = this.doc.childOrderByGroup[srcId] ?? [];
      draft.childOrderByGroup[copy.id] = kids.map((kid) =>
        this.cloneLayerTree(kid, copy.id, draft, false)
      );
    }
    return copy.id;
  }

  public duplicateLayer(layerId: string): void {
    const src = this.doc.layersById[layerId];
    if (!src) return;
    let newId = '';
    this.commitDoc(`Duplicated ${src.name}`, (draft) => {
      newId = this.cloneLayerTree(layerId, src.parentId, draft, true);
      const list = src.parentId
        ? [...(draft.childOrderByGroup[src.parentId] ?? [])]
        : [...draft.rootOrder];
      const idx = list.indexOf(layerId);
      if (idx >= 0) list.splice(idx + 1, 0, newId);
      else list.push(newId);
      if (src.parentId) draft.childOrderByGroup[src.parentId] = list;
      else draft.rootOrder = list;
    });
    this.activeLayerId = newId;
    this.emitUiChange();
  }

  private collectSubtreeIds(rootId: string): string[] {
    const out = [rootId];
    const kids = this.doc.childOrderByGroup[rootId] ?? [];
    for (const k of kids) {
      out.push(...this.collectSubtreeIds(k));
    }
    return out;
  }

  public deleteLayer(layerId: string): void {
    const target = this.doc.layersById[layerId];
    if (!target) return;
    const toRemove = new Set(this.collectSubtreeIds(layerId));
    const totalLayers = Object.keys(this.doc.layersById).length;
    if (totalLayers - toRemove.size < 1) return;

    this.commitDoc(`Deleted ${target.name}`, (draft) => {
      const parentId = target.parentId;
      if (parentId && draft.childOrderByGroup[parentId]) {
        draft.childOrderByGroup[parentId] = draft.childOrderByGroup[parentId].filter(
          (id) => id !== layerId
        );
      } else {
        draft.rootOrder = draft.rootOrder.filter((id) => id !== layerId);
      }
      for (const remId of toRemove) {
        delete draft.layersById[remId];
        delete draft.childOrderByGroup[remId];
      }
    });
    for (const remId of toRemove) this.compositor.invalidateLayer(remId);
    if (this.activeLayerId && toRemove.has(this.activeLayerId)) {
      const flat = flattenLayerIdsBottomToTop(this.doc);
      this.activeLayerId = flat[flat.length - 1] ?? this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    }
    this.emitUiChange();
  }

  // --- Live Layer Styles (fx) CRUD, Copy/Paste & Presets ---

  public updateLayerStyles(
    layerId: string,
    styles: LayerStylesConfig,
    recordHistory = false,
    label = 'Edited Layer Effects (fx)'
  ): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    this.updateLayer(layerId, { styles }, recordHistory, label);
  }

  public copyLayerStyle(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer) return;
    this.copiedLayerStyle = JSON.parse(JSON.stringify(layer.styles)) as LayerStylesConfig;
    this.statusMessage = `Copied Layer Effects (fx) from "${layer.name}"! Select any layer and click Paste fx.`;
    this.emitUiChange();
  }

  public pasteLayerStyle(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || !this.copiedLayerStyle || layer.locks.all || isPixelsLocked(layer)) return;
    const cloned = JSON.parse(JSON.stringify(this.copiedLayerStyle)) as LayerStylesConfig;
    this.updateLayer(layerId, { styles: cloned }, true, `Pasted Effects (fx) onto ${layer.name}`);
    this.statusMessage = `Pasted Layer Effects (fx) onto "${layer.name}"!`;
    this.emitUiChange();
  }

  public clearLayerStyles(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    this.updateLayer(layerId, { styles: createDefaultStyles() }, true, `Cleared Effects (fx) on ${layer.name}`);
    this.statusMessage = `Cleared all Layer Effects (fx) from "${layer.name}".`;
    this.emitUiChange();
  }

  public applyLayerStylePreset(layerId: string, presetId: string): void {
    const layer = this.doc.layersById[layerId];
    const preset = LAYER_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!layer || !preset || layer.locks.all || isPixelsLocked(layer)) return;
    const patch: Partial<StudioLayerNode> = {
      styles: JSON.parse(JSON.stringify(preset.styles)) as LayerStylesConfig,
    };
    if (preset.fillOpacity !== undefined) {
      patch.fillOpacity = preset.fillOpacity;
    }
    this.updateLayer(layerId, patch, true, `Applied "${preset.label}" fx to ${layer.name}`);
    this.recordMacroStepIfActive('apply-layer-style', `Apply "${preset.label}" Style (fx)`, {
      presetId: preset.id,
      styles: preset.styles,
    });
    this.statusMessage = `Applied "${preset.label}" effect to "${layer.name}"!`;
    this.emitUiChange();
  }

  // --- Phase 3: 15 Non-Destructive Adjustment Layers & Live Histogram ---

  public addAdjustmentLayer(type: AdjustmentConfig['type']): StudioLayerNode {
    const def = adjustmentRegistry.get(type);
    const adjConfig = def ? def.createDefault() : createDefaultAdjustmentConfig(type);
    const label = def ? def.label : type;
    const created: StudioLayerNode = {
      id: makeStudioId('adj'),
      parentId: null,
      name: label,
      kind: 'adjustment',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'pink',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      adjustment: adjConfig,
    };

    this.commitDoc(`Added ${label} Adjustment`, (draft) => {
      draft.layersById[created.id] = created;
      const active = this.activeLayerId ? draft.layersById[this.activeLayerId] : null;
      if (active && active.kind === 'group') {
        created.parentId = active.id;
        draft.childOrderByGroup[active.id] = [...(draft.childOrderByGroup[active.id] ?? []), created.id];
      } else if (active && active.parentId && draft.layersById[active.parentId]) {
        created.parentId = active.parentId;
        const sibs = [...(draft.childOrderByGroup[active.parentId] ?? [])];
        const idx = sibs.indexOf(active.id);
        if (idx >= 0) sibs.splice(idx + 1, 0, created.id);
        else sibs.push(created.id);
        draft.childOrderByGroup[active.parentId] = sibs;
      } else if (active) {
        const idx = draft.rootOrder.indexOf(active.id);
        if (idx >= 0) draft.rootOrder.splice(idx + 1, 0, created.id);
        else draft.rootOrder.push(created.id);
      } else {
        draft.rootOrder.push(created.id);
      }
    });
    this.activeLayerId = created.id;
    this.recordMacroStepIfActive('add-adjustment', `Add ${label} Adjustment`, {
      name: created.name,
      adjustment: created.adjustment,
      opacity: created.opacity,
    });
    this.statusMessage = `Added "${label}" non-destructive adjustment layer!`;
    this.emitUiChange();
    return created;
  }

  public updateAdjustmentConfig(
    layerId: string,
    adjustment: AdjustmentConfig,
    recordHistory = false,
    label?: string
  ): void {
    const existing = this.doc.layersById[layerId];
    if (!existing || existing.kind !== 'adjustment' || existing.locks.all) return;
    this.updateLayer(layerId, { adjustment }, recordHistory, label ?? `Edited ${existing.name}`);
  }

  public resetAdjustmentLayer(layerId: string): void {
    const existing = this.doc.layersById[layerId];
    if (!existing || existing.kind !== 'adjustment' || !existing.adjustment || existing.locks.all) return;
    const def = createDefaultAdjustmentConfig(existing.adjustment.type);
    this.updateLayer(layerId, { adjustment: def }, true, `Reset ${existing.name}`);
    this.statusMessage = `Reset "${existing.name}" back to defaults.`;
    this.emitUiChange();
  }

  /**
   * Computes a fast live RGB + Luma histogram powered by `colorRaw.ts` (`computeHistogram`).
   * SSR-safe: uses pure-JS composite when DOM canvas is unavailable.
   */
  public computeDocumentHistogram(excludeLayerId?: string): HistogramData {
    const targetDoc: StudioDocument =
      excludeLayerId && this.doc.layersById[excludeLayerId]
        ? {
            ...this.doc,
            layersById: {
              ...this.doc.layersById,
              [excludeLayerId]: { ...this.doc.layersById[excludeLayerId], visible: false },
            },
          }
        : this.doc;

    if (typeof document === 'undefined') {
      const bmp = compositeDocumentToBitmap(targetDoc, this.tileStore, this.assetStore);
      return computeHistogram(bmp);
    }

    const maxSide = 220;
    const scale = Math.min(1, maxSide / Math.max(1, targetDoc.width, targetDoc.height));
    const sw = Math.max(1, Math.round(targetDoc.width * scale));
    const sh = Math.max(1, Math.round(targetDoc.height * scale));
    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    this.compositor.renderViewport({
      targetCanvas: small,
      doc: targetDoc,
      tileStore: this.tileStore,
      assetStore: this.assetStore,
      viewport: { zoom: scale, panX: 0, panY: 0, dpr: 1, interactiveProxy: true },
    });
    return computeHistogram(canvasToBitmap(small));
  }

  /**
   * Captures a tiny downsampled bitmap of the target layer (or composite) so the
   * Smart Filter Gallery can render instant live preview thumbnails.
   */
  public captureFilterPreviewBase(layerId?: string, thumbW = 72, thumbH = 52): RawBitmap | null {
    if (typeof document === 'undefined') return null;
    try {
      const c = document.createElement('canvas');
      c.width = thumbW;
      c.height = thumbH;
      const ctx = c.getContext('2d')!;
      const layer = layerId ? this.doc.layersById[layerId] : null;
      if (layer && layer.kind !== 'adjustment' && layer.kind !== 'group') {
        const cleanDoc: StudioDocument = {
          ...this.doc,
          layersById: {
            ...this.doc.layersById,
            [layer.id]: { ...layer, smartFilters: [] },
          },
        };
        const full = this.compositor.renderSingleLayerFullRes(layer.id, cleanDoc, this.tileStore, this.assetStore);
        ctx.fillStyle = '#FFF9F2';
        ctx.fillRect(0, 0, thumbW, thumbH);
        ctx.drawImage(full, 0, 0, thumbW, thumbH);
      } else {
        const fit = fitDocumentToViewport(this.doc.width, this.doc.height, thumbW, thumbH, 0);
        this.compositor.renderViewport({
          targetCanvas: c,
          doc: this.doc,
          tileStore: this.tileStore,
          assetStore: this.assetStore,
          viewport: { ...fit, dpr: 1, interactiveProxy: true },
        });
      }
      return canvasToBitmap(c);
    } catch {
      return null;
    }
  }

  // --- Phase 3: Live Non-Destructive Smart Filter Stack CRUD ---

  public addSmartFilter(layerId: string, kind: SmartFilterKind): SmartFilterNode | null {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.kind === 'adjustment' || layer.locks.all || isPixelsLocked(layer)) return null;
    const node = createDefaultSmartFilterNode(kind);
    const meta = getSmartFilterMeta(kind);
    const nextFilters = [...(layer.smartFilters ?? []), node];
    this.updateLayer(layerId, { smartFilters: nextFilters }, true, `Added ${meta.shortLabel} Filter to ${layer.name}`);
    this.recordMacroStepIfActive('add-smart-filter', `Add ${meta.label} Filter`, {
      filterKind: kind,
      filterParams: node.params,
      opacity: node.opacity,
    });
    this.statusMessage = `Attached "${meta.label}" Smart Filter to "${layer.name}"!`;
    this.emitUiChange();
    return node;
  }

  public updateSmartFilter(
    layerId: string,
    filterId: string,
    patch: Partial<SmartFilterNode>,
    recordHistory = false,
    label?: string
  ): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    const current = layer.smartFilters ?? [];
    if (!current.some((f) => f.id === filterId)) return;
    const nextFilters = current.map((f) => (f.id === filterId ? { ...f, ...patch } : f));
    this.updateLayer(layerId, { smartFilters: nextFilters }, recordHistory, label ?? `Edited Smart Filter on ${layer.name}`);
  }

  public toggleSmartFilter(layerId: string, filterId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all) return;
    const target = (layer.smartFilters ?? []).find((f) => f.id === filterId);
    if (!target) return;
    const nextEnabled = !target.enabled;
    this.updateSmartFilter(
      layerId,
      filterId,
      { enabled: nextEnabled },
      true,
      `${nextEnabled ? 'Enabled' : 'Disabled'} ${getSmartFilterMeta(target.kind).shortLabel} Filter`
    );
  }

  public reorderSmartFilter(layerId: string, filterId: string, direction: 'up' | 'down'): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    const list = [...(layer.smartFilters ?? [])];
    const idx = list.findIndex((f) => f.id === filterId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
    this.updateLayer(layerId, { smartFilters: list }, true, `Reordered Smart Filters on ${layer.name}`);
  }

  public removeSmartFilter(layerId: string, filterId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    const target = (layer.smartFilters ?? []).find((f) => f.id === filterId);
    if (!target) return;
    const nextFilters = (layer.smartFilters ?? []).filter((f) => f.id !== filterId);
    this.updateLayer(
      layerId,
      { smartFilters: nextFilters },
      true,
      `Removed ${getSmartFilterMeta(target.kind).shortLabel} Filter`
    );
    this.statusMessage = `Removed "${getSmartFilterMeta(target.kind).shortLabel}" Smart Filter from "${layer.name}".`;
    this.emitUiChange();
  }

  public clearSmartFilters(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    this.updateLayer(layerId, { smartFilters: [] }, true, `Cleared Smart Filters on ${layer.name}`);
    this.statusMessage = `Cleared all Smart Filters on "${layer.name}".`;
    this.emitUiChange();
  }

  public flattenLayers(): void {
    const flatCanvas = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
    const single = this.buildImageLayerNode(flatCanvas, 'Combined Image', this.doc.width, this.doc.height);
    single.transform.scaleX = 1;
    single.transform.scaleY = 1;
    this.commitDoc('Merged All Layers', (draft) => {
      draft.layersById = { [single.id]: single };
      draft.rootOrder = [single.id];
      draft.childOrderByGroup = {};
    });
    this.activeLayerId = single.id;
    this.statusMessage = 'Combined all visible layers into one crisp image!';
    this.emitUiChange();
  }

  // --- Non-Destructive Mask Operations (Sparse TileStore) ---

  private ensureMaskTileLayer(layer: StudioLayerNode): string {
    if (layer.mask?.tileLayerId && this.tileStore.hasLayer(layer.mask.tileLayerId)) {
      return layer.mask.tileLayerId;
    }
    const maskTileId = makeStudioId('mask');
    this.tileStore.fillSolidLayer(maskTileId, this.doc.width, this.doc.height, [255, 255, 255, 255]);
    this.doc = {
      ...this.doc,
      layersById: {
        ...this.doc.layersById,
        [layer.id]: {
          ...layer,
          mask: {
            enabled: true,
            linked: true,
            inverted: layer.mask?.inverted ?? false,
            density: layer.mask?.density ?? 100,
            featherPx: layer.mask?.featherPx ?? 0,
            vectorPreset: layer.mask?.vectorPreset ?? 'none',
            tileLayerId: maskTileId,
          },
        },
      },
    };
    return maskTileId;
  }

  public applySelectionToLayerMask(): void {
    const layer = this.getActiveLayer();
    if (!layer || !this.selection || isLayerLocked(layer)) return;
    const maskTileId = makeStudioId('mask');
    const rgba = new Uint8ClampedArray(this.doc.width * this.doc.height * 4);
    const selData = this.selection.data;
    const n = Math.min(selData.length, this.doc.width * this.doc.height);
    for (let i = 0; i < n; i++) {
      const v = selData[i];
      const o = i * 4;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
    this.tileStore.importBitmap(maskTileId, this.doc.width, this.doc.height, rgba, true);
    this.commitDoc(`Masked ${layer.name} from Cutout`, (draft) => {
      const target = draft.layersById[layer.id];
      target.mask = {
        enabled: true,
        linked: true,
        inverted: false,
        density: 100,
        featherPx: 0,
        vectorPreset: target.mask?.vectorPreset ?? 'none',
        tileLayerId: maskTileId,
      };
    });
    this.compositor.invalidateLayer(layer.id);
    this.statusMessage = `Turned your selection into a Hide/Reveal mask on "${layer.name}"!`;
    this.emitUiChange();
  }

  public addLayerMask(layerId: string, mode: 'reveal' | 'hide' = 'reveal'): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    const maskTileId = makeStudioId('mask');
    const v = mode === 'reveal' ? 255 : 0;
    this.tileStore.fillSolidLayer(maskTileId, this.doc.width, this.doc.height, [v, v, v, 255]);
    this.commitDoc(`Added ${mode === 'reveal' ? 'Reveal' : 'Hide'} Mask to ${layer.name}`, (draft) => {
      draft.layersById[layerId].mask = {
        enabled: true,
        linked: true,
        inverted: false,
        density: 100,
        featherPx: 0,
        offsetX: 0,
        offsetY: 0,
        tileLayerId: maskTileId,
        vectorPreset: draft.layersById[layerId].mask?.vectorPreset ?? 'none',
      };
    });
    this.compositor.invalidateLayer(layerId);
    this.statusMessage =
      mode === 'reveal'
        ? `Added Hide/Reveal Mask to "${layer.name}" — paint with Hide Brush to fade parts out!`
        : `Added Hide-All Mask to "${layer.name}" — paint with Bring Back to reveal areas!`;
    this.emitUiChange();
  }

  public removeLayerMask(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || !layer.mask || layer.locks.all || isPixelsLocked(layer)) return;
    this.commitDoc(`Removed Mask from ${layer.name}`, (draft) => {
      draft.layersById[layerId].mask = undefined;
    });
    this.compositor.invalidateLayer(layerId);
    this.statusMessage = `Removed mask from "${layer.name}".`;
    this.emitUiChange();
  }

  public toggleLayerMaskEnabled(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer?.mask || layer.locks.all) return;
    const nextEnabled = !layer.mask.enabled;
    this.commitDoc(
      nextEnabled ? `Enabled Mask on ${layer.name}` : `Disabled Mask on ${layer.name}`,
      (draft) => {
        if (draft.layersById[layerId].mask) {
          draft.layersById[layerId].mask!.enabled = nextEnabled;
        }
      }
    );
    this.compositor.invalidateLayer(layerId);
    this.statusMessage = nextEnabled
      ? `Re-enabled mask on "${layer.name}".`
      : `Temporarily disabled mask on "${layer.name}" (Shift-click mask thumb anytime to toggle!).`;
    this.emitUiChange();
  }

  public toggleLayerMaskLinked(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer?.mask || layer.locks.all) return;
    const nextLinked = !layer.mask.linked;
    this.commitDoc(
      nextLinked ? `Linked Mask to ${layer.name}` : `Unlinked Mask from ${layer.name}`,
      (draft) => {
        if (draft.layersById[layerId].mask) {
          draft.layersById[layerId].mask!.linked = nextLinked;
        }
      }
    );
    this.statusMessage = nextLinked
      ? `Mask linked — moving "${layer.name}" now moves its mask together.`
      : `Mask unlinked — move "${layer.name}" to slide your photo behind the stationary mask window!`;
    this.emitUiChange();
  }

  public setLayerMaskDensity(layerId: string, density: number, recordHistory = false): void {
    const layer = this.doc.layersById[layerId];
    if (!layer?.mask || layer.locks.all || isPixelsLocked(layer)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(density)));
    this.updateLayer(
      layerId,
      { mask: { ...layer.mask, density: clamped } },
      recordHistory,
      `Set Mask Density (${clamped}%)`
    );
  }

  public setLayerMaskFeather(layerId: string, featherPx: number, recordHistory = false): void {
    const layer = this.doc.layersById[layerId];
    if (!layer?.mask || layer.locks.all || isPixelsLocked(layer)) return;
    const clamped = Math.max(0, Math.min(64, Math.round(featherPx)));
    this.updateLayer(
      layerId,
      { mask: { ...layer.mask, featherPx: clamped } },
      recordHistory,
      `Set Live Mask Feather (${clamped}px)`
    );
  }

  public invertLayerMask(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    if (!layer.mask) {
      this.addLayerMask(layerId, 'hide');
      return;
    }
    const nextInv = !layer.mask.inverted;
    this.commitDoc(`Inverted Mask on ${layer.name}`, (draft) => {
      if (draft.layersById[layerId].mask) {
        draft.layersById[layerId].mask!.inverted = nextInv;
        draft.layersById[layerId].mask!.enabled = true;
      }
    });
    this.compositor.invalidateLayer(layerId);
    this.statusMessage = `Flipped the Hide/Reveal mask on "${layer.name}"!`;
    this.emitUiChange();
  }

  public invertActiveMask(): void {
    const layer = this.getActiveLayer();
    if (!layer) return;
    this.invertLayerMask(layer.id);
  }

  public featherActiveMask(radiusPx = 6): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.locks.all || isPixelsLocked(layer)) return;
    if (!layer.mask?.tileLayerId) {
      this.ensureMaskTileLayer(layer);
    }
    const fresh = this.doc.layersById[layer.id];
    if (!fresh?.mask) return;
    this.setLayerMaskFeather(layer.id, radiusPx, true);
    this.statusMessage = `Live Mask Feather set to ${radiusPx}px (100% non-destructive — change or reset anytime!).`;
    this.emitUiChange();
  }

  public setVectorMaskPreset(preset: 'none' | 'circle' | 'rounded' | 'star' | 'pig'): void {
    const layer = this.getActiveLayer();
    if (!layer || isLayerLocked(layer)) return;
    this.commitDoc(`Shape Mask: ${preset}`, (draft) => {
      const target = draft.layersById[layer.id];
      target.mask = {
        enabled: preset !== 'none' || Boolean(target.mask?.tileLayerId),
        linked: target.mask?.linked ?? true,
        inverted: target.mask?.inverted ?? false,
        density: target.mask?.density ?? 100,
        featherPx: target.mask?.featherPx ?? 0,
        tileLayerId: target.mask?.tileLayerId,
        vectorPreset: preset,
      };
    });
    this.compositor.invalidateLayer(layer.id);
  }

  // --- Imperative Pointer Drag / Stroke Sessions (Zero React Churn!) ---

  public beginInteractiveTransform(label: string): void {
    this.dragStartDoc = deepCloneDoc(this.doc);
    this.dragLabel = label;
  }

  public moveActiveLayerImperative(x: number, y: number): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer)) return;
    const dx = x - layer.transform.x;
    const dy = y - layer.transform.y;
    layer.transform.x = x;
    layer.transform.y = y;
    // Linked masks move along with the layer; unlinked masks remain pinned in document space!
    if (layer.mask?.linked) {
      layer.mask.offsetX = (layer.mask.offsetX ?? 0) + dx;
      layer.mask.offsetY = (layer.mask.offsetY ?? 0) + dy;
    }
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
  }

  public moveWarpPinImperative(pinIdx: number, normX: number, normY: number): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer) || !layer.transform.warpPoints) return;
    if (layer.transform.warpMode === 'none') {
      layer.transform.warpMode = 'perspective';
    }
    layer.transform.warpPoints[pinIdx] = { x: normX, y: normY };
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
  }

  public endInteractiveTransform(): void {
    this.activeSmartGuides = [];
    this.activeSpacingIndicators = [];
    if (!this.dragStartDoc) return;
    const prev = this.dragStartDoc;
    this.dragStartDoc = null;
    this.renderNow(false);
    this.history.push(this.dragLabel || 'Transformed Layer', prev, deepCloneDoc(this.doc), [], this.captureThumbnail());
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  // --- Phase 7: Free Transform, 60fps Mesh Warp & GPU Liquify ---

  private findTransformableLayer(layerId?: string): StudioLayerNode | null {
    const candidate = layerId ? this.doc.layersById[layerId] : this.getActiveLayer();
    if (candidate && candidate.kind !== 'group' && candidate.kind !== 'adjustment') {
      return candidate;
    }
    const flat = flattenLayerIdsBottomToTop(this.doc);
    for (let i = flat.length - 1; i >= 0; i--) {
      const node = this.doc.layersById[flat[i]];
      if (
        node &&
        node.visible &&
        node.kind !== 'group' &&
        node.kind !== 'adjustment' &&
        !isPositionLocked(node)
      ) {
        return node;
      }
    }
    return null;
  }

  public startFreeTransform(layerId?: string): void {
    const layer = this.findTransformableLayer(layerId);
    if (!layer) {
      this.statusMessage = 'Pick an image, text, shape, or paint layer to Free Transform!';
      this.emitUiChange();
      return;
    }
    if (isPositionLocked(layer)) {
      this.statusMessage = `"${layer.name}" is locked — unlock it first to Free Transform!`;
      this.emitUiChange();
      return;
    }
    if (this.freeTransformActive && this.freeTransformLayerId === layer.id) {
      return;
    }
    if (this.freeTransformActive) {
      this.commitFreeTransform();
    }
    this.cropDraft = null;
    this.activeLayerId = layer.id;
    this.activeTool = 'free-transform';
    this.freeTransformActive = true;
    this.freeTransformLayerId = layer.id;
    this.freeTransformStartDoc = deepCloneDoc(this.doc);
    // Temporarily work in affine/distort space if layer had warpMode none
    this.statusMessage =
      'Free Transform ON! Drag handles • Shift = lock/15° snap • Alt = from pivot • Cmd/Ctrl+corner = Distort • Enter to apply.';
    this.emitUiChange();
  }

  public toggleFreeTransform(): void {
    if (this.freeTransformActive) {
      this.commitFreeTransform();
    } else {
      this.startFreeTransform();
    }
  }

  public updateFreeTransformImperative(nextTransform: LayerTransform, emitFullUi = false): void {
    const id = this.freeTransformLayerId ?? this.getActiveLayer()?.id;
    if (!id) return;
    const layer = this.doc.layersById[id];
    if (!layer || isPositionLocked(layer)) return;
    const dx = nextTransform.x - layer.transform.x;
    const dy = nextTransform.y - layer.transform.y;
    layer.transform = nextTransform;
    if (layer.mask?.linked && (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4)) {
      layer.mask.offsetX = (layer.mask.offsetX ?? 0) + dx;
      layer.mask.offsetY = (layer.mask.offsetY ?? 0) + dy;
    }
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
    if (emitFullUi) {
      this.emitUiChange();
    } else {
      this.emitOverlayOnly();
    }
  }

  public commitFreeTransform(): void {
    if (!this.freeTransformActive) return;
    const prev = this.freeTransformStartDoc;
    const layer = this.freeTransformLayerId ? this.doc.layersById[this.freeTransformLayerId] : null;
    this.freeTransformActive = false;
    this.freeTransformLayerId = null;
    this.freeTransformStartDoc = null;
    if (this.activeTool === 'free-transform') {
      this.activeTool = 'move';
    }
    this.renderNow(false);
    if (prev && JSON.stringify(prev) !== JSON.stringify(this.doc)) {
      this.history.push(
        `Free Transformed ${layer?.name ?? 'Layer'}`,
        prev,
        deepCloneDoc(this.doc),
        [],
        this.captureThumbnail()
      );
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      this.statusMessage = `Applied Free Transform to "${layer?.name ?? 'Layer'}"!`;
    } else {
      this.statusMessage = 'Closed Free Transform.';
    }
    this.emitUiChange();
  }

  public cancelFreeTransform(): void {
    if (!this.freeTransformActive) return;
    const prev = this.freeTransformStartDoc;
    const id = this.freeTransformLayerId;
    this.freeTransformActive = false;
    this.freeTransformLayerId = null;
    this.freeTransformStartDoc = null;
    if (this.activeTool === 'free-transform') {
      this.activeTool = 'move';
    }
    if (prev) {
      this.doc = prev;
      if (id) this.compositor.invalidateLayer(id);
    }
    this.renderNow(false);
    this.statusMessage = 'Cancelled Free Transform — restored original position & size.';
    this.emitUiChange();
  }

  public applyFreeTransformHudEdit(
    patch: Partial<{
      x: number;
      y: number;
      width: number;
      height: number;
      rotation: number;
      skewX: number;
      skewY: number;
    }>
  ): void {
    const id = this.freeTransformLayerId ?? this.getActiveLayer()?.id;
    const layer = id ? this.doc.layersById[id] : null;
    if (!layer || isPositionLocked(layer)) return;
    const sz = getLayerBaseSize(layer, this.doc, this.tileStore, this.assetStore);
    const nextTr = applyNumericHudEdit(layer.transform, sz.width, sz.height, patch);
    if (this.freeTransformActive) {
      this.updateFreeTransformImperative(nextTr, true);
    } else {
      this.updateLayer(layer.id, { transform: nextTr }, true, `Transformed ${layer.name}`);
    }
  }

  public setActiveLayerPivot(pivotX: number, pivotY: number): void {
    const id = this.freeTransformLayerId ?? this.getActiveLayer()?.id;
    const layer = id ? this.doc.layersById[id] : null;
    if (!layer || isPositionLocked(layer)) return;
    const nextTr = setTransformPivot(layer.transform, pivotX, pivotY);
    if (this.freeTransformActive) {
      this.updateFreeTransformImperative(nextTr, true);
    } else {
      this.updateLayer(layer.id, { transform: nextTr }, false);
    }
  }

  public flipActiveLayer(axis: 'h' | 'v'): void {
    const id = this.freeTransformLayerId ?? this.getActiveLayer()?.id;
    const layer = id ? this.doc.layersById[id] : null;
    if (!layer || isPositionLocked(layer)) return;
    const sz = getLayerBaseSize(layer, this.doc, this.tileStore, this.assetStore);
    const nextTr = flipTransformAroundPivot(layer.transform, sz.width, sz.height, axis);
    if (this.freeTransformActive) {
      this.updateFreeTransformImperative(nextTr, true);
    } else {
      this.updateLayer(
        layer.id,
        { transform: nextTr },
        true,
        axis === 'h' ? `Flipped ${layer.name} Horizontally` : `Flipped ${layer.name} Vertically`
      );
    }
  }

  public rotateActiveLayer90(direction: 'cw' | 'ccw'): void {
    const id = this.freeTransformLayerId ?? this.getActiveLayer()?.id;
    const layer = id ? this.doc.layersById[id] : null;
    if (!layer || isPositionLocked(layer)) return;
    const sz = getLayerBaseSize(layer, this.doc, this.tileStore, this.assetStore);
    const nextTr = rotateTransform90(layer.transform, sz.width, sz.height, direction);
    if (this.freeTransformActive) {
      this.updateFreeTransformImperative(nextTr, true);
    } else {
      this.updateLayer(
        layer.id,
        { transform: nextTr },
        true,
        `Rotated ${layer.name} 90° ${direction.toUpperCase()}`
      );
    }
  }

  public resetActiveLayerDistort(): void {
    const id = this.freeTransformLayerId ?? this.getActiveLayer()?.id;
    const layer = id ? this.doc.layersById[id] : null;
    if (!layer || isPositionLocked(layer)) return;
    const nextTr: LayerTransform = { ...layer.transform };
    delete nextTr.distortOffsets;
    if (this.freeTransformActive) {
      this.updateFreeTransformImperative(nextTr, true);
    } else {
      this.updateLayer(layer.id, { transform: nextTr }, true, `Reset Distort on ${layer.name}`);
    }
  }

  public setActiveLayerWarpMode(mode: LayerTransform['warpMode']): void {
    const layer = this.findTransformableLayer();
    if (!layer || isPositionLocked(layer)) return;
    this.activeLayerId = layer.id;
    if (this.freeTransformActive) this.commitFreeTransform();

    let nextTr: LayerTransform = { ...layer.transform, warpMode: mode };
    if (mode === 'perspective') {
      const pts =
        layer.transform.warpMode === 'perspective' && layer.transform.warpPoints?.length === 4
          ? layer.transform.warpPoints
          : createIdentityPerspectivePoints();
      nextTr = { ...nextTr, warpPoints: pts, warpPreset: 'custom', warpBend: 0 };
      delete nextTr.warpTangents;
      this.activeWarpKnotIdx = 0;
    } else if (mode === 'mesh-3x3' || mode === 'mesh-4x4') {
      const preset = layer.transform.warpPreset;
      const bend = layer.transform.warpBend ?? 0;
      const grid =
        preset && preset !== 'custom' && Math.abs(bend) > 0.5
          ? generateWarpPreset(preset, mode, bend)
          : createIdentityMeshGrid(mode);
      nextTr = {
        ...nextTr,
        warpPoints: grid.points,
        warpTangents: grid.tangents,
        warpPreset: preset ?? 'custom',
        warpBend: bend,
      };
      this.activeWarpKnotIdx = mode === 'mesh-3x3' ? 4 : 5;
    }

    this.updateLayer(layer.id, { transform: nextTr }, true, `Switched ${layer.name} to ${mode}`);
    if (mode !== 'none') {
      this.activeTool = 'perspective';
      this.statusMessage =
        mode === 'perspective'
          ? '4-Corner 3D Tilt ready! Drag any corner pin — running smoothly on GPU.'
          : `${mode === 'mesh-3x3' ? '3×3' : '4×4'} Mesh Warp ready! Drag knots, bend tangent handles, or try a 1-click preset!`;
    } else {
      if (this.activeTool === 'perspective') this.activeTool = 'move';
      this.statusMessage = `Cleared warp on "${layer.name}".`;
    }
    this.emitUiChange();
  }

  public applyWarpPreset(preset: Exclude<WarpPresetId, 'custom'>, bend?: number): void {
    const layer = this.findTransformableLayer();
    if (!layer || isPositionLocked(layer)) return;
    this.activeLayerId = layer.id;
    if (this.freeTransformActive) this.commitFreeTransform();

    const mode: 'mesh-3x3' | 'mesh-4x4' =
      layer.transform.warpMode === 'mesh-4x4' ? 'mesh-4x4' : 'mesh-3x3';
    const effBend = bend !== undefined ? bend : layer.transform.warpBend && Math.abs(layer.transform.warpBend) >= 5 ? layer.transform.warpBend : 45;
    const { points, tangents } = generateWarpPreset(preset, mode, effBend);
    const nextTr: LayerTransform = {
      ...layer.transform,
      warpMode: mode,
      warpPoints: points,
      warpTangents: tangents,
      warpPreset: preset,
      warpBend: effBend,
    };
    this.activeTool = 'perspective';
    this.updateLayer(layer.id, { transform: nextTr }, true, `Applied "${preset}" Mesh Warp`);
    this.statusMessage = `Applied ${preset[0].toUpperCase() + preset.slice(1)} warp (Bend ${effBend}%) — drag any knot or adjust Bend!`;
    this.emitUiChange();
  }

  public setWarpBend(bend: number, recordHistory = false): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer)) return;
    const clamped = Math.max(-100, Math.min(100, Math.round(bend)));
    const mode: 'mesh-3x3' | 'mesh-4x4' =
      layer.transform.warpMode === 'mesh-4x4' ? 'mesh-4x4' : 'mesh-3x3';
    const preset: Exclude<WarpPresetId, 'custom'> =
      layer.transform.warpPreset && layer.transform.warpPreset !== 'custom'
        ? layer.transform.warpPreset
        : 'arc';
    const { points, tangents } = generateWarpPreset(preset, mode, clamped);
    const nextTr: LayerTransform = {
      ...layer.transform,
      warpMode: mode,
      warpPoints: points,
      warpTangents: tangents,
      warpPreset: preset,
      warpBend: clamped,
    };
    this.updateLayer(layer.id, { transform: nextTr }, recordHistory, `Adjusted Warp Bend (${clamped}%)`);
  }

  public moveWarpKnotImperative(knotIdx: number, normX: number, normY: number): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer) || !layer.transform.warpPoints) return;
    const pts = layer.transform.warpPoints;
    if (knotIdx < 0 || knotIdx >= pts.length) return;
    pts[knotIdx] = { x: normX, y: normY };
    layer.transform.warpPreset = 'custom';
    if (layer.transform.warpMode === 'mesh-3x3' || layer.transform.warpMode === 'mesh-4x4') {
      const { rows, cols } = getMeshGridDims(layer.transform.warpMode);
      layer.transform.warpTangents = computeAutoMeshTangents(pts, rows, cols);
    }
    this.activeWarpKnotIdx = knotIdx;
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
    this.emitOverlayOnly();
  }

  public moveWarpTangentImperative(
    knotIdx: number,
    handle: 'inU' | 'outU' | 'inV' | 'outV',
    relX: number,
    relY: number,
    mirrorOpposite = true
  ): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer)) return;
    if (layer.transform.warpMode !== 'mesh-3x3' && layer.transform.warpMode !== 'mesh-4x4') return;
    const { rows, cols } = getMeshGridDims(layer.transform.warpMode);
    const pts = layer.transform.warpPoints ?? createIdentityMeshGrid(layer.transform.warpMode).points;
    if (!layer.transform.warpTangents || layer.transform.warpTangents.length !== rows * cols) {
      layer.transform.warpTangents = computeAutoMeshTangents(pts, rows, cols);
    }
    const t = layer.transform.warpTangents[knotIdx];
    if (!t) return;
    t[handle] = { x: relX, y: relY };
    if (mirrorOpposite) {
      const opp: Record<typeof handle, typeof handle> = {
        inU: 'outU',
        outU: 'inU',
        inV: 'outV',
        outV: 'inV',
      };
      t[opp[handle]] = { x: -relX, y: -relY };
    }
    layer.transform.warpPreset = 'custom';
    this.activeWarpKnotIdx = knotIdx;
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
    this.emitOverlayOnly();
  }

  public setActiveWarpKnot(idx: number): void {
    this.activeWarpKnotIdx = idx;
    this.emitUiChange();
  }

  public setShowWarpTangents(show: boolean): void {
    this.showWarpTangents = show;
    this.emitUiChange();
  }

  public resetActiveLayerWarp(): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer)) return;
    const mode = layer.transform.warpMode;
    let nextTr: LayerTransform;
    if (mode === 'mesh-3x3' || mode === 'mesh-4x4') {
      const grid = createIdentityMeshGrid(mode);
      nextTr = {
        ...layer.transform,
        warpPoints: grid.points,
        warpTangents: grid.tangents,
        warpPreset: 'custom',
        warpBend: 0,
      };
    } else {
      nextTr = {
        ...layer.transform,
        warpPoints: createIdentityPerspectivePoints(),
        warpPreset: 'custom',
        warpBend: 0,
      };
      delete nextTr.warpTangents;
    }
    this.updateLayer(layer.id, { transform: nextTr }, true, `Reset Warp on ${layer.name}`);
    this.statusMessage = `Reset warp mesh on "${layer.name}" back to flat!`;
    this.emitUiChange();
  }

  public setLiquifyModalOpen(open: boolean): void {
    if (open) {
      const layer = this.findTransformableLayer();
      if (!layer) {
        this.statusMessage = 'Select a photo, shape, text, or paint layer first to open Liquify Studio!';
        this.emitUiChange();
        return;
      }
      if (isPixelsLocked(layer)) {
        this.statusMessage = `"${layer.name}" has locked pixels — unlock it first to Liquify!`;
        this.emitUiChange();
        return;
      }
      this.activeLayerId = layer.id;
    }
    this.liquifyModalOpen = open;
    this.emitUiChange();
  }

  /**
   * Returns the full native-resolution source canvas for the active layer to feed
   * into the 60fps GPU Liquify workspace.
   */
  public getLiquifySourceCanvas(layerId?: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const layer = layerId ? this.doc.layersById[layerId] : this.getActiveLayer();
    if (!layer || layer.kind === 'group' || layer.kind === 'adjustment') return null;

    if (layer.kind === 'image' && layer.imageAssetId) {
      const asset = this.assetStore.get(layer.imageAssetId);
      if (asset?.canvas) return asset.canvas;
    }
    return this.compositor.renderSingleLayerFullRes(layer.id, this.doc, this.tileStore, this.assetStore);
  }

  /**
   * Commits a full-resolution Liquified canvas back to the layer as an undoable
   * Studio history step (and full save/load fidelity via AssetStore / TileStore).
   */
  public commitLiquifyCanvas(liquifiedCanvas: HTMLCanvasElement, layerId?: string): void {
    const layer = layerId ? this.doc.layersById[layerId] : this.getActiveLayer();
    if (!layer || isPixelsLocked(layer)) return;

    if (layer.kind === 'image') {
      const newAssetId = makeStudioId('asset');
      this.assetStore.registerCanvas(newAssetId, liquifiedCanvas);
      this.commitDoc(`Liquified ${layer.name}`, (draft) => {
        draft.layersById[layer.id].imageAssetId = newAssetId;
      });
    } else if (layer.kind === 'raster') {
      const newTileId = makeStudioId('tiles');
      const bmp = canvasToBitmap(liquifiedCanvas);
      this.tileStore.importBitmap(newTileId, bmp.width, bmp.height, bmp.data, false);
      this.commitDoc(`Liquified ${layer.name}`, (draft) => {
        draft.layersById[layer.id].tileLayerId = newTileId;
      });
    } else {
      const newAssetId = makeStudioId('asset');
      this.assetStore.registerCanvas(newAssetId, liquifiedCanvas);
      this.commitDoc(`Liquified ${layer.name}`, (draft) => {
        const target = draft.layersById[layer.id];
        target.kind = 'image';
        target.imageAssetId = newAssetId;
        delete target.vector;
        delete target.text;
        delete target.fill;
        target.transform = createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1);
      });
    }

    this.compositor.invalidateLayer(layer.id);
    this.liquifyModalOpen = false;
    this.statusMessage = `Committed full-res Liquify to "${layer.name}" — press Cmd/Ctrl+Z anytime to undo!`;
    this.emitUiChange();
  }

  /**
   * Headless/Node-safe Liquify bitmap commit (identical history & asset fidelity).
   */
  public commitLiquifyBitmap(liquifiedBmp: RawBitmap, layerId?: string): void {
    const layer = layerId ? this.doc.layersById[layerId] : this.getActiveLayer();
    if (!layer || isPixelsLocked(layer)) return;

    if (layer.kind === 'raster') {
      const newTileId = makeStudioId('tiles');
      this.tileStore.importBitmap(newTileId, liquifiedBmp.width, liquifiedBmp.height, liquifiedBmp.data, false);
      this.commitDoc(`Liquified ${layer.name}`, (draft) => {
        draft.layersById[layer.id].tileLayerId = newTileId;
      });
    } else {
      const newAssetId = makeStudioId('asset');
      this.assetStore.registerBitmap(newAssetId, liquifiedBmp);
      this.commitDoc(`Liquified ${layer.name}`, (draft) => {
        const target = draft.layersById[layer.id];
        target.kind = 'image';
        target.imageAssetId = newAssetId;
      });
    }
    this.compositor.invalidateLayer(layer.id);
    this.liquifyModalOpen = false;
    this.emitUiChange();
  }

  public beginMaskStroke(): { layerId: string; maskTileId: string } | null {
    const layer = this.getActiveLayer();
    if (!layer || isPixelsLocked(layer)) return null;
    this.dragStartDoc = deepCloneDoc(this.doc);
    const maskTileId = this.ensureMaskTileLayer(layer);
    this.tileStore.beginStroke(maskTileId);
    return { layerId: layer.id, maskTileId };
  }

  public paintMaskStrokeSegment(
    maskTileId: string,
    layerId: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): void {
    const layer = this.doc.layersById[layerId];
    const ox = layer?.mask?.offsetX ?? 0;
    const oy = layer?.mask?.offsetY ?? 0;
    const v = this.maskBrushVal;
    this.tileStore.paintStrokeSegment(
      maskTileId,
      x0 - ox,
      y0 - oy,
      x1 - ox,
      y1 - oy,
      this.maskBrushSize / 2,
      [v, v, v, 255],
      {
        mode: 'mask-value',
        hardness: this.maskBrushHardness,
        opacity: 1,
        spacing: 0.18,
        docWidth: this.doc.width,
        docHeight: this.doc.height,
        defaultTileFill: [255, 255, 255, 255],
      }
    );
    this.compositor.invalidateLayer(layerId);
    this.requestRender(true);
  }

  public endMaskStroke(): void {
    const diffs = this.tileStore.endStroke();
    const prev = this.dragStartDoc ?? deepCloneDoc(this.doc);
    this.dragStartDoc = null;
    this.renderNow(false);
    if (diffs.length > 0) {
      const action =
        this.maskBrushVal === 0 ? 'Hid Area with Mask Brush' : this.maskBrushVal === 255 ? 'Revealed Area with Mask Brush' : 'Half-Faded Mask';
      this.history.push(action, prev, deepCloneDoc(this.doc), diffs, this.captureThumbnail());
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    }
    this.emitUiChange();
  }

  // --- Phase 5: Pro Pressure & Symmetry Brush, Retouch, Fill, Gradient & Live 3×3 Wrap ---

  private syncBrushAssetsOntoDoc(): void {
    this.doc = {
      ...this.doc,
      customBrushPresets: this.customBrushPresets.length > 0 ? [...this.customBrushPresets] : undefined,
      colorSwatches: [...this.colorSwatches],
    };
  }

  private hydrateBrushAssetsFromDoc(): void {
    this.customTipsById.clear();
    const savedPresets = Array.isArray(this.doc.customBrushPresets) ? this.doc.customBrushPresets : [];
    this.customBrushPresets = savedPresets.map((p) => ({
      ...p,
      settings: { ...p.settings },
      customTip: p.customTip ? { ...p.customTip } : undefined,
    }));
    for (const p of this.customBrushPresets) {
      if (p.customTip) {
        const tip = deserializeCustomBrushTip(p.customTip);
        this.customTipsById.set(tip.id, tip);
      }
    }
    if (Array.isArray(this.doc.colorSwatches) && this.doc.colorSwatches.length > 0) {
      this.colorSwatches = [...this.doc.colorSwatches];
    }
  }

  private getCompositeBitmapSafe(sampleAllLayers = true): RawBitmap {
    if (typeof document === 'undefined') {
      return compositeDocumentToBitmap(this.doc, this.tileStore, this.assetStore);
    }
    return this.getSelectionSourceBitmap(sampleAllLayers);
  }

  public updateBrushSettings(patch: Partial<BrushSettings>): void {
    this.brush = {
      ...this.brush,
      ...patch,
      size:
        patch.size !== undefined
          ? Math.max(1, Math.min(300, Math.round(patch.size)))
          : this.brush.size,
      hardness:
        patch.hardness !== undefined
          ? Math.max(0, Math.min(1, patch.hardness))
          : this.brush.hardness,
      opacity:
        patch.opacity !== undefined
          ? Math.max(0.01, Math.min(1, patch.opacity))
          : this.brush.opacity,
      flow:
        patch.flow !== undefined ? Math.max(0.02, Math.min(1, patch.flow)) : this.brush.flow,
      spacing:
        patch.spacing !== undefined
          ? Math.max(0.05, Math.min(2, patch.spacing))
          : this.brush.spacing,
      smoothing:
        patch.smoothing !== undefined
          ? Math.max(0, Math.min(1, patch.smoothing))
          : this.brush.smoothing,
      scatter:
        patch.scatter !== undefined
          ? Math.max(0, Math.min(2, patch.scatter))
          : this.brush.scatter,
      scatterCount:
        patch.scatterCount !== undefined
          ? Math.max(1, Math.min(6, Math.round(patch.scatterCount)))
          : this.brush.scatterCount,
      sizeJitter:
        patch.sizeJitter !== undefined
          ? Math.max(0, Math.min(1, patch.sizeJitter))
          : this.brush.sizeJitter,
      angleJitter:
        patch.angleJitter !== undefined
          ? Math.max(0, Math.min(1, patch.angleJitter))
          : this.brush.angleJitter,
      hueJitter:
        patch.hueJitter !== undefined
          ? Math.max(0, Math.min(1, patch.hueJitter))
          : this.brush.hueJitter,
    };
    if (patch.color) {
      this.addRecentColorSwatch(patch.color, false);
    }
    this.emitUiChange();
  }

  public applyBrushPreset(presetId: string): void {
    const preset =
      BUILTIN_BRUSH_PRESETS.find((p) => p.id === presetId) ??
      this.customBrushPresets.find((p) => p.id === presetId);
    if (!preset) return;
    this.brush = {
      ...this.brush,
      ...preset.settings,
      presetId: preset.id,
      customTipId: preset.customTip?.id ?? preset.settings.customTipId,
    };
    if (preset.customTip && !this.customTipsById.has(preset.customTip.id)) {
      const tip = deserializeCustomBrushTip(preset.customTip);
      this.customTipsById.set(tip.id, tip);
    }
    this.statusMessage = `Selected "${preset.name}" brush preset!`;
    this.emitUiChange();
  }

  public swapBrushColors(): void {
    this.brush = {
      ...this.brush,
      color: this.brush.secondaryColor,
      secondaryColor: this.brush.color,
    };
    this.emitUiChange();
  }

  public addRecentColorSwatch(hex: string, emit = true): void {
    const clean = hex.trim().toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(clean)) return;
    const filtered = this.colorSwatches.filter((c) => c.toUpperCase() !== clean);
    this.colorSwatches = [clean, ...filtered].slice(0, 14);
    this.syncBrushAssetsOntoDoc();
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    if (emit) this.emitUiChange();
  }

  public createCustomBrushFromSelection(name?: string): SerializedBrushPreset | null {
    if (!this.selection) {
      this.statusMessage = 'Make a cutout selection first to turn it into a Custom Brush Tip!';
      this.emitUiChange();
      return null;
    }
    const bmp = this.getCompositeBitmapSafe(true);
    const created = createCustomBrushTipFromSelection(
      bmp,
      this.selection,
      name || `Custom Tip ${this.customBrushPresets.length + 1}`
    );
    if (!created) {
      this.statusMessage = 'Selection was empty — try selecting a shape or detail first!';
      this.emitUiChange();
      return null;
    }
    this.customTipsById.set(created.tip.id, created.tip);
    this.customBrushPresets = [...this.customBrushPresets, created.preset];
    this.syncBrushAssetsOntoDoc();
    this.applyBrushPreset(created.preset.id);
    this.activeTool = 'brush';
    this.activeInspectorTab = 'brush';
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.statusMessage = `Created Custom Brush "${created.preset.name}" from your selection!`;
    this.emitUiChange();
    return created.preset;
  }

  public deleteCustomBrushPreset(presetId: string): void {
    const target = this.customBrushPresets.find((p) => p.id === presetId);
    if (!target) return;
    if (target.customTip) this.customTipsById.delete(target.customTip.id);
    this.customBrushPresets = this.customBrushPresets.filter((p) => p.id !== presetId);
    if (this.brush.presetId === presetId) {
      this.applyBrushPreset('hard-round');
    }
    this.syncBrushAssetsOntoDoc();
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.statusMessage = `Removed custom brush "${target.name}".`;
    this.emitUiChange();
  }

  public updateSymmetry(patch: Partial<SymmetryConfig>): void {
    this.symmetry = {
      ...this.symmetry,
      ...patch,
      spokes:
        patch.spokes !== undefined
          ? Math.max(3, Math.min(16, Math.round(patch.spokes)))
          : this.symmetry.spokes,
      centerX:
        patch.centerX !== undefined
          ? Math.max(0.05, Math.min(0.95, patch.centerX))
          : this.symmetry.centerX,
      centerY:
        patch.centerY !== undefined
          ? Math.max(0.05, Math.min(0.95, patch.centerY))
          : this.symmetry.centerY,
    };
    this.emitUiChange();
  }

  public getActivePullString(): { ax: number; ay: number; rx: number; ry: number } | null {
    return this.activeBrushSession?.session.getPullString() ?? null;
  }

  public setCloneSource(pt: { x: number; y: number } | null): void {
    this.cloneSource = pt ? { x: Math.round(pt.x), y: Math.round(pt.y) } : null;
    this.cloneStrokeOffset = null;
    this.statusMessage = pt
      ? `Clone Stamp source pinned at (${Math.round(pt.x)}, ${Math.round(pt.y)})! Paint anywhere to clone it.`
      : 'Cleared Clone Stamp source point.';
    this.emitUiChange();
  }

  public setCloneAligned(aligned: boolean): void {
    this.cloneAligned = aligned;
    if (!aligned) this.cloneStrokeOffset = null;
    this.emitUiChange();
  }

  public setCloneSampleAllLayers(sampleAll: boolean): void {
    this.cloneSampleAllLayers = sampleAll;
    this.emitUiChange();
  }

  public getLiveCloneOffset(): { dx: number; dy: number } | null {
    if (this.activeRetouchSession && (this.activeRetouchSession.tool === 'clone-stamp' || this.activeRetouchSession.tool === 'spot-heal')) {
      return {
        dx: this.activeRetouchSession.offsetX,
        dy: this.activeRetouchSession.offsetY,
      };
    }
    return this.cloneStrokeOffset;
  }

  public setHealMode(mode: HealMode): void {
    this.healMode = mode;
    this.emitUiChange();
  }

  public setDodgeBurnConfig(patch: {
    mode?: DodgeBurnMode;
    range?: TonalRange;
    strength?: number;
  }): void {
    if (patch.mode !== undefined) this.dodgeBurnMode = patch.mode;
    if (patch.range !== undefined) this.dodgeBurnRange = patch.range;
    if (patch.strength !== undefined) {
      this.dodgeBurnStrength = Math.max(0.05, Math.min(1, patch.strength));
    }
    this.emitUiChange();
  }

  public setSmudgeBlurConfig(patch: { mode?: SmudgeBlurMode; strength?: number }): void {
    if (patch.mode !== undefined) this.smudgeBlurMode = patch.mode;
    if (patch.strength !== undefined) {
      this.smudgeBlurStrength = Math.max(0.05, Math.min(1, patch.strength));
    }
    this.emitUiChange();
  }

  public setBucketConfig(patch: {
    tolerance?: number;
    contiguous?: boolean;
    sampleAllLayers?: boolean;
  }): void {
    if (patch.tolerance !== undefined) {
      this.bucketTolerance = Math.max(0, Math.min(100, Math.round(patch.tolerance)));
    }
    if (patch.contiguous !== undefined) this.bucketContiguous = patch.contiguous;
    if (patch.sampleAllLayers !== undefined) this.bucketSampleAllLayers = patch.sampleAllLayers;
    this.emitUiChange();
  }

  public updateGradientConfig(patch: Partial<GradientToolConfig>): void {
    this.gradientConfig = {
      ...this.gradientConfig,
      ...patch,
      opacity:
        patch.opacity !== undefined
          ? Math.max(1, Math.min(100, Math.round(patch.opacity)))
          : this.gradientConfig.opacity,
      stops: patch.stops ? patch.stops.map((s) => ({ ...s })) : this.gradientConfig.stops,
    };
    this.emitUiChange();
  }

  public setGradientModalOpen(open: boolean): void {
    this.gradientModalOpen = open;
    this.emitUiChange();
  }

  public setContentAwareMethod(method: 'telea' | 'patch'): void {
    this.contentAwareMethod = method;
    this.emitUiChange();
  }

  /**
   * Ensures there is an unlocked sparse 256×256 TileStore `'raster'` layer ready for
   * painting or retouching.
   * - `'overlay'`: uses active raster layer or inserts a fresh transparent Paint Layer above.
   * - `'promote-image'`: if active layer is an `'image'` layer, converts its full-res pixels
   *   into a sparse TileStore raster layer so Eraser, Spot Heal, Dodge/Burn & Smudge edit it directly!
   */
  public ensureEditableRasterLayer(
    strategy: 'overlay' | 'promote-image',
    preferredName = 'Paint Layer'
  ): StudioLayerNode | null {
    const active = this.getActiveLayer();
    if (active && active.kind === 'raster' && active.tileLayerId) {
      if (isPixelsLocked(active)) {
        this.statusMessage = `"${active.name}" has locked pixels — unlock it or add a new Paint Layer!`;
        this.emitUiChange();
        return null;
      }
      if (!this.tileStore.hasLayer(active.tileLayerId)) {
        this.tileStore.createLayer(active.tileLayerId);
      }
      return active;
    }

    if (strategy === 'promote-image' && active && active.kind === 'image' && !isPixelsLocked(active)) {
      const w = this.doc.width;
      const h = this.doc.height;
      const bmp =
        typeof document !== 'undefined'
          ? canvasToBitmap(
              this.compositor.renderSingleLayerFullRes(active.id, this.doc, this.tileStore, this.assetStore)
            )
          : compositeDocumentToBitmap(
              { ...this.doc, background: 'transparent', rootOrder: [active.id] },
              this.tileStore,
              this.assetStore
            );
      const tileLayerId = makeStudioId('tiles');
      this.tileStore.importBitmap(tileLayerId, w, h, bmp.data, false);
      const promoted: StudioLayerNode = {
        ...active,
        kind: 'raster',
        imageAssetId: undefined,
        tileLayerId,
        transform: createDefaultTransform(w / 2, h / 2, 1),
      };
      this.doc = {
        ...this.doc,
        layersById: {
          ...this.doc.layersById,
          [active.id]: promoted,
        },
      };
      this.compositor.invalidateLayer(active.id);
      return promoted;
    }

    // Create a fresh sparse 256×256 raster paint layer right above the active layer
    const tileLayerId = makeStudioId('tiles');
    this.tileStore.createLayer(tileLayerId);
    const created: StudioLayerNode = {
      id: makeStudioId('rst'),
      parentId: active?.kind === 'group' ? active.id : active?.parentId ?? null,
      name: preferredName,
      kind: 'raster',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'green',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      tileLayerId,
    };

    const nextDoc = deepCloneDoc(this.doc);
    nextDoc.layersById[created.id] = created;
    if (created.parentId && nextDoc.layersById[created.parentId]?.kind === 'group') {
      const sibs = [...(nextDoc.childOrderByGroup[created.parentId] ?? [])];
      const idx = active ? sibs.indexOf(active.id) : -1;
      if (idx >= 0) sibs.splice(idx + 1, 0, created.id);
      else sibs.push(created.id);
      nextDoc.childOrderByGroup[created.parentId] = sibs;
    } else {
      const root = [...nextDoc.rootOrder];
      const idx = active ? root.indexOf(active.id) : -1;
      if (idx >= 0) root.splice(idx + 1, 0, created.id);
      else root.push(created.id);
      nextDoc.rootOrder = root;
    }
    this.doc = nextDoc;
    this.activeLayerId = created.id;
    return created;
  }

  public beginBrushStroke(mode: 'paint' | 'erase'): { layerId: string } | null {
    this.dragStartDoc = deepCloneDoc(this.doc);
    const layer = this.ensureEditableRasterLayer(
      mode === 'erase' ? 'promote-image' : 'overlay',
      'Paint Layer'
    );
    if (!layer || !layer.tileLayerId) {
      this.dragStartDoc = null;
      return null;
    }

    const customTip = this.brush.customTipId
      ? this.customTipsById.get(this.brush.customTipId) ?? null
      : null;

    const session = new BrushStrokeSession({
      tileStore: this.tileStore,
      tileLayerId: layer.tileLayerId,
      docWidth: this.doc.width,
      docHeight: this.doc.height,
      settings: { ...this.brush },
      symmetry: { ...this.symmetry },
      seamlessWrap: this.doc.seamlessWrap.enabled,
      mode,
      selection: this.selection,
      transparentLock: isTransparentLocked(layer),
      customTip,
      offsetX: layer.transform.x - this.doc.width / 2,
      offsetY: layer.transform.y - this.doc.height / 2,
    });

    this.activeBrushSession = { session, layerId: layer.id, mode };
    return { layerId: layer.id };
  }

  public pushBrushSample(sample: StrokeSample): void {
    if (!this.activeBrushSession) return;
    this.activeBrushSession.session.pushSample(sample);
    this.compositor.invalidateLayer(this.activeBrushSession.layerId);
    this.requestRender(true);
  }

  public endBrushStroke(): void {
    const active = this.activeBrushSession;
    if (!active) return;
    this.activeBrushSession = null;
    const diffs = active.session.finish();
    const prev = this.dragStartDoc ?? deepCloneDoc(this.doc);
    this.dragStartDoc = null;
    this.eyedropperCache = null;
    this.magneticEdgeMap = null;
    this.renderNow(false);

    if (diffs.length > 0 || JSON.stringify(prev.rootOrder) !== JSON.stringify(this.doc.rootOrder)) {
      const label =
        active.mode === 'erase'
          ? 'Erased with Brush'
          : this.symmetry.mode !== 'off'
            ? `Painted (${this.symmetry.mode} Symmetry)`
            : this.doc.seamlessWrap.enabled
              ? 'Painted (3×3 Seamless Wrap)'
              : `Painted with ${this.brush.presetId}`;
      this.history.push(label, prev, deepCloneDoc(this.doc), diffs, this.captureThumbnail());
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      if (this.doc.seamlessWrap.enabled) {
        this.scheduleSeamScoreRefresh();
      }
    }
    this.emitUiChange();
  }

  public beginRetouchStroke(
    tool: 'clone-stamp' | 'spot-heal' | 'dodge-burn' | 'smudge-blur',
    startX: number,
    startY: number
  ): boolean {
    if (tool === 'clone-stamp' || (tool === 'spot-heal' && this.healMode === 'manual')) {
      if (!this.cloneSource) {
        this.statusMessage = 'Hold Alt + Click on the canvas first to pick your source spot!';
        this.emitUiChange();
        return false;
      }
    }

    this.dragStartDoc = deepCloneDoc(this.doc);
    const strategy = tool === 'clone-stamp' ? 'overlay' : 'promote-image';
    const layer = this.ensureEditableRasterLayer(
      strategy,
      tool === 'clone-stamp' ? 'Clone Stamp Layer' : 'Retouch Layer'
    );
    if (!layer || !layer.tileLayerId) {
      this.dragStartDoc = null;
      return false;
    }

    let sourceBitmap: RawBitmap | undefined;
    let offsetX = 0;
    let offsetY = 0;

    if (tool === 'clone-stamp' || (tool === 'spot-heal' && this.healMode === 'manual')) {
      sourceBitmap = this.getCompositeBitmapSafe(this.cloneSampleAllLayers);
      if (this.cloneAligned && this.cloneStrokeOffset) {
        offsetX = this.cloneStrokeOffset.dx;
        offsetY = this.cloneStrokeOffset.dy;
      } else if (this.cloneSource) {
        offsetX = this.cloneSource.x - startX;
        offsetY = this.cloneSource.y - startY;
        if (this.cloneAligned) {
          this.cloneStrokeOffset = { dx: offsetX, dy: offsetY };
        }
      }
    }

    this.tileStore.beginStroke(layer.tileLayerId);
    this.activeRetouchSession = {
      tool,
      layerId: layer.id,
      tileLayerId: layer.tileLayerId,
      sourceBitmap,
      offsetX,
      offsetY,
      lastX: startX,
      lastY: startY,
      smudgeState: tool === 'smudge-blur' ? { carry: null, size: 0 } : undefined,
    };

    this.applySingleRetouchDab(startX, startY);
    return true;
  }

  private applySingleRetouchDab(x: number, y: number): void {
    const sess = this.activeRetouchSession;
    if (!sess) return;
    const layer = this.doc.layersById[sess.layerId];
    const radius = Math.max(2, this.brush.size * 0.5);

    if (sess.tool === 'clone-stamp' && sess.sourceBitmap) {
      applyCloneStampDab(this.tileStore, sess.tileLayerId, x, y, {
        docWidth: this.doc.width,
        docHeight: this.doc.height,
        radius,
        hardness: this.brush.hardness,
        opacity: this.brush.opacity * this.brush.flow,
        sourceBitmap: sess.sourceBitmap,
        offsetX: sess.offsetX,
        offsetY: sess.offsetY,
        symmetry: this.symmetry,
        seamlessWrap: this.doc.seamlessWrap.enabled,
        selection: this.selection,
        transparentLock: layer ? isTransparentLocked(layer) : false,
      });
    } else if (sess.tool === 'spot-heal') {
      applyHealDab(this.tileStore, sess.tileLayerId, x, y, {
        docWidth: this.doc.width,
        docHeight: this.doc.height,
        radius,
        mode: this.healMode,
        sourceBitmap: sess.sourceBitmap,
        offsetX: sess.offsetX,
        offsetY: sess.offsetY,
        selection: this.selection,
      });
    } else if (sess.tool === 'dodge-burn') {
      applyDodgeBurnSpongeDab(this.tileStore, sess.tileLayerId, x, y, {
        docWidth: this.doc.width,
        docHeight: this.doc.height,
        radius,
        hardness: Math.min(0.6, this.brush.hardness),
        mode: this.dodgeBurnMode,
        range: this.dodgeBurnRange,
        strength: this.dodgeBurnStrength,
        selection: this.selection,
      });
    } else if (sess.tool === 'smudge-blur') {
      applySmudgeBlurSharpenDab(this.tileStore, sess.tileLayerId, x, y, {
        docWidth: this.doc.width,
        docHeight: this.doc.height,
        radius,
        hardness: Math.min(0.65, this.brush.hardness),
        mode: this.smudgeBlurMode,
        strength: this.smudgeBlurStrength,
        selection: this.selection,
        smudgeState: sess.smudgeState,
      });
    }

    this.compositor.invalidateLayer(sess.layerId);
    this.requestRender(true);
  }

  public pushRetouchSample(x: number, y: number): void {
    const sess = this.activeRetouchSession;
    if (!sess) return;
    const dist = Math.hypot(x - sess.lastX, y - sess.lastY);
    const spacingMult = sess.tool === 'spot-heal' ? 0.45 : 0.25;
    const step = Math.max(2, this.brush.size * spacingMult);
    if (dist < step) return;
    const steps = Math.max(1, Math.min(24, Math.ceil(dist / step)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.applySingleRetouchDab(
        sess.lastX + (x - sess.lastX) * t,
        sess.lastY + (y - sess.lastY) * t
      );
    }
    sess.lastX = x;
    sess.lastY = y;
  }

  public endRetouchStroke(): void {
    const sess = this.activeRetouchSession;
    if (!sess) return;
    this.activeRetouchSession = null;
    const diffs = this.tileStore.endStroke();
    const prev = this.dragStartDoc ?? deepCloneDoc(this.doc);
    this.dragStartDoc = null;
    this.eyedropperCache = null;
    this.magneticEdgeMap = null;
    this.renderNow(false);

    if (diffs.length > 0) {
      const labelMap: Record<typeof sess.tool, string> = {
        'clone-stamp': 'Clone Stamped Area',
        'spot-heal': this.healMode === 'spot' ? 'Spot Healed Blemish' : 'Healed Area',
        'dodge-burn': `Applied ${this.dodgeBurnMode} (${this.dodgeBurnRange})`,
        'smudge-blur': `Applied ${this.smudgeBlurMode} Brush`,
      };
      this.history.push(labelMap[sess.tool], prev, deepCloneDoc(this.doc), diffs, this.captureThumbnail());
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      if (this.doc.seamlessWrap.enabled) {
        this.scheduleSeamScoreRefresh();
      }
    }
    this.emitUiChange();
  }

  public runPaintBucketAt(x: number, y: number): void {
    const prev = deepCloneDoc(this.doc);
    const sampleBmp = this.getCompositeBitmapSafe(this.bucketSampleAllLayers);
    const layer = this.ensureEditableRasterLayer('overlay', 'Paint Fill Layer');
    if (!layer || !layer.tileLayerId) return;

    this.tileStore.beginStroke(layer.tileLayerId);
    const { filledPixels } = applyPaintBucketFill(this.tileStore, layer.tileLayerId, x, y, {
      docWidth: this.doc.width,
      docHeight: this.doc.height,
      fillHex: this.brush.color,
      opacity: this.brush.opacity,
      tolerance: this.bucketTolerance,
      contiguous: this.bucketContiguous,
      sampleBitmap: sampleBmp,
      seamlessWrap: this.doc.seamlessWrap.enabled,
      selection: this.selection,
    });
    const diffs = this.tileStore.endStroke();
    this.compositor.invalidateLayer(layer.id);
    this.eyedropperCache = null;
    this.renderNow(false);

    if (diffs.length > 0) {
      this.history.push('Paint Bucket Fill', prev, deepCloneDoc(this.doc), diffs, this.captureThumbnail());
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      this.statusMessage = `Filled ${filledPixels.toLocaleString()} pixels with ${this.brush.color}!`;
      if (this.doc.seamlessWrap.enabled) this.scheduleSeamScoreRefresh();
    } else {
      this.doc = prev;
      this.statusMessage = 'Nothing matched the Paint Bucket tolerance at that spot.';
    }
    this.emitUiChange();
  }

  public applyGradientStroke(x0: number, y0: number, x1: number, y1: number): void {
    if (Math.hypot(x1 - x0, y1 - y0) < 3) return;
    const prev = deepCloneDoc(this.doc);
    const layer = this.ensureEditableRasterLayer('overlay', 'Gradient Layer');
    if (!layer || !layer.tileLayerId) return;

    this.tileStore.beginStroke(layer.tileLayerId);
    applyGradientFill(this.tileStore, layer.tileLayerId, {
      docWidth: this.doc.width,
      docHeight: this.doc.height,
      x0,
      y0,
      x1,
      y1,
      config: this.gradientConfig,
      seamlessWrap: this.doc.seamlessWrap.enabled,
      selection: this.selection,
    });
    const diffs = this.tileStore.endStroke();
    this.compositor.invalidateLayer(layer.id);
    this.eyedropperCache = null;
    this.renderNow(false);

    if (diffs.length > 0) {
      this.history.push(
        `Applied ${this.gradientConfig.type} Gradient`,
        prev,
        deepCloneDoc(this.doc),
        diffs,
        this.captureThumbnail()
      );
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      this.statusMessage = `Painted ${this.gradientConfig.type} gradient!`;
      if (this.doc.seamlessWrap.enabled) this.scheduleSeamScoreRefresh();
    }
    this.emitUiChange();
  }

  public getEyedropperPreviewAt(x: number, y: number): {
    hex: string;
    r: number;
    g: number;
    b: number;
    patch: Uint8ClampedArray;
    patchSize: number;
  } | null {
    if (!this.eyedropperCache || this.eyedropperCache.version !== this.snapshotVersion) {
      this.eyedropperCache = {
        version: this.snapshotVersion,
        bitmap: this.getCompositeBitmapSafe(true),
      };
    }
    const bmp = this.eyedropperCache.bitmap;
    const sampled = sampleColorAt(bmp, x, y);
    const patchSize = 9;
    const half = 4;
    const patch = new Uint8ClampedArray(patchSize * patchSize * 4);
    const cx = Math.round(x);
    const cy = Math.round(y);
    for (let dy = -half; dy <= half; dy++) {
      const py = Math.max(0, Math.min(bmp.height - 1, cy + dy));
      for (let dx = -half; dx <= half; dx++) {
        const px = Math.max(0, Math.min(bmp.width - 1, cx + dx));
        const si = (py * bmp.width + px) * 4;
        const di = ((dy + half) * patchSize + (dx + half)) * 4;
        patch[di] = bmp.data[si];
        patch[di + 1] = bmp.data[si + 1];
        patch[di + 2] = bmp.data[si + 2];
        patch[di + 3] = bmp.data[si + 3];
      }
    }
    return {
      hex: sampled.hex,
      r: sampled.r,
      g: sampled.g,
      b: sampled.b,
      patch,
      patchSize,
    };
  }

  public pickColorAt(x: number, y: number): SampledColor | null {
    const bmp = this.getCompositeBitmapSafe(true);
    const sampled = sampleColorAt(bmp, x, y);
    this.brush = { ...this.brush, color: sampled.hex };
    this.addRecentColorSwatch(sampled.hex, false);
    this.statusMessage = `Picked color ${sampled.hex} (RGB ${sampled.r}, ${sampled.g}, ${sampled.b})!`;
    this.emitUiChange();
    return sampled;
  }

  public async runContentAwareFill(methodOverride?: 'telea' | 'patch'): Promise<void> {
    if (!this.selection) {
      this.statusMessage = 'Select an object or area first, then click Content-Aware Magic Fill!';
      this.emitUiChange();
      return;
    }
    if (this.retouchBusy) return;
    this.retouchBusy = true;
    const method = methodOverride ?? this.contentAwareMethod;
    this.statusMessage =
      method === 'patch'
        ? 'Running Texture-Aware Magic Fill in background Worker...'
        : 'Running Fast Content-Aware Magic Fill in background Worker...';
    this.emitUiChange();

    try {
      const prev = deepCloneDoc(this.doc);
      const srcBmp = this.getCompositeBitmapSafe(true);
      const { bitmap, durationMs, viaWorker } = await this.workerClient.runContentAwareFill(
        srcBmp,
        this.selection,
        method,
        'content-aware-fill'
      );

      const layer = this.ensureEditableRasterLayer('promote-image', 'Magic Fill Layer');
      if (!layer || !layer.tileLayerId) return;

      this.tileStore.beginStroke(layer.tileLayerId);
      const selData = this.selection.data;
      const w = this.doc.width;
      const h = this.doc.height;
      const cols = Math.ceil(w / 256);
      const rows = Math.ceil(h / 256);
      for (let ty = 0; ty < rows; ty++) {
        for (let tx = 0; tx < cols; tx++) {
          const tox = tx * 256;
          const toy = ty * 256;
          const cw = Math.min(256, w - tox);
          const ch = Math.min(256, h - toy);
          let touched = false;
          for (let ly = 0; ly < ch && !touched; ly++) {
            const row = (toy + ly) * w + tox;
            for (let lx = 0; lx < cw; lx++) {
              if (selData[row + lx] > 0) {
                touched = true;
                break;
              }
            }
          }
          if (!touched) continue;
          const tile = this.tileStore.ensureWritableTile(layer.tileLayerId, tx, ty);
          for (let ly = 0; ly < ch; ly++) {
            const py = toy + ly;
            for (let lx = 0; lx < cw; lx++) {
              const px = tox + lx;
              const sv = selData[py * w + px];
              if (sv === 0) continue;
              const si = (py * w + px) * 4;
              const di = (ly * 256 + lx) * 4;
              const a = sv / 255;
              tile.data[di] = Math.round(tile.data[di] * (1 - a) + bitmap.data[si] * a);
              tile.data[di + 1] = Math.round(tile.data[di + 1] * (1 - a) + bitmap.data[si + 1] * a);
              tile.data[di + 2] = Math.round(tile.data[di + 2] * (1 - a) + bitmap.data[si + 2] * a);
              tile.data[di + 3] = Math.max(tile.data[di + 3], Math.round(bitmap.data[si + 3] * a));
            }
          }
        }
      }
      const diffs = this.tileStore.endStroke();
      this.compositor.invalidateLayer(layer.id);
      this.eyedropperCache = null;
      this.renderNow(false);
      this.history.push(
        'Content-Aware Magic Fill',
        prev,
        deepCloneDoc(this.doc),
        diffs,
        this.captureThumbnail()
      );
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      this.statusMessage = `Content-Aware Magic Fill finished in ${durationMs}ms${viaWorker ? ' (Worker)' : ''}!`;
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = `Magic Fill failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      this.retouchBusy = false;
      this.emitUiChange();
    }
  }

  // --- Phase 5: Live 3×3 Seamless Tile Wrap Painting & Worker Seam Analysis / Auto-Repair ---

  private scheduleSeamScoreRefresh(): void {
    if (this.seamRefreshTimer) clearTimeout(this.seamRefreshTimer);
    this.seamRefreshTimer = setTimeout(() => {
      this.seamRefreshTimer = null;
      void this.refreshSeamScore();
    }, 180);
  }

  public setSeamlessWrapEnabled(enabled: boolean): void {
    const prev = deepCloneDoc(this.doc);
    this.doc = {
      ...this.doc,
      seamlessWrap: {
        ...this.doc.seamlessWrap,
        enabled,
      },
    };
    this.history.push(
      enabled ? 'Enabled 3×3 Seamless Wrap Paint' : 'Disabled Seamless Wrap Paint',
      prev,
      deepCloneDoc(this.doc),
      [],
      this.captureThumbnail()
    );
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);

    if (enabled) {
      // Frame the canvas at ~42% scale so all 8 surrounding 3×3 wrap tiles appear live!
      const fit3x3 = fitDocumentToViewport(
        this.doc.width * 2.35,
        this.doc.height * 2.35,
        this.viewportCssW,
        this.viewportCssH,
        12
      );
      this.camera = {
        zoom: clampZoom(fit3x3.zoom),
        panX: (this.viewportCssW - this.doc.width * fit3x3.zoom) * 0.5,
        panY: (this.viewportCssH - this.doc.height * fit3x3.zoom) * 0.5,
      };
      this.statusMessage =
        'Live 3×3 Seamless Wrap ON! Paint across any edge and watch it wrap seamlessly across all tiles!';
      void this.refreshSeamScore();
    } else {
      this.showSeamHeatmap = false;
      this.fitToViewport();
      this.statusMessage = 'Seamless Tile Wrap Mode turned off.';
    }
    this.requestRender(false);
    this.emitUiChange();
  }

  public setSeamlessWrapPreviewMode(previewMode: 'grid' | 'half-drop' | 'half-brick'): void {
    this.commitDoc(`Switched Wrap Preview (${previewMode})`, (draft) => {
      draft.seamlessWrap = { ...draft.seamlessWrap, previewMode };
    });
    const labels = {
      grid: '3×3 Grid',
      'half-drop': 'Half-Drop Wallpaper',
      'half-brick': 'Brick Offset',
    };
    this.statusMessage = `Switched live seamless preview to ${labels[previewMode]}!`;
    this.emitUiChange();
  }

  public setShowSeamHeatmap(show: boolean): void {
    this.showSeamHeatmap = show;
    if (show && !this.seamHeatmapCanvas) {
      void this.refreshSeamScore();
    }
    this.emitUiChange();
  }

  public setSeamRepairParams(patch: {
    overlapPercent?: number;
    lightingStrength?: number;
  }): void {
    if (patch.overlapPercent !== undefined) {
      this.seamOverlapPercent = Math.max(5, Math.min(30, Math.round(patch.overlapPercent)));
    }
    if (patch.lightingStrength !== undefined) {
      this.seamLightingStrength = Math.max(0, Math.min(1, patch.lightingStrength));
    }
    this.emitUiChange();
  }

  public getSeamHeatmapCanvas(): HTMLCanvasElement | null {
    return this.seamHeatmapCanvas;
  }

  public async refreshSeamScore(): Promise<void> {
    if (this.seamBusy) return;
    this.seamBusy = true;
    this.emitUiChange();
    try {
      const bmp = this.getCompositeBitmapSafe(true);
      const res = await this.workerClient.runAnalyzeSeam(bmp, 'analyze-seam');
      this.seamScore = {
        score: res.score,
        horizontalScore: res.horizontalScore,
        verticalScore: res.verticalScore,
      };
      if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = res.heatmap.width;
        c.height = res.heatmap.height;
        c.getContext('2d')!.putImageData(
          new ImageData(new Uint8ClampedArray(res.heatmap.data), res.heatmap.width, res.heatmap.height),
          0,
          0
        );
        this.seamHeatmapCanvas = c;
      }
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = `Could not analyze seam score: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      this.seamBusy = false;
      this.emitUiChange();
    }
  }

  public async runAutoSeamRepair(): Promise<void> {
    if (this.seamBusy) return;
    this.seamBusy = true;
    this.statusMessage = 'Running 1-Click Auto Seam Repair in background Worker...';
    this.emitUiChange();
    try {
      const prev = deepCloneDoc(this.doc);
      const bmp = this.getCompositeBitmapSafe(true);
      const res = await this.workerClient.runAutoFixSeam(
        bmp,
        {
          overlapPercent: this.seamOverlapPercent,
          lightingStrength: this.seamLightingStrength,
        },
        'auto-fix-seam'
      );

      const tileLayerId = makeStudioId('tiles');
      this.tileStore.createLayer(tileLayerId);
      this.tileStore.beginStroke(tileLayerId);
      const cols = Math.ceil(res.bitmap.width / 256);
      const rows = Math.ceil(res.bitmap.height / 256);
      for (let ty = 0; ty < rows; ty++) {
        for (let tx = 0; tx < cols; tx++) {
          const tox = tx * 256;
          const toy = ty * 256;
          const cw = Math.min(256, res.bitmap.width - tox);
          const ch = Math.min(256, res.bitmap.height - toy);
          const tile = this.tileStore.ensureWritableTile(tileLayerId, tx, ty);
          for (let y = 0; y < ch; y++) {
            const srcOff = ((toy + y) * res.bitmap.width + tox) * 4;
            tile.data.set(res.bitmap.data.subarray(srcOff, srcOff + cw * 4), y * 256 * 4);
          }
        }
      }
      const diffs = this.tileStore.endStroke();

      const repairedLayer: StudioLayerNode = {
        id: makeStudioId('rst'),
        parentId: null,
        name: 'Seamless Auto-Repaired Tile',
        kind: 'raster',
        visible: true,
        locks: createDefaultLocks(),
        colorTag: 'mint',
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        transform: createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1),
        styles: createDefaultStyles(),
        smartFilters: [],
        tileLayerId,
      };

      const nextDoc = deepCloneDoc(this.doc);
      nextDoc.layersById[repairedLayer.id] = repairedLayer;
      nextDoc.rootOrder.push(repairedLayer.id);
      nextDoc.seamlessWrap = { ...nextDoc.seamlessWrap, enabled: true };
      this.doc = nextDoc;
      this.activeLayerId = repairedLayer.id;
      this.seamScore = {
        score: res.score,
        horizontalScore: res.horizontalScore,
        verticalScore: res.verticalScore,
      };
      this.renderNow(false);
      this.history.push(
        `Auto Seam Repair (Score ${res.score}/100)`,
        prev,
        deepCloneDoc(this.doc),
        diffs,
        this.captureThumbnail()
      );
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      this.statusMessage = `Auto Seam Repair done! Seam Continuity Score is now ${res.score}/100 (${res.durationMs}ms)!`;
      void this.refreshSeamScore();
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = `Auto Seam Repair failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      this.seamBusy = false;
      this.emitUiChange();
    }
  }

  public applyToroidalOffset50(): void {
    const prev = deepCloneDoc(this.doc);
    const layer = this.ensureEditableRasterLayer('promote-image', 'Offset Tile Layer');
    if (!layer || !layer.tileLayerId) return;

    const cur = this.tileStore.extractRegion(layer.tileLayerId, 0, 0, this.doc.width, this.doc.height);
    const shifted = toroidalOffset(cur);
    this.tileStore.beginStroke(layer.tileLayerId);
    const cols = Math.ceil(this.doc.width / 256);
    const rows = Math.ceil(this.doc.height / 256);
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const tox = tx * 256;
        const toy = ty * 256;
        const cw = Math.min(256, this.doc.width - tox);
        const ch = Math.min(256, this.doc.height - toy);
        const tile = this.tileStore.ensureWritableTile(layer.tileLayerId, tx, ty);
        for (let y = 0; y < ch; y++) {
          const srcOff = ((toy + y) * this.doc.width + tox) * 4;
          tile.data.set(shifted.data.subarray(srcOff, srcOff + cw * 4), y * 256 * 4);
        }
      }
    }
    const diffs = this.tileStore.endStroke();
    this.compositor.invalidateLayer(layer.id);
    this.renderNow(false);
    this.history.push(
      '50% Toroidal Seam Offset',
      prev,
      deepCloneDoc(this.doc),
      diffs,
      this.captureThumbnail()
    );
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.statusMessage = 'Shifted tile by 50% so outer seams are right in the center — paint over them cleanly!';
    if (this.doc.seamlessWrap.enabled) this.scheduleSeamScoreRefresh();
    this.emitUiChange();
  }

  // --- Selection Operations (Phase 4 Pro Selection Suite + Transferable Worker RPC) ---

  private setSelectionInternal(mask: SelectionMask | null): void {
    if (!mask || !hasActiveSelection(mask)) {
      this.selection = null;
      this.selectionContours = null;
      return;
    }
    this.selection = mask;
    this.selectionContours = extractSelectionContours(mask, 128);
  }

  private resetMagneticState(): void {
    this.magneticAnchors = [];
    this.magneticCommittedPoints = [];
    this.magneticSegmentCounts = [];
    this.magneticLivePreview = [];
  }

  public getMagneticLivePreview(): ReadonlyArray<{ x: number; y: number }> {
    return this.magneticLivePreview;
  }

  public getSelectionSourceBitmap(sampleAllLayers = true): RawBitmap {
    const active = this.getActiveLayer();
    const canvas =
      !sampleAllLayers && active && active.kind !== 'adjustment'
        ? this.compositor.renderSingleLayerFullRes(active.id, this.doc, this.tileStore, this.assetStore)
        : this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
    return canvasToBitmap(canvas);
  }

  public applyNewSelection(
    incoming: SelectionMask,
    combineOverride?: SelectionCombineMode
  ): void {
    const feathered = this.selFeather > 0 ? featherSelectionFast(incoming, this.selFeather) : incoming;
    const mode = combineOverride ?? this.selCombine;
    const combined = combineSelections(this.selection, feathered, mode);
    this.setSelectionInternal(combined);
    this.emitUiChange();
  }

  public selectRect(
    x: number,
    y: number,
    w: number,
    h: number,
    combineOverride?: SelectionCombineMode
  ): void {
    if (Math.abs(w) < 3 || Math.abs(h) < 3) return;
    this.applyNewSelection(
      buildRectSelection(this.doc.width, this.doc.height, x, y, w, h),
      combineOverride
    );
    this.statusMessage = 'Selected rectangle area! Click "Cutout → Mask" or "Refine Hair & Edges".';
    this.emitUiChange();
  }

  public selectEllipse(
    x: number,
    y: number,
    w: number,
    h: number,
    combineOverride?: SelectionCombineMode
  ): void {
    if (Math.abs(w) < 3 || Math.abs(h) < 3) return;
    this.applyNewSelection(
      buildEllipseSelection(this.doc.width, this.doc.height, x, y, w, h),
      combineOverride
    );
    this.statusMessage = 'Selected oval area!';
    this.emitUiChange();
  }

  public selectLasso(
    points: Array<{ x: number; y: number }>,
    combineOverride?: SelectionCombineMode
  ): void {
    if (points.length < 3) return;
    const maskData = rasterizePolygonMask(this.doc.width, this.doc.height, points);
    this.applyNewSelection(
      { width: this.doc.width, height: this.doc.height, data: maskData },
      combineOverride
    );
    this.statusMessage = 'Selected your freehand lasso shape!';
    this.emitUiChange();
  }

  public addPolyPoint(pt: { x: number; y: number }): void {
    this.polyPoints = [...this.polyPoints, pt];
    this.statusMessage = `Added point #${this.polyPoints.length}. Click the first pin, press Enter, or click "Turn Shape Into Cutout" to finish!`;
    this.emitUiChange();
  }

  public undoPolyPoint(): void {
    if (this.polyPoints.length === 0) return;
    this.polyPoints = this.polyPoints.slice(0, -1);
    this.statusMessage =
      this.polyPoints.length > 0
        ? `Removed last point (${this.polyPoints.length} left).`
        : 'Cleared traced shape points.';
    this.emitUiChange();
  }

  public clearPolyPoints(): void {
    this.polyPoints = [];
    this.emitUiChange();
  }

  public closePolyPath(toMask = false, combineOverride?: SelectionCombineMode): void {
    if (this.polyPoints.length < 3) return;
    const mask =
      this.activeTool === 'sel-pen'
        ? buildBezierSelection(this.doc.width, this.doc.height, this.polyPoints)
        : {
            width: this.doc.width,
            height: this.doc.height,
            data: rasterizePolygonMask(this.doc.width, this.doc.height, this.polyPoints),
          };
    this.polyPoints = [];
    if (toMask) {
      this.setSelectionInternal(mask);
      this.applySelectionToLayerMask();
    } else {
      this.applyNewSelection(mask, combineOverride);
      this.statusMessage = 'Your traced shape is now selected!';
      this.emitUiChange();
    }
  }

  // --- Magnetic Lasso (Sobel Edge Map via Worker + Live Bounded Dijkstra Snapping) ---

  public async ensureMagneticEdgeMap(): Promise<MagneticEdgeMap | null> {
    if (
      this.magneticEdgeMap &&
      this.magneticEdgeMap.width === this.doc.width &&
      this.magneticEdgeMap.height === this.doc.height
    ) {
      return this.magneticEdgeMap;
    }
    if (this.magneticEdgeLoading) return this.magneticEdgeMap;
    this.magneticEdgeLoading = true;
    try {
      const bmp = this.getSelectionSourceBitmap(true);
      const res = await this.workerClient.computeMagneticEdges(bmp, 'magnetic-edges');
      this.magneticEdgeMap = res.edgeMap;
      return res.edgeMap;
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = 'Could not analyze edges for Magnet Lasso.';
        this.emitUiChange();
      }
      return null;
    } finally {
      this.magneticEdgeLoading = false;
    }
  }

  public addMagneticAnchor(pt: { x: number; y: number }): void {
    const clamped = {
      x: Math.max(0, Math.min(this.doc.width - 1, Math.round(pt.x))),
      y: Math.max(0, Math.min(this.doc.height - 1, Math.round(pt.y))),
    };

    if (this.magneticAnchors.length === 0) {
      this.magneticAnchors = [clamped];
      this.magneticCommittedPoints = [clamped];
      this.magneticSegmentCounts = [1];
      this.magneticLivePreview = [];
      void this.ensureMagneticEdgeMap();
      this.statusMessage = 'Magnet Lasso started! Move along an edge, click to drop pins, Backspace to undo, or click the start pin to close.';
      this.emitUiChange();
      return;
    }

    // Close loop if clicking near the first anchor with >=3 anchors
    const first = this.magneticAnchors[0];
    if (
      this.magneticAnchors.length >= 3 &&
      Math.hypot(clamped.x - first.x, clamped.y - first.y) <= Math.max(10, 14 / Math.max(0.25, this.camera.zoom))
    ) {
      this.closeMagneticLasso(false);
      return;
    }

    const last = this.magneticAnchors[this.magneticAnchors.length - 1];
    const snapped = this.magneticEdgeMap
      ? snapMagneticPath(this.magneticEdgeMap, last, clamped, {
          searchWidth: this.magneticSearchWidth,
          edgeWeight: this.magneticEdgeWeight,
        })
      : [last, clamped];

    const appended = snapped.slice(1);
    this.magneticAnchors = [...this.magneticAnchors, clamped];
    this.magneticCommittedPoints = [...this.magneticCommittedPoints, ...appended];
    this.magneticSegmentCounts = [...this.magneticSegmentCounts, appended.length];
    this.magneticLivePreview = [];
    this.statusMessage = `Dropped Magnet pin #${this.magneticAnchors.length}. Press Backspace to undo last pin or Enter to finish!`;
    this.emitUiChange();
  }

  public updateMagneticPreview(cursorPt: { x: number; y: number }): void {
    if (this.magneticAnchors.length === 0) return;
    const clamped = {
      x: Math.max(0, Math.min(this.doc.width - 1, Math.round(cursorPt.x))),
      y: Math.max(0, Math.min(this.doc.height - 1, Math.round(cursorPt.y))),
    };
    const last = this.magneticAnchors[this.magneticAnchors.length - 1];
    if (this.magneticEdgeMap) {
      this.magneticLivePreview = snapMagneticPath(this.magneticEdgeMap, last, clamped, {
        searchWidth: this.magneticSearchWidth,
        edgeWeight: this.magneticEdgeWeight,
      });
    } else {
      this.magneticLivePreview = [last, clamped];
    }
    this.emitOverlayOnly();
  }

  public undoMagneticAnchor(): void {
    if (this.magneticAnchors.length === 0) return;
    if (this.magneticAnchors.length === 1) {
      this.resetMagneticState();
      this.statusMessage = 'Cleared Magnet Lasso pins.';
      this.emitUiChange();
      return;
    }
    const poppedCount = this.magneticSegmentCounts[this.magneticSegmentCounts.length - 1] ?? 1;
    this.magneticAnchors = this.magneticAnchors.slice(0, -1);
    this.magneticSegmentCounts = this.magneticSegmentCounts.slice(0, -1);
    this.magneticCommittedPoints = this.magneticCommittedPoints.slice(
      0,
      Math.max(1, this.magneticCommittedPoints.length - poppedCount)
    );
    this.magneticLivePreview = [];
    this.statusMessage = `Undid last Magnet pin (${this.magneticAnchors.length} left).`;
    this.emitUiChange();
  }

  public closeMagneticLasso(toMask = false, combineOverride?: SelectionCombineMode): void {
    if (this.magneticAnchors.length < 3) return;
    const first = this.magneticAnchors[0];
    const last = this.magneticAnchors[this.magneticAnchors.length - 1];
    const closingSeg = this.magneticEdgeMap
      ? snapMagneticPath(this.magneticEdgeMap, last, first, {
          searchWidth: this.magneticSearchWidth,
          edgeWeight: this.magneticEdgeWeight,
        }).slice(1)
      : [first];

    const fullPoints = [...this.magneticCommittedPoints, ...closingSeg];
    const maskData = rasterizePolygonMask(this.doc.width, this.doc.height, fullPoints);
    const mask: SelectionMask = { width: this.doc.width, height: this.doc.height, data: maskData };
    this.resetMagneticState();

    if (toMask) {
      this.setSelectionInternal(mask);
      this.applySelectionToLayerMask();
    } else {
      this.applyNewSelection(mask, combineOverride);
      this.statusMessage = 'Magnet Lasso snapped cleanly around your shape!';
      this.emitUiChange();
    }
  }

  public cancelMagneticLasso(): void {
    if (this.magneticAnchors.length === 0) return;
    this.resetMagneticState();
    this.statusMessage = 'Cancelled Magnet Lasso trace.';
    this.emitUiChange();
  }

  public undoLastSelectionAnchor(): void {
    if (this.magneticAnchors.length > 0) {
      this.undoMagneticAnchor();
    } else if (this.polyPoints.length > 0) {
      this.undoPolyPoint();
    }
  }

  public confirmActiveSelectionPath(): void {
    if (this.freeTransformActive) {
      this.commitFreeTransform();
    } else if (this.activeTool === 'perspective') {
      this.activeTool = 'move';
      this.statusMessage = 'Kept your Warp edits — select Warp & 3D anytime to tweak again!';
      this.emitUiChange();
    } else if (this.selectionTransform?.active) {
      void this.applySelectionTransform();
    } else if (this.magneticAnchors.length >= 3) {
      this.closeMagneticLasso(false);
    } else if (this.polyPoints.length >= 3) {
      this.closePolyPath(false);
    }
  }

  // --- Worker-Backed Magic Wand & Quick Select Brush ---

  public async runMagicWandAt(
    docX: number,
    docY: number,
    combineOverride?: SelectionCombineMode
  ): Promise<void> {
    this.selectionBusy = true;
    this.emitUiChange();
    try {
      const bmp = this.getSelectionSourceBitmap(this.wandSampleAllLayers);
      const { mask, durationMs, viaWorker } = await this.workerClient.runMagicWand(
        bmp,
        docX,
        docY,
        {
          tolerance: this.wandTolerance,
          contiguous: this.wandContiguous,
          antiAlias: this.wandAntiAlias,
        },
        'magic-wand'
      );
      this.applyNewSelection(mask, combineOverride);
      this.statusMessage = `Magic Wand picked matching colors (${durationMs}ms${viaWorker ? ' in Worker' : ''})!`;
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = `Magic Wand couldn't run: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      this.selectionBusy = false;
      this.emitUiChange();
    }
  }

  public async runQuickSelectStroke(
    points: Array<{ x: number; y: number }>,
    modeOverride?: 'add' | 'subtract',
    combineOverride?: SelectionCombineMode
  ): Promise<void> {
    if (points.length === 0) return;
    this.selectionBusy = true;
    this.emitUiChange();
    try {
      const bmp = this.getSelectionSourceBitmap(this.quickSampleAllLayers);
      const brushMode = modeOverride ?? this.quickBrushMode;
      const effectiveCombine = combineOverride ?? this.selCombine;

      // When replacing or intersecting, grow a fresh stroke mask and combine cleanly
      if (effectiveCombine === 'intersect' || (effectiveCombine === 'replace' && !this.selection)) {
        const { mask, durationMs } = await this.workerClient.runQuickSelect(
          bmp,
          null,
          points,
          {
            brushRadius: this.quickBrushSize / 2,
            sensitivity: this.quickBrushSensitivity,
            mode: 'add',
          },
          'quick-select'
        );
        this.applyNewSelection(mask, effectiveCombine);
        this.statusMessage = `Quick Select Brush updated cutout (${durationMs}ms)!`;
      } else {
        const growMode: 'add' | 'subtract' =
          effectiveCombine === 'subtract' ? 'subtract' : brushMode;
        const { mask, durationMs } = await this.workerClient.runQuickSelect(
          bmp,
          this.selection,
          points,
          {
            brushRadius: this.quickBrushSize / 2,
            sensitivity: this.quickBrushSensitivity,
            mode: growMode,
          },
          'quick-select'
        );
        const finalMask = this.selFeather > 0 ? featherSelectionFast(mask, this.selFeather) : mask;
        this.setSelectionInternal(finalMask);
        this.statusMessage =
          growMode === 'subtract'
            ? `Quick Select erased matching edge (${durationMs}ms)!`
            : `Quick Select grew your cutout (${durationMs}ms)!`;
      }
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = `Quick Select failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      this.selectionBusy = false;
      this.emitUiChange();
    }
  }

  // --- Worker-Backed Modify Selection (Expand, Contract, Border, Smooth, Feather, Grow, Similar) ---

  public async modifySelection(
    op: Exclude<ModifySelectionOp, 'transform'>,
    params: { radius?: number; tolerance?: number } = {}
  ): Promise<void> {
    if (!this.selection) {
      this.statusMessage = 'Make a cutout selection first to modify it!';
      this.emitUiChange();
      return;
    }
    this.selectionBusy = true;
    this.emitUiChange();
    try {
      const needsSrc = op === 'grow' || op === 'similar';
      const src = needsSrc ? this.getSelectionSourceBitmap(this.wandSampleAllLayers) : null;
      const { mask, durationMs } = await this.workerClient.runModifySelection(
        this.selection,
        op,
        { src, radius: params.radius, tolerance: params.tolerance },
        'modify-selection'
      );
      this.setSelectionInternal(mask);
      const labels: Record<typeof op, string> = {
        expand: `Expanded cutout by ${params.radius ?? 6}px`,
        contract: `Shrank cutout by ${params.radius ?? 6}px`,
        border: `Created ${params.radius ?? 8}px cutout border ring`,
        smooth: `Smoothed cutout edges (${params.radius ?? 4}px)`,
        feather: `Softened (feathered) cutout by ${params.radius ?? 8}px`,
        grow: 'Grew cutout into touching matching colors',
        similar: 'Selected all similar colors across the canvas',
      };
      this.statusMessage = `${labels[op]} (${durationMs}ms)!`;
    } catch (err) {
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = `Couldn't modify selection: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      this.selectionBusy = false;
      this.emitUiChange();
    }
  }

  // --- Transform Selection (Move / Scale / Rotate just the Selection Outline) ---

  public startSelectionTransform(): void {
    if (!this.selection) {
      this.statusMessage = 'Make a cutout first before transforming it!';
      this.emitUiChange();
      return;
    }
    this.selectionTransformBaseMask = {
      width: this.selection.width,
      height: this.selection.height,
      data: new Uint8Array(this.selection.data),
    };
    this.selectionTransform = {
      active: true,
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      rotationDeg: 0,
    };
    this.statusMessage = 'Transform Cutout active! Adjust Move, Size, or Spin, then click Apply.';
    this.emitUiChange();
  }

  public updateSelectionTransform(patch: Partial<SelectionTransformDraft>): void {
    if (!this.selectionTransform || !this.selectionTransformBaseMask) return;
    const next: SelectionTransformDraft = {
      ...this.selectionTransform,
      ...patch,
      active: true,
    };
    this.selectionTransform = next;
    const transformed = transformSelectionMask(this.selectionTransformBaseMask, next);
    this.setSelectionInternal(transformed);
    this.emitUiChange();
  }

  public async applySelectionTransform(): Promise<void> {
    if (!this.selectionTransform || !this.selectionTransformBaseMask) return;
    const draft = this.selectionTransform;
    const base = this.selectionTransformBaseMask;
    this.selectionTransform = null;
    this.selectionTransformBaseMask = null;
    try {
      const { mask } = await this.workerClient.runModifySelection(base, 'transform', {
        transform: draft,
      });
      this.setSelectionInternal(mask);
      this.statusMessage = 'Applied Transform to your cutout!';
    } catch {
      const transformed = transformSelectionMask(base, draft);
      this.setSelectionInternal(transformed);
    }
    this.emitUiChange();
  }

  public cancelSelectionTransform(): void {
    if (!this.selectionTransform) return;
    if (this.selectionTransformBaseMask) {
      this.setSelectionInternal(this.selectionTransformBaseMask);
    }
    this.selectionTransform = null;
    this.selectionTransformBaseMask = null;
    this.statusMessage = 'Cancelled Cutout Transform.';
    this.emitUiChange();
  }

  // --- Saved Selection Channels ---

  public saveSelectionChannel(customName?: string): SavedSelectionChannel | null {
    if (!this.selection) {
      this.statusMessage = 'Make a cutout selection first to save it as a channel!';
      this.emitUiChange();
      return null;
    }
    const name = (customName ?? '').trim() || `Cutout Channel ${this.savedChannels.length + 1}`;
    const channel: SavedSelectionChannel = {
      id: makeStudioId('ch'),
      name,
      width: this.selection.width,
      height: this.selection.height,
      data: new Uint8Array(this.selection.data),
      createdAt: Date.now(),
    };
    this.savedChannels = [...this.savedChannels, channel];
    this.statusMessage = `Saved "${name}" to your Cutout Channels!`;
    this.emitUiChange();
    return channel;
  }

  public loadSelectionChannel(
    channelId: string,
    combineOverride?: SelectionCombineMode
  ): void {
    const ch = this.savedChannels.find((c) => c.id === channelId);
    if (!ch) return;
    if (ch.width !== this.doc.width || ch.height !== this.doc.height) {
      this.statusMessage = `Saved channel "${ch.name}" has a different canvas size (${ch.width}×${ch.height}).`;
      this.emitUiChange();
      return;
    }
    const loaded: SelectionMask = {
      width: ch.width,
      height: ch.height,
      data: new Uint8Array(ch.data),
    };
    const combined = combineSelections(this.selection, loaded, combineOverride ?? this.selCombine);
    this.setSelectionInternal(combined);
    this.statusMessage = `Loaded saved cutout channel "${ch.name}"!`;
    this.emitUiChange();
  }

  public applyChannelToLayerMask(channelId: string): void {
    const ch = this.savedChannels.find((c) => c.id === channelId);
    if (!ch) return;
    this.setSelectionInternal({ width: ch.width, height: ch.height, data: new Uint8Array(ch.data) });
    this.applySelectionToLayerMask();
  }

  public deleteSelectionChannel(channelId: string): void {
    this.savedChannels = this.savedChannels.filter((c) => c.id !== channelId);
    this.statusMessage = 'Deleted saved cutout channel.';
    this.emitUiChange();
  }

  // --- Refine Edge / Select & Mask Output ---

  public applyRefineEdgeOutput(
    refinedMask: SelectionMask,
    outputMode: 'selection' | 'layer-mask' | 'new-masked-layer',
    decontaminatedRgba?: Uint8ClampedArray
  ): void {
    this.refineEdgeModalOpen = false;

    if (outputMode === 'selection') {
      this.setSelectionInternal(refinedMask);
      this.statusMessage = 'Updated your cutout with refined hair & edges!';
      this.emitUiChange();
      return;
    }

    if (outputMode === 'layer-mask') {
      this.setSelectionInternal(refinedMask);
      this.applySelectionToLayerMask();
      this.statusMessage = 'Applied refined hair & edge mask directly to your active layer!';
      this.emitUiChange();
      return;
    }

    // 'new-masked-layer': preserve original layer untouched and create a new crisp masked layer
    const active = this.getActiveLayer();
    const w = this.doc.width;
    const h = this.doc.height;

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const sctx = srcCanvas.getContext('2d')!;
    if (decontaminatedRgba && decontaminatedRgba.length === w * h * 4) {
      sctx.putImageData(new ImageData(new Uint8ClampedArray(decontaminatedRgba), w, h), 0, 0);
    } else {
      const rendered =
        active && active.kind !== 'adjustment'
          ? this.compositor.renderSingleLayerFullRes(active.id, this.doc, this.tileStore, this.assetStore)
          : this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
      sctx.drawImage(rendered, 0, 0, w, h);
    }

    const maskTileId = makeStudioId('mask');
    const maskRgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = refinedMask.data[i];
      const o = i * 4;
      maskRgba[o] = v;
      maskRgba[o + 1] = v;
      maskRgba[o + 2] = v;
      maskRgba[o + 3] = 255;
    }
    this.tileStore.importBitmap(maskTileId, w, h, maskRgba, true);

    const newLayer = this.buildImageLayerNode(
      srcCanvas,
      `${active?.name ?? 'Photo'} (Refined Cutout)`,
      w,
      h
    );
    newLayer.transform.scaleX = 1;
    newLayer.transform.scaleY = 1;
    newLayer.mask = {
      enabled: true,
      linked: true,
      inverted: false,
      density: 100,
      featherPx: 0,
      vectorPreset: 'none',
      tileLayerId: maskTileId,
    };

    this.commitDoc('Created Refined Cutout Layer', (draft) => {
      draft.layersById[newLayer.id] = newLayer;
      draft.rootOrder.push(newLayer.id);
    });
    this.activeLayerId = newLayer.id;
    this.setSelectionInternal(null);
    this.statusMessage = decontaminatedRgba
      ? 'Created a new halo-free masked layer — your original stays untouched!'
      : 'Created a new refined masked layer — your original stays untouched!';
    this.emitUiChange();
  }

  public selectAll(): void {
    this.setSelectionInternal(createFullSelection(this.doc.width, this.doc.height));
    this.statusMessage = 'Selected the whole canvas.';
    this.emitUiChange();
  }

  public clearSelection(): void {
    this.setSelectionInternal(null);
    this.polyPoints = [];
    this.resetMagneticState();
    this.selectionTransform = null;
    this.selectionTransformBaseMask = null;
    this.statusMessage = 'Cleared cutout selection.';
    this.emitUiChange();
  }

  public invertSelection(): void {
    if (!this.selection) return;
    this.setSelectionInternal(invertSelection(this.selection));
    this.statusMessage = 'Flipped your cutout selection!';
    this.emitUiChange();
  }

  public async runSubjectSelect(): Promise<void> {
    if (this.subjectBusy) return;
    this.subjectBusy = true;
    this.statusMessage = 'Finding your main subject right on your device...';
    this.emitUiChange();
    try {
      const full = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
      const bmp = canvasToBitmap(full);
      const res = await buildAiSubjectSelection(full, bmp, {
        quality: 'studio',
        onProgress: (pct, msg) => {
          this.statusMessage = `Finding Subject (${pct}%): ${msg}`;
          this.emitUiChange();
        },
      });
      this.applyNewSelection(res.selection);
      this.statusMessage = `Found & selected your subject! ${res.note}`;
    } catch (err) {
      this.statusMessage =
        err instanceof Error
          ? `Couldn't run Select Subject: ${err.message}`
          : 'Couldn’t load the on-device AI model right now. Try Magic Wand or retry when online!';
    } finally {
      this.subjectBusy = false;
      this.emitUiChange();
    }
  }

  // --- Undo / Redo / History Scrubber ---

  public undo(): void {
    const restored = this.history.undo(this.tileStore);
    if (!restored) return;
    this.doc = restored;
    this.magneticEdgeMap = null;
    for (const id of Object.keys(this.doc.layersById)) this.compositor.invalidateLayer(id);
    this.requestRender(false);
    this.statusMessage = 'Undid last step.';
    this.emitUiChange();
  }

  public redo(): void {
    const restored = this.history.redo(this.tileStore);
    if (!restored) return;
    this.doc = restored;
    this.magneticEdgeMap = null;
    for (const id of Object.keys(this.doc.layersById)) this.compositor.invalidateLayer(id);
    this.requestRender(false);
    this.statusMessage = 'Redid step.';
    this.emitUiChange();
  }

  public jumpToHistory(index: number): void {
    const restored = this.history.jumpTo(index, this.tileStore);
    if (!restored) return;
    this.doc = restored;
    this.magneticEdgeMap = null;
    for (const id of Object.keys(this.doc.layersById)) this.compositor.invalidateLayer(id);
    this.requestRender(false);
    const entry = this.history.getEntries()[index];
    this.statusMessage = entry ? `Jumped to "${entry.label}"` : 'Jumped in history.';
    this.emitUiChange();
  }

  // --- Crash Recovery ---

  public async restoreFromRecovery(): Promise<void> {
    const rec = await loadRecoverySnapshot();
    if (!rec) {
      this.recoveryMeta = null;
      this.emitUiChange();
      return;
    }
    this.tileStore.clear();
    this.assetStore.clear();

    for (const [tlId, tiles] of Object.entries(rec.tileLayers)) {
      this.tileStore.createLayer(tlId);
      for (const t of tiles) {
        const entry = this.tileStore.getOrCreateTile(tlId, t.tx, t.ty);
        entry.data.set(new Uint8ClampedArray(t.buffer));
        entry.version += 1;
      }
    }

    for (const [assetId, info] of Object.entries(rec.assets)) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = info.width || img.width;
          c.height = info.height || img.height;
          c.getContext('2d')!.drawImage(img, 0, 0);
          this.assetStore.registerCanvas(assetId, c);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = info.dataUrl;
      });
    }

    this.doc = rec.doc;
    this.hydrateBrushAssetsFromDoc();
    this.activeLayerId = this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    this.recoveryMeta = null;
    this.fitToViewport();
    this.renderNow(false);
    this.history.init(this.doc, this.captureThumbnail());
    if (this.doc.seamlessWrap?.enabled) {
      void this.refreshSeamScore();
    }
    this.statusMessage = `Restored "${this.doc.name}" from automatic crash recovery!`;
    this.emitUiChange();
  }

  public async dismissRecovery(): Promise<void> {
    this.recoveryMeta = null;
    await clearRecoverySnapshot();
    this.emitUiChange();
  }

  // --- Phase 9: Compact Local .pig Save/Load, Editable PSD I/O & Pro Export ---

  public setProExportModalOpen(open: boolean, initialFormat?: ProExportFormat): void {
    this.proExportModalOpen = open;
    if (initialFormat) {
      this.proExportInitialFormat = initialFormat;
    }
    this.emitUiChange();
  }

  public renderFullResCompositeCanvas(): HTMLCanvasElement {
    return this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
  }

  public renderLayerBitmapForPsd = (
    layerId: string,
    opts: { ignoreMask: boolean }
  ): RawBitmap => {
    const original = this.doc.layersById[layerId];
    if (!original) {
      return {
        width: this.doc.width,
        height: this.doc.height,
        data: new Uint8ClampedArray(this.doc.width * this.doc.height * 4),
      };
    }

    if (typeof document !== 'undefined') {
      if (opts.ignoreMask && original.mask?.enabled) {
        const tempDoc: StudioDocument = {
          ...this.doc,
          layersById: {
            ...this.doc.layersById,
            [layerId]: {
              ...original,
              mask: { ...original.mask, enabled: false },
            },
          },
        };
        const single = this.compositor.renderSingleLayerFullRes(
          layerId,
          tempDoc,
          this.tileStore,
          this.assetStore
        );
        return canvasToBitmap(single);
      }
      const single = this.compositor.renderSingleLayerFullRes(
        layerId,
        this.doc,
        this.tileStore,
        this.assetStore
      );
      return canvasToBitmap(single);
    }

    // Headless Node fallback
    const clonedLayer: StudioLayerNode = JSON.parse(JSON.stringify(original)) as StudioLayerNode;
    clonedLayer.visible = true;
    clonedLayer.opacity = 100;
    clonedLayer.fillOpacity = 100;
    clonedLayer.blendMode = 'normal';
    clonedLayer.clippingMask = false;
    if (opts.ignoreMask && clonedLayer.mask) {
      clonedLayer.mask = { ...clonedLayer.mask, enabled: false };
    }
    return compositeDocumentToBitmap(
      {
        ...this.doc,
        background: 'transparent',
        rootOrder: [layerId],
        layersById: { [layerId]: clonedLayer },
        childOrderByGroup: {},
      },
      this.tileStore,
      this.assetStore
    );
  };

  public async buildProExport(
    overrides: Omit<
      ProExportBuildRequest,
      | 'doc'
      | 'tileStore'
      | 'assetStore'
      | 'compositeCanvas'
      | 'compositeBitmap'
      | 'renderLayerBitmap'
      | 'customBrushPresets'
      | 'colorSwatches'
    >
  ): Promise<ProExportBuildResult> {
    this.syncBrushAssetsOntoDoc();
    const compositeCanvas =
      typeof document !== 'undefined'
        ? this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore)
        : undefined;
    const compositeBitmap = compositeCanvas
      ? canvasToBitmap(compositeCanvas)
      : compositeDocumentToBitmap(this.doc, this.tileStore, this.assetStore);

    return buildProExportOutput({
      ...overrides,
      doc: this.doc,
      tileStore: this.tileStore,
      assetStore: this.assetStore,
      compositeCanvas,
      compositeBitmap,
      renderLayerBitmap: this.renderLayerBitmapForPsd,
      customBrushPresets: [...this.customBrushPresets],
      colorSwatches: [...this.colorSwatches],
    });
  }

  public async exportFormat(fmt: 'png' | 'jpeg' | 'webp' | 'psd' | 'tiff' | 'pdf'): Promise<void> {
    const comp = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
    const slug = buildExportSlug(this.doc.name);

    if (fmt === 'png' || fmt === 'jpeg' || fmt === 'webp') {
      const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
      const blob = await canvasToBlob(comp, mime, 0.92);
      downloadBlob(blob, `${slug}.${fmt === 'jpeg' ? 'jpg' : fmt}`);
    } else if (fmt === 'tiff') {
      const bytes = encodeTiff(canvasToBitmap(comp));
      downloadBlob(bytesToBlob(bytes, 'image/tiff'), `${slug}.tif`);
    } else if (fmt === 'pdf') {
      const bytes = encodePdfFromDataUrl(comp.toDataURL('image/png'), this.doc.width, this.doc.height, 'PNG');
      downloadBlob(bytesToBlob(bytes, 'application/pdf'), `${slug}.pdf`);
    } else if (fmt === 'psd') {
      const exported = exportStudioDocumentToPsd({
        doc: this.doc,
        tileStore: this.tileStore,
        assetStore: this.assetStore,
        compositeBitmap: canvasToBitmap(comp),
        renderLayerBitmap: this.renderLayerBitmapForPsd,
      });
      downloadBlob(bytesToBlob(exported.bytes, 'image/vnd.adobe.photoshop'), `${slug}-layered.psd`);
      this.statusMessage = `Saved Layered PSD (${exported.summary.layerCount} layers, ${exported.summary.groupCount} folders, ${formatBytes(exported.bytes.byteLength)})!`;
      this.emitUiChange();
      return;
    }
    this.statusMessage = `Saved ${fmt.toUpperCase()} (${this.doc.width}×${this.doc.height}px) right to your device!`;
    this.emitUiChange();
  }

  /**
   * Packs the entire Studio document (all Phase 1–7 layers, groups, sparse tiles,
   * masks, Smart Filter masks, custom fonts, embedded .cube LUTs, guides & snapshots)
   * into a compact lossless binary `.pig` ZIP archive.
   */
  public async packProjectPigBytes(): Promise<Uint8Array> {
    this.syncBrushAssetsOntoDoc();
    let compositeBitmap: RawBitmap | null = null;
    try {
      if (typeof document !== 'undefined') {
        const comp = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
        compositeBitmap = canvasToBitmap(comp);
      } else {
        compositeBitmap = compositeDocumentToBitmap(this.doc, this.tileStore, this.assetStore);
      }
    } catch {
      compositeBitmap = null;
    }

    const packed = await packPigArchive({
      doc: this.doc,
      tileStore: this.tileStore,
      assetStore: this.assetStore,
      customBrushPresets: [...this.customBrushPresets],
      colorSwatches: [...this.colorSwatches],
      compositeBitmap,
    });
    return packed.bytes;
  }

  /**
   * Saves the current Studio project locally as a compact lossless `.pig` archive.
   * Uses the browser File System Access API (`showSaveFilePicker`) when available and
   * remembers the handle for 1-click `Cmd/Ctrl+S` overwrite, with seamless automatic
   * `<a download>` fallback across Firefox, Safari, desktop & mobile!
   */
  public async saveProjectPig(options: { saveAs?: boolean; skipPicker?: boolean } = {}): Promise<void> {
    if (this.ioBusy) return;
    this.ioBusy = true;
    this.emitUiChange();

    try {
      const slug = buildExportSlug(this.doc.name);
      const suggestedName = this.linkedFileName?.endsWith('.pig')
        ? this.linkedFileName
        : `${slug}.pig`;

      // Fast 1-click overwrite if user already saved/opened via File System Access handle
      if (!options.saveAs && !options.skipPicker && this.linkedFileHandle) {
        const isJsonHandle = this.linkedFileHandle.name.toLowerCase().endsWith('.json');
        const blob = isJsonHandle
          ? new Blob([this.serializeProjectJsonString()], { type: 'application/json' })
          : bytesToBlob(await this.packProjectPigBytes(), PIG_ARCHIVE_MIME);
        await writeBlobToLocalHandle(this.linkedFileHandle, blob);
        this.statusMessage = `Saved "${this.linkedFileHandle.name}" (${formatBytes(blob.size)}) right on your device!`;
        return;
      }

      // Prompt native Save File Picker when supported (unless caller explicitly requested direct download)
      if (!options.skipPicker) {
        const picked = await pickLocalPigSaveHandle(suggestedName);
        if (picked === 'cancelled') {
          this.statusMessage = 'Save cancelled — your artwork is untouched.';
          return;
        }
        if (picked) {
          const isJsonHandle = picked.name.toLowerCase().endsWith('.json');
          const blob = isJsonHandle
            ? new Blob([this.serializeProjectJsonString()], { type: 'application/json' })
            : bytesToBlob(await this.packProjectPigBytes(), PIG_ARCHIVE_MIME);
          await writeBlobToLocalHandle(picked, blob);
          this.linkedFileHandle = picked;
          this.linkedFileName = picked.name;
          this.statusMessage = `Saved "${picked.name}" (${formatBytes(blob.size)})! Press Cmd/Ctrl+S anytime to quick-save.`;
          return;
        }
      }

      // Universal download fallback (Firefox, Safari, mobile, or direct Save As download)
      const bytes = await this.packProjectPigBytes();
      const blob = bytesToBlob(bytes, PIG_ARCHIVE_MIME);
      downloadBlob(blob, suggestedName);
      this.linkedFileName = suggestedName;
      this.statusMessage = `Saved compact project "${suggestedName}" (${formatBytes(bytes.byteLength)}) locally!`;
    } catch (err) {
      this.statusMessage = `Could not save project: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.ioBusy = false;
      this.emitUiChange();
    }
  }

  /**
   * Loads a binary `.pig` project archive buffer back into Studio with 100% lossless
   * fidelity across all Phase 1–7 features.
   */
  public async loadProjectPigBuffer(
    buffer: ArrayBuffer | Uint8Array,
    fileName = 'project.pig'
  ): Promise<void> {
    const unpacked = await unpackPigArchive(buffer);

    this.tileStore.clear();
    this.assetStore.clear();
    this.freeTransformActive = false;
    this.freeTransformLayerId = null;
    this.freeTransformStartDoc = null;
    this.selection = null;
    this.selectionContours = null;

    // 1. Register embedded custom fonts first so text renders immediately with exact glyphs
    for (const fontEntry of unpacked.fonts) {
      try {
        await registerCustomFontFromBuffer(fontEntry.buffer, fontEntry.fileName);
      } catch {
        // Keep loading project even if an exotic font fails FontFace registration
      }
    }

    // 2. Register image assets (HTMLCanvasElement in browser, RawBitmap in Node)
    for (const [assetId, bmp] of Object.entries(unpacked.assets)) {
      if (typeof document !== 'undefined') {
        this.assetStore.registerCanvas(assetId, bitmapToCanvas(bmp));
      } else {
        this.assetStore.registerBitmap(assetId, bmp);
      }
    }

    // 3. Restore all sparse 256×256 tile layers (raster paint, layer masks, smart filter masks)
    for (const [tlId, tiles] of Object.entries(unpacked.tileLayers)) {
      this.tileStore.createLayer(tlId);
      for (const t of tiles) {
        const entry = this.tileStore.getOrCreateTile(tlId, t.tx, t.ty);
        entry.data.set(t.data.subarray(0, entry.data.length));
        entry.version += 1;
      }
    }

    // 4. Normalize and apply document state
    const loadedDoc = unpacked.doc;
    for (const layer of Object.values(loadedDoc.layersById ?? {})) {
      if (!Array.isArray(layer.smartFilters)) layer.smartFilters = [];
      if (layer.transform) {
        layer.transform.pivotX = layer.transform.pivotX ?? 0.5;
        layer.transform.pivotY = layer.transform.pivotY ?? 0.5;
        layer.transform.skewX = layer.transform.skewX ?? 0;
        layer.transform.skewY = layer.transform.skewY ?? 0;
        layer.transform.warpMode = layer.transform.warpMode ?? 'none';
      }
    }
    this.doc = {
      ...loadedDoc,
      guides: Array.isArray(loadedDoc.guides) ? loadedDoc.guides : [],
      gridConfig: loadedDoc.gridConfig ?? { ...DEFAULT_GRID_CONFIG },
      rulerUnit: loadedDoc.rulerUnit ?? 'px',
      seamlessWrap: loadedDoc.seamlessWrap ?? { enabled: false, previewMode: 'grid' },
      colorProofing: loadedDoc.colorProofing ?? 'none',
      safeZoneOverlay: loadedDoc.safeZoneOverlay ?? 'none',
      colorReplacements: Array.isArray(loadedDoc.colorReplacements) ? loadedDoc.colorReplacements : [],
      multiCropFocals: loadedDoc.multiCropFocals ? { ...loadedDoc.multiCropFocals } : undefined,
      savedMacros: Array.isArray(loadedDoc.savedMacros) ? loadedDoc.savedMacros : [],
    };
    if (Array.isArray(unpacked.customBrushPresets)) {
      this.doc.customBrushPresets = unpacked.customBrushPresets;
    }
    if (Array.isArray(unpacked.colorSwatches)) {
      this.doc.colorSwatches = unpacked.colorSwatches;
    }
    this.hydrateBrushAssetsFromDoc();
    this.activeLayerId = this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    this.linkedFileName = fileName;
    this.fitToViewport();
    this.renderNow(false);
    this.history.init(this.doc, this.captureThumbnail());
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    if (this.doc.seamlessWrap?.enabled) {
      void this.refreshSeamScore();
    }
    this.statusMessage = `Opened "${fileName}" (${this.doc.width}×${this.doc.height}px, ${Object.keys(this.doc.layersById).length} layers)!`;
    this.emitUiChange();
  }

  /**
   * Imports a multi-layer Adobe `.psd` file buffer into an editable Studio document.
   */
  public async loadPsdBuffer(
    buffer: ArrayBuffer | Uint8Array,
    fileName = 'Imported.psd'
  ): Promise<void> {
    const imported = importPsdToStudioDocument(buffer, fileName);

    this.tileStore.clear();
    this.assetStore.clear();
    this.freeTransformActive = false;
    this.freeTransformLayerId = null;
    this.freeTransformStartDoc = null;
    this.selection = null;
    this.selectionContours = null;
    this.linkedFileHandle = null;
    this.linkedFileName = null;

    for (const [assetId, bmp] of Object.entries(imported.assets)) {
      if (typeof document !== 'undefined') {
        this.assetStore.registerCanvas(assetId, bitmapToCanvas(bmp));
      } else {
        this.assetStore.registerBitmap(assetId, bmp);
      }
    }

    for (const maskEntry of imported.maskTiles) {
      this.tileStore.importBitmap(
        maskEntry.tileLayerId,
        maskEntry.width,
        maskEntry.height,
        maskEntry.rgba,
        true
      );
    }

    this.doc = {
      ...imported.doc,
      gridConfig: imported.doc.gridConfig ?? { ...DEFAULT_GRID_CONFIG },
      rulerUnit: imported.doc.rulerUnit ?? 'px',
    };
    this.activeLayerId = this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    this.fitToViewport();
    this.renderNow(false);
    this.history.init(this.doc, this.captureThumbnail());
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);

    const { layerCount, groupCount, textLayerCount, maskCount } = imported.summary;
    const extras: string[] = [];
    if (groupCount > 0) extras.push(`${groupCount} folders`);
    if (textLayerCount > 0) extras.push(`${textLayerCount} editable text`);
    if (maskCount > 0) extras.push(`${maskCount} masks`);
    this.statusMessage = `Opened PSD "${fileName}" (${this.doc.width}×${this.doc.height}px • ${layerCount} layers${extras.length ? `, ${extras.join(', ')}` : ''})!`;
    this.emitUiChange();
  }

  /**
   * Smart universal file opener — automatically handles `.pig`, `.pigture.json`,
   * `.psd`, `.tiff`, and standard image files (used by Open button, `Cmd/Ctrl+O`,
   * and canvas drag-and-drop!).
   */
  public async openStudioFile(
    file: File,
    handle: LocalFileHandle | null = null
  ): Promise<void> {
    if (this.ioBusy) return;
    this.ioBusy = true;
    this.emitUiChange();

    try {
      const kind = await detectStudioFileKind(file);
      if (kind === 'pig') {
        const buf = await file.arrayBuffer();
        if (isPigArchiveBytes(new Uint8Array(buf))) {
          await this.loadProjectPigBuffer(buf, file.name);
          this.linkedFileHandle = handle;
          this.linkedFileName = file.name;
          return;
        }
        // Fallback in case someone renamed a JSON file to .pig
        const txt = new TextDecoder().decode(buf);
        await this.loadProjectJsonString(txt, file.name);
        this.linkedFileHandle = handle;
        this.linkedFileName = file.name;
        return;
      }

      if (kind === 'json') {
        await this.loadProjectJson(file);
        this.linkedFileHandle = handle;
        this.linkedFileName = file.name;
        return;
      }

      if (kind === 'psd') {
        const buf = await file.arrayBuffer();
        await this.loadPsdBuffer(buf, file.name);
        return;
      }

      if (kind === 'tiff') {
        const buf = await file.arrayBuffer();
        const bmp = decodeTiff(buf);
        const canvas = bitmapToCanvas(bmp);
        this.addImageCanvasLayer(canvas, file.name.replace(/\.(tif|tiff)$/i, '') || 'TIFF Photo');
        return;
      }

      // Standard image file -> add as crisp full-res image layer
      await this.addImageFileLayer(file);
    } catch (err) {
      this.statusMessage = `Couldn't open "${file.name}": ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.ioBusy = false;
      this.emitUiChange();
    }
  }

  /**
   * Opens a local `.pig` project, `.pigture.json`, `.psd`, or image file using the
   * File System Access API when supported, falling back smoothly to a file input dialog.
   */
  public async openLocalProjectPicker(): Promise<void> {
    const picked = await pickLocalStudioOpenFile();
    if (picked === 'cancelled') return;
    if (picked) {
      await this.openStudioFile(picked.file, picked.handle);
      return;
    }

    // Universal fallback for Firefox / Safari / mobile
    if (typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pig,.json,.psd,.psb,image/*';
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void this.openStudioFile(f, null);
    };
    input.click();
  }

  public exportProjectPayload(): SerializedPhase5Project {
    this.syncBrushAssetsOntoDoc();
    const encodeRawBitmap = (bmp: RawBitmap): { width: number; height: number; rgbaBase64: string } => {
      let binary = '';
      const bytes = bmp.data;
      const chunk = 8192;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return { width: bmp.width, height: bmp.height, rgbaBase64: btoa(binary) };
    };

    const assets: Record<string, string> = {};
    const rawAssets: Record<string, { width: number; height: number; rgbaBase64: string }> = {};
    const tileLayers: Record<string, string> = {};

    for (const id of this.assetStore.listIds()) {
      const entry = this.assetStore.get(id);
      if (typeof document !== 'undefined' && entry?.canvas) {
        assets[id] = entry.canvas.toDataURL('image/png');
      } else if (entry?.bitmap) {
        rawAssets[id] = encodeRawBitmap(entry.bitmap);
      }
    }

    if (typeof document !== 'undefined') {
      for (const layer of Object.values(this.doc.layersById)) {
        if (layer.mask?.tileLayerId) {
          const bmp = this.tileStore.extractRegion(
            layer.mask.tileLayerId,
            0,
            0,
            this.doc.width,
            this.doc.height,
            [255, 255, 255, 255]
          );
          const c = document.createElement('canvas');
          c.width = bmp.width;
          c.height = bmp.height;
          c.getContext('2d')!.putImageData(
            new ImageData(new Uint8ClampedArray(bmp.data), bmp.width, bmp.height),
            0,
            0
          );
          tileLayers[layer.mask.tileLayerId] = c.toDataURL('image/png');
        }
        if (layer.tileLayerId) {
          const bmp = this.tileStore.extractRegion(
            layer.tileLayerId,
            0,
            0,
            this.doc.width,
            this.doc.height
          );
          const c = document.createElement('canvas');
          c.width = bmp.width;
          c.height = bmp.height;
          c.getContext('2d')!.putImageData(
            new ImageData(new Uint8ClampedArray(bmp.data), bmp.width, bmp.height),
            0,
            0
          );
          tileLayers[layer.tileLayerId] = c.toDataURL('image/png');
        }
      }
    }

    const sparseTileLayers = serializeReferencedSparseTiles(this.doc, this.tileStore);
    const basePayload: SerializedPhase5Project & {
      rawAssets?: Record<string, { width: number; height: number; rgbaBase64: string }>;
    } = {
      version: 2,
      app: 'PigTure Studio Pro',
      doc: deepCloneDoc(this.doc),
      assets,
      tileLayers,
      sparseTileLayers,
      customBrushPresets: [...this.customBrushPresets],
      colorSwatches: [...this.colorSwatches],
    };
    if (Object.keys(rawAssets).length > 0) {
      basePayload.rawAssets = rawAssets;
    }
    return basePayload;
  }

  public serializeProjectJsonString(): string {
    return JSON.stringify(this.exportProjectPayload());
  }

  public saveProjectJson(): void {
    const jsonText = this.serializeProjectJsonString();
    const blob = new Blob([jsonText], { type: 'application/json' });
    downloadBlob(
      blob,
      `${(this.doc.name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pigture.json`
    );
    this.statusMessage = 'Saved your editable project (.pigture.json)!';
    this.emitUiChange();
  }

  public async importProjectPayload(
    parsed: Record<string, unknown>,
    sourceLabel = 'project.pigture.json'
  ): Promise<void> {
    const decodeRawBitmap = (raw: { width: number; height: number; rgbaBase64: string }): RawBitmap => {
      const bin = atob(raw.rgbaBase64);
      const data = new Uint8ClampedArray(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      return { width: raw.width, height: raw.height, data };
    };
    const loadDataUrl = (url?: string): Promise<HTMLCanvasElement | undefined> =>
      url && typeof document !== 'undefined' && typeof Image !== 'undefined'
        ? new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              const c = document.createElement('canvas');
              c.width = img.width;
              c.height = img.height;
              c.getContext('2d')!.drawImage(img, 0, 0);
              resolve(c);
            };
            img.onerror = () => resolve(undefined);
            img.src = url;
          })
        : Promise.resolve(undefined);

    this.tileStore.clear();
    this.assetStore.clear();
    this.freeTransformActive = false;
    this.freeTransformLayerId = null;
    this.freeTransformStartDoc = null;

    if (parsed.version === 2 && parsed.doc) {
      const assetsObj = (parsed.assets ?? {}) as Record<string, string>;
      for (const [id, url] of Object.entries(assetsObj)) {
        const c = await loadDataUrl(url);
        if (c) this.assetStore.registerCanvas(id, c);
      }
      const rawAssetsObj = (parsed.rawAssets ?? {}) as Record<
        string,
        { width: number; height: number; rgbaBase64: string }
      >;
      for (const [id, raw] of Object.entries(rawAssetsObj)) {
        if (raw && typeof raw.rgbaBase64 === 'string') {
          this.assetStore.registerBitmap(id, decodeRawBitmap(raw));
        }
      }

      const sparse = parsed.sparseTileLayers as
        | SerializedPhase5Project['sparseTileLayers']
        | undefined;
      if (sparse && Object.keys(sparse).length > 0) {
        restoreSparseTiles(sparse, this.tileStore);
      } else {
        const tileLayersObj = (parsed.tileLayers ?? {}) as Record<string, string>;
        for (const [tlId, url] of Object.entries(tileLayersObj)) {
          const c = await loadDataUrl(url);
          if (c) {
            const bmp = canvasToBitmap(c);
            this.tileStore.importBitmap(tlId, bmp.width, bmp.height, bmp.data, true);
          }
        }
      }
      const loadedDoc = parsed.doc as StudioDocument;
      for (const layer of Object.values(loadedDoc.layersById ?? {})) {
        if (!Array.isArray(layer.smartFilters)) {
          layer.smartFilters = [];
        }
        if (layer.transform) {
          layer.transform.pivotX = layer.transform.pivotX ?? 0.5;
          layer.transform.pivotY = layer.transform.pivotY ?? 0.5;
          layer.transform.skewX = layer.transform.skewX ?? 0;
          layer.transform.skewY = layer.transform.skewY ?? 0;
          layer.transform.warpMode = layer.transform.warpMode ?? 'none';
        }
      }
      if (!loadedDoc.seamlessWrap) {
        loadedDoc.seamlessWrap = { enabled: false, previewMode: 'grid' };
      }
      if (Array.isArray(parsed.customBrushPresets)) {
        loadedDoc.customBrushPresets = parsed.customBrushPresets as SerializedBrushPreset[];
      }
      if (Array.isArray(parsed.colorSwatches)) {
        loadedDoc.colorSwatches = parsed.colorSwatches as string[];
      }
      this.doc = {
        ...loadedDoc,
        guides: Array.isArray(loadedDoc.guides) ? loadedDoc.guides : [],
        gridConfig: loadedDoc.gridConfig ?? { ...DEFAULT_GRID_CONFIG },
        rulerUnit: loadedDoc.rulerUnit ?? 'px',
        colorProofing: loadedDoc.colorProofing ?? 'none',
        safeZoneOverlay: loadedDoc.safeZoneOverlay ?? 'none',
        colorReplacements: Array.isArray(loadedDoc.colorReplacements) ? loadedDoc.colorReplacements : [],
        multiCropFocals:
          loadedDoc.multiCropFocals && typeof loadedDoc.multiCropFocals === 'object'
            ? loadedDoc.multiCropFocals
            : {},
        savedMacros: Array.isArray(loadedDoc.savedMacros) ? loadedDoc.savedMacros : [],
      };
      this.hydrateBrushAssetsFromDoc();
    } else if (Array.isArray(parsed.layers)) {
      // Backward compatibility for legacy v1 .pigture.json!
      const w = (parsed.width as number | undefined) ?? 900;
      const h = (parsed.height as number | undefined) ?? 600;
      const nextDoc = createEmptyDocument({
        name: sourceLabel.replace(/\.json$/i, ''),
        width: w,
        height: h,
      });
      for (const raw of parsed.layers as Array<Record<string, any>>) {
        const id = raw.id || makeStudioId('lyr');
        let assetId: string | undefined;
        if (raw.sourceCanvas) {
          const c = await loadDataUrl(raw.sourceCanvas);
          if (c) {
            assetId = makeStudioId('asset');
            this.assetStore.registerCanvas(assetId, c);
          }
        }
        let maskTileId: string | undefined;
        if (raw.maskCanvas) {
          const mc = await loadDataUrl(raw.maskCanvas);
          if (mc) {
            maskTileId = makeStudioId('mask');
            const bmp = canvasToBitmap(mc);
            this.tileStore.importBitmap(maskTileId, bmp.width, bmp.height, bmp.data, true);
          }
        }
        const kind: LayerKind =
          raw.kind === 'shape' ? 'vector' : raw.kind === 'pattern' ? 'fill' : raw.kind || 'image';
        const node: StudioLayerNode = {
          id,
          parentId: null,
          name: raw.name || 'Layer',
          kind,
          visible: raw.visible !== false,
          locks: raw.locked
            ? { transparent: true, pixels: true, position: true, all: true }
            : createDefaultLocks(),
          opacity: raw.opacity ?? 100,
          fillOpacity: 100,
          blendMode: mapLegacyBlendMode(raw.blendMode),
          clippingMask: false,
          transform: {
            ...createDefaultTransform(raw.x ?? w / 2, raw.y ?? h / 2, raw.scaleX ?? 1),
            scaleY: raw.scaleY ?? raw.scaleX ?? 1,
            rotation: raw.rotation ?? 0,
            skewX: raw.skewX ?? 0,
            skewY: raw.skewY ?? 0,
            flipH: Boolean(raw.flipH),
            flipV: Boolean(raw.flipV),
            warpMode: raw.warpEnabled ? 'perspective' : 'none',
            warpPoints: raw.warpPins,
          },
          mask:
            maskTileId || (raw.vectorMask && raw.vectorMask !== 'none')
              ? {
                  enabled: true,
                  linked: true,
                  inverted: false,
                  density: 100,
                  featherPx: 0,
                  tileLayerId: maskTileId,
                  vectorPreset: raw.vectorMask ?? 'none',
                }
              : undefined,
          styles: createDefaultStyles(),
          smartFilters: [],
          imageAssetId: assetId,
          adjustment:
            kind === 'adjustment'
              ? {
                  type: 'basic-glow',
                  brightness: raw.adjBrightness ?? 100,
                  contrast: raw.adjContrast ?? 100,
                  saturation: raw.adjSaturation ?? 100,
                  hue: raw.adjHue ?? 0,
                  blur: raw.adjBlur ?? 0,
                }
              : undefined,
          vector:
            kind === 'vector'
              ? {
                  shapeType: raw.shapeType ?? 'rect',
                  width: raw.width ?? 180,
                  height: raw.height ?? 140,
                  fillColor: raw.fillColor ?? '#FF85B3',
                  strokeColor: raw.strokeColor ?? '#3B1F16',
                  strokeWidth: raw.strokeWidth ?? 5,
                }
              : undefined,
          text:
            kind === 'text'
              ? {
                  text: raw.text ?? 'Oink!',
                  fontSize: raw.fontSize ?? 52,
                  fontFamily: raw.fontFamily ?? 'Fredoka',
                  fillColor: raw.fillColor ?? '#FFD23F',
                  strokeColor: raw.strokeColor ?? '#3B1F16',
                  strokeWidth: raw.strokeWidth ?? 6,
                }
              : undefined,
          fill:
            kind === 'fill'
              ? {
                  fillType: raw.patternType ?? 'polka',
                  color1: raw.fillColor ?? '#FF85B3',
                  color2: raw.patternColor2 ?? '#FFD23F',
                }
              : undefined,
        };
        nextDoc.layersById[id] = node;
        nextDoc.rootOrder.push(id);
      }
      this.doc = nextDoc;
    }

    this.activeLayerId = this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    this.fitToViewport();
    this.renderNow(false);
    this.history.init(this.doc, this.captureThumbnail());
    if (this.doc.seamlessWrap?.enabled) {
      void this.refreshSeamScore();
    }
    this.statusMessage = `Reloaded "${sourceLabel}" (${this.doc.width}×${this.doc.height}px)!`;
    this.emitUiChange();
  }

  public async loadProjectJsonString(jsonText: string, fileName = 'project.pigture.json'): Promise<void> {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    await this.importProjectPayload(parsed, fileName);
  }

  public async deserializeProjectJsonString(jsonText: string, fallbackName = 'project.pigture.json'): Promise<void> {
    await this.loadProjectJsonString(jsonText, fallbackName);
  }

  public async loadProjectJson(file: File): Promise<void> {
    await this.loadProjectJsonString(await file.text(), file.name);
  }

  // =========================================================================
  // Phase 6: Cubic Bezier Pen, Direct Anchor Editor, Parametric Shapes,
  //          Pro Editable Typography, Rulers, Guides & Magnetic Smart Snapping
  // =========================================================================

  // --- Cubic Bezier Pen Draft Session ---

  public startOrAddPenAnchor(
    docX: number,
    docY: number,
    outX?: number,
    outY?: number,
    breakTangent = false
  ): void {
    const anchor = {
      x: docX,
      y: docY,
      inX: outX !== undefined && !breakTangent ? 2 * docX - outX : docX,
      inY: outY !== undefined && !breakTangent ? 2 * docY - outY : docY,
      outX: outX ?? docX,
      outY: outY ?? docY,
      handleMode:
        outX !== undefined && Math.hypot(outX - docX, (outY ?? docY) - docY) > 1
          ? breakTangent
            ? ('broken' as const)
            : ('smooth' as const)
          : ('corner' as const),
    };

    if (!this.penDraftPath) {
      this.penDraftPath = { closed: false, anchors: [anchor] };
    } else {
      this.penDraftPath = {
        ...this.penDraftPath,
        anchors: [...this.penDraftPath.anchors, anchor],
      };
    }
    this.penDraftPath.svgPath = pathToSvgD(this.penDraftPath);
    this.selectedAnchorIndex = this.penDraftPath.anchors.length - 1;
    this.statusMessage = `Bezier Pen: ${this.penDraftPath.anchors.length} anchor${this.penDraftPath.anchors.length === 1 ? '' : 's'} — click-drag for smooth curves, Alt-drag to break handles, click first point to close!`;
    this.emitUiChange();
  }

  public updateLastPenAnchorHandle(outX: number, outY: number, breakTangent = false): void {
    if (!this.penDraftPath || this.penDraftPath.anchors.length === 0) return;
    const idx = this.penDraftPath.anchors.length - 1;
    this.penDraftPath = moveHandle(this.penDraftPath, idx, 'out', outX, outY, breakTangent);
    this.emitOverlayOnly();
  }

  public closePenDraftPath(): void {
    if (!this.penDraftPath || this.penDraftPath.anchors.length < 2) return;
    this.penDraftPath = {
      ...this.penDraftPath,
      closed: true,
    };
    this.penDraftPath.svgPath = pathToSvgD(this.penDraftPath);
    this.commitPenDraftAsVectorLayer('both');
  }

  public clearPenDraftPath(): void {
    this.penDraftPath = null;
    this.selectedAnchorIndex = null;
    this.emitUiChange();
  }

  public commitPenDraftAsVectorLayer(mode: 'fill' | 'stroke' | 'both' = 'both'): StudioLayerNode | null {
    if (!this.penDraftPath || this.penDraftPath.anchors.length < 2) return null;
    const rawPath: VectorPathData = {
      ...this.penDraftPath,
      closed: mode === 'fill' ? true : this.penDraftPath.closed,
    };
    const centered = centerPathAtOrigin(rawPath);
    const layer: StudioLayerNode = {
      id: makeStudioId('vec'),
      parentId: null,
      name: mode === 'stroke' ? 'Bezier Stroke Path' : mode === 'fill' ? 'Bezier Filled Path' : 'Bezier Vector Path',
      kind: 'vector',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'sky',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(centered.cx, centered.cy, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      vector: {
        shapeType: 'path',
        width: Math.max(24, Math.round(centered.width)),
        height: Math.max(24, Math.round(centered.height)),
        fillColor: '#FF85B3',
        fillType: mode === 'stroke' ? 'none' : 'solid',
        strokeColor: '#3B1F16',
        strokeWidth: mode === 'fill' ? 0 : 6,
        strokeDashStyle: 'solid',
        strokeAlign: 'center',
        strokeCap: 'round',
        strokeJoin: 'round',
        path: centered.path,
      },
    };
    this.penDraftPath = null;
    this.commitDoc(`Created ${layer.name}`, (draft) => {
      draft.layersById[layer.id] = layer;
      draft.rootOrder.push(layer.id);
    });
    this.activeLayerId = layer.id;
    this.selectedAnchorIndex = 0;
    this.statusMessage = `Created "${layer.name}"! Press A (Edit Points) anytime to drag individual anchors & handles.`;
    this.emitUiChange();
    return layer;
  }

  public penDraftToSelection(): void {
    if (!this.penDraftPath || this.penDraftPath.anchors.length < 3) return;
    const closedPath: VectorPathData = { ...this.penDraftPath, closed: true };
    const mask = rasterizeBezierPathToSelection(closedPath, this.doc.width, this.doc.height);
    this.penDraftPath = null;
    this.applyNewSelection(mask);
    this.statusMessage = 'Converted your Bezier Pen path into a crisp marching-ants Cutout!';
    this.emitUiChange();
  }

  public penDraftToVectorMask(): void {
    const layer = this.getActiveLayer();
    if (!layer || !this.penDraftPath || this.penDraftPath.anchors.length < 3 || isLayerLocked(layer)) return;
    const closedPath: VectorPathData = {
      ...this.penDraftPath,
      closed: true,
      svgPath: pathToSvgD({ ...this.penDraftPath, closed: true }),
    };
    this.penDraftPath = null;
    this.commitDoc(`Applied Bezier Vector Mask to ${layer.name}`, (draft) => {
      const target = draft.layersById[layer.id];
      target.mask = {
        enabled: true,
        linked: true,
        inverted: false,
        density: target.mask?.density ?? 100,
        featherPx: target.mask?.featherPx ?? 0,
        tileLayerId: target.mask?.tileLayerId,
        vectorPreset: 'none',
        vectorPath: closedPath,
      };
    });
    this.compositor.invalidateLayer(layer.id);
    this.statusMessage = `Turned your Bezier path into a crisp Vector Mask on "${layer.name}"!`;
    this.emitUiChange();
  }

  // --- Direct Anchor Selection (A) & Vector Path Editing ---

  public selectAnchor(index: number | null): void {
    this.selectedAnchorIndex = index;
    this.emitUiChange();
  }

  public convertActiveShapeToPath(): boolean {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || isLayerLocked(layer)) return false;
    if (layer.vector.shapeType === 'path' && layer.vector.path) return true;
    const generated = resolveVectorShapePath(layer.vector);
    this.commitDoc(`Converted "${layer.name}" to Editable Bezier Path`, (draft) => {
      const target = draft.layersById[layer.id];
      if (target?.vector) {
        target.vector = {
          ...target.vector,
          shapeType: 'path',
          path: generated,
        };
      }
    });
    this.selectedAnchorIndex = 0;
    this.statusMessage = `Unlocked ${generated.anchors.length} editable Bezier anchors on "${layer.name}"!`;
    this.emitUiChange();
    return true;
  }

  public ensureActiveVectorLayerEditablePath(): VectorPathData | null {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector) return null;
    if (layer.vector.shapeType !== 'path' || !layer.vector.path) {
      const path = resolveVectorShapePath(layer.vector);
      layer.vector = { ...layer.vector, shapeType: 'path', path };
      this.compositor.invalidateLayer(layer.id);
    }
    return layer.vector.path ?? null;
  }

  public moveActivePathAnchorImperative(index: number, localX: number, localY: number): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || isLayerLocked(layer)) return;
    const path = this.ensureActiveVectorLayerEditablePath();
    if (!path) return;
    layer.vector = {
      ...layer.vector,
      shapeType: 'path',
      path: moveAnchor(path, index, localX, localY),
    };
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
  }

  public moveActivePathHandleImperative(
    index: number,
    handle: 'in' | 'out',
    localX: number,
    localY: number,
    breakTangent = false
  ): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || isLayerLocked(layer)) return;
    const path = this.ensureActiveVectorLayerEditablePath();
    if (!path) return;
    layer.vector = {
      ...layer.vector,
      shapeType: 'path',
      path: moveHandle(path, index, handle, localX, localY, breakTangent),
    };
    this.compositor.invalidateLayer(layer.id);
    this.requestRender(true);
  }

  public insertAnchorOnActivePath(segIndex: number, t: number): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || isLayerLocked(layer)) return;
    const curPath = resolveVectorShapePath(layer.vector);
    const updated = insertAnchorOnSegment(curPath, segIndex, t);
    this.commitDoc(`Added Bezier Anchor on ${layer.name}`, (draft) => {
      const target = draft.layersById[layer.id];
      if (target?.vector) {
        target.vector = { ...target.vector, shapeType: 'path', path: updated };
      }
    });
    this.selectedAnchorIndex = segIndex + 1;
    this.compositor.invalidateLayer(layer.id);
    this.statusMessage = `Inserted a new anchor point (${updated.anchors.length} total) without changing curve shape!`;
    this.emitUiChange();
  }

  public deleteSelectedAnchorFromActivePath(): boolean {
    if (this.penDraftPath && this.penDraftPath.anchors.length > 0 && this.activeTool === 'vec-pen') {
      this.penDraftPath = {
        ...this.penDraftPath,
        anchors: this.penDraftPath.anchors.slice(0, -1),
      };
      if (this.penDraftPath.anchors.length === 0) this.penDraftPath = null;
      this.emitUiChange();
      return true;
    }

    const layer = this.getActiveLayer();
    if (
      !layer ||
      layer.kind !== 'vector' ||
      !layer.vector ||
      this.selectedAnchorIndex === null ||
      isLayerLocked(layer) ||
      (this.activeTool !== 'direct-select' && this.activeTool !== 'vec-pen')
    ) {
      return false;
    }
    const curPath = resolveVectorShapePath(layer.vector);
    if (curPath.anchors.length <= 2) return false;
    const idx = this.selectedAnchorIndex;
    const updated = deleteAnchor(curPath, idx);
    this.commitDoc(`Deleted Anchor on ${layer.name}`, (draft) => {
      const target = draft.layersById[layer.id];
      if (target?.vector) {
        target.vector = { ...target.vector, shapeType: 'path', path: updated };
      }
    });
    this.selectedAnchorIndex = Math.min(idx, updated.anchors.length - 1);
    this.compositor.invalidateLayer(layer.id);
    this.statusMessage = `Removed anchor point (${updated.anchors.length} left).`;
    this.emitUiChange();
    return true;
  }

  public convertSelectedAnchorMode(mode: 'corner' | 'smooth' | 'broken'): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || this.selectedAnchorIndex === null || isLayerLocked(layer)) {
      return;
    }
    const curPath = resolveVectorShapePath(layer.vector);
    const updated = convertAnchorMode(curPath, this.selectedAnchorIndex, mode);
    this.commitDoc(`Converted Anchor to ${mode}`, (draft) => {
      const target = draft.layersById[layer.id];
      if (target?.vector) {
        target.vector = { ...target.vector, shapeType: 'path', path: updated };
      }
    });
    this.compositor.invalidateLayer(layer.id);
    this.statusMessage = `Converted anchor #${this.selectedAnchorIndex + 1} to ${mode} handle mode!`;
    this.emitUiChange();
  }

  // --- Rich Parametric Vector Shapes, Path Actions & SVG Import ---

  public setShapeToolPreset(shapeType: VectorShapePayload['shapeType']): void {
    this.shapeToolPreset = shapeType;
    this.emitUiChange();
  }

  public addParametricShapeLayer(
    shapeType: VectorShapePayload['shapeType'],
    centerX?: number,
    centerY?: number,
    width?: number,
    height?: number
  ): StudioLayerNode {
    const cx = centerX ?? this.doc.width / 2;
    const cy = centerY ?? this.doc.height / 2;
    const scaleFactor = Math.max(1, Math.min(this.doc.width, this.doc.height) / 600);
    const w = Math.max(36, Math.round(width ?? 190 * scaleFactor));
    const h = Math.max(36, Math.round(height ?? (shapeType === 'speech' ? 150 : 190) * scaleFactor));

    const names: Record<VectorShapePayload['shapeType'], string> = {
      rect: 'Rounded Rectangle',
      circle: 'Ellipse Shape',
      polygon: 'Polygon Shape',
      star: 'Star Sticker',
      arrow: 'Arrow Shape',
      speech: 'Speech Bubble',
      heart: 'Heart Sticker',
      pig: 'Piggy Sticker',
      line: 'Vector Line',
      path: 'Vector Path',
    };

    const layer: StudioLayerNode = {
      id: makeStudioId('vec'),
      parentId: null,
      name: names[shapeType] || 'Vector Shape',
      kind: 'vector',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'sky',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(cx, cy, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      vector: {
        shapeType,
        width: w,
        height: h,
        fillColor:
          shapeType === 'speech'
            ? '#FFFFFF'
            : shapeType === 'heart'
              ? '#FF5470'
              : shapeType === 'star'
                ? '#FFD23F'
                : '#FF85B3',
        fillType: 'solid',
        fillGradient: {
          angle: 45,
          stops: [
            { offset: 0, color: '#FF85B3' },
            { offset: 1, color: '#FFD23F' },
          ],
        },
        strokeColor: '#3B1F16',
        strokeWidth: Math.round(5 * scaleFactor),
        strokeDashStyle: 'solid',
        strokeAlign: 'center',
        strokeCap: 'round',
        strokeJoin: 'round',
        cornerRadius: 20,
        cornerRadii: [20, 20, 20, 20],
        sides: shapeType === 'polygon' ? 6 : 5,
        innerRatio: 0.46,
        arrowHeadRatio: 0.42,
        arrowShaftRatio: 0.42,
        tailX: -0.26,
        tailY: 0.58,
        tailWidth: 0.18,
        pigStyle: 'face',
      },
    };

    this.commitDoc(`Added ${layer.name}`, (draft) => {
      draft.layersById[layer.id] = layer;
      draft.rootOrder.push(layer.id);
    });
    this.activeLayerId = layer.id;
    this.statusMessage = `Added "${layer.name}"! Customize fills, gradients, corners, or press A to edit Bezier anchors.`;
    this.emitUiChange();
    return layer;
  }

  public strokeActiveVectorPath(): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || isLayerLocked(layer)) return;
    this.updateLayer(
      layer.id,
      {
        vector: {
          ...layer.vector,
          fillType: 'none',
          strokeWidth: Math.max(4, layer.vector.strokeWidth || 6),
        },
      },
      true,
      `Stroked Path "${layer.name}"`
    );
    this.statusMessage = `Applied Stroke Path style to "${layer.name}".`;
    this.emitUiChange();
  }

  public fillActiveVectorPath(): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector || isLayerLocked(layer)) return;
    this.updateLayer(
      layer.id,
      {
        vector: {
          ...layer.vector,
          fillType: layer.vector.fillType === 'none' ? 'solid' : layer.vector.fillType ?? 'solid',
          path: layer.vector.path ? { ...layer.vector.path, closed: true } : layer.vector.path,
        },
      },
      true,
      `Filled Path "${layer.name}"`
    );
    this.statusMessage = `Filled path "${layer.name}"!`;
    this.emitUiChange();
  }

  public activeVectorPathToSelection(): void {
    const layer = this.getActiveLayer();
    if (!layer || layer.kind !== 'vector' || !layer.vector) return;
    const localPath = resolveVectorShapePath(layer.vector);
    const mask = rasterizeBezierPathToSelection(
      localPath,
      this.doc.width,
      this.doc.height,
      layer.transform
    );
    this.applyNewSelection(mask);
    this.statusMessage = `Turned "${layer.name}" into a crisp marching-ants Cutout!`;
    this.emitUiChange();
  }

  public activeVectorPathToVectorMask(targetLayerId?: string): void {
    const src = this.getActiveLayer();
    if (!src || src.kind !== 'vector' || !src.vector) return;
    const flat = flattenLayerIdsBottomToTop(this.doc);
    const srcIdx = flat.indexOf(src.id);
    const fallbackTargetId = srcIdx > 0 ? flat[srcIdx - 1] : undefined;
    const dstId = targetLayerId ?? fallbackTargetId;
    if (!dstId || dstId === src.id || !this.doc.layersById[dstId]) {
      this.statusMessage = 'Put a photo or layer underneath this path first to turn it into a Vector Mask!';
      this.emitUiChange();
      return;
    }
    const dst = this.doc.layersById[dstId];
    if (isLayerLocked(dst)) return;

    const docSpacePath = transformPathByLayer(resolveVectorShapePath(src.vector), src.transform);
    docSpacePath.closed = true;
    docSpacePath.svgPath = pathToSvgD(docSpacePath);

    this.commitDoc(`Applied "${src.name}" as Vector Mask on "${dst.name}"`, (draft) => {
      const target = draft.layersById[dstId];
      target.mask = {
        enabled: true,
        linked: true,
        inverted: false,
        density: target.mask?.density ?? 100,
        featherPx: target.mask?.featherPx ?? 0,
        tileLayerId: target.mask?.tileLayerId,
        vectorPreset: 'none',
        vectorPath: docSpacePath,
      };
    });
    this.compositor.invalidateLayer(dstId);
    this.statusMessage = `Applied "${src.name}" as a crisp Vector Mask on "${dst.name}"!`;
    this.emitUiChange();
  }

  public runPathBooleanOp(op: PathBooleanOp, otherLayerId?: string): StudioLayerNode | null {
    const active = this.getActiveLayer();
    if (!active || active.kind !== 'vector' || !active.vector) {
      this.statusMessage = 'Select a Vector Shape or Bezier Path layer first to combine shapes!';
      this.emitUiChange();
      return null;
    }
    const vectorIds = flattenLayerIdsBottomToTop(this.doc).filter(
      (id) => id !== active.id && this.doc.layersById[id]?.kind === 'vector'
    );
    const partnerId = otherLayerId ?? vectorIds[vectorIds.length - 1];
    const partner = partnerId ? this.doc.layersById[partnerId] : null;
    if (!partner || partner.kind !== 'vector' || !partner.vector) {
      this.statusMessage = 'Add a second overlapping Vector Shape layer to run Union / Subtract / Intersect / Exclude!';
      this.emitUiChange();
      return null;
    }

    // Standard Photoshop convention: base shape (partner below) op top shape (active)
    const pathA = transformPathByLayer(resolveVectorShapePath(partner.vector), partner.transform);
    const pathB = transformPathByLayer(resolveVectorShapePath(active.vector), active.transform);
    const combinedDoc = booleanOpPaths(pathA, pathB, op);
    if (combinedDoc.anchors.length < 3) {
      this.statusMessage = `Shapes didn't produce a non-empty "${op}" region — try overlapping them first!`;
      this.emitUiChange();
      return null;
    }

    const centered = centerPathAtOrigin(combinedDoc);
    const opLabels: Record<PathBooleanOp, string> = {
      union: 'Union',
      subtract: 'Subtract',
      intersect: 'Intersect',
      exclude: 'Exclude',
    };
    const merged: StudioLayerNode = {
      id: makeStudioId('vec'),
      parentId: active.parentId,
      name: `${opLabels[op]} (${partner.name} + ${active.name})`,
      kind: 'vector',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'sky',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(centered.cx, centered.cy, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      vector: {
        ...partner.vector,
        shapeType: 'path',
        width: Math.max(24, Math.round(centered.width)),
        height: Math.max(24, Math.round(centered.height)),
        path: centered.path,
      },
    };

    this.commitDoc(`Path Boolean: ${opLabels[op]}`, (draft) => {
      draft.layersById[merged.id] = merged;
      if (merged.parentId && draft.childOrderByGroup[merged.parentId]) {
        draft.childOrderByGroup[merged.parentId].push(merged.id);
      } else {
        draft.rootOrder.push(merged.id);
      }
      // Hide source layers non-destructively so the boolean result is crystal clear
      if (draft.layersById[active.id]) draft.layersById[active.id].visible = false;
      if (draft.layersById[partner.id]) draft.layersById[partner.id].visible = false;
    });
    this.activeLayerId = merged.id;
    this.statusMessage = `Created "${opLabels[op]}" editable Bezier path (original shapes safely tucked hidden)!`;
    this.emitUiChange();
    return merged;
  }

  public importSvgVectorLayer(svgOrD: string): StudioLayerNode | null {
    const parsed = importSvgToVectorPayload(svgOrD, Math.round(Math.min(this.doc.width, this.doc.height) * 0.45));
    if (!parsed) {
      this.statusMessage = 'Could not read that SVG path — paste a d="M ..." string or upload a .svg file!';
      this.emitUiChange();
      return null;
    }
    const layer: StudioLayerNode = {
      id: makeStudioId('vec'),
      parentId: null,
      name: parsed.name,
      kind: 'vector',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'sky',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(this.doc.width / 2, this.doc.height / 2, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      vector: parsed.payload,
    };
    this.commitDoc(`Imported ${layer.name}`, (draft) => {
      draft.layersById[layer.id] = layer;
      draft.rootOrder.push(layer.id);
    });
    this.activeLayerId = layer.id;
    this.selectedAnchorIndex = 0;
    this.statusMessage = `Imported "${layer.name}" (${parsed.payload.path?.anchors.length ?? 0} editable anchors)!`;
    this.emitUiChange();
    return layer;
  }

  // --- Pro Editable Typography Actions ---

  public startInlineTextEdit(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.kind !== 'text' || isLayerLocked(layer)) return;
    this.activeLayerId = layerId;
    this.inlineTextEditLayerId = layerId;
    this.emitUiChange();
  }

  public stopInlineTextEdit(): void {
    if (!this.inlineTextEditLayerId) return;
    this.inlineTextEditLayerId = null;
    this.renderNow(false);
    this.emitUiChange();
  }

  public addTextLayerAt(docX: number, docY: number): StudioLayerNode {
    const scaleFactor = Math.max(1, Math.min(this.doc.width, this.doc.height) / 600);
    const layer: StudioLayerNode = {
      id: makeStudioId('txt'),
      parentId: null,
      name: 'Text Layer',
      kind: 'text',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'yellow',
      opacity: 100,
      fillOpacity: 100,
      blendMode: 'normal',
      clippingMask: false,
      transform: createDefaultTransform(docX, docY, 1),
      styles: createDefaultStyles(),
      smartFilters: [],
      text: {
        text: 'Hello Piggy!\nEdit me live',
        fontSize: Math.round(52 * scaleFactor),
        fontFamily: 'Fredoka',
        fontWeight: 800,
        fontStyle: 'normal',
        align: 'center',
        lineHeight: 1.15,
        letterSpacing: 0,
        fillColor: '#FFD23F',
        strokeColor: '#3B1F16',
        strokeWidth: Math.round(6 * scaleFactor),
        warpStyle: 'none',
        warpBend: 35,
      },
    };
    this.commitDoc('Added Text Layer', (draft) => {
      draft.layersById[layer.id] = layer;
      draft.rootOrder.push(layer.id);
    });
    this.activeLayerId = layer.id;
    this.inlineTextEditLayerId = layer.id;
    this.statusMessage = 'Double-click any Text layer on canvas anytime to edit multiline text inline!';
    this.emitUiChange();
    return layer;
  }

  public async uploadCustomFontBuffer(buffer: ArrayBuffer, fileName: string): Promise<string | null> {
    try {
      const entry = await registerCustomFontFromBuffer(buffer, fileName);
      const active = this.getActiveLayer();
      if (active?.kind === 'text' && active.text && !isLayerLocked(active)) {
        this.updateLayer(
          active.id,
          {
            text: {
              ...active.text,
              fontFamily: entry.familyName,
              customFontName: entry.familyName,
            },
          },
          true,
          `Applied Custom Font "${entry.familyName}"`
        );
      }
      this.statusMessage = `Loaded custom font "${entry.familyName}" (${entry.numGlyphs} glyphs) via FontFace + opentype.js!`;
      this.emitUiChange();
      return entry.familyName;
    } catch (err) {
      this.statusMessage = `Couldn't read font file: ${err instanceof Error ? err.message : String(err)}`;
      this.emitUiChange();
      return null;
    }
  }

  public convertActiveTextToOutlines(): StudioLayerNode | null {
    const active = this.getActiveLayer();
    if (!active || active.kind !== 'text' || !active.text) return null;
    const outlined = convertTextToVectorOutlines(active.text);
    if (outlined.path.anchors.length === 0) return null;

    const vecLayer: StudioLayerNode = {
      id: makeStudioId('vec'),
      parentId: active.parentId,
      name: `${active.name} (Vector Outlines)`,
      kind: 'vector',
      visible: true,
      locks: createDefaultLocks(),
      colorTag: 'sky',
      opacity: active.opacity,
      fillOpacity: active.fillOpacity,
      blendMode: active.blendMode,
      clippingMask: active.clippingMask,
      transform: { ...active.transform },
      styles: JSON.parse(JSON.stringify(active.styles)),
      smartFilters: [],
      vector: {
        shapeType: 'path',
        width: outlined.width,
        height: outlined.height,
        fillColor: active.text.fillColor,
        fillType: 'solid',
        strokeColor: active.text.strokeColor,
        strokeWidth: active.text.strokeWidth,
        strokeDashStyle: 'solid',
        strokeAlign: 'center',
        strokeCap: 'round',
        strokeJoin: 'round',
        path: outlined.path,
      },
    };

    this.commitDoc(`Converted "${active.name}" to Vector Outlines`, (draft) => {
      draft.layersById[vecLayer.id] = vecLayer;
      if (vecLayer.parentId && draft.childOrderByGroup[vecLayer.parentId]) {
        draft.childOrderByGroup[vecLayer.parentId].push(vecLayer.id);
      } else {
        draft.rootOrder.push(vecLayer.id);
      }
      if (draft.layersById[active.id]) draft.layersById[active.id].visible = false;
    });
    this.activeLayerId = vecLayer.id;
    this.selectedAnchorIndex = 0;
    this.statusMessage = outlined.usedUploadedFont
      ? `Converted "${active.name}" to exact opentype.js Bezier outlines (${outlined.path.anchors.length} anchors)!`
      : `Converted "${active.name}" to editable Bezier vector outlines (upload a .ttf/.otf/.woff for custom glyph curves)!`;
    this.emitUiChange();
    return vecLayer;
  }

  /**
   * Samples the average canvas backdrop color directly beneath a Text layer
   * for the live WCAG AA / AAA readability contrast badge.
   */
  public sampleTextBackdropColor(layerId: string): string {
    const layer = this.doc.layersById[layerId];
    if (!layer || typeof document === 'undefined') {
      return this.doc.background === 'transparent' ? '#FFFFFF' : this.doc.backgroundColor || '#FFFFFF';
    }
    try {
      const sampleDoc: StudioDocument = {
        ...this.doc,
        colorProofing: 'none',
        layersById: {
          ...this.doc.layersById,
          [layerId]: { ...layer, visible: false },
        },
      };
      const bounds = getLayerDocBounds(layer, this.doc, this.assetStore);
      const sw = 180;
      const sh = Math.max(60, Math.round((this.doc.height / Math.max(1, this.doc.width)) * sw));
      const tmp = document.createElement('canvas');
      tmp.width = sw;
      tmp.height = sh;
      const scale = sw / Math.max(1, this.doc.width);
      this.compositor.renderViewport({
        targetCanvas: tmp,
        doc: sampleDoc,
        tileStore: this.tileStore,
        assetStore: this.assetStore,
        viewport: { zoom: scale, panX: 0, panY: 0, dpr: 1, interactiveProxy: true },
      });
      const ctx = tmp.getContext('2d');
      if (!ctx) return this.doc.backgroundColor || '#FFFFFF';
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(bounds.left * scale)));
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(bounds.top * scale)));
      const rw = Math.max(1, Math.min(sw - x0, Math.ceil(bounds.width * scale)));
      const rh = Math.max(1, Math.min(sh - y0, Math.ceil(bounds.height * scale)));
      const data = ctx.getImageData(x0, y0, rw, rh).data;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3] / 255;
        rSum += data[i] * a + 255 * (1 - a);
        gSum += data[i + 1] * a + 255 * (1 - a);
        bSum += data[i + 2] * a + 255 * (1 - a);
        count++;
      }
      if (count === 0) return this.doc.backgroundColor || '#FFFFFF';
      return rgbToHex(rSum / count, gSum / count, bSum / count);
    } catch {
      return this.doc.backgroundColor || '#FFFFFF';
    }
  }

  // --- Rulers, Draggable Guides, Customizable Grid, Smart Snapping & Align/Distribute ---

  public toggleRulers(): void {
    this.showRulers = !this.showRulers;
    this.statusMessage = this.showRulers
      ? 'Rulers ON — drag right off the top or left ruler to pull out a Guide!'
      : 'Rulers hidden.';
    this.emitUiChange();
  }

  public setShowRulers(show: boolean): void {
    if (this.showRulers === show) return;
    this.showRulers = show;
    this.emitUiChange();
  }

  public setRulerUnit(unit: RulerUnit): void {
    this.doc = { ...this.doc, rulerUnit: unit };
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  public addGuide(axis: 'h' | 'v', position: number): string {
    const maxVal = axis === 'v' ? this.doc.width : this.doc.height;
    const pos = Math.max(0, Math.min(maxVal, Math.round(position)));
    const id = makeStudioId('gd');
    this.commitDoc(`Added ${axis === 'h' ? 'Horizontal' : 'Vertical'} Guide`, (draft) => {
      draft.guides.push({ id, axis, position: pos });
    });
    this.statusMessage = `Added ${axis === 'h' ? 'horizontal' : 'vertical'} guide at ${pos}px!`;
    this.emitUiChange();
    return id;
  }

  public moveGuide(guideId: string, position: number, recordHistory = false): void {
    const existing = this.doc.guides.find((g) => g.id === guideId);
    if (!existing || this.doc.guidesLocked) return;
    const maxVal = existing.axis === 'v' ? this.doc.width : this.doc.height;
    const pos = Math.max(0, Math.min(maxVal, Math.round(position)));
    if (recordHistory) {
      this.commitDoc('Moved Guide', (draft) => {
        const g = draft.guides.find((x) => x.id === guideId);
        if (g) g.position = pos;
      });
    } else {
      this.doc = {
        ...this.doc,
        guides: this.doc.guides.map((g) => (g.id === guideId ? { ...g, position: pos } : g)),
      };
      this.emitOverlayOnly();
    }
  }

  public removeGuide(guideId: string): void {
    if (!this.doc.guides.some((g) => g.id === guideId)) return;
    this.commitDoc('Removed Guide', (draft) => {
      draft.guides = draft.guides.filter((g) => g.id !== guideId);
    });
    this.statusMessage = 'Removed guide (drag any guide back onto a ruler to delete it!).';
    this.emitUiChange();
  }

  public clearGuides(): void {
    if (this.doc.guides.length === 0) return;
    this.commitDoc('Cleared All Guides', (draft) => {
      draft.guides = [];
    });
    this.statusMessage = 'Cleared all guides.';
    this.emitUiChange();
  }

  public toggleGuidesLocked(): void {
    this.doc = { ...this.doc, guidesLocked: !this.doc.guidesLocked };
    this.emitUiChange();
  }

  public setGridConfig(patch: Partial<StudioGridConfig>): void {
    const cur = this.doc.gridConfig ?? DEFAULT_GRID_CONFIG;
    const next: StudioGridConfig = {
      spacing: Math.max(8, Math.min(400, Math.round(patch.spacing ?? cur.spacing))),
      subdivisions: Math.max(1, Math.min(8, Math.round(patch.subdivisions ?? cur.subdivisions))),
      color: patch.color ?? cur.color,
      opacity: Math.max(0.05, Math.min(0.9, patch.opacity ?? cur.opacity)),
    };
    this.doc = { ...this.doc, gridConfig: next };
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  public toggleSnapEnabled(): void {
    this.snapEnabled = !this.snapEnabled;
    if (!this.snapEnabled) {
      this.activeSmartGuides = [];
      this.activeSpacingIndicators = [];
    }
    this.statusMessage = this.snapEnabled
      ? 'Magnetic Smart Snapping ON — snaps to canvas center, guides, layers & equal spacing!'
      : 'Magnetic Smart Snapping OFF (hold Alt anytime while dragging to bypass snap).';
    this.emitUiChange();
  }

  public setSnapToGrid(enabled: boolean): void {
    this.snapToGrid = enabled;
    this.emitUiChange();
  }

  public moveActiveLayerWithSnappingImperative(
    proposedX: number,
    proposedY: number,
    bypassSnap = false
  ): void {
    const layer = this.getActiveLayer();
    if (!layer || isPositionLocked(layer)) return;

    if (!this.snapEnabled || bypassSnap) {
      this.activeSmartGuides = [];
      this.activeSpacingIndicators = [];
      this.moveActiveLayerImperative(proposedX, proposedY);
      return;
    }

    const tempLayer: StudioLayerNode = {
      ...layer,
      transform: { ...layer.transform, x: proposedX, y: proposedY },
    };
    const movingBox = getLayerDocBounds(tempLayer, this.doc, this.assetStore);
    const siblings = flattenLayerIdsBottomToTop(this.doc)
      .map((id) => this.doc.layersById[id])
      .filter(
        (l): l is StudioLayerNode =>
          Boolean(l && l.id !== layer.id && l.visible && l.kind !== 'adjustment' && l.kind !== 'fill')
      )
      .map((l) => getLayerDocBounds(l, this.doc, this.assetStore));

    const snapThresholdDoc = Math.max(4, Math.min(18, 8 / Math.max(0.25, this.camera.zoom)));
    const snapped = solveSmartSnap(movingBox, {
      docWidth: this.doc.width,
      docHeight: this.doc.height,
      guides: this.doc.guides,
      siblings,
      thresholdPx: snapThresholdDoc,
      snapToGrid: this.snapToGrid && this.showGrid,
      gridSpacing: (this.doc.gridConfig ?? DEFAULT_GRID_CONFIG).spacing,
    });

    this.activeSmartGuides = snapped.guideLines;
    this.activeSpacingIndicators = snapped.spacingIndicators;
    this.moveActiveLayerImperative(proposedX + snapped.dx, proposedY + snapped.dy);
  }

  public clearActiveSnapVisuals(): void {
    if (this.activeSmartGuides.length === 0 && this.activeSpacingIndicators.length === 0) return;
    this.activeSmartGuides = [];
    this.activeSpacingIndicators = [];
    this.emitOverlayOnly();
  }

  public alignLayers(mode: AlignMode, target: 'active' | 'all-visible' = 'active'): void {
    const layers: StudioLayerNode[] =
      target === 'all-visible'
        ? flattenLayerIdsBottomToTop(this.doc)
            .map((id) => this.doc.layersById[id])
            .filter(
              (l): l is StudioLayerNode =>
                Boolean(l && l.visible && !isPositionLocked(l) && l.kind !== 'adjustment' && l.kind !== 'fill')
            )
        : this.getActiveLayer() && !isPositionLocked(this.getActiveLayer()!)
          ? [this.getActiveLayer()!]
          : [];

    if (layers.length === 0) return;
    const boxes = layers.map((l) => getLayerDocBounds(l, this.doc, this.assetStore));
    const deltas = computeAlignDeltas(boxes, mode, this.doc.width, this.doc.height, target === 'active');

    this.commitDoc(`Aligned Layer${layers.length > 1 ? 's' : ''} (${mode})`, (draft) => {
      for (const [id, d] of Object.entries(deltas)) {
        const l = draft.layersById[id];
        if (!l) continue;
        l.transform.x += d.dx;
        l.transform.y += d.dy;
        if (l.mask?.linked) {
          l.mask.offsetX = (l.mask.offsetX ?? 0) + d.dx;
          l.mask.offsetY = (l.mask.offsetY ?? 0) + d.dy;
        }
      }
    });
    for (const l of layers) this.compositor.invalidateLayer(l.id);
    this.statusMessage = `Aligned ${layers.length === 1 ? `"${layers[0].name}"` : `${layers.length} layers`} (${mode})!`;
    this.emitUiChange();
  }

  public distributeLayers(axis: DistributeAxis): void {
    const layers = flattenLayerIdsBottomToTop(this.doc)
      .map((id) => this.doc.layersById[id])
      .filter(
        (l): l is StudioLayerNode =>
          Boolean(l && l.visible && !isPositionLocked(l) && l.kind !== 'adjustment' && l.kind !== 'fill')
      );
    if (layers.length < 3) {
      this.statusMessage = 'Need at least 3 visible movable layers to distribute spacing evenly!';
      this.emitUiChange();
      return;
    }
    const boxes = layers.map((l) => getLayerDocBounds(l, this.doc, this.assetStore));
    const deltas = computeDistributeDeltas(boxes, axis);

    this.commitDoc(`Distributed Layers (${axis})`, (draft) => {
      for (const [id, d] of Object.entries(deltas)) {
        const l = draft.layersById[id];
        if (!l) continue;
        l.transform.x += d.dx;
        l.transform.y += d.dy;
      }
    });
    for (const l of layers) this.compositor.invalidateLayer(l.id);
    this.statusMessage = `Distributed ${layers.length} visible layers with equal ${axis} spacing!`;
    this.emitUiChange();
  }

  /**
   * Pure JSON serialization & reload helpers preserving all Phase 6 Bezier paths,
   * rich shapes, multiline/warped/on-path typography, guides, ruler units & grid config.
   */
  public serializeDocumentJson(): string {
    return JSON.stringify({
      version: 2,
      app: 'PigTure Studio Pro',
      doc: this.doc,
      assets: {},
      tileLayers: {},
    });
  }

  public loadDocumentJsonString(jsonStr: string): void {
    const parsed = JSON.parse(jsonStr);
    if (parsed?.version === 2 && parsed.doc) {
      const loaded = parsed.doc as StudioDocument;
      this.doc = {
        ...loaded,
        guides: Array.isArray(loaded.guides) ? loaded.guides : [],
        gridConfig: loaded.gridConfig ?? { ...DEFAULT_GRID_CONFIG },
        rulerUnit: loaded.rulerUnit ?? 'px',
        colorProofing: loaded.colorProofing ?? 'none',
        safeZoneOverlay: loaded.safeZoneOverlay ?? 'none',
        colorReplacements: Array.isArray(loaded.colorReplacements) ? loaded.colorReplacements : [],
        multiCropFocals:
          loaded.multiCropFocals && typeof loaded.multiCropFocals === 'object'
            ? loaded.multiCropFocals
            : {},
        savedMacros: Array.isArray(loaded.savedMacros) ? loaded.savedMacros : [],
      };
      this.activeLayerId = this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
      this.history.init(this.doc);
      this.requestRender(false);
      this.emitUiChange();
    }
  }

  // =========================================================================
  // Phase 8: Beyond-Photoshop Superpowers
  //   1) Color Intelligence (Palette, Live Color Replace, CVD & WCAG Audit)
  //   2) 1-Click Macro / Recipe Recorder, .pigrecipe.json & Batch ZIP Replay
  //   3) Multi-Ratio Social & Print Safe-Zones + 1-Click Multi-Crop ZIP Pack
  // =========================================================================

  public async extractPalette(count = 6): Promise<ExtractedSwatch[]> {
    this.paletteBusy = true;
    this.emitUiChange();
    try {
      let bmp: RawBitmap;
      if (typeof document !== 'undefined') {
        const comp = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
        // Downsample very large 4K canvases to max 360px wide for instant Worker transfer
        const maxSide = 360;
        if (comp.width > maxSide || comp.height > maxSide) {
          const ratio = Math.min(maxSide / comp.width, maxSide / comp.height);
          const sw = Math.max(1, Math.round(comp.width * ratio));
          const sh = Math.max(1, Math.round(comp.height * ratio));
          const small = document.createElement('canvas');
          small.width = sw;
          small.height = sh;
          small.getContext('2d')!.drawImage(comp, 0, 0, sw, sh);
          bmp = canvasToBitmap(small);
        } else {
          bmp = canvasToBitmap(comp);
        }
      } else {
        bmp = compositeDocumentToBitmap(this.doc, this.tileStore, this.assetStore);
      }

      const { swatches, durationMs } = await this.workerClient.runExtractPalette(bmp, count);
      this.extractedPalette = swatches;
      this.paletteBusy = false;
      this.statusMessage =
        swatches.length > 0
          ? `Found ${swatches.length} dominant colors in ${durationMs}ms — click any swatch to copy or live-swap!`
          : 'Canvas is currently empty — add a photo or shape to extract colors!';
      this.emitUiChange();
      return swatches;
    } catch (err) {
      this.paletteBusy = false;
      if (!(err instanceof WorkerCancelledError)) {
        this.statusMessage = 'Could not extract palette right now — try again!';
      }
      this.emitUiChange();
      return this.extractedPalette;
    }
  }

  public addColorReplacement(
    sourceHex: string,
    targetHex = '#38BDF8',
    tolerance = 28,
    softness = 22
  ): ColorReplacementRule {
    const rule = createColorReplacementRule(sourceHex, targetHex, tolerance, softness);
    this.commitDoc(`Color Swap (${rule.sourceHex} → ${rule.targetHex})`, (draft) => {
      draft.colorReplacements = [...(draft.colorReplacements ?? []), rule];
    });
    this.recordMacroStepIfActive('add-color-swap', `Swap ${rule.sourceHex} → ${rule.targetHex}`, {
      sourceHex: rule.sourceHex,
      targetHex: rule.targetHex,
      tolerance: rule.tolerance,
      softness: rule.softness,
      preserveLuminance: rule.preserveLuminance,
    });
    this.statusMessage = `Live-swapping ${rule.sourceHex} → ${rule.targetHex} non-destructively!`;
    this.emitUiChange();
    return rule;
  }

  public updateColorReplacement(
    ruleId: string,
    patch: Partial<ColorReplacementRule>,
    recordHistory = false
  ): void {
    const current = this.doc.colorReplacements ?? [];
    if (!current.some((r) => r.id === ruleId)) return;
    const applyPatch = (draft: StudioDocument) => {
      draft.colorReplacements = (draft.colorReplacements ?? []).map((r) =>
        r.id === ruleId ? { ...r, ...patch } : r
      );
    };
    if (recordHistory) {
      this.commitDoc('Updated Live Color Swap', applyPatch);
    } else {
      const next = deepCloneDoc(this.doc);
      applyPatch(next);
      this.doc = next;
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
      this.requestRender(true);
    }
    this.emitUiChange();
  }

  public removeColorReplacement(ruleId: string): void {
    const current = this.doc.colorReplacements ?? [];
    if (!current.some((r) => r.id === ruleId)) return;
    this.commitDoc('Removed Live Color Swap', (draft) => {
      draft.colorReplacements = (draft.colorReplacements ?? []).filter((r) => r.id !== ruleId);
    });
    this.statusMessage = 'Removed color swap rule — original colors restored!';
    this.emitUiChange();
  }

  public clearColorReplacements(): void {
    if (!this.doc.colorReplacements || this.doc.colorReplacements.length === 0) return;
    this.commitDoc('Cleared All Color Swaps', (draft) => {
      draft.colorReplacements = [];
    });
    this.statusMessage = 'Cleared all live color swaps!';
    this.emitUiChange();
  }

  public setColorProofing(mode: ColorProofingMode): void {
    if (this.doc.colorProofing === mode) return;
    this.doc = { ...this.doc, colorProofing: mode };
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.statusMessage =
      mode === 'none'
        ? 'Back to Normal Vision (full original colors).'
        : `Previewing ${mode} colorblindness live — your exported files always stay full color!`;
    this.requestRender(false);
    this.emitUiChange();
  }

  public auditAllTextContrast(): TextContrastAuditItem[] {
    const textLayers = listVisibleTextLayers(this.doc);
    const items: TextContrastAuditItem[] = [];
    for (const layer of textLayers) {
      const backdropHex = this.sampleTextBackdropColor(layer.id);
      const item = evaluateTextLayerContrast(layer, backdropHex);
      if (item) items.push(item);
    }
    return items;
  }

  public autoFixTextLayerContrast(layerId: string): void {
    const layer = this.doc.layersById[layerId];
    if (!layer || layer.kind !== 'text' || !layer.text || isLayerLocked(layer)) return;
    const backdropHex = this.sampleTextBackdropColor(layerId);
    const audit = evaluateTextLayerContrast(layer, backdropHex);
    if (!audit) return;
    this.updateLayer(
      layerId,
      {
        text: {
          ...layer.text,
          fillColor: audit.suggestedFillColor,
          strokeColor: audit.suggestedStrokeColor,
          strokeWidth: Math.max(layer.text.strokeWidth ?? 0, 4),
        },
      },
      true,
      `Auto-Fixed Contrast on ${layer.name}`
    );
    this.statusMessage = `Boosted "${layer.name}" readability to ${audit.suggestedRatio.toFixed(1)}:1!`;
    this.emitUiChange();
  }

  public autoFixAllLowContrastText(): number {
    const audits = this.auditAllTextContrast().filter((a) => !a.wcag.aaNormal);
    if (audits.length === 0) return 0;
    this.commitDoc(`Fixed Contrast on ${audits.length} Text Layer${audits.length === 1 ? '' : 's'}`, (draft) => {
      for (const a of audits) {
        const l = draft.layersById[a.layerId];
        if (!l || l.kind !== 'text' || !l.text || isLayerLocked(l)) continue;
        l.text = {
          ...l.text,
          fillColor: a.suggestedFillColor,
          strokeColor: a.suggestedStrokeColor,
          strokeWidth: Math.max(l.text.strokeWidth ?? 0, 4),
        };
      }
    });
    for (const a of audits) this.compositor.invalidateLayer(a.layerId);
    this.statusMessage = `Auto-fixed readability on ${audits.length} low-contrast text layer${audits.length === 1 ? '' : 's'}!`;
    this.emitUiChange();
    return audits.length;
  }

  // --- Phase 8: 1-Click Macro / Recipe Recorder & Batch Replay ---

  public startMacroRecording(name?: string): void {
    const nextNum = (this.doc.savedMacros?.length ?? 0) + 1;
    this.macroRecording = true;
    this.recordingDraft = createEmptyMacroRecipe(name?.trim() || `My Recipe #${nextNum}`);
    this.statusMessage = 'Recording your edits into a reusable Macro Recipe — apply adjustments, filters, styles, swaps, or text!';
    this.emitUiChange();
  }

  public recordMacroStepIfActive(
    kind: MacroStepKind,
    label: string,
    params: Record<string, unknown>
  ): void {
    if (!this.macroRecording || !this.recordingDraft) return;
    const step = createMacroStep(kind, label, params);
    this.recordingDraft = {
      ...this.recordingDraft,
      steps: [...this.recordingDraft.steps, step],
    };
  }

  public updateRecordingDraftName(name: string): void {
    if (!this.recordingDraft) return;
    this.recordingDraft = { ...this.recordingDraft, name };
    this.emitUiChange();
  }

  public stopMacroRecording(saveToDoc = true): StudioMacroRecipe | null {
    const finished = this.recordingDraft;
    this.macroRecording = false;
    this.recordingDraft = null;
    if (finished && saveToDoc && finished.steps.length > 0) {
      this.saveMacroRecipe(finished);
      this.statusMessage = `Saved Macro Recipe "${finished.name}" (${finished.steps.length} steps)!`;
      this.emitUiChange();
      return finished;
    }
    this.statusMessage = finished && finished.steps.length === 0
      ? 'Stopped recording (no steps recorded yet).'
      : 'Stopped Macro recording.';
    this.emitUiChange();
    return finished;
  }

  public cancelMacroRecording(): void {
    this.macroRecording = false;
    this.recordingDraft = null;
    this.statusMessage = 'Cancelled Macro recording.';
    this.emitUiChange();
  }

  public saveMacroRecipe(recipe: StudioMacroRecipe): void {
    const cloned = JSON.parse(JSON.stringify(recipe)) as StudioMacroRecipe;
    const existing = this.doc.savedMacros ?? [];
    const idx = existing.findIndex((m) => m.id === cloned.id);
    const nextMacros =
      idx >= 0 ? existing.map((m, i) => (i === idx ? cloned : m)) : [cloned, ...existing];
    this.doc = { ...this.doc, savedMacros: nextMacros };
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  public deleteSavedMacro(recipeId: string): void {
    const existing = this.doc.savedMacros ?? [];
    if (!existing.some((m) => m.id === recipeId)) return;
    this.doc = { ...this.doc, savedMacros: existing.filter((m) => m.id !== recipeId) };
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.statusMessage = 'Deleted saved Macro Recipe.';
    this.emitUiChange();
  }

  private mutateRecipeSteps(
    recipeId: string | 'draft',
    mutator: (steps: MacroStep[]) => MacroStep[]
  ): void {
    if (recipeId === 'draft') {
      if (!this.recordingDraft) return;
      this.recordingDraft = {
        ...this.recordingDraft,
        steps: mutator([...this.recordingDraft.steps]),
      };
      this.emitUiChange();
      return;
    }
    const existing = this.doc.savedMacros ?? [];
    const target = existing.find((m) => m.id === recipeId);
    if (!target) return;
    const updated: StudioMacroRecipe = {
      ...target,
      steps: mutator([...target.steps]),
    };
    this.saveMacroRecipe(updated);
  }

  public addManualMacroStep(recipeId: string | 'draft', step: MacroStep): void {
    this.mutateRecipeSteps(recipeId, (steps) => [...steps, step]);
  }

  public updateMacroStep(
    recipeId: string | 'draft',
    stepId: string,
    patch: Partial<MacroStep>
  ): void {
    this.mutateRecipeSteps(recipeId, (steps) =>
      steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s))
    );
  }

  public moveMacroStep(
    recipeId: string | 'draft',
    stepId: string,
    direction: 'up' | 'down'
  ): void {
    this.mutateRecipeSteps(recipeId, (steps) => {
      const idx = steps.findIndex((s) => s.id === stepId);
      if (idx < 0) return steps;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= steps.length) return steps;
      const next = [...steps];
      const tmp = next[idx];
      next[idx] = next[swapIdx];
      next[swapIdx] = tmp;
      return next;
    });
  }

  public deleteMacroStep(recipeId: string | 'draft', stepId: string): void {
    this.mutateRecipeSteps(recipeId, (steps) => steps.filter((s) => s.id !== stepId));
  }

  public exportMacroRecipeFile(recipe: StudioMacroRecipe): void {
    const jsonText = serializeMacroRecipe(recipe);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const slug = (recipe.name || 'recipe').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'recipe';
    downloadBlob(blob, `${slug}.pigrecipe.json`);
    this.statusMessage = `Exported "${recipe.name}" as ${slug}.pigrecipe.json!`;
    this.emitUiChange();
  }

  public importMacroRecipeJson(jsonText: string): StudioMacroRecipe {
    const parsed = parseMacroRecipe(jsonText);
    // Ensure unique ID so importing twice never overwrites silently
    const unique: StudioMacroRecipe = { ...parsed, id: makeStudioId('macro') };
    this.saveMacroRecipe(unique);
    this.statusMessage = `Imported recipe "${unique.name}" (${unique.steps.length} steps)!`;
    this.emitUiChange();
    return unique;
  }

  public replayMacro(recipe: StudioMacroRecipe): number {
    let applied = 0;
    let lastCreated: string | null = null;
    this.commitDoc(`Replayed Recipe: ${recipe.name}`, (draft) => {
      const res = applyMacroToDocument(draft, recipe);
      applied = res.appliedSteps;
      lastCreated = res.lastCreatedLayerId;
    });
    if (lastCreated && this.doc.layersById[lastCreated]) {
      this.activeLayerId = lastCreated;
    }
    this.statusMessage = `Replayed "${recipe.name}" (${applied} step${applied === 1 ? '' : 's'}) in 1 click — Ctrl+Z undoes the whole recipe!`;
    this.emitUiChange();
    return applied;
  }

  public async batchApplyMacroToFiles(
    files: File[],
    recipe: StudioMacroRecipe,
    format: 'png' | 'jpeg' | 'webp' = 'png',
    quality = 0.92,
    onProgress?: (done: number, total: number, currentFile: string) => void
  ): Promise<number> {
    if (files.length === 0) return 0;
    const inputs: BatchPhotoInput[] = [];
    for (const file of files) {
      try {
        const img = await loadImageFromBlob(file);
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);
        inputs.push({ name: file.name, canvas: c });
      } catch {
        // Skip unreadable files gracefully
      }
    }
    if (inputs.length === 0) {
      this.statusMessage = 'Could not read any of the dropped photos — try PNG, JPG, or WebP!';
      this.emitUiChange();
      return 0;
    }

    const res = await runBatchMacroExport(
      inputs,
      recipe,
      (doc, tileStore, assetStore) => this.compositor.renderFullResolution(doc, tileStore, assetStore),
      { format, quality, onProgress }
    );
    const slug = (recipe.name || 'batch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'batch';
    downloadBlob(bytesToBlob(res.zipBytes, 'application/zip'), `${slug}-batch-${res.processedCount}-photos.zip`);
    this.statusMessage = `Batch-applied "${recipe.name}" to ${res.processedCount} photo${res.processedCount === 1 ? '' : 's'} & downloaded ZIP!`;
    this.emitUiChange();
    return res.processedCount;
  }

  // --- Phase 8: Multi-Ratio Social & Print Safe-Zone Overlays + Multi-Crop ZIP Pack ---

  public setSafeZoneOverlay(mode: SafeZoneOverlayId): void {
    if (this.doc.safeZoneOverlay === mode) return;
    this.doc = { ...this.doc, safeZoneOverlay: mode };
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    const preset = getMultiCropPreset(mode);
    this.statusMessage = preset
      ? `Safe-Zone Overlay ON: ${preset.name} (${preset.targetWidth}×${preset.targetHeight}px)`
      : 'Safe-Zone Overlay hidden.';
    this.emitUiChange();
  }

  public getMultiCropFocal(ratioId: MultiCropRatioId): MultiCropFocalPoint {
    return this.doc.multiCropFocals?.[ratioId] ?? getDefaultFocalPoint();
  }

  public setMultiCropFocal(
    ratioId: MultiCropRatioId,
    focal: MultiCropFocalPoint,
    commitHistory = false
  ): void {
    const clamped: MultiCropFocalPoint = {
      x: Math.max(0, Math.min(1, +focal.x.toFixed(4))),
      y: Math.max(0, Math.min(1, +focal.y.toFixed(4))),
    };
    const applyPatch = (draft: StudioDocument) => {
      draft.multiCropFocals = {
        ...(draft.multiCropFocals ?? {}),
        [ratioId]: clamped,
      };
    };
    if (commitHistory) {
      this.commitDoc(`Framed ${ratioId} Focal Point`, applyPatch);
    } else {
      const next = deepCloneDoc(this.doc);
      applyPatch(next);
      this.doc = next;
      this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    }
    this.emitUiChange();
  }

  public resetMultiCropFocals(): void {
    this.commitDoc('Reset All Multi-Crop Focal Points', (draft) => {
      draft.multiCropFocals = {};
    });
    this.statusMessage = 'Reset all social & print focal points back to center!';
    this.emitUiChange();
  }

  public setMultiCropModalOpen(open: boolean): void {
    this.multiCropModalOpen = open;
    this.emitUiChange();
  }

  public renderFullResolutionForExport(): HTMLCanvasElement {
    return this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
  }

  public async exportMultiCropPack(
    ratioIds: MultiCropRatioId[],
    format: 'png' | 'jpeg' | 'webp' = 'png',
    quality = 0.92
  ): Promise<number> {
    if (ratioIds.length === 0) return 0;
    const comp = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
    const res = await buildMultiCropZipPack({
      docName: this.doc.name || 'pigture-studio',
      ratioIds,
      focals: this.doc.multiCropFocals ?? {},
      format,
      quality,
      srcCanvas: comp,
    });
    const slug = (this.doc.name || 'pigture').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pigture';
    downloadBlob(
      bytesToBlob(res.zipBytes, 'application/zip'),
      `${slug}-multi-crop-pack-${res.entries.length}-ratios.zip`
    );
    this.statusMessage = `Exported ${res.entries.length} full-resolution social & print crops in 1 ZIP!`;
    this.emitUiChange();
    return res.entries.length;
  }

  // --- Command Palette Dispatcher ---

  public executeCommand(commandId: string): void {
    this.commandPaletteOpen = false;
    if (commandId.startsWith('adj.add.')) {
      const adjType = commandId.slice('adj.add.'.length) as AdjustmentConfig['type'];
      this.addAdjustmentLayer(adjType);
      this.setActiveInspectorTab('adjust');
      return;
    }
    if (commandId.startsWith('filter.add.')) {
      const kind = commandId.slice('filter.add.'.length) as SmartFilterKind;
      const active = this.getActiveLayer();
      const target =
        active && active.kind !== 'adjustment'
          ? active
          : Object.values(this.doc.layersById).find((l) => l.kind !== 'adjustment');
      if (target) {
        this.addSmartFilter(target.id, kind);
        this.setActiveInspectorTab('adjust');
      }
      return;
    }
    switch (commandId) {
      case 'doc.new':
        this.setNewDocModalOpen(true);
        return;
      case 'doc.new-4k':
        this.createNewDocument({
          name: '4K Ultra HD Master',
          width: 3840,
          height: 2160,
          dpi: 72,
          background: 'white',
          backgroundColor: '#FFFFFF',
          includeSample: true,
        });
        return;
      case 'doc.resize':
        this.setResizeCanvasModalOpen(true);
        return;
      case 'tool.crop':
        this.startCrop();
        return;
      case 'transform.free':
        this.startFreeTransform();
        return;
      case 'transform.perspective':
        this.setActiveLayerWarpMode('perspective');
        return;
      case 'transform.mesh-3x3':
        this.setActiveLayerWarpMode('mesh-3x3');
        return;
      case 'transform.mesh-4x4':
        this.setActiveLayerWarpMode('mesh-4x4');
        return;
      case 'transform.liquify':
        this.setLiquifyModalOpen(true);
        return;
      case 'transform.flip-h':
        this.flipActiveLayer('h');
        return;
      case 'transform.flip-v':
        this.flipActiveLayer('v');
        return;
      case 'transform.rotate-90-cw':
        this.rotateActiveLayer90('cw');
        return;
      case 'transform.rotate-90-ccw':
        this.rotateActiveLayer90('ccw');
        return;
      case 'layer.add-text':
        this.addLayerKind('text');
        return;
      case 'layer.add-shape':
        this.addLayerKind('vector');
        return;
      case 'layer.add-adjustment':
        this.addLayerKind('adjustment');
        return;
      case 'layer.add-fill':
        this.addLayerKind('fill');
        return;
      case 'layer.add-raster':
        this.addLayerKind('raster');
        return;
      case 'layer.add-group':
        this.addLayerKind('group');
        return;
      case 'layer.toggle-clip': {
        const active = this.getActiveLayer();
        if (active) this.toggleClippingMask(active.id);
        return;
      }
      case 'layer.blend-if': {
        const active = this.getActiveLayer();
        if (active) this.openBlendIfModal(active.id);
        return;
      }
      case 'layer.copy-style': {
        const active = this.getActiveLayer();
        if (active) this.copyLayerStyle(active.id);
        return;
      }
      case 'layer.paste-style': {
        const active = this.getActiveLayer();
        if (active) this.pasteLayerStyle(active.id);
        return;
      }
      case 'layer.clear-style': {
        const active = this.getActiveLayer();
        if (active) this.clearLayerStyles(active.id);
        return;
      }
      case 'mask.add-reveal': {
        const active = this.getActiveLayer();
        if (active) this.addLayerMask(active.id, 'reveal');
        return;
      }
      case 'mask.toggle-enabled': {
        const active = this.getActiveLayer();
        if (active) this.toggleLayerMaskEnabled(active.id);
        return;
      }
      case 'layer.flatten':
        this.flattenLayers();
        return;
      case 'selection.subject':
        void this.runSubjectSelect();
        return;
      case 'selection.all':
        this.selectAll();
        return;
      case 'selection.clear':
        this.clearSelection();
        return;
      case 'selection.invert':
        this.invertSelection();
        return;
      case 'tool.sel-magnetic':
        this.selectTool('sel-magnetic');
        return;
      case 'tool.sel-quick':
        this.selectTool('sel-quick');
        return;
      case 'selection.color-range':
        this.setColorRangeModalOpen(true);
        return;
      case 'selection.refine-edge':
        this.setRefineEdgeModalOpen(true);
        return;
      case 'selection.modify.expand':
        void this.modifySelection('expand', { radius: 6 });
        return;
      case 'selection.modify.contract':
        void this.modifySelection('contract', { radius: 6 });
        return;
      case 'selection.modify.border':
        void this.modifySelection('border', { radius: 8 });
        return;
      case 'selection.modify.smooth':
        void this.modifySelection('smooth', { radius: 4 });
        return;
      case 'selection.modify.feather':
        void this.modifySelection('feather', { radius: 8 });
        return;
      case 'selection.grow':
        void this.modifySelection('grow', { tolerance: this.wandTolerance });
        return;
      case 'selection.similar':
        void this.modifySelection('similar', { tolerance: this.wandTolerance });
        return;
      case 'selection.transform':
        this.startSelectionTransform();
        return;
      case 'selection.save-channel':
        this.saveSelectionChannel();
        return;
      case 'mask.from-selection':
        this.applySelectionToLayerMask();
        return;
      case 'view.mode-toggle':
        this.toggleWorkspaceMode();
        return;
      case 'view.fullscreen':
        this.setFullscreenFocus(!this.fullscreenFocus);
        return;
      case 'view.split-before-after':
        this.toggleSplitBeforeAfter();
        return;
      case 'view.fit':
        this.fitToViewport();
        return;
      case 'view.zoom-100':
        this.setZoom(1);
        return;
      case 'view.zoom-pixel-grid':
        this.setZoom(8);
        return;
      case 'view.grid':
        this.toggleGrid();
        return;
      case 'view.rulers':
        this.toggleRulers();
        return;
      case 'view.snapping':
        this.toggleSnapEnabled();
        return;
      case 'guides.clear':
        this.clearGuides();
        return;
      case 'tool.vec-pen':
        this.selectTool('vec-pen');
        return;
      case 'tool.direct-select':
        this.selectTool('direct-select');
        return;
      case 'vector.convert-to-path':
        this.convertActiveShapeToPath();
        return;
      case 'vector.boolean-union':
        this.runPathBooleanOp('union');
        return;
      case 'vector.boolean-subtract':
        this.runPathBooleanOp('subtract');
        return;
      case 'vector.boolean-intersect':
        this.runPathBooleanOp('intersect');
        return;
      case 'vector.boolean-exclude':
        this.runPathBooleanOp('exclude');
        return;
      case 'text.to-outlines':
        this.convertActiveTextToOutlines();
        return;
      case 'align.center-h':
        this.alignLayers('center-h', 'active');
        return;
      case 'align.middle-v':
        this.alignLayers('middle-v', 'active');
        return;
      case 'align.distribute-h':
        this.distributeLayers('horizontal');
        return;
      case 'align.distribute-v':
        this.distributeLayers('vertical');
        return;
      case 'looks.save-a':
        this.saveLookSnapshot('A');
        return;
      case 'looks.save-b':
        this.saveLookSnapshot('B');
        return;
      case 'looks.save-c':
        this.saveLookSnapshot('C');
        return;
      case 'history.undo':
        this.undo();
        return;
      case 'history.redo':
        this.redo();
        return;
      case 'export.pro-modal':
        this.setProExportModalOpen(true);
        return;
      case 'export.png':
        void this.exportFormat('png');
        return;
      case 'export.jpeg':
        void this.exportFormat('jpeg');
        return;
      case 'export.webp':
        void this.exportFormat('webp');
        return;
      case 'export.psd':
        void this.exportFormat('psd');
        return;
      case 'export.tiff':
        void this.exportFormat('tiff');
        return;
      case 'export.pdf':
        void this.exportFormat('pdf');
        return;
      case 'project.save':
        void this.saveProjectPig({ saveAs: false });
        return;
      case 'project.save-as':
        void this.saveProjectPig({ saveAs: true });
        return;
      case 'project.save-json':
        this.saveProjectJson();
        return;
      case 'project.open':
        void this.openLocalProjectPicker();
        return;
      case 'tool.brush':
        this.selectTool('brush');
        return;
      case 'tool.eraser':
        this.selectTool('eraser');
        return;
      case 'tool.clone-stamp':
        this.selectTool('clone-stamp');
        return;
      case 'tool.spot-heal':
        this.selectTool('spot-heal');
        return;
      case 'tool.dodge-burn':
        this.selectTool('dodge-burn');
        return;
      case 'tool.smudge-blur':
        this.selectTool('smudge-blur');
        return;
      case 'tool.paint-bucket':
        this.selectTool('paint-bucket');
        return;
      case 'tool.gradient':
        this.selectTool('gradient');
        return;
      case 'tool.eyedropper':
        this.selectTool('eyedropper');
        return;
      case 'brush.gradient-editor':
        this.setGradientModalOpen(true);
        return;
      case 'brush.custom-tip-from-selection':
        this.createCustomBrushFromSelection();
        return;
      case 'brush.symmetry-mandala':
        this.updateSymmetry({ mode: 'mandala', spokes: 6, showGuides: true });
        this.selectTool('brush');
        return;
      case 'retouch.content-aware-fill':
        void this.runContentAwareFill();
        return;
      case 'wrap.toggle':
        this.setActiveInspectorTab('wrap');
        this.setSeamlessWrapEnabled(!this.doc.seamlessWrap.enabled);
        return;
      case 'wrap.auto-repair':
        this.setActiveInspectorTab('wrap');
        void this.runAutoSeamRepair();
        return;
      case 'superpowers.extract-palette':
        this.setActiveInspectorTab('color-intel');
        void this.extractPalette(6);
        return;
      case 'superpowers.cvd-deuteranopia':
        this.setActiveInspectorTab('color-intel');
        this.setColorProofing('deuteranopia');
        return;
      case 'superpowers.cvd-reset':
        this.setColorProofing('none');
        return;
      case 'superpowers.macros':
        this.setActiveInspectorTab('macros');
        return;
      case 'superpowers.safe-zones-reels':
        this.setSafeZoneOverlay(this.doc.safeZoneOverlay === 'reels-9x16' ? 'none' : 'reels-9x16');
        return;
      case 'superpowers.multi-crop':
        this.setMultiCropModalOpen(true);
        return;
      default:
        this.emitUiChange();
    }
  }

  public dispose(): void {
    if (this.seamRefreshTimer) {
      clearTimeout(this.seamRefreshTimer);
      this.seamRefreshTimer = null;
    }
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.recoverySaver.cancel();
    this.workerClient.dispose();
    this.compositor.dispose();
    this.listeners.clear();
    this.overlayListeners.clear();
  }
}

export function useStudioSnapshot(engine: StudioEngine): StudioUISnapshot {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
}
