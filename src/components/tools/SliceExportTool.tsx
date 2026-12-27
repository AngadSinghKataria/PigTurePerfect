import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Archive, Download, Grid, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob } from '@/lib/download';
import {
  bitmapToCanvas,
  canvasToBitmap,
  encodeIco,
  encodePdfFromDataUrl,
  encodePsd,
  encodeTiff,
} from '@/lib/engines/formats';
import { resampleBitmap } from '@/lib/engines/resample';
import {
  allocateUniqueSliceFilenames,
  buildGridSlices,
  clampSliceRect,
  computeDragRect,
  createNewCustomSlice,
  findSliceAtPoint,
  normalizeScales,
  pointerToCanvasPoint,
  removeCustomSlice,
  sanitizeFilename,
  sliceFormatMeta,
  toggleSliceScale,
  updateDividerPosition,
  updateSliceRectField,
  type CustomSlice,
  type Point2D,
  type SliceFormat,
  type SliceRect,
} from '@/lib/engines/slicer';

interface SafeNumberInputProps {
  value: number;
  min: number;
  max: number;
  ariaLabel: string;
  onCommit: (raw: string) => void;
}

const SafeNumberInput: React.FC<SafeNumberInputProps> = ({
  value,
  min,
  max,
  ariaLabel,
  onCommit,
}) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      min={min}
      max={max}
      value={draft}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (next.trim() !== '' && Number.isFinite(Number(next.trim()))) {
          onCommit(next);
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (draft.trim() !== '' && Number.isFinite(Number(draft.trim()))) {
          onCommit(draft);
        }
        setDraft(String(value));
      }}
      className="comic-input min-w-0 w-full px-1.5 py-0.5 text-xs"
    />
  );
};

async function renderSliceBlob(
  source: HTMLCanvasElement,
  rect: SliceRect,
  format: SliceFormat,
  scale: number
): Promise<Blob> {
  const clamped = clampSliceRect(rect, source.width, source.height);
  const tile = document.createElement('canvas');
  tile.width = clamped.w;
  tile.height = clamped.h;
  const ctx = tile.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for slice export.');
  }
  if (format === 'jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, tile.width, tile.height);
  }
  ctx.drawImage(
    source,
    clamped.x,
    clamped.y,
    clamped.w,
    clamped.h,
    0,
    0,
    tile.width,
    tile.height
  );

  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const target =
    safeScale === 1
      ? tile
      : bitmapToCanvas(
          resampleBitmap(
            canvasToBitmap(tile),
            Math.max(1, Math.round(tile.width * safeScale)),
            Math.max(1, Math.round(tile.height * safeScale)),
            'lanczos3'
          )
        );

  const { mime } = sliceFormatMeta(format);
  const blob = await canvasToBlob(target, mime, 0.92);
  if (!blob || blob.size === 0) {
    throw new Error(`Encoded empty blob for ${format} slice.`);
  }
  return blob;
}

