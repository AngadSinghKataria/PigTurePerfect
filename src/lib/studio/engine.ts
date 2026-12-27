import { useSyncExternalStore } from 'react';
import { bytesToBlob, canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import {
  canvasToBitmap,
  encodePdfFromDataUrl,
  encodePsd,
  encodeTiff,
  type PsdLayerInput,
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
import { createSampleCanvas } from '@/lib/sampleImages';
import {
  clampZoom,
  fitDocumentToViewport,
  stepZoom,
  zoomAtScreenPoint,
  type CameraState,
} from './camera';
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
import { registerPhase1Defaults } from './registries';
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
  makeStudioId,
  type BlendIfConfig,
  type BlendMode27,
  type CanvasAnchor,
  type CropStraightenDraft,
  type InspectorTabId,
  type LayerColorTag,
  type LayerKind,
  type LayerLockFlags,
  type LayerStylesConfig,
  type SavedSelectionChannel,
  type SelectionTransformDraft,
  type StudioDocument,
  type StudioLayerNode,
  type ToolId,
  type WorkspaceMode,
} from './types';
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
    seamlessWrap: { enabled: false, previewMode: 'grid' },
    colorProofing: 'none',
    safeZoneOverlay: 'none',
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

  constructor(preferWebGL2 = true) {
    registerPhase1Defaults();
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
    this.doc = next;
    this.magneticEdgeMap = null;
    this.renderNow(false);
    const thumb = this.captureThumbnail();
    this.history.push(label, prev, next, tileDiffs, thumb);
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
      const layer = this.getActiveLayer();
      if (
        layer &&
        layer.kind !== 'group' &&
        layer.kind !== 'adjustment' &&
        layer.transform.warpMode === 'none'
      ) {
        this.setActiveLayerWarpMode('perspective');
      }
    }
    if (tool === 'sel-magnetic') {
      void this.ensureMagneticEdgeMap();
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
    this.statusMessage = `Applied "${preset.label}" effect to "${layer.name}"!`;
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
    if (!this.dragStartDoc) return;
    const prev = this.dragStartDoc;
    this.dragStartDoc = null;
    this.renderNow(false);
    this.history.push(this.dragLabel || 'Transformed Layer', prev, deepCloneDoc(this.doc), [], this.captureThumbnail());
    this.recoverySaver.schedule(this.doc, this.tileStore, this.assetStore);
    this.emitUiChange();
  }

  // --- Phase 7: Free Transform, 60fps Mesh Warp & GPU Liquify ---

  public startFreeTransform(layerId?: string): void {
    const layer = layerId ? this.doc.layersById[layerId] : this.getActiveLayer();
    if (!layer || layer.kind === 'group' || layer.kind === 'adjustment') {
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
    const layer = this.getActiveLayer();
    if (!layer || layer.kind === 'group' || layer.kind === 'adjustment' || isPositionLocked(layer)) return;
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
    const layer = this.getActiveLayer();
    if (!layer || layer.kind === 'group' || layer.kind === 'adjustment' || isPositionLocked(layer)) return;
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
      const layer = this.getActiveLayer();
      if (!layer || layer.kind === 'group' || layer.kind === 'adjustment') {
        this.statusMessage = 'Select a photo, shape, text, or paint layer first to open Liquify Studio!';
        this.emitUiChange();
        return;
      }
      if (isPixelsLocked(layer)) {
        this.statusMessage = `"${layer.name}" has locked pixels — unlock it first to Liquify!`;
        this.emitUiChange();
        return;
      }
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
    this.activeLayerId = this.doc.rootOrder[this.doc.rootOrder.length - 1] ?? null;
    this.recoveryMeta = null;
    this.fitToViewport();
    this.renderNow(false);
    this.history.init(this.doc, this.captureThumbnail());
    this.statusMessage = `Restored "${this.doc.name}" from automatic crash recovery!`;
    this.emitUiChange();
  }

  public async dismissRecovery(): Promise<void> {
    this.recoveryMeta = null;
    await clearRecoverySnapshot();
    this.emitUiChange();
  }

  // --- Exports & Project Save / Load (.pigture.json v1 & v2 compatible) ---

  public async exportFormat(fmt: 'png' | 'jpeg' | 'webp' | 'psd' | 'tiff' | 'pdf'): Promise<void> {
    const comp = this.compositor.renderFullResolution(this.doc, this.tileStore, this.assetStore);
    const slug = (this.doc.name || 'pigture-studio').toLowerCase().replace(/[^a-z0-9]+/g, '-');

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
      const flatIds = flattenLayerIdsBottomToTop(this.doc);
      const psdLayers: PsdLayerInput[] = flatIds
        .map((id) => this.doc.layersById[id])
        .filter((l): l is StudioLayerNode => Boolean(l && l.kind !== 'adjustment'))
        .map((l) => {
          const single = this.compositor.renderSingleLayerFullRes(l.id, this.doc, this.tileStore, this.assetStore);
          return {
            name: l.name,
            bitmap: canvasToBitmap(single),
            opacity: l.opacity / 100,
            hidden: !l.visible,
            blendMode: BLEND_MODE_META.find((b) => b.value === l.blendMode)?.psdName ?? 'normal',
          };
        });
      const bytes = encodePsd(this.doc.width, this.doc.height, canvasToBitmap(comp), psdLayers);
      downloadBlob(bytesToBlob(bytes, 'image/vnd.adobe.photoshop'), `${slug}-layered.psd`);
    }
    this.statusMessage = `Saved ${fmt.toUpperCase()} (${this.doc.width}×${this.doc.height}px) right to your device!`;
    this.emitUiChange();
  }

  public serializeProjectJsonString(): string {
    const encodeRawBitmap = (bmp: RawBitmap): { width: number; height: number; rgbaBase64: string } => {
      let binary = '';
      const bytes = bmp.data;
      const chunk = 8192;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return { width: bmp.width, height: bmp.height, rgbaBase64: btoa(binary) };
    };

    const assets: Record<string, string | { width: number; height: number; rgbaBase64: string }> = {};
    for (const id of this.assetStore.listIds()) {
      const entry = this.assetStore.get(id);
      if (entry?.canvas) {
        assets[id] = entry.canvas.toDataURL('image/png');
      } else if (entry?.bitmap) {
        assets[id] = encodeRawBitmap(entry.bitmap);
      }
    }

    const tileLayers: Record<string, string | { width: number; height: number; rgbaBase64: string }> = {};
    const canUseCanvas = typeof document !== 'undefined';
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
        if (canUseCanvas) {
          const c = document.createElement('canvas');
          c.width = bmp.width;
          c.height = bmp.height;
          c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bmp.data), bmp.width, bmp.height), 0, 0);
          tileLayers[layer.mask.tileLayerId] = c.toDataURL('image/png');
        } else {
          tileLayers[layer.mask.tileLayerId] = encodeRawBitmap(bmp);
        }
      }
      if (layer.tileLayerId) {
        const bmp = this.tileStore.extractRegion(layer.tileLayerId, 0, 0, this.doc.width, this.doc.height);
        if (canUseCanvas) {
          const c = document.createElement('canvas');
          c.width = bmp.width;
          c.height = bmp.height;
          c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bmp.data), bmp.width, bmp.height), 0, 0);
          tileLayers[layer.tileLayerId] = c.toDataURL('image/png');
        } else {
          tileLayers[layer.tileLayerId] = encodeRawBitmap(bmp);
        }
      }
    }

    const payload = {
      version: 2,
      app: 'PigTure Studio Pro',
      doc: this.doc,
      assets,
      tileLayers,
    };
    return JSON.stringify(payload);
  }

  public saveProjectJson(): void {
    const json = this.serializeProjectJsonString();
    const blob = new Blob([json], { type: 'application/json' });
    downloadBlob(blob, `${(this.doc.name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pigture.json`);
    this.statusMessage = 'Saved your editable project (.pigture.json)!';
    this.emitUiChange();
  }

  public async deserializeProjectJsonString(jsonText: string, fallbackName = 'project'): Promise<void> {
    const parsed = JSON.parse(jsonText);
    const decodeRawBitmap = (raw: { width: number; height: number; rgbaBase64: string }): RawBitmap => {
      const bin = atob(raw.rgbaBase64);
      const data = new Uint8ClampedArray(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      return { width: raw.width, height: raw.height, data };
    };
    const loadDataUrl = (url?: string): Promise<HTMLCanvasElement | undefined> =>
      url && typeof Image !== 'undefined' && typeof document !== 'undefined'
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
      for (const [id, entry] of Object.entries<unknown>(parsed.assets ?? {})) {
        if (typeof entry === 'string') {
          const c = await loadDataUrl(entry);
          if (c) this.assetStore.registerCanvas(id, c);
        } else if (entry && typeof entry === 'object' && 'rgbaBase64' in entry) {
          this.assetStore.registerBitmap(
            id,
            decodeRawBitmap(entry as { width: number; height: number; rgbaBase64: string })
          );
        }
      }
      for (const [tlId, entry] of Object.entries<unknown>(parsed.tileLayers ?? {})) {
        if (typeof entry === 'string') {
          const c = await loadDataUrl(entry);
          if (c) {
            const bmp = canvasToBitmap(c);
            this.tileStore.importBitmap(tlId, bmp.width, bmp.height, bmp.data, true);
          }
        } else if (entry && typeof entry === 'object' && 'rgbaBase64' in entry) {
          const bmp = decodeRawBitmap(entry as { width: number; height: number; rgbaBase64: string });
          this.tileStore.importBitmap(tlId, bmp.width, bmp.height, bmp.data, true);
        }
      }
      const loadedDoc = parsed.doc as StudioDocument;
      for (const layer of Object.values(loadedDoc.layersById ?? {})) {
        if (layer.transform) {
          layer.transform.pivotX = layer.transform.pivotX ?? 0.5;
          layer.transform.pivotY = layer.transform.pivotY ?? 0.5;
          layer.transform.skewX = layer.transform.skewX ?? 0;
          layer.transform.skewY = layer.transform.skewY ?? 0;
          layer.transform.warpMode = layer.transform.warpMode ?? 'none';
        }
      }
      this.doc = loadedDoc;
    } else if (Array.isArray(parsed.layers)) {
      // Backward compatibility for legacy v1 .pigture.json!
      const w = parsed.width ?? 900;
      const h = parsed.height ?? 600;
      const nextDoc = createEmptyDocument({ name: fallbackName.replace(/\.json$/i, ''), width: w, height: h });
      for (const raw of parsed.layers) {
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
    this.statusMessage = `Reloaded "${fallbackName}" (${this.doc.width}×${this.doc.height}px)!`;
    this.emitUiChange();
  }

  public async loadProjectJson(file: File): Promise<void> {
    await this.deserializeProjectJsonString(await file.text(), file.name);
  }

  // --- Command Palette Dispatcher ---

  public executeCommand(commandId: string): void {
    this.commandPaletteOpen = false;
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
        this.saveProjectJson();
        return;
      default:
        this.emitUiChange();
    }
  }

  public dispose(): void {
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
