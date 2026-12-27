import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Wand2, Eraser, Paintbrush, Sparkles, RotateCcw, Pipette } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { PigSpinner } from '@/components/pigs/PigSpinner';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import {
  applyRefinedMask,
  chromaKeyMask,
  floodFillRemoveMask,
  runLocalAiBackgroundRemoval,
  smartBorderFallbackMask,
} from '@/lib/engines/backgroundRemoval';

type ToolMode = 'wand' | 'chroma' | 'erase' | 'restore';
type BgStyle = 'transparent' | 'solid' | 'gradient' | 'polka' | 'image';

export const RemoveBgTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('cutout.png');
  const [mask, setMask] = useState<Uint8Array | null>(null);
  const [tool, setTool] = useState<ToolMode>('wand');
  const [tolerance, setTolerance] = useState(34);
  const [brushSize, setBrushSize] = useState(28);
  const [contractPx, setContractPx] = useState(0);
  const [featherPx, setFeatherPx] = useState(1);
  const [decontaminate, setDecontaminate] = useState(35);

  // Background replacement
  const [bgStyle, setBgStyle] = useState<BgStyle>('transparent');
  const [bgColor, setBgColor] = useState('#FFF0F6');
  const [bgGrad2, setBgGrad2] = useState('#FFD23F');
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);

  // AI progress state
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProgress, setAiProgress] = useState(0);
  const [statusNote, setStatusNote] = useState<string>('Click on the backdrop with Magic Wand, or run Auto Local AI Cutout!');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paintingRef = useRef(false);
  const workingMaskRef = useRef<Uint8Array | null>(null);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    const full = new Uint8Array(c.width * c.height).fill(255);
    workingMaskRef.current = full;
    setMask(full);
    setStatusNote('Ready! Click any background color with Magic Wand or run Auto Local AI Cutout.');
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const renderComposite = useCallback(
    (activeMask: Uint8Array): HTMLCanvasElement | null => {
      if (!srcCanvas) return null;
      const srcBmp = canvasToBitmap(srcCanvas);
      const refined = applyRefinedMask(srcBmp, activeMask, { contractPx, featherPx, decontaminate });
      const fgCanvas = bitmapToCanvas(refined);

      const out = document.createElement('canvas');
      out.width = srcCanvas.width;
      out.height = srcCanvas.height;
      const ctx = out.getContext('2d')!;

      if (bgStyle === 'solid') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, out.width, out.height);
      } else if (bgStyle === 'gradient') {
        const g = ctx.createLinearGradient(0, 0, out.width, out.height);
        g.addColorStop(0, bgColor);
        g.addColorStop(1, bgGrad2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, out.width, out.height);
      } else if (bgStyle === 'polka') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.fillStyle = bgGrad2;
        const step = Math.max(24, Math.round(out.width / 18));
        for (let y = 0; y < out.height + step; y += step) {
          for (let x = 0; x < out.width + step; x += step) {
            ctx.beginPath();
            ctx.arc(x + ((y / step) % 2 === 0 ? 0 : step / 2), y, step * 0.22, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (bgStyle === 'image' && bgImage) {
        const scale = Math.max(out.width / bgImage.width, out.height / bgImage.height);
        const dw = bgImage.width * scale;
        const dh = bgImage.height * scale;
        ctx.drawImage(bgImage, (out.width - dw) / 2, (out.height - dh) / 2, dw, dh);
      }

      ctx.drawImage(fgCanvas, 0, 0);
      return out;
    },
    [srcCanvas, contractPx, featherPx, decontaminate, bgStyle, bgColor, bgGrad2, bgImage]
  );

  useEffect(() => {
    if (!srcCanvas || !mask || !canvasRef.current) return;
    const comp = renderComposite(mask);
    if (!comp) return;
    const view = canvasRef.current;
    view.width = comp.width;
    view.height = comp.height;
    const ctx = view.getContext('2d')!;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.drawImage(comp, 0, 0);
  }, [srcCanvas, mask, renderComposite]);

  const runAiCutout = async () => {
    if (!srcCanvas) return;
    setAiBusy(true);
    setAiProgress(5);
    try {
      const blob = await canvasToBlob(srcCanvas, 'image/png');
      const bmp = canvasToBitmap(srcCanvas);
      const res = await runLocalAiBackgroundRemoval(blob, bmp, (pct, msg) => {
        setAiProgress(pct);
        setStatusNote(msg);
      });
      workingMaskRef.current = res.mask;
      setMask(res.mask);
      setStatusNote(res.note);
    } finally {
      setAiBusy(false);
    }
  };

  const runInstantBorderCutout = () => {
    if (!srcCanvas) return;
    const bmp = canvasToBitmap(srcCanvas);
    const next = smartBorderFallbackMask(bmp, tolerance);
    workingMaskRef.current = next;
    setMask(next);
    setStatusNote('Instant Smart Border cutout applied! Polish edges with Refine sliders or Restore/Erase brushes.');
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * e.currentTarget.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * e.currentTarget.height),
    };
  };

  const paintBrushAt = (cx: number, cy: number, value: 0 | 255) => {
    if (!srcCanvas || !workingMaskRef.current) return;
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const r = Math.max(2, Math.round(brushSize / 2));
    const m = workingMaskRef.current;
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= w || dx * dx + dy * dy > r * r) continue;
        m[y * w + x] = value;
      }
    }
    setMask(new Uint8Array(m));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!srcCanvas || !workingMaskRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    const bmp = canvasToBitmap(srcCanvas);

    if (tool === 'wand') {
      const next = floodFillRemoveMask(bmp, workingMaskRef.current, pt.x, pt.y, tolerance);
      workingMaskRef.current = next;
      setMask(next);
      setStatusNote(`Removed contiguous background region at (${pt.x}, ${pt.y}).`);
    } else if (tool === 'chroma') {
      const idx = (Math.max(0, Math.min(bmp.height - 1, pt.y)) * bmp.width + Math.max(0, Math.min(bmp.width - 1, pt.x))) * 4;
      const rgb: [number, number, number] = [bmp.data[idx], bmp.data[idx + 1], bmp.data[idx + 2]];
      const next = chromaKeyMask(bmp, workingMaskRef.current, rgb, tolerance, 12);
      workingMaskRef.current = next;
      setMask(next);
      setStatusNote(`Chroma-keyed rgb(${rgb.join(', ')}) globally.`);
    } else {
      paintingRef.current = true;
      paintBrushAt(pt.x, pt.y, tool === 'erase' ? 0 : 255);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current || (tool !== 'erase' && tool !== 'restore')) return;
    const pt = getCanvasPoint(e);
    paintBrushAt(pt.x, pt.y, tool === 'erase' ? 0 : 255);
  };

  const handleExport = async () => {
    if (!mask) return;
    const comp = renderComposite(mask);
    if (!comp) return;
    const blob = await canvasToBlob(comp, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-nobg.png`);
  };

  if (!srcCanvas) {
    return (
      <ImageDropzone
        onImageLoaded={loadSource}
        samplePreset="pig-cutout"
        sampleLabel="Load Cartoon Pig Cutout Sample"
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Controls */}
      <div className="comic-card space-y-5 bg-white p-5 lg:col-span-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">Cutout &amp; Refine</h2>
          <button type="button" onClick={() => setSrcCanvas(null)} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
            New Image
          </button>
        </div>

        {/* One-Click Automatic Cutouts */}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={runAiCutout} disabled={aiBusy} className="comic-btn comic-btn-primary py-2.5 text-xs">
            <Sparkles className="h-4 w-4" /> Auto Local AI Cutout
          </button>
          <button type="button" onClick={runInstantBorderCutout} disabled={aiBusy} className="comic-btn comic-btn-yellow py-2.5 text-xs">
            <Wand2 className="h-4 w-4" /> Instant Smart Cutout
          </button>
        </div>

        {/* Manual Precision Tools */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Precision Click &amp; Brush Tools
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['wand', 'Magic Wand', Wand2],
                ['chroma', 'Chroma Key', Pipette],
                ['erase', 'Erase Brush', Eraser],
                ['restore', 'Restore Brush', Paintbrush],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTool(id)}
                className={`comic-btn py-2 text-xs ${tool === id ? 'comic-btn-pink' : 'comic-btn-white'}`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        {(tool === 'wand' || tool === 'chroma') ? (
          <div>
            <label className="text-xs font-extrabold">Color Tolerance: {tolerance}%</label>
            <input type="range" min={5} max={85} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="pig-slider mt-1" />
          </div>
        ) : (
          <div>
            <label className="text-xs font-extrabold">Brush Diameter: {brushSize}px</label>
            <input type="range" min={6} max={120} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="pig-slider mt-1" />
          </div>
        )}

        {/* Edge Refinement */}
        <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3.5">
          <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">Edge Refinement</p>
          <div>
            <label className="text-xs font-bold">Feather Edges: {featherPx}px</label>
            <input type="range" min={0} max={8} value={featherPx} onChange={(e) => setFeatherPx(Number(e.target.value))} className="pig-slider" />
          </div>
          <div>
            <label className="text-xs font-bold">Contract / Expand: {contractPx > 0 ? `+${contractPx}px` : `${contractPx}px`}</label>
            <input type="range" min={-4} max={4} value={contractPx} onChange={(e) => setContractPx(Number(e.target.value))} className="pig-slider" />
          </div>
          <div>
            <label className="text-xs font-bold">Color Fringe Decontamination: {decontaminate}%</label>
            <input type="range" min={0} max={100} value={decontaminate} onChange={(e) => setDecontaminate(Number(e.target.value))} className="pig-slider" />
          </div>
        </div>

        {/* Replace Background */}
        <div className="space-y-2.5">
          <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">Replace Background</p>
          <div className="grid grid-cols-5 gap-1.5">
            {(
              [
                ['transparent', 'None'],
                ['solid', 'Color'],
                ['gradient', 'Grad'],
                ['polka', 'Polka'],
                ['image', 'Photo'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setBgStyle(k)}
                className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
                  bgStyle === k ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {(bgStyle === 'solid' || bgStyle === 'gradient' || bgStyle === 'polka') && (
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs font-bold">
                Color 1 <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="h-7 w-10 rounded border-2 border-[#3B1F16]" />
              </label>
              {bgStyle !== 'solid' && (
                <label className="flex items-center gap-1.5 text-xs font-bold">
                  Color 2 <input type="color" value={bgGrad2} onChange={(e) => setBgGrad2(e.target.value)} className="h-7 w-10 rounded border-2 border-[#3B1F16]" />
                </label>
              )}
            </div>
          )}
          {bgStyle === 'image' && (
            <label className="comic-btn comic-btn-sky w-full cursor-pointer py-1.5 text-xs">
              Upload Replacement Backdrop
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

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              const full = new Uint8Array(srcCanvas.width * srcCanvas.height).fill(255);
              workingMaskRef.current = full;
              setMask(full);
            }}
            className="comic-btn comic-btn-white text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Restore All
          </button>
          <button type="button" onClick={handleExport} className="comic-btn comic-btn-green flex-1 py-2.5 text-sm">
            <Download className="h-4 w-4" /> Export Cutout PNG
          </button>
        </div>
      </div>

      {/* Right Interactive Canvas */}
      <div className="comic-card flex flex-col bg-white p-4 lg:col-span-7">
        <div className="mb-3 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs font-bold text-[#3B1F16]">
          {statusNote}
        </div>
        {aiBusy ? (
          <div className="flex min-h-[380px] items-center justify-center rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2]">
            <PigSpinner label="Running local client-side AI segmentation..." progress={aiProgress} />
          </div>
        ) : (
          <div className="checkerboard-bg flex min-h-[380px] items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={() => {
                paintingRef.current = false;
              }}
              className="max-h-[480px] max-w-full cursor-crosshair touch-none rounded-lg"
            />
          </div>
        )}
      </div>
    </div>
  );
};
