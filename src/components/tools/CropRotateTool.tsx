import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, RotateCw, FlipHorizontal, FlipVertical, Crop } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob } from '@/lib/download';
import { computeRotatedInnerBounds } from '@/lib/engines/homography';

type AspectKey = 'free' | '1:1' | '4:3' | '16:9' | '9:16' | '3:2' | 'golden' | '4:6' | '5:7';
type GuideType = 'thirds' | 'golden' | 'diagonal' | 'none';

const ASPECTS: Array<{ key: AspectKey; label: string; ratio: number | null }> = [
  { key: 'free', label: 'Free', ratio: null },
  { key: '1:1', label: '1:1', ratio: 1 },
  { key: '4:3', label: '4:3', ratio: 4 / 3 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
  { key: '9:16', label: '9:16', ratio: 9 / 16 },
  { key: '3:2', label: '3:2', ratio: 3 / 2 },
  { key: 'golden', label: 'Golden 1.618', ratio: 1.6180339 },
  { key: '4:6', label: '4×6 Print', ratio: 4 / 6 },
  { key: '5:7', label: '5×7 Print', ratio: 5 / 7 },
];

export const CropRotateTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('cropped.png');
  const [rot90, setRot90] = useState(0); // 0, 90, 180, 270
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [straighten, setStraighten] = useState(0); // -45..45
  const [autoInnerBounds, setAutoInnerBounds] = useState(true);
  const [aspect, setAspect] = useState<AspectKey>('free');
  const [guide, setGuide] = useState<GuideType>('thirds');

  // Normalized crop box [0..1] inside the transformed canvas
  const [crop, setCrop] = useState({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  const dragModeRef = useRef<'move' | 'tl' | 'tr' | 'bl' | 'br' | null>(null);
  const dragStartRef = useRef({ mx: 0, my: 0, crop: { x: 0, y: 0, w: 1, h: 1 } });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transformedRef = useRef<HTMLCanvasElement | null>(null);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    setRot90(0);
    setFlipH(false);
    setFlipV(false);
    setStraighten(0);
    setCrop({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  // Build transformed (rotated + flipped + straightened + auto inner-bounds cropped) intermediate canvas
  const buildTransformed = useCallback(() => {
    if (!srcCanvas) return null;
    const swap = rot90 % 180 !== 0;
    const baseW = swap ? srcCanvas.height : srcCanvas.width;
    const baseH = swap ? srcCanvas.width : srcCanvas.height;

    const inner = autoInnerBounds
      ? computeRotatedInnerBounds(baseW, baseH, straighten)
      : { width: baseW, height: baseH };

    const out = document.createElement('canvas');
    out.width = inner.width;
    out.height = inner.height;
    const ctx = out.getContext('2d')!;
    ctx.save();
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(((rot90 + straighten) * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    ctx.restore();
    return out;
  }, [srcCanvas, rot90, flipH, flipV, straighten, autoInnerBounds]);

  // Enforce aspect ratio when user picks a preset
  const applyAspectPreset = (key: AspectKey) => {
    setAspect(key);
    const t = transformedRef.current;
    const ratio = ASPECTS.find((a) => a.key === key)?.ratio;
    if (!ratio || !t) return;
    const imgRatio = t.width / t.height;
    const normRatio = ratio / imgRatio;
    let nw = crop.w;
    let nh = nw / normRatio;
    if (nh > 0.92) {
      nh = 0.92;
      nw = nh * normRatio;
    }
    if (nw > 0.92) {
      nw = 0.92;
      nh = nw / normRatio;
    }
    setCrop({
      x: Math.max(0, Math.min(1 - nw, 0.5 - nw / 2)),
      y: Math.max(0, Math.min(1 - nh, 0.5 - nh / 2)),
      w: nw,
      h: nh,
    });
  };

  // Draw live preview canvas with crop handles and composition guides
  useEffect(() => {
    const transformed = buildTransformed();
    transformedRef.current = transformed;
    const view = canvasRef.current;
    if (!transformed || !view) return;

    const maxW = 740;
    const maxH = 500;
    const scale = Math.min(maxW / transformed.width, maxH / transformed.height, 1);
    view.width = Math.round(transformed.width * scale);
    view.height = Math.round(transformed.height * scale);
    const ctx = view.getContext('2d')!;
    ctx.drawImage(transformed, 0, 0, view.width, view.height);

    // Darken exterior
    const rx = crop.x * view.width;
    const ry = crop.y * view.height;
    const rw = crop.w * view.width;
    const rh = crop.h * view.height;

    ctx.fillStyle = 'rgba(59, 31, 22, 0.52)';
    ctx.fillRect(0, 0, view.width, ry);
    ctx.fillRect(0, ry + rh, view.width, view.height - (ry + rh));
    ctx.fillRect(0, ry, rx, rh);
    ctx.fillRect(rx + rw, ry, view.width - (rx + rw), rh);

    // Guides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1.25;
    if (guide === 'thirds') {
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(rx + (rw * i) / 3, ry);
        ctx.lineTo(rx + (rw * i) / 3, ry + rh);
        ctx.moveTo(rx, ry + (rh * i) / 3);
        ctx.lineTo(rx + rw, ry + (rh * i) / 3);
        ctx.stroke();
      }
    } else if (guide === 'diagonal') {
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + rw, ry + rh);
      ctx.moveTo(rx + rw, ry);
      ctx.lineTo(rx, ry + rh);
      ctx.stroke();
    } else if (guide === 'golden') {
      // Golden ratio phi grid + subtle spiral arc
      const phi = 0.382;
      ctx.beginPath();
      ctx.moveTo(rx + rw * phi, ry);
      ctx.lineTo(rx + rw * phi, ry + rh);
      ctx.moveTo(rx + rw * (1 - phi), ry);
      ctx.lineTo(rx + rw * (1 - phi), ry + rh);
      ctx.moveTo(rx, ry + rh * phi);
      ctx.lineTo(rx + rw, ry + rh * phi);
      ctx.moveTo(rx, ry + rh * (1 - phi));
      ctx.lineTo(rx + rw, ry + rh * (1 - phi));
      ctx.stroke();
      ctx.strokeStyle = '#FFD23F';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rx + rw * 0.618, ry + rh * 0.618, Math.min(rw, rh) * 0.38, Math.PI, Math.PI * 1.5);
      ctx.stroke();
    }

    // Crop box border + cartoon corner handles
    ctx.strokeStyle = '#FFD23F';
    ctx.lineWidth = 3;
    ctx.strokeRect(rx, ry, rw, rh);

    const handles = [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh],
    ];
    for (const [hx, hy] of handles) {
      ctx.fillStyle = '#FF5470';
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(hx, hy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [buildTransformed, crop, guide]);

  const getNormCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = getNormCoords(e);
    const tol = 0.055;
    if (Math.hypot(p.x - crop.x, p.y - crop.y) < tol) dragModeRef.current = 'tl';
    else if (Math.hypot(p.x - (crop.x + crop.w), p.y - crop.y) < tol) dragModeRef.current = 'tr';
    else if (Math.hypot(p.x - crop.x, p.y - (crop.y + crop.h)) < tol) dragModeRef.current = 'bl';
    else if (Math.hypot(p.x - (crop.x + crop.w), p.y - (crop.y + crop.h)) < tol) dragModeRef.current = 'br';
    else if (p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + crop.h) {
      dragModeRef.current = 'move';
    } else {
      dragModeRef.current = null;
    }
    dragStartRef.current = { mx: p.x, my: p.y, crop: { ...crop } };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const p = getNormCoords(e);
    const { mx, my, crop: s } = dragStartRef.current;
    const dx = p.x - mx;
    const dy = p.y - my;
    const ratioObj = ASPECTS.find((a) => a.key === aspect)?.ratio;
    const t = transformedRef.current;
    const normRatio = ratioObj && t ? ratioObj / (t.width / t.height) : null;

    if (mode === 'move') {
      setCrop({
        ...s,
        x: Math.max(0, Math.min(1 - s.w, s.x + dx)),
        y: Math.max(0, Math.min(1 - s.h, s.y + dy)),
      });
      return;
    }

    let nx = s.x, ny = s.y, nw = s.w, nh = s.h;
    if (mode === 'br') {
      nw = Math.max(0.08, Math.min(1 - s.x, s.w + dx));
      nh = normRatio ? nw / normRatio : Math.max(0.08, Math.min(1 - s.y, s.h + dy));
    } else if (mode === 'tl') {
      nx = Math.max(0, Math.min(s.x + s.w - 0.08, s.x + dx));
      nw = s.x + s.w - nx;
      nh = normRatio ? nw / normRatio : Math.max(0.08, s.y + s.h - Math.max(0, Math.min(s.y + s.h - 0.08, s.y + dy)));
      ny = s.y + s.h - nh;
    } else if (mode === 'tr') {
      nw = Math.max(0.08, Math.min(1 - s.x, s.w + dx));
      nh = normRatio ? nw / normRatio : Math.max(0.08, s.y + s.h - Math.max(0, Math.min(s.y + s.h - 0.08, s.y + dy)));
      ny = s.y + s.h - nh;
    } else if (mode === 'bl') {
      nx = Math.max(0, Math.min(s.x + s.w - 0.08, s.x + dx));
      nw = s.x + s.w - nx;
      nh = normRatio ? nw / normRatio : Math.max(0.08, Math.min(1 - s.y, s.h + dy));
    }

    if (nx >= 0 && ny >= 0 && nx + nw <= 1.001 && ny + nh <= 1.001 && nw >= 0.06 && nh >= 0.06) {
      setCrop({ x: nx, y: ny, w: Math.min(1 - nx, nw), h: Math.min(1 - ny, nh) });
    }
  };

  const handleExport = async () => {
    const t = buildTransformed();
    if (!t) return;
    const sx = Math.round(crop.x * t.width);
    const sy = Math.round(crop.y * t.height);
    const sw = Math.max(1, Math.round(crop.w * t.width));
    const sh = Math.max(1, Math.round(crop.h * t.height));
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d')!.drawImage(t, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await canvasToBlob(out, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-cropped.png`);
  };

  if (!srcCanvas) {
    return <ImageDropzone onImageLoaded={loadSource} samplePreset="barn-portrait" />;
  }

  const transformed = transformedRef.current;
  const outW = transformed ? Math.round(crop.w * transformed.width) : 0;
  const outH = transformed ? Math.round(crop.h * transformed.height) : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="comic-card space-y-5 bg-white p-5 lg:col-span-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">Crop &amp; Straighten</h2>
          <button type="button" onClick={() => setSrcCanvas(null)} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
            New Pic
          </button>
        </div>

        {/* Rotate & Flip */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Turn &amp; Flip
          </label>
          <div className="grid grid-cols-4 gap-2">
            <button type="button" onClick={() => setRot90((r) => (r + 270) % 360)} className="comic-btn comic-btn-white py-2 text-xs" title="Rotate 90° Left">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setRot90((r) => (r + 90) % 360)} className="comic-btn comic-btn-white py-2 text-xs" title="Rotate 90° Right">
              <RotateCw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setFlipH((v) => !v)} className={`comic-btn py-2 text-xs ${flipH ? 'comic-btn-pink' : 'comic-btn-white'}`} title="Flip Horizontal">
              <FlipHorizontal className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setFlipV((v) => !v)} className={`comic-btn py-2 text-xs ${flipV ? 'comic-btn-pink' : 'comic-btn-white'}`} title="Flip Vertical">
              <FlipVertical className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Straighten Slider */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-extrabold">
            <span>Straighten Angle</span>
            <span className="rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5">
              {straighten > 0 ? `+${straighten}°` : `${straighten}°`}
            </span>
          </div>
          <input
            type="range"
            min={-45}
            max={45}
            step={0.5}
            value={straighten}
            onChange={(e) => setStraighten(Number(e.target.value))}
            className="pig-slider"
          />
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs font-bold">
            <input
              type="checkbox"
              checked={autoInnerBounds}
              onChange={(e) => setAutoInnerBounds(e.target.checked)}
              className="h-4 w-4 accent-[#FF5470]"
            />
            Auto-Trim Blank Corners (no empty triangles!)
          </label>
        </div>

        {/* Aspect Ratio Presets */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Crop Shape (Aspect Ratio)
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {ASPECTS.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={() => applyAspectPreset(a.key)}
                className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-xs font-extrabold ${
                  aspect === a.key ? 'bg-[#57CC99] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2]'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>

        {/* Guides */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Framing Grid
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['thirds', 'Rule of Thirds'],
                ['golden', 'Golden Spiral'],
                ['diagonal', 'Diagonals'],
                ['none', 'No Grid'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setGuide(k)}
                className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-xs font-extrabold ${
                  guide === k ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <button type="button" onClick={handleExport} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
          <Download className="h-4 w-4" />
          Save Cropped Pic ({outW} × {outH} px)
        </button>
      </div>

      {/* Interactive Crop Canvas */}
      <div className="comic-card flex flex-col items-center justify-center bg-white p-4 lg:col-span-8">
        <div className="mb-2 flex w-full items-center justify-between text-xs font-extrabold">
          <span className="flex items-center gap-1.5 text-[#3B1F16]">
            <Crop className="h-4 w-4 text-[#FF5470]" />
            Drag pink corners or move inside the box to frame your pic
          </span>
          <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-0.5">
            New Size: {outW} × {outH} px
          </span>
        </div>
        <div className="checkerboard-bg flex w-full items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => {
              dragModeRef.current = null;
            }}
            className="max-w-full touch-none rounded-lg"
          />
        </div>
      </div>
    </div>
  );
};
