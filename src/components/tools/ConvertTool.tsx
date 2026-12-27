import React, { useState } from 'react';
import JSZip from 'jszip';
import { Download, Archive, Trash2, RefreshCw, Plus } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob, formatBytes, loadImageFromBlob } from '@/lib/download';
import {
  bitmapToCanvas,
  canvasToBitmap,
  decodePsdComposite,
  decodeTiff,
  encodeBmp,
  encodeEmbeddedSvg,
  encodeIco,
  encodePdfFromDataUrl,
  encodePosterizedSvg,
  encodePsd,
  encodeSingleGif,
  encodeTiff,
  type SupportedExportFormat,
} from '@/lib/engines/formats';

interface QueueItem {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
  origSize: number;
  previewUrl: string;
  convertedBlob?: Blob;
  convertedExt?: string;
  status: 'ready' | 'converting' | 'done' | 'error';
  errorMsg?: string;
}

const FORMATS: Array<{ id: SupportedExportFormat; label: string; badge: string }> = [
  { id: 'png', label: 'PNG', badge: 'Crisp & Clear' },
  { id: 'jpeg', label: 'JPG', badge: 'Everyday Photo' },
  { id: 'webp', label: 'WebP', badge: 'Tiny & Fast' },
  { id: 'bmp', label: 'BMP', badge: 'Classic Bitmap' },
  { id: 'ico', label: 'ICO', badge: 'Website Icon' },
  { id: 'gif', label: 'GIF', badge: 'Shareable' },
  { id: 'tiff', label: 'TIFF', badge: 'Pro Print' },
  { id: 'pdf', label: 'PDF', badge: 'Document' },
  { id: 'psd', label: 'PSD', badge: 'Photoshop' },
  { id: 'svg', label: 'SVG', badge: 'Shapes / Vector' },
];

