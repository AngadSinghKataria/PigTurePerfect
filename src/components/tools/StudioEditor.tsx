import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Layers,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Copy,
  ArrowUp,
  ArrowDown,
  Undo2,
  Redo2,
  Download,
  ZoomIn,
  ZoomOut,
  Grid,
  Move,
  Square,
  Circle,
  Lasso,
  PenTool,
  Wand2,
  Sparkles,
  Paintbrush,
  Upload,
  Save,
  FolderOpen,
  FlipHorizontal,
  FlipVertical,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import { createSampleCanvas } from '@/lib/sampleImages';
import {
  bitmapToCanvas,
  canvasToBitmap,
  encodePdfFromDataUrl,
  encodePsd,
  encodeTiff,
  type PsdLayerInput,
} from '@/lib/engines/formats';
import { warpPerspective, type Point2D } from '@/lib/engines/homography';
import {
  buildBezierSelection,
  buildEllipseSelection,
  buildMagicWandSelection,
  buildPolygonSelection,
  buildRectSelection,
  buildAiSubjectSelection,
  combineSelections,
  createFullSelection,
  drawMarchingAnts,
  featherSelection,
  hasActiveSelection,
  invertSelection,
  type SelectionCombineMode,
  type SelectionMask,
} from '@/lib/engines/selection';

export type StudioBlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'color-dodge'
  | 'color-burn'
  | 'darken'
  | 'lighten'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

const BLEND_MODES: Array<{ value: StudioBlendMode; label: string; psd: string }> = [
  { value: 'source-over', label: 'Normal', psd: 'normal' },
  { value: 'multiply', label: 'Multiply', psd: 'multiply' },
  { value: 'screen', label: 'Screen', psd: 'screen' },
  { value: 'overlay', label: 'Overlay', psd: 'overlay' },
  { value: 'soft-light', label: 'Soft Light', psd: 'soft light' },
  { value: 'hard-light', label: 'Hard Light', psd: 'hard light' },
  { value: 'color-dodge', label: 'Color Dodge', psd: 'color dodge' },
  { value: 'color-burn', label: 'Color Burn', psd: 'color burn' },
  { value: 'darken', label: 'Darken', psd: 'darken' },
  { value: 'lighten', label: 'Lighten', psd: 'lighten' },
  { value: 'difference', label: 'Difference', psd: 'difference' },
  { value: 'exclusion', label: 'Exclusion', psd: 'exclusion' },
  { value: 'hue', label: 'Hue', psd: 'hue' },
  { value: 'saturation', label: 'Saturation', psd: 'saturation' },
  { value: 'color', label: 'Color', psd: 'color' },
  { value: 'luminosity', label: 'Luminosity', psd: 'luminosity' },
];

type LayerKind = 'image' | 'adjustment' | 'shape' | 'text' | 'pattern';
type VectorMaskKind = 'none' | 'circle' | 'rounded' | 'star' | 'pig';
type StudioTool =
  | 'move'
  | 'perspective'
  | 'mask-paint'
  | 'sel-rect'
  | 'sel-ellipse'
  | 'sel-lasso'
  | 'sel-poly'
  | 'sel-pen'
  | 'sel-wand';

interface StudioLayer {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..100
  blendMode: StudioBlendMode;

  // Transform (non-destructive!)
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  skewX: number;
  skewY: number;
  flipH: boolean;
  flipV: boolean;
  // Optional 4-corner normalized warp pins [TL, TR, BR, BL]
  warpEnabled?: boolean;
  warpPins?: [Point2D, Point2D, Point2D, Point2D];

  // Preserved original full-resolution bitmap source for Image layers
  sourceCanvas?: HTMLCanvasElement;
  // Non-destructive pixel layer mask (grayscale white=reveal, black=hide)
  maskCanvas?: HTMLCanvasElement;
  vectorMask: VectorMaskKind;

  // Adjustment params
  adjBrightness?: number; // 50..150
  adjContrast?: number; // 50..150
  adjSaturation?: number; // 0..200
  adjHue?: number; // -180..180
  adjBlur?: number; // 0..12

  // Shape params
  shapeType?: 'rect' | 'circle' | 'star' | 'speech' | 'pig';
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  width?: number;
  height?: number;

  // Text params
  text?: string;
  fontSize?: number;
  fontFamily?: string;

  // Pattern params
  patternType?: 'solid' | 'polka' | 'stripes' | 'gradient';
  patternColor2?: string;
}

const DOC_W = 900;
const DOC_H = 600;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function cloneCanvas(c?: HTMLCanvasElement): HTMLCanvasElement | undefined {
  if (!c) return undefined;
  const out = document.createElement('canvas');
  out.width = c.width;
  out.height = c.height;
  out.getContext('2d')!.drawImage(c, 0, 0);
  return out;
}

function cloneLayers(list: StudioLayer[]): StudioLayer[] {
  return list.map((l) => ({
    ...l,
    warpPins: l.warpPins ? (l.warpPins.map((p) => ({ ...p })) as [Point2D, Point2D, Point2D, Point2D]) : undefined,
    // Source canvas is immutable (non-destructive!), only clone maskCanvas for history snapshots
    maskCanvas: cloneCanvas(l.maskCanvas),
  }));
}

