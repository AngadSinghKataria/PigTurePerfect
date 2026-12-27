import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Lock, Unlock, Sparkles, ZoomIn, RefreshCw } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, formatBytes } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import {
  physicalToPixels,
  resampleBitmap,
  type ResampleAlgorithm,
} from '@/lib/engines/resample';
import { createSampleCanvas } from '@/lib/sampleImages';

type Unit = 'px' | '%' | 'cm' | 'in';

const PRESETS = [
  { label: 'Instagram Square', w: 1080, h: 1080 },
  { label: 'Instagram Story / Reel', w: 1080, h: 1920 },
  { label: 'YouTube Thumbnail', w: 1280, h: 720 },
  { label: 'Full HD 1080p', w: 1920, h: 1080 },
  { label: '4K UHD', w: 3840, h: 2160 },
  { label: '4×6 Print (300 DPI)', w: 1200, h: 1800 },
  { label: 'Thumbnail 256px', w: 256, h: 256 },
];

const ALGORITHMS: Array<{ id: ResampleAlgorithm; label: string; desc: string }> = [
  { id: 'lanczos3', label: 'Super Sharp Resize (Lanczos-3)', desc: 'Best all-around crispness for everyday photos' },
  { id: 'bicubic', label: 'Smooth Photo Resize (Bicubic)', desc: 'Soft, natural edges for portraits and graphics' },
  { id: 'progressive', label: 'Sharp Thumbnail (Multi-Step)', desc: 'Extra crisp when shrinking big photos way down' },
  { id: 'edge-upscale', label: 'Crisp Enlarge (Sharpened)', desc: 'Makes small photos bigger while keeping edges clear' },
  { id: 'bilinear', label: 'Fast Smooth (Bilinear)', desc: 'Quick everyday resize for fast previews' },
  { id: 'nearest', label: 'Chunky Pixel Art (Nearest)', desc: 'Zero blur — keeps retro sprites & pixel art crisp' },
];

