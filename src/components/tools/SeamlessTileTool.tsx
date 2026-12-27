import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  Flame,
  Grid,
  Move,
  RotateCcw,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, formatBytes } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import type { RawBitmap } from '@/lib/engines/resample';
import {
  analyzeSeamContinuity,
  autoFixSeamlessTile,
  createSampleNonSeamlessTile,
  equalizeTileLighting,
  makeMirrorTile,
  repairCenterSeamHeal,
  repairHermiteCrossFade,
  toroidalOffset,
  type SeamAnalysis,
  type TilePreviewMode,
} from '@/lib/engines/seamlessTile';

const PREVIEW_MODES: Array<{ id: TilePreviewMode; label: string }> = [
  { id: 'grid', label: 'Grid' },
  { id: 'half-drop', label: 'Half-Drop' },
  { id: 'half-brick', label: 'Half-Brick' },
  { id: 'mirror', label: 'Mirror' },
];

const REPEAT_COUNTS = [2, 3, 4] as const;

function scoreBadgeStyle(score: number): { bg: string; text: string; label: string } {
  if (score >= 90) {
    return { bg: '#DCFCE7', text: '#14532D', label: 'Super Seamless!' };
  }
  if (score >= 65) {
    return { bg: '#FEF3C7', text: '#92400E', label: 'Almost Seamless' };
  }
  return { bg: '#FEE2E2', text: '#991B1B', label: 'Visible Seams!' };
}

