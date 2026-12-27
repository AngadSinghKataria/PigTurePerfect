import type { AssetStore, TileStore } from '../tileStore';
import type { Rect, StudioDocument } from '../types';

export interface SplitBeforeAfterOptions {
  enabled: boolean;
  splitRatio: number; // 0..1 viewport/document split position
  compareSnapshotId?: 'original' | 'A' | 'B' | 'C';
  compareDoc?: StudioDocument; // resolved snapshot doc when comparing A/B/C
}

export interface RenderOptions {
  targetCanvas: HTMLCanvasElement;
  doc: StudioDocument;
  tileStore: TileStore;
  assetStore: AssetStore;
  viewport: {
    zoom: number;
    panX: number;
    panY: number;
    dpr: number;
    interactiveProxy: boolean;
  };
  splitBeforeAfter?: SplitBeforeAfterOptions;
  showMaskOverlay?: { layerId: string };
  dirtyRect?: Rect;
}

export interface StudioCompositor {
  readonly backend: 'webgl2' | 'canvas2d';
  readonly maxTextureSize: number;
  renderViewport(opts: RenderOptions): void;
  renderFullResolution(
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore
  ): HTMLCanvasElement;
  renderSingleLayerFullRes(
    layerId: string,
    doc: StudioDocument,
    tileStore: TileStore,
    assetStore: AssetStore
  ): HTMLCanvasElement;
  invalidateLayer(layerId: string): void;
  dispose(): void;
}