export const StudioEditor: React.FC = () => {
  const [layers, setLayers] = useState<StudioLayer[]>([]);
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<StudioTool>('move');

  // Selection state
  const [selection, setSelection] = useState<SelectionMask | null>(null);
  const [selCombine, setSelCombine] = useState<SelectionCombineMode>('replace');
  const [wandTolerance, setWandTolerance] = useState(32);
  const [wandContiguous, setWandContiguous] = useState(true);
  const [selFeather, setSelFeather] = useState(0);
  const [polyPoints, setPolyPoints] = useState<Array<{ x: number; y: number }>>([]);

  // Mask brush state
  const [maskBrushVal, setMaskBrushVal] = useState<0 | 128 | 255>(0); // black=hide, gray=semi, white=reveal
  const [maskBrushSize, setMaskBrushSize] = useState(36);
  const [showMaskOverlay, setShowMaskOverlay] = useState(false);

  // Viewport & History
  const [zoom, setZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(false);
  const [showBefore, setShowBefore] = useState(false);
  const [status, setStatus] = useState('PigTure Studio is ready! Add photos, text, shapes, or pick a tool on the left.');
  const [subjectBusy, setSubjectBusy] = useState(false);

  const historyRef = useRef<StudioLayer[][]>([]);
  const historyIdxRef = useRef(-1);
  const [historyTick, setHistoryTick] = useState(0);

  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const antsCanvasRef = useRef<HTMLCanvasElement>(null);
  const compositeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef<{
    type: 'move' | 'warp-pin' | 'sel-drag' | 'lasso' | 'mask-paint';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    pinIdx?: number;
    points?: Array<{ x: number; y: number }>;
  } | null>(null);

  const pushSnapshot = useCallback((nextLayers: StudioLayer[]) => {
    const sliced = historyRef.current.slice(0, historyIdxRef.current + 1);
    sliced.push(cloneLayers(nextLayers));
    if (sliced.length > 20) sliced.shift();
    historyRef.current = sliced;
    historyIdxRef.current = sliced.length - 1;
    setHistoryTick((t) => t + 1);
  }, []);

  const commitLayers = useCallback(
    (updater: (prev: StudioLayer[]) => StudioLayer[], recordHistory = true) => {
      setLayers((prev) => {
        const next = updater(prev);
        if (recordHistory) pushSnapshot(next);
        return next;
      });
    },
    [pushSnapshot]
  );

  const createImageLayer = useCallback((src: HTMLCanvasElement, name: string): StudioLayer => {
    const fit = Math.min(DOC_W / src.width, DOC_H / src.height, 1);
    return {
      id: makeId('img'),
      name,
      kind: 'image',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: DOC_W / 2,
      y: DOC_H / 2,
      scaleX: fit,
      scaleY: fit,
      rotation: 0,
      skewX: 0,
      skewY: 0,
      flipH: false,
      flipV: false,
      vectorMask: 'none',
      warpEnabled: false,
      warpPins: [
        { x: 0.08, y: 0.08 },
        { x: 0.92, y: 0.08 },
        { x: 0.92, y: 0.92 },
        { x: 0.08, y: 0.92 },
      ],
      sourceCanvas: src,
    };
  }, []);

  // Load initial sample document or pending image from Home
  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const sample = createSampleCanvas('barn-portrait', DOC_W, DOC_H);
    const baseLayer = createImageLayer(sample, 'Barn Portrait (Source)');
    const textLayer: StudioLayer = {
      id: makeId('txt'),
      name: 'Comic Title',
      kind: 'text',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: DOC_W / 2,
      y: 74,
      scaleX: 1,
      scaleY: 1,
      rotation: -2,
      skewX: 0,
      skewY: 0,
      flipH: false,
      flipV: false,
      vectorMask: 'none',
      text: 'PIGTURE STUDIO!',
      fontSize: 54,
      fontFamily: 'Fredoka',
      fillColor: '#FFD23F',
      strokeColor: '#3B1F16',
      strokeWidth: 7,
    };
    const init = [baseLayer, textLayer];
    setLayers(init);
    setActiveLayerId(baseLayer.id);
    pushSnapshot(init);
  }, [createImageLayer, pushSnapshot]);

  usePendingImage((c, name) => {
    const layer = createImageLayer(c, name);
    commitLayers((prev) => [...prev, layer]);
    setActiveLayerId(layer.id);
    setStatus(`Added "${name}" as its own layer — your original stays safe!`);
  });

  const activeLayer = layers.find((l) => l.id === activeLayerId) ?? layers[layers.length - 1] ?? null;

  // Render a single layer into an offscreen DOC_W x DOC_H canvas (used both for live composite and Layered PSD export!)
  const renderSingleLayerCanvas = useCallback((layer: StudioLayer): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = DOC_W;
    c.height = DOC_H;
    const ctx = c.getContext('2d')!;

    ctx.save();
    // Apply Vector Clipping Mask first
    if (layer.vectorMask !== 'none') {
      ctx.beginPath();
      const cx = DOC_W / 2;
      const cy = DOC_H / 2;
      const r = Math.min(DOC_W, DOC_H) * 0.42;
      if (layer.vectorMask === 'circle') {
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (layer.vectorMask === 'rounded') {
        ctx.roundRect(cx - r * 1.2, cy - r * 0.85, r * 2.4, r * 1.7, 48);
      } else if (layer.vectorMask === 'star') {
        for (let i = 0; i < 10; i++) {
          const rad = i % 2 === 0 ? r : r * 0.45;
          const ang = (i * Math.PI) / 5 - Math.PI / 2;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else if (layer.vectorMask === 'pig') {
        ctx.ellipse(cx, cy + 10, r * 1.08, r * 0.9, 0, 0, Math.PI * 2);
      }
      ctx.clip();
    }

    if (layer.kind === 'image' && layer.sourceCanvas) {
      if (layer.warpEnabled && layer.warpPins) {
        // Real 4-corner projective homography warp right on the layer!
        const src = layer.sourceCanvas;
        const small = document.createElement('canvas');
        const sw = Math.min(src.width, 600);
        const sh = Math.round((src.height / src.width) * sw);
        small.width = sw;
        small.height = sh;
        small.getContext('2d')!.drawImage(src, 0, 0, sw, sh);
        const bmp = canvasToBitmap(small);
        const rectQ: [Point2D, Point2D, Point2D, Point2D] = [
          { x: 0, y: 0 },
          { x: sw - 1, y: 0 },
          { x: sw - 1, y: sh - 1 },
          { x: 0, y: sh - 1 },
        ];
        const dstQ = layer.warpPins.map((p) => ({ x: p.x * DOC_W, y: p.y * DOC_H })) as [Point2D, Point2D, Point2D, Point2D];
        const warped = warpPerspective(bmp, rectQ, dstQ, DOC_W, DOC_H, 'bilinear');
        ctx.drawImage(bitmapToCanvas(warped), 0, 0);
      } else {
        ctx.translate(layer.x, layer.y);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        ctx.transform(1, layer.skewY / 100, layer.skewX / 100, 1, 0, 0);
        ctx.scale((layer.flipH ? -1 : 1) * layer.scaleX, (layer.flipV ? -1 : 1) * layer.scaleY);
        ctx.drawImage(layer.sourceCanvas, -layer.sourceCanvas.width / 2, -layer.sourceCanvas.height / 2);
      }
    } else if (layer.kind === 'pattern') {
      const pType = layer.patternType ?? 'polka';
      const c1 = layer.fillColor ?? '#FFB8D9';
      const c2 = layer.patternColor2 ?? '#FFD23F';
      if (pType === 'solid') {
        ctx.fillStyle = c1;
        ctx.fillRect(0, 0, DOC_W, DOC_H);
      } else if (pType === 'gradient') {
        const g = ctx.createLinearGradient(0, 0, DOC_W, DOC_H);
        g.addColorStop(0, c1);
        g.addColorStop(1, c2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, DOC_W, DOC_H);
      } else if (pType === 'polka') {
        ctx.fillStyle = c1;
        ctx.fillRect(0, 0, DOC_W, DOC_H);
        ctx.fillStyle = c2;
        for (let y = 0; y < DOC_H + 40; y += 44) {
          for (let x = 0; x < DOC_W + 40; x += 44) {
            ctx.beginPath();
            ctx.arc(x + ((y / 44) % 2 === 0 ? 0 : 22), y, 10, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = c1;
        ctx.fillRect(0, 0, DOC_W, DOC_H);
        ctx.fillStyle = c2;
        for (let x = -DOC_H; x < DOC_W + DOC_H; x += 36) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x + 16, 0);
          ctx.lineTo(x + 16 + DOC_H, DOC_H);
          ctx.lineTo(x + DOC_H, DOC_H);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (layer.kind === 'shape') {
      ctx.translate(layer.x, layer.y);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.scale((layer.flipH ? -1 : 1) * layer.scaleX, (layer.flipV ? -1 : 1) * layer.scaleY);
      const sw = layer.width ?? 180;
      const sh = layer.height ?? 140;
      ctx.fillStyle = layer.fillColor ?? '#FF85B3';
      ctx.strokeStyle = layer.strokeColor ?? '#3B1F16';
      ctx.lineWidth = layer.strokeWidth ?? 5;
      ctx.beginPath();
      if (layer.shapeType === 'circle') {
        ctx.ellipse(0, 0, sw / 2, sh / 2, 0, 0, Math.PI * 2);
      } else if (layer.shapeType === 'star') {
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? sw / 2 : sw / 4.2;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
      } else if (layer.shapeType === 'speech') {
        ctx.roundRect(-sw / 2, -sh / 2, sw, sh * 0.78, 22);
        ctx.moveTo(-sw * 0.18, sh * 0.28);
        ctx.lineTo(-sw * 0.34, sh * 0.52);
        ctx.lineTo(0, sh * 0.28);
      } else if (layer.shapeType === 'pig') {
        ctx.ellipse(0, 0, sw * 0.45, sh * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3B1F16';
        ctx.beginPath();
        ctx.ellipse(-sw * 0.15, 0, sw * 0.08, sh * 0.13, 0, 0, Math.PI * 2);
        ctx.ellipse(sw * 0.15, 0, sw * 0.08, sh * 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return applyPixelMaskToLayer(c, layer.maskCanvas);
      } else {
        ctx.roundRect(-sw / 2, -sh / 2, sw, sh, 16);
      }
      ctx.fill();
      if ((layer.strokeWidth ?? 5) > 0) ctx.stroke();
    } else if (layer.kind === 'text') {
      ctx.translate(layer.x, layer.y);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.scale((layer.flipH ? -1 : 1) * layer.scaleX, (layer.flipV ? -1 : 1) * layer.scaleY);
      ctx.font = `800 ${layer.fontSize ?? 52}px "${layer.fontFamily ?? 'Fredoka'}", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      if ((layer.strokeWidth ?? 6) > 0) {
        ctx.lineWidth = layer.strokeWidth ?? 6;
        ctx.strokeStyle = layer.strokeColor ?? '#3B1F16';
        ctx.strokeText(layer.text ?? 'Oink!', 0, 0);
      }
      ctx.fillStyle = layer.fillColor ?? '#FFD23F';
      ctx.fillText(layer.text ?? 'Oink!', 0, 0);
    }

    ctx.restore();
    return applyPixelMaskToLayer(c, layer.maskCanvas);
  }, []);

  function applyPixelMaskToLayer(layerCanvas: HTMLCanvasElement, maskCanvas?: HTMLCanvasElement): HTMLCanvasElement {
    if (!maskCanvas) return layerCanvas;
    const lctx = layerCanvas.getContext('2d')!;
    const lImg = lctx.getImageData(0, 0, DOC_W, DOC_H);
    const mImg = maskCanvas.getContext('2d')!.getImageData(0, 0, DOC_W, DOC_H).data;
    const d = lImg.data;
    for (let i = 0; i < d.length; i += 4) {
      // Mask brightness (R channel) modulates layer alpha non-destructively!
      d[i + 3] = Math.round((d[i + 3] * mImg[i]) / 255);
    }
    lctx.putImageData(lImg, 0, 0);
    return layerCanvas;
  }

  // Render full composited document
  const renderComposite = useCallback(() => {
    const comp = document.createElement('canvas');
    comp.width = DOC_W;
    comp.height = DOC_H;
    const ctx = comp.getContext('2d')!;

    if (showBefore && layers[0]?.kind === 'image' && layers[0].sourceCanvas) {
      const first = renderSingleLayerCanvas({ ...layers[0], maskCanvas: undefined, vectorMask: 'none', warpEnabled: false });
      ctx.drawImage(first, 0, 0);
    } else {
      for (const layer of layers) {
        if (!layer.visible) continue;
        if (layer.kind === 'adjustment') {
          const snap = document.createElement('canvas');
          snap.width = DOC_W;
          snap.height = DOC_H;
          snap.getContext('2d')!.drawImage(comp, 0, 0);
          ctx.save();
          ctx.globalAlpha = layer.opacity / 100;
          ctx.filter = `brightness(${layer.adjBrightness ?? 100}%) contrast(${layer.adjContrast ?? 100}%) saturate(${layer.adjSaturation ?? 100}%) hue-rotate(${layer.adjHue ?? 0}deg) blur(${layer.adjBlur ?? 0}px)`;
          ctx.clearRect(0, 0, DOC_W, DOC_H);
          ctx.drawImage(snap, 0, 0);
          ctx.filter = 'none';
          ctx.restore();
          continue;
        }
        const rendered = renderSingleLayerCanvas(layer);
        ctx.save();
        ctx.globalAlpha = layer.opacity / 100;
        ctx.globalCompositeOperation = layer.blendMode;
        ctx.drawImage(rendered, 0, 0);
        ctx.restore();
      }
    }

    compositeCanvasRef.current = comp;

    // Draw onto visible stage canvas + overlays (grid, warp pins, mask rubylith, poly path)
    const stage = stageCanvasRef.current;
    if (!stage) return;
    const sctx = stage.getContext('2d')!;
    sctx.clearRect(0, 0, DOC_W, DOC_H);
    sctx.drawImage(comp, 0, 0);

    // Optional mask rubylith preview
    if (showMaskOverlay && activeLayer?.maskCanvas) {
      const mData = activeLayer.maskCanvas.getContext('2d')!.getImageData(0, 0, DOC_W, DOC_H).data;
      const ov = sctx.createImageData(DOC_W, DOC_H);
      for (let i = 0; i < mData.length; i += 4) {
        const hidden = 255 - mData[i];
        if (hidden > 10) {
          ov.data[i] = 255;
          ov.data[i + 1] = 45;
          ov.data[i + 2] = 95;
          ov.data[i + 3] = Math.round(hidden * 0.55);
        }
      }
      const tmp = document.createElement('canvas');
      tmp.width = DOC_W;
      tmp.height = DOC_H;
      tmp.getContext('2d')!.putImageData(ov, 0, 0);
      sctx.drawImage(tmp, 0, 0);
    }

    if (showGrid) {
      sctx.save();
      sctx.strokeStyle = 'rgba(59, 31, 22, 0.25)';
      sctx.lineWidth = 1;
      for (let x = 50; x < DOC_W; x += 50) {
        sctx.beginPath(); sctx.moveTo(x, 0); sctx.lineTo(x, DOC_H); sctx.stroke();
      }
      for (let y = 50; y < DOC_H; y += 50) {
        sctx.beginPath(); sctx.moveTo(0, y); sctx.lineTo(DOC_W, y); sctx.stroke();
      }
      sctx.strokeStyle = 'rgba(255, 84, 112, 0.55)';
      sctx.beginPath(); sctx.moveTo(DOC_W / 2, 0); sctx.lineTo(DOC_W / 2, DOC_H); sctx.stroke();
      sctx.beginPath(); sctx.moveTo(0, DOC_H / 2); sctx.lineTo(DOC_W, DOC_H / 2); sctx.stroke();
      sctx.restore();
    }

    // 4-Corner Perspective Warp Handles when Perspective tool is active on an Image layer
    if (activeTool === 'perspective' && activeLayer?.kind === 'image' && activeLayer.warpPins) {
      const pts = activeLayer.warpPins.map((p) => ({ x: p.x * DOC_W, y: p.y * DOC_H }));
      sctx.save();
      sctx.strokeStyle = '#FF5470';
      sctx.lineWidth = 3;
      sctx.beginPath();
      sctx.moveTo(pts[0].x, pts[0].y);
      pts.slice(1).forEach((p) => sctx.lineTo(p.x, p.y));
      sctx.closePath();
      sctx.stroke();
      pts.forEach((p) => {
        sctx.fillStyle = '#FFD23F';
        sctx.strokeStyle = '#3B1F16';
        sctx.lineWidth = 2.5;
        sctx.beginPath();
        sctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
        sctx.fill();
        sctx.stroke();
      });
      sctx.restore();
    }

    // Polygonal / Pen path preview
    if (polyPoints.length > 0) {
      sctx.save();
      sctx.strokeStyle = '#FFD23F';
      sctx.lineWidth = 2.5;
      sctx.beginPath();
      sctx.moveTo(polyPoints[0].x, polyPoints[0].y);
      polyPoints.slice(1).forEach((p) => sctx.lineTo(p.x, p.y));
      sctx.stroke();
      polyPoints.forEach((p) => {
        sctx.fillStyle = '#FF5470';
        sctx.beginPath();
        sctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        sctx.fill();
      });
      sctx.restore();
    }
  }, [layers, showBefore, showMaskOverlay, showGrid, activeTool, activeLayer, polyPoints, renderSingleLayerCanvas]);

  useEffect(() => {
    renderComposite();
  }, [renderComposite]);

  // Animated marching ants overlay loop!
  useEffect(() => {
    const ac = antsCanvasRef.current;
    if (!ac) return;
    const actx = ac.getContext('2d')!;
    if (!hasActiveSelection(selection)) {
      actx.clearRect(0, 0, DOC_W, DOC_H);
      return;
    }
    let phase = 0;
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      if (ts - last > 90 && selection) {
        last = ts;
        phase = (phase + 2) % 32;
        drawMarchingAnts(actx, selection, phase);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [selection]);

  const updateActiveLayer = (patch: Partial<StudioLayer>, record = false) => {
    if (!activeLayer || activeLayer.locked) return;
    commitLayers(
      (prev) => prev.map((l) => (l.id === activeLayer.id ? { ...l, ...patch } : l)),
      record
    );
  };

  const ensureMaskCanvas = (layer: StudioLayer): HTMLCanvasElement => {
    if (layer.maskCanvas) return layer.maskCanvas;
    const mc = document.createElement('canvas');
    mc.width = DOC_W;
    mc.height = DOC_H;
    const mctx = mc.getContext('2d')!;
    mctx.fillStyle = '#FFFFFF';
    mctx.fillRect(0, 0, DOC_W, DOC_H);
    return mc;
  };

  const applySelectionToLayerMask = () => {
    if (!activeLayer || !selection) return;
    const mc = document.createElement('canvas');
    mc.width = DOC_W;
    mc.height = DOC_H;
    const mctx = mc.getContext('2d')!;
    const img = mctx.createImageData(DOC_W, DOC_H);
    for (let i = 0; i < selection.data.length; i++) {
      const v = selection.data[i];
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    mctx.putImageData(img, 0, 0);
    updateActiveLayer({ maskCanvas: mc }, true);
    setStatus(`Turned your selection into a Hide/Reveal mask on "${activeLayer.name}"!`);
  };

  const invertActiveMask = () => {
    if (!activeLayer) return;
    const mc = cloneCanvas(ensureMaskCanvas(activeLayer))!;
    const ctx = mc.getContext('2d')!;
    const img = ctx.getImageData(0, 0, DOC_W, DOC_H);
    for (let i = 0; i < img.data.length; i += 4) {
      const inv = 255 - img.data[i];
      img.data[i] = inv;
      img.data[i + 1] = inv;
      img.data[i + 2] = inv;
    }
    ctx.putImageData(img, 0, 0);
    updateActiveLayer({ maskCanvas: mc }, true);
  };

  const featherActiveMask = () => {
    if (!activeLayer?.maskCanvas) return;
    const mc = document.createElement('canvas');
    mc.width = DOC_W;
    mc.height = DOC_H;
    const ctx = mc.getContext('2d')!;
    ctx.filter = 'blur(6px)';
    ctx.drawImage(activeLayer.maskCanvas, 0, 0);
    ctx.filter = 'none';
    updateActiveLayer({ maskCanvas: mc }, true);
  };

  const applyNewSelection = (incoming: SelectionMask) => {
    const feathered = selFeather > 0 ? featherSelection(incoming, selFeather) : incoming;
    setSelection((prev) => combineSelections(prev, feathered, selCombine));
  };

  const getDocPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(DOC_W - 1, Math.round(((e.clientX - rect.left) / rect.width) * DOC_W))),
      y: Math.max(0, Math.min(DOC_H - 1, Math.round(((e.clientY - rect.top) / rect.height) * DOC_H))),
    };
  };

  const paintMaskAt = (x: number, y: number) => {
    if (!activeLayer || activeLayer.locked) return;
    const mc = activeLayer.maskCanvas ?? ensureMaskCanvas(activeLayer);
    const ctx = mc.getContext('2d')!;
    ctx.fillStyle = `rgb(${maskBrushVal},${maskBrushVal},${maskBrushVal})`;
    ctx.beginPath();
    ctx.arc(x, y, maskBrushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    if (!activeLayer.maskCanvas) {
      updateActiveLayer({ maskCanvas: mc }, false);
    } else {
      renderComposite();
    }
  };

  const onStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getDocPt(e);

    if (activeTool === 'move' && activeLayer && !activeLayer.locked) {
      draggingRef.current = {
        type: 'move',
        startX: pt.x,
        startY: pt.y,
        origX: activeLayer.x,
        origY: activeLayer.y,
      };
    } else if (activeTool === 'perspective' && activeLayer?.kind === 'image' && activeLayer.warpPins) {
      const idx = activeLayer.warpPins.findIndex(
        (p) => Math.hypot(p.x * DOC_W - pt.x, p.y * DOC_H - pt.y) < 26
      );
      if (idx >= 0) {
        if (!activeLayer.warpEnabled) updateActiveLayer({ warpEnabled: true }, false);
        draggingRef.current = { type: 'warp-pin', startX: pt.x, startY: pt.y, origX: 0, origY: 0, pinIdx: idx };
      }
    } else if (activeTool === 'mask-paint') {
      draggingRef.current = { type: 'mask-paint', startX: pt.x, startY: pt.y, origX: 0, origY: 0 };
      paintMaskAt(pt.x, pt.y);
    } else if (activeTool === 'sel-rect' || activeTool === 'sel-ellipse') {
      draggingRef.current = { type: 'sel-drag', startX: pt.x, startY: pt.y, origX: 0, origY: 0 };
    } else if (activeTool === 'sel-lasso') {
      draggingRef.current = { type: 'lasso', startX: pt.x, startY: pt.y, origX: 0, origY: 0, points: [pt] };
    } else if (activeTool === 'sel-poly' || activeTool === 'sel-pen') {
      setPolyPoints((prev) => [...prev, pt]);
      setStatus(`Added point #${polyPoints.length + 1}. Click "Turn Shape Into Cutout" when done!`);
    } else if (activeTool === 'sel-wand' && compositeCanvasRef.current) {
      const bmp = canvasToBitmap(compositeCanvasRef.current);
      const mask = buildMagicWandSelection(bmp, pt.x, pt.y, wandTolerance, wandContiguous);
      applyNewSelection(mask);
      setStatus('Magic Wand picked that matching color area!');
    }
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const pt = getDocPt(e);

    if (drag.type === 'move' && activeLayer && !activeLayer.locked) {
      updateActiveLayer({ x: drag.origX + (pt.x - drag.startX), y: drag.origY + (pt.y - drag.startY) }, false);
    } else if (drag.type === 'warp-pin' && activeLayer?.warpPins && typeof drag.pinIdx === 'number') {
      const nextPins = [...activeLayer.warpPins] as [Point2D, Point2D, Point2D, Point2D];
      nextPins[drag.pinIdx] = { x: pt.x / DOC_W, y: pt.y / DOC_H };
      updateActiveLayer({ warpEnabled: true, warpPins: nextPins }, false);
    } else if (drag.type === 'mask-paint') {
      paintMaskAt(pt.x, pt.y);
    } else if (drag.type === 'lasso' && drag.points) {
      drag.points.push(pt);
    }
  };

  const onStagePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const pt = getDocPt(e);
    draggingRef.current = null;

    if (drag.type === 'move' || drag.type === 'warp-pin' || drag.type === 'mask-paint') {
      pushSnapshot(layers);
    } else if (drag.type === 'sel-drag') {
      const w = pt.x - drag.startX;
      const h = pt.y - drag.startY;
      if (Math.abs(w) > 4 && Math.abs(h) > 4) {
        const mask =
          activeTool === 'sel-rect'
            ? buildRectSelection(DOC_W, DOC_H, drag.startX, drag.startY, w, h)
            : buildEllipseSelection(DOC_W, DOC_H, drag.startX, drag.startY, w, h);
        applyNewSelection(mask);
      }
    } else if (drag.type === 'lasso' && drag.points && drag.points.length >= 3) {
      applyNewSelection(buildPolygonSelection(DOC_W, DOC_H, drag.points));
    }
  };

  const closePolyPath = (toVectorMask = false) => {
    if (polyPoints.length < 3) return;
    const mask =
      activeTool === 'sel-pen'
        ? buildBezierSelection(DOC_W, DOC_H, polyPoints)
        : buildPolygonSelection(DOC_W, DOC_H, polyPoints);
    if (toVectorMask && activeLayer) {
      const mc = document.createElement('canvas');
      mc.width = DOC_W;
      mc.height = DOC_H;
      const mctx = mc.getContext('2d')!;
      const img = mctx.createImageData(DOC_W, DOC_H);
      for (let i = 0; i < mask.data.length; i++) {
        img.data[i * 4] = mask.data[i];
        img.data[i * 4 + 1] = mask.data[i];
        img.data[i * 4 + 2] = mask.data[i];
        img.data[i * 4 + 3] = 255;
      }
      mctx.putImageData(img, 0, 0);
      updateActiveLayer({ maskCanvas: mc }, true);
      setStatus('Turned your shape into a Hide/Reveal mask!');
    } else {
      applyNewSelection(mask);
      setStatus('Your shape is now selected!');
    }
    setPolyPoints([]);
  };

  const runSubjectSelect = async () => {
    if (!compositeCanvasRef.current || subjectBusy) return;
    setSubjectBusy(true);
    setStatus('Finding your main subject right on your device...');
    try {
      const bmp = canvasToBitmap(compositeCanvasRef.current);
      const res = await buildAiSubjectSelection(compositeCanvasRef.current, bmp, {
        quality: 'studio',
        onProgress: (pct, msg) => setStatus(`Finding Subject (${pct}%): ${msg}`),
      });
      applyNewSelection(res.selection);
      setStatus(`Found & selected your subject! ${res.note}`);
    } catch (err) {
      setStatus(
        err instanceof Error
          ? `Couldn't run Select Subject: ${err.message}`
          : 'Couldn’t load the on-device AI model right now. Try Magic Wand or retry when online!'
      );
    } finally {
      setSubjectBusy(false);
    }
  };

  // Add Layer helpers
  const addLayerKind = (kind: LayerKind) => {
    let created: StudioLayer;
    if (kind === 'adjustment') {
      created = {
        id: makeId('adj'),
        name: 'Color Adjustment',
        kind: 'adjustment',
        visible: true,
        locked: false,
        opacity: 100,
        blendMode: 'source-over',
        x: DOC_W / 2,
        y: DOC_H / 2,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        skewX: 0,
        skewY: 0,
        flipH: false,
        flipV: false,
        vectorMask: 'none',
        adjBrightness: 105,
        adjContrast: 112,
        adjSaturation: 115,
        adjHue: 0,
        adjBlur: 0,
      };
    } else if (kind === 'shape') {
      created = {
        id: makeId('shp'),
        name: 'Cartoon Pig Shape',
        kind: 'shape',
        visible: true,
        locked: false,
        opacity: 100,
        blendMode: 'source-over',
        x: DOC_W / 2,
        y: DOC_H / 2,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        skewX: 0,
        skewY: 0,
        flipH: false,
        flipV: false,
        vectorMask: 'none',
        shapeType: 'star',
        fillColor: '#FF85B3',
        strokeColor: '#3B1F16',
        strokeWidth: 5,
        width: 180,
        height: 180,
      };
    } else if (kind === 'text') {
      created = {
        id: makeId('txt'),
        name: 'Text Layer',
        kind: 'text',
        visible: true,
        locked: false,
        opacity: 100,
        blendMode: 'source-over',
        x: DOC_W / 2,
        y: DOC_H / 2,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        skewX: 0,
        skewY: 0,
        flipH: false,
        flipV: false,
        vectorMask: 'none',
        text: 'OINK!',
        fontSize: 64,
        fontFamily: 'Fredoka',
        fillColor: '#FFD23F',
        strokeColor: '#3B1F16',
        strokeWidth: 7,
      };
    } else {
      created = {
        id: makeId('pat'),
        name: 'Pattern Fill',
        kind: 'pattern',
        visible: true,
        locked: false,
        opacity: 35,
        blendMode: 'overlay',
        x: DOC_W / 2,
        y: DOC_H / 2,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        skewX: 0,
        skewY: 0,
        flipH: false,
        flipV: false,
        vectorMask: 'none',
        patternType: 'polka',
        fillColor: '#FF85B3',
        patternColor2: '#FFD23F',
      };
    }
    commitLayers((prev) => [...prev, created]);
    setActiveLayerId(created.id);
  };

  const addImageFileLayer = async (file: File) => {
    const img = await loadImageFromBlob(file);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    const layer = createImageLayer(c, file.name);
    commitLayers((prev) => [...prev, layer]);
    setActiveLayerId(layer.id);
    setStatus(`Added "${file.name}" as a new photo layer (${c.width}×${c.height}px)!`);
  };

  const flattenLayers = () => {
    if (!compositeCanvasRef.current) return;
    const flat = cloneCanvas(compositeCanvasRef.current)!;
    const single = createImageLayer(flat, 'Combined Image');
    single.scaleX = 1;
    single.scaleY = 1;
    commitLayers(() => [single]);
    setActiveLayerId(single.id);
    setStatus('Combined all visible layers into one single picture!');
  };

  const undo = () => {
    if (historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    setLayers(cloneLayers(historyRef.current[historyIdxRef.current]));
    setHistoryTick((t) => t + 1);
  };

  const redo = () => {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    setLayers(cloneLayers(historyRef.current[historyIdxRef.current]));
    setHistoryTick((t) => t + 1);
  };

  // Exports: PNG, JPEG, WebP, Layered PSD, TIFF, PDF, .pigture.json!
  const exportFormat = async (fmt: 'png' | 'jpeg' | 'webp' | 'psd' | 'tiff' | 'pdf') => {
    if (!compositeCanvasRef.current) return;
    const comp = compositeCanvasRef.current;
    if (fmt === 'png' || fmt === 'jpeg' || fmt === 'webp') {
      const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
      const blob = await canvasToBlob(comp, mime, 0.92);
      downloadBlob(blob, `pigture-studio.${fmt === 'jpeg' ? 'jpg' : fmt}`);
    } else if (fmt === 'tiff') {
      const bytes = encodeTiff(canvasToBitmap(comp));
      downloadBlob(bytesToBlob(bytes, 'image/tiff'), 'pigture-studio.tif');
    } else if (fmt === 'pdf') {
      const bytes = encodePdfFromDataUrl(comp.toDataURL('image/png'), DOC_W, DOC_H, 'PNG');
      downloadBlob(bytesToBlob(bytes, 'application/pdf'), 'pigture-studio.pdf');
    } else if (fmt === 'psd') {
      const psdLayers: PsdLayerInput[] = layers
        .filter((l) => l.kind !== 'adjustment')
        .map((l) => ({
          name: l.name,
          bitmap: canvasToBitmap(renderSingleLayerCanvas(l)),
          opacity: l.opacity / 100,
          hidden: !l.visible,
          blendMode: BLEND_MODES.find((b) => b.value === l.blendMode)?.psd ?? 'normal',
        }));
      const bytes = encodePsd(DOC_W, DOC_H, canvasToBitmap(comp), psdLayers);
      downloadBlob(bytesToBlob(bytes, 'image/vnd.adobe.photoshop'), 'pigture-studio-layered.psd');
    }
    setStatus(`Saved ${fmt.toUpperCase()} right to your device!`);
  };

  const saveProjectJson = () => {
    const serialized = {
      version: 1,
      app: 'PigTure Studio',
      width: DOC_W,
      height: DOC_H,
      layers: layers.map((l) => ({
        ...l,
        sourceCanvas: l.sourceCanvas ? l.sourceCanvas.toDataURL('image/png') : undefined,
        maskCanvas: l.maskCanvas ? l.maskCanvas.toDataURL('image/png') : undefined,
      })),
    };
    const blob = new Blob([JSON.stringify(serialized)], { type: 'application/json' });
    downloadBlob(blob, 'project.pigture.json');
    setStatus('Saved your project (.pigture.json) so you can keep editing later!');
  };

  const loadProjectJson = async (file: File) => {
    const parsed = JSON.parse(await file.text());
    const loadDataUrl = (url?: string): Promise<HTMLCanvasElement | undefined> =>
      url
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

    const restored: StudioLayer[] = [];
    for (const raw of parsed.layers ?? []) {
      restored.push({
        ...raw,
        sourceCanvas: await loadDataUrl(raw.sourceCanvas),
        maskCanvas: await loadDataUrl(raw.maskCanvas),
      });
    }
    if (restored.length > 0) {
      commitLayers(() => restored);
      setActiveLayerId(restored[restored.length - 1].id);
      setStatus(`Reloaded "${file.name}" with ${restored.length} non-destructive layers!`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action & Export Ribbon */}
      <div className="comic-card flex flex-wrap items-center justify-between gap-2 bg-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="comic-btn comic-btn-primary cursor-pointer px-3 py-1.5 text-xs">
            <Upload className="h-3.5 w-3.5" /> Add Photo Layer
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) addImageFileLayer(f);
                e.target.value = '';
              }}
            />
          </label>
          <button type="button" onClick={undo} disabled={historyIdxRef.current <= 0} className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs" title="Undo">
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={redo} disabled={historyIdxRef.current >= historyRef.current.length - 1} className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs" title="Redo">
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))} className="comic-btn comic-btn-white px-2 py-1.5 text-xs" title="Zoom Out">
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="px-1 text-xs font-extrabold">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom((z) => Math.min(2, +(z + 0.15).toFixed(2)))} className="comic-btn comic-btn-white px-2 py-1.5 text-xs" title="Zoom In">
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => setShowGrid((g) => !g)} className={`comic-btn px-2.5 py-1.5 text-xs ${showGrid ? 'comic-btn-sky' : 'comic-btn-white'}`}>
            <Grid className="h-3.5 w-3.5" /> Grid
          </button>
          <button type="button" onClick={() => setShowBefore((b) => !b)} className={`comic-btn px-2.5 py-1.5 text-xs ${showBefore ? 'comic-btn-yellow' : 'comic-btn-white'}`}>
            {showBefore ? 'Viewing Original' : 'Before/After'}
          </button>
        </div>

        {/* Project Save/Load + Multi-Format Export */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={saveProjectJson} className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs" title="Save editable project file (.pigture.json)">
            <Save className="h-3.5 w-3.5" /> Save Project
          </button>
          <label className="comic-btn comic-btn-white cursor-pointer px-2.5 py-1.5 text-xs" title="Open a saved .pigture.json project">
            <FolderOpen className="h-3.5 w-3.5" /> Open
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadProjectJson(f);
                e.target.value = '';
              }}
            />
          </label>
          {(['png', 'jpeg', 'webp', 'psd', 'tiff', 'pdf'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => exportFormat(fmt)}
              className={`comic-btn px-2.5 py-1.5 text-xs uppercase ${fmt === 'psd' ? 'comic-btn-yellow' : fmt === 'png' ? 'comic-btn-green' : 'comic-btn-white'}`}
            >
              <Download className="h-3 w-3" /> {fmt}
            </button>
          ))}
        </div>
      </div>

      {/* Main 3-Column Studio Layout */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left Tool Dock */}
        <div className="comic-card space-y-3 bg-white p-3 lg:col-span-2">
          <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">Tools</p>
          <div className="grid grid-cols-3 gap-1.5 lg:grid-cols-2">
            {(
              [
                ['move', 'Move', Move, 'Drag and move the active layer'],
                ['perspective', '3D Tilt', Grid, 'Drag 4 corners to bend a photo into 3D'],
                ['mask-paint', 'Hide Brush', Paintbrush, 'Paint to hide or reveal parts of a layer'],
                ['sel-rect', 'Box Cutout', Square, 'Select a rectangle area'],
                ['sel-ellipse', 'Oval Cutout', Circle, 'Select a circle or oval area'],
                ['sel-lasso', 'Free Lasso', Lasso, 'Draw freely around anything to select it'],
                ['sel-poly', 'Shape Cutout', PenTool, 'Click points to trace a straight-edge shape'],
                ['sel-pen', 'Curve Pen', PenTool, 'Click points to trace smooth curved shapes'],
                ['sel-wand', 'Magic Wand', Wand2, 'Click any color to select matching areas'],
              ] as const
            ).map(([id, lbl, Icon, tip]) => (
              <button
                key={id}
                type="button"
                title={tip}
                onClick={() => setActiveTool(id)}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-[#3B1F16] p-2 text-[10px] font-extrabold ${
                  activeTool === id ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                }`}
              >
                <Icon className="mb-0.5 h-4 w-4" />
                {lbl}
              </button>
            ))}
          </div>

          <button type="button" onClick={runSubjectSelect} disabled={subjectBusy} className="comic-btn comic-btn-sky w-full py-1.5 text-[11px] disabled:opacity-60">
            <Sparkles className="h-3.5 w-3.5" /> {subjectBusy ? 'Selecting AI...' : 'Select Subject'}
          </button>

          {/* Selection Options */}
          <div className="space-y-2 border-t-2 border-[#3B1F16]/15 pt-2 text-[11px]">
            <p className="font-display font-extrabold text-[#3B1F16]">Cutout Mode</p>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['replace', 'New'],
                  ['add', '+ Add'],
                  ['subtract', '- Cut'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSelCombine(m)}
                  className={`rounded-lg border border-[#3B1F16] py-0.5 text-[10px] font-bold ${
                    selCombine === m ? 'bg-[#FF85B3]' : 'bg-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div>
              <label className="font-bold">Soft Edges (Feather): {selFeather}px</label>
              <input type="range" min={0} max={16} value={selFeather} onChange={(e) => setSelFeather(Number(e.target.value))} className="pig-slider" />
            </div>
            {activeTool === 'sel-wand' && (
              <>
                <div>
                  <label className="font-bold">Color Match: {wandTolerance}%</label>
                  <input type="range" min={5} max={80} value={wandTolerance} onChange={(e) => setWandTolerance(Number(e.target.value))} className="pig-slider" />
                </div>
                <label className="flex items-center gap-1 font-bold">
                  <input type="checkbox" checked={wandContiguous} onChange={(e) => setWandContiguous(e.target.checked)} className="accent-[#FF5470]" />
                  Connected Area Only
                </label>
              </>
            )}
            {polyPoints.length >= 3 && (
              <div className="space-y-1">
                <button type="button" onClick={() => closePolyPath(false)} className="comic-btn comic-btn-yellow w-full py-1 text-[10px]">
                  Turn Shape Into Cutout
                </button>
                <button type="button" onClick={() => closePolyPath(true)} className="comic-btn comic-btn-pink w-full py-1 text-[10px]">
                  Turn Shape Into Mask
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-1">
              <button type="button" onClick={() => setSelection(createFullSelection(DOC_W, DOC_H))} className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-bold">
                Select All
              </button>
              <button type="button" onClick={() => setSelection(null)} className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-bold">
                Clear
              </button>
              <button type="button" onClick={() => selection && setSelection(invertSelection(selection))} className="rounded-lg border border-[#3B1F16] bg-white py-1 text-[10px] font-bold">
                Flip Cutout
              </button>
              <button type="button" onClick={applySelectionToLayerMask} disabled={!selection} className="rounded-lg border border-[#3B1F16] bg-[#57CC99] py-1 text-[10px] font-extrabold">
                Cutout → Mask
              </button>
            </div>
          </div>
        </div>

        {/* Center Non-Destructive Canvas Stage */}
        <div className="comic-card flex flex-col bg-white p-3 lg:col-span-6">
          <div className="mb-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-1.5 text-xs font-bold text-[#3B1F16]">
            {status}
          </div>
          <div className="checkerboard-bg flex flex-1 items-center justify-center overflow-auto rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
            <div
              className="relative inline-block origin-center transition-transform"
              style={{ transform: `scale(${zoom})` }}
            >
              <canvas
                ref={stageCanvasRef}
                width={DOC_W}
                height={DOC_H}
                onPointerDown={onStagePointerDown}
                onPointerMove={onStagePointerMove}
                onPointerUp={onStagePointerUp}
                className="block max-h-[500px] w-full max-w-full cursor-crosshair touch-none rounded-lg border-2 border-[#3B1F16]"
              />
              <canvas
                ref={antsCanvasRef}
                width={DOC_W}
                height={DOC_H}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            </div>
          </div>
        </div>

        {/* Right Layer Stack & Properties Panel */}
        <div className="comic-card flex flex-col gap-3 bg-white p-3.5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Layers className="h-4 w-4 text-[#FF5470]" /> Layers ({layers.length})
            </p>
            <button type="button" onClick={flattenLayers} className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]" title="Merge all visible layers into one photo">
              Merge All
            </button>
          </div>

          {/* Add Layer Kind Buttons */}
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ['adjustment', '+ Glow'],
                ['shape', '+ Shape'],
                ['text', '+ Text'],
                ['pattern', '+ Fill'],
              ] as const
            ).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => addLayerKind(k)} className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]">
                {lbl}
              </button>
            ))}
          </div>

          {/* Stack List (Top layer rendered first like Photoshop) */}
          <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
            {[...layers].reverse().map((l) => {
              const idx = layers.findIndex((x) => x.id === l.id);
              const isSelected = l.id === activeLayer?.id;
              return (
                <div
                  key={l.id}
                  onClick={() => setActiveLayerId(l.id)}
                  className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-xl border-2 border-[#3B1F16] px-2 py-1.5 text-xs ${
                    isSelected ? 'bg-[#FFB8D9] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitLayers((prev) => prev.map((x) => (x.id === l.id ? { ...x, visible: !x.visible } : x)));
                      }}
                      aria-label="Toggle visibility"
                    >
                      {l.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-40" />}
                    </button>
                    <span className="truncate font-extrabold">{l.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (idx < layers.length - 1) {
                          commitLayers((prev) => {
                            const copy = [...prev];
                            [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                            return copy;
                          });
                        }
                      }}
                      aria-label="Move layer up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (idx > 0) {
                          commitLayers((prev) => {
                            const copy = [...prev];
                            [copy[idx], copy[idx - 1]] = [copy[idx - 1], copy[idx]];
                            return copy;
                          });
                        }
                      }}
                      aria-label="Move layer down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitLayers((prev) => prev.map((x) => (x.id === l.id ? { ...x, locked: !x.locked } : x)));
                      }}
                      aria-label="Toggle lock"
                    >
                      {l.locked ? <Lock className="h-3 w-3 text-[#FF5470]" /> : <Unlock className="h-3 w-3 opacity-50" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const dup: StudioLayer = {
                          ...l,
                          id: makeId(l.kind),
                          name: `${l.name} Copy`,
                          x: l.x + 18,
                          y: l.y + 18,
                          maskCanvas: cloneCanvas(l.maskCanvas),
                        };
                        commitLayers((prev) => [...prev, dup]);
                        setActiveLayerId(dup.id);
                      }}
                      aria-label="Duplicate layer"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (layers.length <= 1) return;
                        commitLayers((prev) => prev.filter((x) => x.id !== l.id));
                      }}
                      aria-label="Delete layer"
                    >
                      <Trash2 className="h-3 w-3 text-[#FF5470]" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Layer Properties (Blend Mode, Opacity, Masks, Transform, Kind-specific) */}
          {activeLayer && (
            <div className="max-h-[340px] space-y-3 overflow-y-auto border-t-2 border-[#3B1F16]/15 pt-3 pr-1 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={activeLayer.blendMode}
                  onChange={(e) => updateActiveLayer({ blendMode: e.target.value as StudioBlendMode }, true)}
                  className="comic-input py-1 text-xs"
                >
                  {BLEND_MODES.map((b) => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
                <div>
                  <label className="text-[11px] font-extrabold">See-Through (Opacity): {activeLayer.opacity}%</label>
                  <input type="range" min={0} max={100} value={activeLayer.opacity} onChange={(e) => updateActiveLayer({ opacity: Number(e.target.value) })} className="pig-slider" />
                </div>
              </div>

              {/* Layer Mask & Vector Mask Controls */}
              <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-display font-extrabold">Hide / Shape Cutout Mask</span>
                  <label className="flex items-center gap-1 text-[10px] font-bold">
                    <input type="checkbox" checked={showMaskOverlay} onChange={(e) => setShowMaskOverlay(e.target.checked)} className="accent-[#FF5470]" />
                    Show Pink Mask
                  </label>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['none', 'circle', 'rounded', 'star', 'pig'] as VectorMaskKind[]).map((vm) => (
                    <button
                      key={vm}
                      type="button"
                      onClick={() => updateActiveLayer({ vectorMask: vm }, true)}
                      className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold capitalize ${
                        activeLayer.vectorMask === vm ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      {vm}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" onClick={() => { setActiveTool('mask-paint'); setMaskBrushVal(0); }} className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${activeTool === 'mask-paint' && maskBrushVal === 0 ? 'bg-[#3B1F16] text-white' : 'bg-white'}`}>
                    Hide (Erase)
                  </button>
                  <button type="button" onClick={() => { setActiveTool('mask-paint'); setMaskBrushVal(128); }} className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${activeTool === 'mask-paint' && maskBrushVal === 128 ? 'bg-gray-500 text-white' : 'bg-white'}`}>
                    Half-Fade
                  </button>
                  <button type="button" onClick={() => { setActiveTool('mask-paint'); setMaskBrushVal(255); }} className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${activeTool === 'mask-paint' && maskBrushVal === 255 ? 'bg-[#57CC99]' : 'bg-white'}`}>
                    Bring Back
                  </button>
                  <button type="button" onClick={invertActiveMask} className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-bold">
                    Flip Mask
                  </button>
                  <button type="button" onClick={featherActiveMask} className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-bold">
                    Soft Edge
                  </button>
                </div>
                {activeTool === 'mask-paint' && (
                  <div>
                    <label className="text-[10px] font-bold">Brush Size: {maskBrushSize}px</label>
                    <input type="range" min={8} max={100} value={maskBrushSize} onChange={(e) => setMaskBrushSize(Number(e.target.value))} className="pig-slider" />
                  </div>
                )}
              </div>

              {/* Transform Controls */}
              {activeLayer.kind !== 'adjustment' && activeLayer.kind !== 'pattern' && (
                <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-extrabold">Size, Spin &amp; 3D Tilt</span>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => updateActiveLayer({ flipH: !activeLayer.flipH }, true)} className="rounded border border-[#3B1F16] bg-white p-1" title="Flip Left/Right"><FlipHorizontal className="h-3 w-3" /></button>
                      <button type="button" onClick={() => updateActiveLayer({ flipV: !activeLayer.flipV }, true)} className="rounded border border-[#3B1F16] bg-white p-1" title="Flip Up/Down"><FlipVertical className="h-3 w-3" /></button>
                      {activeLayer.kind === 'image' && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = !activeLayer.warpEnabled;
                            updateActiveLayer({ warpEnabled: next }, true);
                            if (next) setActiveTool('perspective');
                          }}
                          className={`rounded border border-[#3B1F16] px-1.5 text-[10px] font-extrabold ${activeLayer.warpEnabled ? 'bg-[#FFD23F]' : 'bg-white'}`}
                        >
                          3D Tilt
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className="text-[10px] font-bold">Size: {Math.round(activeLayer.scaleX * 100)}%</label><input type="range" min={0.15} max={2.5} step={0.05} value={activeLayer.scaleX} onChange={(e) => updateActiveLayer({ scaleX: Number(e.target.value), scaleY: Number(e.target.value) })} className="pig-slider" /></div>
                    <div><label className="text-[10px] font-bold">Spin: {activeLayer.rotation}°</label><input type="range" min={-180} max={180} value={activeLayer.rotation} onChange={(e) => updateActiveLayer({ rotation: Number(e.target.value) })} className="pig-slider" /></div>
                  </div>
                </div>
              )}

              {/* Layer-kind specific controls */}
              {activeLayer.kind === 'adjustment' && (
                <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <p className="font-display font-extrabold">Color Glow-Up Sliders</p>
                  <div><label className="text-[10px] font-bold">Brightness: {activeLayer.adjBrightness}%</label><input type="range" min={40} max={180} value={activeLayer.adjBrightness ?? 100} onChange={(e) => updateActiveLayer({ adjBrightness: Number(e.target.value) })} className="pig-slider" /></div>
                  <div><label className="text-[10px] font-bold">Contrast: {activeLayer.adjContrast}%</label><input type="range" min={40} max={200} value={activeLayer.adjContrast ?? 100} onChange={(e) => updateActiveLayer({ adjContrast: Number(e.target.value) })} className="pig-slider" /></div>
                  <div><label className="text-[10px] font-bold">Color Pop (Sat): {activeLayer.adjSaturation}%</label><input type="range" min={0} max={220} value={activeLayer.adjSaturation ?? 100} onChange={(e) => updateActiveLayer({ adjSaturation: Number(e.target.value) })} className="pig-slider" /></div>
                  <div><label className="text-[10px] font-bold">Color Shift (Hue): {activeLayer.adjHue}°</label><input type="range" min={-180} max={180} value={activeLayer.adjHue ?? 0} onChange={(e) => updateActiveLayer({ adjHue: Number(e.target.value) })} className="pig-slider" /></div>
                  <div><label className="text-[10px] font-bold">Soft Blur: {activeLayer.adjBlur}px</label><input type="range" min={0} max={12} value={activeLayer.adjBlur ?? 0} onChange={(e) => updateActiveLayer({ adjBlur: Number(e.target.value) })} className="pig-slider" /></div>
                </div>
              )}

              {activeLayer.kind === 'text' && (
                <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <input type="text" value={activeLayer.text ?? ''} onChange={(e) => updateActiveLayer({ text: e.target.value })} className="comic-input w-full py-1 text-xs" />
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-bold">Fill <input type="color" value={activeLayer.fillColor ?? '#FFD23F'} onChange={(e) => updateActiveLayer({ fillColor: e.target.value })} /></label>
                    <label className="text-[10px] font-bold">Stroke <input type="color" value={activeLayer.strokeColor ?? '#3B1F16'} onChange={(e) => updateActiveLayer({ strokeColor: e.target.value })} /></label>
                  </div>
                  <div><label className="text-[10px] font-bold">Size: {activeLayer.fontSize}px</label><input type="range" min={18} max={120} value={activeLayer.fontSize ?? 52} onChange={(e) => updateActiveLayer({ fontSize: Number(e.target.value) })} className="pig-slider" /></div>
                </div>
              )}

              {activeLayer.kind === 'shape' && (
                <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(['rect', 'circle', 'star', 'speech', 'pig'] as const).map((st) => (
                      <button key={st} type="button" onClick={() => updateActiveLayer({ shapeType: st }, true)} className={`rounded border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold capitalize ${activeLayer.shapeType === st ? 'bg-[#FFD23F]' : 'bg-white'}`}>
                        {st}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-bold">Fill <input type="color" value={activeLayer.fillColor ?? '#FF85B3'} onChange={(e) => updateActiveLayer({ fillColor: e.target.value })} /></label>
                    <label className="text-[10px] font-bold">Stroke <input type="color" value={activeLayer.strokeColor ?? '#3B1F16'} onChange={(e) => updateActiveLayer({ strokeColor: e.target.value })} /></label>
                  </div>
                </div>
              )}

              {activeLayer.kind === 'pattern' && (
                <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(['solid', 'polka', 'stripes', 'gradient'] as const).map((pt) => (
                      <button key={pt} type="button" onClick={() => updateActiveLayer({ patternType: pt }, true)} className={`rounded border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold capitalize ${activeLayer.patternType === pt ? 'bg-[#FFD23F]' : 'bg-white'}`}>
                        {pt}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-bold">Color 1 <input type="color" value={activeLayer.fillColor ?? '#FF85B3'} onChange={(e) => updateActiveLayer({ fillColor: e.target.value })} /></label>
                    <label className="text-[10px] font-bold">Color 2 <input type="color" value={activeLayer.patternColor2 ?? '#FFD23F'} onChange={(e) => updateActiveLayer({ patternColor2: e.target.value })} /></label>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
