import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Undo2, Redo2, Sparkles, Crosshair, Square, Paintbrush, Eye } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { BeforeAfterSlider } from '@/components/ui/BeforeAfterSlider';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import { applySpotHeal, inpaintPatchExemplar, inpaintTelea } from '@/lib/engines/inpainting';

type RetouchMode = 'mask-brush' | 'mask-box' | 'spot-heal' | 'clone-stamp';

interface InpaintRetouchToolProps {
  variant: 'remove-watermark' | 'healing-retouch';
}

export const InpaintRetouchTool: React.FC<InpaintRetouchToolProps> = ({ variant }) => {
  const [origCanvas, setOrigCanvas] = useState<HTMLCanvasElement | null>(null);
  const [workCanvas, setWorkCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('retouched.png');

  const [tool, setTool] = useState<RetouchMode>(
    variant === 'remove-watermark' ? 'mask-brush' : 'spot-heal'
  );
  const [inpaintEngine, setInpaintEngine] = useState<'telea' | 'patch'>('telea');
  const [brushSize, setBrushSize] = useState(28);
  const [hardness, setHardness] = useState(70);
  const [opacity, setOpacity] = useState(100);
  const [alignedClone, setAlignedClone] = useState(true);
  const [pickingSource, setPickingSource] = useState(false);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    variant === 'remove-watermark'
      ? 'Paint or draw a box over whatever you want gone, then click Magic Fill!'
      : 'Tap dust or blemishes with Spot Fixer, or pick a clean spot with Clone Stamp!'
  );

  const [history, setHistory] = useState<ImageData[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const maskRef = useRef<Uint8Array | null>(null);
  const viewCanvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const boxStartRef = useRef<{ x: number; y: number } | null>(null);
  const boxEndRef = useRef<{ x: number; y: number } | null>(null);
  const cloneOffsetRef = useRef<{ dx: number; dy: number } | null>(null);
  const [hasMask, setHasMask] = useState(false);

  const pushHistory = useCallback((canvas: HTMLCanvasElement) => {
    const snap = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      const next = [...sliced, snap].slice(-20);
      setHistoryIdx(next.length - 1);
      return next;
    });
  }, [historyIdx]);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    const clone = document.createElement('canvas');
    clone.width = c.width;
    clone.height = c.height;
    clone.getContext('2d')!.drawImage(c, 0, 0);
    setOrigCanvas(c);
    setWorkCanvas(clone);
    setFileName(name);
    maskRef.current = new Uint8Array(c.width * c.height);
    setHasMask(false);
    setCloneSource({ x: Math.round(c.width * 0.25), y: Math.round(c.height * 0.25) });
    const snap = clone.getContext('2d')!.getImageData(0, 0, clone.width, clone.height);
    setHistory([snap]);
    setHistoryIdx(0);
    setCompareMode(false);
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const redrawView = useCallback(() => {
    const view = viewCanvasRef.current;
    if (!view || !workCanvas) return;
    view.width = workCanvas.width;
    view.height = workCanvas.height;
    const ctx = view.getContext('2d')!;
    ctx.drawImage(workCanvas, 0, 0);

    // Paint translucent pink mask overlay
    const mask = maskRef.current;
    if (mask) {
      const ov = ctx.createImageData(view.width, view.height);
      let any = false;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] > 0) {
          any = true;
          const p = i * 4;
          ov.data[p] = 255;
          ov.data[p + 1] = 84;
          ov.data[p + 2] = 112;
          ov.data[p + 3] = 140;
        }
      }
      if (any) {
        const tmp = document.createElement('canvas');
        tmp.width = view.width;
        tmp.height = view.height;
        tmp.getContext('2d')!.putImageData(ov, 0, 0);
        ctx.drawImage(tmp, 0, 0);
      }
    }

    // Active drag box
    if (boxStartRef.current && boxEndRef.current) {
      const bx = Math.min(boxStartRef.current.x, boxEndRef.current.x);
      const by = Math.min(boxStartRef.current.y, boxEndRef.current.y);
      const bw = Math.abs(boxEndRef.current.x - boxStartRef.current.x);
      const bh = Math.abs(boxEndRef.current.y - boxStartRef.current.y);
      ctx.fillStyle = 'rgba(255, 84, 112, 0.35)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = '#FFD23F';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);
    }

    // Clone stamp source crosshair
    if (tool === 'clone-stamp' && cloneSource) {
      ctx.save();
      ctx.strokeStyle = '#FFD23F';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cloneSource.x, cloneSource.y, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cloneSource.x - 18, cloneSource.y);
      ctx.lineTo(cloneSource.x + 18, cloneSource.y);
      ctx.moveTo(cloneSource.x, cloneSource.y - 18);
      ctx.lineTo(cloneSource.x, cloneSource.y + 18);
      ctx.stroke();
      ctx.restore();
    }
  }, [workCanvas, tool, cloneSource]);

  useEffect(() => {
    redrawView();
  }, [redrawView, compareMode, historyIdx]);

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(e.currentTarget.width - 1, Math.round(((e.clientX - rect.left) / rect.width) * e.currentTarget.width))),
      y: Math.max(0, Math.min(e.currentTarget.height - 1, Math.round(((e.clientY - rect.top) / rect.height) * e.currentTarget.height))),
    };
  };

  const stampMaskCircle = (cx: number, cy: number) => {
    if (!workCanvas || !maskRef.current) return;
    const w = workCanvas.width;
    const h = workCanvas.height;
    const r = Math.max(3, Math.round(brushSize / 2));
    const m = maskRef.current;
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= w || dx * dx + dy * dy > r * r) continue;
        m[y * w + x] = 255;
      }
    }
    setHasMask(true);
    redrawView();
  };

  const stampCloneAt = (dx: number, dy: number, sx: number, sy: number) => {
    if (!workCanvas) return;
    const ctx = workCanvas.getContext('2d')!;
    const r = Math.max(4, Math.round(brushSize / 2));
    const tmp = document.createElement('canvas');
    tmp.width = r * 2;
    tmp.height = r * 2;
    const tctx = tmp.getContext('2d')!;
    tctx.drawImage(workCanvas, sx - r, sy - r, r * 2, r * 2, 0, 0, r * 2, r * 2);

    // Apply radial hardness feather mask
    tctx.globalCompositeOperation = 'destination-in';
    const inner = (hardness / 100) * r;
    const grad = tctx.createRadialGradient(r, r, inner, r, r, r);
    grad.addColorStop(0, `rgba(0,0,0,${opacity / 100})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, r * 2, r * 2);

    ctx.drawImage(tmp, dx - r, dy - r);
    redrawView();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!workCanvas) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPt(e);

    if (tool === 'clone-stamp' && (e.altKey || pickingSource)) {
      setCloneSource(pt);
      setPickingSource(false);
      cloneOffsetRef.current = null;
      setStatus('Clean spot locked! Now paint right over the area you want to cover.');
      return;
    }

    draggingRef.current = true;
    if (tool === 'mask-brush') {
      stampMaskCircle(pt.x, pt.y);
    } else if (tool === 'mask-box') {
      boxStartRef.current = pt;
      boxEndRef.current = pt;
      redrawView();
    } else if (tool === 'spot-heal') {
      const bmp = canvasToBitmap(workCanvas);
      const healed = applySpotHeal(bmp, pt.x, pt.y, Math.max(6, brushSize / 2));
      const c = bitmapToCanvas(healed);
      workCanvas.getContext('2d')!.drawImage(c, 0, 0);
      redrawView();
    } else if (tool === 'clone-stamp' && cloneSource) {
      if (!alignedClone || !cloneOffsetRef.current) {
        cloneOffsetRef.current = { dx: cloneSource.x - pt.x, dy: cloneSource.y - pt.y };
      }
      const off = cloneOffsetRef.current;
      stampCloneAt(pt.x, pt.y, pt.x + off.dx, pt.y + off.dy);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current || !workCanvas) return;
    const pt = getPt(e);
    if (tool === 'mask-brush') {
      stampMaskCircle(pt.x, pt.y);
    } else if (tool === 'mask-box') {
      boxEndRef.current = pt;
      redrawView();
    } else if (tool === 'spot-heal') {
      const bmp = canvasToBitmap(workCanvas);
      const healed = applySpotHeal(bmp, pt.x, pt.y, Math.max(6, brushSize / 2));
      const c = bitmapToCanvas(healed);
      workCanvas.getContext('2d')!.drawImage(c, 0, 0);
      redrawView();
    } else if (tool === 'clone-stamp' && cloneOffsetRef.current) {
      const off = cloneOffsetRef.current;
      const sx = pt.x + off.dx;
      const sy = pt.y + off.dy;
      setCloneSource({ x: sx, y: sy });
      stampCloneAt(pt.x, pt.y, sx, sy);
    }
  };

  const onPointerUp = () => {
    if (!draggingRef.current || !workCanvas) return;
    draggingRef.current = false;
    if (tool === 'mask-box' && boxStartRef.current && boxEndRef.current && maskRef.current) {
      const x0 = Math.min(boxStartRef.current.x, boxEndRef.current.x);
      const x1 = Math.max(boxStartRef.current.x, boxEndRef.current.x);
      const y0 = Math.min(boxStartRef.current.y, boxEndRef.current.y);
      const y1 = Math.max(boxStartRef.current.y, boxEndRef.current.y);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          maskRef.current[y * workCanvas.width + x] = 255;
        }
      }
      boxStartRef.current = null;
      boxEndRef.current = null;
      setHasMask(true);
      redrawView();
    } else if (tool === 'spot-heal' || tool === 'clone-stamp') {
      pushHistory(workCanvas);
      if (!alignedClone) cloneOffsetRef.current = null;
    }
  };

  const runInpaint = async () => {
    if (!workCanvas || !maskRef.current) return;
    setBusy(true);
    setStatus(`Erasing & filling with ${inpaintEngine === 'telea' ? 'Smooth Fill' : 'Texture Match'} right on your device...`);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const bmp = canvasToBitmap(workCanvas);
      const filled =
        inpaintEngine === 'telea'
          ? inpaintTelea(bmp, maskRef.current, 6)
          : inpaintPatchExemplar(bmp, maskRef.current, 4);
      const c = bitmapToCanvas(filled);
      workCanvas.getContext('2d')!.drawImage(c, 0, 0);
      maskRef.current.fill(0);
      setHasMask(false);
      pushHistory(workCanvas);
      redrawView();
      setStatus('Poof — all cleaned up! Tap Compare to slide Before/After, or brush another spot.');
    } finally {
      setBusy(false);
    }
  };

  const undo = () => {
    if (!workCanvas || historyIdx <= 0) return;
    const nextIdx = historyIdx - 1;
    workCanvas.getContext('2d')!.putImageData(history[nextIdx], 0, 0);
    setHistoryIdx(nextIdx);
    redrawView();
  };

  const redo = () => {
    if (!workCanvas || historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    workCanvas.getContext('2d')!.putImageData(history[nextIdx], 0, 0);
    setHistoryIdx(nextIdx);
    redrawView();
  };

  const handleExport = async () => {
    if (!workCanvas) return;
    const blob = await canvasToBlob(workCanvas, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-cleaned.png`);
  };

  if (!workCanvas || !origCanvas) {
    return (
      <ImageDropzone
        onImageLoaded={loadSource}
        samplePreset="watermarked-landscape"
        sampleLabel={
          variant === 'remove-watermark'
            ? 'Try Watermarked Photo Sample'
            : 'Try Blemish & Dust Photo Sample'
        }
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="comic-card space-y-4 bg-white p-5 lg:col-span-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">
            {variant === 'remove-watermark' ? 'Magic Eraser' : 'Fix & Clone Tools'}
          </h2>
          <button type="button" onClick={() => setWorkCanvas(null)} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
            New Pic
          </button>
        </div>

        {/* Tool Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setTool('mask-brush')} className={`comic-btn py-2 text-xs ${tool === 'mask-brush' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
            <Paintbrush className="h-3.5 w-3.5" /> Erase Brush
          </button>
          <button type="button" onClick={() => setTool('mask-box')} className={`comic-btn py-2 text-xs ${tool === 'mask-box' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
            <Square className="h-3.5 w-3.5" /> Box Select
          </button>
          <button type="button" onClick={() => setTool('spot-heal')} className={`comic-btn py-2 text-xs ${tool === 'spot-heal' ? 'comic-btn-green' : 'comic-btn-white'}`}>
            <Sparkles className="h-3.5 w-3.5" /> Spot Fixer
          </button>
          <button type="button" onClick={() => setTool('clone-stamp')} className={`comic-btn py-2 text-xs ${tool === 'clone-stamp' ? 'comic-btn-yellow' : 'comic-btn-white'}`}>
            <Crosshair className="h-3.5 w-3.5" /> Clone Stamp
          </button>
        </div>

        {/* Content-Aware Fill controls */}
        {(tool === 'mask-brush' || tool === 'mask-box') && (
          <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
            <p className="font-display text-xs font-extrabold">Smart Fill Style</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setInpaintEngine('telea')} title="Telea Fast Marching — great for skies, walls, and text" className={`rounded-xl border-2 border-[#3B1F16] py-1 text-xs font-bold ${inpaintEngine === 'telea' ? 'bg-[#FFD23F]' : 'bg-white'}`}>
                Smooth Fill
              </button>
              <button type="button" onClick={() => setInpaintEngine('patch')} title="Patch Exemplar — great for grass, patterns, and textures" className={`rounded-xl border-2 border-[#3B1F16] py-1 text-xs font-bold ${inpaintEngine === 'patch' ? 'bg-[#FFD23F]' : 'bg-white'}`}>
                Texture Match
              </button>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={runInpaint} disabled={busy || !hasMask} className="comic-btn comic-btn-primary flex-1 py-2 text-xs">
                <Sparkles className="h-3.5 w-3.5" /> {busy ? 'Erasing...' : 'Magic Fill'}
              </button>
              <button
                type="button"
                onClick={() => {
                  maskRef.current?.fill(0);
                  setHasMask(false);
                  redrawView();
                }}
                className="comic-btn comic-btn-white px-2.5 text-xs"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Clone Stamp Controls */}
        {tool === 'clone-stamp' && (
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
            <button
              type="button"
              onClick={() => setPickingSource((v) => !v)}
              className={`comic-btn w-full py-1.5 text-xs ${pickingSource ? 'comic-btn-primary' : 'comic-btn-white'}`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              {pickingSource ? 'Tap a Clean Spot on the Photo...' : 'Pick Clean Spot (or Alt+Click)'}
            </button>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={alignedClone} onChange={(e) => setAlignedClone(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" />
              Move Source With Brush (Aligned)
            </label>
          </div>
        )}

        {/* Brush Sliders */}
        <div className="space-y-2.5">
          <div>
            <label className="text-xs font-extrabold">Brush Size: {brushSize}px</label>
            <input type="range" min={8} max={110} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="pig-slider" />
          </div>
          {tool === 'clone-stamp' && (
            <>
              <div>
                <label className="text-xs font-extrabold">Edge Softness: {hardness}%</label>
                <input type="range" min={0} max={100} value={hardness} onChange={(e) => setHardness(Number(e.target.value))} className="pig-slider" />
              </div>
              <div>
                <label className="text-xs font-extrabold">Strength (Opacity): {opacity}%</label>
                <input type="range" min={10} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="pig-slider" />
              </div>
            </>
          )}
        </div>

        {/* History + Compare */}
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={undo} disabled={historyIdx <= 0} className="comic-btn comic-btn-white py-1.5 text-xs">
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </button>
          <button type="button" onClick={redo} disabled={historyIdx >= history.length - 1} className="comic-btn comic-btn-white py-1.5 text-xs">
            <Redo2 className="h-3.5 w-3.5" /> Redo
          </button>
          <button type="button" onClick={() => setCompareMode((v) => !v)} className={`comic-btn py-1.5 text-xs ${compareMode ? 'comic-btn-sky' : 'comic-btn-white'}`}>
            <Eye className="h-3.5 w-3.5" /> Compare
          </button>
        </div>

        <button type="button" onClick={handleExport} className="comic-btn comic-btn-green w-full py-2.5 text-sm">
          <Download className="h-4 w-4" /> Save Clean PNG
        </button>
      </div>

      {/* Main Interactive Workspace */}
      <div className="comic-card bg-white p-4 lg:col-span-8">
        <div className="mb-3 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs font-bold text-[#3B1F16]">
          {status}
        </div>
        {compareMode ? (
          <BeforeAfterSlider
            beforeUrl={origCanvas.toDataURL('image/png')}
            afterUrl={workCanvas.toDataURL('image/png')}
            beforeLabel="Original"
            afterLabel="Retouched"
          />
        ) : (
          <div className="checkerboard-bg flex items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
            <canvas
              ref={viewCanvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              className="max-h-[500px] max-w-full cursor-crosshair touch-none rounded-lg"
            />
          </div>
        )}
      </div>
    </div>
  );
};
