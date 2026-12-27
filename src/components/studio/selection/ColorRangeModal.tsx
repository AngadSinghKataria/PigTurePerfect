import React, { useEffect, useRef, useState } from 'react';
import { Check, Minus, Pipette, Plus, RotateCcw, X } from 'lucide-react';
import type { RawBitmap } from '@/lib/engines/resample';
import type { SelectionCombineMode, SelectionMask } from '@/lib/engines/selection';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { sampleAverageColor, type RgbColorSample } from '@/lib/studio/selection/colorRange';
import { WorkerCancelledError } from '@/lib/studio/worker/workerClient';

interface ColorRangeModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type EyedropperMode = 'pick' | 'add' | 'exclude';
type PreviewMode = 'overlay' | 'mask' | 'cutout';

function buildPreviewProxy(src: RawBitmap, maxSide = 680): RawBitmap {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxSide) return src;
  const scale = maxSide / longest;
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.putImageData(
    new ImageData(new Uint8ClampedArray(src.data), src.width, src.height),
    0,
    0
  );
  const dst = document.createElement('canvas');
  dst.width = w;
  dst.height = h;
  dst.getContext('2d')!.drawImage(c, 0, 0, w, h);
  const img = dst.getContext('2d')!.getImageData(0, 0, w, h);
  return { width: w, height: h, data: img.data };
}

