import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Sparkles, X } from 'lucide-react';
import type { RawBitmap } from '@/lib/engines/resample';
import type { SelectionMask } from '@/lib/engines/selection';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  drawSelectionContourAnts,
  extractSelectionContours,
  type SelectionContours,
} from '@/lib/studio/selection/contourAnts';
import type { RefineEdgeOptions, RefineEdgeResult } from '@/lib/studio/selection/modifySelection';
import { WorkerCancelledError } from '@/lib/studio/worker/workerClient';

interface RefineEdgeModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type PreviewMode = 'overlay' | 'on-white' | 'on-black' | 'ants' | 'mask';
type OutputMode = 'selection' | 'layer-mask' | 'new-masked-layer';

const DEFAULT_OPTIONS: RefineEdgeOptions = {
  edgeRadius: 6,
  smooth: 2,
  feather: 1,
  contrast: 12,
  shiftEdge: 0,
  decontaminate: false,
  decontaminateAmount: 65,
};

function downsampleForPreview(
  src: RawBitmap,
  mask: SelectionMask,
  maxSide = 680
): { src: RawBitmap; mask: SelectionMask } {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxSide) {
    return {
      src,
      mask: { width: mask.width, height: mask.height, data: new Uint8Array(mask.data) },
    };
  }
  const scale = maxSide / longest;
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));

  const sc = document.createElement('canvas');
  sc.width = src.width;
  sc.height = src.height;
  sc.getContext('2d')!.putImageData(
    new ImageData(new Uint8ClampedArray(src.data), src.width, src.height),
    0,
    0
  );
  const dstC = document.createElement('canvas');
  dstC.width = w;
  dstC.height = h;
  dstC.getContext('2d')!.drawImage(sc, 0, 0, w, h);
  const dstImg = dstC.getContext('2d')!.getImageData(0, 0, w, h);

  const mc = document.createElement('canvas');
  mc.width = mask.width;
  mc.height = mask.height;
  const mRgba = new Uint8ClampedArray(mask.width * mask.height * 4);
  for (let i = 0; i < mask.data.length; i++) {
    const v = mask.data[i];
    mRgba[i * 4] = v;
    mRgba[i * 4 + 1] = v;
    mRgba[i * 4 + 2] = v;
    mRgba[i * 4 + 3] = 255;
  }
  mc.getContext('2d')!.putImageData(new ImageData(mRgba, mask.width, mask.height), 0, 0);
  const dstM = document.createElement('canvas');
  dstM.width = w;
  dstM.height = h;
  dstM.getContext('2d')!.drawImage(mc, 0, 0, w, h);
  const mImg = dstM.getContext('2d')!.getImageData(0, 0, w, h).data;
  const outMask = new Uint8Array(w * h);
  for (let i = 0; i < outMask.length; i++) outMask[i] = mImg[i * 4];

  return {
    src: { width: w, height: h, data: dstImg.data },
    mask: { width: w, height: h, data: outMask },
  };
}

