import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Grid, RotateCcw } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import { warpPerspective, type Point2D } from '@/lib/engines/homography';

type WarpMode = 'deskew' | 'free-warp';

export const PerspectiveTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('warped.png');
  const [mode, setMode] = useState<WarpMode>('deskew');
  const [sampling, setSampling] = useState<'bicubic' | 'bilinear'>('bicubic');
  const [showGrid, setShowGrid] = useState(true);
  const [skewX, setSkewX] = useState(0);
  const [skewY, setSkewY] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [scale, setScale] = useState(1);

  // Normalized 4 corners [TL, TR, BR, BL]
  const [pins, setPins] = useState<[Point2D, Point2D, Point2D, Point2D]>([
    { x: 0.22, y: 0.14 },
    { x: 0.82, y: 0.22 },
    { x: 0.74, y: 0.88 },
    { x: 0.14, y: 0.78 },
  ]);
  const [outUrl, setOutUrl] = useState<string | null>(null);
  const outCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePinRef = useRef<number | null>(null);
  const pinCanvasRef = useRef<HTMLCanvasElement>(null);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    if (name.includes('tilted-document')) {
      setMode('deskew');
      setPins([
        { x: 0.22, y: 0.14 },
        { x: 0.82, y: 0.22 },
        { x: 0.74, y: 0.88 },
        { x: 0.14, y: 0.78 },
      ]);
    } else {
      setPins([
        { x: 0.08, y: 0.08 },
        { x: 0.92, y: 0.14 },
        { x: 0.88, y: 0.92 },
        { x: 0.12, y: 0.86 },
      ]);
    }
    setSkewX(0);
    setSkewY(0);
    setRotation(0);
    setScale(1);
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  // Draw interactive pin overlay on source image
  useEffect(() => {
    const view = pinCanvasRef.current;
    if (!srcCanvas || !view) return;
    const scaleFit = Math.min(540 / srcCanvas.width, 360 / srcCanvas.height, 1);
    view.width = Math.round(srcCanvas.width * scaleFit);
    view.height = Math.round(srcCanvas.height * scaleFit);
    const ctx = view.getContext('2d')!;
    ctx.drawImage(srcCanvas, 0, 0, view.width, view.height);

    const pts = pins.map((p) => ({ x: p.x * view.width, y: p.y * view.height }));
    // Alignment grid
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255, 210, 63, 0.7)';
      ctx.lineWidth = 1.5;
      for (let i = 1; i <= 3; i++) {
        const t = i / 4;
        const lx = pts[0].x + (pts[3].x - pts[0].x) * t;
        const ly = pts[0].y + (pts[3].y - pts[0].y) * t;
        const rx = pts[1].x + (pts[2].x - pts[1].x) * t;
        const ry = pts[1].y + (pts[2].y - pts[1].y) * t;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(rx, ry);
        ctx.stroke();

        const tx = pts[0].x + (pts[1].x - pts[0].x) * t;
        const ty = pts[0].y + (pts[1].y - pts[0].y) * t;
        const bx = pts[3].x + (pts[2].x - pts[3].x) * t;
        const by = pts[3].y + (pts[2].y - pts[3].y) * t;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }

    // Quad outline
    ctx.strokeStyle = '#FF5470';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.stroke();

    // Pins
    const labels = ['TL', 'TR', 'BR', 'BL'];
    pts.forEach((p, idx) => {
      ctx.fillStyle = '#FFD23F';
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3B1F16';
      ctx.font = 'bold 9px Fredoka, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labels[idx], p.x, p.y);
    });
  }, [srcCanvas, pins, showGrid]);

  // Run projective homography warp
  useEffect(() => {
    if (!srcCanvas) return;
    const timer = setTimeout(() => {
      const w = srcCanvas.width;
      const h = srcCanvas.height;
      // Preview at crisp responsive resolution (full-res on export)
      const previewScale = Math.min(1, 640 / Math.max(w, h));
      const pw = Math.max(64, Math.round(w * previewScale));
      const ph = Math.max(64, Math.round(h * previewScale));
      const tmp = document.createElement('canvas');
      tmp.width = pw;
      tmp.height = ph;
      tmp.getContext('2d')!.drawImage(srcCanvas, 0, 0, pw, ph);

      const bmp = canvasToBitmap(tmp);
      const rectQuad: [Point2D, Point2D, Point2D, Point2D] = [
        { x: 0, y: 0 },
        { x: pw - 1, y: 0 },
        { x: pw - 1, y: ph - 1 },
        { x: 0, y: ph - 1 },
      ];
      const pinQuad = pins.map((p) => ({ x: p.x * (pw - 1), y: p.y * (ph - 1) })) as [Point2D, Point2D, Point2D, Point2D];

      // Apply optional affine skew/rotate/scale around center to dstQuad
      const rad = (rotation * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const transformPt = (pt: Point2D): Point2D => {
        let x = (pt.x - pw / 2) * scale;
        let y = (pt.y - ph / 2) * scale;
        const sx = x + (skewX / 100) * y;
        const sy = y + (skewY / 100) * x;
        return {
          x: sx * cosR - sy * sinR + pw / 2,
          y: sx * sinR + sy * cosR + ph / 2,
        };
      };

      const warped =
        mode === 'deskew'
          ? warpPerspective(bmp, pinQuad, rectQuad.map(transformPt) as [Point2D, Point2D, Point2D, Point2D], pw, ph, sampling)
          : warpPerspective(bmp, rectQuad, pinQuad.map(transformPt) as [Point2D, Point2D, Point2D, Point2D], pw, ph, sampling);

      const c = bitmapToCanvas(warped);
      outCanvasRef.current = c;
      setOutUrl(c.toDataURL('image/png'));
    }, 60);
    return () => clearTimeout(timer);
  }, [srcCanvas, pins, mode, sampling, skewX, skewY, rotation, scale]);

  const handleExport = async () => {
    if (!srcCanvas) return;
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const bmp = canvasToBitmap(srcCanvas);
    const rectQuad: [Point2D, Point2D, Point2D, Point2D] = [
      { x: 0, y: 0 },
      { x: w - 1, y: 0 },
      { x: w - 1, y: h - 1 },
      { x: 0, y: h - 1 },
    ];
    const pinQuad = pins.map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) })) as [Point2D, Point2D, Point2D, Point2D];
    const rad = (rotation * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const transformPt = (pt: Point2D): Point2D => {
      const x = (pt.x - w / 2) * scale;
      const y = (pt.y - h / 2) * scale;
      const sx = x + (skewX / 100) * y;
      const sy = y + (skewY / 100) * x;
      return { x: sx * cosR - sy * sinR + w / 2, y: sx * sinR + sy * cosR + h / 2 };
    };
    const warped =
      mode === 'deskew'
        ? warpPerspective(bmp, pinQuad, rectQuad.map(transformPt) as [Point2D, Point2D, Point2D, Point2D], w, h, sampling)
        : warpPerspective(bmp, rectQuad, pinQuad.map(transformPt) as [Point2D, Point2D, Point2D, Point2D], w, h, sampling);
    const fullCanvas = bitmapToCanvas(warped);
    const blob = await canvasToBlob(fullCanvas, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-perspective.png`);
  };

  if (!srcCanvas) {
    return (
      <ImageDropzone
        onImageLoaded={loadSource}
        samplePreset="tilted-document"
        sampleLabel="Try Tilted Receipt Sample"
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="comic-card flex flex-wrap items-center justify-between gap-3 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('deskew')}
            className={`comic-btn text-xs ${mode === 'deskew' ? 'comic-btn-yellow' : 'comic-btn-white'}`}
          >
            Flatten Crooked Page
          </button>
          <button
            type="button"
            onClick={() => setMode('free-warp')}
            className={`comic-btn text-xs ${mode === 'free-warp' ? 'comic-btn-pink' : 'comic-btn-white'}`}
          >
            Free 3D Tilt
          </button>
          <button
            type="button"
            onClick={() => setSampling((s) => (s === 'bicubic' ? 'bilinear' : 'bicubic'))}
            className="comic-btn comic-btn-white text-xs"
            title="Switch between smoother Bicubic or faster Bilinear rendering"
          >
            Quality: {sampling === 'bicubic' ? 'Smooth (Bicubic)' : 'Fast (Bilinear)'}
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`comic-btn text-xs ${showGrid ? 'comic-btn-sky' : 'comic-btn-white'}`}
          >
            <Grid className="h-3.5 w-3.5" /> Grid
          </button>
          <button
            type="button"
            onClick={() => {
              setPins([
                { x: 0.05, y: 0.05 },
                { x: 0.95, y: 0.05 },
                { x: 0.95, y: 0.95 },
                { x: 0.05, y: 0.95 },
              ]);
              setSkewX(0);
              setSkewY(0);
              setRotation(0);
              setScale(1);
            }}
            className="comic-btn comic-btn-white text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setSrcCanvas(null)} className="comic-btn comic-btn-white text-xs">
            New Pic
          </button>
          <button type="button" onClick={handleExport} className="comic-btn comic-btn-primary text-xs">
            <Download className="h-4 w-4" /> Save Full-Size PNG
          </button>
        </div>
      </div>

      {/* Dual Interactive Canvases: Source Pins + Live Warped Result */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="comic-card bg-white p-4">
          <p className="mb-2 font-display text-sm font-extrabold text-[#3B1F16]">
            1. Drag the 4 Yellow Corner Pins ({mode === 'deskew' ? 'Line them up on the 4 corners' : 'Pull corners into a 3D angle'})
          </p>
          <div className="checkerboard-bg flex items-center justify-center rounded-2xl border-2 border-[#3B1F16] p-2">
            <canvas
              ref={pinCanvasRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                const mx = (e.clientX - rect.left) / rect.width;
                const my = (e.clientY - rect.top) / rect.height;
                let nearest = -1;
                let minD = 0.09;
                pins.forEach((p, idx) => {
                  const d = Math.hypot(p.x - mx, p.y - my);
                  if (d < minD) {
                    minD = d;
                    nearest = idx;
                  }
                });
                activePinRef.current = nearest >= 0 ? nearest : null;
              }}
              onPointerMove={(e) => {
                const idx = activePinRef.current;
                if (idx === null) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const mx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const my = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                setPins((prev) => {
                  const next = [...prev] as [Point2D, Point2D, Point2D, Point2D];
                  next[idx] = { x: mx, y: my };
                  return next;
                });
              }}
              onPointerUp={() => {
                activePinRef.current = null;
              }}
              className="max-w-full cursor-grab touch-none rounded-lg"
            />
          </div>
        </div>

        <div className="comic-card-pink p-4">
          <p className="mb-2 font-display text-sm font-extrabold text-[#3B1F16]">
            2. Live Fixed Result
          </p>
          <div className="checkerboard-bg flex min-h-[300px] items-center justify-center rounded-2xl border-2 border-[#3B1F16] p-2">
            {outUrl && (
              <img src={outUrl} alt="Perspective warped output" className="max-h-[360px] max-w-full rounded-lg object-contain" />
            )}
          </div>
        </div>
      </div>

      {/* Extra Affine Controls */}
      <div className="comic-card grid gap-4 bg-white p-4 sm:grid-cols-4">
        <div>
          <label className="text-xs font-extrabold">Slant Left/Right: {skewX}%</label>
          <input type="range" min={-50} max={50} value={skewX} onChange={(e) => setSkewX(Number(e.target.value))} className="pig-slider mt-1" />
        </div>
        <div>
          <label className="text-xs font-extrabold">Slant Up/Down: {skewY}%</label>
          <input type="range" min={-50} max={50} value={skewY} onChange={(e) => setSkewY(Number(e.target.value))} className="pig-slider mt-1" />
        </div>
        <div>
          <label className="text-xs font-extrabold">Spin (Rotate): {rotation}°</label>
          <input type="range" min={-45} max={45} value={rotation} onChange={(e) => setRotation(Number(e.target.value))} className="pig-slider mt-1" />
        </div>
        <div>
          <label className="text-xs font-extrabold">Zoom: {Math.round(scale * 100)}%</label>
          <input type="range" min={0.5} max={1.6} step={0.05} value={scale} onChange={(e) => setScale(Number(e.target.value))} className="pig-slider mt-1" />
        </div>
      </div>
    </div>
  );
};