function rgbToHex(c: RgbColorSample): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export const ColorRangeModal: React.FC<ColorRangeModalProps> = ({ engine, snap }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const proxyRef = useRef<RawBitmap | null>(null);
  const fullRef = useRef<RawBitmap | null>(null);

  const [samples, setSamples] = useState<RgbColorSample[]>([]);
  const [excludeSamples, setExcludeSamples] = useState<RgbColorSample[]>([]);
  const [eyedropper, setEyedropper] = useState<EyedropperMode>('pick');
  const [fuzziness, setFuzziness] = useState(48);
  const [invert, setInvert] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('overlay');
  const [combineMode, setCombineMode] = useState<SelectionCombineMode>(snap.selCombine);
  const [previewMask, setPreviewMask] = useState<SelectionMask | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastMs, setLastMs] = useState<number | null>(null);

  // Capture source bitmap once when modal opens
  useEffect(() => {
    if (!snap.colorRangeModalOpen) return;
    const full = engine.getSelectionSourceBitmap(true);
    fullRef.current = full;
    const proxy = buildPreviewProxy(full, 680);
    proxyRef.current = proxy;
    setCombineMode(snap.selCombine);

    // Seed with a sensible sample near upper-center so users see instant feedback
    const initial = sampleAverageColor(proxy, Math.round(proxy.width * 0.5), Math.round(proxy.height * 0.35), 3);
    setSamples([initial]);
    setExcludeSamples([]);
    setFuzziness(48);
    setInvert(false);
    setEyedropper('pick');
    setPreviewMode('overlay');
  }, [snap.colorRangeModalOpen, engine]);

  // Run cancellable Worker RPC whenever samples/fuzziness/invert changes
  useEffect(() => {
    if (!snap.colorRangeModalOpen || !proxyRef.current) return;
    let alive = true;
    setBusy(true);
    engine.workerClient
      .runColorRange(
        proxyRef.current,
        { samples, excludeSamples, fuzziness, invert },
        'color-range-preview'
      )
      .then(({ mask, durationMs }) => {
        if (!alive) return;
        setPreviewMask(mask);
        setLastMs(durationMs);
        setBusy(false);
      })
      .catch((err) => {
        if (!alive || err instanceof WorkerCancelledError) return;
        setBusy(false);
      });

    return () => {
      alive = false;
    };
  }, [snap.colorRangeModalOpen, samples, excludeSamples, fuzziness, invert, engine]);

  // Render live preview onto canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const proxy = proxyRef.current;
    if (!snap.colorRangeModalOpen || !canvas || !proxy) return;

    canvas.width = proxy.width;
    canvas.height = proxy.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const out = ctx.createImageData(proxy.width, proxy.height);
    const dst = out.data;
    const src = proxy.data;
    const mask = previewMask && previewMask.width === proxy.width ? previewMask.data : null;

    for (let i = 0; i < proxy.width * proxy.height; i++) {
      const p = i * 4;
      const a = mask ? mask[i] / 255 : 0;
      if (previewMode === 'mask') {
        const g = Math.round(a * 255);
        dst[p] = g;
        dst[p + 1] = g;
        dst[p + 2] = g;
        dst[p + 3] = 255;
      } else if (previewMode === 'cutout') {
        dst[p] = src[p];
        dst[p + 1] = src[p + 1];
        dst[p + 2] = src[p + 2];
        dst[p + 3] = Math.round(src[p + 3] * a);
      } else {
        // Warm dim outside selection so picked colors pop clearly
        const dim = 0.28 + 0.72 * a;
        const tint = (1 - a) * 0.35;
        dst[p] = Math.round(src[p] * dim + 255 * tint);
        dst[p + 1] = Math.round(src[p + 1] * dim + 84 * tint);
        dst[p + 2] = Math.round(src[p + 2] * dim + 112 * tint);
        dst[p + 3] = 255;
      }
    }

    ctx.putImageData(out, 0, 0);
  }, [snap.colorRangeModalOpen, previewMask, previewMode]);

  if (!snap.colorRangeModalOpen) return null;

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const proxy = proxyRef.current;
    if (!canvas || !proxy) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * proxy.width;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * proxy.height;
    const picked = sampleAverageColor(proxy, x, y, 2);

    if (eyedropper === 'pick') {
      setSamples([picked]);
    } else if (eyedropper === 'add') {
      setSamples((prev) => [...prev.slice(-7), picked]);
    } else {
      setExcludeSamples((prev) => [...prev.slice(-7), picked]);
    }
  };

  const handleApply = async () => {
    const full = fullRef.current ?? engine.getSelectionSourceBitmap(true);
    setBusy(true);
    try {
      const { mask } = await engine.workerClient.runColorRange(
        full,
        { samples, excludeSamples, fuzziness, invert },
        'color-range-apply'
      );
      engine.applyNewSelection(mask, combineMode);
      engine.setColorRangeModalOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-color-range-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/50 p-3 backdrop-blur-[2px]"
      onClick={() => engine.setColorRangeModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pick Matching Colors (Color Range)"
        className="comic-card max-h-[92vh] w-full max-w-4xl overflow-y-auto bg-white p-3.5 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#3B1F16]/15 pb-2.5">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-[#3B1F16] sm:text-lg">
              <Pipette className="h-5 w-5 text-[#FF5470]" /> Pick Matching Colors (Color Range)
            </h3>
            <p className="text-xs font-semibold text-[#5C3629]">
              Click anywhere on your picture to pick a color, then slide Color Spread (Fuzziness) to catch more shades!
            </p>
          </div>
          <button
            type="button"
            onClick={() => engine.setColorRangeModalOpen(false)}
            className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1.5 hover:bg-[#FFF0F6]"
            aria-label="Close Color Range"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 grid min-w-0 gap-4 lg:grid-cols-12">
          {/* Interactive Click-to-Sample Preview Canvas */}
          <div className="flex min-w-0 flex-col gap-2 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-0.5 text-[11px] font-extrabold">
                {(
                  [
                    ['overlay', 'Pink Overlay'],
                    ['mask', 'B&W Mask'],
                    ['cutout', 'Cutout'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewMode(id)}
                    className={`rounded-lg px-2 py-0.5 ${
                      previewMode === id ? 'bg-[#FFD23F] text-[#3B1F16]' : 'text-[#5C3629]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <span className="text-[10px] font-bold text-[#6B4436]">
                {busy ? 'Updating mask...' : lastMs !== null ? `Live preview • ${lastMs}ms` : 'Click photo to sample'}
              </span>
            </div>

            <div className="checkerboard-bg flex max-h-[380px] min-h-[220px] items-center justify-center overflow-hidden rounded-2xl border-2 border-[#3B1F16] p-2">
              <canvas
                ref={canvasRef}
                onClick={onCanvasClick}
                className="max-h-[355px] max-w-full cursor-crosshair rounded-lg object-contain shadow-sm"
                title="Click to sample a color from your canvas"
              />
            </div>
          </div>

          {/* Controls */}
          <div className="flex min-w-0 flex-col justify-between gap-3 lg:col-span-5">
            <div className="space-y-3 text-xs">
              {/* Eyedropper Mode */}
              <div className="space-y-1.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
                <p className="font-display font-extrabold text-[#3B1F16]">Eyedropper Mode</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEyedropper('pick')}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
                      eyedropper === 'pick' ? 'bg-[#FFD23F]' : 'bg-white'
                    }`}
                  >
                    <Pipette className="h-3.5 w-3.5" /> Pick
                  </button>
                  <button
                    type="button"
                    onClick={() => setEyedropper('add')}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
                      eyedropper === 'add' ? 'bg-[#57CC99]' : 'bg-white'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" /> + Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setEyedropper('exclude')}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
                      eyedropper === 'exclude' ? 'bg-[#FF85B3]' : 'bg-white'
                    }`}
                  >
                    <Minus className="h-3.5 w-3.5" /> - Skip
                  </button>
                </div>

                {/* Picked Swatches */}
                <div className="pt-1">
                  <p className="text-[10px] font-bold text-[#5C3629]">Picked Colors ({samples.length}):</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {samples.map((c, idx) => (
                      <button
                        key={`${idx}-${c.r}-${c.g}-${c.b}`}
                        type="button"
                        onClick={() => setSamples((prev) => prev.filter((_, i) => i !== idx))}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-bold"
                        title="Click to remove color swatch"
                      >
                        <span
                          className="h-3 w-3 rounded-sm border border-[#3B1F16]"
                          style={{ backgroundColor: rgbToHex(c) }}
                        />
                        ×
                      </button>
                    ))}
                  </div>
                </div>

                {excludeSamples.length > 0 && (
                  <div className="pt-1">
                    <p className="text-[10px] font-bold text-[#5C3629]">Excluded Colors ({excludeSamples.length}):</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {excludeSamples.map((c, idx) => (
                        <button
                          key={`ex-${idx}-${c.r}-${c.g}-${c.b}`}
                          type="button"
                          onClick={() => setExcludeSamples((prev) => prev.filter((_, i) => i !== idx))}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-[#FFF0F6] px-1.5 py-0.5 text-[10px] font-bold"
                        >
                          <span
                            className="h-3 w-3 rounded-sm border border-[#3B1F16]"
                            style={{ backgroundColor: rgbToHex(c) }}
                          />
                          - ×
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Fuzziness & Invert */}
              <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
                <div>
                  <label className="font-display font-extrabold text-[#3B1F16]">
                    Color Spread (Fuzziness): {fuzziness}
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={fuzziness}
                    onChange={(e) => setFuzziness(Number(e.target.value))}
                    className="pig-slider mt-1"
                    data-color-range-fuzziness
                  />
                </div>

                <label className="flex items-center gap-1.5 font-bold text-[#3B1F16]">
                  <input
                    type="checkbox"
                    checked={invert}
                    onChange={(e) => setInvert(e.target.checked)}
                    className="accent-[#FF5470]"
                  />
                  Flip Selection (Select Everything Except These Colors)
                </label>

                <div>
                  <p className="mb-1 text-[10px] font-extrabold text-[#5C3629]">Combine with Current Cutout:</p>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['replace', 'New'],
                        ['add', '+ Add'],
                        ['subtract', '- Cut'],
                        ['intersect', '∩ Overlap'],
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCombineMode(m)}
                        className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                          combineMode === m ? 'bg-[#FFD23F]' : 'bg-white'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setExcludeSamples([]);
                  setFuzziness(48);
                  setInvert(false);
                }}
                className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => engine.setColorRangeModalOpen(false)}
                  className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleApply()}
                  disabled={samples.length === 0 || busy}
                  data-color-range-apply
                  className="comic-btn comic-btn-green px-3.5 py-1.5 text-xs disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" /> Apply Color Cutout
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