export const ConvertTool: React.FC = () => {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [targetFormat, setTargetFormat] = useState<SupportedExportFormat>('webp');
  const [quality, setQuality] = useState(90);
  const [svgMode, setSvgMode] = useState<'posterized' | 'embedded'>('posterized');
  const [svgColors, setSvgColors] = useState(6);
  const [busy, setBusy] = useState(false);

  const addCanvasItem = (canvas: HTMLCanvasElement, name: string, origSize = 0) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [
      ...prev,
      {
        id,
        name,
        canvas,
        origSize: origSize || canvas.width * canvas.height,
        previewUrl: canvas.toDataURL('image/png'),
        status: 'ready',
      },
    ]);
  };

  usePendingImage((c, name, blob) => addCanvasItem(c, name, blob?.size ?? 0));

  const decodeAnyFile = async (file: File): Promise<HTMLCanvasElement> => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.tif') || lower.endsWith('.tiff')) {
      const ab = await file.arrayBuffer();
      return bitmapToCanvas(decodeTiff(ab));
    }
    if (lower.endsWith('.psd')) {
      const ab = await file.arrayBuffer();
      return bitmapToCanvas(decodePsdComposite(ab));
    }
    const img = await loadImageFromBlob(file);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c;
  };

  const handleMultipleFiles = async (files: File[]) => {
    for (const f of files) {
      try {
        const c = await decodeAnyFile(f);
        addCanvasItem(c, f.name, f.size);
      } catch {
        // Skip undecodable file cleanly
      }
    }
  };

  const encodeOne = async (canvas: HTMLCanvasElement): Promise<{ blob: Blob; ext: string }> => {
    const bmp = canvasToBitmap(canvas);
    switch (targetFormat) {
      case 'png':
        return { blob: await canvasToBlob(canvas, 'image/png'), ext: 'png' };
      case 'jpeg': {
        const flat = document.createElement('canvas');
        flat.width = canvas.width;
        flat.height = canvas.height;
        const ctx = flat.getContext('2d')!;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, flat.width, flat.height);
        ctx.drawImage(canvas, 0, 0);
        return { blob: await canvasToBlob(flat, 'image/jpeg', quality / 100), ext: 'jpg' };
      }
      case 'webp':
        return { blob: await canvasToBlob(canvas, 'image/webp', quality / 100), ext: 'webp' };
      case 'bmp':
        return { blob: bytesToBlob(encodeBmp(bmp), 'image/bmp'), ext: 'bmp' };
      case 'ico':
        return { blob: bytesToBlob(encodeIco(bmp), 'image/x-icon'), ext: 'ico' };
      case 'gif':
        return { blob: bytesToBlob(encodeSingleGif(bmp), 'image/gif'), ext: 'gif' };
      case 'tiff':
        return { blob: bytesToBlob(encodeTiff(bmp), 'image/tiff'), ext: 'tif' };
      case 'psd':
        return {
          blob: bytesToBlob(encodePsd(bmp.width, bmp.height, bmp, [{ name: 'Image Layer', bitmap: bmp }]), 'image/vnd.adobe.photoshop'),
          ext: 'psd',
        };
      case 'pdf': {
        const dataUrl = canvas.toDataURL('image/png');
        const bytes = encodePdfFromDataUrl(dataUrl, canvas.width, canvas.height, 'PNG');
        return { blob: bytesToBlob(bytes, 'application/pdf'), ext: 'pdf' };
      }
      case 'svg': {
        const svgStr =
          svgMode === 'posterized'
            ? encodePosterizedSvg(bmp, svgColors, 88)
            : encodeEmbeddedSvg(canvas.toDataURL('image/png'), canvas.width, canvas.height);
        return { blob: new Blob([svgStr], { type: 'image/svg+xml' }), ext: 'svg' };
      }
    }
  };

  const convertAll = async () => {
    setBusy(true);
    const updated: QueueItem[] = [];
    for (const item of items) {
      try {
        const { blob, ext } = await encodeOne(item.canvas);
        updated.push({ ...item, convertedBlob: blob, convertedExt: ext, status: 'done' });
      } catch (e) {
        updated.push({
          ...item,
          status: 'error',
          errorMsg: e instanceof Error ? e.message : 'Conversion failed',
        });
      }
    }
    setItems(updated);
    setBusy(false);
  };

  const downloadZip = async () => {
    const zip = new JSZip();
    items.forEach((item, idx) => {
      if (item.convertedBlob && item.convertedExt) {
        const base = item.name.replace(/\.[^.]+$/, '');
        zip.file(`${base}-${idx + 1}.${item.convertedExt}`, item.convertedBlob);
      }
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `pigture-converted-${targetFormat}.zip`);
  };

  const doneCount = items.filter((i) => i.status === 'done').length;

  return (
    <div className="space-y-6">
      {items.length === 0 ? (
        <ImageDropzone
          multiple
          accept="image/*,.tif,.tiff,.psd"
          onImageLoaded={(c, name, f) => {
            if (!f) addCanvasItem(c, name);
          }}
          onMultipleFiles={handleMultipleFiles}
          samplePreset="barn-portrait"
          sampleLabel="Try Sample Photo"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Format Picker */}
          <div className="comic-card space-y-5 bg-white p-5 lg:col-span-5">
            <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">Pick New Format</h2>
            <div className="grid grid-cols-2 gap-2">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTargetFormat(f.id)}
                  className={`flex items-center justify-between rounded-xl border-2 border-[#3B1F16] px-3 py-2 text-left transition-all ${
                    targetFormat === f.id
                      ? 'bg-[#FFD23F] shadow-[3px_3px_0_#3B1F16]'
                      : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                  }`}
                >
                  <span className="font-display text-sm font-extrabold">{f.label}</span>
                  <span className="rounded-md border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold">
                    {f.badge}
                  </span>
                </button>
              ))}
            </div>

            {(targetFormat === 'jpeg' || targetFormat === 'webp') && (
              <div>
                <label className="text-xs font-extrabold">Picture Quality: {quality}%</label>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="pig-slider mt-1"
                />
              </div>
            )}

            {targetFormat === 'svg' && (
              <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
                <p className="font-display text-xs font-extrabold">SVG Style</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSvgMode('posterized')}
                    className={`comic-btn py-1.5 text-xs ${svgMode === 'posterized' ? 'comic-btn-pink' : 'comic-btn-white'}`}
                  >
                    Trace Shapes
                  </button>
                  <button
                    type="button"
                    onClick={() => setSvgMode('embedded')}
                    className={`comic-btn py-1.5 text-xs ${svgMode === 'embedded' ? 'comic-btn-pink' : 'comic-btn-white'}`}
                  >
                    Wrap Image
                  </button>
                </div>
                {svgMode === 'posterized' && (
                  <div>
                    <label className="text-xs font-bold">Number of Colors: {svgColors}</label>
                    <input
                      type="range"
                      min={2}
                      max={12}
                      value={svgColors}
                      onChange={(e) => setSvgColors(Number(e.target.value))}
                      className="pig-slider mt-1"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2.5 pt-2">
              <button
                type="button"
                onClick={convertAll}
                disabled={busy}
                className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
                {busy ? 'Converting on your device...' : `Convert ${items.length} Pic${items.length > 1 ? 's' : ''} to ${targetFormat === 'jpeg' ? 'JPG' : targetFormat.toUpperCase()}`}
              </button>

              {doneCount > 0 && (
                <button
                  type="button"
                  onClick={downloadZip}
                  className="comic-btn comic-btn-green w-full py-2.5 text-sm"
                >
                  <Archive className="h-4 w-4" />
                  Save All ({doneCount}) as ZIP
                </button>
              )}
            </div>
          </div>

          {/* File Queue */}
          <div className="comic-card space-y-4 bg-white p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold">Your Pics ({items.length})</h2>
              <div className="flex gap-2">
                <label className="comic-btn comic-btn-sky cursor-pointer px-3 py-1.5 text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add More Pics
                  <input
                    type="file"
                    accept="image/*,.tif,.tiff,.psd"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) handleMultipleFiles(Array.from(e.target.files));
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setItems([])}
                  className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
                >
                  Clear All
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-14 w-14 rounded-xl border-2 border-[#3B1F16] object-cover"
                    />
                    <div>
                      <p className="font-display text-sm font-extrabold text-[#3B1F16]">{item.name}</p>
                      <p className="text-xs font-bold text-[#6B4436]">
                        {item.canvas.width}×{item.canvas.height}px
                        {item.convertedBlob && (
                          <span className="ml-2 rounded-full border border-[#3B1F16] bg-[#DCFCE7] px-2 py-0.5 text-[#14532D]">
                            → .{item.convertedExt} ({formatBytes(item.convertedBlob.size)})
                          </span>
                        )}
                      </p>
                      {item.errorMsg && <p className="text-xs font-bold text-red-700">{item.errorMsg}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.convertedBlob && item.convertedExt && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(
                            item.convertedBlob!,
                            `${item.name.replace(/\.[^.]+$/, '')}.${item.convertedExt}`
                          )
                        }
                        className="comic-btn comic-btn-yellow px-3 py-1.5 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" /> Save
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      className="comic-btn comic-btn-white px-2 py-1.5 text-xs"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