export const SliceExportTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('asset.png');
  const [mode, setMode] = useState<'grid' | 'custom'>('grid');
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [rowDividers, setRowDividers] = useState<number[]>([1 / 3, 2 / 3]);
  const [colDividers, setColDividers] = useState<number[]>([1 / 3, 2 / 3]);
  const [gridFormat, setGridFormat] = useState<SliceFormat>('png');
  const [gridScales, setGridScales] = useState<number[]>([1]);

  const [customSlices, setCustomSlices] = useState<CustomSlice[]>([]);
  const [selectedSliceId, setSelectedSliceId] = useState<string | null>(null);
  const [draftRect, setDraftRect] = useState<SliceRect | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const viewRef = useRef<HTMLCanvasElement>(null);
  const dragGuideRef = useRef<{ axis: 'row' | 'col'; index: number } | null>(null);
  const drawStartRef = useRef<Point2D | null>(null);
  const nextSliceIdRef = useRef(1);

  const activeSliceId =
    selectedSliceId && customSlices.some((s) => s.id === selectedSliceId)
      ? selectedSliceId
      : customSlices[0]?.id ?? null;

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    dragGuideRef.current = null;
    drawStartRef.current = null;
    setDraftRect(null);
    setStatusMessage(null);
    setSrcCanvas(c);
    setFileName(name);
    const initialId = `slice-${++nextSliceIdRef.current}`;
    const initialSlice = createNewCustomSlice(
      [],
      c.width,
      c.height,
      initialId,
      {
        x: Math.round(c.width * 0.1),
        y: Math.round(c.height * 0.1),
        w: Math.round(c.width * 0.5),
        h: Math.round(c.height * 0.4),
      },
      'hero_banner'
    );
    setCustomSlices([initialSlice]);
    setSelectedSliceId(initialId);
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const resetSource = () => {
    dragGuideRef.current = null;
    drawStartRef.current = null;
    setDraftRect(null);
    setStatusMessage(null);
    setCustomSlices([]);
    setSelectedSliceId(null);
    setSrcCanvas(null);
  };

  const switchMode = (nextMode: 'grid' | 'custom') => {
    dragGuideRef.current = null;
    drawStartRef.current = null;
    setDraftRect(null);
    setStatusMessage(null);
    setMode(nextMode);
  };

  const setGridDims = (r: number, c: number) => {
    const nr = Math.max(1, Math.min(8, Math.round(r)));
    const nc = Math.max(1, Math.min(8, Math.round(c)));
    setRows(nr);
    setCols(nc);
    setRowDividers(Array.from({ length: nr - 1 }, (_, i) => (i + 1) / nr));
    setColDividers(Array.from({ length: nc - 1 }, (_, i) => (i + 1) / nc));
  };

  const addCustomSlice = () => {
    if (!srcCanvas) return;
    const newId = `slice-${++nextSliceIdRef.current}`;
    setCustomSlices((prev) => [
      ...prev,
      createNewCustomSlice(prev, srcCanvas.width, srcCanvas.height, newId),
    ]);
    setSelectedSliceId(newId);
    setStatusMessage(null);
  };

  const deleteCustomSlice = (id: string) => {
    const { selectedId: nextSelected } = removeCustomSlice(customSlices, id, activeSliceId);
    setCustomSlices((prev) => prev.filter((x) => x.id !== id));
    setSelectedSliceId(nextSelected);
  };

  const updateCustomSliceRect = (id: string, field: 'x' | 'y' | 'w' | 'h', rawValue: string) => {
    if (!srcCanvas) return;
    const maxW = srcCanvas.width;
    const maxH = srcCanvas.height;
    setCustomSlices((prev) =>
      prev.map((s) => (s.id === id ? updateSliceRectField(s, field, rawValue, maxW, maxH) : s))
    );
  };

  useEffect(() => {
    const view = viewRef.current;
    if (!srcCanvas || !view) return;
    view.width = srcCanvas.width;
    view.height = srcCanvas.height;
    const ctx = view.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(srcCanvas, 0, 0);

    if (mode === 'grid') {
      ctx.strokeStyle = '#FF5470';
      ctx.lineWidth = Math.max(3, Math.round(srcCanvas.width / 240));
      ctx.setLineDash([10, 6]);
      colDividers.forEach((d) => {
        const x = d * view.width;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, view.height);
        ctx.stroke();
      });
      rowDividers.forEach((d) => {
        const y = d * view.height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(view.width, y);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      const tiles = buildGridSlices(view.width, view.height, colDividers, rowDividers);
      for (const tile of tiles) {
        const tx = Math.min(view.width - 36, tile.x + 12);
        const ty = Math.min(view.height - 8, tile.y + 28);
        ctx.fillStyle = '#FFD23F';
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 2.5;
        ctx.fillRect(tx - 6, ty - 20, 36, 26);
        ctx.strokeRect(tx - 6, ty - 20, 36, 26);
        ctx.fillStyle = '#3B1F16';
        ctx.font = 'bold 16px Fredoka, sans-serif';
        ctx.fillText(`#${tile.index}`, tx, ty - 2);
      }
    } else {
      customSlices.forEach((s) => {
        const rect = clampSliceRect(s, view.width, view.height);
        const isSelected = s.id === activeSliceId;
        ctx.strokeStyle = isSelected ? '#FF5470' : '#38BDF8';
        ctx.lineWidth = isSelected ? 4 : 3;
        ctx.fillStyle = isSelected ? 'rgba(255, 84, 112, 0.20)' : 'rgba(56, 189, 248, 0.16)';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);

        const displayName = (s.name.trim() || s.id).slice(0, 28);
        ctx.font = 'bold 13px Fredoka, sans-serif';
        const labelW = Math.min(view.width, Math.max(88, Math.ceil(ctx.measureText(displayName).width) + 16));
        const labelX = Math.max(0, Math.min(view.width - labelW, rect.x));
        const labelY = rect.y >= 24 ? rect.y - 24 : rect.y;

        ctx.fillStyle = isSelected ? '#FF5470' : '#3B1F16';
        ctx.fillRect(labelX, labelY, labelW, 24);
        ctx.fillStyle = isSelected ? '#FFFFFF' : '#FFD23F';
        ctx.fillText(displayName, labelX + 8, labelY + 16);
      });

      if (draftRect) {
        const rect = clampSliceRect(draftRect, view.width, view.height);
        ctx.save();
        ctx.strokeStyle = '#3B1F16';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 5]);
        ctx.fillStyle = 'rgba(255, 210, 63, 0.24)';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
        ctx.setLineDash([]);
        const dimLabel = `${rect.w}×${rect.h}`;
        ctx.font = 'bold 12px Fredoka, sans-serif';
        const badgeW = Math.ceil(ctx.measureText(dimLabel).width) + 14;
        const bx = Math.max(0, Math.min(view.width - badgeW, rect.x));
        const by = rect.y >= 22 ? rect.y - 22 : rect.y;
        ctx.fillStyle = '#FFD23F';
        ctx.fillRect(bx, by, badgeW, 20);
        ctx.fillStyle = '#3B1F16';
        ctx.fillText(dimLabel, bx + 7, by + 14);
        ctx.restore();
      }
    }
  }, [srcCanvas, mode, colDividers, rowDividers, customSlices, activeSliceId, draftRect]);

  const exportSingleSlice = async (slice: CustomSlice) => {
    if (!srcCanvas || isExporting) return;
    setIsExporting(true);
    setStatusMessage(null);
    try {
      const scales = normalizeScales(slice.scales);
      const primaryScale = scales[0];
      const [{ filename }] = allocateUniqueSliceFilenames(
        slice.name,
        slice.format,
        [primaryScale],
        new Set<string>(),
        slice.id
      );
      const blob = await renderSliceBlob(srcCanvas, slice, slice.format, primaryScale);
      downloadBlob(blob, filename);
      setStatusMessage(`Exported ${filename}`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? `Export failed: ${err.message}` : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const exportSlicesZip = async () => {
    if (!srcCanvas || isExporting) return;
    if (mode === 'custom' && customSlices.length === 0) {
      setStatusMessage('Add at least one custom slice before exporting a ZIP.');
      return;
    }

    setIsExporting(true);
    setStatusMessage(null);
    try {
      const zip = new JSZip();
      const base = sanitizeFilename(fileName.replace(/\.[^.]+$/, ''), 'asset');
      const usedLowerNames = new Set<string>();
      let exportedFiles = 0;

      if (mode === 'grid') {
        const tiles = buildGridSlices(srcCanvas.width, srcCanvas.height, colDividers, rowDividers);
        const scales = normalizeScales(gridScales);
        for (const tile of tiles) {
          const rawName = `${base}_r${tile.row}_c${tile.col}_${tile.index}`;
          const entries = allocateUniqueSliceFilenames(
            rawName,
            gridFormat,
            scales,
            usedLowerNames,
            `tile_${tile.index}`
          );
          for (const entry of entries) {
            const blob = await renderSliceBlob(srcCanvas, tile, gridFormat, entry.scale);
            zip.file(entry.filename, blob);
            exportedFiles++;
          }
        }
      } else {
        for (let i = 0; i < customSlices.length; i++) {
          const s = customSlices[i];
          const entries = allocateUniqueSliceFilenames(
            s.name,
            s.format,
            s.scales,
            usedLowerNames,
            `slice_${i + 1}`
          );
          for (const entry of entries) {
            const blob = await renderSliceBlob(srcCanvas, s, s.format, entry.scale);
            zip.file(entry.filename, blob);
            exportedFiles++;
          }
        }
      }

      if (exportedFiles === 0) {
        setStatusMessage('No valid slices were available to export.');
        return;
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const zipName = `${base}-slices.zip`;
      downloadBlob(blob, zipName);
      setStatusMessage(`Exported ${exportedFiles} file${exportedFiles === 1 ? '' : 's'} to ${zipName}`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? `ZIP export failed: ${err.message}` : 'ZIP export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const exportProFormat = async (fmt: 'psd' | 'tiff' | 'pdf' | 'favicon-pack') => {
    if (!srcCanvas || isExporting) return;
    setIsExporting(true);
    setStatusMessage(null);
    try {
      const base = sanitizeFilename(fileName.replace(/\.[^.]+$/, ''), 'asset');
      const bmp = canvasToBitmap(srcCanvas);

      if (fmt === 'psd') {
        const bytes = encodePsd(bmp.width, bmp.height, bmp, [{ name: 'Artwork Layer', bitmap: bmp }]);
        downloadBlob(bytesToBlob(bytes, 'image/vnd.adobe.photoshop'), `${base}.psd`);
      } else if (fmt === 'tiff') {
        const bytes = encodeTiff(bmp);
        downloadBlob(bytesToBlob(bytes, 'image/tiff'), `${base}.tif`);
      } else if (fmt === 'pdf') {
        const bytes = encodePdfFromDataUrl(
          srcCanvas.toDataURL('image/png'),
          srcCanvas.width,
          srcCanvas.height,
          'PNG'
        );
        downloadBlob(bytesToBlob(bytes, 'application/pdf'), `${base}-print.pdf`);
      } else {
        const zip = new JSZip();
        const sizes = [16, 32, 48, 64, 128, 180, 192, 512];
        for (const sz of sizes) {
          const res = bitmapToCanvas(resampleBitmap(bmp, sz, sz, 'lanczos3'));
          const blob = await canvasToBlob(res, 'image/png');
          const fname = sz === 180 ? 'apple-touch-icon.png' : `icon-${sz}x${sz}.png`;
          zip.file(fname, blob);
        }
        zip.file('favicon.ico', encodeIco(bmp, [16, 32, 48]));
        zip.file(
          'favicon-head.html',
          `<link rel="icon" href="/favicon.ico" sizes="any">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="icon" type="image/png" sizes="32x32" href="/icon-32x32.png">\n<link rel="icon" type="image/png" sizes="192x192" href="/icon-192x192.png">\n`
        );
        const blob = await zip.generateAsync({ type: 'blob' });
        downloadBlob(blob, `${base}-favicon-app-icons.zip`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? `Export failed: ${err.message}` : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  if (!srcCanvas) {
    return (
      <ImageDropzone
        onImageLoaded={loadSource}
        samplePreset="barn-portrait"
        sampleLabel="Try Sample Photo"
      />
    );
  }

  const canExportZip = !isExporting && (mode === 'grid' || customSlices.length > 0);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div data-slicer-controls className="comic-card min-w-0 space-y-4 bg-white p-4 sm:p-5 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold">Grid Splitter &amp; Icons</h2>
          <button
            type="button"
            onClick={resetSource}
            className="comic-btn comic-btn-white shrink-0 px-2.5 py-1 text-xs"
          >
            New Pic
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => switchMode('grid')}
            className={`comic-btn min-w-0 px-2.5 py-2 text-xs sm:px-3 ${mode === 'grid' ? 'comic-btn-pink' : 'comic-btn-white'}`}
          >
            <Grid className="h-3.5 w-3.5 shrink-0" /> <span>Photo Grid</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('custom')}
            className={`comic-btn min-w-0 px-2.5 py-2 text-xs sm:px-3 ${mode === 'custom' ? 'comic-btn-yellow' : 'comic-btn-white'}`}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" /> <span>Custom Boxes</span>
          </button>
        </div>

        {mode === 'grid' ? (
          <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3.5">
            <div className="flex flex-wrap gap-1.5">
              {[
                ['3×3 Instagram', 3, 3],
                ['2×2 Quad', 2, 2],
                ['1×3 Carousel', 1, 3],
                ['4×4 Sprite Grid', 4, 4],
              ].map(([lbl, r, c]) => (
                <button
                  key={lbl as string}
                  type="button"
                  onClick={() => setGridDims(r as number, c as number)}
                  className="rounded-xl border-2 border-[#3B1F16] bg-white px-2.5 py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
                >
                  {lbl as string}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setGridDims(rows, cols)}
                className="inline-flex items-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-white px-2.5 py-1 text-[11px] font-extrabold hover:bg-[#FFE3EF]"
                title="Reset dragged guide dividers to even spacing"
              >
                <RotateCcw className="h-3 w-3" /> Reset Guides
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="text-xs font-extrabold">Rows: {rows}</label>
                <input
                  type="range"
                  min={1}
                  max={6}
                  value={rows}
                  onChange={(e) => setGridDims(Number(e.target.value), cols)}
                  className="pig-slider"
                />
              </div>
              <div className="min-w-0">
                <label className="text-xs font-extrabold">Cols: {cols}</label>
                <input
                  type="range"
                  min={1}
                  max={6}
                  value={cols}
                  onChange={(e) => setGridDims(rows, Number(e.target.value))}
                  className="pig-slider"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <select
                value={gridFormat}
                onChange={(e) => setGridFormat(e.target.value as SliceFormat)}
                aria-label="Grid export format"
                className="comic-input text-xs"
              >
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
                <option value="webp">WebP</option>
              </select>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 2, 3].map((sc) => {
                  const active = gridScales.includes(sc);
                  return (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setGridScales((prev) => toggleSliceScale(prev, sc))}
                      className={`rounded-lg border-2 border-[#3B1F16] px-2 py-0.5 text-xs font-extrabold ${
                        active ? 'bg-[#57CC99]' : 'bg-white'
                      }`}
                    >
                      @{sc}x
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div data-custom-boxes-panel className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 text-xs font-bold text-[#5C3629]">
                Drag on canvas or add slices ({customSlices.length}):
              </p>
              <button
                type="button"
                onClick={addCustomSlice}
                className="comic-btn comic-btn-green shrink-0 px-2.5 py-1 text-xs"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" /> Add Slice
              </button>
            </div>

            {customSlices.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-[#3B1F16]/40 bg-[#FFF9F2] p-4 text-center text-xs font-bold text-[#5C3629]">
                No custom slices yet. Click <span className="font-extrabold">+ Add Slice</span> or drag on the canvas to draw one.
              </div>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-x-hidden overflow-y-auto pr-1">
                {customSlices.map((s) => {
                  const isSelected = s.id === activeSliceId;
                  const scales = normalizeScales(s.scales);
                  return (
                    <div
                      key={s.id}
                      data-slice-id={s.id}
                      onClick={() => setSelectedSliceId(s.id)}
                      className={`min-w-0 space-y-2 rounded-xl border-2 p-2.5 text-xs transition-colors ${
                        isSelected
                          ? 'border-[#FF5470] bg-[#FFF0F6]'
                          : 'border-[#3B1F16] bg-[#FFF9F2]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          size={1}
                          value={s.name}
                          placeholder="slice_name"
                          aria-label="Slice name"
                          onChange={(e) => {
                            const nextName = e.target.value;
                            setCustomSlices((prev) =>
                              prev.map((x) => (x.id === s.id ? { ...x, name: nextName } : x))
                            );
                          }}
                          className="comic-input min-w-0 basis-[110px] flex-1 px-2 py-1 text-xs"
                        />
                        <div className="flex shrink-0 items-center gap-1.5">
                          <select
                            value={s.format}
                            aria-label="Slice format"
                            onChange={(e) => {
                              const nextFormat = e.target.value as SliceFormat;
                              setCustomSlices((prev) =>
                                prev.map((x) => (x.id === s.id ? { ...x, format: nextFormat } : x))
                              );
                            }}
                            className="comic-input px-1.5 py-1 text-xs"
                          >
                            <option value="png">PNG</option>
                            <option value="jpeg">JPG</option>
                            <option value="webp">WebP</option>
                          </select>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void exportSingleSlice(s);
                            }}
                            disabled={isExporting}
                            aria-label={`Export slice ${s.name || s.id}`}
                            title="Download this slice"
                            className="shrink-0 rounded-lg border-2 border-[#3B1F16] bg-white p-1.5 hover:bg-[#57CC99] disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5 text-[#3B1F16]" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteCustomSlice(s.id);
                            }}
                            aria-label={`Delete slice ${s.name || s.id}`}
                            title="Delete slice"
                            className="shrink-0 rounded-lg border-2 border-[#3B1F16] bg-white p-1.5 hover:bg-[#FFE3EF]"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[#FF5470]" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 min-[380px]:grid-cols-4">
                        <label className="min-w-0 space-y-0.5">
                          <span className="block text-[10px] font-extrabold text-[#5C3629]">X</span>
                          <SafeNumberInput
                            value={s.x}
                            min={0}
                            max={Math.max(0, srcCanvas.width - 1)}
                            ariaLabel="Slice X"
                            onCommit={(raw) => updateCustomSliceRect(s.id, 'x', raw)}
                          />
                        </label>
                        <label className="min-w-0 space-y-0.5">
                          <span className="block text-[10px] font-extrabold text-[#5C3629]">Y</span>
                          <SafeNumberInput
                            value={s.y}
                            min={0}
                            max={Math.max(0, srcCanvas.height - 1)}
                            ariaLabel="Slice Y"
                            onCommit={(raw) => updateCustomSliceRect(s.id, 'y', raw)}
                          />
                        </label>
                        <label className="min-w-0 space-y-0.5">
                          <span className="block text-[10px] font-extrabold text-[#5C3629]">W</span>
                          <SafeNumberInput
                            value={s.w}
                            min={1}
                            max={Math.max(1, srcCanvas.width - s.x)}
                            ariaLabel="Slice width"
                            onCommit={(raw) => updateCustomSliceRect(s.id, 'w', raw)}
                          />
                        </label>
                        <label className="min-w-0 space-y-0.5">
                          <span className="block text-[10px] font-extrabold text-[#5C3629]">H</span>
                          <SafeNumberInput
                            value={s.h}
                            min={1}
                            max={Math.max(1, srcCanvas.height - s.y)}
                            ariaLabel="Slice height"
                            onCommit={(raw) => updateCustomSliceRect(s.id, 'h', raw)}
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#5C3629]">
                          {s.w}×{s.h}px
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {[1, 2, 3].map((sc) => {
                            const active = scales.includes(sc);
                            return (
                              <button
                                key={sc}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCustomSlices((prev) =>
                                    prev.map((x) =>
                                      x.id === s.id
                                        ? { ...x, scales: toggleSliceScale(x.scales, sc) }
                                        : x
                                    )
                                  );
                                }}
                                aria-pressed={active}
                                className={`rounded-lg border-2 border-[#3B1F16] px-1.5 py-0.5 text-[11px] font-extrabold ${
                                  active ? 'bg-[#57CC99]' : 'bg-white'
                                }`}
                              >
                                @{sc}x
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => void exportSlicesZip()}
          disabled={!canExportZip}
          className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
        >
          <Archive className="h-4 w-4 shrink-0" />{' '}
          {isExporting ? 'Saving Pieces...' : 'Save All Pieces as ZIP'}
        </button>

        {statusMessage && (
          <p role="status" className="break-words rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] px-3 py-1.5 text-xs font-bold text-[#3B1F16]">
            {statusMessage}
          </p>
        )}

        {/* Pro Multi-Format Exporter */}
        <div className="space-y-2 border-t-2 border-[#3B1F16]/15 pt-4">
          <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
            1-Click Icon Pack &amp; Pro Formats
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void exportProFormat('psd')}
              disabled={isExporting}
              className="comic-btn comic-btn-white min-w-0 px-2.5 py-2 text-center text-xs sm:px-3"
            >
              <Download className="h-3.5 w-3.5 shrink-0" /> <span>Photoshop PSD</span>
            </button>
            <button
              type="button"
              onClick={() => void exportProFormat('tiff')}
              disabled={isExporting}
              className="comic-btn comic-btn-white min-w-0 px-2.5 py-2 text-center text-xs sm:px-3"
            >
              <Download className="h-3.5 w-3.5 shrink-0" /> <span>Print TIFF</span>
            </button>
            <button
              type="button"
              onClick={() => void exportProFormat('pdf')}
              disabled={isExporting}
              className="comic-btn comic-btn-white min-w-0 px-2.5 py-2 text-center text-xs sm:px-3"
            >
              <Download className="h-3.5 w-3.5 shrink-0" /> <span>Printable PDF</span>
            </button>
            <button
              type="button"
              onClick={() => void exportProFormat('favicon-pack')}
              disabled={isExporting}
              className="comic-btn comic-btn-green min-w-0 px-2.5 py-2 text-center text-xs sm:px-3"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" /> <span>Website Icon Pack</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Slice Canvas */}
      <div className="comic-card min-w-0 bg-white p-3.5 sm:p-4 lg:col-span-7">
        <p className="mb-2 text-xs font-extrabold text-[#5C3629]">
          {mode === 'grid'
            ? 'Drag any dashed pink line to adjust your grid squares!'
            : 'Click and drag on the picture to draw a cutout box, or tap any box to edit it!'}
        </p>
        <div className="checkerboard-bg flex items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-2 sm:p-3">
          <canvas
            ref={viewRef}
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Synthetic pointer events without active pointerId can safely skip capture
              }
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return;

              if (mode === 'grid') {
                const nx = (e.clientX - rect.left) / rect.width;
                const ny = (e.clientY - rect.top) / rect.height;
                const cIdx = colDividers.findIndex((d) => Math.abs(d - nx) < 0.03);
                if (cIdx >= 0) {
                  dragGuideRef.current = { axis: 'col', index: cIdx };
                  return;
                }
                const rIdx = rowDividers.findIndex((d) => Math.abs(d - ny) < 0.03);
                if (rIdx >= 0) {
                  dragGuideRef.current = { axis: 'row', index: rIdx };
                  return;
                }
              } else {
                const pt = pointerToCanvasPoint(
                  e.clientX,
                  e.clientY,
                  rect,
                  e.currentTarget.width,
                  e.currentTarget.height
                );
                if (pt) {
                  drawStartRef.current = pt;
                  setDraftRect(null);
                }
              }
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return;

              if (dragGuideRef.current) {
                const nx = (e.clientX - rect.left) / rect.width;
                const ny = (e.clientY - rect.top) / rect.height;
                const { axis, index } = dragGuideRef.current;
                if (axis === 'col') {
                  setColDividers((prev) => updateDividerPosition(prev, index, nx));
                } else {
                  setRowDividers((prev) => updateDividerPosition(prev, index, ny));
                }
              } else if (mode === 'custom' && drawStartRef.current) {
                const pt = pointerToCanvasPoint(
                  e.clientX,
                  e.clientY,
                  rect,
                  e.currentTarget.width,
                  e.currentTarget.height
                );
                if (pt) {
                  setDraftRect(
                    computeDragRect(
                      drawStartRef.current,
                      pt,
                      e.currentTarget.width,
                      e.currentTarget.height,
                      1
                    )
                  );
                }
              }
            }}
            onPointerUp={(e) => {
              try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              } catch {
                // Ignore if capture was never active
              }

              dragGuideRef.current = null;

              const start = drawStartRef.current;
              drawStartRef.current = null;
              setDraftRect(null);

              if (mode === 'custom' && start && srcCanvas) {
                const rect = e.currentTarget.getBoundingClientRect();
                const end = pointerToCanvasPoint(
                  e.clientX,
                  e.clientY,
                  rect,
                  e.currentTarget.width,
                  e.currentTarget.height
                );
                const createdRect = computeDragRect(
                  start,
                  end,
                  srcCanvas.width,
                  srcCanvas.height,
                  12
                );
                if (createdRect) {
                  const newId = `slice-${++nextSliceIdRef.current}`;
                  setCustomSlices((prev) => [
                    ...prev,
                    createNewCustomSlice(prev, srcCanvas.width, srcCanvas.height, newId, createdRect),
                  ]);
                  setSelectedSliceId(newId);
                  setStatusMessage(null);
                } else {
                  const hit = findSliceAtPoint(customSlices, end);
                  if (hit) {
                    setSelectedSliceId(hit.id);
                  }
                }
              }
            }}
            onPointerCancel={() => {
              dragGuideRef.current = null;
              drawStartRef.current = null;
              setDraftRect(null);
            }}
            className="h-auto max-h-[480px] max-w-full cursor-crosshair touch-none rounded-lg"
          />
        </div>
      </div>
    </div>
  );
};
