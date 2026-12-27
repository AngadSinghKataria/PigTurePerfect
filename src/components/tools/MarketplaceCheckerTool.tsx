import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Eye,
  Flame,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Upload,
  Wand2,
  XCircle,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, formatBytes } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import {
  MARKETPLACE_RULESETS,
  getRulesetById,
  auditMarketplaceImage,
  autoFixMarketplaceBitmap,
  rgbToHex,
  type MarketplaceAuditResult,
  type MarketplaceId,
} from '@/lib/engines/marketplaceCheck';

interface ProductItem {
  id: string;
  name: string;
  origCanvas: HTMLCanvasElement;
  fixedCanvas: HTMLCanvasElement | null;
  origSizeBytes?: number;
  fixedSizeBytes?: number;
}

/**
 * Generates an intentional "almost-good" product photo sample:
 * Off-white grayish backdrop (#EAE6DE with vignette corners), non-square 760x600 px (<1000px zoom),
 * and a colorful Piggy insulated mug positioned off-center at ~58% fill — so users immediately see
 * failing checks, the Off-White Defect Heatmap, and 1-Click Fix All turning every check green!
 */
function createSampleProductCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 760;
  c.height = 600;
  const ctx = c.getContext('2d')!;

  // Noticeably off-white warm gray tabletop/studio background (#EAE6DE -> #DCD6CC corners)
  const bg = ctx.createRadialGradient(350, 290, 90, 380, 300, 490);
  bg.addColorStop(0, '#F1EEE8');
  bg.addColorStop(0.65, '#E7E3DB');
  bg.addColorStop(1, '#D8D2C8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Soft contact shadow under product
  ctx.fillStyle = 'rgba(130, 120, 108, 0.25)';
  ctx.beginPath();
  ctx.ellipse(340, 472, 118, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  // Insulated coral-pink tumbler bottle + gold lid + piggy emblem (~330px tall = ~55% fill, off-center left)
  const bx = 250;
  const by = 148;
  const bw = 180;
  const bh = 316;

  // Brushed gold cap
  const lidGrad = ctx.createLinearGradient(bx + 24, by, bx + bw - 24, by);
  lidGrad.addColorStop(0, '#C58A1E');
  lidGrad.addColorStop(0.35, '#FFE07A');
  lidGrad.addColorStop(0.7, '#E0A82E');
  lidGrad.addColorStop(1, '#9E6B12');
  ctx.fillStyle = lidGrad;
  ctx.beginPath();
  ctx.roundRect(bx + 28, by, bw - 56, 46, [18, 18, 6, 6]);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Steel neck ring
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(bx + 22, by + 44, bw - 44, 14);
  ctx.strokeRect(bx + 22, by + 44, bw - 44, 14);

  // Main coral-red insulated bottle body with specular highlight
  const bodyGrad = ctx.createLinearGradient(bx, by + 58, bx + bw, by + 58);
  bodyGrad.addColorStop(0, '#D93855');
  bodyGrad.addColorStop(0.28, '#FF758F');
  bodyGrad.addColorStop(0.55, '#FF5470');
  bodyGrad.addColorStop(1, '#B82542');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.roundRect(bx + 8, by + 58, bw - 16, bh - 58, [26, 26, 30, 30]);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Glossy vertical reflection
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.roundRect(bx + 32, by + 76, 22, bh - 102, 11);
  ctx.fill();

  // Label badge on bottle
  ctx.fillStyle = '#FFF9F2';
  ctx.beginPath();
  ctx.roundRect(bx + 30, by + 135, bw - 60, 118, 18);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Cute minimal pig icon on label
  ctx.fillStyle = '#FFB8D9';
  ctx.beginPath();
  ctx.arc(bx + bw / 2, by + 182, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.ellipse(bx + bw / 2, by + 188, 12, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.arc(bx + bw / 2 - 9, by + 176, 3, 0, Math.PI * 2);
  ctx.arc(bx + bw / 2 + 9, by + 176, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OINK FLASK', bx + bw / 2, by + 234);

  return c;
}

type ViewMode = 'guides' | 'heatmap' | 'compare';
type ExportFormat = 'image/jpeg' | 'image/webp' | 'image/png';

export const MarketplaceCheckerTool: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addMoreRef = useRef<HTMLInputElement>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const compareOrigRef = useRef<HTMLCanvasElement>(null);
  const compareFixedRef = useRef<HTMLCanvasElement>(null);

  const [items, setItems] = useState<ProductItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [rulesetId, setRulesetId] = useState<MarketplaceId>('amazon-main');
  const [viewMode, setViewMode] = useState<ViewMode>('guides');

  // Auto-Fixer controls
  const [snapWhite, setSnapWhite] = useState(true);
  const [reframe, setReframe] = useState(true);
  const [whiteTolerance, setWhiteTolerance] = useState(60);
  const [targetFillPct, setTargetFillPct] = useState(88);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('image/jpeg');
  const [busyMessage, setBusyMessage] = useState<string | null>(null);

  const ruleset = useMemo(() => getRulesetById(rulesetId), [rulesetId]);

  const activeItem = useMemo(
    () => items.find((i) => i.id === activeId) ?? items[0] ?? null,
    [items, activeId]
  );

  // Keep targetFillPct & exportFormat synced to ruleset defaults when user switches marketplace
  const selectMarketplace = (id: MarketplaceId) => {
    setRulesetId(id);
    const rs = getRulesetById(id);
    setTargetFillPct(rs.targetFillPct);
    setExportFormat(rs.recommendedFormat);
  };

  const addCanvasItem = useCallback((canvas: HTMLCanvasElement, name: string, sizeBytes?: number) => {
    const id = `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const next: ProductItem = {
      id,
      name,
      origCanvas: canvas,
      fixedCanvas: null,
      origSizeBytes: sizeBytes,
    };
    setItems((prev) => [...prev, next]);
    setActiveId(id);
  }, []);

  usePendingImage((c, name, blob) => {
    addCanvasItem(c, name, blob?.size);
  });

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);
    const loaded: ProductItem[] = [];
    for (const f of files) {
      const url = URL.createObjectURL(f);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error(`Could not open ${f.name}`));
          el.src = url;
        });
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);
        loaded.push({
          id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          origCanvas: c,
          fixedCanvas: null,
          origSizeBytes: f.size,
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (loaded.length > 0) {
      setItems((prev) => [...prev, ...loaded]);
      setActiveId(loaded[0].id);
    }
  };

  const loadSampleProduct = () => {
    const sample = createSampleProductCanvas();
    const id = `sample-${Date.now()}`;
    setItems([
      {
        id,
        name: 'oink-flask-product.jpg',
        origCanvas: sample,
        fixedCanvas: null,
        origSizeBytes: 185 * 1024,
      },
    ]);
    setActiveId(id);
    selectMarketplace('amazon-main');
    setViewMode('guides');
  };

  // Run deterministic audit on currently active (fixed if available, otherwise original) image
  const origAudit: MarketplaceAuditResult | null = useMemo(() => {
    if (!activeItem) return null;
    const bmp = canvasToBitmap(activeItem.origCanvas);
    return auditMarketplaceImage(bmp, ruleset, { fileSizeBytes: activeItem.origSizeBytes });
  }, [activeItem, ruleset]);

  const activeAudit: MarketplaceAuditResult | null = useMemo(() => {
    if (!activeItem) return null;
    if (!activeItem.fixedCanvas) return origAudit;
    const bmp = canvasToBitmap(activeItem.fixedCanvas);
    return auditMarketplaceImage(bmp, ruleset, { fileSizeBytes: activeItem.fixedSizeBytes });
  }, [activeItem, ruleset, origAudit]);

  const currentCanvas = activeItem ? activeItem.fixedCanvas ?? activeItem.origCanvas : null;

  // Draw primary canvas (Photo + Bounding Box Guides OR Defect Heatmap)
  useEffect(() => {
    const view = mainCanvasRef.current;
    if (!view || !currentCanvas || !activeAudit || viewMode === 'compare') return;

    const maxW = 620;
    const maxH = 440;
    const scale = Math.min(maxW / currentCanvas.width, maxH / currentCanvas.height, 1);
    const dispW = Math.max(160, Math.round(currentCanvas.width * scale));
    const dispH = Math.max(160, Math.round(currentCanvas.height * scale));
    view.width = dispW;
    view.height = dispH;

    const ctx = view.getContext('2d')!;
    ctx.clearRect(0, 0, dispW, dispH);

    if (viewMode === 'heatmap') {
      const heatCanvas = bitmapToCanvas(activeAudit.defectHeatmap);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(heatCanvas, 0, 0, dispW, dispH);
    } else {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(currentCanvas, 0, 0, dispW, dispH);

      // Draw target fill safe zone guide (e.g. 85% dashed green box)
      const safeFrac = ruleset.minFillPct / 100;
      const safeW = dispW * safeFrac;
      const safeH = dispH * safeFrac;
      const safeX = (dispW - safeW) / 2;
      const safeY = (dispH - safeH) / 2;

      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(21, 128, 61, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(safeX, safeY, safeW, safeH);

      // Draw detected subject bounding box
      if (activeAudit.subjectBox) {
        const sx = (activeAudit.subjectBox.x / currentCanvas.width) * dispW;
        const sy = (activeAudit.subjectBox.y / currentCanvas.height) * dispH;
        const sw = (activeAudit.subjectBox.width / currentCanvas.width) * dispW;
        const sh = (activeAudit.subjectBox.height / currentCanvas.height) * dispH;

        const fillOk = activeAudit.fillPct >= ruleset.minFillPct;
        ctx.setLineDash([]);
        ctx.strokeStyle = fillOk ? '#15803D' : '#FF5470';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(sx, sy, sw, sh);

        // Fill % badge on bounding box
        const label = `Product Fill: ${activeAudit.fillPct}%`;
        ctx.font = '800 11px system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 14;
        const lx = Math.max(6, Math.min(dispW - tw - 6, sx));
        const ly = Math.max(6, sy > 24 ? sy - 22 : sy + 6);
        ctx.fillStyle = fillOk ? '#15803D' : '#FF5470';
        ctx.beginPath();
        ctx.roundRect(lx, ly, tw, 19, 6);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, lx + 7, ly + 10);
      }

      // Highlight any clipped borders in red
      if (activeAudit.clippedEdges.length > 0) {
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 6;
        if (activeAudit.clippedEdges.includes('top')) {
          ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(dispW, 3); ctx.stroke();
        }
        if (activeAudit.clippedEdges.includes('bottom')) {
          ctx.beginPath(); ctx.moveTo(0, dispH - 3); ctx.lineTo(dispW, dispH - 3); ctx.stroke();
        }
        if (activeAudit.clippedEdges.includes('left')) {
          ctx.beginPath(); ctx.moveTo(3, 0); ctx.lineTo(3, dispH); ctx.stroke();
        }
        if (activeAudit.clippedEdges.includes('right')) {
          ctx.beginPath(); ctx.moveTo(dispW - 3, 0); ctx.lineTo(dispW - 3, dispH); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }, [currentCanvas, activeAudit, viewMode, ruleset.minFillPct]);

  // Draw Side-by-Side comparison canvases when in compare mode
  useEffect(() => {
    if (viewMode !== 'compare' || !activeItem) return;
    const drawFit = (src: HTMLCanvasElement, dst: HTMLCanvasElement | null) => {
      if (!dst) return;
      const scale = Math.min(300 / src.width, 300 / src.height, 1);
      dst.width = Math.max(120, Math.round(src.width * scale));
      dst.height = Math.max(120, Math.round(src.height * scale));
      const ctx = dst.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, dst.width, dst.height);
    };
    drawFit(activeItem.origCanvas, compareOrigRef.current);
    drawFit(activeItem.fixedCanvas ?? activeItem.origCanvas, compareFixedRef.current);
  }, [viewMode, activeItem]);

  // 1-Click Auto-Fix handler for active image
  const handleFixActive = async () => {
    if (!activeItem) return;
    setBusyMessage(`Fixing ${activeItem.name} for ${ruleset.shortLabel}...`);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const srcBmp = canvasToBitmap(activeItem.origCanvas);
      const fixed = autoFixMarketplaceBitmap(srcBmp, ruleset, {
        snapWhite,
        reframe,
        whiteTolerance,
        targetFillPct,
      });
      const fixedCanvas = bitmapToCanvas(fixed.bitmap);
      const blob = await canvasToBlob(fixedCanvas, exportFormat, 0.92);
      setItems((prev) =>
        prev.map((it) =>
          it.id === activeItem.id
            ? { ...it, fixedCanvas, fixedSizeBytes: blob.size }
            : it
        )
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleResetActive = () => {
    if (!activeItem) return;
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem.id ? { ...it, fixedCanvas: null, fixedSizeBytes: undefined } : it
      )
    );
    if (viewMode === 'compare') setViewMode('guides');
  };

  const extForFormat = (fmt: ExportFormat) =>
    fmt === 'image/jpeg' ? 'jpg' : fmt === 'image/webp' ? 'webp' : 'png';

  const handleDownloadActive = async () => {
    if (!activeItem || !currentCanvas) return;
    const blob = await canvasToBlob(currentCanvas, exportFormat, 0.92);
    const base = activeItem.name.replace(/\.[^.]+$/, '') || 'product';
    downloadBlob(blob, `${base}-${ruleset.id}.${extForFormat(exportFormat)}`);
  };

  const handleBatchFixZip = async () => {
    if (items.length === 0) return;
    setBusyMessage(`Auto-fixing & zipping ${items.length} photos...`);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const zip = new JSZip();
      const updated: ProductItem[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const srcBmp = canvasToBitmap(it.origCanvas);
        const fixed = autoFixMarketplaceBitmap(srcBmp, ruleset, {
          snapWhite,
          reframe,
          whiteTolerance,
          targetFillPct,
        });
        const fixedCanvas = bitmapToCanvas(fixed.bitmap);
        const blob = await canvasToBlob(fixedCanvas, exportFormat, 0.92);
        const base = it.name.replace(/\.[^.]+$/, '') || `product-${i + 1}`;
        zip.file(`${base}-${ruleset.id}.${extForFormat(exportFormat)}`, blob);
        updated.push({ ...it, fixedCanvas, fixedSizeBytes: blob.size });
        await new Promise((r) => setTimeout(r, 0));
      }
      setItems(updated);
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `pigture-${ruleset.id}-ready-photos.zip`);
    } finally {
      setBusyMessage(null);
    }
  };

  // Landing Dropzone
  if (!activeItem || !activeAudit) {
    return (
      <div className="comic-card flex flex-col items-center justify-center bg-[#FFF9F2] p-6 text-center md:p-10">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#57CC99] shadow-[3px_3px_0_#3B1F16]">
          <ShoppingBag className="h-7 w-7 text-[#3B1F16]" />
        </div>
        <h2 className="font-display text-xl font-extrabold text-[#3B1F16] sm:text-2xl">
          Drop your product photos to check &amp; auto-fix!
        </h2>
        <p className="mt-1.5 max-w-lg text-sm font-semibold text-[#6B4436]">
          Instantly spot off-white background shadows, tiny framing (&lt;85% fill), edge clipping, and zoom-blocking sizes for Amazon, Etsy, Shopify, eBay, Walmart &amp; Google Shopping.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="comic-btn comic-btn-primary text-sm"
          >
            <Upload className="h-4 w-4" />
            Pick Product Photo(s)
          </button>
          <button
            type="button"
            onClick={loadSampleProduct}
            className="comic-btn comic-btn-yellow text-sm"
          >
            <Sparkles className="h-4 w-4" />
            Try Sample Off-White Product Photo
          </button>
        </div>

        <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1 text-xs font-bold text-[#14532D]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          100% Private on Your Device • Unreleased Product Shots Never Leave Your Browser
        </div>
      </div>
    );
  }

  const worstBgHex = rgbToHex(activeAudit.worstBgRgb);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Marketplace Picker, Checklist & Auto-Fixer */}
      <div className="comic-card min-w-0 space-y-5 bg-white p-4 sm:p-5 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
            1. Pick Marketplace Rules
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={addMoreRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => addMoreRef.current?.click()}
              className="comic-btn comic-btn-sky px-2.5 py-1 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add More
            </button>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setActiveId(null);
              }}
              className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
            >
              Start Over
            </button>
          </div>
        </div>

        {/* 8 Marketplace Selector Buttons */}
        <div className="grid grid-cols-2 gap-1.5">
          {MARKETPLACE_RULESETS.map((rs) => (
            <button
              key={rs.id}
              type="button"
              onClick={() => selectMarketplace(rs.id)}
              className={`min-w-0 rounded-xl border-2 border-[#3B1F16] px-2.5 py-2 text-left text-xs font-extrabold transition-colors ${
                rulesetId === rs.id
                  ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]'
                  : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
              }`}
            >
              <div className="truncate text-[#3B1F16]">{rs.shortLabel}</div>
              <div className="truncate text-[10px] font-bold text-[#6B4436]">{rs.badge}</div>
            </button>
          ))}
        </div>

        <p className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 text-xs font-bold text-[#5C3629]">
          <strong className="text-[#3B1F16]">{ruleset.name}:</strong> {ruleset.notes}
        </p>

        {/* Compliance Score & 1-Click Auto-Fix Banner */}
        <div
          className={`rounded-2xl border-[2.5px] border-[#3B1F16] p-4 ${
            activeAudit.passedAll
              ? 'bg-[#DCFCE7]'
              : activeAudit.failCount > 0
                ? 'bg-[#FFE4E6]'
                : 'bg-[#FEF3C7]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#5C3629]">
                Compliance Score
              </p>
              <p className="font-display text-2xl font-extrabold text-[#3B1F16]">
                {activeAudit.score} / 100{' '}
                <span className="text-sm">
                  {activeAudit.passedAll
                    ? '• Ready to List!'
                    : `• ${activeAudit.failCount} Fix${activeAudit.failCount === 1 ? '' : 'es'} Needed`}
                </span>
              </p>
            </div>
            {activeItem.fixedCanvas && (
              <button
                type="button"
                onClick={handleResetActive}
                className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Original
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={Boolean(busyMessage)}
            onClick={handleFixActive}
            className="comic-btn comic-btn-primary mt-3 w-full py-2.5 text-sm"
          >
            <Wand2 className="h-4 w-4 shrink-0" />
            {busyMessage ?? `1-Click Fix All for ${ruleset.shortLabel}`}
          </button>
        </div>

        {/* Auto-Fix Tuning Controls */}
        <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6]/50 p-3">
          <p className="font-display text-xs font-extrabold uppercase tracking-wide text-[#FF5470]">
            Auto-Fixer Settings
          </p>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-extrabold">
            <input
              type="checkbox"
              checked={snapWhite}
              onChange={(e) => setSnapWhite(e.target.checked)}
              className="h-4 w-4 accent-[#FF5470]"
            />
            Snap Near-White Backdrop to Pure #FFFFFF
          </label>

          {snapWhite && (
            <div>
              <div className="mb-0.5 flex justify-between text-[11px] font-bold">
                <span>Backdrop White Cleanup Strength</span>
                <span>{whiteTolerance}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={95}
                value={whiteTolerance}
                onChange={(e) => setWhiteTolerance(Number(e.target.value))}
                className="pig-slider"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-xs font-extrabold">
            <input
              type="checkbox"
              checked={reframe}
              onChange={(e) => setReframe(e.target.checked)}
              className="h-4 w-4 accent-[#FF5470]"
            />
            Auto-Center &amp; Reframe to {ruleset.idealWidthPx}×{ruleset.idealHeightPx} px (Lanczos-3)
          </label>

          {reframe && (
            <div>
              <div className="mb-0.5 flex justify-between text-[11px] font-bold">
                <span>Target Product Fill %</span>
                <span>{targetFillPct}%</span>
              </div>
              <input
                type="range"
                min={70}
                max={92}
                value={targetFillPct}
                onChange={(e) => setTargetFillPct(Number(e.target.value))}
                className="pig-slider"
              />
            </div>
          )}
        </div>

        {/* Deterministic Checklist */}
        <div className="space-y-2">
          <p className="font-display text-xs font-extrabold uppercase tracking-wide text-[#FF5470]">
            Detailed Pixel Audit ({activeAudit.checks.length} Checks)
          </p>
          {activeAudit.checks.map((chk) => (
            <div
              key={chk.id}
              className={`rounded-xl border-2 border-[#3B1F16] p-2.5 text-xs ${
                chk.status === 'pass'
                  ? 'bg-[#F0FDF4]'
                  : chk.status === 'warn'
                    ? 'bg-[#FFFBEB]'
                    : 'bg-[#FFF1F2]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 font-display font-extrabold text-[#3B1F16]">
                  {chk.status === 'pass' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                  ) : chk.status === 'warn' ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#E11D48]" />
                  )}
                  {chk.label}
                </span>
                <span className="rounded-full border border-[#3B1F16]/30 bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#3B1F16]">
                  {chk.actual}
                </span>
              </div>
              <p className="mt-1 text-[11px] font-semibold text-[#5C3629]">{chk.detail}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Right Column: Interactive Visual Inspector, Defect Heatmap & Batch Export */}
      <div className="min-w-0 space-y-6 lg:col-span-7">
        <div className="comic-card min-w-0 bg-white p-4 sm:p-5">
          {/* Inspector View Mode Tabs */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode('guides')}
                className={`comic-btn px-3 py-1.5 text-xs ${
                  viewMode === 'guides' ? 'comic-btn-yellow' : 'comic-btn-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Photo + Fill Guides
              </button>
              <button
                type="button"
                onClick={() => setViewMode('heatmap')}
                className={`comic-btn px-3 py-1.5 text-xs ${
                  viewMode === 'heatmap' ? 'comic-btn-pink' : 'comic-btn-white'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                Off-White Defect Heatmap
              </button>
              {activeItem.fixedCanvas && (
                <button
                  type="button"
                  onClick={() => setViewMode('compare')}
                  className={`comic-btn px-3 py-1.5 text-xs ${
                    viewMode === 'compare' ? 'comic-btn-green' : 'comic-btn-white'
                  }`}
                >
                  Before / After
                </button>
              )}
            </div>

            <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] px-2.5 py-0.5 text-xs font-extrabold">
              {currentCanvas?.width} × {currentCanvas?.height} px
            </span>
          </div>

          {/* Main Canvas / Compare Stage */}
          {viewMode === 'compare' && activeItem.fixedCanvas ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col items-center rounded-2xl border-2 border-[#3B1F16] bg-[#FFF1F2] p-3">
                <span className="mb-2 rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#E11D48]">
                  Before ({origAudit?.score ?? 0}/100)
                </span>
                <canvas ref={compareOrigRef} className="max-w-full rounded-lg border border-[#3B1F16]/30" />
              </div>
              <div className="flex min-w-0 flex-col items-center rounded-2xl border-2 border-[#3B1F16] bg-[#F0FDF4] p-3">
                <span className="mb-2 rounded-full border-2 border-[#3B1F16] bg-[#57CC99] px-2.5 py-0.5 text-xs font-extrabold text-[#3B1F16]">
                  After Auto-Fix ({activeAudit.score}/100)
                </span>
                <canvas ref={compareFixedRef} className="max-w-full rounded-lg border border-[#3B1F16]/30" />
              </div>
            </div>
          ) : (
            <div className="checkerboard-bg flex min-h-[300px] w-full items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
              <canvas
                ref={mainCanvasRef}
                className="max-w-full rounded-lg border-2 border-[#3B1F16] shadow-[4px_4px_0_#3B1F16]"
              />
            </div>
          )}

          {/* Legend for Heatmap */}
          {viewMode === 'heatmap' && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-3 py-2 text-[11px] font-extrabold">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded border border-[#3B1F16] bg-[#F0FDF4]" />
                Pure #FFFFFF (Pass)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded border border-[#3B1F16] bg-[#FF5470]" />
                Off-White Tint / Gray Shadow Defect
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded border border-[#3B1F16] bg-[#94A3B8]" />
                Product Subject
              </span>
            </div>
          )}

          {/* Quick Live Metric Tiles */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#6B4436]">Pure White BG</p>
              <p className="font-display text-lg font-extrabold text-[#3B1F16]">
                {activeAudit.pureWhitePct}%
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#6B4436]">Product Fill</p>
              <p className="font-display text-lg font-extrabold text-[#3B1F16]">
                {activeAudit.fillPct}%
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#6B4436]">Worst BG Pixel</p>
              <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
                <span
                  className="inline-block h-4 w-4 shrink-0 rounded border border-[#3B1F16]"
                  style={{ backgroundColor: worstBgHex }}
                />
                {worstBgHex}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#6B4436]">Edge Clipping</p>
              <p className="truncate font-display text-sm font-extrabold text-[#3B1F16]">
                {activeAudit.clippedEdges.length === 0
                  ? 'None'
                  : activeAudit.clippedEdges.join(', ')}
              </p>
            </div>
          </div>

          {/* Export Format & Download Actions */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t-2 border-[#3B1F16]/15 pt-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['image/jpeg', 'JPG'],
                  ['image/webp', 'WebP'],
                  ['image/png', 'PNG'],
                ] as const
              ).map(([fmt, lbl]) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setExportFormat(fmt)}
                  className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold ${
                    exportFormat === fmt ? 'bg-[#38BDF8]' : 'bg-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadActive}
                className="comic-btn comic-btn-green text-sm"
              >
                <Download className="h-4 w-4 shrink-0" />
                Save Ready {extForFormat(exportFormat).toUpperCase()}
                {activeItem.fixedSizeBytes ? ` (${formatBytes(activeItem.fixedSizeBytes)})` : ''}
              </button>
              {items.length > 1 && (
                <button
                  type="button"
                  disabled={Boolean(busyMessage)}
                  onClick={handleBatchFixZip}
                  className="comic-btn comic-btn-yellow text-sm"
                >
                  <Archive className="h-4 w-4 shrink-0" />
                  Fix &amp; ZIP All ({items.length})
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Batch Product Queue Card (visible whenever 2+ images are loaded) */}
        {items.length > 1 && (
          <div className="comic-card-pink min-w-0 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-extrabold text-[#3B1F16]">
                Batch Product Queue ({items.length} Photos)
              </h3>
              <span className="text-[11px] font-bold text-[#5C3629]">
                Tap any product to inspect or click Fix &amp; ZIP All above
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setActiveId(it.id)}
                  className={`flex max-w-full items-center gap-2 rounded-xl border-2 border-[#3B1F16] px-2.5 py-1.5 text-xs font-extrabold ${
                    it.id === activeItem.id ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                >
                  <span className="max-w-[140px] truncate">{it.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      it.fixedCanvas ? 'bg-[#57CC99] text-[#3B1F16]' : 'bg-[#FFE4E6] text-[#9F1239]'
                    }`}
                  >
                    {it.fixedCanvas ? 'Fixed' : 'Original'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