function drawPatternToContext(
  ctx: CanvasRenderingContext2D,
  tileCanvas: HTMLCanvasElement,
  heatmapCanvas: HTMLCanvasElement | null,
  width: number,
  height: number,
  options: {
    mode: TilePreviewMode;
    repeatCount: number;
    zoom: number;
    panX: number;
    panY: number;
    showSeamLines: boolean;
    showHeatmap: boolean;
    offset50: boolean;
  }
) {
  const { mode, repeatCount, zoom, panX, panY, showSeamLines, showHeatmap, offset50 } = options;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#F8F5F2';
  ctx.fillRect(0, 0, width, height);

  const baseTileW = (width / repeatCount) * zoom;
  const aspect = tileCanvas.height / Math.max(1, tileCanvas.width);
  const tileW = Math.max(24, baseTileW);
  const tileH = Math.max(24, tileW * aspect);

  const colsNeeded = Math.ceil(width / tileW) + 3;
  const rowsNeeded = Math.ceil(height / tileH) + 3;

  const startCol = Math.floor(-panX / tileW) - 1;
  const startRow = Math.floor(-panY / tileH) - 1;

  for (let row = startRow; row <= startRow + rowsNeeded; row++) {
    for (let col = startCol; col <= startCol + colsNeeded; col++) {
      let drawX = panX + col * tileW;
      let drawY = panY + row * tileH;

      if (mode === 'half-drop' && Math.abs(col) % 2 === 1) {
        drawY += tileH * 0.5;
      } else if (mode === 'half-brick' && Math.abs(row) % 2 === 1) {
        drawX += tileW * 0.5;
      }

      if (drawX + tileW < -2 || drawX > width + 2 || drawY + tileH < -2 || drawY > height + 2) {
        continue;
      }

      const flipX = mode === 'mirror' && Math.abs(col) % 2 === 1;
      const flipY = mode === 'mirror' && Math.abs(row) % 2 === 1;

      ctx.save();
      ctx.translate(drawX + (flipX ? tileW : 0), drawY + (flipY ? tileH : 0));
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      ctx.drawImage(tileCanvas, 0, 0, tileW + 0.5, tileH + 0.5);

      if (showHeatmap && heatmapCanvas) {
        ctx.drawImage(heatmapCanvas, 0, 0, tileW + 0.5, tileH + 0.5);
      }

      if (showSeamLines) {
        ctx.strokeStyle = 'rgba(255, 84, 112, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        if (offset50) {
          // In 50% offset mode the original borders sit right across the center cross
          ctx.beginPath();
          ctx.moveTo(tileW * 0.5, 0);
          ctx.lineTo(tileW * 0.5, tileH);
          ctx.moveTo(0, tileH * 0.5);
          ctx.lineTo(tileW, tileH * 0.5);
          ctx.stroke();
        } else {
          ctx.strokeRect(0.5, 0.5, tileW - 1, tileH - 1);
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }
}

export const SeamlessTileTool: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewWrapRef = useRef<HTMLDivElement>(null);

  const [fileName, setFileName] = useState('sample-terracotta-tile.png');
  const [originalBitmap, setOriginalBitmap] = useState<RawBitmap | null>(null);
  const [currentBitmap, setCurrentBitmap] = useState<RawBitmap | null>(null);
  const [history, setHistory] = useState<RawBitmap[]>([]);
  const [initialScore, setInitialScore] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Preview state
  const [previewMode, setPreviewMode] = useState<TilePreviewMode>('grid');
  const [repeatCount, setRepeatCount] = useState<(typeof REPEAT_COUNTS)[number]>(3);
  const [offset50, setOffset50] = useState(false);
  const [showSeamLines, setShowSeamLines] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Repair parameter state
  const [overlapPercent, setOverlapPercent] = useState(18);
  const [lightingStrength, setLightingStrength] = useState(85);
  const [healMethod, setHealMethod] = useState<'telea' | 'patch'>('telea');
  const [healBandPx, setHealBandPx] = useState(10);
  const [mirrorKeepSize, setMirrorKeepSize] = useState(true);

  // Export state
  const [exportFormat, setExportFormat] = useState<'image/png' | 'image/webp'>('image/png');
  const [webpQuality, setWebpQuality] = useState(92);
  const [wallpaperPreset, setWallpaperPreset] = useState<'2x2' | '3x3' | '4x4' | '1920x1080'>('3x3');
  const [lastExportInfo, setLastExportInfo] = useState<string | null>(null);

  const loadBitmapAsSource = useCallback((bmp: RawBitmap, name: string) => {
    setOriginalBitmap(bmp);
    setCurrentBitmap(bmp);
    setHistory([]);
    setFileName(name);
    const analysis = analyzeSeamContinuity(bmp);
    setInitialScore(analysis.score);
    setPan({ x: 0, y: 0 });
    setZoom(1);
    setStatusMsg(null);
    setLastExportInfo(null);
  }, []);

  const loadSampleTile = useCallback(() => {
    const sample = createSampleNonSeamlessTile(360);
    loadBitmapAsSource(sample, 'sample-terracotta-tile.png');
  }, [loadBitmapAsSource]);

  // Initialize immediately with the built-in non-seamless textured sample so users can test right away
  useEffect(() => {
    loadSampleTile();
  }, [loadSampleTile]);

  // If user dropped an image from the home launcher, swap it in cleanly
  usePendingImage((canvas, name) => {
    const bmp = canvasToBitmap(canvas);
    loadBitmapAsSource(bmp, name);
  });

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not read this image file.'));
        el.src = url;
      });
      URL.revokeObjectURL(url);
      // Cap working tile to 1536px max side so seam analysis & healing stay instant even on huge photos
      const maxSide = 1536;
      const scale = Math.max(img.naturalWidth, img.naturalHeight) > maxSide
        ? maxSide / Math.max(img.naturalWidth, img.naturalHeight)
        : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(16, Math.round(img.naturalWidth * scale));
      c.height = Math.max(16, Math.round(img.naturalHeight * scale));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      loadBitmapAsSource(canvasToBitmap(c), file.name);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to load image.');
    }
  };

  const analysis: SeamAnalysis | null = useMemo(() => {
    if (!currentBitmap) return null;
    return analyzeSeamContinuity(currentBitmap);
  }, [currentBitmap]);

  // Build cached offscreen tile + heatmap canvases for fast interactive pan/zoom redraws
  const renderAssets = useMemo(() => {
    if (!currentBitmap || !analysis) return null;
    const displayBmp = offset50 ? toroidalOffset(currentBitmap) : currentBitmap;
    const tileCanvas = bitmapToCanvas(displayBmp);
    const heatBmp = offset50 ? toroidalOffset(analysis.heatmap) : analysis.heatmap;
    const heatmapCanvas = bitmapToCanvas(heatBmp);
    return { tileCanvas, heatmapCanvas };
  }, [currentBitmap, analysis, offset50]);

  // Redraw preview canvas cleanly on state or viewport resize
  const redrawPreview = useCallback(() => {
    const canvas = previewCanvasRef.current;
    const wrap = previewWrapRef.current;
    if (!canvas || !wrap || !renderAssets) return;

    const cssW = Math.max(260, Math.floor(wrap.clientWidth));
    const cssH = Math.min(540, Math.max(300, Math.round(cssW * 0.68)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.height = `${cssH}px`;
    }

    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(dpr, dpr);
    drawPatternToContext(ctx, renderAssets.tileCanvas, renderAssets.heatmapCanvas, cssW, cssH, {
      mode: previewMode,
      repeatCount,
      zoom,
      panX: pan.x,
      panY: pan.y,
      showSeamLines,
      showHeatmap,
      offset50,
    });
    ctx.restore();
  }, [renderAssets, previewMode, repeatCount, zoom, pan, showSeamLines, showHeatmap, offset50]);

  useEffect(() => {
    redrawPreview();
  }, [redrawPreview]);

  useEffect(() => {
    const wrap = previewWrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => redrawPreview());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [redrawPreview]);

  const applyRepair = useCallback(
    async (label: string, fn: (bmp: RawBitmap) => RawBitmap) => {
      if (!currentBitmap || busy) return;
      setBusy(true);
      setStatusMsg(`Applying ${label}...`);
      await new Promise((r) => setTimeout(r, 15));
      try {
        const next = fn(currentBitmap);
        setHistory((prev) => [...prev.slice(-9), currentBitmap]);
        setCurrentBitmap(next);
        const nextScore = analyzeSeamContinuity(next).score;
        setStatusMsg(`${label} done — Seamless Score is now ${nextScore}/100!`);
      } finally {
        setBusy(false);
      }
    },
    [currentBitmap, busy]
  );

  const handleUndo = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setCurrentBitmap(previous);
    setStatusMsg('Undid last fix.');
  };

  const handleReset = () => {
    if (!originalBitmap) return;
    setCurrentBitmap(originalBitmap);
    setHistory([]);
    setStatusMsg('Reset back to the original tile.');
  };

  const exportSingleTile = async () => {
    if (!currentBitmap) return;
    const tileCanvas = bitmapToCanvas(currentBitmap);
    const ext = exportFormat === 'image/webp' ? 'webp' : 'png';
    const blob = await canvasToBlob(tileCanvas, exportFormat, exportFormat === 'image/webp' ? webpQuality / 100 : undefined);
    const baseName = fileName.replace(/\.[^.]+$/, '');
    downloadBlob(blob, `${baseName}-seamless-tile.${ext}`);
    setLastExportInfo(`Saved ${currentBitmap.width}×${currentBitmap.height} ${ext.toUpperCase()} (${formatBytes(blob.size)})`);
  };

  const exportWallpaper = async () => {
    if (!currentBitmap) return;
    const tileCanvas = bitmapToCanvas(currentBitmap);
    let outW = currentBitmap.width * 3;
    let outH = currentBitmap.height * 3;
    let reps = 3;

    if (wallpaperPreset === '2x2') {
      reps = 2;
      outW = currentBitmap.width * 2;
      outH = currentBitmap.height * 2;
    } else if (wallpaperPreset === '4x4') {
      reps = 4;
      outW = currentBitmap.width * 4;
      outH = currentBitmap.height * 4;
    } else if (wallpaperPreset === '1920x1080') {
      outW = 1920;
      outH = 1080;
      reps = Math.max(2, Math.round(1920 / Math.max(160, currentBitmap.width)));
    }

    // Clamp max export dimension safely for mobile memory
    const maxDim = 4096;
    if (outW > maxDim || outH > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.round(outW * s);
      outH = Math.round(outH * s);
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext('2d')!;
    drawPatternToContext(ctx, tileCanvas, null, outW, outH, {
      mode: previewMode,
      repeatCount: reps,
      zoom: 1,
      panX: 0,
      panY: 0,
      showSeamLines: false,
      showHeatmap: false,
      offset50: false,
    });

    const ext = exportFormat === 'image/webp' ? 'webp' : 'png';
    const blob = await canvasToBlob(outCanvas, exportFormat, exportFormat === 'image/webp' ? webpQuality / 100 : undefined);
    const baseName = fileName.replace(/\.[^.]+$/, '');
    downloadBlob(blob, `${baseName}-wallpaper-${wallpaperPreset}.${ext}`);
    outCanvas.width = 0;
    outCanvas.height = 0;
    setLastExportInfo(`Saved ${outW}×${outH} wallpaper ${ext.toUpperCase()} (${formatBytes(blob.size)})`);
  };

  const badge = scoreBadgeStyle(analysis?.score ?? 0);
  const scoreDelta = analysis && initialScore !== null ? analysis.score - initialScore : 0;

  return (
    <div className="space-y-5 min-w-0">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFileUpload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Top Upload + Score Banner */}
      <div className="comic-card bg-[#FFF9F2] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="comic-btn comic-btn-primary text-xs"
            >
              <Upload className="h-4 w-4" />
              Upload Texture
            </button>
            <button
              type="button"
              onClick={loadSampleTile}
              className="comic-btn comic-btn-yellow text-xs"
            >
              <Sparkles className="h-4 w-4" />
              Try Sample Tile
            </button>
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="comic-btn comic-btn-white text-xs"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
            )}
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                className="comic-btn comic-btn-white text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Original
              </button>
            )}
          </div>

          {currentBitmap && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-[#5C3629]">
              <span className="rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5 max-w-full truncate">
                {fileName}
              </span>
              <span className="rounded-full border-2 border-[#3B1F16] bg-[#E0F2FE] px-2.5 py-0.5 text-[#0C4A6E]">
                {currentBitmap.width} × {currentBitmap.height} px
              </span>
            </div>
          )}
        </div>

        {/* Live Seamless Continuity Scoreboard */}
        {analysis && (
          <div
            data-seam-scoreboard
            className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border-2 border-[#3B1F16] bg-white p-3.5 sm:grid-cols-3"
          >
            <div className="flex items-center justify-between gap-2 sm:justify-start min-w-0">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#7C4A3B]">
                  Seamless Score
                </p>
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span
                    data-seam-score
                    className="font-display text-3xl font-extrabold text-[#3B1F16]"
                  >
                    {analysis.score}
                  </span>
                  <span className="text-xs font-extrabold text-[#7C4A3B]">/ 100</span>
                  {scoreDelta > 0 && (
                    <span className="rounded-full border-2 border-[#3B1F16] bg-[#57CC99] px-2 py-0.5 text-[11px] font-extrabold text-[#3B1F16]">
                      +{scoreDelta} pts!
                    </span>
                  )}
                </div>
              </div>
              <span
                className="comic-pill shrink-0 text-[11px]"
                style={{ backgroundColor: badge.bg, color: badge.text }}
              >
                {badge.label}
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                <span>Left ↔ Right Edge</span>
                <span>{analysis.horizontalScore}/100</span>
              </div>
              <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6]">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${analysis.horizontalScore}%`,
                    backgroundColor: analysis.horizontalScore >= 85 ? '#57CC99' : analysis.horizontalScore >= 60 ? '#FFD23F' : '#FF5470',
                  }}
                />
              </div>
              <p className="mt-1 text-[11px] font-bold text-[#6B4436]">
                Avg color jump: {analysis.meanHorizontalRgbJump.toFixed(1)}
              </p>
            </div>

            <div className="min-w-0">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                <span>Top ↔ Bottom Edge</span>
                <span>{analysis.verticalScore}/100</span>
              </div>
              <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6]">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${analysis.verticalScore}%`,
                    backgroundColor: analysis.verticalScore >= 85 ? '#57CC99' : analysis.verticalScore >= 60 ? '#FFD23F' : '#FF5470',
                  }}
                />
              </div>
              <p className="mt-1 text-[11px] font-bold text-[#6B4436]">
                Avg color jump: {analysis.meanVerticalRgbJump.toFixed(1)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Main Workspace: Preview + Repair Sidebar */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Interactive Repeating Pattern Preview */}
        <div className="min-w-0 space-y-3 lg:col-span-8">
          <div className="comic-card bg-white p-3.5 sm:p-4">
            {/* Pattern Mode & Inspection Toggles */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {PREVIEW_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPreviewMode(m.id)}
                    className={`comic-btn px-2.5 py-1 text-xs ${
                      previewMode === m.id ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {REPEAT_COUNTS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRepeatCount(n)}
                    className={`comic-btn px-2.5 py-1 text-xs ${
                      repeatCount === n ? 'comic-btn-yellow' : 'comic-btn-white'
                    }`}
                  >
                    {n}×{n}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOffset50((v) => !v)}
                  className={`comic-btn px-2.5 py-1 text-xs ${
                    offset50 ? 'comic-btn-primary' : 'comic-btn-white'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  50% Offset {offset50 ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSeamLines((v) => !v)}
                  className={`comic-btn px-2.5 py-1 text-xs ${
                    showSeamLines ? 'comic-btn-sky' : 'comic-btn-white'
                  }`}
                >
                  <Grid className="h-3.5 w-3.5" />
                  Seam Lines
                </button>
                <button
                  type="button"
                  onClick={() => setShowHeatmap((v) => !v)}
                  className={`comic-btn px-2.5 py-1 text-xs ${
                    showHeatmap ? 'comic-btn-yellow' : 'comic-btn-white'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  Edge Heatmap
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="comic-btn comic-btn-white px-2 py-1 text-xs"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[3.2rem] text-center text-xs font-extrabold text-[#3B1F16]">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="comic-btn comic-btn-white px-2 py-1 text-xs"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="comic-btn comic-btn-white px-2 py-1 text-xs"
                >
                  Center
                </button>
              </div>
            </div>

            {/* Pan & Zoom Interactive Canvas */}
            <div
              ref={previewWrapRef}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileUpload(e.dataTransfer.files?.[0]);
              }}
              className="checkerboard-bg relative w-full overflow-hidden rounded-2xl border-[3px] border-[#3B1F16]"
            >
              <canvas
                ref={previewCanvasRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragRef.current = {
                    active: true,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: pan.x,
                    origY: pan.y,
                  };
                }}
                onPointerMove={(e) => {
                  if (!dragRef.current.active) return;
                  const dx = e.clientX - dragRef.current.startX;
                  const dy = e.clientY - dragRef.current.startY;
                  setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
                }}
                onPointerUp={() => {
                  dragRef.current.active = false;
                }}
                onPointerCancel={() => {
                  dragRef.current.active = false;
                }}
                className="block w-full cursor-grab touch-none active:cursor-grabbing"
              />

              <div className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
                <Move className="h-3 w-3 text-[#FF5470]" />
                Drag to pan • Drop any texture here
              </div>

              {showHeatmap && (
                <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-xl border-2 border-[#3B1F16] bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
                  Heatmap: <span className="text-[#15803D]">Green = Smooth</span> •{' '}
                  <span className="text-[#DC2626]">Red = Seam Jump</span>
                </div>
              )}
            </div>

            {statusMsg && (
              <p
                data-seam-status
                className="mt-3 rounded-xl border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-2 text-xs font-extrabold text-[#14532D]"
              >
                {statusMsg}
              </p>
            )}
          </div>
        </div>

        {/* Right: Seam Repair Controls & Export */}
        <div className="min-w-0 space-y-4 lg:col-span-4">
          {/* 1-Click Auto Fix + Individual Deterministic Repairs */}
          <div className="comic-card-pink p-4 space-y-3.5">
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
                Fix Visible Seams
              </h2>
              <p className="mt-0.5 text-xs font-bold text-[#5C3629]">
                Pick 1-Click Auto Fix or tune each repair step — 100% deterministic right on your device.
              </p>
            </div>

            <button
              type="button"
              disabled={busy || !currentBitmap}
              onClick={() =>
                applyRepair('1-Click Auto Fix', (bmp) =>
                  autoFixSeamlessTile(bmp, {
                    overlapPercent,
                    lightingStrength: lightingStrength / 100,
                  })
                )
              }
              className="comic-btn comic-btn-green w-full py-2.5 text-sm"
            >
              <Wand2 className="h-4 w-4" />
              1-Click Fix Seams (Lighting + Blend)
            </button>

            {/* Mode 1: Hermite Cross-Fade */}
            <div className="rounded-2xl border-2 border-[#3B1F16] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-xs font-extrabold text-[#3B1F16]">
                  1. Smooth Edge Blend (Hermite)
                </span>
                <span className="text-xs font-extrabold text-[#FF5470]">{overlapPercent}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={30}
                value={overlapPercent}
                aria-label="Hermite cross-fade overlap percent"
                onChange={(e) => setOverlapPercent(Number(e.target.value))}
                className="pig-slider"
              />
              <button
                type="button"
                disabled={busy || !currentBitmap}
                onClick={() =>
                  applyRepair('Smooth Edge Blend', (bmp) =>
                    repairHermiteCrossFade(bmp, overlapPercent)
                  )
                }
                className="comic-btn comic-btn-white w-full py-1.5 text-xs"
              >
                Apply Smooth Edge Blend
              </button>
            </div>

            {/* Mode 2: Lighting Equalizer */}
            <div className="rounded-2xl border-2 border-[#3B1F16] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-xs font-extrabold text-[#3B1F16]">
                  2. Even Out Lighting (Equalizer)
                </span>
                <span className="text-xs font-extrabold text-[#FF5470]">{lightingStrength}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={lightingStrength}
                aria-label="Lighting equalizer strength"
                onChange={(e) => setLightingStrength(Number(e.target.value))}
                className="pig-slider"
              />
              <button
                type="button"
                disabled={busy || !currentBitmap}
                onClick={() =>
                  applyRepair('Lighting Equalizer', (bmp) =>
                    equalizeTileLighting(bmp, lightingStrength / 100)
                  )
                }
                className="comic-btn comic-btn-white w-full py-1.5 text-xs"
              >
                <Sun className="h-3.5 w-3.5" />
                Flatten Uneven Shadows
              </button>
            </div>

            {/* Mode 3: Center-Seam Texture Heal */}
            <div className="rounded-2xl border-2 border-[#3B1F16] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-xs font-extrabold text-[#3B1F16]">
                  3. Center-Seam Texture Heal
                </span>
                <span className="text-xs font-extrabold text-[#FF5470]">{healBandPx}px</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setHealMethod('telea')}
                  className={`comic-btn flex-1 px-2 py-1 text-[11px] ${
                    healMethod === 'telea' ? 'comic-btn-sky' : 'comic-btn-white'
                  }`}
                >
                  Smooth (Telea)
                </button>
                <button
                  type="button"
                  onClick={() => setHealMethod('patch')}
                  className={`comic-btn flex-1 px-2 py-1 text-[11px] ${
                    healMethod === 'patch' ? 'comic-btn-sky' : 'comic-btn-white'
                  }`}
                >
                  Texture Patch
                </button>
              </div>
              <input
                type="range"
                min={4}
                max={20}
                value={healBandPx}
                aria-label="Center seam heal band width"
                onChange={(e) => setHealBandPx(Number(e.target.value))}
                className="pig-slider"
              />
              <button
                type="button"
                disabled={busy || !currentBitmap}
                onClick={() =>
                  applyRepair('Center-Seam Heal', (bmp) =>
                    repairCenterSeamHeal(bmp, healBandPx, healMethod)
                  )
                }
                className="comic-btn comic-btn-white w-full py-1.5 text-xs"
              >
                Heal Offset Seam Band
              </button>
            </div>

            {/* Mode 4: 2x2 Mirror Tile */}
            <div className="rounded-2xl border-2 border-[#3B1F16] bg-white p-3 space-y-2">
              <span className="block font-display text-xs font-extrabold text-[#3B1F16]">
                4. 2×2 Mirror Tile (100/100 Instant)
              </span>
              <label className="flex items-center gap-2 text-xs font-bold text-[#5C3629]">
                <input
                  type="checkbox"
                  checked={mirrorKeepSize}
                  onChange={(e) => setMirrorKeepSize(e.target.checked)}
                />
                Keep current tile pixel size
              </label>
              <button
                type="button"
                disabled={busy || !currentBitmap}
                onClick={() =>
                  applyRepair('2×2 Mirror Tile', (bmp) => makeMirrorTile(bmp, mirrorKeepSize))
                }
                className="comic-btn comic-btn-white w-full py-1.5 text-xs"
              >
                Create Symmetric 2×2 Mirror Tile
              </button>
            </div>
          </div>

          {/* Export Card */}
          <div className="comic-card-yellow p-4 space-y-3">
            <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
              Download Tile or Wallpaper
            </h2>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setExportFormat('image/png')}
                className={`comic-btn flex-1 px-2.5 py-1.5 text-xs ${
                  exportFormat === 'image/png' ? 'comic-btn-primary' : 'comic-btn-white'
                }`}
              >
                PNG (Lossless)
              </button>
              <button
                type="button"
                onClick={() => setExportFormat('image/webp')}
                className={`comic-btn flex-1 px-2.5 py-1.5 text-xs ${
                  exportFormat === 'image/webp' ? 'comic-btn-primary' : 'comic-btn-white'
                }`}
              >
                WebP (Small)
              </button>
            </div>

            {exportFormat === 'image/webp' && (
              <div>
                <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                  <span>WebP Quality</span>
                  <span>{webpQuality}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={100}
                  value={webpQuality}
                  aria-label="WebP export quality"
                  onChange={(e) => setWebpQuality(Number(e.target.value))}
                  className="pig-slider mt-1"
                />
              </div>
            )}

            <div>
              <p className="mb-1.5 text-xs font-extrabold text-[#3B1F16]">Wallpaper Size</p>
              <div className="flex flex-wrap gap-1.5">
                {(['2x2', '3x3', '4x4', '1920x1080'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setWallpaperPreset(preset)}
                    className={`comic-btn px-2.5 py-1 text-xs ${
                      wallpaperPreset === preset ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    {preset === '1920x1080' ? 'HD 1920×1080' : `${preset} Grid`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <button
                type="button"
                disabled={!currentBitmap}
                onClick={exportSingleTile}
                className="comic-btn comic-btn-primary w-full text-xs"
              >
                <Download className="h-4 w-4" />
                Download Single Tile
              </button>
              <button
                type="button"
                disabled={!currentBitmap}
                onClick={exportWallpaper}
                className="comic-btn comic-btn-sky w-full text-xs"
              >
                <Download className="h-4 w-4" />
                Download Full Wallpaper ({wallpaperPreset})
              </button>
            </div>

            {lastExportInfo && (
              <p className="rounded-xl border-2 border-[#3B1F16] bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-[#14532D]">
                {lastExportInfo}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
