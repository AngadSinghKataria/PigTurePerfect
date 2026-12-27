import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Wand2,
  Eraser,
  Paintbrush,
  Sparkles,
  RotateCcw,
  Pipette,
  SplitSquareHorizontal,
  ZoomIn,
  ZoomOut,
  Undo2,
  Upload,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  SlidersHorizontal,
} from 'lucide-react';
import { PigSpinner } from '@/components/pigs/PigSpinner';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import { withBase } from '@/lib/paths';
import { createSampleCanvas } from '@/lib/sampleImages';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import type { RawBitmap } from '@/lib/engines/resample';
import {
  AI_MODEL_PRESETS,
  applyRefinedMask,
  chromaKeyMask,
  floodFillRemoveMask,
  guidedFilterAlpha,
  floatAlphaToUint8,
  uint8AlphaToFloat,
  runLocalAiBackgroundRemoval,
  type AiModelQuality,
} from '@/lib/engines/backgroundRemoval';

type ToolMode = 'restore' | 'erase' | 'wand' | 'chroma';
type BgStyle = 'transparent' | 'dark' | 'light' | 'solid' | 'gradient' | 'image';

interface RealisticSampleItem {
  id: string;
  label: string;
  tag: string;
  filename: string;
  url?: string;
  procedural?: boolean;
}

const SAMPLE_SCENES: RealisticSampleItem[] = [
  {
    id: 'portrait-hair',
    label: 'Portrait + Hair',
    tag: 'Backlit hair & bokeh',
    filename: 'portrait-hair.jpg',
    url: withBase('/samples/portrait-hair.jpg'),
  },
  {
    id: 'fluffy-pet',
    label: 'Fluffy Pet',
    tag: 'Fine fur on grass',
    filename: 'fluffy-pet.jpg',
    url: withBase('/samples/fluffy-pet.jpg'),
  },
  {
    id: 'studio-product',
    label: 'Studio Product',
    tag: 'Headphones & wood desk',
    filename: 'studio-product.jpg',
    url: withBase('/samples/studio-product.jpg'),
  },
  {
    id: 'pig-cutout',
    label: 'Cartoon Pig',
    tag: 'Illustrated mascot',
    filename: 'pigture-cutout.png',
    procedural: true,
  },
];

