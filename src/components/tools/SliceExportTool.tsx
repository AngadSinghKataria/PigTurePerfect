import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Archive, Download, Grid, Plus, Trash2, Sparkles } from 'lucide-react';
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

interface CustomSlice {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  format: 'png' | 'jpeg' | 'webp';
  scales: number[]; // [1], [1,2], [1,2,3]
}

export const SliceExportTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('asset.png');
  const [mode, setMode] = useState<'grid' | 'custom'>('grid');
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [rowDividers, setRowDividers] = useState<number[]>([1 / 3, 2 / 3]);
  const [colDividers, setColDividers] = useState<number[]>([1 / 3, 2 / 3]);
  const [gridFormat, setGridFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [gridScales, setGridScales] = useState<number[]>([1]);

  const [customSlices, setCustomSlices] = useState<CustomSlice[]>([]);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const dragGuideRef = useRef<{ axis: 'row' | 'col'; index: number } | null>(null);
  const drawStartRef = useRef<{ x: number; y: number } | null>(null);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    setCustomSlices([
      {
        id: 'slice-1',
        name: 'hero_banner',
        x: Math.round(c.width * 0.1),
        y: Math.round(c.height * 0.1),
        w: Math.round(c.width * 0.5),
        h: Math.round(c.height * 0.4),
        format: 'png',
        scales: [1, 2],
      },
    ]);
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const setGridDims = (r: number, c: number) => {
    const nr = Math.max(1, Math.min(8, r));
    const nc = Math.max(1, Math.min(8, c));
    setRows(nr);
    setCols(nc);
    setRowDividers(Array.from({ length: nr - 1 }, (_, i) => (i + 1) / nr));
    setColDividers(Array.from({ length: nc - 1 }, (_, i) => (i + 1) / nc));
  };

  useEffect(() => {
    const view = viewRef.current;
    if (!srcCanvas || !view) return;
    view.width = srcCanvas.width;
    view.height = srcCanvas.height;
    const ctx = view.getContext('2d')!;
    ctx.drawImage(srcCanvas, 0, 0);

    if (mode === 'grid') {
      ctx.strokeStyle = '#FF5470';
      ctx.lineWidth = Math.max(3, Math.round(srcCanvas.width / 240));
      ctx.setLineDash([10, 6]);
      colDividers.forEach((d) => {
        const x = d * view.width;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, view.height); ctx.stroke();
      });
      rowDividers.forEach((d) => {
        const y = d * view.height;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(view.width, y); ctx.stroke();
      });
      ctx.setLineDash([]);

      // Number tiles
      const xs = [0, ...[...colDividers].sort((a, b) => a - b), 1];
      const ys = [0, ...[...rowDividers].sort((a, b) => a - b), 1];
      let num = 1;
      for (let ry = 0; ry < ys.length - 1; ry++) {
        for (let cx = 0; cx < xs.length - 1; cx++) {
          const tx = xs[cx] * view.width + 12;
          const ty = ys[ry] * view.height + 28;
          ctx.fillStyle = '#FFD23F';
          ctx.strokeStyle = '#3B1F16';
          ctx.lineWidth = 2.5;
          ctx.fillRect(tx - 6, ty - 20, 34, 26);
          ctx.strokeRect(tx - 6, ty - 20, 34, 26);
          ctx.fillStyle = '#3B1F16';
          ctx.font = 'bold 16px Fredoka, sans-serif';
          ctx.fillText(`#${num++}`, tx, ty - 2);
        }
      }
    } else {
      customSlices.forEach((s) => {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 3;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.strokeRect(s.x, s.y, s.w, s.h);
        ctx.fillStyle = '#3B1F16';
        ctx.fillRect(s.x, Math.max(0, s.y - 24), Math.max(96, s.name.length * 9 + 14), 24);
        ctx.fillStyle = '#FFD23F';
        ctx.font = 'bold 13px Fredoka, sans-serif';
        ctx.fillText(s.name, s.x + 6, Math.max(16, s.y - 8));
      });
    }
  }, [srcCanvas, mode, colDividers, rowDividers, customSlices]);

  const exportSlicesZip = async () => {
    if (!srcCanvas) return;
    const zip = new JSZip();
    const base = fileName.replace(/\.[^.]+$/, '');

    const addCropToZip = async (
      name: string,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      fmt: 'png' | 'jpeg' | 'webp',
      scales: number[]
    ) => {
      const tile = document.createElement('canvas');
      tile.width = Math.max(1, Math.round(sw));
      tile.height = Math.max(1, Math.round(sh));
      tile.getContext('2d')!.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, tile.width, tile.height);
      const bmp = canvasToBitmap(tile);
      const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
      const ext = fmt === 'jpeg' ? 'jpg' : fmt;

      for (const sc of scales) {
        const target = sc === 1 ? tile : bitmapToCanvas(resampleBitmap(bmp, tile.width * sc, tile.height * sc, 'lanczos3'));
        const blob = await canvasToBlob(target, mime, 0.92);
        const suffix = sc === 1 ? '' : `@${sc}x`;
        zip.file(`${name}${suffix}.${ext}`, blob);
      }
    };

    if (mode === 'grid') {
      const xs = [0, ...[...colDividers].sort((a, b) => a - b), 1];
      const ys = [0, ...[...rowDividers].sort((a, b) => a - b), 1];
      let idx = 1;
      for (let ry = 0; ry < ys.length - 1; ry++) {
        for (let cx = 0; cx < xs.length - 1; cx++) {
          await addCropToZip(
            `${base}_r${ry + 1}_c${cx + 1}_${idx++}`,
            xs[cx] * srcCanvas.width,
            ys[ry] * srcCanvas.height,
            (xs[cx + 1] - xs[cx]) * srcCanvas.width,
            (ys[ry + 1] - ys[ry]) * srcCanvas.height,
            gridFormat,
            gridScales
          );
        }
      }
    } else {
      for (const s of customSlices) {
        await addCropToZip(s.name || s.id, s.x, s.y, s.w, s.h, s.format, s.scales);
      }
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, `${base}-slices.zip`);
  };

  const exportProFormat = async (fmt: 'psd' | 'tiff' | 'pdf' | 'favicon-pack') => {
    if (!srcCanvas) return;
    const base = fileName.replace(/\.[^.]+$/, '');
    const bmp = canvasToBitmap(srcCanvas);

    if (fmt === 'psd') {
      const bytes = encodePsd(bmp.width, bmp.height, bmp, [{ name: 'Artwork Layer', bitmap: bmp }]);
      downloadBlob(bytesToBlob(bytes, 'image/vnd.adobe.photoshop'), `${base}.psd`);
    } else if (fmt === 'tiff') {
      const bytes = encodeTiff(bmp);
      downloadBlob(bytesToBlob(bytes, 'image/tiff'), `${base}.tif`);
    } else if (fmt === 'pdf') {
      const bytes = encodePdfFromDataUrl(srcCanvas.toDataURL('image/png'), srcCanvas.width, srcCanvas.height, 'PNG');
      downloadBlob(bytesToBlob(bytes, 'application/pdf'), `${base}-print.pdf`);
    } else {
      // Complete Favicon & App Icon Pack ZIP!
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
  };

  if (!srcCanvas) {
    return <ImageDropzone onImageLoaded={loadSource} samplePreset="barn-portrait" sampleLabel="Load Artwork to Slice & Export" />;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">Visual Slicer &amp; Pro Pack</h2>
          <button type="button" onClick={() => setSrcCanvas(null)} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
            New Image
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setMode('grid')} className={`comic-btn py-2 text-xs ${mode === 'grid' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
            <Grid className="h-3.5 w-3.5" /> Auto-Grid &amp; Guides
          </button>
          <button type="button" onClick={() => setMode('custom')} className={`comic-btn py-2 text-xs ${mode === 'custom' ? 'comic-btn-yellow' : 'comic-btn-white'}`}>
            <Plus className="h-3.5 w-3.5" /> Custom Named Slices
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
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-extrabold">Rows: {rows}</label><input type="range" min={1} max={6} value={rows} onChange={(e) => setGridDims(Number(e.target.value), cols)} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Cols: {cols}</label><input type="range" min={1} max={6} value={cols} onChange={(e) => setGridDims(rows, Number(e.target.value))} className="pig-slider" /></div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <select value={gridFormat} onChange={(e) => setGridFormat(e.target.value as 'png' | 'jpeg' | 'webp')} className="comic-input text-xs">
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
                <option value="webp">WebP</option>
              </select>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3].map((sc) => {
                  const active = gridScales.includes(sc);
                  return (
                    <button
                      key={sc}
                      type="button"
                      onClick={() =>
                        setGridScales((prev) =>
                          active && prev.length > 1 ? prev.filter((x) => x !== sc) : active ? prev : [...prev, sc].sort()
                        )
                      }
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
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#5C3629]">Drag directly on the canvas to create new named slices:</p>
            <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
              {customSlices.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2 text-xs">
                  <input
                    type="text"
                    value={s.name}
                    onChange={(e) =>
                      setCustomSlices((prev) => prev.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))
                    }
                    className="comic-input w-28 py-0.5 text-xs"
                  />
                  <select
                    value={s.format}
                    onChange={(e) =>
                      setCustomSlices((prev) =>
                        prev.map((x) => (x.id === s.id ? { ...x, format: e.target.value as 'png' | 'jpeg' | 'webp' } : x))
                      )
                    }
                    className="comic-input py-0.5 text-xs"
                  >
                    <option value="png">PNG</option>
                    <option value="jpeg">JPG</option>
                    <option value="webp">WebP</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setCustomSlices((prev) => prev.filter((x) => x.id !== s.id))}
                    aria-label="Delete slice"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#FF5470]" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <button type="button" onClick={exportSlicesZip} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
          <Archive className="h-4 w-4" /> Export All Slices as ZIP
        </button>

        {/* Pro Multi-Format Exporter */}
        <div className="space-y-2 border-t-2 border-[#3B1F16]/15 pt-4">
          <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Pro Multi-Format &amp; Icon Pack Exports
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => exportProFormat('psd')} className="comic-btn comic-btn-white py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> Layered PSD
            </button>
            <button type="button" onClick={() => exportProFormat('tiff')} className="comic-btn comic-btn-white py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> Print TIFF
            </button>
            <button type="button" onClick={() => exportProFormat('pdf')} className="comic-btn comic-btn-white py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> High-DPI PDF
            </button>
            <button type="button" onClick={() => exportProFormat('favicon-pack')} className="comic-btn comic-btn-green py-2 text-xs">
              <Sparkles className="h-3.5 w-3.5" /> Favicon / Icon ZIP
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Slice Canvas */}
      <div className="comic-card bg-white p-4 lg:col-span-7">
        <p className="mb-2 text-xs font-extrabold text-[#5C3629]">
          {mode === 'grid'
            ? 'Drag any dashed pink guide line to customize row/column slice sizes!'
            : 'Click and drag on the canvas to draw a custom named slice rectangle!'}
        </p>
        <div className="checkerboard-bg flex items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
          <canvas
            ref={viewRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              const nx = (e.clientX - rect.left) / rect.width;
              const ny = (e.clientY - rect.top) / rect.height;
              if (mode === 'grid') {
                const cIdx = colDividers.findIndex((d) => Math.abs(d - nx) < 0.03);
                if (cIdx >= 0) { dragGuideRef.current = { axis: 'col', index: cIdx }; return; }
                const rIdx = rowDividers.findIndex((d) => Math.abs(d - ny) < 0.03);
                if (rIdx >= 0) { dragGuideRef.current = { axis: 'row', index: rIdx }; return; }
              } else {
                drawStartRef.current = {
                  x: Math.round(nx * e.currentTarget.width),
                  y: Math.round(ny * e.currentTarget.height),
                };
              }
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const nx = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left) / rect.width));
              const ny = Math.max(0.03, Math.min(0.97, (e.clientY - rect.top) / rect.height));
              if (dragGuideRef.current) {
                const { axis, index } = dragGuideRef.current;
                if (axis === 'col') {
                  setColDividers((prev) => prev.map((v, i) => (i === index ? nx : v)));
                } else {
                  setRowDividers((prev) => prev.map((v, i) => (i === index ? ny : v)));
                }
              }
            }}
            onPointerUp={(e) => {
              dragGuideRef.current = null;
              if (mode === 'custom' && drawStartRef.current) {
                const rect = e.currentTarget.getBoundingClientRect();
                const ex = Math.round(((e.clientX - rect.left) / rect.width) * e.currentTarget.width);
                const ey = Math.round(((e.clientY - rect.top) / rect.height) * e.currentTarget.height);
                const w = Math.abs(ex - drawStartRef.current.x);
                const h = Math.abs(ey - drawStartRef.current.y);
                if (w > 12 && h > 12) {
                  setCustomSlices((prev) => [
                    ...prev,
                    {
                      id: `slice-${Date.now()}`,
                      name: `slice_${prev.length + 1}`,
                      x: Math.min(drawStartRef.current!.x, ex),
                      y: Math.min(drawStartRef.current!.y, ey),
                      w,
                      h,
                      format: 'png',
                      scales: [1, 2],
                    },
                  ]);
                }
                drawStartRef.current = null;
              }
            }}
            className="max-h-[480px] max-w-full cursor-crosshair touch-none rounded-lg"
          />
        </div>
      </div>
    </div>
  );
};
