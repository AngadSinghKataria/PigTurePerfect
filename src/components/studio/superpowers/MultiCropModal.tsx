import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Download,
  Eye,
  LayoutGrid,
  RotateCcw,
  X,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  computeFocalCropRect,
  getDefaultFocalPoint,
  MULTI_CROP_PRESETS,
  type MultiCropPreset,
  type MultiCropRatioId,
} from '@/lib/studio/superpowers/multiCrop';
import type { MultiCropFocalPoint } from '@/lib/studio/types';

interface MultiCropModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

interface PreviewCardProps {
  preset: MultiCropPreset;
  sourceCanvas: HTMLCanvasElement | null;
  focal: MultiCropFocalPoint;
  selected: boolean;
  isLiveOverlay: boolean;
  onToggleSelected: () => void;
  onChangeFocal: (next: MultiCropFocalPoint, commit: boolean) => void;
  onToggleLiveOverlay: () => void;
}

const MultiCropPreviewCard: React.FC<PreviewCardProps> = ({
  preset,
  sourceCanvas,
  focal,
  selected,
  isLiveOverlay,
  onToggleSelected,
  onChangeFocal,
  onToggleLiveOverlay,
}) => {
  const previewRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  // Draw cropped preview + safe-zone & unsafe-zone guides + focal crosshair
  useEffect(() => {
    const cv = previewRef.current;
    if (!cv || !sourceCanvas) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const maxW = 240;
    const maxH = 160;
    const aspect = preset.targetWidth / preset.targetHeight;
    let pw = maxW;
    let ph = Math.round(pw / aspect);
    if (ph > maxH) {
      ph = maxH;
      pw = Math.round(ph * aspect);
    }
    cv.width = Math.max(60, pw);
    cv.height = Math.max(60, ph);

    const crop = computeFocalCropRect(
      sourceCanvas.width,
      sourceCanvas.height,
      preset.targetWidth,
      preset.targetHeight,
      focal
    );

    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, cv.width, cv.height);

    // Draw unsafe zones
    for (const z of preset.unsafeZones) {
      ctx.fillStyle = z.color;
      ctx.fillRect(z.x * cv.width, z.y * cv.height, z.w * cv.width, z.h * cv.height);
    }

    // Draw extra guide (1:1 Grid Center / Avatar Circle / Print Trim Line)
    if (preset.extraGuide) {
      const g = preset.extraGuide;
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash(preset.isPrintBleed ? [] : [4, 3]);
      if (g.shape === 'circle') {
        ctx.beginPath();
        ctx.ellipse(
          (g.x + g.w * 0.5) * cv.width,
          (g.y + g.h * 0.5) * cv.height,
          g.w * cv.width * 0.5,
          g.h * cv.height * 0.5,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      } else {
        ctx.strokeRect(g.x * cv.width, g.y * cv.height, g.w * cv.width, g.h * cv.height);
      }
      ctx.setLineDash([]);
    }

    // Draw safe zone box
    ctx.strokeStyle = '#57CC99';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(
      preset.safeRect.x * cv.width,
      preset.safeRect.y * cv.height,
      preset.safeRect.w * cv.width,
      preset.safeRect.h * cv.height
    );
    ctx.setLineDash([]);

    // Draw focal marker mapped into preview coordinates
    const relX = (focal.x * sourceCanvas.width - crop.x) / Math.max(1, crop.w);
    const relY = (focal.y * sourceCanvas.height - crop.y) / Math.max(1, crop.h);
    const fx = Math.max(6, Math.min(cv.width - 6, relX * cv.width));
    const fy = Math.max(6, Math.min(cv.height - 6, relY * cv.height));
    ctx.fillStyle = '#FFD23F';
    ctx.strokeStyle = '#3B1F16';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }, [sourceCanvas, preset, focal]);

  const updateFromPointer = (e: React.PointerEvent<HTMLCanvasElement>, commit: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    onChangeFocal({ x: nx, y: ny }, commit);
  };

  return (
    <div
      data-multicrop-card={preset.id}
      className={`flex min-w-0 flex-col gap-2 rounded-2xl border-2 border-[#3B1F16] p-2.5 transition-colors ${
        selected ? 'bg-white shadow-[3px_3px_0_#3B1F16]' : 'bg-[#FFF9F2]/70 opacity-75'
      }`}
    >
      <div className="flex items-start justify-between gap-1.5">
        <label className="flex min-w-0 cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelected}
            className="accent-[#FF5470]"
          />
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-extrabold text-[#3B1F16]">
              {preset.name}
            </p>
            <p className="text-[10px] font-bold text-[#6B4436]">
              {preset.targetWidth} × {preset.targetHeight} px ({preset.aspectLabel})
            </p>
          </div>
        </label>
        <button
          type="button"
          data-live-safezone-btn={preset.id}
          onClick={onToggleLiveOverlay}
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold ${
            isLiveOverlay ? 'bg-[#57CC99] text-[#3B1F16]' : 'bg-[#FFF9F2] hover:bg-[#FFD23F]'
          }`}
          title="Toggle this Safe-Zone overlay live on the main Studio canvas"
        >
          <Eye className="h-2.5 w-2.5" /> {isLiveOverlay ? 'Live ON' : 'Live'}
        </button>
      </div>

      {/* Interactive Focal-Point Preview Canvas */}
      <div className="checkerboard-bg flex h-[168px] items-center justify-center overflow-hidden rounded-xl border-2 border-[#3B1F16] p-1">
        <canvas
          ref={previewRef}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingRef.current = true;
            updateFromPointer(e, false);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            updateFromPointer(e, false);
          }}
          onPointerUp={(e) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            updateFromPointer(e, true);
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          className="max-h-full max-w-full cursor-crosshair touch-none rounded shadow-sm"
          title="Click or drag anywhere on this preview to move the focal point!"
        />
      </div>

      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-[#5C3629]">
        <span className="inline-flex items-center gap-1 truncate">
          <Crosshair className="h-3 w-3 shrink-0 text-[#FF5470]" />
          Focal: {Math.round(focal.x * 100)}%, {Math.round(focal.y * 100)}%
        </span>
        <span className="shrink-0 text-[9px] font-bold text-[#6B4436]">Drag to frame</span>
      </div>
    </div>
  );
};

export const MultiCropModal: React.FC<MultiCropModalProps> = ({ engine, snap }) => {
  const [selectedIds, setSelectedIds] = useState<MultiCropRatioId[]>(
    MULTI_CROP_PRESETS.map((p) => p.id)
  );
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [quality, setQuality] = useState<number>(92);
  const [exporting, setExporting] = useState(false);
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!snap.multiCropModalOpen) return;
    setSourceCanvas(engine.renderFullResolutionForExport());
  }, [engine, snap.multiCropModalOpen, snap.version]);

  if (!snap.multiCropModalOpen) return null;

  const toggleRatio = (id: MultiCropRatioId) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleExportZip = async () => {
    if (selectedIds.length === 0) return;
    setExporting(true);
    try {
      await engine.exportMultiCropPack(selectedIds, format, quality / 100);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      data-multi-crop-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2.5 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) engine.setMultiCropModalOpen(false);
      }}
    >
      <div className="comic-card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden bg-[#FFF9F2]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#3B1F16] bg-[#FFD23F] px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-[#3B1F16] sm:text-lg">
              <LayoutGrid className="h-5 w-5 text-[#FF5470]" />
              Social &amp; Print Safe-Zones + Multi-Crop Export Pack
            </h2>
            <p className="text-[11px] font-bold text-[#5C3629]">
              Drag each yellow crosshair to frame the best crop, preview live safe zones, and download every ratio in 1 ZIP!
            </p>
          </div>
          <button
            type="button"
            onClick={() => engine.setMultiCropModalOpen(false)}
            className="rounded-xl border-2 border-[#3B1F16] bg-white p-1.5 hover:bg-[#FFF0F6]"
            aria-label="Close Multi-Crop Modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Canvas Safe-Zone Quick Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#3B1F16]/20 bg-white px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-display text-[11px] font-extrabold text-[#3B1F16]">
              Live Canvas Overlay:
            </span>
            <button
              type="button"
              onClick={() => engine.setSafeZoneOverlay('none')}
              className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                snap.doc.safeZoneOverlay === 'none' ? 'bg-[#3B1F16] text-white' : 'bg-[#FFF9F2]'
              }`}
            >
              Off
            </button>
            {MULTI_CROP_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                data-safezone-quick={p.id}
                onClick={() =>
                  engine.setSafeZoneOverlay(snap.doc.safeZoneOverlay === p.id ? 'none' : p.id)
                }
                className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                  snap.doc.safeZoneOverlay === p.id
                    ? 'bg-[#57CC99] text-[#3B1F16]'
                    : 'bg-white hover:bg-[#FFF8D6]'
                }`}
              >
                {p.shortName}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => engine.resetMultiCropFocals()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-[#FFF9F2] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          >
            <RotateCcw className="h-3 w-3" /> Center All Focals
          </button>
        </div>

        {/* Interactive 5-Ratio Preview Grid */}
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 sm:grid-cols-2 lg:grid-cols-3">
          {MULTI_CROP_PRESETS.map((preset) => (
            <MultiCropPreviewCard
              key={preset.id}
              preset={preset}
              sourceCanvas={sourceCanvas}
              focal={snap.doc.multiCropFocals?.[preset.id] ?? getDefaultFocalPoint()}
              selected={selectedIds.includes(preset.id)}
              isLiveOverlay={snap.doc.safeZoneOverlay === preset.id}
              onToggleSelected={() => toggleRatio(preset.id)}
              onChangeFocal={(pt, commit) => engine.setMultiCropFocal(preset.id, pt, commit)}
              onToggleLiveOverlay={() =>
                engine.setSafeZoneOverlay(
                  snap.doc.safeZoneOverlay === preset.id ? 'none' : preset.id
                )
              }
            />
          ))}
        </div>

        {/* Footer Format & 1-Click ZIP Export CTA */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#3B1F16] bg-white px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-0.5">
              {(['png', 'jpeg', 'webp'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold uppercase ${
                    format === fmt ? 'bg-[#FFD23F] text-[#3B1F16]' : 'text-[#5C3629]'
                  }`}
                >
                  {fmt === 'jpeg' ? 'JPG' : fmt}
                </button>
              ))}
            </div>
            {format !== 'png' && (
              <label className="flex items-center gap-1.5 text-[11px] font-bold">
                <span>Quality: {quality}%</span>
                <input
                  type="range"
                  min={65}
                  max={100}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="pig-slider w-20"
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => engine.setMultiCropModalOpen(false)}
              className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
            >
              Done
            </button>
            <button
              type="button"
              data-multicrop-export-zip
              disabled={selectedIds.length === 0 || exporting}
              onClick={() => void handleExportZip()}
              className="comic-btn comic-btn-green px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              {exporting ? (
                <>Packing ZIP...</>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  Export {selectedIds.length} Ratio{selectedIds.length === 1 ? '' : 's'} as ZIP
                  <Check className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