async function loadImageUrlToCanvas(url: string): Promise<HTMLCanvasElement> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Could not load sample image: ${url}`));
    el.src = url;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return c;
}

function readBitmapFast(canvas: HTMLCanvasElement): RawBitmap {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvasToBitmap(canvas);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: img.data };
}

export const RemoveBgTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [srcPreviewUrl, setSrcPreviewUrl] = useState<string>('');
  const [fileName, setFileName] = useState('cutout.png');
  const [dragging, setDragging] = useState(false);

  // Neural AI & mask states
  const [quality, setQuality] = useState<AiModelQuality>('studio');
  const [guidedRefine, setGuidedRefine] = useState(true);
  const [decontaminate, setDecontaminate] = useState(85);
  const [contractPx, setContractPx] = useState(0);
  const [featherPx, setFeatherPx] = useState(0);

  // Base masks from AI (kept separate so toggling Guided Refine is instant)
  const [aiGuidedMask, setAiGuidedMask] = useState<Uint8Array | null>(null);
  const [aiRawMask, setAiRawMask] = useState<Uint8Array | null>(null);
  const [mask, setMask] = useState<Uint8Array | null>(null);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [undoStack, setUndoStack] = useState<Uint8Array[]>([]);

  // Manual touch-up tools
  const [tool, setTool] = useState<ToolMode>('restore');
  const [brushSize, setBrushSize] = useState(28);
  const [brushSoftness, setBrushSoftness] = useState(35);
  const [tolerance, setTolerance] = useState(32);

  // Preview / inspection state
  const [bgStyle, setBgStyle] = useState<BgStyle>('transparent');
  const [bgColor, setBgColor] = useState('#FFF0F6');
  const [bgGrad2, setBgGrad2] = useState('#FFD23F');
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [splitView, setSplitView] = useState(false);
  const [splitPct, setSplitPct] = useState(50);
  const [zoom, setZoom] = useState(1);

  // AI run progress & honest error state
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProgress, setAiProgress] = useState(0);
  const [aiMeta, setAiMeta] = useState<{ modelName: string; provider: string; elapsedMs: number; fromCache: boolean } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string>('Drop a photo or pick a sample scene to run Studio Precision AI background removal.');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const srcBitmapRef = useRef<RawBitmap | null>(null);
  const workingMaskRef = useRef<Uint8Array | null>(null);
  const paintingRef = useRef(false);
  const lastPaintPtRef = useRef<{ x: number; y: number } | null>(null);
  const runCounterRef = useRef(0);

  const executeAiCutout = useCallback(
    async (targetCanvas: HTMLCanvasElement, targetBmp: RawBitmap, modelQuality: AiModelQuality, useGuided: boolean) => {
      const runId = ++runCounterRef.current;
      setAiBusy(true);
      setAiError(null);
      setAiProgress(4);
      setStatusNote(`Preparing ${AI_MODEL_PRESETS[modelQuality].shortLabel} local AI engine...`);

      try {
        const res = await runLocalAiBackgroundRemoval(targetCanvas, targetBmp, {
          quality: modelQuality,
          onProgress: (pct, msg) => {
            if (runId !== runCounterRef.current) return;
            setAiProgress(pct);
            setStatusNote(msg);
          },
        });
        if (runId !== runCounterRef.current) return;

        const chosen = useGuided ? res.mask : res.rawMask;
        setAiGuidedMask(res.mask);
        setAiRawMask(res.rawMask);
        setHasManualEdits(false);
        setUndoStack([]);
        workingMaskRef.current = new Uint8Array(chosen);
        setMask(new Uint8Array(chosen));
        setAiMeta({
          modelName: res.modelName,
          provider: res.provider.toUpperCase(),
          elapsedMs: res.elapsedMs,
          fromCache: res.fromCache,
        });
        setStatusNote(res.note);
      } catch (err) {
        if (runId !== runCounterRef.current) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Local AI segmentation could not complete. Retry or switch to Manual Magic Wand / Chroma Key.';
        setAiError(message);
        setStatusNote('Local AI model failed — no fake flood-fill was applied. Retry or use manual tools below.');
      } finally {
        if (runId === runCounterRef.current) {
          setAiBusy(false);
        }
      }
    },
    []
  );

  const loadSource = useCallback(
    (c: HTMLCanvasElement, name: string, autoRunAi = true) => {
      const bmp = readBitmapFast(c);
      srcBitmapRef.current = bmp;
      setSrcCanvas(c);
      setSrcPreviewUrl(c.toDataURL('image/jpeg', 0.92));
      setFileName(name);
      setAiError(null);
      setAiMeta(null);
      setAiGuidedMask(null);
      setAiRawMask(null);
      setHasManualEdits(false);
      setUndoStack([]);
      setZoom(1);

      const full = new Uint8Array(c.width * c.height).fill(255);
      workingMaskRef.current = full;
      setMask(full);

      if (autoRunAi) {
        void executeAiCutout(c, bmp, quality, guidedRefine);
      } else {
        setStatusNote('Image loaded. Click Run AI Cutout or use Magic Wand / Chroma Key.');
      }
    },
    [executeAiCutout, quality, guidedRefine]
  );

  usePendingImage((c, name) => loadSource(c, name, true));

  // Toggle Guided Edge Refine instantaneously without re-running ONNX inference
  const handleToggleGuided = (nextGuided: boolean) => {
    setGuidedRefine(nextGuided);
    if (!srcBitmapRef.current) return;

    if (!hasManualEdits && aiGuidedMask && aiRawMask) {
      const chosen = nextGuided ? aiGuidedMask : aiRawMask;
      workingMaskRef.current = new Uint8Array(chosen);
      setMask(new Uint8Array(chosen));
      setStatusNote(
        nextGuided
          ? 'Guided Edge Refine ON — full-resolution hair & boundary matting active.'
          : 'Guided Edge Refine OFF — showing raw neural matte.'
      );
      return;
    }

    if (workingMaskRef.current && nextGuided) {
      const refined = floatAlphaToUint8(
        guidedFilterAlpha(srcBitmapRef.current, uint8AlphaToFloat(workingMaskRef.current))
      );
      workingMaskRef.current = refined;
      setMask(new Uint8Array(refined));
      setStatusNote('Applied full-resolution Color Guided Filter to current mask.');
    }
  };

  // Memoize the refined foreground bitmap (decontamination + shift + feather)
  // so toggling backdrops or dragging the Before/After split runs at 60fps!
  const refinedForegroundCanvas = useMemo(() => {
    if (!srcCanvas || !srcBitmapRef.current || !mask) return null;
    const refined = applyRefinedMask(srcBitmapRef.current, mask, {
      guidedRefine: false, // Guided refinement is already applied cleanly on the base alpha matte
      contractPx,
      featherPx,
      decontaminate,
    });
    return bitmapToCanvas(refined);
  }, [srcCanvas, mask, contractPx, featherPx, decontaminate]);

  const renderComposite = useCallback(
    (fgCanvas: HTMLCanvasElement | null, targetBg: BgStyle): HTMLCanvasElement | null => {
      if (!srcCanvas || !fgCanvas) return null;
      const out = document.createElement('canvas');
      out.width = srcCanvas.width;
      out.height = srcCanvas.height;
      const ctx = out.getContext('2d')!;

      if (targetBg === 'dark') {
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, out.width, out.height);
      } else if (targetBg === 'light') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, out.width, out.height);
      } else if (targetBg === 'solid') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, out.width, out.height);
      } else if (targetBg === 'gradient') {
        const g = ctx.createLinearGradient(0, 0, out.width, out.height);
        g.addColorStop(0, bgColor);
        g.addColorStop(1, bgGrad2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, out.width, out.height);
      } else if (targetBg === 'image' && bgImage) {
        const scale = Math.max(out.width / bgImage.width, out.height / bgImage.height);
        const dw = bgImage.width * scale;
        const dh = bgImage.height * scale;
        ctx.drawImage(bgImage, (out.width - dw) / 2, (out.height - dh) / 2, dw, dh);
      }

      ctx.drawImage(fgCanvas, 0, 0);
      return out;
    },
    [srcCanvas, bgColor, bgGrad2, bgImage]
  );

  // Paint active composite onto the visible display canvas
  useEffect(() => {
    if (!refinedForegroundCanvas || !canvasRef.current) return;
    const comp = renderComposite(refinedForegroundCanvas, bgStyle);
    if (!comp) return;
    const view = canvasRef.current;
    view.width = comp.width;
    view.height = comp.height;
    const ctx = view.getContext('2d')!;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.drawImage(comp, 0, 0);
  }, [refinedForegroundCanvas, bgStyle, renderComposite]);

  const handleFileUpload = async (files: FileList | null) => {
    const first = files?.[0];
    if (!first) return;
    try {
      const img = await loadImageFromBlob(first);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      loadSource(c, first.name, true);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'Could not decode image file.');
    }
  };

  const handleLoadSample = async (sample: RealisticSampleItem) => {
    try {
      if (sample.procedural) {
        const c = createSampleCanvas('pig-cutout');
        loadSource(c, sample.filename, true);
      } else if (sample.url) {
        setStatusNote(`Loading ${sample.label} sample photo...`);
        const c = await loadImageUrlToCanvas(sample.url);
        loadSource(c, sample.filename, true);
      }
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'Failed to load sample image.');
    }
  };

  const pushUndoSnapshot = () => {
    if (!workingMaskRef.current) return;
    const snap = new Uint8Array(workingMaskRef.current);
    setUndoStack((prev) => [...prev.slice(-14), snap]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    workingMaskRef.current = new Uint8Array(prev);
    setMask(new Uint8Array(prev));
    setStatusNote('Undid last mask edit.');
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * e.currentTarget.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * e.currentTarget.height),
    };
  };

  const stampBrushCircle = (cx: number, cy: number, targetVal: 0 | 255) => {
    if (!srcCanvas || !workingMaskRef.current) return;
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const r = Math.max(2, Math.round(brushSize / 2));
    const featherRatio = Math.max(0.05, brushSoftness / 100);
    const innerR = r * (1 - featherRatio);
    const m = workingMaskRef.current;

    const x0 = Math.max(0, cx - r);
    const x1 = Math.min(w - 1, cx + r);
    const y0 = Math.max(0, cy - r);
    const y1 = Math.min(h - 1, cy + r);

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > r) continue;
        let strength = 1;
        if (dist > innerR && r > innerR) {
          const t = (r - dist) / (r - innerR);
          strength = t * t * (3 - 2 * t);
        }
        const idx = row + x;
        m[idx] = Math.round(m[idx] + (targetVal - m[idx]) * strength);
      }
    }
  };

  const paintStrokeLine = (from: { x: number; y: number }, to: { x: number; y: number }, targetVal: 0 | 255) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(2, brushSize * 0.22);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      stampBrushCircle(Math.round(from.x + dx * t), Math.round(from.y + dy * t), targetVal);
    }
    if (workingMaskRef.current) {
      setMask(new Uint8Array(workingMaskRef.current));
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!srcCanvas || !srcBitmapRef.current || !workingMaskRef.current || splitView) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    const bmp = srcBitmapRef.current;

    pushUndoSnapshot();
    setHasManualEdits(true);

    if (tool === 'wand') {
      const next = floodFillRemoveMask(bmp, workingMaskRef.current, pt.x, pt.y, tolerance);
      workingMaskRef.current = next;
      setMask(next);
      setStatusNote(`Magic Wand removed contiguous region at (${pt.x}, ${pt.y}).`);
    } else if (tool === 'chroma') {
      const sx = Math.max(0, Math.min(bmp.width - 1, pt.x));
      const sy = Math.max(0, Math.min(bmp.height - 1, pt.y));
      const idx = (sy * bmp.width + sx) * 4;
      const rgb: [number, number, number] = [bmp.data[idx], bmp.data[idx + 1], bmp.data[idx + 2]];
      const next = chromaKeyMask(bmp, workingMaskRef.current, rgb, tolerance, 12);
      workingMaskRef.current = next;
      setMask(next);
      setStatusNote(`Chroma Key removed rgb(${rgb.join(', ')}) globally.`);
    } else {
      paintingRef.current = true;
      lastPaintPtRef.current = pt;
      paintStrokeLine(pt, pt, tool === 'erase' ? 0 : 255);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current || (tool !== 'erase' && tool !== 'restore')) return;
    const pt = getCanvasPoint(e);
    const prev = lastPaintPtRef.current ?? pt;
    paintStrokeLine(prev, pt, tool === 'erase' ? 0 : 255);
    lastPaintPtRef.current = pt;
  };

  const onPointerUp = () => {
    paintingRef.current = false;
    lastPaintPtRef.current = null;
  };

  const handleExport = async () => {
    if (!refinedForegroundCanvas) return;
    const comp = renderComposite(refinedForegroundCanvas, bgStyle);
    if (!comp) return;
    const blob = await canvasToBlob(comp, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-nobg.png`);
  };

  // Landing Upload + Realistic Sample Picker
  if (!srcCanvas) {
    return (
      <div className="space-y-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFileUpload(e.dataTransfer.files);
          }}
          className={`comic-card relative flex flex-col items-center justify-center p-7 text-center transition-colors md:p-10 ${
            dragging ? 'bg-[#FFE4F0] ring-4 ring-[#FF5470]' : 'bg-[#FFF9F2]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              void handleFileUpload(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#FFB8D9] shadow-[3px_3px_0_#3B1F16]">
            <Upload className="h-7 w-7 text-[#3B1F16]" />
          </div>

          <p className="font-display text-xl font-extrabold text-[#3B1F16]">
            Drop any portrait, pet, or product photo here!
          </p>
          <p className="mt-1 max-w-xl text-sm font-semibold text-[#6B4436]">
            Studio-grade client-side AI (RMBG-1.4 FP16) + Full-Resolution Hair Guided Filter + Color Decontamination.
            Model caches locally in your browser — your photos never leave your device.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="comic-btn comic-btn-primary text-sm"
            >
              <Upload className="h-4 w-4" />
              Choose Photo
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSample(SAMPLE_SCENES[0])}
              className="comic-btn comic-btn-yellow text-sm"
            >
              <Sparkles className="h-4 w-4" />
              Try Portrait + Hair Sample
            </button>
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1 text-xs font-bold text-[#14532D]">
            <ShieldCheck className="h-3.5 w-3.5" />
            100% On-Device AI • Zero Server Uploads • Cached Locally After First Run
          </div>
        </div>

        {/* 1-Click Realistic Benchmark Sample Scenes */}
        <div className="comic-card bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#3B1F16]">
                Test Studio Cutout Precision in 1 Click
              </h2>
              <p className="text-xs font-semibold text-[#6B4436]">
                Real-world challenging scenes: backlit curly hair, fine pet fur, and product edges on textured backdrops.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1 text-xs font-extrabold">
              {(['studio', 'fast'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuality(q)}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    quality === q ? 'bg-[#FFD23F] text-[#3B1F16]' : 'text-[#6B4436] hover:bg-[#FFF0F6]'
                  }`}
                >
                  {AI_MODEL_PRESETS[q].shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SAMPLE_SCENES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => void handleLoadSample(sample)}
                className="group overflow-hidden rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] text-left transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#3B1F16]"
              >
                <div className="aspect-[4/3] w-full overflow-hidden border-b-2 border-[#3B1F16] bg-[#38BDF8]">
                  {sample.url ? (
                    <img
                      src={sample.url}
                      alt={sample.label}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-[#38BDF8] font-display text-sm font-extrabold text-[#3B1F16]">
                      Cartoon Pig
                    </div>
                  )}
                </div>
                <div className="p-2.5">
                  <p className="font-display text-xs font-extrabold text-[#3B1F16]">{sample.label}</p>
                  <p className="text-[11px] font-semibold text-[#6B4436]">{sample.tag}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Studio Controls */}
      <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold">Studio Cutout &amp; Matting</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                runCounterRef.current++;
                setAiBusy(false);
                setSrcCanvas(null);
              }}
              className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
            >
              New Photo
            </button>
          </div>
        </div>

        {/* AI Quality Selector + Run Button */}
        <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
              Local Neural AI Model
            </span>
            <span className="rounded-full border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#3B1F16]">
              Cached Locally
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(['studio', 'fast'] as const).map((q) => {
              const preset = AI_MODEL_PRESETS[q];
              return (
                <button
                  key={q}
                  type="button"
                  disabled={aiBusy}
                  onClick={() => setQuality(q)}
                  className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-2 text-left transition ${
                    quality === q ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]' : 'bg-white hover:bg-[#FFF9F2]'
                  }`}
                >
                  <div className="font-display text-xs font-extrabold text-[#3B1F16]">{preset.shortLabel}</div>
                  <div className="text-[10px] font-bold text-[#6B4436]">
                    {q === 'studio' ? 'RMBG-1.4 FP16 · Best Hair' : 'ORMBG · 2× Faster DL'}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={aiBusy}
            onClick={() => {
              if (srcCanvas && srcBitmapRef.current) {
                void executeAiCutout(srcCanvas, srcBitmapRef.current, quality, guidedRefine);
              }
            }}
            className="comic-btn comic-btn-primary w-full py-2.5 text-xs disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {aiBusy ? 'Running Local AI...' : `Run ${AI_MODEL_PRESETS[quality].shortLabel} AI Cutout`}
          </button>
        </div>

        {/* Edge & Matting Precision Controls */}
        <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-display text-xs font-extrabold uppercase text-[#FF5470]">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Edge &amp; Hair Matting
            </span>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border-2 border-[#3B1F16] bg-white px-3 py-2">
            <div>
              <div className="text-xs font-extrabold text-[#3B1F16]">Guided Edge Refine &amp; Hair Detail</div>
              <div className="text-[10px] font-semibold text-[#6B4436]">
                Full-res Color Guided Filter locks onto fine hair &amp; fur
              </div>
            </div>
            <input
              type="checkbox"
              checked={guidedRefine}
              onChange={(e) => handleToggleGuided(e.target.checked)}
              className="h-4 w-4 accent-[#FF5470]"
            />
          </label>

          <div>
            <div className="flex items-center justify-between text-xs font-extrabold">
              <label htmlFor="decontam-slider">Color Decontamination (Defringe)</label>
              <span className="text-[#FF5470]">{decontaminate}%</span>
            </div>
            <input
              id="decontam-slider"
              type="range"
              min={0}
              max={100}
              value={decontaminate}
              onChange={(e) => setDecontaminate(Number(e.target.value))}
              className="pig-slider mt-1"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-extrabold">
              <label htmlFor="shift-slider">Edge Shift (Contract / Expand)</label>
              <span>{contractPx > 0 ? `Contract ${contractPx}px` : contractPx < 0 ? `Expand ${Math.abs(contractPx)}px` : '0px'}</span>
            </div>
            <input
              id="shift-slider"
              type="range"
              min={-6}
              max={6}
              value={contractPx}
              onChange={(e) => setContractPx(Number(e.target.value))}
              className="pig-slider mt-1"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-extrabold">
              <label htmlFor="feather-slider">Smooth / Feather</label>
              <span>{featherPx}px</span>
            </div>
            <input
              id="feather-slider"
              type="range"
              min={0}
              max={8}
              value={featherPx}
              onChange={(e) => setFeatherPx(Number(e.target.value))}
              className="pig-slider mt-1"
            />
          </div>
        </div>

        {/* Touch-Up Brush & Manual Selection Tools */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
              Touch-Up Brush &amp; Manual Tools
            </label>
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold disabled:opacity-40"
            >
              <Undo2 className="h-3 w-3" /> Undo ({undoStack.length})
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['restore', 'Restore Brush', Paintbrush],
                ['erase', 'Erase Brush', Eraser],
                ['wand', 'Magic Wand', Wand2],
                ['chroma', 'Chroma Key', Pipette],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTool(id);
                  if (splitView) setSplitView(false);
                }}
                className={`comic-btn py-2 text-xs ${tool === id && !splitView ? 'comic-btn-pink' : 'comic-btn-white'}`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          {tool === 'wand' || tool === 'chroma' ? (
            <div>
              <label className="text-xs font-extrabold">Color Tolerance: {tolerance}%</label>
              <input
                type="range"
                min={5}
                max={85}
                value={tolerance}
                onChange={(e) => setTolerance(Number(e.target.value))}
                className="pig-slider mt-1"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-extrabold">Brush Size: {brushSize}px</label>
                <input
                  type="range"
                  min={4}
                  max={120}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="pig-slider mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold">Softness: {brushSoftness}%</label>
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={brushSoftness}
                  onChange={(e) => setBrushSoftness(Number(e.target.value))}
                  className="pig-slider mt-1"
                />
              </div>
            </div>
          )}
        </div>

        {/* Backdrop Replacement Controls */}
        <div className="space-y-2">
          <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Backdrop Preview &amp; Replacement
          </p>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {(
              [
                ['transparent', 'Checker'],
                ['dark', 'Dark'],
                ['light', 'Light'],
                ['solid', 'Color'],
                ['gradient', 'Grad'],
                ['image', 'Photo'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setBgStyle(k)}
                className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold transition ${
                  bgStyle === k ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]' : 'bg-white hover:bg-[#FFF9F2]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {(bgStyle === 'solid' || bgStyle === 'gradient') && (
            <div className="flex items-center gap-3 pt-1">
              <label className="flex items-center gap-1.5 text-xs font-bold">
                Color 1
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-7 w-10 rounded border-2 border-[#3B1F16]"
                />
              </label>
              {bgStyle === 'gradient' && (
                <label className="flex items-center gap-1.5 text-xs font-bold">
                  Color 2
                  <input
                    type="color"
                    value={bgGrad2}
                    onChange={(e) => setBgGrad2(e.target.value)}
                    className="h-7 w-10 rounded border-2 border-[#3B1F16]"
                  />
                </label>
              )}
            </div>
          )}

          {bgStyle === 'image' && (
            <label className="comic-btn comic-btn-sky w-full cursor-pointer py-1.5 text-xs">
              Upload Replacement Photo Backdrop
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setBgImage(await loadImageFromBlob(f));
                }}
              />
            </label>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap gap-2 pt-1">
          {aiGuidedMask && hasManualEdits && (
            <button
              type="button"
              onClick={() => {
                const base = guidedRefine ? aiGuidedMask : (aiRawMask ?? aiGuidedMask);
                workingMaskRef.current = new Uint8Array(base);
                setMask(new Uint8Array(base));
                setHasManualEdits(false);
                setStatusNote('Reset mask back to AI cutout.');
              }}
              className="comic-btn comic-btn-white text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset to AI
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!srcCanvas) return;
              pushUndoSnapshot();
              const full = new Uint8Array(srcCanvas.width * srcCanvas.height).fill(255);
              workingMaskRef.current = full;
              setMask(full);
              setHasManualEdits(true);
              setStatusNote('Restored full original image.');
            }}
            className="comic-btn comic-btn-white text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Restore All
          </button>
          <button
            type="button"
            disabled={aiBusy}
            onClick={handleExport}
            className="comic-btn comic-btn-green flex-1 py-2.5 text-sm disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Export PNG
          </button>
        </div>
      </div>

      {/* Right Interactive Inspection & Touch-Up Stage */}
      <div className="comic-card flex flex-col bg-white p-4 lg:col-span-7">
        {/* Stage Header: Status + View Split + Zoom */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSplitView((v) => !v)}
              disabled={aiBusy}
              className={`comic-btn px-3 py-1.5 text-xs ${splitView ? 'comic-btn-yellow' : 'comic-btn-white'}`}
            >
              <SplitSquareHorizontal className="h-3.5 w-3.5" />
              {splitView ? 'Exit Split View' : 'Before / After Split'}
            </button>

            <div className="flex items-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-1.5 py-1">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="rounded-lg p-1 hover:bg-[#FFD23F]"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-w-[44px] text-center text-xs font-extrabold"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="rounded-lg p-1 hover:bg-[#FFD23F]"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Quick sample switcher chips */}
          <div className="flex flex-wrap items-center gap-1">
            {SAMPLE_SCENES.slice(0, 3).map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={aiBusy}
                onClick={() => void handleLoadSample(s)}
                className="rounded-lg border border-[#3B1F16] bg-[#FFF9F2] px-2 py-1 text-[11px] font-bold hover:bg-[#FFD23F] disabled:opacity-40"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Status / Honest Error Banner */}
        {aiError ? (
          <div className="mb-3 space-y-2 rounded-2xl border-2 border-[#991B1B] bg-[#FEE2E2] p-3 text-xs font-bold text-[#7F1D1D]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-extrabold">Local AI Model Unavailable</p>
                <p className="mt-0.5 font-semibold">{aiError}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pl-6">
              <button
                type="button"
                onClick={() => {
                  if (srcCanvas && srcBitmapRef.current) {
                    void executeAiCutout(srcCanvas, srcBitmapRef.current, quality, guidedRefine);
                  }
                }}
                className="comic-btn comic-btn-primary py-1 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry AI Cutout
              </button>
              <button
                type="button"
                onClick={() => {
                  setAiError(null);
                  setTool('wand');
                  setStatusNote('Manual Magic Wand active — click any background area to remove it.');
                }}
                className="comic-btn comic-btn-white py-1 text-xs"
              >
                <Wand2 className="h-3.5 w-3.5" /> Use Magic Wand / Chroma Key
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="bg-status-note"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs font-bold text-[#3B1F16]"
          >
            <span className="flex items-center gap-1.5">
              {aiMeta && !aiBusy && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />}
              {statusNote}
            </span>
            {aiMeta && !aiBusy && (
              <span className="rounded-full border border-[#3B1F16] bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#14532D]">
                {aiMeta.provider} · {aiMeta.fromCache ? 'Cached' : 'Model Cached'}
              </span>
            )}
          </div>
        )}

        {/* Main Canvas Viewport */}
        {aiBusy ? (
          <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] bg-[#FFF9F2] p-6">
            <PigSpinner label={statusNote} progress={aiProgress} />
            <p className="mt-3 max-w-md text-center text-xs font-semibold text-[#6B4436]">
              100% client-side ONNX neural segmentation. Weights cache in your browser so future cutouts start instantly!
            </p>
          </div>
        ) : (
          <div className="checkerboard-bg relative flex min-h-[420px] flex-1 items-center justify-center overflow-auto rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
            <div
              className="relative inline-flex origin-center items-center justify-center transition-transform"
              style={{ transform: `scale(${zoom})` }}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{
                  aspectRatio: `${srcCanvas.width} / ${srcCanvas.height}`,
                }}
                className={`block h-auto max-h-[500px] w-auto max-w-full touch-none rounded-lg ${
                  splitView ? 'cursor-ew-resize' : 'cursor-crosshair'
                }`}
              />

              {/* Interactive Before/After Split Overlay */}
              {splitView && srcPreviewUrl && (
                <>
                  <div
                    className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg"
                    style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                  >
                    <img
                      src={srcPreviewUrl}
                      alt="Original Before"
                      draggable={false}
                      className="block h-full w-full object-fill"
                    />
                  </div>
                  <div
                    className="pointer-events-none absolute inset-y-0 z-10 w-1 bg-[#3B1F16]"
                    style={{ left: `${splitPct}%` }}
                  >
                    <div className="absolute top-1/2 -left-4 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#3B1F16] bg-[#FFD23F] text-xs font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
                      ↔
                    </div>
                  </div>
                  <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded-full border-2 border-[#3B1F16] bg-[#FFF9F2] px-2.5 py-0.5 font-display text-[11px] font-extrabold text-[#3B1F16]">
                    Original
                  </span>
                  <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded-full border-2 border-[#3B1F16] bg-[#57CC99] px-2.5 py-0.5 font-display text-[11px] font-extrabold text-[#3B1F16]">
                    AI Cutout
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={splitPct}
                    onChange={(e) => setSplitPct(Number(e.target.value))}
                    aria-label="Before and after split comparison"
                    className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
                  />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
