import React, { useCallback, useEffect, useState } from 'react';
import JSZip from 'jszip';
import { Download, Archive, ShieldCheck, Zap, Plus } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { BeforeAfterSlider } from '@/components/ui/BeforeAfterSlider';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob, formatBytes, loadImageFromBlob } from '@/lib/download';
import { canvasToBitmap } from '@/lib/engines/formats';
import { binarySearchTargetSize, encodeQuantizedPng } from '@/lib/engines/compression';

interface CompressItem {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
  origBytes: number;
  beforeUrl: string;
  compressedBlob?: Blob;
  afterUrl?: string;
  paramLabel?: string;
}

export const CompressTool: React.FC = () => {
  const [items, setItems] = useState<CompressItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [format, setFormat] = useState<'webp' | 'jpeg' | 'png'>('webp');
  const [mode, setMode] = useState<'quality' | 'target-kb'>('quality');
  const [quality, setQuality] = useState(78);
  const [pngColors, setPngColors] = useState(128);
  const [targetKb, setTargetKb] = useState(120);
  const [stripExif, setStripExif] = useState(true);
  const [processing, setProcessing] = useState(false);

  const addCanvas = useCallback(async (canvas: HTMLCanvasElement, name: string, origBytes?: number) => {
    const rawBlob = origBytes ? null : await canvasToBlob(canvas, 'image/png');
    const bytes = origBytes || rawBlob?.size || 1;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const item: CompressItem = {
      id,
      name,
      canvas,
      origBytes: bytes,
      beforeUrl: canvas.toDataURL('image/png'),
    };
    setItems((prev) => [...prev, item]);
    setActiveId(id);
  }, []);

  usePendingImage((c, name, blob) => {
    addCanvas(c, name, blob?.size);
  });

  const handleMulti = async (files: File[]) => {
    for (const f of files) {
      const img = await loadImageFromBlob(f);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      await addCanvas(c, f.name, f.size);
    }
  };

  const compressSingle = useCallback(
    async (canvas: HTMLCanvasElement): Promise<{ blob: Blob; paramLabel: string }> => {
      if (format === 'png') {
        const bmp = canvasToBitmap(canvas);
        if (mode === 'target-kb') {
          const targetBytes = Math.max(5, targetKb) * 1024;
          const res = await binarySearchTargetSize<Blob>(
            targetBytes,
            8,
            256,
            async (colors) => {
              const q = encodeQuantizedPng(bmp, Math.round(colors));
              const blob = bytesToBlob(q.bytes, 'image/png');
              return { output: blob, sizeBytes: blob.size };
            },
            7
          );
          return {
            blob: res.output,
            paramLabel: `${Math.round(res.parameterUsed)} colors (${res.hitTarget ? 'Hit target!' : 'Closest fit'})`,
          };
        }
        const q = encodeQuantizedPng(bmp, pngColors);
        return {
          blob: bytesToBlob(q.bytes, 'image/png'),
          paramLabel: pngColors === 0 ? 'Full Quality PNG' : `Smart PNG (${pngColors} colors)`,
        };
      }

      const mime = format === 'jpeg' ? 'image/jpeg' : 'image/webp';
      // Fill white background for JPEG
      let sourceCanvas = canvas;
      if (format === 'jpeg') {
        const flat = document.createElement('canvas');
        flat.width = canvas.width;
        flat.height = canvas.height;
        const ctx = flat.getContext('2d')!;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, flat.width, flat.height);
        ctx.drawImage(canvas, 0, 0);
        sourceCanvas = flat;
      }

      if (mode === 'target-kb') {
        const targetBytes = Math.max(5, targetKb) * 1024;
        const res = await binarySearchTargetSize<Blob>(
          targetBytes,
          0.08,
          0.98,
          async (qVal) => {
            const blob = await canvasToBlob(sourceCanvas, mime, qVal);
            return { output: blob, sizeBytes: blob.size };
          },
          8
        );
        return {
          blob: res.output,
          paramLabel: `Auto-tuned Quality ${Math.round(res.parameterUsed * 100)}%`,
        };
      }

      const blob = await canvasToBlob(sourceCanvas, mime, quality / 100);
      return { blob, paramLabel: `Quality ${quality}%` };
    },
    [format, mode, quality, pngColors, targetKb]
  );

  const runCompressionAll = useCallback(async () => {
    if (items.length === 0) return;
    setProcessing(true);
    try {
      const next: CompressItem[] = [];
      for (const item of items) {
        const { blob, paramLabel } = await compressSingle(item.canvas);
        if (item.afterUrl) URL.revokeObjectURL(item.afterUrl);
        next.push({
          ...item,
          compressedBlob: blob,
          afterUrl: URL.createObjectURL(blob),
          paramLabel,
        });
      }
      setItems(next);
    } finally {
      setProcessing(false);
    }
  }, [items.length, compressSingle]);

  useEffect(() => {
    if (items.length > 0) {
      const timer = setTimeout(() => {
        runCompressionAll();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [items.length, format, mode, quality, pngColors, targetKb, stripExif]);

  const activeItem = items.find((i) => i.id === activeId) ?? items[0] ?? null;

  const downloadZip = async () => {
    const zip = new JSZip();
    const ext = format === 'jpeg' ? 'jpg' : format;
    items.forEach((item, idx) => {
      if (item.compressedBlob) {
        const base = item.name.replace(/\.[^.]+$/, '');
        zip.file(`${base}-compressed-${idx + 1}.${ext}`, item.compressedBlob);
      }
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, `pigture-compressed-${format}.zip`);
  };

  if (items.length === 0) {
    return (
      <ImageDropzone
        multiple
        onImageLoaded={(c, name, f) => {
          if (!f) addCanvas(c, name);
        }}
        onMultipleFiles={handleMulti}
        samplePreset="sunset-raw"
        sampleLabel="Try Sunset Photo Sample"
      />
    );
  }

  const savingsPct =
    activeItem?.compressedBlob && activeItem.origBytes > 0
      ? Math.round((1 - activeItem.compressedBlob.size / activeItem.origBytes) * 100)
      : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Controls */}
      <div className="comic-card space-y-5 bg-white p-5 lg:col-span-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">Shrink Settings</h2>
          <label className="comic-btn comic-btn-sky cursor-pointer px-2.5 py-1 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Pics
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) handleMulti(Array.from(e.target.files));
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Format */}
        <div className="grid grid-cols-3 gap-2">
          {(['webp', 'jpeg', 'png'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFormat(f)}
              className={`comic-btn py-2 text-xs ${format === f ? 'comic-btn-pink' : 'comic-btn-white'}`}
            >
              {f === 'jpeg' ? 'JPG' : f.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Quality vs Target KB Binary Search */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('quality')}
            className={`comic-btn py-2 text-xs ${mode === 'quality' ? 'comic-btn-yellow' : 'comic-btn-white'}`}
          >
            Quality Slider
          </button>
          <button
            type="button"
            onClick={() => setMode('target-kb')}
            className={`comic-btn py-2 text-xs ${mode === 'target-kb' ? 'comic-btn-yellow' : 'comic-btn-white'}`}
          >
            <Zap className="h-3.5 w-3.5" /> Pick Exact Size (KB)
          </button>
        </div>

        {mode === 'target-kb' ? (
          <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3.5">
            <label className="block font-display text-xs font-extrabold">
              How Small? (Target Max Size in KB):
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="number"
                min={10}
                max={10000}
                value={targetKb}
                onChange={(e) => setTargetKb(Math.max(5, Number(e.target.value)))}
                className="comic-input w-28 text-sm"
              />
              <span className="text-xs font-bold text-[#5C3629]">KB (auto-picks sharpest fit!)</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[50, 100, 200, 500].map((kb) => (
                <button
                  key={kb}
                  type="button"
                  onClick={() => setTargetKb(kb)}
                  className="rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFB8D9]"
                >
                  {kb} KB
                </button>
              ))}
            </div>
          </div>
        ) : format === 'png' ? (
          <div>
            <div className="flex justify-between text-xs font-extrabold">
              <span>Smart PNG Colors (Smaller = Tinier File)</span>
              <span>{pngColors === 0 ? 'Full Quality' : `${pngColors} colors`}</span>
            </div>
            <input
              type="range"
              min={16}
              max={256}
              step={8}
              value={pngColors}
              onChange={(e) => setPngColors(Number(e.target.value))}
              className="pig-slider mt-1"
            />
          </div>
        ) : (
          <div>
            <div className="flex justify-between text-xs font-extrabold">
              <span>Picture Quality</span>
              <span>{quality}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="pig-slider mt-1"
            />
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-[#3B1F16] bg-[#DCFCE7] p-2.5 text-xs font-extrabold text-[#14532D]">
          <input
            type="checkbox"
            checked={stripExif}
            onChange={(e) => setStripExif(e.target.checked)}
            className="h-4 w-4 accent-[#15803D]"
          />
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Remove hidden photo info (location &amp; camera details)
        </label>

        {/* Savings Readout */}
        {activeItem?.compressedBlob && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#6B4436]">Before</p>
              <p className="font-display text-sm font-extrabold">{formatBytes(activeItem.origBytes)}</p>
            </div>
            <div className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#FF5470]">After</p>
              <p className="font-display text-sm font-extrabold">{formatBytes(activeItem.compressedBlob.size)}</p>
            </div>
            <div className="rounded-xl border-2 border-[#3B1F16] bg-[#57CC99] p-2.5">
              <p className="text-[10px] font-extrabold uppercase text-[#3B1F16]">Saved</p>
              <p className="font-display text-sm font-extrabold">{savingsPct >= 0 ? `-${savingsPct}%` : `+${Math.abs(savingsPct)}%`}</p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {activeItem?.compressedBlob && (
            <button
              type="button"
              onClick={() =>
                downloadBlob(
                  activeItem.compressedBlob!,
                  `${activeItem.name.replace(/\.[^.]+$/, '')}-compressed.${format === 'jpeg' ? 'jpg' : format}`
                )
              }
              className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
            >
              <Download className="h-4 w-4" />
              Save Smaller Pic
            </button>
          )}
          {items.length > 1 && (
            <button type="button" onClick={downloadZip} className="comic-btn comic-btn-green w-full py-2 text-sm">
              <Archive className="h-4 w-4" />
              Save All ({items.length} pics) as ZIP
            </button>
          )}
        </div>
      </div>

      {/* Live Split Before/After Comparison */}
      <div className="space-y-4 lg:col-span-7">
        <div className="comic-card bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
            <span>
              {activeItem?.name} {processing ? '• Shrinking...' : activeItem?.paramLabel ? `• ${activeItem.paramLabel}` : ''}
            </span>
            <button type="button" onClick={() => setItems([])} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
              Start Over
            </button>
          </div>
          {activeItem?.afterUrl ? (
            <BeforeAfterSlider
              beforeUrl={activeItem.beforeUrl}
              afterUrl={activeItem.afterUrl}
              beforeLabel={`Before (${formatBytes(activeItem.origBytes)})`}
              afterLabel={`Smaller (${formatBytes(activeItem.compressedBlob?.size ?? 0)})`}
            />
          ) : (
            <div className="flex h-64 items-center justify-center font-display text-sm font-bold">
              Shrinking right on your device...
            </div>
          )}
        </div>

        {items.length > 1 && (
          <div className="comic-card-pink p-4">
            <p className="mb-2 font-display text-sm font-extrabold">Your Pics ({items.length}) — Tap One to Compare</p>
            <div className="flex flex-wrap gap-2">
              {items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setActiveId(it.id)}
                  className={`rounded-xl border-2 border-[#3B1F16] px-3 py-1.5 text-xs font-bold ${
                    it.id === activeItem?.id ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                >
                  {it.name} ({it.compressedBlob ? formatBytes(it.compressedBlob.size) : '...'})
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