export const ResizeTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('image.png');
  const [unit, setUnit] = useState<Unit>('px');
  const [dpi, setDpi] = useState(300);
  const [widthVal, setWidthVal] = useState(960);
  const [heightVal, setHeightVal] = useState(640);
  const [lockAspect, setLockAspect] = useState(true);
  const [algorithm, setAlgorithm] = useState<ResampleAlgorithm>('lanczos3');
  const [sharpenAmount, setSharpenAmount] = useState(0.65);
  const [exportFormat, setExportFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [quality, setQuality] = useState(92);

  const [outCanvas, setOutCanvas] = useState<HTMLCanvasElement | null>(null);
  const [outBytes, setOutBytes] = useState<number>(0);
  const [processing, setProcessing] = useState(false);

  // Loupe state (defaults to image center so detail comparison is visible immediately)
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [loupePos, setLoupePos] = useState<{ x: number; y: number } | null>({ x: 0.5, y: 0.5 });
  const [loupeZoom, setLoupeZoom] = useState(4);
  const beforeLoupeRef = useRef<HTMLCanvasElement>(null);
  const afterLoupeRef = useRef<HTMLCanvasElement>(null);

  const loadSource = useCallback((canvas: HTMLCanvasElement, name: string) => {
    setSrcCanvas(canvas);
    setFileName(name);
    setUnit('px');
    setWidthVal(canvas.width);
    setHeightVal(canvas.height);
    setOutCanvas(canvas);
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const targetPxW = srcCanvas ? Math.min(6000, physicalToPixels(widthVal, unit, srcCanvas.width, dpi)) : 1;
  const targetPxH = srcCanvas ? Math.min(6000, physicalToPixels(heightVal, unit, srcCanvas.height, dpi)) : 1;

  const runResize = useCallback(async () => {
    if (!srcCanvas) return;
    setProcessing(true);
    await new Promise((r) => setTimeout(r, 15));
    try {
      const bmp = canvasToBitmap(srcCanvas);
      const resized = resampleBitmap(bmp, targetPxW, targetPxH, algorithm, sharpenAmount);
      const c = bitmapToCanvas(resized);
      setOutCanvas(c);
      const blob = await canvasToBlob(c, exportFormat, quality / 100);
      setOutBytes(blob.size);
    } finally {
      setProcessing(false);
    }
  }, [srcCanvas, targetPxW, targetPxH, algorithm, sharpenAmount, exportFormat, quality]);

  useEffect(() => {
    if (srcCanvas) {
      const timer = setTimeout(() => {
        runResize();
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [srcCanvas, targetPxW, targetPxH, algorithm, sharpenAmount, exportFormat, quality]);

  // Update zoomable before/after loupe canvases
  useEffect(() => {
    if (!loupePos || !srcCanvas || !outCanvas) return;
    const drawLoupe = (target: HTMLCanvasElement | null, source: HTMLCanvasElement) => {
      if (!target) return;
      const ctx = target.getContext('2d')!;
      ctx.imageSmoothingEnabled = algorithm !== 'nearest';
      ctx.clearRect(0, 0, target.width, target.height);
      const sampleW = target.width / loupeZoom;
      const sampleH = target.height / loupeZoom;
      const sx = loupePos.x * source.width - sampleW / 2;
      const sy = loupePos.y * source.height - sampleH / 2;
      ctx.drawImage(source, sx, sy, sampleW, sampleH, 0, 0, target.width, target.height);
    };
    drawLoupe(beforeLoupeRef.current, srcCanvas);
    drawLoupe(afterLoupeRef.current, outCanvas);
  }, [loupePos, loupeZoom, srcCanvas, outCanvas, algorithm]);

  const handleWidthChange = (next: number) => {
    setWidthVal(next);
    if (lockAspect && srcCanvas && next > 0) {
      if (unit === '%') {
        setHeightVal(next);
      } else {
        const ratio = srcCanvas.height / srcCanvas.width;
        setHeightVal(unit === 'px' ? Math.max(1, Math.round(next * ratio)) : +(next * ratio).toFixed(2));
      }
    }
  };

  const handleHeightChange = (next: number) => {
    setHeightVal(next);
    if (lockAspect && srcCanvas && next > 0) {
      if (unit === '%') {
        setWidthVal(next);
      } else {
        const ratio = srcCanvas.width / srcCanvas.height;
        setWidthVal(unit === 'px' ? Math.max(1, Math.round(next * ratio)) : +(next * ratio).toFixed(2));
      }
    }
  };

  const switchUnit = (nextUnit: Unit) => {
    if (!srcCanvas) return;
    const pxW = targetPxW;
    const pxH = targetPxH;
    setUnit(nextUnit);
    if (nextUnit === 'px') {
      setWidthVal(pxW);
      setHeightVal(pxH);
    } else if (nextUnit === '%') {
      setWidthVal(Math.round((pxW / srcCanvas.width) * 100));
      setHeightVal(Math.round((pxH / srcCanvas.height) * 100));
    } else if (nextUnit === 'in') {
      setWidthVal(+(pxW / dpi).toFixed(2));
      setHeightVal(+(pxH / dpi).toFixed(2));
    } else {
      setWidthVal(+((pxW / dpi) * 2.54).toFixed(2));
      setHeightVal(+((pxH / dpi) * 2.54).toFixed(2));
    }
  };

  const handleExport = async () => {
    if (!outCanvas) return;
    const blob = await canvasToBlob(outCanvas, exportFormat, quality / 100);
    const ext = exportFormat.split('/')[1];
    const base = fileName.replace(/\.[^.]+$/, '');
    downloadBlob(blob, `${base}-${targetPxW}x${targetPxH}.${ext}`);
  };

  if (!srcCanvas) {
    return (
      <div className="space-y-4">
        <ImageDropzone onImageLoaded={loadSource} samplePreset="barn-portrait" sampleLabel="Try Portrait Sample" />
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => {
              const px = createSampleCanvas('pixel-pig');
              loadSource(px, 'pixel-pig-64x64.png');
              setAlgorithm('nearest');
              setWidthVal(512);
              setHeightVal(512);
            }}
            className="comic-btn comic-btn-sky text-xs"
          >
            <Sparkles className="h-4 w-4" />
            Or Try 64×64 Pixel Art Pig (Test Chunky 8× Enlarge!)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Controls Panel */}
      <div className="comic-card space-y-5 bg-white p-5 lg:col-span-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">Resize Settings</h2>
          <button
            type="button"
            onClick={() => setSrcCanvas(null)}
            className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
          >
            New Pic
          </button>
        </div>

        {/* Unit tabs */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Size Units
          </label>
          <div className="grid grid-cols-4 gap-2">
            {(['px', '%', 'cm', 'in'] as Unit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => switchUnit(u)}
                className={`comic-btn py-1.5 text-xs ${unit === u ? 'comic-btn-pink' : 'comic-btn-white'}`}
              >
                {u.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Width / Height / Lock */}
        <div className="grid grid-cols-11 items-end gap-2">
          <div className="col-span-5">
            <label className="mb-1 block text-xs font-extrabold">Width ({unit})</label>
            <input
              type="number"
              min={0.1}
              step={unit === 'px' || unit === '%' ? 1 : 0.1}
              value={widthVal}
              onChange={(e) => handleWidthChange(Number(e.target.value))}
              className="comic-input w-full text-sm"
            />
          </div>
          <div className="col-span-1 flex justify-center pb-1">
            <button
              type="button"
              onClick={() => setLockAspect((v) => !v)}
              title={lockAspect ? 'Aspect Ratio Locked' : 'Aspect Ratio Unlocked'}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border-2 border-[#3B1F16] ${
                lockAspect ? 'bg-[#FFD23F]' : 'bg-white'
              }`}
            >
              {lockAspect ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            </button>
          </div>
          <div className="col-span-5">
            <label className="mb-1 block text-xs font-extrabold">Height ({unit})</label>
            <input
              type="number"
              min={0.1}
              step={unit === 'px' || unit === '%' ? 1 : 0.1}
              value={heightVal}
              onChange={(e) => handleHeightChange(Number(e.target.value))}
              className="comic-input w-full text-sm"
            />
          </div>
        </div>

        {(unit === 'cm' || unit === 'in') && (
          <div>
            <label className="mb-1 block text-xs font-extrabold">Print Sharpness (DPI): {dpi}</label>
            <input
              type="range"
              min={72}
              max={600}
              step={12}
              value={dpi}
              onChange={(e) => setDpi(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
        )}

        {/* Quick Scale Buttons + Presets */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Social &amp; Print Presets
          </label>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setUnit('px');
                  setLockAspect(false);
                  setWidthVal(p.w);
                  setHeightVal(p.h);
                }}
                className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-2.5 py-1 text-[11px] font-bold hover:bg-[#FFD23F]"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Resampling Algorithm */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Resize Quality Mode
          </label>
          <div className="space-y-1.5">
            {ALGORITHMS.map((alg) => (
              <button
                key={alg.id}
                type="button"
                onClick={() => setAlgorithm(alg.id)}
                className={`w-full rounded-xl border-2 border-[#3B1F16] px-3 py-2 text-left transition-colors ${
                  algorithm === alg.id ? 'bg-[#FFB8D9] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                }`}
              >
                <p className="font-display text-xs font-extrabold text-[#3B1F16]">{alg.label}</p>
                <p className="text-[11px] font-semibold text-[#5C3629]">{alg.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {algorithm === 'edge-upscale' && (
          <div>
            <label className="mb-1 block text-xs font-extrabold">
              Extra Edge Sharpness: {Math.round(sharpenAmount * 100)}%
            </label>
            <input
              type="range"
              min={0.1}
              max={1.5}
              step={0.05}
              value={sharpenAmount}
              onChange={(e) => setSharpenAmount(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
        )}

        {/* Export format & Download */}
        <div className="space-y-3 border-t-2 border-[#3B1F16]/15 pt-4">
          <div className="grid grid-cols-3 gap-2">
            {(['image/png', 'image/jpeg', 'image/webp'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setExportFormat(fmt)}
                className={`comic-btn py-1.5 text-xs ${exportFormat === fmt ? 'comic-btn-yellow' : 'comic-btn-white'}`}
              >
                {fmt.split('/')[1].toUpperCase()}
              </button>
            ))}
          </div>
          {exportFormat !== 'image/png' && (
            <div>
              <label className="mb-1 block text-xs font-extrabold">Quality: {quality}%</label>
              <input
                type="range"
                min={30}
                max={100}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="pig-slider"
              />
            </div>
          )}
          <button
            type="button"
            onClick={handleExport}
            disabled={processing || !outCanvas}
            className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
          >
            <Download className="h-4 w-4" />
            Save Resized Pic ({targetPxW}×{targetPxH} • {formatBytes(outBytes)})
          </button>
        </div>
      </div>

      {/* Live Preview & Zoomable Loupe */}
      <div className="space-y-4 lg:col-span-7">
        <div className="comic-card bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
            <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-1">
              Before: {srcCanvas.width} × {srcCanvas.height} px
            </span>
            <span className="rounded-full border-2 border-[#3B1F16] bg-[#57CC99] px-3 py-1">
              New Size: {targetPxW} × {targetPxH} px {processing ? '(Updating...)' : ''}
            </span>
            <button
              type="button"
              onClick={runResize}
              className="comic-btn comic-btn-white px-2.5 py-1 text-[11px]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>

          <div
            ref={previewContainerRef}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setLoupePos({
                x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
              });
            }}
            onMouseLeave={() => setLoupePos({ x: 0.5, y: 0.5 })}
            className="checkerboard-bg relative flex min-h-[320px] cursor-crosshair items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-3"
          >
            {outCanvas && (
              <img
                src={outCanvas.toDataURL('image/png')}
                alt="Resized preview"
                className="max-h-[420px] max-w-full rounded-lg object-contain"
                style={{ imageRendering: algorithm === 'nearest' ? 'pixelated' : 'auto' }}
              />
            )}
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-full border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-0.5 text-[11px] font-extrabold">
              Hover pic to zoom in {loupeZoom}×
            </span>
          </div>
        </div>

        {/* Zoomable Before/After Loupe Comparison */}
        <div className="comic-card-pink p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
              <ZoomIn className="h-4 w-4 text-[#FF5470]" />
              Close-Up Detail Zoom ({loupeZoom}×)
            </p>
            <div className="flex items-center gap-2 text-xs font-bold">
              <span>Zoom:</span>
              {[2, 4, 8].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setLoupeZoom(z)}
                  className={`rounded-lg border-2 border-[#3B1F16] px-2 py-0.5 ${
                    loupeZoom === z ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                >
                  {z}×
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="text-center">
              <p className="mb-1 text-[11px] font-extrabold uppercase text-[#6B4436]">Original Pic</p>
              <canvas
                ref={beforeLoupeRef}
                width={220}
                height={140}
                className="checkerboard-bg mx-auto w-full rounded-xl border-2 border-[#3B1F16]"
              />
            </div>
            <div className="text-center">
              <p className="mb-1 text-[11px] font-extrabold uppercase text-[#FF5470]">
                Resized Preview
              </p>
              <canvas
                ref={afterLoupeRef}
                width={220}
                height={140}
                className="checkerboard-bg mx-auto w-full rounded-xl border-2 border-[#3B1F16]"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
