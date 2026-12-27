import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Trash2, Grid, Shapes, Paintbrush, Upload, Undo2 } from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';

type BrushPreset = 'round' | 'airbrush' | 'ink' | 'watercolor' | 'chalk' | 'pixel' | 'piggy';
type SymmetryMode = 'off' | 'h' | 'v' | 'quad' | 'radial6' | 'radial8';
type ShapeKind = 'rect' | 'rounded' | 'circle' | 'star' | 'arrow' | 'speech' | 'heart' | 'pig-head' | 'polygon';

interface VectorShapeItem {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dashed: boolean;
  cornerRadius: number;
}

const CANVAS_SIZE = 540;

export const BrushesVectorsTool: React.FC = () => {
  const [activeTool, setActiveTool] = useState<'brush' | 'shape'>('brush');
  const [preset, setPreset] = useState<BrushPreset>('ink');
  const [color, setColor] = useState('#FF5470');
  const [size, setSize] = useState(18);
  const [hardness, setHardness] = useState(80);
  const [opacity, setOpacity] = useState(95);
  const [flow, setFlow] = useState(85);
  const [spacing, setSpacing] = useState(15);
  const [scatter, setScatter] = useState(0);
  const [jitter, setJitter] = useState(0);
  const [symmetry, setSymmetry] = useState<SymmetryMode>('off');
  const [seamlessMode, setSeamlessMode] = useState(false);

  // Vector Shapes
  const [shapeKind, setShapeKind] = useState<ShapeKind>('pig-head');
  const [shapeFill, setShapeFill] = useState('#FFB8D9');
  const [shapeStroke, setShapeStroke] = useState('#3B1F16');
  const [shapeStrokeW, setShapeStrokeW] = useState(4);
  const [shapeDashed, setShapeDashed] = useState(false);
  const [shapes, setShapes] = useState<VectorShapeItem[]>([]);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);

  const paintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const tilePreviewRef = useRef<HTMLCanvasElement>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const paintingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const draggingShapeRef = useRef<{ id: string; ox: number; oy: number } | null>(null);

  const ensurePaintCanvas = useCallback(() => {
    if (!paintCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = CANVAS_SIZE;
      c.height = CANVAS_SIZE;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFF9F2';
      ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      paintCanvasRef.current = c;
      undoStackRef.current = [ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE)];
    }
    return paintCanvasRef.current;
  }, []);

  const drawVectorShape = (ctx: CanvasRenderingContext2D, s: VectorShapeItem) => {
    ctx.save();
    ctx.fillStyle = s.fill;
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = s.strokeWidth;
    ctx.lineJoin = 'round';
    ctx.setLineDash(s.dashed ? [10, 6] : []);

    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    const rx = s.w / 2;
    const ry = s.h / 2;

    ctx.beginPath();
    if (s.kind === 'rect') {
      ctx.rect(s.x, s.y, s.w, s.h);
    } else if (s.kind === 'rounded') {
      ctx.roundRect(s.x, s.y, s.w, s.h, Math.min(s.cornerRadius, rx, ry));
    } else if (s.kind === 'circle') {
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    } else if (s.kind === 'polygon') {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const px = cx + Math.cos(a) * rx;
        const py = cy + Math.sin(a) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (s.kind === 'star') {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 1 : 0.45;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const px = cx + Math.cos(a) * rx * r;
        const py = cy + Math.sin(a) * ry * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (s.kind === 'arrow') {
      ctx.moveTo(s.x, cy - ry * 0.35);
      ctx.lineTo(s.x + s.w * 0.6, cy - ry * 0.35);
      ctx.lineTo(s.x + s.w * 0.6, s.y);
      ctx.lineTo(s.x + s.w, cy);
      ctx.lineTo(s.x + s.w * 0.6, s.y + s.h);
      ctx.lineTo(s.x + s.w * 0.6, cy + ry * 0.35);
      ctx.lineTo(s.x, cy + ry * 0.35);
      ctx.closePath();
    } else if (s.kind === 'speech') {
      ctx.roundRect(s.x, s.y, s.w, s.h * 0.78, 18);
      ctx.moveTo(s.x + s.w * 0.25, s.y + s.h * 0.78);
      ctx.lineTo(s.x + s.w * 0.14, s.y + s.h);
      ctx.lineTo(s.x + s.w * 0.42, s.y + s.h * 0.78);
    } else if (s.kind === 'heart') {
      ctx.moveTo(cx, s.y + s.h * 0.92);
      ctx.bezierCurveTo(s.x - rx * 0.2, cy, s.x, s.y, cx, s.y + s.h * 0.3);
      ctx.bezierCurveTo(s.x + s.w, s.y, s.x + s.w + rx * 0.2, cy, cx, s.y + s.h * 0.92);
    } else if (s.kind === 'pig-head') {
      // Cute editable cartoon pig head vector!
      ctx.ellipse(cx, cy, rx * 0.9, ry * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy + ry * 0.18, rx * 0.38, ry * 0.26, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FF85B3';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = s.stroke;
      ctx.beginPath();
      ctx.arc(cx - rx * 0.3, cy - ry * 0.18, Math.max(3, rx * 0.09), 0, Math.PI * 2);
      ctx.arc(cx + rx * 0.3, cy - ry * 0.18, Math.max(3, rx * 0.09), 0, Math.PI * 2);
      ctx.arc(cx - rx * 0.13, cy + ry * 0.18, Math.max(2, rx * 0.07), 0, Math.PI * 2);
      ctx.arc(cx + rx * 0.13, cy + ry * 0.18, Math.max(2, rx * 0.07), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.fill();
    if (s.strokeWidth > 0) ctx.stroke();
    ctx.restore();
  };

  const compositeAll = useCallback(() => {
    const paintC = ensurePaintCanvas();
    const view = displayCanvasRef.current;
    if (!view) return;
    const ctx = view.getContext('2d')!;
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.drawImage(paintC, 0, 0);

    for (const s of shapes) {
      drawVectorShape(ctx, s);
      if (s.id === selectedShapeId) {
        ctx.save();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(s.x - 4, s.y - 4, s.w + 8, s.h + 8);
        ctx.restore();
      }
    }

    // Symmetry axis guides
    if (symmetry !== 'off') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 84, 112, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      if (symmetry === 'h' || symmetry === 'quad') {
        ctx.beginPath(); ctx.moveTo(CANVAS_SIZE / 2, 0); ctx.lineTo(CANVAS_SIZE / 2, CANVAS_SIZE); ctx.stroke();
      }
      if (symmetry === 'v' || symmetry === 'quad') {
        ctx.beginPath(); ctx.moveTo(0, CANVAS_SIZE / 2); ctx.lineTo(CANVAS_SIZE, CANVAS_SIZE / 2); ctx.stroke();
      }
      if (symmetry === 'radial6' || symmetry === 'radial8') {
        const folds = symmetry === 'radial6' ? 6 : 8;
        for (let i = 0; i < folds; i++) {
          const a = (i * Math.PI * 2) / folds;
          ctx.beginPath();
          ctx.moveTo(CANVAS_SIZE / 2, CANVAS_SIZE / 2);
          ctx.lineTo(CANVAS_SIZE / 2 + Math.cos(a) * CANVAS_SIZE, CANVAS_SIZE / 2 + Math.sin(a) * CANVAS_SIZE);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Update live 3x3 seamless pattern preview
    if (seamlessMode && tilePreviewRef.current) {
      const tp = tilePreviewRef.current;
      const tctx = tp.getContext('2d')!;
      const cell = tp.width / 3;
      tctx.clearRect(0, 0, tp.width, tp.height);
      for (let ry = 0; ry < 3; ry++) {
        for (let rx = 0; rx < 3; rx++) {
          tctx.drawImage(view, rx * cell, ry * cell, cell, cell);
        }
      }
    }
  }, [ensurePaintCanvas, shapes, selectedShapeId, symmetry, seamlessMode]);

  useEffect(() => {
    compositeAll();
  }, [compositeAll]);

  usePendingImage((c) => {
    const paint = ensurePaintCanvas();
    const ctx = paint.getContext('2d')!;
    ctx.drawImage(c, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
    compositeAll();
  });

  const stampDab = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
    const jSize = jitter > 0 ? size * (1 + (Math.random() - 0.5) * (jitter / 50)) : size;
    const r = Math.max(1.5, jSize / 2);
    const sx = scatter > 0 ? x + (Math.random() - 0.5) * scatter * 2 : x;
    const sy = scatter > 0 ? y + (Math.random() - 0.5) * scatter * 2 : y;
    const alpha = (opacity / 100) * (flow / 100);

    const drawOne = (px: number, py: number) => {
      ctx.save();
      ctx.globalAlpha = preset === 'watercolor' ? alpha * 0.28 : alpha;

      if (preset === 'pixel') {
        const step = Math.max(4, Math.round(r));
        ctx.fillStyle = color;
        ctx.fillRect(Math.floor(px / step) * step, Math.floor(py / step) * step, step, step);
      } else if (preset === 'chalk') {
        ctx.fillStyle = color;
        for (let k = 0; k < 18; k++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.random() * r;
          ctx.fillRect(px + Math.cos(ang) * dist, py + Math.sin(ang) * dist, 2.2, 2.2);
        }
      } else if (preset === 'piggy') {
        // Cute mini pig snout stamp!
        ctx.fillStyle = color;
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(px, py, r * 1.15, r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3B1F16';
        ctx.beginPath();
        ctx.ellipse(px - r * 0.35, py, Math.max(1.5, r * 0.18), Math.max(2, r * 0.28), 0, 0, Math.PI * 2);
        ctx.ellipse(px + r * 0.35, py, Math.max(1.5, r * 0.18), Math.max(2, r * 0.28), 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (preset === 'airbrush' || (preset === 'round' && hardness < 90)) {
        const g = ctx.createRadialGradient(px, py, (hardness / 100) * r * (preset === 'airbrush' ? 0.1 : 0.85), px, py, r);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        if (preset === 'ink') {
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    // Wrap around all 9 toroidal offsets when Seamless Pattern mode is ON!
    const offsets = seamlessMode
      ? [
          [0, 0],
          [-CANVAS_SIZE, 0],
          [CANVAS_SIZE, 0],
          [0, -CANVAS_SIZE],
          [0, CANVAS_SIZE],
          [-CANVAS_SIZE, -CANVAS_SIZE],
          [CANVAS_SIZE, -CANVAS_SIZE],
          [-CANVAS_SIZE, CANVAS_SIZE],
          [CANVAS_SIZE, CANVAS_SIZE],
        ]
      : [[0, 0]];

    for (const [ox, oy] of offsets) {
      drawOne(sx + ox, sy + oy);
    }
  };

  const paintWithSymmetry = (x: number, y: number) => {
    const paint = ensurePaintCanvas();
    const ctx = paint.getContext('2d')!;
    const cx = CANVAS_SIZE / 2;
    const cy = CANVAS_SIZE / 2;

    if (symmetry === 'off') {
      stampDab(ctx, x, y);
    } else if (symmetry === 'h') {
      stampDab(ctx, x, y);
      stampDab(ctx, CANVAS_SIZE - x, y);
    } else if (symmetry === 'v') {
      stampDab(ctx, x, y);
      stampDab(ctx, x, CANVAS_SIZE - y);
    } else if (symmetry === 'quad') {
      stampDab(ctx, x, y);
      stampDab(ctx, CANVAS_SIZE - x, y);
      stampDab(ctx, x, CANVAS_SIZE - y);
      stampDab(ctx, CANVAS_SIZE - x, CANVAS_SIZE - y);
    } else {
      const folds = symmetry === 'radial6' ? 6 : 8;
      const dx = x - cx;
      const dy = y - cy;
      for (let i = 0; i < folds; i++) {
        const ang = (i * Math.PI * 2) / folds;
        const rx = cx + dx * Math.cos(ang) - dy * Math.sin(ang);
        const ry = cy + dx * Math.sin(ang) + dy * Math.cos(ang);
        stampDab(ctx, rx, ry);
      }
    }
  };

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE,
    };
  };

  const addShape = () => {
    const id = `shape-${Date.now()}`;
    const next: VectorShapeItem = {
      id,
      kind: shapeKind,
      x: CANVAS_SIZE / 2 - 75,
      y: CANVAS_SIZE / 2 - 65,
      w: 150,
      h: 130,
      fill: shapeFill,
      stroke: shapeStroke,
      strokeWidth: shapeStrokeW,
      dashed: shapeDashed,
      cornerRadius: 20,
    };
    setShapes((prev) => [...prev, next]);
    setSelectedShapeId(id);
    setActiveTool('shape');
  };

  const exportSingleTile = async () => {
    const c = document.createElement('canvas');
    c.width = CANVAS_SIZE;
    c.height = CANVAS_SIZE;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(ensurePaintCanvas(), 0, 0);
    shapes.forEach((s) => drawVectorShape(ctx, s));
    const blob = await canvasToBlob(c, 'image/png');
    downloadBlob(blob, 'pigture-art-tile.png');
  };

  const exportWallpaper = async () => {
    const tile = document.createElement('canvas');
    tile.width = CANVAS_SIZE;
    tile.height = CANVAS_SIZE;
    const tctx = tile.getContext('2d')!;
    tctx.drawImage(ensurePaintCanvas(), 0, 0);
    shapes.forEach((s) => drawVectorShape(tctx, s));

    const wall = document.createElement('canvas');
    wall.width = 1620;
    wall.height = 1080;
    const wctx = wall.getContext('2d')!;
    for (let y = 0; y < wall.height; y += CANVAS_SIZE) {
      for (let x = 0; x < wall.width; x += CANVAS_SIZE) {
        wctx.drawImage(tile, x, y);
      }
    }
    const blob = await canvasToBlob(wall, 'image/png');
    downloadBlob(blob, 'pigture-seamless-wallpaper.png');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Brush / Vector Controls */}
      <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setActiveTool('brush')} className={`comic-btn py-2 text-xs ${activeTool === 'brush' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
            <Paintbrush className="h-4 w-4" /> Draw Brushes
          </button>
          <button type="button" onClick={() => setActiveTool('shape')} className={`comic-btn py-2 text-xs ${activeTool === 'shape' ? 'comic-btn-yellow' : 'comic-btn-white'}`}>
            <Shapes className="h-4 w-4" /> Shapes &amp; Stickers
          </button>
        </div>

        {activeTool === 'brush' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['ink', 'Comic Ink'],
                  ['round', 'Round'],
                  ['airbrush', 'Airbrush'],
                  ['watercolor', 'Water'],
                  ['chalk', 'Chalk'],
                  ['pixel', 'Pixel'],
                  ['piggy', 'Pig Stamp'],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPreset(id)}
                  className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
                    preset === id ? 'bg-[#FFD23F]' : 'bg-[#FFF9F2]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 rounded-lg border-2 border-[#3B1F16]" />
              {['#FF5470', '#FF85B3', '#FFD23F', '#57CC99', '#38BDF8', '#A78BFA', '#3B1F16', '#FFF9F2'].map((sw) => (
                <button
                  key={sw}
                  type="button"
                  onClick={() => setColor(sw)}
                  className="h-7 w-7 rounded-full border-2 border-[#3B1F16]"
                  style={{ backgroundColor: sw }}
                  aria-label={`Color ${sw}`}
                />
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-extrabold">Brush Size: {size}px</label><input type="range" min={3} max={84} value={size} onChange={(e) => setSize(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Soft / Hard Edge: {hardness}%</label><input type="range" min={0} max={100} value={hardness} onChange={(e) => setHardness(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">See-Through (Opacity): {opacity}%</label><input type="range" min={10} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Paint Flow: {flow}%</label><input type="range" min={10} max={100} value={flow} onChange={(e) => setFlow(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Dot Spacing: {spacing}px</label><input type="range" min={2} max={50} value={spacing} onChange={(e) => setSpacing(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Spray Scatter: {scatter}px</label><input type="range" min={0} max={60} value={scatter} onChange={(e) => setScatter(Number(e.target.value))} className="pig-slider" /></div>
            </div>
            <div><label className="text-xs font-extrabold">Random Size (Jitter): {jitter}%</label><input type="range" min={0} max={100} value={jitter} onChange={(e) => setJitter(Number(e.target.value))} className="pig-slider" /></div>

            <div>
              <p className="mb-1 font-display text-xs font-extrabold uppercase text-[#FF5470]">Mirror &amp; Kaleidoscope</p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['off', 'Off'],
                    ['h', 'Mirror H'],
                    ['v', 'Mirror V'],
                    ['quad', 'Quad'],
                    ['radial6', '6-Kaleido'],
                    ['radial8', '8-Kaleido'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setSymmetry(k)} className={`rounded-xl border-2 border-[#3B1F16] py-1 text-[11px] font-extrabold ${symmetry === k ? 'bg-[#57CC99]' : 'bg-white'}`}>
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['pig-head', 'Pig Head'],
                  ['speech', 'Speech'],
                  ['star', 'Star'],
                  ['heart', 'Heart'],
                  ['rect', 'Rect'],
                  ['rounded', 'Rounded'],
                  ['circle', 'Circle'],
                  ['polygon', 'Hexagon'],
                  ['arrow', 'Arrow'],
                ] as const
              ).map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setShapeKind(k)} className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${shapeKind === k ? 'bg-[#FFD23F]' : 'bg-[#FFF9F2]'}`}>
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              <label className="flex items-center gap-1">Fill <input type="color" value={shapeFill} onChange={(e) => setShapeFill(e.target.value)} className="h-7 w-9 rounded border-2 border-[#3B1F16]" /></label>
              <label className="flex items-center gap-1">Stroke <input type="color" value={shapeStroke} onChange={(e) => setShapeStroke(e.target.value)} className="h-7 w-9 rounded border-2 border-[#3B1F16]" /></label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={shapeDashed} onChange={(e) => setShapeDashed(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" /> Dashed</label>
            </div>
            <div>
              <label className="text-xs font-extrabold">Outline Thickness: {shapeStrokeW}px</label>
              <input type="range" min={0} max={14} value={shapeStrokeW} onChange={(e) => setShapeStrokeW(Number(e.target.value))} className="pig-slider" />
            </div>
            <button type="button" onClick={addShape} className="comic-btn comic-btn-primary w-full py-2 text-xs">
              + Add Shape to Canvas
            </button>
            {selectedShapeId && (
              <button
                type="button"
                onClick={() => {
                  setShapes((prev) => prev.filter((s) => s.id !== selectedShapeId));
                  setSelectedShapeId(null);
                }}
                className="comic-btn comic-btn-white w-full py-1.5 text-xs text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Selected Shape
              </button>
            )}
          </div>
        )}

        {/* Seamless Pattern Toggle & Exports */}
        <div className="space-y-2 border-t-2 border-[#3B1F16]/15 pt-3">
          <button
            type="button"
            onClick={() => setSeamlessMode((v) => !v)}
            className={`comic-btn w-full py-2 text-xs ${seamlessMode ? 'comic-btn-green' : 'comic-btn-sky'}`}
          >
            <Grid className="h-4 w-4" />
            {seamlessMode ? 'Repeating Wallpaper Mode: ON' : 'Turn On Repeating Wallpaper Mode (3×3)'}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={exportSingleTile} className="comic-btn comic-btn-primary py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> Save Single Tile
            </button>
            <button type="button" onClick={exportWallpaper} className="comic-btn comic-btn-yellow py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> Save Wallpaper
            </button>
          </div>
        </div>
      </div>

      {/* Right Interactive Drawing Canvas + Live 3x3 Preview */}
      <div className="space-y-4 lg:col-span-7">
        <div className="comic-card bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-sm font-extrabold">
              {activeTool === 'brush' ? 'Doodle Pad (Lines wrap across edges in Wallpaper Mode!)' : 'Drag any Shape to move it around'}
            </span>
            <div className="flex gap-2">
              <label className="comic-btn comic-btn-white cursor-pointer px-2.5 py-1 text-xs">
                <Upload className="h-3.5 w-3.5" /> Paint Over Photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const img = await loadImageFromBlob(f);
                      const p = ensurePaintCanvas();
                      p.getContext('2d')!.drawImage(img, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
                      compositeAll();
                    }
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const p = ensurePaintCanvas();
                  if (undoStackRef.current.length > 1) {
                    undoStackRef.current.pop();
                    const prev = undoStackRef.current[undoStackRef.current.length - 1];
                    p.getContext('2d')!.putImageData(prev, 0, 0);
                    compositeAll();
                  }
                }}
                className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = ensurePaintCanvas();
                  const ctx = p.getContext('2d')!;
                  ctx.fillStyle = '#FFF9F2';
                  ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
                  setShapes([]);
                  undoStackRef.current = [ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE)];
                  compositeAll();
                }}
                className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="checkerboard-bg flex justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
            <canvas
              ref={displayCanvasRef}
              width={CANVAS_SIZE}
              height={CANVAS_SIZE}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const pt = getPt(e);
                if (activeTool === 'shape') {
                  const hit = [...shapes].reverse().find((s) => pt.x >= s.x && pt.x <= s.x + s.w && pt.y >= s.y && pt.y <= s.y + s.h);
                  if (hit) {
                    setSelectedShapeId(hit.id);
                    draggingShapeRef.current = { id: hit.id, ox: pt.x - hit.x, oy: pt.y - hit.y };
                  } else {
                    setSelectedShapeId(null);
                  }
                  return;
                }
                paintingRef.current = true;
                lastPtRef.current = pt;
                paintWithSymmetry(pt.x, pt.y);
                compositeAll();
              }}
              onPointerMove={(e) => {
                const pt = getPt(e);
                if (draggingShapeRef.current) {
                  const { id, ox, oy } = draggingShapeRef.current;
                  setShapes((prev) => prev.map((s) => (s.id === id ? { ...s, x: pt.x - ox, y: pt.y - oy } : s)));
                  return;
                }
                if (!paintingRef.current || !lastPtRef.current) return;
                const dist = Math.hypot(pt.x - lastPtRef.current.x, pt.y - lastPtRef.current.y);
                const step = Math.max(2, spacing * 0.6);
                if (dist >= step) {
                  const steps = Math.ceil(dist / step);
                  for (let i = 1; i <= steps; i++) {
                    const t = i / steps;
                    paintWithSymmetry(
                      lastPtRef.current.x + (pt.x - lastPtRef.current.x) * t,
                      lastPtRef.current.y + (pt.y - lastPtRef.current.y) * t
                    );
                  }
                  lastPtRef.current = pt;
                  compositeAll();
                }
              }}
              onPointerUp={() => {
                if (paintingRef.current) {
                  const p = ensurePaintCanvas();
                  undoStackRef.current.push(p.getContext('2d')!.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE));
                  if (undoStackRef.current.length > 20) undoStackRef.current.shift();
                }
                paintingRef.current = false;
                lastPtRef.current = null;
                draggingShapeRef.current = null;
              }}
              className="aspect-square w-full max-w-[480px] cursor-crosshair touch-none rounded-xl border-2 border-[#3B1F16]"
            />
          </div>
        </div>

        {seamlessMode && (
          <div className="comic-card-pink p-4">
            <p className="mb-2 font-display text-sm font-extrabold text-[#3B1F16]">
              Live 3×3 Repeating Wallpaper Preview
            </p>
            <canvas
              ref={tilePreviewRef}
              width={480}
              height={480}
              className="mx-auto aspect-square w-full max-w-[360px] rounded-xl border-[2.5px] border-[#3B1F16]"
            />
          </div>
        )}
      </div>
    </div>
  );
};