export const RefineEdgeModal: React.FC<RefineEdgeModalProps> = ({ engine, snap }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fullSrcRef = useRef<RawBitmap | null>(null);
  const fullMaskRef = useRef<SelectionMask | null>(null);
  const proxyRef = useRef<{ src: RawBitmap; mask: SelectionMask } | null>(null);
  const contoursRef = useRef<SelectionContours | null>(null);

  const [options, setOptions] = useState<RefineEdgeOptions>(DEFAULT_OPTIONS);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('overlay');
  const [outputMode, setOutputMode] = useState<OutputMode>('layer-mask');
  const [previewResult, setPreviewResult] = useState<RefineEdgeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lastMs, setLastMs] = useState<number | null>(null);
  const [viaWorker, setViaWorker] = useState(false);

  // Snapshot source bitmap & selection mask when modal opens
  useEffect(() => {
    if (!snap.refineEdgeModalOpen || !snap.selection) return;
    const fullSrc = engine.getSelectionSourceBitmap(true);
    const fullMask: SelectionMask = {
      width: snap.selection.width,
      height: snap.selection.height,
      data: new Uint8Array(snap.selection.data),
    };
    fullSrcRef.current = fullSrc;
    fullMaskRef.current = fullMask;
    proxyRef.current = downsampleForPreview(fullSrc, fullMask, 680);
    setOptions(DEFAULT_OPTIONS);
    setPreviewMode('overlay');
    setOutputMode('layer-mask');
  }, [snap.refineEdgeModalOpen, engine]);

  // Run cancellable Worker matting RPC on proxy whenever sliders change
  useEffect(() => {
    if (!snap.refineEdgeModalOpen || !proxyRef.current) return;
    let alive = true;
    setBusy(true);

    engine.workerClient
      .runRefineEdge(
        proxyRef.current.src,
        proxyRef.current.mask,
        options,
        'refine-edge-preview'
      )
      .then(({ refined, durationMs, viaWorker: usedWorker }) => {
        if (!alive) return;
        setPreviewResult(refined);
        contoursRef.current = extractSelectionContours(refined.mask, 128);
        setLastMs(durationMs);
        setViaWorker(usedWorker);
        setBusy(false);
      })
      .catch((err) => {
        if (!alive || err instanceof WorkerCancelledError) return;
        setBusy(false);
      });

    return () => {
      alive = false;
    };
  }, [snap.refineEdgeModalOpen, options, engine]);

  // Render preview (with 60fps polyline marching ants in 'ants' mode!)
  useEffect(() => {
    const canvas = canvasRef.current;
    const proxy = proxyRef.current;
    if (!snap.refineEdgeModalOpen || !canvas || !proxy) return;

    const w = proxy.src.width;
    const h = proxy.src.height;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const srcData = previewResult?.decontaminatedRgba ?? proxy.src.data;
    const maskData = previewResult?.mask.data ?? proxy.mask.data;

    const img = ctx.createImageData(w, h);
    const dst = img.data;

    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const a = maskData[i] / 255;
      const sr = srcData[p];
      const sg = srcData[p + 1];
      const sb = srcData[p + 2];

      if (previewMode === 'mask') {
        const g = Math.round(a * 255);
        dst[p] = g;
        dst[p + 1] = g;
        dst[p + 2] = g;
        dst[p + 3] = 255;
      } else if (previewMode === 'on-white') {
        dst[p] = Math.round(sr * a + 255 * (1 - a));
        dst[p + 1] = Math.round(sg * a + 255 * (1 - a));
        dst[p + 2] = Math.round(sb * a + 255 * (1 - a));
        dst[p + 3] = 255;
      } else if (previewMode === 'on-black') {
        dst[p] = Math.round(sr * a + 18 * (1 - a));
        dst[p + 1] = Math.round(sg * a + 16 * (1 - a));
        dst[p + 2] = Math.round(sb * a + 22 * (1 - a));
        dst[p + 3] = 255;
      } else if (previewMode === 'ants') {
        dst[p] = sr;
        dst[p + 1] = sg;
        dst[p + 2] = sb;
        dst[p + 3] = 255;
      } else {
        // Warm pink overlay outside selection (classic Rubylith / Piggy pink mask)
        const inv = (1 - a) * 0.58;
        dst[p] = Math.round(sr * (1 - inv) + 255 * inv);
        dst[p + 1] = Math.round(sg * (1 - inv) + 84 * inv);
        dst[p + 2] = Math.round(sb * (1 - inv) + 112 * inv);
        dst[p + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    if (previewMode !== 'ants') return;

    let raf = 0;
    let dashOffset = 0;
    const drawAntsFrame = () => {
      ctx.putImageData(img, 0, 0);
      if (contoursRef.current) {
        drawSelectionContourAnts(
          ctx,
          contoursRef.current,
          { zoom: 1, panX: 0, panY: 0 },
          w,
          h,
          dashOffset
        );
      }
      dashOffset = (dashOffset + 0.35) % 10;
      raf = requestAnimationFrame(drawAntsFrame);
    };
    raf = requestAnimationFrame(drawAntsFrame);
    return () => cancelAnimationFrame(raf);
  }, [snap.refineEdgeModalOpen, previewResult, previewMode]);

  if (!snap.refineEdgeModalOpen) return null;

  const handleApply = async () => {
    const fullSrc = fullSrcRef.current;
    const fullMask = fullMaskRef.current;
    if (!fullSrc || !fullMask) return;
    setApplying(true);
    try {
      const { refined } = await engine.workerClient.runRefineEdge(
        fullSrc,
        fullMask,
        options,
        'refine-edge-apply'
      );
      engine.applyRefineEdgeOutput(
        refined.mask,
        outputMode,
        options.decontaminate ? refined.decontaminatedRgba : undefined
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      data-refine-edge-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/55 p-3 backdrop-blur-[2px]"
      onClick={() => engine.setRefineEdgeModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Refine Hair & Edges (Select & Mask)"
        className="comic-card max-h-[92vh] w-full max-w-5xl overflow-y-auto bg-white p-3.5 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#3B1F16]/15 pb-2.5">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-[#3B1F16] sm:text-lg">
              <Sparkles className="h-5 w-5 text-[#FF5470]" /> Refine Hair &amp; Edges (Select &amp; Mask)
            </h3>
            <p className="text-xs font-semibold text-[#5C3629]">
              Powered by our smart on-device Guided Filter &amp; Color Halo Cleanup — lock onto wispy hair, fur, and crisp outlines!
            </p>
          </div>
          <button
            type="button"
            onClick={() => engine.setRefineEdgeModalOpen(false)}
            className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1.5 hover:bg-[#FFF0F6]"
            aria-label="Close Refine Edge"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 grid min-w-0 gap-4 lg:grid-cols-12">
          {/* Live Preview Stage */}
          <div className="flex min-w-0 flex-col gap-2 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Refine Edge preview mode"
                className="inline-flex flex-wrap gap-0.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-0.5 text-[10px] font-extrabold"
              >
                {(
                  [
                    ['overlay', 'Overlay'],
                    ['on-white', 'On White'],
                    ['on-black', 'On Black'],
                    ['ants', 'Marching Ants'],
                    ['mask', 'B&W Mask'],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    data-refine-preview-mode={mode}
                    onClick={() => setPreviewMode(mode)}
                    className={`rounded-lg px-2 py-1 transition-colors ${
                      previewMode === mode ? 'bg-[#FFD23F] text-[#3B1F16]' : 'text-[#5C3629] hover:bg-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <span className="rounded-lg border border-[#3B1F16]/30 bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#14532D]">
                {busy
                  ? 'Refining...'
                  : lastMs !== null
                    ? `${viaWorker ? 'Worker' : 'Local'} • ${lastMs}ms`
                    : 'Ready'}
              </span>
            </div>

            <div className="checkerboard-bg flex max-h-[420px] min-h-[240px] items-center justify-center overflow-hidden rounded-2xl border-2 border-[#3B1F16] p-2">
              <canvas
                ref={canvasRef}
                className="max-h-[395px] max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          </div>

          {/* Refinement Sliders & Output Selector */}
          <div className="flex min-w-0 flex-col justify-between gap-3 lg:col-span-5">
            <div className="space-y-2.5 text-xs">
              <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
                <p className="font-display text-xs font-extrabold text-[#3B1F16]">
                  Edge Detection &amp; Polish
                </p>

                <div>
                  <label className="font-bold">
                    Smart Hair &amp; Edge Lock (Guided Radius): {options.edgeRadius}px
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={options.edgeRadius}
                    onChange={(e) => setOptions((o) => ({ ...o, edgeRadius: Number(e.target.value) }))}
                    className="pig-slider"
                    data-refine-slider="edgeRadius"
                  />
                </div>

                <div>
                  <label className="font-bold">Smooth Edges: {options.smooth}px</label>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    value={options.smooth}
                    onChange={(e) => setOptions((o) => ({ ...o, smooth: Number(e.target.value) }))}
                    className="pig-slider"
                    data-refine-slider="smooth"
                  />
                </div>

                <div>
                  <label className="font-bold">Soft Feather: {options.feather}px</label>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    value={options.feather}
                    onChange={(e) => setOptions((o) => ({ ...o, feather: Number(e.target.value) }))}
                    className="pig-slider"
                    data-refine-slider="feather"
                  />
                </div>

                <div>
                  <label className="font-bold">Edge Crispness (Contrast): {options.contrast}%</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={options.contrast}
                    onChange={(e) => setOptions((o) => ({ ...o, contrast: Number(e.target.value) }))}
                    className="pig-slider"
                    data-refine-slider="contrast"
                  />
                </div>

                <div>
                  <label className="font-bold">
                    Nudge Edge (Shift Edge): {options.shiftEdge > 0 ? `+${options.shiftEdge}` : options.shiftEdge}%
                  </label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={options.shiftEdge}
                    onChange={(e) => setOptions((o) => ({ ...o, shiftEdge: Number(e.target.value) }))}
                    className="pig-slider"
                    data-refine-slider="shiftEdge"
                  />
                </div>
              </div>

              {/* Decontaminate Colors + Output Target */}
              <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
                <label className="flex items-center gap-2 font-display font-extrabold text-[#3B1F16]">
                  <input
                    type="checkbox"
                    checked={options.decontaminate}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setOptions((o) => ({ ...o, decontaminate: checked }));
                      if (checked && outputMode === 'selection') {
                        setOutputMode('new-masked-layer');
                      }
                    }}
                    className="accent-[#FF5470]"
                    data-refine-decontaminate
                  />
                  Clean Color Halos (Decontaminate Colors)
                </label>

                {options.decontaminate && (
                  <div>
                    <label className="text-[11px] font-bold">
                      Halo Cleanup Strength: {options.decontaminateAmount}%
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={options.decontaminateAmount}
                      onChange={(e) =>
                        setOptions((o) => ({ ...o, decontaminateAmount: Number(e.target.value) }))
                      }
                      className="pig-slider"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] font-extrabold text-[#3B1F16]">
                    Send Result To:
                  </label>
                  <select
                    value={outputMode}
                    onChange={(e) => setOutputMode(e.target.value as OutputMode)}
                    className="comic-input w-full py-1.5 text-xs"
                    data-refine-output-select
                  >
                    <option value="selection">Update Cutout (Selection)</option>
                    <option value="layer-mask">Apply as Hide/Reveal Layer Mask</option>
                    <option value="new-masked-layer">New Masked Layer (Keeps Original Safe!)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOptions(DEFAULT_OPTIONS)}
                className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => engine.setRefineEdgeModalOpen(false)}
                  className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleApply()}
                  disabled={applying}
                  data-refine-edge-apply
                  className="comic-btn comic-btn-green px-3.5 py-1.5 text-xs disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" /> {applying ? 'Applying...' : 'Apply Refined Cutout'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
